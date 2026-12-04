import "server-only";
import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema, shortDbError } from "../db";
import { nowIso, todayIST } from "../config";
import { getSource, type SheetSource } from "../sheets/source";
import { collect } from "./collect";
import { reconcile } from "./reconcile";
import { applyDiff, type DiffStats } from "./apply";
import { refreshAlerts } from "../domain/alerts";
import { getDataMode, rebuildCalendar } from "../entry/store";
import { syncAsana } from "../asana/store";

/** Asana counts never fail a sync: a problem is recorded in the stats as an error. */
async function asanaStats(db: Awaited<ReturnType<typeof getDb>>) {
  try {
    return await syncAsana(db);
  } catch (e) {
    return { read: 0, inserted: 0, updated: 0, deleted: 0, error: shortDbError(e) };
  }
}

export interface SyncResult {
  runId: number;
  status: "success" | "partial" | "failed" | "skipped";
  stats: Record<string, DiffStats & { error?: string }>;
  issues: number;
  error?: string;
}

const KEEP_RUNS_WITH_ISSUES = 20;

export async function runSync(opts: {
  mode: "quick" | "full";
  trigger: "schedule" | "manual" | "startup" | "auto";
  triggeredBy?: string;
  source?: SheetSource;
  /** A run row already claimed by syncIfStale (status "running"); used instead of inserting one. */
  claimedRunId?: number;
}): Promise<SyncResult> {
  const db = await getDb();
  const started = nowIso();

  // In-app data entry: the sheets are no longer read. The schedule keeps the generated
  // attendance calendar rolling forward (120 days ahead) and refreshes alerts instead.
  if ((await getDataMode(db)) === "app") {
    const run = opts.claimedRunId
      ? { id: opts.claimedRunId }
      : (await db.insert(schema.syncRuns).values({ mode: opts.mode, trigger: opts.trigger, triggeredBy: opts.triggeredBy ?? null, startedAt: started, status: "running" }).returning({ id: schema.syncRuns.id }))[0];
    try {
      const n = await rebuildCalendar({}, db);
      const asana = await asanaStats(db);
      const stats: SyncResult["stats"] = { calendar: { read: n, inserted: n, updated: 0, deleted: 0 }, ...(asana ? { asana } : {}) };
      await db.update(schema.syncRuns).set({ status: "success", finishedAt: nowIso(), stats, error: null }).where(eq(schema.syncRuns.id, run.id));
      try {
        await refreshAlerts();
      } catch (e) {
        console.error("alert refresh failed", e);
      }
      return { runId: run.id, status: "success", stats, issues: 0 };
    } catch (e) {
      const msg = shortDbError(e);
      await db.update(schema.syncRuns).set({ status: "failed", finishedAt: nowIso(), error: msg }).where(eq(schema.syncRuns.id, run.id));
      return { runId: run.id, status: "failed", stats: {}, issues: 0, error: msg };
    }
  }

  let run: { id: number };
  if (opts.claimedRunId) run = { id: opts.claimedRunId };
  else {
    // Single-flight: skip if another run is still running (one older than RUN_LIMIT_MIN was cut off).
    const limit = new Date(Date.now() - RUN_LIMIT_MIN * 60_000).toISOString();
    const running = await db
      .select({ id: schema.syncRuns.id })
      .from(schema.syncRuns)
      .where(and(eq(schema.syncRuns.status, "running"), gt(schema.syncRuns.startedAt, limit)))
      .limit(1);
    if (running.length) return { runId: running[0].id, status: "skipped", stats: {}, issues: 0, error: "A sync is already running" };
    await db.update(schema.syncRuns).set({ status: "failed", error: "Interrupted", finishedAt: started }).where(eq(schema.syncRuns.status, "running"));

    [run] = await db
      .insert(schema.syncRuns)
      .values({ mode: opts.mode, trigger: opts.trigger, triggeredBy: opts.triggeredBy ?? null, startedAt: started, status: "running" })
      .returning({ id: schema.syncRuns.id });
  }

  const stats: SyncResult["stats"] = {};
  try {
    // Tests only (never on Vercel): make a sync slow enough to overlap another one.
    const delay = Number(process.env.SYNC_TEST_DELAY_MS);
    if (delay > 0 && !process.env.VERCEL) await new Promise((ok) => setTimeout(ok, delay));
    const snap = await collect(opts.source ?? getSource(), opts.mode);
    const issues = [...snap.issues, ...reconcile(snap, todayIST())];

    const plan: [string, Parameters<typeof applyDiff>[1], string[], Record<string, unknown>[] | undefined][] = [
      ["employees", schema.employees, ["key"], snap.employees as never],
      ["output", schema.outputSubmissions, ["employeeKey", "date"], snap.submissions as never],
      ["calendar", schema.calendarDays, ["employeeKey", "date"], snap.calendar as never],
      ["leave", schema.leaveRequests, ["workflowId"], snap.leave as never],
      ["delivery", schema.deliveryDaily, ["stream", "date"], snap.delivery as never],
      ["targets", schema.targets, ["key"], snap.targets as never],
      ["overtime", schema.overtimeEntries, ["rowKey"], snap.overtime as never],
      ["pipeline", schema.pipelineCounts, ["tracker", "stage", "date"], snap.pipeline as never],
      ["priority", schema.prioritySites, ["id"], snap.priority as never],
    ];
    for (const [name, table, keys, rows] of plan) {
      if (!rows) {
        stats[name] = { read: 0, inserted: 0, updated: 0, deleted: 0, error: "source unavailable — previous data kept" };
        continue;
      }
      try {
        stats[name] = await db.transaction((tx) => applyDiff(tx, table, keys, rows));
      } catch (e) {
        stats[name] = { read: rows.length, inserted: 0, updated: 0, deleted: 0, error: shortDbError(e) };
      }
    }
    // References are merged (a failed workbook keeps its previous reference values). They are only
    // used for cross-checks, so a problem here is recorded but never fails the sync.
    const refs = [...new Map(snap.references.map((r) => [r.key, r] as const)).values()]; // one value per key
    if (refs.length) {
      try {
        const prefixes = [...new Set(refs.map((r) => r.key.split(".")[0]))];
        await db.transaction(async (tx) => {
          for (const p of prefixes) await tx.delete(schema.referenceValues).where(sql`${schema.referenceValues.key} like ${p + ".%"}`);
          for (let i = 0; i < refs.length; i += 2000)
            await tx.insert(schema.referenceValues).values(refs.slice(i, i + 2000).map((r) => ({ ...r, hash: "" })));
        });
        stats.references = { read: refs.length, inserted: refs.length, updated: 0, deleted: 0 };
      } catch (e) {
        stats.references = { read: refs.length, inserted: 0, updated: 0, deleted: 0, error: shortDbError(e) };
      }
    }

    const asana = await asanaStats(db);
    if (asana) stats.asana = asana;

    for (let i = 0; i < issues.length; i += 1000)
      await db.insert(schema.syncIssues).values(issues.slice(i, i + 1000).map((x) => ({ runId: run.id, source: x.source, tab: x.tab, rowRef: x.rowRef, severity: x.severity, code: x.code, message: x.message })));
    const old = await db.select({ id: schema.syncRuns.id }).from(schema.syncRuns).orderBy(desc(schema.syncRuns.id)).offset(KEEP_RUNS_WITH_ISSUES).limit(1);
    if (old.length) await db.delete(schema.syncIssues).where(lt(schema.syncIssues.runId, old[0].id));

    const tableErrors = Object.values(stats).filter((s) => s.error).length;
    const failedAll = Object.keys(snap.failures).length >= 3 || tableErrors === plan.length;
    const status = failedAll ? "failed" : Object.keys(snap.failures).length || tableErrors ? "partial" : "success";
    const error = Object.entries(snap.failures).map(([k, v]) => `${k}: ${v}`).join("; ") || null;
    await db.update(schema.syncRuns).set({ status, finishedAt: nowIso(), stats, error }).where(eq(schema.syncRuns.id, run.id));

    try {
      await refreshAlerts();
    } catch (e) {
      console.error("alert refresh failed", e);
    }
    return { runId: run.id, status, stats, issues: issues.length, error: error ?? undefined };
  } catch (e) {
    const msg = shortDbError(e);
    await db.update(schema.syncRuns).set({ status: "failed", finishedAt: nowIso(), stats, error: msg }).where(eq(schema.syncRuns.id, run.id));
    try {
      await refreshAlerts();
    } catch {}
    return { runId: run.id, status: "failed", stats, issues: 0, error: msg };
  }
}

