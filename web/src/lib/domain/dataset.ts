import "server-only";
import { desc, inArray } from "drizzle-orm";
import { getDb, schema, withDbTimeout } from "../db";
import { todayIST } from "../config";
import { buildDataset, RANKING_RULES, type Dataset, type Task } from "./metrics";
import { getProcessTargets, getSettings } from "./settings";
import { getDataMode, getDataVersion } from "../entry/store";
import type { CalendarDay, DayCategory, Stream } from "../types";

type Cached = { runId: number | null; version: number; mode: "sheets" | "app"; today: string; base: Omit<Parameters<typeof buildDataset>[0], "tasks" | "today"> };
const g = globalThis as unknown as { __windData?: Cached; __windLoading?: Promise<Cached> };

async function latestGoodRunId(): Promise<number | null> {
  const db = await getDb();
  const [r] = await db
    .select({ id: schema.syncRuns.id })
    .from(schema.syncRuns)
    .where(inArray(schema.syncRuns.status, ["success", "partial"]))
    .orderBy(desc(schema.syncRuns.id))
    .limit(1);
  return r?.id ?? null;
}

/**
 * Delivered per stream = the FQC output logged that day (decision 3 Dec 2026: for all three
 * inspections the FQC output is the delivery). Used in both data modes, so the Active ZV
 * "Delivered/Day" column is no longer read. Full Internal Inspection (P+A+FQC) ends with FQC, so it
 * is a delivery too; QI Resolved is rework, not a delivery. In app mode a lead can still type a
 * delivered figure (deliveredManual), which wins.
 */
export const DELIVERED_FROM: Record<Stream, string[]> = {
  External: ["Ext_FQC"],
  Internal: ["Int_FQC", "Full Internal Inspection(P+A+FQC)"],
  ZDT: ["ZDT FQC", "ZDT Pitch Beraring FQC"],
};

type DeliveryRow = Omit<typeof schema.deliveryDaily.$inferSelect, "hash" | "stream"> & { stream: Stream };

/** Pure: replace each row's delivered with the day's FQC output; add rows for days that only have FQC output. */
export function deliveredFromFqc(rows: DeliveryRow[], subs: { date: string; entries: Record<string, number> }[]): DeliveryRow[] {
  const sums = new Map<string, number>();
  for (const sub of subs)
    for (const [stream, cols] of Object.entries(DELIVERED_FROM))
      for (const c of cols) if (sub.entries[c]) sums.set(`${stream}|${sub.date}`, (sums.get(`${stream}|${sub.date}`) ?? 0) + sub.entries[c]);
  const out = rows.map((d) => (d.deliveredManual ? d : { ...d, delivered: Math.round((sums.get(`${d.stream}|${d.date}`) ?? 0) * 100) / 100 }));
  const have = new Set(out.map((d) => `${d.stream}|${d.date}`));
  for (const [k, v] of sums) {
    if (have.has(k)) continue;
    const [stream, date] = k.split("|");
    out.push({ stream: stream as Stream, date, delivered: Math.round(v * 100) / 100, expected: 0, uploaded: 0, inventory: 0, qualityIssues: 0, duplicates: 0, lateUploads: 0, auditCount: 0, deliveredManual: false, enteredBy: null, updatedAt: null });
  }
  return out;
}

async function loadBase(runId: number | null, version: number, mode: "sheets" | "app", today: string): Promise<Cached> {
  const db = await withDbTimeout(getDb(), "connecting");
  const [employees, subs, cal, leave, delivery, targets, overtime, refs] = await withDbTimeout(Promise.all([
    db.select().from(schema.employees),
    db.select().from(schema.outputSubmissions),
    db.select().from(schema.calendarDays),
    db.select().from(schema.leaveRequests),
    db.select().from(schema.deliveryDaily),
    db.select().from(schema.targets),
    db.select().from(schema.overtimeEntries),
    db.select().from(schema.referenceValues),
  ]), "loading dashboard data", 60_000);
  // Sheet rows never carry a typed figure, so in sheets mode every day comes from FQC output.
  const deliveryRows = deliveredFromFqc(
    delivery.map(({ hash: _h, ...d }) => ({ ...d, stream: d.stream as Stream, deliveredManual: mode === "app" && d.deliveredManual })),
    subs,
  );
  return {
    runId,
    version,
    mode,
    today,
    base: {
      employees: employees.map(({ hash: _h, ...e }) => e),
      submissions: subs.map(({ hash: _h, ...s }) => s),
      calendar: cal.map(({ hash: _h, ...c }) => ({ ...c, category: c.category as DayCategory, presence: c.presence })) as CalendarDay[],
      leave: leave.map(({ hash: _h, ...l }) => l),
      delivery: deliveryRows,
      targets: targets.map(({ hash: _h, ...t }) => t),
      // Pending / declined OT is not counted anywhere.
      overtime: overtime.filter((o) => o.status === "Approved").map(({ hash: _h, ...o }) => o),
      references: refs.map(({ key, value }) => ({ key, value })),
    },
  };
}

export async function loadTasks(): Promise<Task[]> {
  const db = await getDb();
  const rows = await db.select().from(schema.tasks).orderBy(desc(schema.tasks.id));
  return rows.map((t) => ({ ...t, dependsOn: t.dependsOn ?? [] }));
}

/**
 * The whole normalised dataset, cached in memory until a newer successful sync exists.
 * Tasks (edited in the app) are always read fresh.
 */
export async function getDataset(): Promise<Dataset> {
  const today = todayIST();
  // One wave of round trips: the sync run, the settings table (once per render) and the tasks.
  const [runId, version, mode, tasks, settings, pt] = await withDbTimeout(
    Promise.all([latestGoodRunId(), getDataVersion(), getDataMode(), loadTasks(), getSettings(), getProcessTargets()]),
    "reading the sync status",
  );
  let c = g.__windData;
  if (!c || c.runId !== runId || c.version !== version || c.mode !== mode || c.today !== today) {
    if (!g.__windLoading) g.__windLoading = loadBase(runId, version, mode, today).finally(() => (g.__windLoading = undefined));
    c = g.__windData = await g.__windLoading;
  }
  RANKING_RULES.minCoveragePct = settings.ranking.minCoveragePct;
  RANKING_RULES.minPresentDays = settings.ranking.minPresentDays;
  return buildDataset({ ...c.base, today, tasks, appTargets: pt.targets });
}

export function invalidateDataset() {
  g.__windData = undefined;
}
