// "Wind-Inventory Count – 2026": one tab per Asana tracker (row 3 = Month, Date, Day, Week, then one
// column per section), plus the "Priority" tab of customer sites. Read-only.

import type { Issue } from "../../types";
import { SHEET_TRACKERS as TRACKERS } from "../../pipeline";
import { clean, hashOf, headerIndex, parseDayFirst, parseNumber, type Grid } from "../normalize";

const SRC = "inventory";

export interface PipelineRow {
  tracker: string;
  stage: string;
  date: string;
  count: number;
  updatedBy: string | null;
  updatedAt: string | null;
  hash: string;
}

/**
 * Daily counts per tracker and stage. The sheet keeps a row for every day of the year, so an
 * all-zero row can mean "not updated" (weekends, holidays) or "this pipeline is empty".
 * Rule (checked against the sheet on 1 Dec 2026): a day is an update day when at least
 * UPDATE_QUORUM of the trackers have numbers on it. On update days every tracker's row counts,
 * zeros included; on other days only trackers with numbers count (e.g. a Saturday when only the
 * Skyspecs tab was filled). Days after `today` are ignored.
 */
export const UPDATE_QUORUM = 4;

export function parsePipeline(tabs: Record<string, Grid>, today: string): { rows: PipelineRow[]; issues: Issue[] } {
  const rows: PipelineRow[] = [];
  const issues: Issue[] = [];
  const perTracker: { t: (typeof TRACKERS)[number]; days: Map<string, { stage: string; count: number }[]> }[] = [];
  for (const t of TRACKERS) {
    const grid = tabs[t.tab];
    if (!grid) {
      issues.push({ source: SRC, tab: t.tab, rowRef: "tab", severity: "warning", code: "missing_tab", message: `Tab "${t.tab}" not found` });
      continue;
    }
    const hr = grid.findIndex((r, i) => i < 10 && headerIndex(r ?? [], "Date") >= 0 && headerIndex(r ?? [], "Month") >= 0);
    if (hr < 0) {
      issues.push({ source: SRC, tab: t.tab, rowRef: "header", severity: "error", code: "no_header", message: `${t.tab}: header row with Month and Date not found` });
      continue;
    }
    const header = grid[hr];
    const dateCol = headerIndex(header, "Date");
    const cols = t.stages.filter((s) => s.header).map((s) => ({ s, c: headerIndex(header, s.header) }));
    for (const { s, c } of cols)
      if (c < 0) issues.push({ source: SRC, tab: t.tab, rowRef: "header", severity: "warning", code: "missing_stage", message: `${t.tab}: column "${s.header}" not found` });
    const days = new Map<string, { stage: string; count: number }[]>();
    for (let r = hr + 1; r < grid.length; r++) {
      const row = grid[r] ?? [];
      const date = parseDayFirst(row[dateCol]);
      if (!date || date > today) continue;
      const vals = cols.filter((x) => x.c >= 0).map(({ s, c }) => {
        const n = parseNumber(row[c]);
        if (!n.ok) issues.push({ source: SRC, tab: t.tab, rowRef: `row ${r + 1}`, severity: "warning", code: "not_a_number", message: `${t.tab} row ${r + 1}: "${clean(row[c])}" in ${s.header} is not a number` });
        return { stage: s.id, count: n.value };
      });
      days.set(date, vals);
    }
    perTracker.push({ t, days });
  }
  const filled = new Map<string, number>();
  for (const { days } of perTracker) for (const [d, v] of days) if (v.some((x) => x.count !== 0)) filled.set(d, (filled.get(d) ?? 0) + 1);
  for (const { t, days } of perTracker) {
    for (const [date, vals] of days) {
      const hasNumbers = vals.some((x) => x.count !== 0);
      if (!hasNumbers && (filled.get(date) ?? 0) < UPDATE_QUORUM) continue;
      for (const v of vals) {
        const rec = { tracker: t.id, stage: v.stage, date, count: v.count };
        rows.push({ ...rec, updatedBy: null, updatedAt: null, hash: hashOf(rec) });
      }
    }
  }
  return { rows, issues };
}

export interface PrioritySiteRow {
  id: string;
  site: string;
  wtgs: number | null;
  customer: string;
  prescreen: string;
  analysis: string;
  fqc: string;
  requestedBy: string;
  sla: string;
  status: string;
  comments: string;
  etd: string | null;
  sortOrder: number;
  updatedBy: string | null;
  updatedAt: string | null;
  hash: string;
}

export function parsePriority(grid: Grid): PrioritySiteRow[] {
  const hr = grid.findIndex((r, i) => i < 10 && headerIndex(r ?? [], "Priority Site") >= 0);
  if (hr < 0) throw new Error(`Priority: header row with "Priority Site" not found`);
  const h = grid[hr];
  const col = (...n: string[]) => headerIndex(h, ...n);
  const c = {
    site: col("Priority Site"),
    wtgs: col("Number of Wtgs Active"),
    customer: col("Customer"),
    prescreen: col("Prescreen"),
    analysis: col("Analysis"),
    fqc: col("FQC"),
    req: col("Request from - Ops Coordinator", "Request from"),
    sla: col("SLA"),
    status: col("Status"),
    comments: col("Comments"),
    etd: col("ETD"),
  };
  const get = (row: string[], i: number) => (i >= 0 ? clean(row[i]) : "");
  const out: PrioritySiteRow[] = [];
  for (let r = hr + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const site = get(row, c.site);
    if (!site || /^(grand )?total$/i.test(site)) continue; // the tab ends with a "Total" row
    const n = parseNumber(get(row, c.wtgs));
    const rec = {
      id: `sheet-${r + 1}`,
      site,
      wtgs: get(row, c.wtgs) && n.ok ? n.value : null,
      customer: get(row, c.customer),
      prescreen: get(row, c.prescreen).replace(/^-+$/, ""),
      analysis: get(row, c.analysis).replace(/^-+$/, ""),
      fqc: get(row, c.fqc).replace(/^-+$/, ""),
      requestedBy: get(row, c.req),
      sla: get(row, c.sla).replace(/^-+$/, ""),
      status: get(row, c.status),
      comments: get(row, c.comments),
      etd: parseDayFirst(get(row, c.etd)),
      sortOrder: r,
    };
    out.push({ ...rec, updatedBy: null, updatedAt: null, hash: hashOf(rec) });
  }
  return out;
}
