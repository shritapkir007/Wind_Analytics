// "All Asana sites" tab of the Sites page (decision 7 Dec): every site with open Asana work, with
// its customer(s), inspection type(s) and analysis team(s), so a lead can copy the names (e.g. to
// give a third-party team such as Accurance access). Built from the open tasks stored on each sync.
// Pure, safe to import anywhere.

import { norm } from "./asana/boards";
import { shortType } from "./priority";

/** An open Asana task, reduced to what the site list needs. */
export interface DirTask {
  board: string;
  section: string;
  site: string | null;
  client: string | null;
  inspectionType: string | null;
  analysisTeam: string | null;
  /** The WTG's Insights link (Core Insights Link, else Insights link). */
  insightsUrl?: string | null;
  /** When the task was created in Asana (YYYY-MM-DD): newer tasks are the more recent inspection. */
  createdOn?: string | null;
}

/** work = Prescreen / Analysis / FQC of the Wind Analysis Pipeline; all = every open task the app reads. */
export type DirScope = "work" | "all";

export interface DirSite {
  /** As written in Asana (the most used spelling when tasks differ only in case or spacing). */
  site: string;
  /** Most tasks first. */
  customers: string[];
  /** "External", "Internal", "ZDT", … (External / Internal / ZDT first). */
  types: string[];
  teams: string[];
  prescreen: number;
  analysis: number;
  fqc: number;
  /** Open tasks on the Wind – Quality Issues board. */
  qi: number;
  /** Open tasks in the scope. */
  tasks: number;
  /**
   * One Insights link per site inspection, most recent first by the newest task's Asana created
   * date (a site can have several). Each opens the inspection's Assets list in Insights.
   */
  insights: string[];
}

/**
 * The site inspection page in Insights (Inspections › <site>, the Assets list) for a WTG's Core
 * Insights Link. WTGs of one site inspection share /inspections/<mission>/<site inspection>; the
 * page is .../assets?view=list&tab=assets&assetClass=Wind&oid=<organisation> (address given by
 * the user, 8 Dec 2026). Without /assets Insights does not show the list, and with the
 * assetInspectionId it opens that one WTG. Other links (e.g. the per-mission share link): null.
 */
export function siteInsightsUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const m = u.pathname.match(/^\/inspections\/([A-Za-z0-9]+)\/([A-Za-z0-9]+)(?:\/|$)/);
  if (u.protocol !== "https:" || !m) return null;
  const q = new URLSearchParams({ view: "list", tab: "assets", assetClass: "Wind" });
  const oid = u.searchParams.get("oid");
  if (oid) q.set("oid", oid);
  return `https://${u.host}/inspections/${m[1]}/${m[2]}/assets?${q}`;
}

const TYPE_ORDER = ["External", "Internal", "ZDT"];
const byTypeOrder = (a: string, b: string) => (TYPE_ORDER.indexOf(a) + 1 || 99) - (TYPE_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b);
const PIPELINE_SECTIONS = ["prescreen", "analysis", "fqc"];

export const inScope = (t: Pick<DirTask, "board" | "section">, scope: DirScope) => scope === "all" || (t.board === "pipeline" && PIPELINE_SECTIONS.includes(norm(t.section)));

const ranked = (c: Map<string, number>) => [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v);
const bump = (c: Map<string, number>, v: string | null | undefined) => {
  const k = v?.trim();
  if (k) c.set(k, (c.get(k) ?? 0) + 1);
};

/** One row per site (same name ignoring case, spaces and punctuation), sorted by customer then site. */
export function buildSiteDirectory(tasks: DirTask[], scope: DirScope = "work"): DirSite[] {
  const acc = new Map<string, { names: Map<string, number>; customers: Map<string, number>; types: Map<string, number>; teams: Map<string, number>; insights: Map<string, { url: string; on: string }>; prescreen: number; analysis: number; fqc: number; qi: number; tasks: number }>();
  for (const t of tasks) {
    const key = t.site?.trim() ? norm(t.site) : "";
    if (!key || !inScope(t, scope)) continue;
    let a = acc.get(key);
    if (!a) acc.set(key, (a = { names: new Map(), customers: new Map(), types: new Map(), teams: new Map(), insights: new Map(), prescreen: 0, analysis: 0, fqc: 0, qi: 0, tasks: 0 }));
    bump(a.names, t.site);
    bump(a.customers, t.client);
    bump(a.types, t.inspectionType ? shortType(t.inspectionType) : null);
    bump(a.teams, t.analysisTeam);
    const site = siteInsightsUrl(t.insightsUrl);
    if (site) {
      const on = t.createdOn ?? "";
      const cur = a.insights.get(site);
      if (!cur || on > cur.on) a.insights.set(site, { url: site, on });
    }
    const sec = norm(t.section);
    if (t.board === "pipeline" && sec === "prescreen") a.prescreen++;
    if (t.board === "pipeline" && sec === "analysis") a.analysis++;
    if (t.board === "pipeline" && sec === "fqc") a.fqc++;
    if (t.board === "qi") a.qi++;
    a.tasks++;
  }
  return [...acc.values()]
    .map((a) => ({
      site: [...a.names.entries()].sort((x, y) => y[1] - x[1])[0][0], // most used spelling; on a tie, the first seen
      customers: ranked(a.customers),
      types: [...a.types.keys()].sort(byTypeOrder),
      teams: ranked(a.teams),
      prescreen: a.prescreen,
      analysis: a.analysis,
      fqc: a.fqc,
      qi: a.qi,
      tasks: a.tasks,
      insights: [...a.insights.values()].sort((x, y) => y.on.localeCompare(x.on) || x.url.localeCompare(y.url)).map((v) => v.url),
    }))
    .sort((x, y) => (x.customers[0] ?? "~").localeCompare(y.customers[0] ?? "~") || x.site.localeCompare(y.site));
}

