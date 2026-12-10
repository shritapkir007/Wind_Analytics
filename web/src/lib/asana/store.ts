import "server-only";
import { and, eq } from "drizzle-orm";
import { schema, type DB } from "../db";
import { nowIso, todayIST } from "../config";
import { TRACKERS } from "../pipeline";
import { DEFECT_BOARDS, EXPLORER_BOARDS, countStages, toExplorerTask, toLoggedDefect } from "./boards";
import { asanaConfigured, readAllBoards, readDefectBoard } from "./read";
import { finishedSince } from "../forecast";
import { syncStageBoards } from "./stage-store";

/** The first Asana count after this time (IST) is kept as the morning count (it was compared with the old Inventory sheet). */
export function morningReached(now = new Date(), at = process.env.ASANA_MORNING_AT ?? "09:30"): boolean {
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  return hm >= at;
}

/**
 * Read the Asana boards and store today's open-task counts per tracker stage. `count` is the latest
 * count of the day; `morningCount` is the first count at or after the morning count time and is kept.
 * Boards that could not be read keep their previous rows.
 */
export async function syncAsana(db: DB): Promise<{ read: number; inserted: number; updated: number; deleted: number; error?: string } | null> {
  if (!asanaConfigured()) return null;
  const today = todayIST();
  const { boards, errors, tasks } = await readAllBoards();
  const known = Object.fromEntries(TRACKERS.map((t) => [t.id, t.stages.map((s) => s.id)]));
  const counts = countStages(boards, known);
  const at = nowIso();
  const morning = morningReached();
  const trackers = [...new Set(counts.map((c) => c.tracker))];
  await db.transaction(async (tx) => {
    const kept = new Map<string, { morningCount: number | null; morningAt: string | null }>();
    for (const t of trackers) {
      const where = and(eq(schema.asanaCounts.tracker, t), eq(schema.asanaCounts.date, today));
      for (const r of await tx.select().from(schema.asanaCounts).where(where)) if (r.morningCount != null) kept.set(`${r.tracker}|${r.stage}`, { morningCount: r.morningCount, morningAt: r.morningAt });
      await tx.delete(schema.asanaCounts).where(where);
    }
    // once any stage of a tracker has its morning count, the tracker's morning snapshot is complete
    const trackerHasMorning = new Set([...kept.keys()].map((k) => k.split("|")[0]));
    if (counts.length)
      await tx.insert(schema.asanaCounts).values(
        counts.map((c) => {
          const k = kept.get(`${c.tracker}|${c.stage}`);
          const m = k ?? (morning && !trackerHasMorning.has(c.tracker) ? { morningCount: c.count, morningAt: at } : trackerHasMorning.has(c.tracker) ? { morningCount: 0, morningAt: null } : { morningCount: null, morningAt: null });
          return { ...c, date: today, capturedAt: at, ...m };
        }),
      );
  });
  // WTGs finished since the last sync (left the pipeline, not to Quality Issues), before the open
  // tasks are replaced; both boards must have been read
  if (boards.pipeline && boards.qi) {
    const prev = await db
      .select({ gid: schema.asanaTasks.gid, site: schema.asanaTasks.site, wtg: schema.asanaTasks.wtg, inspectionType: schema.asanaTasks.inspectionType, client: schema.asanaTasks.client })
      .from(schema.asanaTasks)
      .where(eq(schema.asanaTasks.board, "pipeline"));
    const qi = boards.qi.map((t) => toExplorerTask("qi", t)).filter((r): r is NonNullable<typeof r> => r != null);
    const done = prev.length ? finishedSince(prev, boards.pipeline.map((t) => t.gid).filter(Boolean) as string[], qi) : [];
    if (done === null) errors.finished = "Finished WTGs: skipped this sync (over half the pipeline disappeared at once, likely a partial read)";
    else {
      if (done.length) await db.insert(schema.asanaDone).values(done.map((t) => ({ ...t, doneOn: today, capturedAt: at }))).onConflictDoNothing();
      // tracking starts with the first sync that read both boards (kept, never moved)
      await db.insert(schema.settings).values({ key: "asanaDoneSince", value: { date: today }, updatedBy: "Asana", updatedAt: at }).onConflictDoNothing();
    }
  }

  // explorer: open tasks with their fields, replaced board by board (boards that failed keep theirs)
  for (const b of EXPLORER_BOARDS) {
    const tasksOf = boards[b];
    if (!tasksOf) continue;
    const rows = tasksOf.map((t) => toExplorerTask(b, t)).filter((r): r is NonNullable<typeof r> => r != null).map((r) => ({ ...r, syncedAt: at }));
    const unique = [...new Map(rows.map((r) => [r.gid, r])).values()];
    await db.transaction(async (tx) => {
      await tx.delete(schema.asanaTasks).where(eq(schema.asanaTasks.board, b));
      for (let i = 0; i < unique.length; i += 500) await tx.insert(schema.asanaTasks).values(unique.slice(i, i + 500));
    });
  }

  // missed-defect boards: every task, replaced board by board
  let defects = 0;
  for (const b of DEFECT_BOARDS) {
    try {
      const rows = (await readDefectBoard(b)).map((t) => ({ ...toLoggedDefect(b, t), syncedAt: at }));
      await db.transaction(async (tx) => {
        await tx.delete(schema.asanaDefects).where(eq(schema.asanaDefects.board, b.id));
        for (let i = 0; i < rows.length; i += 500) await tx.insert(schema.asanaDefects).values(rows.slice(i, i + 500));
      });
      defects += rows.length;
    } catch (e) {
      errors[`defects_${b.id}`] = `${b.id === "missed" ? "Master missed defects" : "Accurance missed defects"} (all tasks): ${(e as Error).message}`;
    }
  }
  // stage subtasks (who is doing Prescreen / Analysis / FQC), read incrementally
  const stages = await syncStageBoards(db);
  Object.assign(errors, stages.errors);
  const err = Object.values(errors).join("; ");
  return { read: tasks + defects + stages.read, inserted: counts.length + defects, updated: 0, deleted: 0, ...(err ? { error: err } : {}) };
}
