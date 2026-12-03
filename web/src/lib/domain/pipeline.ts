import "server-only";
import { asc, desc, gte } from "drizzle-orm";
import { getDb, schema } from "../db";
import { addDays } from "./dates";
import { getPipelineSource, type PipelineSource } from "./settings";
import { SHEET_TRACKERS, TRACKERS, isDone, type Tracker } from "../pipeline";

export interface StageView {
  id: string;
  label: string;
  count: number;
  prev: number | null;
}

export interface TrackerView {
  tracker: Tracker;
  /** Day of the latest count (counts carry forward until the next one). */
  asOf: string | null;
  prevDate: string | null;
  /** WTGs (QIs, items) currently in the tracker: the sum of its stages. */
  total: number;
  prevTotal: number | null;
  stages: StageView[];
  /** Total per counted day, oldest first. */
  series: { date: string; total: number }[];
  updatedBy: string | null;
  updatedAt: string | null;
  /** Asana only: open tasks left out because they are not in active work (status not Priority / In Progress / Not Started). */
  raised?: number;
}

type Row = typeof schema.pipelineCounts.$inferSelect;

/** Pure: build the per-tracker view from count rows (any order). */
export function buildPipeline(rows: Row[], today: string, trackers: Tracker[] = SHEET_TRACKERS): TrackerView[] {
  return trackers.map((t) => {
    const mine = rows.filter((r) => r.tracker === t.id && r.date <= today);
    const dates = [...new Set(mine.map((r) => r.date))].sort();
    const asOf = dates.at(-1) ?? null;
    const prevDate = dates.at(-2) ?? null;
    const at = (d: string | null) => new Map(mine.filter((r) => r.date === d).map((r) => [r.stage, r]));
    const cur = at(asOf);
    const prev = at(prevDate);
    const stages = t.stages.map((s) => ({ id: s.id, label: s.label, count: cur.get(s.id)?.count ?? 0, prev: prevDate ? (prev.get(s.id)?.count ?? 0) : null }));
    const byDate = new Map<string, number>();
    for (const r of mine) byDate.set(r.date, (byDate.get(r.date) ?? 0) + r.count);
    const latest = [...cur.values()].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0];
    return {
      tracker: t,
      asOf,
      prevDate,
      total: stages.reduce((a, s) => a + s.count, 0),
      prevTotal: prevDate ? stages.reduce((a, s) => a + (s.prev ?? 0), 0) : null,
      stages,
      series: dates.map((d) => ({ date: d, total: byDate.get(d)! })),
      updatedBy: latest?.updatedBy ?? null,
      updatedAt: latest?.updatedAt ?? null,
    };
  });
}

/** Asana counts in the shape of pipeline rows ("_…" diagnostic stages left out). */
async function asanaRows(since: string): Promise<Row[]> {
  const db = await getDb();
  const rows = await db.select().from(schema.asanaCounts).where(gte(schema.asanaCounts.date, since));
  return rows.filter((r) => !r.stage.startsWith("_")).map((r) => ({ tracker: r.tracker, stage: r.stage, date: r.date, count: r.count, updatedBy: "Asana", updatedAt: r.capturedAt, hash: "" }));
}

/**
 * The pipeline cards. Source "sheet": Inventory sheet / in-app counts. Source "asana": Asana counts,
 * with the sheet's history kept for the days before Asana was first read.
 */
export async function pipelineView(today: string, days = 60, source?: PipelineSource) {
  const db = await getDb();
  const since = addDays(today, -days);
  const sheet = await db.select().from(schema.pipelineCounts).where(gte(schema.pipelineCounts.date, since)).orderBy(asc(schema.pipelineCounts.date));
  if ((source ?? (await getPipelineSource())) !== "asana") return buildPipeline(sheet, today);
  const asana = (await asanaRows(since)).filter((r) => SHEET_TRACKERS.some((t) => t.id === r.tracker));
  const firstAsana = new Map<string, string>();
  for (const r of asana) if (!firstAsana.has(r.tracker) || r.date < firstAsana.get(r.tracker)!) firstAsana.set(r.tracker, r.date);
  const history = sheet.filter((r) => !firstAsana.has(r.tracker) || r.date < firstAsana.get(r.tracker)!);
  return withRaised(buildPipeline([...history, ...asana], today), today);
}

/** Adds how many open tasks each Asana card left out as not in active work (latest count). */
async function withRaised(views: TrackerView[], today: string): Promise<TrackerView[]> {
  const db = await getDb();
  const rows = (await db.select().from(schema.asanaCounts).where(gte(schema.asanaCounts.date, addDays(today, -30)))).filter((r) => r.stage === "_raised" && r.date <= today);
  return views.map((v) => {
    if (!v.asOf) return v;
    const r = rows.find((x) => x.tracker === v.tracker.id && x.date === v.asOf);
    return { ...v, raised: r?.count ?? 0 };
  });
}

/** Quality & audit boards (Asana only). */
export async function asanaPanelsView(today: string, days = 60) {
  return buildPipeline(await asanaRows(addDays(today, -days)), today, TRACKERS.filter((t) => t.source === "asana"));
}

