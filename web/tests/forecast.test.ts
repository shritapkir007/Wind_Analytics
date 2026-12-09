import { describe, expect, it } from "vitest";
import { finishedSince, forecastSite } from "@/lib/forecast";
import { atRisk } from "@/lib/priority";

describe("finished WTGs between syncs", () => {
  const t = (gid: string, wtg: string, site = "Torrent") => ({ gid, site, wtg, inspectionType: "Blade External", client: "Envision India" });

  it("counts pipeline tasks that left the board, but not those now open on Quality Issues", () => {
    const prev = [t("1", "DUV-A-001"), t("2", "DUV-A-014"), t("3", "DUV-A-017"), t("4", "DUV-A-116")];
    const done = finishedSince(prev, ["1"], [{ site: "torrent", wtg: "duv-a-017" }]);
    expect(done?.map((d) => d.gid)).toEqual(["2", "4"]);
  });

  it("a QI task of the same WTG on another site does not hide the finish", () => {
    expect(finishedSince([t("1", "B01")], [], [{ site: "Other site", wtg: "B01" }])?.map((d) => d.gid)).toEqual(["1"]);
  });

  it("records nothing when over half of a large board disappears at once (a partial read)", () => {
    const prev = Array.from({ length: 120 }, (_, i) => t(String(i), `W${i}`));
    expect(finishedSince(prev, prev.slice(0, 40).map((x) => x.gid), [])).toBeNull();
    expect(finishedSince(prev, prev.slice(0, 80).map((x) => x.gid), [])).toHaveLength(40);
  });
});

describe("priority-site forecast", () => {
  const today = "2026-12-20";
  const done = (n: number, site = "Torrent", type = "Blade External", day = "2026-12-15") => Array.from({ length: n }, () => ({ site, inspectionType: type, doneOn: day }));
  const base = { asanaSite: "Torrent", remaining: 10, etd: "2026-12-31", today, done: done(14), since: "2026-12-01" };

  it("estimates the finish from the site's own pace over 14 days and compares it with the ETD", () => {
    // 14 finished in 14 days = 1/day; 10 left → 30 Dec, before the 31 Dec ETD
    expect(forecastSite(base)).toMatchObject({ state: "on_track", perDay: 1, finish: "2026-12-30", text: "Est. 30 Dec · on track · 1/day" });
    expect(forecastSite({ ...base, etd: "2026-12-25" })).toMatchObject({ state: "at_risk", finish: "2026-12-30", text: "Est. 30 Dec · 5 days after ETD · 1/day" });
    expect(forecastSite({ ...base, etd: null })).toMatchObject({ state: "no_etd", finish: "2026-12-30" });
    expect(forecastSite({ ...base, etd: "2026-12-18" })).toMatchObject({ state: "late" });
  });

  it("only counts this site (any spelling), the picked type, and the last 14 days", () => {
    const mixed = [...done(7), ...done(7, "torrent "), ...done(20, "Other"), ...done(20, "Torrent", "Blade External", "2026-11-01")];
    expect(forecastSite({ ...base, done: mixed }).perDay).toBe(1);
    expect(forecastSite({ ...base, type: "Internal", done: [...done(14), ...done(7, "Torrent", "Blade Internal")] })).toMatchObject({ perDay: 0.5, finish: "2027-01-09", state: "at_risk", text: "Est. 9 Jan · 9 days after ETD · 3.5/week" });
  });

  it("says so when it cannot estimate", () => {
    expect(forecastSite({ ...base, since: "2026-12-19" }).state).toBe("measuring");
    expect(forecastSite({ ...base, since: null }).state).toBe("measuring");
    expect(forecastSite({ ...base, done: [] })).toMatchObject({ state: "stalled", text: "No WTG finished in 14 days" });
    expect(forecastSite({ ...base, done: [], etd: "2026-12-10" })).toMatchObject({ state: "late", text: "No WTG finished in 14 days" }); // overdue, not "at risk"
    expect(forecastSite({ ...base, remaining: 0 }).state).toBe("done");
    expect(forecastSite({ ...base, asanaSite: null }).state).toBe("unknown");
    // a shorter history uses the days it has
    expect(forecastSite({ ...base, since: "2026-12-15", done: done(5, "Torrent", "Blade External", "2026-12-18") })).toMatchObject({ perDay: 1, finish: "2026-12-30" });
  });

  it("at risk = forecast misses the ETD, or nothing finished lately with an ETD ahead", () => {
    expect(atRisk({ etd: "2026-12-25", forecast: { state: "at_risk" } })).toBe(true);
    expect(atRisk({ etd: "2026-12-25", forecast: { state: "stalled" } })).toBe(true);
    expect(atRisk({ etd: null, forecast: { state: "stalled" } })).toBe(false);
    expect(atRisk({ etd: "2026-12-25", forecast: { state: "on_track" } })).toBe(false);
  });
});
