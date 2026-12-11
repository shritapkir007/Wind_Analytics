import { describe, expect, it } from "vitest";
import { analystMatcher, capacity, checkAgainstUserInput, stuckWork, suggestPickups, unassignedDue, type PersonDays, completions, filterOptions, gapFlag, isReadyUnassigned, matchesOpen, matchesWork, statusGroup, turnaround, workload, workloadLines, type StageRow } from "@/lib/analysts";
import type { Employee } from "@/lib/types";
import { teamOf } from "@/lib/teams";

const emp = (key: string, name: string, section = "Wind Team"): Employee => ({ key, email: key, name, role: "Analyst", section, isActive: true, employeeCode: null });
const roster = [emp("raj@x.com", "Raj Kumar"), emp("asha@x.com", "Asha Rao", "GWO"), emp("s1@x.com", "Sanjana S"), emp("s2@x.com", "Sanjana S")];
let n = 0;
const row = (o: Partial<StageRow>): StageRow => ({ gid: String(++n), stage: "analysis", parentGid: `p${n}`, wtgName: null, inspectionType: "Blade External", team: "Zeitview", section: "Active", status: "Not Started", assignee: null, assigneeEmail: null, assignedOn: null, dueOn: null, completed: false, completedOn: null, ...o });
const who = analystMatcher(roster);
const RAJ = { assignee: "Raj  Kumar", assigneeEmail: "raj@x.com" };
const P = { from: "2026-12-01", to: "2026-12-10" };

