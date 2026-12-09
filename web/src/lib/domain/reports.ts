// Report builder shared by the Reports page and the XLSX / CSV / PDF exports.

import {
  attendanceFor,
  dayStatus,
  deliverySummary,
  employeesInScope,
  headcount,
  isOverdue,
  outputSeries,
  outputSummary,
  processTargets,
  teamPerformance,
  teamTotals,
  type Dataset,
  type Filter,
} from "./metrics";
import { inTeamScope, teamLabel, teamOf, teamTree } from "../teams";
import { addDays, eachDay, fmtDate, fmtRange, monthEnd, monthStart, samePeriodLastMonth, weekStart } from "./dates";

export type ReportKind = "daily" | "weekly" | "monthly" | "custom";

/** Report chapters, in page order (the page's contents bar and the export order follow them). */
export const REPORT_SECTIONS = ["People & attendance", "Output & productivity", "Delivery & quality", "Asana pipeline & defects", "Tasks"] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

export interface ReportTable {
  title: string;
  columns: string[];
  rows: (string | number | null)[][];
  note?: string;
  section: ReportSection;
}

export type InsightTone = "critical" | "warning" | "good" | "info";
export interface Insight {
  text: string;
  tone: InsightTone;
}

export interface ReportKpi {
  label: string;
  value: string;
  note?: string;
  /** Change against the comparison period (daily: the day before; else the same dates last month). */
  delta?: { pct: number | null; abs: number | null; upIsGood?: boolean; label: string; suffix?: string };
  tone?: "default" | "warning" | "critical" | "good";
}

/** A chart the page draws (exports keep the tables behind it). Colours are CSS variables. */
export interface ReportChart {
  id: string;
  title: string;
  subtitle?: string;
  type: "column" | "line" | "bar";
  categories: string[];
  series: { name: string; color: string; data: (number | null)[] }[];
  yName?: string;
  refLine?: { value: number; name: string };
  valueSuffix?: string;
  section: ReportSection;
}

export interface Report {
  kind: ReportKind;
  title: string;
  range: { from: string; to: string };
  /** The period the deltas compare against. */
  prev: { from: string; to: string };
  scope: string;
  generatedAt: string;
  kpis: ReportKpi[];
  tables: ReportTable[];
  charts: ReportChart[];
  insights: Insight[];
}

