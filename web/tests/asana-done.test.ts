// Finished WTGs recorded between two Asana syncs, against a fake Asana API (no network).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.PGLITE_DIR = ":memory:";
process.env.APP_TODAY = "2026-12-09";
process.env.ASANA_TOKEN = "test-token";

const { getDb, schema } = await import("@/lib/db");
const { syncAsana } = await import("@/lib/asana/store");

const PIPELINE = "1209994775498763";
const QI = "1210262316127969";
const SITE = "1207278562611403";
const WTG = "1204062090198221";
const TYPE = "1210069433508947";
const task = (gid: string, site: string, wtg: string) => ({ gid, custom_fields: [{ gid: SITE, display_value: site }, { gid: WTG, display_value: wtg }, { gid: TYPE, display_value: "Blade External" }] });
// open tasks per board and section
let open: Record<string, Record<string, ReturnType<typeof task>[]>> = {};

beforeAll(() => {
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url);
    const m = u.pathname.match(/projects\/(\d+)\/sections/);
    if (m) {
      const secs = open[m[1]];
      if (!secs) return Response.json({ errors: [{ message: "Not a recognized ID" }] }, { status: 404 });
      return Response.json({ data: Object.keys(secs).map((name) => ({ gid: `${m[1]}|${name}`, name })), next_page: null });
    }
    if (u.searchParams.get("project")) return Response.json({ errors: [{ message: "Forbidden" }] }, { status: 403 });
    const [project, name] = u.searchParams.get("section")!.split("|");
    return Response.json({ data: open[project][name], next_page: null });
  });
});
afterAll(() => vi.unstubAllGlobals());

describe("finished WTGs", () => {
  it("records pipeline tasks that left the board between syncs, not those that went to Quality Issues", async () => {
    const db = await getDb();
    open = {
      [PIPELINE]: { Prescreen: [task("p1", "Torrent", "A-001")], FQC: [task("p2", "Torrent", "A-014"), task("p3", "Torrent", "A-017"), task("p4", "Caddo", "B-02")] },
      [QI]: { "Engineering - Needs Review": [] },
    };
    await syncAsana(db);
    // the first sync has nothing to compare with
    expect(await db.select().from(schema.asanaDone)).toEqual([]);
    expect(await db.select().from(schema.settings)).toEqual(expect.arrayContaining([expect.objectContaining({ key: "asanaDoneSince", value: { date: "2026-12-09" } })]));

    // p2 and p4 move to Complete; p3 goes to Quality Issues; p1 moves on to Analysis
    open = {
      [PIPELINE]: { Prescreen: [], Analysis: [task("p1", "Torrent", "A-001")], FQC: [] },
      [QI]: { "Engineering - Needs Review": [task("q1", "Torrent", "A-017")] },
    };
    await syncAsana(db);
    const done = await db.select().from(schema.asanaDone);
    expect(done.map((d) => [d.gid, d.site, d.wtg, d.inspectionType, d.doneOn]).sort()).toEqual([
      ["p2", "Torrent", "A-014", "Blade External", "2026-12-09"],
      ["p4", "Caddo", "B-02", "Blade External", "2026-12-09"],
    ]);

    // a later sync does not record them twice
    await syncAsana(db);
    expect(await db.select().from(schema.asanaDone)).toHaveLength(2);
  });
});
