import { describe, expect, it } from "vitest";
import { buildDataset } from "@/lib/domain/metrics";
import { buildReport, REPORT_SECTIONS } from "@/lib/domain/reports";
import { asanaSection, type AsanaInputs } from "@/lib/domain/report-asana";
import { buildPipeline } from "@/lib/domain/pipeline";
import { PIPELINE_TRACKERS, QUALITY_TRACKERS } from "@/lib/pipeline";
import { summarizeDefects, type DefectSummary } from "@/lib/domain/defects";
import { classifyCode } from "@/lib/sheets/parsers/calendarView";
import type { CalendarDay, Employee, OutputSubmission, TargetRow } from "@/lib/types";

// ---------------------------------------------------------------- sheet report
const emp = (key: string, section = "Wind Team"): Employee => ({ key, email: key, name: key.split("@")[0], role: "Engineer", section, isActive: true, employeeCode: null });
const day = (k: string, date: string, code = ""): CalendarDay => ({ employeeKey: k, date, rawCode: code, ...classifyCode(code) });
const sub = (k: string, date: string, entries: Record<string, number>): OutputSubmission => ({ employeeKey: k, date, submittedAt: null, addedBy: k, entryStatus: "Updated", otherWork: null, leadNote: null, sourceRow: 1, entries });
const targets: TargetRow[] = [{ key: "external|fqc", method: "External", process: "FQC", images: "", range: "10-12", perDay: 11, minutesPerWtg: 33 }];
const A = "a@x.com";
const B = "b@x.com";
// report week Mon 5 – Sun 11 Jan 2026; compared with the same dates last month, 5 – 11 Dec 2025
const days = ["2025-12-08", "2025-12-09", "2026-01-05", "2026-01-06"];
const ds = buildDataset({
  today: "2026-01-11",
  employees: [emp(A), emp(B, "GWO")],
  submissions: [sub(A, "2025-12-08", { Ext_FQC: 11 }), sub(A, "2026-01-05", { Ext_FQC: 22 }), sub(B, "2026-01-06", { Ext_FQC: 5.5 })],
  calendar: days.flatMap((d) => [day(A, d), day(B, d)]),
  leave: [],
  delivery: [],
  targets,
  overtime: [],
  references: [],
  tasks: [],
});

describe("buildReport", () => {
  const r = buildReport(ds, "weekly", { from: "2026-01-05", to: "2026-01-11" }, {});

  it("compares with the same dates last month", () => {
    expect(r.prev).toEqual({ from: "2025-12-05", to: "2025-12-11" });
    const td = r.kpis.find((k) => k.label === "Target-days earned")!;
    expect(td.value).toBe("2.5"); // 22/11 + 5.5/11
    expect(td.delta).toMatchObject({ abs: 1.5, pct: 150, upIsGood: true });
    // percentages change in points, never as a percent of a percent
    expect(r.kpis.find((k) => k.label === "Team productivity")!.delta).toMatchObject({ pct: null, suffix: " pts" });
  });

  it("puts every table and chart in a known chapter", () => {
    for (const t of r.tables) expect(REPORT_SECTIONS).toContain(t.section);
    for (const c of r.charts) expect(REPORT_SECTIONS).toContain(c.section);
    expect(r.charts.map((c) => c.id)).toEqual(["trend-output", "trend-prod", "teams", "processes"]);
    const proc = r.charts.find((c) => c.id === "processes")!;
    expect(proc.series.map((s) => s.data)).toEqual([[27.5], [11]]);
  });

  it("gives every finding a severity", () => {
    expect(r.insights.length).toBeGreaterThan(0);
    for (const i of r.insights) expect(["critical", "warning", "info", "good"]).toContain(i.tone);
    expect(r.insights.some((i) => i.tone === "good" && /rose/.test(i.text))).toBe(true);
  });

  it("leaves the team chart out for one person", () => {
    const one = buildReport(ds, "weekly", { from: "2026-01-05", to: "2026-01-11" }, { employee: A });
    expect(one.charts.some((c) => c.id === "teams")).toBe(false);
  });
});

