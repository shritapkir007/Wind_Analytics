// The Asana reader + storage against a fake Asana API (no network).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.PGLITE_DIR = ":memory:";
process.env.APP_TODAY = "2026-12-02";
process.env.ASANA_TOKEN = "test-token";
process.env.ASANA_MORNING_AT = "99:99"; // morning count time not reached yet

const { BOARDS } = await import("@/lib/asana/boards");
const { getDb, schema } = await import("@/lib/db");
const { syncAsana } = await import("@/lib/asana/store");

// Fake boards: sections and open tasks per section.
const SECTIONS: Record<string, [string, number, Record<string, string>?][]> = {
  "1213956782776996": [["Yet to Upload Data", 0], ["In Progress", 230], ["Issue/Error", 98], ["Uploaded to SkySpecs", 5000]],
  "1211143510350507": [["Pending Upload", 25], ["Pre-Processing", 81], ["Pilot Uploader", 0]],
  "1210262316127969": [["Engineering - Needs Review", 3, { "1210069433508947": "Blade External" }], ["Duplicate/Cancelled", 7, { "1210069433508947": "Blade External" }]],
};
const calls: string[] = [];
let throttled = false;

beforeAll(() => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push(u.pathname + u.search);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
    if (!throttled) {
      throttled = true;
      return new Response("{}", { status: 429, headers: { "retry-after": "0" } });
    }
    const m = u.pathname.match(/projects\/(\d+)\/sections/);
    if (m) {
      const secs = SECTIONS[m[1]];
      if (!secs) return Response.json({ errors: [{ message: "Not a recognized ID" }] }, { status: 404 });
      return Response.json({ data: secs.map(([name], i) => ({ gid: `${m[1]}-${i}`, name })), next_page: null });
    }
    const boardOf = u.searchParams.get("project");
    if (boardOf) {
      // missed-defect boards: every task
      if (boardOf === "1212715159490708") return Response.json({ errors: [{ message: "Forbidden" }] }, { status: 403 });
      const data = [
        { gid: "d1", name: "Traverse", created_at: "2026-12-01T05:00:00Z", completed: false, assignee: { name: "Asha Rao" }, memberships: [{ project: { gid: boardOf }, section: { name: "Analysis Missed Checkpoints" } }], custom_fields: [{ gid: "1212715178638704", display_value: "Analysis" }, { gid: "1212715178638690", display_value: "Sev 4" }] },
        { gid: "d2", name: "Beaver Creek", created_at: "2026-11-20T05:00:00Z", completed: false, assignee: null, memberships: [{ project: { gid: boardOf }, section: { name: "Reviewed" } }], custom_fields: [] },
      ];
      return Response.json({ data, next_page: null });
    }
    const sec = u.searchParams.get("section")!;
    expect(u.searchParams.get("completed_since")).toBe("now");
    const [project, i] = sec.split("-");
    const [, n, fields] = SECTIONS[project][Number(i)];
    const offset = Number(u.searchParams.get("offset") ?? 0);
    const size = Math.min(100, n - offset);
    const data = Array.from({ length: size }, (_, k) => ({ gid: `${sec}-${offset + k}`, custom_fields: Object.entries(fields ?? {}).map(([gid, display_value]) => ({ gid, display_value })) }));
    return Response.json({ data, next_page: offset + size < n ? { offset: String(offset + size) } : null });
  });
});
afterAll(() => vi.unstubAllGlobals());

