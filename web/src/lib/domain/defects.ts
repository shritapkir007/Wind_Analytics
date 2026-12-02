import "server-only";
import { and, eq, gte, lte } from "drizzle-orm";
import { getDb, schema } from "../db";
import { addDays, monthStart, weekStart } from "./dates";

export type DefectPeriod = "day" | "week" | "month" | "range";

/** Day = today; week = Monday to today; month = 1st to today; range = from–to (default: last 30 days). */
export function defectRange(period: DefectPeriod, today: string, from?: string, to?: string): { from: string; to: string } {
  const ok = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  if (period === "day") return { from: today, to: today };
  if (period === "week") return { from: weekStart(today), to: today };
  if (period === "month") return { from: monthStart(today), to: today };
  const f = ok(from) ?? addDays(today, -29);
  const t = ok(to) ?? today;
  return f <= t ? { from: f, to: t } : { from: t, to: f };
}

type Row = typeof schema.asanaDefects.$inferSelect;
export interface Tally {
  key: string;
  n: number;
}
const tally = (values: (string | null)[], empty = "Not set"): Tally[] => {
  const m = new Map<string, number>();
  for (const v of values) m.set(v || empty, (m.get(v || empty) ?? 0) + 1);
  return [...m].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
};

export interface DefectSummary {
  total: number;
  awaitingReview: number;
  byAnalyst: Tally[];
  byWorkType: Tally[];
  bySeverity: Tally[];
  byDefectType: Tally[];
  rows: Row[];
}

/** Pure: summary of the defects logged in a range. Multi-select defect types count once per type. */
export function summarizeDefects(rows: Row[], range: { from: string; to: string }): DefectSummary {
  const inRange = rows.filter((r) => r.loggedOn >= range.from && r.loggedOn <= range.to).sort((a, b) => b.loggedOn.localeCompare(a.loggedOn) || a.name.localeCompare(b.name));
  return {
    total: inRange.length,
    awaitingReview: inRange.filter((r) => !r.reviewed).length,
    byAnalyst: tally(inRange.map((r) => r.analyst), "Unassigned"),
    byWorkType: tally(inRange.map((r) => r.workType)),
    bySeverity: tally(inRange.map((r) => r.severity)),
    byDefectType: tally(inRange.flatMap((r) => (r.defectType ? r.defectType.split(",").map((s) => s.trim()).filter(Boolean) : [null]))),
    rows: inRange,
  };
}

/** Defects logged in a range; with `analyst` (the person filter), only that analyst's (assignee). */
export async function defectsView(range: { from: string; to: string }, analyst?: string) {
  const db = await getDb();
  const [missed, accurance, synced] = await Promise.all([
    db.select().from(schema.asanaDefects).where(and(eq(schema.asanaDefects.board, "missed"), gte(schema.asanaDefects.loggedOn, range.from), lte(schema.asanaDefects.loggedOn, range.to))),
    db.select().from(schema.asanaDefects).where(and(eq(schema.asanaDefects.board, "accurance_missed"), gte(schema.asanaDefects.loggedOn, range.from), lte(schema.asanaDefects.loggedOn, range.to))),
    db.select({ at: schema.asanaDefects.syncedAt }).from(schema.asanaDefects).limit(1),
  ]);
  const mine = (rows: Row[]) => (analyst ? rows.filter((r) => r.analyst?.toLowerCase() === analyst.toLowerCase()) : rows);
  return { missed: summarizeDefects(mine(missed), range), accurance: summarizeDefects(mine(accurance), range), syncedAt: synced[0]?.at ?? null };
}
