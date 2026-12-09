// Priority sites (decision 4 Dec): the list is kept in the app by leads (it used to be the "Priority"
// tab of the Wind-Inventory Count sheet); the WTG counts per stage are read live from Asana.
// Pure, safe to import anywhere.

import { isRaisedStatus, norm } from "./asana/boards";

/** An open Asana task, reduced to what the site counts need. */
export interface SiteTask {
  board: string;
  site: string | null;
  section: string;
  /** Subtask Status (pipeline). */
  status?: string | null;
  wtg?: string | null;
  inspectionType?: string | null;
  /** Asana "Client" (e.g. "Envision India"). */
  client?: string | null;
}

export type SiteMatch =
  /** A lead picked the Asana site. */
  | "set"
  /** The site name is an Asana site (ignoring case, spaces and punctuation). */
  | "exact"
  /** Exactly one Asana site contains the name (or is contained in it). */
  | "name"
  /** Several Asana sites fit the name: a lead has to pick one. */
  | "ambiguous"
  /** No open Asana task has this site. */
  | "none";

export interface SiteCounts {
  asanaSite: string | null;
  match: SiteMatch;
  /** The Asana sites that fit the name (for "ambiguous"). */
  candidates: string[];
  /** Asana sites that fit the name but whose tasks are all another customer's (not counted). */
  otherCustomer?: string[];
  /** Prescreen / Analysis / FQC count only WTGs being worked: not those with a quality issue. */
  prescreen: number;
  analysis: number;
  fqc: number;
  /** Open tasks on the Wind – Quality Issues board for the site (these WTGs count here only). */
  qi: number;
  /** WTGs still being worked: Prescreen + Analysis + FQC (as in the old sheet). */
  wtgs: number;
  /** Inspection types of the site's open tasks ("External", "Internal", "ZDT", …). */
  types: string[];
}

/** Inspection types a lead can pick for a priority site (short names, as shown in the app). */
export const INSPECTION_TYPES = ["External", "Internal", "ZDT"] as const;
const TYPE_ORDER: readonly string[] = INSPECTION_TYPES;
/** "Blade External" → "External". */
export const shortType = (t: string) => t.trim().replace(/^blade\s+/i, "").replace(/^zdt$/i, "ZDT");

/** Which Asana site a priority site is. */
/**
 * Whether a priority site's customer ("GE", "Envision") can be an Asana client ("GE Vernova",
 * "Envision India"): the same first word, or one name starting with the other. Unknown on either
 * side fits.
 */
export function sameCustomer(customer: string | null | undefined, client: string | null | undefined): boolean {
  const a = norm(customer ?? "");
  const b = norm(client ?? "");
  if (!a || !b) return true;
  const first = (v: string) => v.trim().toLowerCase().split(/[^a-z0-9]+/).find(Boolean) ?? "";
  return first(customer!) === first(client!) || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
}

/**
 * The Asana site for a priority site. A lead's pick wins, then the same name; else the one Asana
 * site whose name contains the site name or is contained in it. `fitsCustomer` (when given) drops
 * name-only candidates that are another customer's site: "Torrent Gujurat" (GE) is not Envision's
 * "Torrent" (9 Dec 2026).
 */
export function matchSite(name: string, picked: string | null | undefined, sites: string[], fitsCustomer?: (site: string) => boolean): { site: string | null; match: SiteMatch; candidates: string[]; otherCustomer?: string[] } {
  if (picked?.trim()) return { site: picked.trim(), match: "set", candidates: [] };
  const n = norm(name);
  if (!n) return { site: null, match: "none", candidates: [] };
  const exact = sites.find((s) => norm(s) === n);
  if (exact) return { site: exact, match: "exact", candidates: [] };
  // "Cleanmax Babra- P-8003" is the Asana site "Envision- Cleanmax Babra- P-8003"; very short
  // Asana names ("BBWF1") only count when the whole name is that short too.
  const byName = sites.filter((s) => {
    const k = norm(s);
    return k.length >= 4 && (k.includes(n) || (n.includes(k) && k.length >= Math.min(6, n.length)));
  });
  const fits = fitsCustomer ? byName.filter(fitsCustomer) : byName;
  const other = byName.filter((s) => !fits.includes(s)).sort();
  const otherCustomer = other.length ? other : undefined;
  if (fits.length === 1) return { site: fits[0], match: "name", candidates: [], otherCustomer };
  if (fits.length > 1) return { site: null, match: "ambiguous", candidates: fits.sort(), otherCustomer };
  return { site: null, match: "none", candidates: [], otherCustomer };
}