describe("reading Asana", () => {
  it("counts open tasks page by page, skips finished sections, reports boards it cannot see", async () => {
    const db = await getDb();
    const r = await syncAsana(db);
    expect(r?.error).toMatch(/Wind Analysis Pipeline: Asana 404.*cannot see this board/);
    expect(r?.read).toBe(230 + 98 + 25 + 81 + 3 + 2);
    // finished sections are never read
    expect(calls.some((c) => c.includes("1213956782776996-3"))).toBe(false);
    expect(calls.some((c) => c.includes("1210262316127969-1"))).toBe(false);
    const rows = await db.select().from(schema.asanaCounts);
    const get = (t: string, s: string) => rows.find((x) => x.tracker === t && x.stage === s)?.count;
    expect([get("skyspecs", "in_progress"), get("skyspecs", "issue_error"), get("skyspecs", "yet_to_upload")]).toEqual([230, 98, 0]);
    expect([get("zdt_dp", "pending_upload"), get("zdt_dp", "preprocessing")]).toEqual([25, 81]);
    expect([get("ext_qi", "eng_review"), get("ext", "quality_issues")]).toEqual([3, 3]);
    expect(rows.every((x) => x.date === "2026-12-02")).toBe(true);
    // every task of the missed-defect board is stored; the Accurance board could not be read
    const defects = await db.select().from(schema.asanaDefects);
    expect(defects.map((d) => [d.board, d.name, d.analyst, d.reviewed, d.loggedOn])).toEqual(expect.arrayContaining([["missed", "Traverse", "Asha Rao", false, "2026-12-01"], ["missed", "Beaver Creek", null, true, "2026-11-20"]]));
    expect(r?.error).toMatch(/Accurance missed defects \(all tasks\): Asana 403/);
    // boards that failed wrote nothing
    expect(rows.some((x) => x.tracker === "critical")).toBe(false);
    expect(BOARDS).toHaveLength(8);
  });

  it("replaces the day's earlier count on the next sync and keeps the first count after the morning time", async () => {
    const db = await getDb();
    const sky = async () => (await db.select().from(schema.asanaCounts)).filter((x) => x.tracker === "skyspecs" && x.stage === "in_progress");
    expect((await sky())[0]).toMatchObject({ count: 230, morningCount: null });
    process.env.ASANA_MORNING_AT = "00:00"; // morning time reached
    SECTIONS["1213956782776996"][1][1] = 200;
    await syncAsana(db);
    expect(await sky()).toMatchObject([{ count: 200, morningCount: 200 }]);
    SECTIONS["1213956782776996"][1][1] = 190; // work done later in the day
    await syncAsana(db);
    expect(await sky()).toMatchObject([{ count: 190, morningCount: 200 }]);
  });

  it("checks the morning time in India time", async () => {
    const { morningReached } = await import("@/lib/asana/store");
    expect(morningReached(new Date("2026-12-02T03:59:00Z"), "09:30")).toBe(false); // 09:29 IST
    expect(morningReached(new Date("2026-12-02T04:00:00Z"), "09:30")).toBe(true); // 09:30 IST
  });
});

describe("parallel run and switch", () => {
  it("compares Asana with the sheet, then the dashboard can switch to Asana with sheet history kept", async () => {
    const db = await getDb();
    const { compareSources, pipelineView, asanaPanelsView } = await import("@/lib/domain/pipeline");
    // sheet counted Skyspecs on 1 Dec; Asana read on 2 Dec (200 in progress, 98 issue/error from above)
    await db.insert(schema.pipelineCounts).values([
      { tracker: "skyspecs", stage: "yet_to_upload", date: "2026-12-01", count: 0, hash: "" },
      { tracker: "skyspecs", stage: "in_progress", date: "2026-12-01", count: 210, hash: "" },
      { tracker: "skyspecs", stage: "issue_error", date: "2026-12-01", count: 98, hash: "" },
      { tracker: "skyspecs", stage: "in_progress", date: "2026-11-30", count: 205, hash: "" },
    ]);
    await db.insert(schema.asanaCounts).values({ tracker: "zdt_dp", stage: "_unsorted", date: "2026-12-02", count: 4, capturedAt: "2026-12-02T05:00:00Z" });

    const cmp = await compareSources("2026-12-02");
    const sky = cmp.trackers.find((t) => t.tracker.id === "skyspecs")!;
    // compared at the morning count (200), latest (190) shown alongside
    expect(sky).toMatchObject({ basis: "morning", asanaTotal: 298, asanaNowTotal: 288, sheetTotal: 308, sheetDate: "2026-12-01" });
    expect(sky.rows.find((r) => r.stage === "in_progress")).toMatchObject({ asana: 200, now: 190, sheet: 210 });
    const zdtDp = cmp.trackers.find((t) => t.tracker.id === "zdt_dp")!;
    expect(zdtDp.rows.find((r) => r.stage === "pending_upload")).toMatchObject({ asana: 25, sheet: null }); // new from Asana
    expect(zdtDp.rows.find((r) => r.stage === "_unsorted")).toMatchObject({ now: 4 });
    expect(zdtDp.asanaTotal).toBe(106); // diagnostics are not added to totals

    // default: the sheet
    expect((await pipelineView("2026-12-02", 60)).find((v) => v.tracker.id === "skyspecs")).toMatchObject({ asOf: "2026-12-01", total: 308 });
    // switched: Asana for today, the sheet's history before the first Asana day
    const live = (await pipelineView("2026-12-02", 60, "asana")).find((v) => v.tracker.id === "skyspecs")!;
    expect(live).toMatchObject({ asOf: "2026-12-02", total: 288, prevDate: "2026-12-01", prevTotal: 308, updatedBy: "Asana" });
    expect(live.series.map((p) => p.date)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(live.stages.some((s) => s.id.startsWith("_"))).toBe(false);

    // quality & audit panels are Asana-only trackers
    const panels = await asanaPanelsView("2026-12-02");
    expect(panels.map((p) => p.tracker.id)).toEqual(["critical", "missed", "accurance_missed"]);
  });
});