// ---------------------------------------------------------------- Asana chapter
const count = (tracker: string, stage: string, date: string, n: number) => ({ tracker, stage, date, count: n, updatedBy: "Asana", updatedAt: `${date}T10:00:00Z`, hash: "" });
const rows = [
  count("ext", "prescreen", "2026-01-02", 10),
  count("ext", "fqc", "2026-01-02", 10),
  count("ext", "prescreen", "2026-01-07", 20),
  count("ext", "fqc", "2026-01-07", 4),
  count("critical", "needs_review", "2026-01-07", 2),
];
const defect = (board: string, loggedOn: string, analyst: string | null, severity: string, reviewed = true) => ({ gid: `${board}${loggedOn}${analyst}${severity}`, board, name: `WTG ${severity}`, loggedOn, analyst, workType: "Analysis", severity, defectType: "Crack, Erosion", wtg: "B01", reviewed, section: null as string | null, syncedAt: "2026-01-09T10:00:00Z" });
const TRACKERS_USED = [...PIPELINE_TRACKERS, ...QUALITY_TRACKERS.filter((t) => t.id === "critical")];
const range = { from: "2026-01-05", to: "2026-01-11" };
const prev = { from: "2025-12-29", to: "2026-01-04" };
const sum = (rs: ReturnType<typeof defect>[], r: typeof range): DefectSummary => summarizeDefects(rs, r);
const base = (): AsanaInputs => ({
  range,
  prev,
  today: "2026-01-09",
  // as report-full passes them: the pipeline cards plus Critical Damages
  start: buildPipeline(rows, "2026-01-04", TRACKERS_USED),
  end: buildPipeline(rows, "2026-01-11", TRACKERS_USED),
  missed: sum([defect("missed", "2026-01-06", "Asha", "High", false), defect("missed", "2026-01-07", "Asha", "Low"), defect("missed", "2026-01-08", "Ravi", "High")], range),
  accurance: sum([defect("accurance_missed", "2026-01-06", "Asha", "High")], range),
  missedPrev: sum([defect("missed", "2025-12-30", "Ravi", "Low")], prev),
  accurancePrev: sum([], prev),
  defectsSynced: true,
});

describe("asanaSection", () => {
  it("says so when Asana was never read", () => {
    const p = asanaSection({ ...base(), start: [], end: buildPipeline([], "2026-01-11"), defectsSynced: false });
    expect(p.tables).toEqual([]);
    expect(p.insights[0]).toMatchObject({ tone: "info" });
  });

  it("shows each stage at the start and end of the period", () => {
    const p = asanaSection(base());
    const t = p.tables.find((x) => x.title.startsWith("Asana pipeline"))!;
    const ext = t.rows.filter((r) => r[1] === "External Blade Analytics");
    expect(ext.find((r) => r[2] === "Prescreen")).toEqual(["External Blade", "External Blade Analytics", "Prescreen", 10, 20, 10]);
    expect(ext.find((r) => r[2] === "FQC")).toEqual(["External Blade", "External Blade Analytics", "FQC", 10, 4, -6]);
    expect(ext.at(-1)).toEqual(["External Blade", "External Blade Analytics", "Total WTGs", 20, 24, 4]);
    // critical damages were first counted inside the period: no start value
    expect(t.rows.find((r) => r[1] === "Critical Damages" && r[2] === "Total damages")).toEqual(["Quality & audit", "Critical Damages", "Total damages", null, 2, null]);
  });

  it("totals WTGs and flags the change", () => {
    const p = asanaSection(base());
    expect(p.kpis.find((k) => k.label === "WTGs in the pipeline")).toMatchObject({ value: "24", delta: { abs: 4, pct: 20, upIsGood: false } });
    expect(p.insights.some((i) => i.tone === "warning" && /grew 20%/.test(i.text))).toBe(true);
    expect(p.insights.some((i) => i.tone === "critical" && /2 critical damages/.test(i.text))).toBe(true);
  });

  it("carries counts forward across days without a count, up to today", () => {
    const c = asanaSection(base()).charts.find((x) => x.id === "asana-trend")!;
    expect(c.categories).toHaveLength(5); // 5–9 Jan (today is the 9th)
    expect(c.series[0].data).toEqual([20, 20, 24, 24, 24]);
  });

  it("adds up missed defects from both boards", () => {
    const p = asanaSection(base());
    expect(p.kpis.find((k) => k.label === "Missed defects logged")).toMatchObject({ value: "4", delta: { abs: 3, upIsGood: false } });
    expect(p.kpis.find((k) => k.label === "Defects awaiting review")!.value).toBe("1");
    expect(p.tables.find((t) => t.title === "Missed defects by analyst")!.rows).toEqual([
      ["Asha", 2, 1, 3],
      ["Ravi", 1, 0, 1],
    ]);
    expect(p.tables.find((t) => t.title === "Missed defects by defect type")!.rows).toEqual([
      ["Crack", 3, 1, 4],
      ["Erosion", 3, 1, 4],
    ]);
    expect(p.tables.find((t) => t.title === "Missed defect log")!.rows[0][0]).toBe("2026-01-08");
    expect(p.insights.some((i) => /rose from 1 to 4/.test(i.text))).toBe(true);
    expect(p.insights.some((i) => /Most missed defects in the period: Asha \(3\)/.test(i.text))).toBe(true);
  });
});
