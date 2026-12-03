import { describe, expect, it } from "vitest";

process.env.PGLITE_DIR = ":memory:";
delete process.env.ASANA_TOKEN;

describe("sync when a page is opened", async () => {
  const { getDb, schema } = await import("@/lib/db");
  const { syncIfStale, autoSyncEnabled } = await import("@/lib/sync/run");
  const db = await getDb();
  // In-app mode: a sync needs no Google access (it rolls the calendar and reads Asana if set).
  await db.insert(schema.settings).values({ key: "dataMode", value: { mode: "app" }, updatedAt: new Date().toISOString() }).onConflictDoUpdate({ target: schema.settings.key, set: { value: { mode: "app" } } });

  it("is off in tests and on Vercel", () => {
    const keep = { ...process.env };
    delete process.env.AUTO_SYNC;
    delete process.env.VERCEL;
    expect(autoSyncEnabled()).toBe(false);
    process.env.VERCEL = "1";
    expect(autoSyncEnabled()).toBe(true);
    process.env.AUTO_SYNC = "0";
    expect(autoSyncEnabled()).toBe(false);
    process.env = keep;
  });

  it("starts one sync when data is older than 15 minutes, even if many pages open at once", async () => {
    const t0 = new Date("2026-12-03T05:00:00Z");
    const results = await Promise.all([syncIfStale(t0), syncIfStale(t0), syncIfStale(t0), syncIfStale(t0)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.find(Boolean)!.error).toBeUndefined();
    expect(results.find(Boolean)!.status).toBe("success");
    // 10 minutes later: still fresh, nothing starts.
    expect(await syncIfStale(new Date("2026-12-03T05:10:00Z"))).toBeNull();
    // 16 minutes later: stale again.
    expect((await syncIfStale(new Date("2026-12-03T05:16:00Z")))?.status).toBe("success");
    const runs = await db.select().from(schema.syncRuns);
    expect(runs.filter((r) => r.trigger === "auto")).toHaveLength(2);
    expect(runs.every((r) => r.status === "success")).toBe(true);
  });
});