describe("assigned analysts", () => {
  it("matches by email, then by a unique name; others stay as their Asana name", () => {
    expect(who({ assignee: "Someone", assigneeEmail: "RAJ@x.com" })?.key).toBe("raj@x.com");
    expect(who({ assignee: "asha rao", assigneeEmail: null })?.key).toBe("asha@x.com");
    expect(who({ assignee: "Sanjana S", assigneeEmail: null })).toMatchObject({ key: "asana:Sanjana S", employee: null }); // two people share the name
    expect(who({ assignee: null, assigneeEmail: null })).toBeNull();
  });

  it("live workload: open assigned subtasks per person; unassigned only when ready in Active and not Accurance", () => {
    const rows = [
      row({ ...RAJ, stage: "prescreen", status: "In Progress", assignedOn: "2026-12-08" }),
      row({ ...RAJ, stage: "fqc", status: "On Hold", dueOn: "2026-12-05", assignedOn: "2026-12-06" }),
      row({ ...RAJ, completed: true, completedOn: "2026-12-09" }),
      row({ assignee: "Asha Rao", status: "Priority" }),
      row({}), row({ section: "Inactive" }), row({ team: "Accurance" }), row({ stage: "fqc" }),
    ];
    const w = workload(rows, who, "2026-12-10");
    expect(w.people[0]).toMatchObject({ open: 2, byStage: { prescreen: 1, analysis: 0, fqc: 1 }, inProgress: 1, blocked: 1, overdue: 1, oldestAssigned: "2026-12-06" });
    expect(w.unassigned).toEqual({ prescreen: 0, analysis: 1, fqc: 1 });
    expect(workload(rows, who, "2026-12-10", { section: teamOf("GWO").subTeam }).people.map((p) => p.analyst.name)).toEqual(["Asha Rao"]);
  });

  it("completions count the period only, per stage", () => {
    const rows = [row({ ...RAJ, completed: true, completedOn: "2026-12-02" }), row({ ...RAJ, stage: "fqc", completed: true, completedOn: "2026-12-10" }), row({ ...RAJ, completed: true, completedOn: "2026-11-30" })];
    expect(completions(rows, who, P)[0]).toMatchObject({ total: 2, byStage: { prescreen: 0, analysis: 1, fqc: 1 } });
  });

  it("checks Asana against User Input; Internal Prescreen + Analysis of one WTG counts once", () => {
    const rows = [
      ...[1, 2, 3, 4, 5].map(() => row({ ...RAJ, stage: "fqc", completed: true, completedOn: "2026-12-03" })),
      row({ ...RAJ, stage: "prescreen", inspectionType: "Blade Internal", parentGid: "W1", completed: true, completedOn: "2026-12-04" }),
      row({ ...RAJ, stage: "analysis", inspectionType: "Blade Internal", parentGid: "W1", completed: true, completedOn: "2026-12-04" }),
      row({ assignee: "Not On Roster", stage: "fqc", completed: true, completedOn: "2026-12-03" }),
    ];
    const subs: { employeeKey: string; date: string; entries: Record<string, number> }[] = [{ employeeKey: "raj@x.com", date: "2026-12-03", entries: { Ext_FQC: 2, Ext_Analysis: 1 } }, { employeeKey: "raj@x.com", date: "2026-12-04", entries: { "Int_Pre+Analysis": 1 } }];
    const c = checkAgainstUserInput(rows, who, subs, P);
    const get = (id: string) => c.find((r) => r.bucket.id === id);
    expect(get("ext_fqc")).toMatchObject({ asana: 5, logged: 2, diff: -3, flag: true });
    expect(get("ext_ana")).toMatchObject({ asana: 0, logged: 1, flag: false });
    expect(get("int_pa")).toMatchObject({ asana: 1, logged: 1, flag: false });
    expect(c.every((r) => r.analyst.employee)).toBe(true); // people off the roster have no User Input to compare
    expect([gapFlag(10, 9), gapFlag(10, 7), gapFlag(1, 2)]).toEqual([false, true, false]);
  });

  it("turnaround: assigned date to completion, median and same-day share", () => {
    const rows = [
      row({ ...RAJ, assignedOn: "2026-12-03", completed: true, completedOn: "2026-12-03" }),
      row({ ...RAJ, assignedOn: "2026-12-02", completed: true, completedOn: "2026-12-04" }),
      row({ ...RAJ, assignedOn: "2026-12-01", completed: true, completedOn: "2026-12-05" }),
      row({ ...RAJ, assignedOn: "2026-12-09", completed: true, completedOn: "2026-12-05" }), // typed later: skipped
      row({ ...RAJ, completed: true, completedOn: "2026-12-05" }), // no assigned date: skipped
    ];
    expect(turnaround(rows, who, P)).toEqual([expect.objectContaining({ stage: "analysis", n: 3, medianDays: 2, sameDayPct: (1 / 3) * 100 })]);
  });

  it("workload lines: one row per stage and inspection type, statuses add up to open", () => {
    const rows = [
      row({ ...RAJ, stage: "prescreen", status: "In Progress", inspectionType: "Blade External" }),
      row({ ...RAJ, stage: "prescreen", status: "On Hold", inspectionType: "Blade External", dueOn: "2026-12-01" }),
      row({ ...RAJ, stage: "prescreen", status: "Priority", inspectionType: "Blade Internal" }),
      row({ ...RAJ, stage: "fqc", status: "Quality Issue", inspectionType: null }),
    ];
    const lines = workloadLines(workload(rows, who, "2026-12-10").people, "2026-12-10");
    expect(lines.map((l) => [l.stage, l.inspectionType, l.open, l.inProgress, l.priority, l.onHold, l.qi, l.overdue, l.personOpen])).toEqual([
      ["prescreen", "Blade External", 2, 1, 0, 1, 0, 1, 4],
      ["prescreen", "Blade Internal", 1, 0, 1, 0, 0, 0, 4],
      ["fqc", "Not set", 1, 0, 0, 0, 1, 0, 4],
    ]);
    for (const l of lines) expect(l.inProgress + l.priority + l.notStarted + l.onHold + l.qi + l.other).toBe(l.open);
    expect([statusGroup(null), statusGroup("Not Started"), statusGroup("Awaiting data")]).toEqual(["notStarted", "notStarted", "other"]);
  });
});

describe("analyst work filters", () => {
  const parents = new Map([["W1", { client: "GE", insightsUrl: null }]]);
  const r1 = row({ ...RAJ, stage: "fqc", inspectionType: "Blade Internal", parentGid: "W1", wtgName: "Torrent - A-014", status: "Priority", dueOn: "2026-12-09" });
  const r2 = row({ assignee: "Asha Rao", stage: "prescreen", status: "On Hold", dueOn: "2026-12-12" });
  const r3 = row({ stage: "analysis", dueOn: null });
  it("stage / type / client / analyst / search apply to all work", () => {
    expect(matchesWork(r1, who(r1), { stage: ["fqc"], type: ["Blade Internal"], client: ["GE"] }, parents)).toBe(true);
    expect(matchesWork(r2, who(r2), { client: ["GE"] }, parents)).toBe(false);
    expect(matchesWork(r2, who(r2), { client: ["Not set"] }, parents)).toBe(true);
    expect(matchesWork(r1, who(r1), { analyst: ["raj@x.com"], q: "a-014" }, parents)).toBe(true);
    expect(matchesWork(r1, who(r1), { q: "nordex" }, parents)).toBe(false);
  });
  it("status and due apply to open work", () => {
    const today = "2026-12-10";
    expect([r1, r2, r3].filter((r) => matchesOpen(r, { due: "past" }, today))).toEqual([r1]);
    expect([r1, r2, r3].filter((r) => matchesOpen(r, { due: "soon" }, today))).toEqual([r2]);
    expect([r1, r2, r3].filter((r) => matchesOpen(r, { due: "none" }, today))).toEqual([r3]);
    expect([r1, r2, r3].filter((r) => matchesOpen(r, { status: ["onHold", "notStarted"] }, today))).toEqual([r2, r3]);
  });
  it("ready, unassigned: Active, no assignee, not Accurance", () => {
    expect([r1, r3, row({ section: "Inactive" }), row({ team: "Accurance" })].filter(isReadyUnassigned)).toEqual([r3]);
  });
  it("options count open work", () => {
    const o = filterOptions([r1, r2, r3, row({ ...RAJ, completed: true, completedOn: "2026-12-01" })], who, parents);
    expect(o.client).toEqual([{ key: "Not set", n: 2 }, { key: "GE", n: 1 }]);
    expect(o.analyst.map((a) => [a.name, a.n])).toEqual([["Asha Rao", 1], ["Raj Kumar", 1]]);
    expect(o.status.map((s) => s.key)).toEqual(["priority", "notStarted", "onHold"]);
  });
});