/** An open pipeline / Quality Issues task, reduced to what a priority site's links need. */
export interface LinkTask {
  board: string;
  site: string | null;
  inspectionType?: string | null;
  insightsUrl?: string | null;
  createdOn?: string | null;
}

export interface PriorityLinks {
  /** One Insights link per site inspection, most recent first (as on the All Asana sites tab). */
  insights: string[];
  /** Open tasks the explorer link lists. */
  tasks: number;
  /** The site's open tasks in the Asana explorer; null when no Asana site is matched. */
  href: string | null;
}

/**
 * Links for one priority site: its matched Asana site's open tasks on the Wind Analysis Pipeline
 * and Wind – Quality Issues boards (the boards its counts come from), only of the picked
 * inspection type when one is set. The explorer link lists those tasks in every section and status.
 */
export function prioritySiteLinks(asanaSite: string | null | undefined, type: string | null | undefined, tasks: LinkTask[]): PriorityLinks {
  const key = asanaSite?.trim() ? norm(asanaSite) : "";
  if (!key) return { insights: [], tasks: 0, href: null };
  const want = type?.trim() ? norm(type) : null;
  const mine = tasks.filter((t) => (t.board === "pipeline" || t.board === "qi") && t.site && norm(t.site) === key && (!want || norm(shortType(t.inspectionType ?? "")) === want));
  const insights = new Map<string, string>();
  for (const t of mine) {
    const url = siteInsightsUrl(t.insightsUrl);
    const on = t.createdOn ?? "";
    if (url && !(insights.get(url)! > on)) insights.set(url, on);
  }
  const p = new URLSearchParams({ site: asanaSite!.trim(), raised: "include" });
  p.append("board", "pipeline");
  p.append("board", "qi");
  // the explorer filters on the type as written in Asana ("Blade External", …)
  if (want) for (const v of [...new Set(mine.map((t) => t.inspectionType?.trim() ?? "").filter(Boolean))].sort()) p.append("type", v);
  return {
    insights: [...insights].sort((x, y) => y[1].localeCompare(x[1]) || x[0].localeCompare(y[0])).map(([u]) => u),
    tasks: mine.length,
    href: `/asana?${p}`,
  };
}

export const DIR_FILTER_KEYS = ["customer", "type", "team"] as const;
export type DirFilterKey = (typeof DIR_FILTER_KEYS)[number];
export type DirFilters = Partial<Record<DirFilterKey, string[]>> & { q?: string };

const FIELD: Record<DirFilterKey, (s: DirSite) => string[]> = {
  customer: (s) => (s.customers.length ? s.customers : [""]),
  type: (s) => (s.types.length ? s.types : [""]),
  team: (s) => (s.teams.length ? s.teams : [""]),
};
/** "_none" = not set in Asana. */
export const dirValueKey = (v: string) => norm(v) || "_none";

/** A site matches a field when any of its values is picked. */
export function filterDirectory(rows: DirSite[], f: DirFilters, skip?: DirFilterKey): DirSite[] {
  const q = norm(f.q ?? "");
  return rows.filter((s) => {
    for (const k of DIR_FILTER_KEYS) {
      if (k === skip || !f[k]?.length) continue;
      if (!FIELD[k](s).some((v) => f[k]!.includes(dirValueKey(v)))) return false;
    }
    return !q || norm([s.site, ...s.customers].join(" ")).includes(q);
  });
}

/** Values of one field with how many sites (matching the other filters) have each. */
export function dirOptions(rows: DirSite[], f: DirFilters, k: DirFilterKey) {
  const out = new Map<string, { value: string; label: string; n: number }>();
  for (const s of filterDirectory(rows, f, k))
    for (const v of new Set(FIELD[k](s))) {
      const key = dirValueKey(v);
      const o = out.get(key) ?? { value: key, label: key === "_none" ? "(not set)" : v, n: 0 };
      o.n++;
      out.set(key, o);
    }
  for (const v of f[k] ?? []) if (!out.has(v)) out.set(v, { value: v, label: rows.flatMap(FIELD[k]).find((x) => dirValueKey(x) === v) || "(not set)", n: 0 });
  return [...out.values()].sort((a, b) => (a.value === "_none" ? 1 : b.value === "_none" ? -1 : a.label.localeCompare(b.label)));
}

/** Tab-separated, with a header: pastes into a spreadsheet as columns. */
export function directoryTsv(rows: DirSite[]): string {
  const line = (cells: (string | number)[]) => cells.map((c) => String(c).replace(/[\t\r\n]+/g, " ")).join("\t");
  return [line(["Site", "Customer", "Inspection type", "Analysis team", "Prescreen", "Analysis", "FQC", "QI", "Open tasks", "Insights link"]), ...rows.map((s) => line([s.site, s.customers.join(", "), s.types.join(", "), s.teams.join(", "), s.prescreen, s.analysis, s.fqc, s.qi, s.tasks, s.insights.join(" ")]))].join("\n");
}

/** The Asana explorer showing exactly the tasks a row counts (same site, same scope, every status). */
export function siteExplorerHref(site: string, scope: DirScope): string {
  const p = new URLSearchParams({ site, raised: "include" });
  if (scope === "all") p.set("board", "all");
  else p.set("inwork", "1");
  return `/asana?${p}`;
}
