// Dashboard helpers: the "Needs attention" strip, the comparisons on the hero stats and the
// trend charts. Pure (no database), so they are unit-tested; the page loads the inputs.

import type { TrackerView } from "./pipeline";
import type { SeriesPoint } from "./metrics";
import { eachDay, fmtDate } from "./dates";

export type AttentionTone = "critical" | "warning" | "info";
export interface AttentionItem {
  id: string;
  tone: AttentionTone;
  count: number;
  label: string;
  detail?: string;
  href: string;
}

export interface AttentionInputs {
  /** Prescreen / Analysis / FQC tasks in active work past the customer delivery date. */
  lateInWork: number;
  /** Prescreen / Analysis / FQC tasks not in active work (on hold, quality issue, …), by status. */
  waiting: { key: string; n: number }[];
  /** Open critical damages (Asana), or null before the first read. */
  critical: number | null;
  /** Open priority sites with an ETD: overdue (before today) and due within two days. */
  sitesLate: number;
  sitesSoon: number;
  /** Open priority sites whose finish forecast misses the ETD, or with nothing finished lately. */
  sitesAtRisk?: number;
  criticalAlerts: number;
  /** Leave / overtime waiting for this user (in-app entry), or null when not shown. */
  approvals: number | null;
  /** People present on the last working day who logged no output (people log at the end of their day). */
  notLogged: { n: number; date: string } | null;
}

const ORDER: Record<AttentionTone, number> = { critical: 0, warning: 1, info: 2 };
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Things to act on now, most urgent first. Only items with a count are listed. */
export function attentionItems(x: AttentionInputs): AttentionItem[] {
  const out: AttentionItem[] = [];
  const waiting = x.waiting.reduce((a, w) => a + w.n, 0);
  if (x.lateInWork > 0) out.push({ id: "late", tone: "critical", count: x.lateInWork, label: "WTGs past delivery date", detail: "in Prescreen, Analysis or FQC", href: "/asana?overdue=1&inwork=1" });
  if (x.critical) out.push({ id: "critical", tone: "critical", count: x.critical, label: x.critical === 1 ? "Critical damage open" : "Critical damages open", detail: "on Asana", href: "/asana?tracker=critical" });
  if (x.sitesLate > 0) out.push({ id: "sites-late", tone: "critical", count: x.sitesLate, label: x.sitesLate === 1 ? "Priority site overdue" : "Priority sites overdue", detail: "past ETD", href: "/priority" });
  if (x.criticalAlerts > 0) out.push({ id: "alerts", tone: "critical", count: x.criticalAlerts, label: x.criticalAlerts === 1 ? "Critical alert" : "Critical alerts", href: "/alerts" });
  if (waiting > 0)
    out.push({
      id: "waiting",
      tone: "warning",
      count: waiting,
      label: "WTGs not in active work",
      detail: [...x.waiting].sort((a, b) => b.n - a.n || a.key.localeCompare(b.key)).slice(0, 3).map((w) => `${w.key} ${w.n}`).join(" · "),
      href: "/asana?raised=only&inwork=1",
    });
  if (x.sitesAtRisk) out.push({ id: "sites-risk", tone: "warning", count: x.sitesAtRisk, label: x.sitesAtRisk === 1 ? "Priority site at risk" : "Priority sites at risk", detail: "won't make the ETD at the current pace", href: "/priority?etd=risk" });
  if (x.sitesSoon > 0) out.push({ id: "sites-soon", tone: "warning", count: x.sitesSoon, label: x.sitesSoon === 1 ? "Priority site due soon" : "Priority sites due soon", detail: "ETD within 2 days", href: "/priority" });
  if (x.approvals) out.push({ id: "approvals", tone: "warning", count: x.approvals, label: x.approvals === 1 ? "Approval waiting" : "Approvals waiting", detail: "leave and overtime", href: "/approvals" });
  if (x.notLogged && x.notLogged.n > 0)
    out.push({ id: "not-logged", tone: "info", count: x.notLogged.n, label: "Missing output logs", detail: `${s(x.notLogged.n, "person", "people")} present ${fmtDate(x.notLogged.date)}, nothing logged`, href: "/attendance#today" });
  return out.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
}

/** A comparison chip: the change and whether it is good. null when there is nothing to compare. */
export interface Delta {
  text: string;
  good: boolean | null;
  title: string;
}

/** Difference of two values. pts = percentage points (for percentages). */
export function delta(cur: number | null, prev: number | null, opts: { upIsGood: boolean; vs: string; pts?: boolean; digits?: number }): Delta | null {
  if (cur == null || prev == null || (cur === 0 && prev === 0)) return null;
  const d = cur - prev;
  const digits = opts.digits ?? 1;
  const r = Math.round(d * 10 ** digits) / 10 ** digits;
  if (r === 0) return { text: "no change", good: null, title: `Same as ${opts.vs}` };
  const n = Math.abs(r).toLocaleString("en-IN", { maximumFractionDigits: digits });
  const text = `${r > 0 ? "▲" : "▼"} ${n}${opts.pts ? " pts" : ""}`;
  return { text, good: r > 0 === opts.upIsGood, title: `${r > 0 ? "+" : "−"}${n}${opts.pts ? " percentage points" : ""} vs ${opts.vs}` };
}

export interface TrendSeries {
  name: string;
  color: string;
  data: (number | null)[];
  stack?: string;
}

export const WTG_TRACKERS: Record<string, string> = { ext: "var(--s1)", int: "var(--s2)", zdt: "var(--s3)" };

/** WTGs per tracker per day over the last `days` days up to today; counts carry forward to days without one. */
export function pipelineTrend(views: TrackerView[], today: string, days = 30): { categories: string[]; series: TrendSeries[] } {
  const from = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (days - 1));
    return d.toISOString().slice(0, 10);
  })();
  const dates = [...eachDay(from, today)];
  const series = views
    .filter((v) => WTG_TRACKERS[v.tracker.id] && v.series.length)
    .map((v) => {
      let last: number | null = null;
      let i = 0;
      const data = dates.map((d) => {
        while (i < v.series.length && v.series[i].date <= d) last = v.series[i++].total;
        return last;
      });
      return { name: v.tracker.group, color: WTG_TRACKERS[v.tracker.id], data };
    });
  // start at the first day with a count
  const first = dates.findIndex((_, i) => series.some((x) => x.data[i] != null));
  if (first < 0) return { categories: [], series: [] };
  return { categories: dates.slice(first).map((d) => fmtDate(d)), series: series.map((x) => ({ ...x, data: x.data.slice(first) })) };
}

/** Output (target-days, stacked by work category) and productivity per bucket. Buckets with no presence and no output are dropped (weekends, holidays). */
export function outputTrend(points: SeriesPoint[], colors: Record<string, string>, label: (bucket: string) => string) {
  const kept = points.filter((p) => p.presentDays > 0 || p.targetDays > 0);
  const families = [...new Set(kept.flatMap((p) => Object.keys(p.tdByFamily)))].filter((f) => kept.some((p) => (p.tdByFamily[f as keyof typeof p.tdByFamily] ?? 0) > 0));
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    categories: kept.map((p) => label(p.bucket)),
    output: families.map((f) => ({ name: f, color: colors[f] ?? "var(--s8)", stack: "td", data: kept.map((p) => r(p.tdByFamily[f as keyof typeof p.tdByFamily] ?? 0)) })),
    productivity: [{ name: "Productivity", color: "var(--accent)", data: kept.map((p) => (p.productivityPct == null ? null : Math.round(p.productivityPct))) }],
  };
}