const r1 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T,>(xs: T[], k: { [K in keyof T]: T[K] extends number ? K : never }[keyof T]) => xs.reduce((a, x) => a + (x[k] as number), 0);
const pct = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : `${Math.round(n)}%`);
const signed = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : ""}${Math.round(n)}%`);
const delta = (a: number | null, b: number | null) => (a == null || b == null || b === 0 ? null : ((a - b) / Math.abs(b)) * 100);
/** Delta for a count: percent change plus the absolute difference. */
const cmp = (cur: number | null, prev: number | null, label: string, upIsGood = true, suffix = "") => ({ pct: delta(cur, prev), abs: cur == null || prev == null ? null : cur - prev, upIsGood, label, suffix });
/** Delta for a percentage: shown in points, never as a percent of a percent. */
const pts = (cur: number | null, prev: number | null, label: string, upIsGood = true) => ({ pct: null, abs: cur == null || prev == null ? null : Math.round((cur - prev) * 10) / 10, upIsGood, label, suffix: " pts" });

export function reportRange(kind: ReportKind, anchor: string, custom?: { from: string; to: string }) {
  if (kind === "daily") return { from: anchor, to: anchor };
  if (kind === "weekly") {
    const s = weekStart(anchor);
    return { from: s, to: addDays(s, 6) };
  }
  if (kind === "monthly") return { from: monthStart(anchor), to: monthEnd(anchor) };
  return custom ?? { from: monthStart(anchor), to: anchor };
}

export function buildReport(ds: Dataset, kind: ReportKind, range: { from: string; to: string }, scope: Pick<Filter, "section" | "employee">): Report {
  const f: Filter = { ...range, ...scope };
  const prev = kind === "daily" ? { from: addDays(range.from, -1), to: addDays(range.to, -1) } : samePeriodLastMonth(range.from, range.to);
  const pf: Filter = { ...prev, ...scope };
  const scopeLabel = scope.employee ? ds.emp.get(scope.employee)?.name ?? scope.employee : scope.section ?? "All teams";
  const label = kind === "daily" ? "Daily" : kind === "weekly" ? "Weekly" : kind === "monthly" ? "Monthly" : "Custom";
  const rep: Report = {
    kind,
    title: `${label} operations report · ${fmtRange(range.from, range.to)}`,
    range,
    prev,
    scope: scopeLabel,
    generatedAt: new Date().toISOString(),
    kpis: [],
    tables: [],
    charts: [],
    insights: [],
  };
  const vsPrev = kind === "daily" ? `vs ${fmtDate(prev.from)}` : `vs ${fmtRange(prev.from, prev.to)}`;

  const out = outputSummary(ds, f);
  const outP = outputSummary(ds, pf);
  const tot = teamTotals(ds, f);
  const totP = teamTotals(ds, pf);
  const del = deliverySummary(ds, range);
  const delP = deliverySummary(ds, prev);
  const perf = teamPerformance(ds, f);
  const emps = employeesInScope(ds, scope);
  const tasks = ds.tasks.filter((t) => (!scope.employee || t.assigneeKey === scope.employee) && (!scope.section || (Boolean(t.assigneeKey) && inTeamScope(ds.emp.get(t.assigneeKey!), scope.section))));
  const overdue = tasks.filter((t) => isOverdue(t, ds.today < range.to ? ds.today : range.to));
  const completed = tasks.filter((t) => t.completedOn && t.completedOn >= range.from && t.completedOn <= range.to);
  const completedP = tasks.filter((t) => t.completedOn && t.completedOn >= prev.from && t.completedOn <= prev.to).length;
  const name = (k: string) => ds.emp.get(k)?.name ?? k;

  // ---------- KPIs
  if (kind === "daily") {
    const hc = headcount(ds, range.from, scope);
    const hcP = headcount(ds, prev.from, scope);
    rep.kpis.push(
      { label: "Active employees", value: String(hc.active) },
      { label: "Present", value: String(r1(hc.present)), note: `${hc.wfh} WFH, ${hc.halfDay} half-day`, delta: cmp(r1(hc.present), r1(hcP.present), vsPrev) },
      { label: "On leave", value: String(hc.onLeave), delta: cmp(hc.onLeave, hcP.onLeave, vsPrev, false) },
      { label: "Absent (LoP)", value: String(hc.absent), note: hc.unplannedLeave ? `${hc.unplannedLeave} on unplanned leave (counted as leave)` : undefined, tone: hc.absent ? "warning" : "default" },
      { label: "No output logged", value: String(hc.noOutputLogged), tone: hc.noOutputLogged ? "warning" : "default" },
    );
  } else {
    const att = (r: { from: string; to: string }) => {
      let sched = 0;
      let pres = 0;
      let leave = 0;
      for (const e of emps) {
        const a = attendanceFor(ds, e.key, r);
        sched += a.scheduledDays;
        pres += a.presentDays;
        leave += a.leaveDays;
      }
      return { sched, pres, leave, rate: sched ? (pres / sched) * 100 : null };
    };
    const a = att(range);
    const aP = att(prev);
    rep.kpis.push(
      { label: "Attendance rate", value: pct(a.rate), note: `${r1(a.pres)} of ${a.sched} person-days`, delta: pts(a.rate, aP.rate, vsPrev) },
      { label: "Leave days", value: String(r1(a.leave)), delta: cmp(r1(a.leave), r1(aP.leave), vsPrev, false) },
    );
  }
  rep.kpis.push(
    { label: "Target-days earned", value: String(r1(out.targetDays)), note: "each process ÷ its own target", delta: cmp(r1(out.targetDays), r1(outP.targetDays), vsPrev) },
    { label: "Team productivity", value: pct(tot.productivityPct), note: `previous ${pct(totP.productivityPct)}`, delta: pts(r1(tot.productivityPct), r1(totP.productivityPct), vsPrev), tone: tot.productivityPct != null && tot.productivityPct < 80 ? "warning" : "default" },
    { label: "Target vs actual", value: pct(tot.targetAchievementPct), delta: pts(r1(tot.targetAchievementPct), r1(totP.targetAchievementPct), vsPrev) },
    { label: "Delivered (WTG)", value: String(r2(sum(del, "delivered"))), delta: cmp(r2(sum(del, "delivered")), r2(sum(delP, "delivered")), vsPrev) },
    { label: "Pending deliveries (WTG)", value: String(r2(sum(del, "inventory"))) },
    { label: "Open quality issues", value: String(sum(del, "qualityIssues")), tone: sum(del, "qualityIssues") ? "warning" : "default" },
    { label: "Tasks completed", value: String(completed.length), delta: cmp(completed.length, completedP, vsPrev) },
    { label: "Overdue tasks", value: String(overdue.length), tone: overdue.length ? "critical" : "default" },
  );

  // ---------- Tables
  if (kind === "daily") {
    const st = dayStatus(ds, range.from, scope);
    rep.tables.push({
      title: "Leave & absence",
      section: "People & attendance",
      columns: ["Employee", "Team", "Status", "Code"],
      rows: st.filter((r) => ["leave", "half_leave", "absent"].includes(r.status)).map((r) => [r.employee.name, teamLabel(r.employee.section), r.status === "absent" ? "Absent (LoP)" : `${r.status === "half_leave" ? "Half-day leave" : "On leave"}${r.unplanned ? " · unplanned" : ""}`, r.day?.rawCode ?? ""]),
    });
    rep.tables.push({
      title: "Present but no output logged",
      section: "People & attendance",
      columns: ["Employee", "Team", "Calendar"],
      rows: st.filter((r) => (r.day?.presence ?? 0) > 0 && r.outputExpected && !r.outputLogged).map((r) => [r.employee.name, teamLabel(r.employee.section), r.day?.rawCode || "Working"]),
    });
  }

  rep.tables.push({
    title: kind === "monthly" ? "Employee ranking" : "Employee-wise output & performance",
    section: "Output & productivity",
    columns: ["Rank", "Employee", "Team", "Present days", "Target-days", "Productivity", "Coverage", "Main processes"],
    rows: perf
      .filter((p) => p.output.totalSteps > 0 || p.attendance.presentDays > 0)
      .map((p) => [
        p.rank,
        p.employee.name,
        teamLabel(p.employee.section),
        r1(p.attendance.presentDays),
        r2(p.output.targetDays),
        pct(p.productivityPct),
        pct(p.coveragePct),
        Object.entries(p.output.byProcess).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${ds.processes.get(k)!.label} ${r2(n)}`).join(", "),
      ]),
    note: "Productivity = target-days ÷ present days. Rank only for coverage >= 70% and >= 5 present days.",
  });

  rep.tables.push({
    title: "Output by process",
    section: "Output & productivity",
    columns: ["Process", "Category", "Quantity", "Previous period", "Change", "Target/day", "Target source"],
    rows: Object.entries(out.byProcess)
      .sort((a, b) => b[1] - a[1])
      .map(([p, n]) => {
        const info = ds.processes.get(p)!;
        return [info.label, info.family, r2(n), r2(outP.byProcess[p] ?? 0), signed(delta(n, outP.byProcess[p] ?? 0)), info.target.perDay, info.target.source];
      }),
  });

  if (kind !== "daily") {
    rep.tables.push({
      title: "Target achievement by process",
      section: "Output & productivity",
      columns: ["Process", "Target/day", "Days on process", "Expected", "Actual", "Achievement"],
      rows: processTargets(ds, f).map((r) => [r.label, r.target.perDay, r1(r.allocatedDays), r1(r.expectedQty), r2(r.actualQty), pct(r.achievementPct)]),
    });
    const series = outputSeries(ds, f, kind === "monthly" ? "week" : "day");
    rep.tables.push({
      title: kind === "monthly" ? "Output trend by week" : "Output & attendance by day",
      section: "Output & productivity",
      columns: ["Period", "Target-days", "Present days", "Productivity"],
      rows: series.map((s) => [kind === "monthly" ? `Week of ${fmtDate(s.bucket)}` : fmtDate(s.bucket), r2(s.targetDays), r1(s.presentDays), pct(s.productivityPct)]),
    });
    const row = (label: string, members: typeof emps) => {
      const a = members.map((e) => attendanceFor(ds, e.key, range));
      const sc = a.reduce((x, y) => x + y.scheduledDays, 0);
      const pr = a.reduce((x, y) => x + y.presentDays, 0);
      return [label, a.length, sc, r1(pr), pct(sc ? (pr / sc) * 100 : null), r1(a.reduce((x, y) => x + y.leaveDays, 0)), a.reduce((x, y) => x + y.lopDays, 0)];
    };
    const tree = teamTree(emps);
    rep.tables.push({
      title: "Attendance & leave by team",
      section: "People & attendance",
      columns: ["Team / sub-team", "People", "Scheduled days", "Present days", "Attendance", "Leave days", "LoP"],
      rows: tree.flatMap((g) => {
        const teamRow = row(g.team, emps.filter((e) => inTeamScope(e, g.team)));
        if (g.subTeams.length === 1 && g.subTeams[0] === g.team) return [teamRow];
        return [teamRow, ...g.subTeams.map((st) => row(`   ${st}`, emps.filter((e) => teamOf(e.section).subTeam === st)))];
      }),
      note: "Team rows include all their sub-teams.",
    });
  }

  rep.tables.push({
    title: "Delivery performance (FQC output; inventory from Active ZV)",
    section: "Delivery & quality",
    columns: ["Stream", "Delivered", "Uploaded", "Pending (end)", "Open QI (end)", "Duplicates", "Late uploads", "Delivery rate"],
    rows: del.map((d) => [d.stream, r2(d.delivered), r2(d.uploaded), r2(d.inventory), d.qualityIssues, d.duplicates, d.lateUploads, pct(d.deliveryRatePct)]),
  });
  if (kind === "monthly" || kind === "custom") {
    rep.tables.push({
      title: "Quality metrics",
      section: "Delivery & quality",
      columns: ["Measure", "Value"],
      rows: [
        ["QI / rework items resolved (User Input)", r2(out.reworkQty)],
        ["Open quality issues at period end (Active ZV)", del.reduce((a, d) => a + d.qualityIssues, 0)],
        ["Duplicate turbines (Active ZV)", del.reduce((a, d) => a + d.duplicates, 0)],
        ["Late uploads (Active ZV)", del.reduce((a, d) => a + d.lateUploads, 0)],
        ["Audit count (Active ZV)", del.reduce((a, d) => a + d.auditCount, 0)],
      ],
    });
  }
  rep.tables.push({
    title: "Tasks",
    section: "Tasks",
    columns: ["Task ID", "Task", "Assignee", "Priority", "Due", "Status"],
    rows: [...overdue, ...completed.filter((t) => !overdue.includes(t))].map((t) => [`TSK-${String(t.id).padStart(4, "0")}`, t.title, t.assigneeKey ? name(t.assigneeKey) : "Unassigned", t.priority, t.dueOn ?? "", isOverdue(t, ds.today) ? `${t.status} (overdue)` : t.status]),
    note: "Overdue tasks and tasks completed in the period.",
  });

  // ---------- Charts (the page draws them; every one is backed by a table above)
  if (kind !== "daily") {
    const series = outputSeries(ds, f, kind === "monthly" ? "week" : "day");
    const cats = series.map((x) => (kind === "monthly" ? `Wk ${fmtDate(x.bucket)}` : fmtDate(x.bucket)));
    rep.charts.push(
      { id: "trend-output", title: "Target-days earned", subtitle: kind === "monthly" ? "per week" : "per day", type: "column", categories: cats, series: [{ name: "Target-days", color: "var(--s1)", data: series.map((x) => r2(x.targetDays)) }], section: "Output & productivity" },
      { id: "trend-prod", title: "Productivity", subtitle: "target-days ÷ present days · line = 100% of target", type: "line", categories: cats, series: [{ name: "Productivity %", color: "var(--s3)", data: series.map((x) => r1(x.productivityPct)) }], refLine: { value: 100, name: "Target" }, valueSuffix: "%", section: "Output & productivity" },
    );
  }
  if (!scope.employee) {
    const tree = teamTree(emps);
    const groups = scope.section ? (tree.find((g) => g.team === scope.section)?.subTeams ?? [scope.section]) : tree.map((g) => g.team);
    const teams = groups.map((g) => ({ g, p: teamTotals(ds, { ...f, section: g }).productivityPct })).filter((x) => x.p != null);
    if (teams.length)
      rep.charts.push({ id: "teams", title: scope.section ? `Productivity · ${scope.section}` : "Productivity by team", subtitle: "line = 100% of target", type: "bar", categories: teams.map((x) => x.g), series: [{ name: "Productivity", color: "var(--s1)", data: teams.map((x) => r1(x.p)) }], refLine: { value: 100, name: "Target" }, valueSuffix: "%", section: "Output & productivity" });
  }
  const topProc = Object.entries(out.byProcess).sort((x, y) => y[1] - x[1]).slice(0, 10);
  if (topProc.length)
    rep.charts.push({
      id: "processes",
      title: "Output by process",
      subtitle: `top ${topProc.length} · this period vs ${kind === "daily" ? fmtDate(prev.from) : fmtRange(prev.from, prev.to)}`,
      type: "column",
      categories: topProc.map(([k]) => ds.processes.get(k)!.label),
      series: [
        { name: "This period", color: "var(--s1)", data: topProc.map(([, n]) => r2(n)) },
        { name: "Previous", color: "var(--s7)", data: topProc.map(([k]) => r2(outP.byProcess[k] ?? 0)) },
      ],
      section: "Output & productivity",
    });

  // ---------- Insights (rule-based, each traceable to a table above)
  const push = (tone: InsightTone, text: string) => rep.insights.push({ tone, text });
  const low = perf.filter((p) => p.rank != null && (p.productivityPct ?? 0) < 80);
  if (low.length) push(low.some((p) => (p.productivityPct ?? 0) < 60) ? "critical" : "warning", `${low.length} ranked ${low.length === 1 ? "person is" : "people are"} below 80% productivity: ${low.slice(0, 5).map((p) => `${p.employee.name} (${pct(p.productivityPct)})`).join(", ")}${low.length > 5 ? "…" : ""}.`);
  const weakProc = processTargets(ds, f).filter((r) => r.achievementPct != null && r.achievementPct < 80 && r.allocatedDays >= 3);
  if (weakProc.length) push("warning", `Processes under 80% of target: ${weakProc.map((r) => `${r.label} ${pct(r.achievementPct)}`).join(", ")}.`);
  const noOut = perf.filter((p) => p.noOutputDays >= 2);
  if (noOut.length) push("warning", `${noOut.length} ${noOut.length === 1 ? "person has" : "people have"} 2+ present days without a User Input entry — output may be under-reported: ${noOut.slice(0, 5).map((p) => `${p.employee.name} (${p.noOutputDays})`).join(", ")}.`);
  const missingTarget = [...ds.processes.values()].filter((p) => p.inProductivity && !p.counts && (out.byProcess[p.column] ?? 0) > 0);
  if (missingTarget.length) push("info", `${missingTarget.map((p) => p.label).join(", ")} ${missingTarget.length === 1 ? "is" : "are"} meant to count toward productivity but ${missingTarget.length === 1 ? "has" : "have"} no target in Settings, so ${missingTarget.length === 1 ? "it is" : "they are"} excluded until a target is added.`);
  for (const d of del) {
    const rate = d.deliveryRatePct;
    if (rate != null && rate < 50) push("warning", `${d.stream}: only ${pct(rate)} delivery rate — pending inventory (${r2(d.inventory)}) exceeds what was delivered (${r2(d.delivered)}).`);
  }
  if (overdue.length) push("critical", `${overdue.length} overdue task(s) need follow-up.`);
  const dP = delta(out.targetDays, outP.targetDays);
  if (dP != null && Math.abs(dP) >= 10) push(dP > 0 ? "good" : "warning", `Target-days earned ${dP > 0 ? "rose" : "fell"} ${Math.abs(Math.round(dP))}% compared with ${fmtRange(prev.from, prev.to)}.`);
  if (tot.productivityPct != null && tot.productivityPct >= 100) push("good", `Team productivity is at ${pct(tot.productivityPct)} of target.`);

  // Days with no data in range (to warn about partial periods)
  const future = [...eachDay(range.from, range.to)].filter((d) => d > ds.today).length;
  if (future) rep.insights.unshift({ tone: "info", text: `This period includes ${future} future day(s); figures cover data up to ${fmtDate(ds.today, true)}.` });
  return rep;
}