export interface CompareRow {
  stage: string;
  label: string;
  /** Asana count compared with the sheet: the morning count when there is one, else the latest. */
  asana: number | null;
  /** Latest Asana count of the day. */
  now: number | null;
  sheet: number | null;
}
export interface CompareTracker {
  tracker: Tracker;
  asanaAt: string | null;
  sheetDate: string | null;
  rows: CompareRow[];
  asanaTotal: number | null;
  asanaNowTotal: number | null;
  sheetTotal: number | null;
  /** "morning": compared at the morning count time (like the sheet); "latest": no morning count yet. */
  basis: "morning" | "latest";
}

/** Parallel run: latest Asana count next to the latest Inventory-sheet count, per tracker and stage. */
export async function compareSources(today: string): Promise<{ trackers: CompareTracker[]; diagnostics: { tracker: string; stage: string; count: number }[]; lastRead: string | null }> {
  const db = await getDb();
  const since = addDays(today, -30);
  const [asana, sheet] = await Promise.all([
    db.select().from(schema.asanaCounts).where(gte(schema.asanaCounts.date, since)),
    db.select().from(schema.pipelineCounts).where(gte(schema.pipelineCounts.date, since)),
  ]);
  const latest = <T extends { tracker: string; date: string }>(rows: T[], tracker: string) => {
    const mine = rows.filter((r) => r.tracker === tracker);
    const d = mine.reduce<string | null>((m, r) => (!m || r.date > m ? r.date : m), null);
    return { date: d, rows: mine.filter((r) => r.date === d) };
  };
  const trackers = SHEET_TRACKERS.map((t) => {
    const a = latest(asana, t.id);
    const sh = latest(sheet, t.id);
    const extra = a.rows.filter((r) => r.stage.startsWith("_")).map((r) => r.stage);
    const basis: "morning" | "latest" = a.rows.length > 0 && a.rows.some((r) => r.morningAt) ? "morning" : "latest";
    const val = (r: (typeof a.rows)[number] | undefined) => (basis === "morning" ? (r?.morningCount ?? 0) : (r?.count ?? 0));
    const rows: CompareRow[] = [...t.stages.map((s) => ({ id: s.id, label: s.label })), ...extra.map((id) => ({ id, label: id === "_unsorted" ? "Not in a counted section" : id === "_raised" ? "Not in active work (On Hold, Quality Issue, QI Resolved, Review Completed, Complete) — not counted" : id }))].map(({ id, label }) => ({
      stage: id,
      label,
      asana: a.date ? val(a.rows.find((r) => r.stage === id)) : null,
      now: a.date ? (a.rows.find((r) => r.stage === id)?.count ?? 0) : null,
      sheet: sh.date && t.stages.some((s) => s.id === id && s.header) ? (sh.rows.find((r) => r.stage === id)?.count ?? 0) : null,
    }));
    const sum = (k: "asana" | "sheet" | "now") => (rows.some((r) => r[k] != null) ? rows.filter((r) => !r.stage.startsWith("_")).reduce((x, r) => x + (r[k] ?? 0), 0) : null);
    const capturedAt = a.rows.reduce<string | null>((m, r) => {
      const at = basis === "morning" ? r.morningAt : r.capturedAt;
      return at && (!m || at > m) ? at : m;
    }, null);
    return { tracker: t, asanaAt: capturedAt, sheetDate: sh.date, rows, asanaTotal: sum("asana"), asanaNowTotal: sum("now"), sheetTotal: sum("sheet"), basis };
  });
  const lastDay = asana.reduce<string | null>((m, r) => (!m || r.date > m ? r.date : m), null);
  const diagnostics = asana.filter((r) => r.date === lastDay && (r.tracker === "pipeline" || r.tracker === "qi") && r.count > 0).map((r) => ({ tracker: r.tracker, stage: r.stage, count: r.count }));
  const lastRead = asana.reduce<string | null>((m, r) => (!m || r.capturedAt > m ? r.capturedAt : m), null);
  return { trackers, diagnostics, lastRead };
}

/** Counts saved for a day, or else the latest earlier day per tracker (used to prefill entry). */
export async function countsForEntry(date: string) {
  const db = await getDb();
  const rows = await db.select().from(schema.pipelineCounts).where(gte(schema.pipelineCounts.date, addDays(date, -45)));
  const out: Record<string, { from: string | null; counts: Record<string, number> }> = {};
  for (const t of SHEET_TRACKERS) {
    const mine = rows.filter((r) => r.tracker === t.id && r.date <= date);
    const from = [...new Set(mine.map((r) => r.date))].sort().at(-1) ?? null;
    out[t.id] = { from, counts: Object.fromEntries(mine.filter((r) => r.date === from).map((r) => [r.stage, r.count])) };
  }
  return out;
}

export async function prioritySites() {
  const db = await getDb();
  const rows = await db.select().from(schema.prioritySites).orderBy(asc(schema.prioritySites.sortOrder), desc(schema.prioritySites.updatedAt));
  // open sites first, then by ETD
  return rows.sort((a, b) => Number(isDone(a.status)) - Number(isDone(b.status)) || (a.etd ?? "9999").localeCompare(b.etd ?? "9999") || a.sortOrder - b.sortOrder);
}
