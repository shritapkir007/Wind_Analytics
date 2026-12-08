// The Asana chapter of a report: pipeline at the start vs the end of the period, and the missed
// defects logged in it. Pure (no database) so it is unit-tested; report-full.ts loads the inputs.

import type { TrackerView } from "./pipeline";
import type { DefectSummary } from "./defects";
import type { Insight, ReportChart, ReportKpi, ReportTable } from "./reports";
import { addDays, eachDay, fmtDate, fmtRange } from "./dates";

export interface AsanaInputs {
  range: { from: string; to: string };
  prev: { from: string; to: string };
  today: string;
  /** Tracker views as they stood the day before the period starts, and at its end. */
  start: TrackerView[];
  end: TrackerView[];
  missed: DefectSummary;
  accurance: DefectSummary;
  missedPrev: DefectSummary;
  accurancePrev: DefectSummary;
  /** True once any Asana defects sync has run. */
  defectsSynced: boolean;
}

export interface AsanaPart {
  kpis: ReportKpi[];
  tables: ReportTable[];
  charts: ReportChart[];
  insights: Insight[];
}

const SECTION = "Asana pipeline & defects" as const;
/** WTG trackers of the inventory pipeline: their totals add up to "WTGs in the pipeline". */
const WTG_TRACKERS = ["ext", "int", "zdt"];
const COLOR: Record<string, string> = { ext: "var(--s1)", int: "var(--s2)", zdt: "var(--s3)" };
const pctChange = (a: number, b: number) => (b === 0 ? null : ((a - b) / b) * 100);