/** Live counts for one priority site; with `type` ("External", …) only tasks of that inspection type count. */
export function siteCounts(name: string, picked: string | null | undefined, tasks: SiteTask[], sites = distinctSites(tasks), type?: string | null, customer?: string | null): SiteCounts {
  // a name-only match must be a site of this customer: some task's client fits, or none has one
  const fitsCustomer = customer?.trim()
    ? (site: string) => {
        const clients = tasks.filter((t) => t.site && norm(t.site) === norm(site) && t.client?.trim()).map((t) => t.client!);
        return clients.length === 0 || clients.some((c) => sameCustomer(customer, c));
      }
    : undefined;
  const m = matchSite(name, picked, sites, fitsCustomer);
  const key = m.site ? norm(m.site) : null;
  const want = type?.trim() ? norm(type) : null;
  const mine = key ? tasks.filter((t) => t.site && norm(t.site) === key && (!want || norm(shortType(t.inspectionType ?? "")) === want)) : [];
  // A WTG with a quality issue counts in QI only: its pipeline task has a status other than
  // Priority / In Progress / Not Started (e.g. "Quality Issue"), or the WTG is open on the QI board.
  const qiWtgs = new Set(mine.filter((t) => t.board === "qi" && t.wtg?.trim()).map((t) => norm(t.wtg!)));
  const working = mine.filter((t) => t.board === "pipeline" && !isRaisedStatus(t.status) && !(t.wtg?.trim() && qiWtgs.has(norm(t.wtg))));
  const inSection = (sec: string) => working.filter((t) => norm(t.section) === sec).length;
  const prescreen = inSection("prescreen");
  const analysis = inSection("analysis");
  const fqc = inSection("fqc");
  return {
    asanaSite: m.site,
    match: m.match,
    candidates: m.candidates,
    otherCustomer: m.otherCustomer,
    prescreen,
    analysis,
    fqc,
    qi: mine.filter((t) => t.board === "qi").length,
    wtgs: prescreen + analysis + fqc,
    types: [...new Set(mine.map((t) => (t.inspectionType?.trim() ? shortType(t.inspectionType) : "")).filter(Boolean))].sort(
      (a, b) => (TYPE_ORDER.indexOf(a) + 1 || 99) - (TYPE_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b),
    ),
  };
}

export function distinctSites(tasks: SiteTask[]): string[] {
  const out = new Map<string, string>();
  for (const t of tasks) if (t.site?.trim() && !out.has(norm(t.site))) out.set(norm(t.site), t.site.trim());
  return [...out.values()].sort((a, b) => a.localeCompare(b));
}

// ---------------------------------------------------------------------------------------------
// Filters on the Priority sites page.

/**
 * Not marked complete (nor on hold: a held site is often waiting for data), yet Asana has nothing open for it (no WTG in Prescreen / Analysis / FQC
 * and no open quality issue): probably finished. Only a hint, a lead confirms with "Mark complete"
 * (no open tasks can also mean the data has not reached Asana yet). Never when Asana has not been
 * read, or when several Asana sites fit.
 */
export function readyToClose(s: Pick<FilterableSite, "status" | "live">, done: (status: string) => boolean): boolean {
  return s.live.asanaRead !== false && !done(s.status) && !/hold/i.test(s.status) && s.live.match !== "ambiguous" && s.live.wtgs === 0 && !s.live.qi;
}

/** A priority site as the filters see it. */
export interface FilterableSite {
  site: string;
  customer: string;
  requestedBy: string;
  sla: string;
  status: string;
  comments: string;
  etd: string | null;
  live: Pick<SiteCounts, "asanaSite" | "match" | "wtgs"> & { types?: string[]; qi?: number; asanaRead?: boolean };
  /** The finish forecast (lib/forecast.ts). */
  forecast?: { state: string };
}

