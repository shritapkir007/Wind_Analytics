import { describe, expect, it } from "vitest";
import { computeAlerts } from "@/lib/domain/alerts";
import { buildDataset } from "@/lib/domain/metrics";
import { DEFAULT_SETTINGS } from "@/lib/domain/settings";
import type { StageRow } from "@/lib/analysts";
import type { Employee } from "@/lib/types";

const emp = (key: string, name: string): Employee => ({ key, email: key, name, role: "Analyst", section: "Wind Team", isActive: true, employeeCode: null });
let n = 0;
const row = (o: Partial<StageRow>): StageRow => ({ gid: String(++n), stage: "analysis", parentGid: `p${n}`, wtgName: `Site - W${n}`, inspectionType: "Blade External", team: "Zeitview", section: "Active", status: "In Progress", assignee: null, assigneeEmail: null, assignedOn: null, dueOn: null, completed: false, completedOn: null, ...o });
const RAJ = { assignee: "Raj Kumar", assigneeEmail: "raj@x.com" };
// Thursday 10 Dec 2026: last full week is 30 Nov – 6 Dec
const ds = buildDataset({
  today: "2026-12-10",
  employees: [emp("raj@x.com", "Raj Kumar")],
  submissions: [{ employeeKey: "raj@x.com", date: "2026-12-02", submittedAt: null, addedBy: null, entryStatus: "Updated", otherWork: null, leadNote: null, sourceRow: 1, entries: { Ext_Analysis: 1 } }],
  calendar: [], leave: [], delivery: [], targets: [], overtime: [], references: [], tasks: [],
});
const sync = { status: "success", errorIssues: 0, error: null };
const settings = { ...DEFAULT_SETTINGS, thresholds: { ...DEFAULT_SETTINGS.thresholds, analystOpenMax: 3, stuckDays: 3, unassignedDueDays: 2 } };

describe("Asana workload alerts", () => {
  const rows = [
    ...Array.from({ length: 3 }, () => row(RAJ)),
    row({ ...RAJ, status: "On Hold", statusSince: "2026-12-05" }), // 4 open > 3; stuck 5 days
    row({ dueOn: "2026-12-09" }), row({ dueOn: "2026-12-11" }), row({ stage: "fqc", dueOn: "2026-12-30" }), // unassigned
    ...Array.from({ length: 5 }, () => row({ ...RAJ, completed: true, completedOn: "2026-12-03" })), // 5 in Asana vs 1 logged
  ];
  const alerts = computeAlerts(ds, settings, sync, { rows, trackedFrom: "2026-11-20" }).filter((a) => ["analyst_overloaded", "work_stuck", "unassigned_due", "asana_input_gap"].includes(a.kind));

  it("raises one alert per person or stage, linked to the analyst or stage", () => {
    expect(alerts.map((a) => [a.key, a.severity])).toEqual([
      ["analyst_overloaded|raj@x.com", "warning"],
      ["work_stuck|raj@x.com", "warning"],
      ["unassigned_due|analysis", "critical"],
      ["asana_input_gap|raj@x.com|ext_ana|2026-11-30", "info"],
    ]);
    expect(alerts[2].title).toBe("Analysis — 2 subtasks unassigned and due");
    expect(alerts[3].title).toBe("Raj Kumar — External Analysis: Asana 5, User Input 1");
  });

  it("skips the User Input check for weeks before Asana completions were kept, and honours switches", () => {
    expect(computeAlerts(ds, settings, sync, { rows, trackedFrom: "2026-12-01" }).some((a) => a.kind === "asana_input_gap")).toBe(false);
    const off = { ...settings, enabledAlerts: { ...settings.enabledAlerts, work_stuck: false } };
    expect(computeAlerts(ds, off, sync, { rows, trackedFrom: null }).some((a) => a.kind === "work_stuck")).toBe(false);
  });
});