export function asanaSection(x: AsanaInputs): AsanaPart {
  const part: AsanaPart = { kpis: [], tables: [], charts: [], insights: [] };
  const counted = x.end.filter((v) => v.asOf);
  if (!counted.length && !x.defectsSynced) {
    part.insights.push({ tone: "info", text: "Asana has not been read yet, so the pipeline and missed-defect figures are left out (they appear after the first sync with ASANA_TOKEN)." });
    return part;
  }
  const startDay = addDays(x.range.from, -1);
  const startOf = new Map(x.start.map((v) => [v.tracker.id, v]));

  // ---------- pipeline: start vs end
  if (counted.length) {
    const rows: (string | number | null)[][] = [];
    for (const v of counted) {
      const s = startOf.get(v.tracker.id);
      const has = Boolean(s?.asOf);
      const st = new Map((s?.stages ?? []).map((g) => [g.id, g.count]));
      for (const g of v.stages) {
        const a = has ? (st.get(g.id) ?? 0) : null;
        rows.push([v.tracker.group, v.tracker.label, g.label, a, g.count, a == null ? null : g.count - a]);
      }
      const a = has ? s!.total : null;
      rows.push([v.tracker.group, v.tracker.label, `Total ${v.tracker.unit}`, a, v.total, a == null ? null : v.total - a]);
    }
    part.tables.push({
      title: "Asana pipeline: start vs end of period",
      section: SECTION,
      columns: ["Group", "Tracker", "Stage", "Start", "End", "Change"],
      rows,
      note: `Start = the last Asana count on or before ${fmtDate(startDay, true)}; End = the last count on or before ${fmtDate(x.range.to, true)}. Only tasks in active work are counted (Priority, In Progress, Not Started).`,
    });

    const wtg = (vs: TrackerView[]) => vs.filter((v) => WTG_TRACKERS.includes(v.tracker.id) && v.asOf).reduce((a, v) => a + v.total, 0);
    const endW = wtg(x.end);
    const startKnown = x.start.some((v) => WTG_TRACKERS.includes(v.tracker.id) && v.asOf);
    const startW = startKnown ? wtg(x.start) : null;
    part.kpis.push({
      label: "WTGs in the pipeline",
      value: String(endW),
      note: "External + Internal + ZDT, end of period",
      delta: { pct: startW == null ? null : pctChange(endW, startW), abs: startW == null ? null : endW - startW, upIsGood: false, label: `vs ${fmtDate(startDay)}` },
    });
    const qi = x.end.find((v) => v.tracker.id === "ext_qi");
    if (qi?.asOf) part.kpis.push({ label: "Open quality issues (Asana)", value: String(qi.total), tone: qi.total ? "warning" : "default" });
    const crit = x.end.find((v) => v.tracker.id === "critical");
    if (crit?.asOf) part.kpis.push({ label: "Critical damages open", value: String(crit.total), tone: crit.total ? "critical" : "default" });

    if (startW != null && startW > 0) {
      const ch = pctChange(endW, startW)!;
      if (Math.abs(ch) >= 10) part.insights.push({ tone: ch > 0 ? "warning" : "good", text: `WTGs in the Asana pipeline ${ch > 0 ? "grew" : "fell"} ${Math.abs(Math.round(ch))}% over the period (${startW} → ${endW}).` });
    }
    if (crit?.asOf && crit.total > 0) part.insights.push({ tone: "critical", text: `${crit.total} critical damage${crit.total === 1 ? "" : "s"} open on Asana (${crit.stages.map((g) => `${g.label} ${g.count}`).join(", ")}).` });

    // trend of the WTG trackers across the period (counts carry forward to days without a count)
    const days = [...eachDay(x.range.from, x.range.to < x.today ? x.range.to : x.today)];
    const trend = x.end.filter((v) => WTG_TRACKERS.includes(v.tracker.id) && v.series.length);
    if (days.length > 1 && trend.length) {
      part.charts.push({
        id: "asana-trend",
        title: "WTGs in the pipeline",
        subtitle: "per day, by tracker (Asana counts, carried forward)",
        type: "line",
        categories: days.map((d) => fmtDate(d)),
        series: trend.map((v) => {
          let last: number | null = null;
          let i = 0;
          const data = days.map((d) => {
            while (i < v.series.length && v.series[i].date <= d) last = v.series[i++].total;
            return last;
          });
          return { name: v.tracker.group, color: COLOR[v.tracker.id] ?? "var(--s7)", data };
        }),
        section: SECTION,
      });
    }
  }

  // ---------- missed defects logged in the period
  if (x.defectsSynced) {
    const total = x.missed.total + x.accurance.total;
    const totalP = x.missedPrev.total + x.accurancePrev.total;
    const awaiting = x.missed.awaitingReview + x.accurance.awaitingReview;
    part.kpis.push(
      { label: "Missed defects logged", value: String(total), note: `${x.missed.total} by analysts · ${x.accurance.total} Accurance`, delta: { pct: pctChange(total, totalP), abs: total - totalP, upIsGood: false, label: `vs ${fmtRange(x.prev.from, x.prev.to)}` } },
      { label: "Defects awaiting review", value: String(awaiting), tone: awaiting ? "warning" : "default" },
    );
    const merge = (a: { key: string; n: number }[], b: { key: string; n: number }[]) => {
      const m = new Map<string, [number, number]>();
      for (const t of a) m.set(t.key, [t.n, 0]);
      for (const t of b) m.set(t.key, [m.get(t.key)?.[0] ?? 0, t.n]);
      return [...m].map(([k, [p, q]]) => [k, p, q, p + q] as (string | number)[]).sort((r, s) => (s[3] as number) - (r[3] as number) || String(r[0]).localeCompare(String(s[0])));
    };
    const cols = (first: string) => [first, "Missed (analysts)", "Accurance missed", "Total"];
    part.tables.push(
      { title: "Missed defects by analyst", section: SECTION, columns: cols("Analyst"), rows: merge(x.missed.byAnalyst, x.accurance.byAnalyst), note: "Logged in the period on the Missed Defects and Accurance Missed Defects boards; the analyst is the task's assignee." },
      { title: "Missed defects by severity", section: SECTION, columns: cols("Severity"), rows: merge(x.missed.bySeverity, x.accurance.bySeverity) },
      { title: "Missed defects by defect type", section: SECTION, columns: cols("Defect type"), rows: merge(x.missed.byDefectType, x.accurance.byDefectType), note: "A defect with several types counts once under each." },
      {
        title: "Missed defect log",
        section: SECTION,
        columns: ["Logged", "Board", "Task", "WTG", "Analyst", "Work type", "Severity", "Defect type", "Reviewed"],
        rows: [...x.missed.rows.map((r) => ["Missed", r] as const), ...x.accurance.rows.map((r) => ["Accurance", r] as const)]
          .sort((a, b) => b[1].loggedOn.localeCompare(a[1].loggedOn))
          .map(([board, r]) => [r.loggedOn, board, r.name, r.wtg, r.analyst ?? "Unassigned", r.workType, r.severity, r.defectType, r.reviewed ? "Yes" : "No"]),
      },
    );
    const sev = merge(x.missed.bySeverity, x.accurance.bySeverity);
    if (sev.length)
      part.charts.push({ id: "defects-severity", title: "Missed defects by severity", subtitle: "logged in the period", type: "bar", categories: sev.map((r) => String(r[0])), series: [{ name: "Defects", color: "var(--s5)", data: sev.map((r) => r[3] as number) }], section: SECTION });
    if (totalP > 0 && total > totalP * 1.2) part.insights.push({ tone: "warning", text: `Missed defects rose from ${totalP} to ${total} compared with ${fmtRange(x.prev.from, x.prev.to)}.` });
    if (awaiting > 0) part.insights.push({ tone: "warning", text: `${awaiting} missed defect${awaiting === 1 ? " is" : "s are"} still awaiting review.` });
    const top = merge(x.missed.byAnalyst, x.accurance.byAnalyst)[0];
    if (top && (top[3] as number) >= 3 && top[0] !== "Unassigned") part.insights.push({ tone: "info", text: `Most missed defects in the period: ${top[0]} (${top[3]}).` });
  }
  return part;
}