describe("workload alerts and capacity", () => {
  const T = "2026-12-10";
  it("stuck work: on hold or QI since at least N days, per person", () => {
    const rows = [
      row({ ...RAJ, status: "On Hold", statusSince: "2026-12-06" }),
      row({ ...RAJ, status: "Quality Issue", statusSince: "2026-12-07" }),
      row({ ...RAJ, status: "Quality Issue", statusSince: "2026-12-09" }), // only 1 day
      row({ ...RAJ, status: "In Progress", statusSince: "2026-12-01" }),
      row({ ...RAJ, status: "On Hold", statusSince: null }), // not seen yet
    ];
    const g = stuckWork(rows, who, T, 3);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ oldestSince: "2026-12-06" });
    expect(g[0].tasks).toHaveLength(2);
  });

  it("unassigned due: ready and unassigned, late or due within N days, per stage", () => {
    const rows = [row({ dueOn: "2026-12-09" }), row({ dueOn: "2026-12-12" }), row({ dueOn: "2026-12-20" }), row({ dueOn: "2026-12-09", ...RAJ }), row({ stage: "fqc", dueOn: "2026-12-10" })];
    expect(unassignedDue(rows, T, 2)).toEqual([
      { stage: "analysis", soon: 1, late: 1, firstDue: "2026-12-09" },
      { stage: "fqc", soon: 1, late: 0, firstDue: "2026-12-10" },
    ]);
  });

  it("capacity: pace per present day, days of work held, room; suggestions go to whoever has room and the skill", () => {
    const days: Record<string, PersonDays> = {
      "raj@x.com": { today: "Present", tomorrow: "Present", inToday: true, presentDays: 5 },
      "asha@x.com": { today: "Leave", tomorrow: "Present", inToday: false, presentDays: 5 },
    };
    const W = { from: "2026-12-01", to: "2026-12-09" };
    const done = (o: Partial<StageRow>) => row({ completed: true, completedOn: "2026-12-05", ...o });
    const rows = [
      ...Array.from({ length: 10 }, () => done(RAJ)), // 2 a day
      row({ ...RAJ, status: "In Progress" }),
      ...Array.from({ length: 5 }, () => done({ assignee: "Asha Rao" })),
      row({ assignee: "Asha Rao" }),
      row({ ...RAJ, completed: true, completedOn: "2026-11-01" }), // outside the window
    ];
    const cap = capacity(rows, who, (k) => days[k], W);
    expect(cap.map((c) => [c.analyst.name, c.room, c.pace, c.daysHeld, c.open, c.done])).toEqual([
      ["Raj Kumar", "room", 2, 0.5, 1, 10],
      ["Asha Rao", "away", 1, 1, 1, 5],
    ]);
    const ready = [row({ dueOn: "2026-12-11" }), row({ dueOn: "2026-12-12" }), row({ dueOn: "2026-12-13" }), row({ dueOn: "2026-12-14" }), row({ stage: "fqc" })];
    const s = suggestPickups(ready, cap);
    // Raj holds 0.5 d; takes work until he would hold 2 d (open 4 at pace 2): three more; FQC is not his skill
    expect([...s.values()].map((a) => a.name)).toEqual(["Raj Kumar", "Raj Kumar", "Raj Kumar"]);
    expect(s.has(ready[4].gid)).toBe(false);
    expect(cap[0].suggested).toBe(3);
  });
});