export async function latestRuns(limit = 30) {
  const db = await getDb();
  return db.select().from(schema.syncRuns).orderBy(desc(schema.syncRuns.id)).limit(limit);
}

export async function lastSuccessfulRun() {
  const db = await getDb();
  const [r] = await db
    .select()
    .from(schema.syncRuns)
    .where(inArray(schema.syncRuns.status, ["success", "partial"]))
    .orderBy(desc(schema.syncRuns.id))
    .limit(1);
  return r ?? null;
}

/**
 * A run still marked "running" after this many minutes was cut off: on Vercel a sync runs inside
 * a function limited to 300 s (maxDuration), so it cannot still be going.
 */
export const RUN_LIMIT_MIN = 6;

/** What the header and the Sync now button poll: the latest good sync and the run in progress, if any. */
export async function syncState(now = new Date()) {
  const db = await getDb();
  const limit = new Date(now.getTime() - RUN_LIMIT_MIN * 60_000).toISOString();
  const [good] = await db
    .select({ id: schema.syncRuns.id, finishedAt: schema.syncRuns.finishedAt })
    .from(schema.syncRuns)
    .where(inArray(schema.syncRuns.status, ["success", "partial"]))
    .orderBy(desc(schema.syncRuns.id))
    .limit(1);
  const [running] = await db
    .select({ id: schema.syncRuns.id, startedAt: schema.syncRuns.startedAt, trigger: schema.syncRuns.trigger, triggeredBy: schema.syncRuns.triggeredBy })
    .from(schema.syncRuns)
    .where(and(eq(schema.syncRuns.status, "running"), gt(schema.syncRuns.startedAt, limit)))
    .orderBy(desc(schema.syncRuns.id))
    .limit(1);
  return { lastGoodId: good?.id ?? null, lastGoodAt: good?.finishedAt ?? null, running: running ?? null };
}