export const SITE_FILTER_KEYS = ["status", "customer", "type", "by", "sla"] as const;
export type SiteFilterKey = (typeof SITE_FILTER_KEYS)[number];

export interface SiteFilters extends Partial<Record<SiteFilterKey, string[]>> {
  /** overdue = ETD passed and not complete; soon = due within 2 days; none = no ETD; risk = the forecast misses the ETD (or nothing finished lately). */
  etd?: "overdue" | "soon" | "none" | "risk";
  /** wtgs = open WTGs in Asana; none = no open WTGs; pick = several Asana sites fit; close = not complete but nothing open in Asana. */
  asana?: "wtgs" | "none" | "pick" | "close";
  q?: string;
}

/** A field's values for one site (inspection type can have several; none = "(not set)"). */
const FIELD: Record<SiteFilterKey, (s: FilterableSite) => string[]> = {
  status: (s) => [s.status],
  customer: (s) => [s.customer],
  type: (s) => (s.live.types?.length ? s.live.types : [""]),
  by: (s) => [s.requestedBy],
  sla: (s) => [s.sla],
};

/** One value per spelling ("In-progress" and "In progress" are the same); "_none" = not set ("", "--"). */
export const siteValueKey = (v: string) => norm(v) || "_none";

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function etdState(s: Pick<FilterableSite, "etd" | "status">, today: string, done: (status: string) => boolean): "overdue" | "soon" | "later" | "none" {
  if (!s.etd) return "none";
  if (done(s.status)) return "later";
  if (s.etd < today) return "overdue";
  return s.etd <= addDays(today, 2) ? "soon" : "later";
}

/**
 * Will miss its ETD on the current pace (forecast at risk), or has an ETD still ahead but no WTG
 * finished lately (stalled). Overdue sites are under "Overdue".
 */
export function atRisk(s: Pick<FilterableSite, "etd" | "forecast">): boolean {
  return s.forecast?.state === "at_risk" || (s.forecast?.state === "stalled" && Boolean(s.etd));
}

export function filterSites<T extends FilterableSite>(rows: T[], f: SiteFilters, today: string, done: (status: string) => boolean, skip?: SiteFilterKey): T[] {
  const q = norm(f.q ?? "");
  return rows.filter((s) => {
    for (const k of SITE_FILTER_KEYS) {
      if (k === skip || !f[k]?.length) continue;
      if (!FIELD[k](s).some((v) => f[k]!.includes(siteValueKey(v)))) return false;
    }
    if (f.etd === "risk" ? !atRisk(s) : f.etd && etdState(s, today, done) !== f.etd) return false;
    if (f.asana === "wtgs" && !(s.live.match !== "ambiguous" && s.live.wtgs > 0)) return false;
    if (f.asana === "none" && !(s.live.match !== "ambiguous" && s.live.wtgs === 0)) return false;
    if (f.asana === "pick" && s.live.match !== "ambiguous") return false;
    if (f.asana === "close" && !readyToClose(s, done)) return false;
    if (q && !norm([s.site, s.customer, s.requestedBy, s.comments, s.live.asanaSite ?? "", ...(s.live.types ?? [])].join(" ")).includes(q)) return false;
    return true;
  });
}

/** Values of one field with how many sites (matching the other filters) have each. */
export function siteOptions<T extends FilterableSite>(rows: T[], f: SiteFilters, k: SiteFilterKey, today: string, done: (status: string) => boolean) {
  const out = new Map<string, { value: string; label: string; n: number }>();
  for (const s of filterSites(rows, f, today, done, k)) {
    for (const v of new Set(FIELD[k](s).map((x) => x.trim()))) {
      const key = siteValueKey(v);
      const o = out.get(key) ?? { value: key, label: key === "_none" ? "(not set)" : v, n: 0 };
      o.n++;
      out.set(key, o);
    }
  }
  // keep picked values listed even when nothing matches them now
  for (const v of f[k] ?? []) if (!out.has(v)) out.set(v, { value: v, label: rows.flatMap((s) => FIELD[k](s).map((x) => x.trim())).find((x) => siteValueKey(x) === v) || "(not set)", n: 0 });
  return [...out.values()].sort((a, b) => (a.value === "_none" ? 1 : b.value === "_none" ? -1 : a.label.localeCompare(b.label)));
}
