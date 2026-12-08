import "server-only";
// The full report: the sheet-based report plus the Asana chapter. Used by the Reports page and the exports.

import { buildReport, REPORT_SECTIONS, type Report, type ReportKind } from "./reports";
import { asanaSection } from "./report-asana";
import { asanaPanelsView, pipelineView } from "./pipeline";
import { defectsView } from "./defects";
import { addDays, eachDay } from "./dates";
import type { Dataset, Filter } from "./metrics";

const TONE_ORDER = { critical: 0, warning: 1, info: 2, good: 3 } as const;

export async function buildFullReport(ds: Dataset, kind: ReportKind, range: { from: string; to: string }, scope: Pick<Filter, "section" | "employee">): Promise<Report> {
  const rep = buildReport(ds, kind, range, scope);
  const startDay = addDays(range.from, -1);
  const span = [...eachDay(range.from, range.to)].length;
  const analyst = scope.employee ? ds.emp.get(scope.employee)?.name : undefined;
  const [endP, endQ, startP, startQ, cur, prev] = await Promise.all([
    pipelineView(range.to, Math.max(60, span + 2)),
    asanaPanelsView(range.to, Math.max(60, span + 2)),
    pipelineView(startDay, 60),
    asanaPanelsView(startDay, 60),
    defectsView(range, analyst),
    defectsView(rep.prev, analyst),
  ]);
  const crit = (vs: typeof endQ) => vs.filter((v) => v.tracker.id === "critical");
  const part = asanaSection({
    range,
    prev: rep.prev,
    today: ds.today,
    start: [...startP, ...crit(startQ)],
    end: [...endP, ...crit(endQ)],
    missed: cur.missed,
    accurance: cur.accurance,
    missedPrev: prev.missed,
    accurancePrev: prev.accurance,
    defectsSynced: Boolean(cur.syncedAt),
  });
  rep.kpis.push(...part.kpis);
  rep.charts.push(...part.charts);
  // keep tables grouped by chapter, in chapter order (stable within a chapter)
  const order = (s: string) => REPORT_SECTIONS.indexOf(s as (typeof REPORT_SECTIONS)[number]);
  rep.tables = [...rep.tables, ...part.tables].map((t, i) => ({ t, i })).sort((a, b) => order(a.t.section) - order(b.t.section) || a.i - b.i).map((x) => x.t);
  rep.insights = [...rep.insights, ...part.insights].map((x, i) => ({ x, i })).sort((a, b) => TONE_ORDER[a.x.tone] - TONE_ORDER[b.x.tone] || a.i - b.i).map((v) => v.x);
  if (!rep.insights.length) rep.insights.push({ tone: "good", text: "No exceptions found for this period." });
  return rep;
}
