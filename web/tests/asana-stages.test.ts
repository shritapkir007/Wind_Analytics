// Stage subtasks (Prescreen / Analysis / FQC - Wind) against a fake Asana API (no network).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.PGLITE_DIR = ":memory:";
process.env.APP_TODAY = "2026-12-10";
process.env.ASANA_TOKEN = "test-token";

const { getDb, schema } = await import("@/lib/db");
const { eq } = await import("drizzle-orm");
const { syncStageBoards, FULL_EVERY_MS } = await import("@/lib/asana/stage-store");
const { toStageTask } = await import("@/lib/asana/boards");

const PRE = "1209964707152152", ANA = "1209964707152155", FQC = "1209964707152158";
const STATUS = "1209981608738450", ASSIGNED = "1208622485145355", TYPE = "1210069433508947";
type T = { gid: string; completed?: boolean; completed_at?: string | null; assignee?: { name: string; email: string } | null; memberships?: { project: { gid: string }; section: { name: string } }[]; custom_fields?: { gid: string; display_value: string | null }[]; parent?: { gid: string; name: string }; created_at?: string; due_on?: string };
const sub = (gid: string, project: string, o: Partial<T> & { status?: string; assignedOn?: string } = {}): T => ({
  gid,
  completed: o.completed ?? false,
  completed_at: o.completed_at ?? null,
  created_at: "2026-12-08T05:00:00Z",
  due_on: o.due_on ?? "2026-12-20",
  assignee: o.assignee ?? null,
  parent: { gid: `p-${gid}`, name: `Site - W${gid}` },
  memberships: [{ project: { gid: project }, section: { name: o.completed ? "Complete" : "Active" } }],
  custom_fields: [{ gid: STATUS, display_value: o.status ?? "Not Started" }, { gid: ASSIGNED, display_value: o.assignedOn ? `${o.assignedOn}T00:00:00.000Z` : null }, { gid: TYPE, display_value: "Blade External" }],
});
const RAJ = { name: "Raj  Kumar", email: "Raj.Kumar@Example.com" };

// what the fake API holds per project: open tasks, and tasks changed recently
let open: Record<string, T[]> = {};
let changed: Record<string, T[]> = {};
const calls: string[] = [];

beforeAll(() => {
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url);
    const p = u.searchParams.get("project")!;
    calls.push(`${p}:${u.searchParams.has("modified_since") ? "changed" : "open"}`);
    if (p === "fail") return Response.json({ errors: [{ message: "boom" }] }, { status: 500 });
    const data = u.searchParams.has("modified_since") ? changed[p] ?? [] : open[p] ?? [];
    return Response.json({ data, next_page: null });
  });
});
afterAll(() => vi.unstubAllGlobals());

describe("stage subtasks", () => {
  it("parses a subtask: assignee, dates in IST, the board's own section", () => {
    const r = toStageTask("fqc", FQC, sub("9", FQC, { completed: true, completed_at: "2026-12-09T20:00:00Z", assignee: RAJ, status: "Complete", assignedOn: "2026-12-09" }));
    expect(r).toMatchObject({ stage: "fqc", assignee: "Raj Kumar", assigneeEmail: "raj.kumar@example.com", assignedOn: "2026-12-09", completedOn: "2026-12-10", section: "Complete", wtgName: "Site - W9", inspectionType: "Blade External", parentGid: "p-9" });
  });

  it("first read: open subtasks plus recent changes; later reads only changes; full refresh drops vanished ones", async () => {
    const db = await getDb();
    const t0 = new Date("2026-12-10T04:00:00Z");
    open = { [PRE]: [sub("1", PRE, { assignee: RAJ, status: "In Progress", assignedOn: "2026-12-10" })], [ANA]: [sub("2", ANA), sub("3", ANA, { assignee: RAJ })], [FQC]: [] };
    changed = { [FQC]: [sub("4", FQC, { completed: true, completed_at: "2026-12-09T09:00:00Z", assignee: RAJ, status: "Complete" })] };
    calls.length = 0;
    expect((await syncStageBoards(db, t0)).errors).toEqual({});
    expect(calls.filter((c) => c.endsWith("open")).length).toBe(3);
    let rows = await db.select().from(schema.asanaStageTasks);
    expect(rows.map((r) => [r.gid, r.stage, r.completed]).sort()).toEqual([["1", "prescreen", false], ["2", "analysis", false], ["3", "analysis", false], ["4", "fqc", true]]);

    // 15 minutes later: subtask 1 completed; no full refresh yet
    changed = { [PRE]: [sub("1", PRE, { completed: true, completed_at: "2026-12-10T04:10:00Z", assignee: RAJ, status: "Complete" })] };
    open = { [PRE]: [], [ANA]: [sub("3", ANA, { assignee: RAJ })], [FQC]: [] }; // subtask 2 deleted in Asana
    calls.length = 0;
    await syncStageBoards(db, new Date(t0.getTime() + 15 * 60_000));
    expect(calls.every((c) => c.endsWith("changed"))).toBe(true);
    rows = await db.select().from(schema.asanaStageTasks);
    expect(rows.find((r) => r.gid === "1")).toMatchObject({ completed: true, completedOn: "2026-12-10" });
    expect(rows.some((r) => r.gid === "2")).toBe(true); // not seen as gone until the next full read

    // after two hours: full read removes subtask 2, keeps completed ones
    changed = {};
    await syncStageBoards(db, new Date(t0.getTime() + FULL_EVERY_MS + 60_000));
    rows = await db.select().from(schema.asanaStageTasks);
    expect(rows.map((r) => r.gid).sort()).toEqual(["1", "3", "4"]);
    const [st] = await db.select().from(schema.settings).where(eq(schema.settings.key, "asanaStages"));
    expect(st.value).toMatchObject({ trackedFrom: "2026-11-26" }); // 14 days before the first read, kept
  });

  it("status since: the day the app first saw the current status, kept while it stays", async () => {
    const db = await getDb();
    const day = (d: string) => new Date(`${d}T06:00:00Z`);
    const since = async () => (await db.select().from(schema.asanaStageTasks).where(eq(schema.asanaStageTasks.gid, "50")))[0]?.statusSince;
    changed = { [ANA]: [sub("50", ANA, { assignee: RAJ, status: "On Hold" })] };
    open = {};
    await syncStageBoards(db, day("2026-12-11")); // a full read with no open subtasks keeps the one just read as changed
    expect(await since()).toBe("2026-12-11");
    await syncStageBoards(db, day("2026-12-13")); // same status read again
    expect(await since()).toBe("2026-12-11");
    changed = { [ANA]: [sub("50", ANA, { assignee: RAJ, status: "Quality Issue" })] };
    await syncStageBoards(db, day("2026-12-14"));
    expect(await since()).toBe("2026-12-14");
  });
});