/** Minutes after the last sync started before opening a page starts a new one. */
export const AUTO_SYNC_AFTER_MIN = 15;

/** On by default on Vercel; AUTO_SYNC=0 turns it off, AUTO_SYNC=1 turns it on elsewhere (off in tests). */
export function autoSyncEnabled() {
  if (process.env.AUTO_SYNC === "0") return false;
  return process.env.AUTO_SYNC === "1" || Boolean(process.env.VERCEL);
}

/**
 * Run after a page is sent (next/server `after`): if no sync started in the last
 * AUTO_SYNC_AFTER_MIN minutes, run a quick one. The check and the claim happen under a
 * transaction-level advisory lock, so many pages opened at once start only one sync.
 */
export async function syncIfStale(now = new Date()): Promise<SyncResult | null> {
  const db = await getDb();
  const since = new Date(now.getTime() - AUTO_SYNC_AFTER_MIN * 60_000).toISOString();
  const claimed = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(727274002)`);
    const recent = await tx.select({ id: schema.syncRuns.id }).from(schema.syncRuns).where(gt(schema.syncRuns.startedAt, since)).limit(1);
    if (recent.length) return null;
    // A run still marked "running" from before then was cut off.
    await tx.update(schema.syncRuns).set({ status: "failed", error: "Interrupted", finishedAt: now.toISOString() }).where(eq(schema.syncRuns.status, "running"));
    const [r] = await tx
      .insert(schema.syncRuns)
      .values({ mode: "quick", trigger: "auto", triggeredBy: "page opened", startedAt: now.toISOString(), status: "running" })
      .returning({ id: schema.syncRuns.id });
    return r.id;
  });
  if (claimed == null) return null;
  return runSync({ mode: "quick", trigger: "auto", triggeredBy: "page opened", claimedRunId: claimed });
}
