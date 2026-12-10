import "server-only";
import { cache } from "react";
import { asc, desc, gt, gte, inArray } from "drizzle-orm";
import { getDb, schema } from "../db";
import { settingRow } from "../db/settings-snapshot";
import { addDays } from "./dates";
import { todayIST } from "../config";
import { PACE_DAYS, forecastSite, type Forecast } from "../forecast";
import { PIPELINE_TRACKERS, QUALITY_TRACKERS, isDone, type Tracker } from "../pipeline";
import { distinctSites, siteCounts, type SiteCounts, type SiteTask } from "../priority";
import { buildSiteDirectory, prioritySiteLinks, type DirScope, type DirSite, type PriorityLinks } from "../site-directory";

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
export function buildPipeline(rows: Row[], today: string, trackers: Tracker[] = PIPELINE_TRACKERS): TrackerView[] {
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

/**
 * Stored Asana counts since a date, read once per page render (the pipeline cards, their "raised"
 * figures and the quality panels all use them).
 */
const asanaCountRows = cache(async (since: string) => {
  const db = await getDb();
  return db.select().from(schema.asanaCounts).where(gte(schema.asanaCounts.date, since));
});

/** Asana counts in the shape of pipeline rows ("_…" diagnostic stages left out). */
async function asanaRows(since: string): Promise<Row[]> {
  const rows = await asanaCountRows(since);
  return rows.filter((r) => !r.stage.startsWith("_")).map((r) => ({ tracker: r.tracker, stage: r.stage, date: r.date, count: r.count, updatedBy: "Asana", updatedAt: r.capturedAt, hash: "" }));
}

/**
 * The pipeline cards, counted from Asana on every sync. The Wind-Inventory Count sheet is no longer
 * read (decision 4 Dec); the counts it gave before Asana was first read stay as history for the
 * trends.
 */
export async function pipelineView(today: string, days = 60) {
  const db = await getDb();
  const since = addDays(today, -days);
  const [sheet, all] = await Promise.all([
    db.select().from(schema.pipelineCounts).where(gte(schema.pipelineCounts.date, since)).orderBy(asc(schema.pipelineCounts.date)),
    asanaCountRows(since),
  ]);
  const asana = all.filter((r) => !r.stage.startsWith("_") && PIPELINE_TRACKERS.some((t) => t.id === r.tracker)).map((r) => ({ tracker: r.tracker, stage: r.stage, date: r.date, count: r.count, updatedBy: "Asana", updatedAt: r.capturedAt, hash: "" }));
  const firstAsana = new Map<string, string>();
  for (const r of asana) if (!firstAsana.has(r.tracker) || r.date < firstAsana.get(r.tracker)!) firstAsana.set(r.tracker, r.date);
  const history = sheet.filter((r) => firstAsana.has(r.tracker) && r.date < firstAsana.get(r.tracker)!);
  return withRaised(buildPipeline([...history, ...asana], today), all, today);
}

/** Adds how many open tasks each Asana card left out as not in active work (latest count). */
function withRaised(views: TrackerView[], counts: (typeof schema.asanaCounts.$inferSelect)[], today: string): TrackerView[] {
  const rows = counts.filter((r) => r.stage === "_raised" && r.date <= today);
  return views.map((v) => {
    if (!v.asOf) return v;
    const r = rows.find((x) => x.tracker === v.tracker.id && x.date === v.asOf);
    return { ...v, raised: r?.count ?? 0 };
  });
}

/** Quality & audit boards (Asana only). */
export async function asanaPanelsView(today: string, days = 60) {
  return buildPipeline(await asanaRows(addDays(today, -days)), today, QUALITY_TRACKERS);
}

/** When Asana was last read, and open tasks no tracker counts (for Data Sources). */
export async function asanaReadStatus(today: string): Promise<{ lastRead: string | null; diagnostics: { tracker: string; stage: string; count: number }[] }> {
  const db = await getDb();
  const rows = await db.select().from(schema.asanaCounts).where(gte(schema.asanaCounts.date, addDays(today, -30)));
  const lastDay = rows.reduce<string | null>((m, r) => (!m || r.date > m ? r.date : m), null);
  const diagnostics = rows.filter((r) => r.date === lastDay && (r.tracker === "pipeline" || r.tracker === "qi") && r.count > 0).map((r) => ({ tracker: r.tracker, stage: r.stage, count: r.count }));
  const lastRead = rows.reduce<string | null>((m, r) => (!m || r.capturedAt > m ? r.capturedAt : m), null);
  return { lastRead, diagnostics };
}

/** live.asanaRead: false until a sync has stored open Asana tasks (then nothing is "ready to close"). */
export type PrioritySite = typeof schema.prioritySites.$inferSelect & { live: SiteCounts & { asanaRead: boolean }; links: PriorityLinks; forecast: Forecast };

/** Open Asana tasks (pipeline + Quality Issues boards) with a site, for the priority-site counts. */
async function siteTasks() {
  const db = await getDb();
  return db
    .select({ board: schema.asanaTasks.board, site: schema.asanaTasks.site, section: schema.asanaTasks.section, status: schema.asanaTasks.status, wtg: schema.asanaTasks.wtg, inspectionType: schema.asanaTasks.inspectionType, client: schema.asanaTasks.client, insightsUrl: schema.asanaTasks.insightsUrl, createdOn: schema.asanaTasks.createdOn })
    .from(schema.asanaTasks)
    .where(inArray(schema.asanaTasks.board, ["pipeline", "qi"]));
}

/** Every site with open Asana work (the "All Asana sites" tab), and when Asana was last read. */
export async function siteDirectory(scope: DirScope): Promise<{ rows: DirSite[]; syncedAt: string | null }> {
  const db = await getDb();
  const tasks = await db
    .select({ board: schema.asanaTasks.board, section: schema.asanaTasks.section, site: schema.asanaTasks.site, client: schema.asanaTasks.client, inspectionType: schema.asanaTasks.inspectionType, analysisTeam: schema.asanaTasks.analysisTeam, insightsUrl: schema.asanaTasks.insightsUrl, createdOn: schema.asanaTasks.createdOn, syncedAt: schema.asanaTasks.syncedAt })
    .from(schema.asanaTasks);
  const syncedAt = tasks.reduce<string | null>((m, r) => (!m || r.syncedAt > m ? r.syncedAt : m), null);
  return { rows: buildSiteDirectory(tasks, scope), syncedAt };
}

function liveCounts(r: typeof schema.prioritySites.$inferSelect, tasks: SiteTask[], sites: string[]): PrioritySite["live"] {
  const c = siteCounts(r.site, r.asanaSite, tasks, sites, r.inspectionType, r.customer);
  // a picked inspection type is what the site is about, even before Asana has tasks of it
  return { ...c, types: r.inspectionType ? [r.inspectionType] : c.types, asanaRead: tasks.length > 0 };
}

/** Priority sites, open ones first (then by ETD), each with its live Asana counts. */
export async function prioritySites(): Promise<PrioritySite[]> {
  return (await prioritySitesWithNames()).sites;
}

/** Priority sites and the Asana site names (for the lead's picker), from one read of the tasks. */
export async function prioritySitesWithNames(): Promise<{ sites: PrioritySite[]; names: string[] }> {
  const db = await getDb();
  const today = todayIST();
  const [list, tasks, done, since] = await Promise.all([
    db.select().from(schema.prioritySites).orderBy(asc(schema.prioritySites.sortOrder), desc(schema.prioritySites.updatedAt)),
    siteTasks(),
    db.select({ site: schema.asanaDone.site, inspectionType: schema.asanaDone.inspectionType, doneOn: schema.asanaDone.doneOn }).from(schema.asanaDone).where(gt(schema.asanaDone.doneOn, addDays(today, -PACE_DAYS - 1))),
    settingRow("asanaDoneSince"),
  ]);
  const sites = distinctSites(tasks);
  const sinceDay = (since?.value as { date?: string } | undefined)?.date ?? null;
  const rows = list.map((r) => {
    const live = liveCounts(r, tasks, sites);
    const forecast = isDone(r.status) ? forecastSite({ asanaSite: null, remaining: 0, etd: null, today, done: [], since: null }) : forecastSite({ asanaSite: live.match === "ambiguous" ? null : live.asanaSite, type: r.inspectionType, remaining: live.wtgs + live.qi, etd: r.etd, today, done, since: sinceDay });
    return { ...r, live, links: prioritySiteLinks(live.asanaSite, r.inspectionType, tasks), forecast };
  });
  const sorted = rows.sort((a, b) => Number(isDone(a.status)) - Number(isDone(b.status)) || (a.etd ?? "9999").localeCompare(b.etd ?? "9999") || a.sortOrder - b.sortOrder);
  return { sites: sorted, names: sites };
}
