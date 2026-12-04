// Priority sites (decision 4 Dec): the list is kept in the app by leads (it used to be the "Priority"
// tab of the Wind-Inventory Count sheet); the WTG counts per stage are read live from Asana.
// Pure, safe to import anywhere.

import { norm } from "./asana/boards";

/** An open Asana task, reduced to what the site counts need. */
export interface SiteTask {
  board: string;
  site: string | null;
  section: string;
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
  prescreen: number;
  analysis: number;
  fqc: number;
  /** Open tasks on the Wind – Quality Issues board for the site. */
  qi: number;
  /** WTGs still being worked: Prescreen + Analysis + FQC (as in the old sheet). */
  wtgs: number;
}

/** Which Asana site a priority site is. */
export function matchSite(name: string, picked: string | null | undefined, sites: string[]): { site: string | null; match: SiteMatch; candidates: string[] } {
  if (picked?.trim()) return { site: picked.trim(), match: "set", candidates: [] };
  const n = norm(name);
  if (!n) return { site: null, match: "none", candidates: [] };
  const exact = sites.find((s) => norm(s) === n);
  if (exact) return { site: exact, match: "exact", candidates: [] };
  // "Cleanmax Babra- P-8003" is the Asana site "Envision- Cleanmax Babra- P-8003"; very short
  // Asana names ("BBWF1") only count when the whole name is that short too.
  const fits = sites.filter((s) => {
    const k = norm(s);
    return k.length >= 4 && (k.includes(n) || (n.includes(k) && k.length >= Math.min(6, n.length)));
  });
  if (fits.length === 1) return { site: fits[0], match: "name", candidates: [] };
  if (fits.length > 1) return { site: null, match: "ambiguous", candidates: fits.sort() };
  return { site: null, match: "none", candidates: [] };
}

/** Live counts for one priority site. */
export function siteCounts(name: string, picked: string | null | undefined, tasks: SiteTask[], sites = distinctSites(tasks)): SiteCounts {
  const m = matchSite(name, picked, sites);
  const key = m.site ? norm(m.site) : null;
  const mine = key ? tasks.filter((t) => t.site && norm(t.site) === key) : [];
  const inSection = (sec: string) => mine.filter((t) => t.board === "pipeline" && norm(t.section) === sec).length;
  const prescreen = inSection("prescreen");
  const analysis = inSection("analysis");
  const fqc = inSection("fqc");
  return {
    asanaSite: m.site,
    match: m.match,
    candidates: m.candidates,
    prescreen,
    analysis,
    fqc,
    qi: mine.filter((t) => t.board === "qi").length,
    wtgs: prescreen + analysis + fqc,
  };
}

export function distinctSites(tasks: SiteTask[]): string[] {
  const out = new Map<string, string>();
  for (const t of tasks) if (t.site?.trim() && !out.has(norm(t.site))) out.set(norm(t.site), t.site.trim());
  return [...out.values()].sort((a, b) => a.localeCompare(b));
}
