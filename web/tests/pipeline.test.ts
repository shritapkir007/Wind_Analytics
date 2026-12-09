import { describe, expect, it } from "vitest";
import { PIPELINE_TRACKERS, QUALITY_TRACKERS, TRACKERS } from "@/lib/pipeline";
import { filterSites, matchSite, readyToClose, sameCustomer, siteCounts, siteOptions, type SiteTask } from "@/lib/priority";

describe("trackers", () => {
  it("splits the pipeline cards from the quality & audit panels", () => {
    expect(PIPELINE_TRACKERS.map((t) => t.id)).toEqual(["ext", "ext_qi", "int", "int_dp", "zdt", "zdt_dp", "skyspecs"]);
    expect(QUALITY_TRACKERS.map((t) => t.id)).toEqual(["critical", "missed", "accurance_missed"]);
    expect(PIPELINE_TRACKERS.length + QUALITY_TRACKERS.length).toBe(TRACKERS.length);
  });
});

// Site names as they are in Asana (4 Dec 2026) and in the old Priority tab.
const SITES = ["AKHFENNIR", "AKHFENNIR -ALSTOM0054", "BBWF1", "Envision- Cleanmax Babra- P-8003", "Envision-Amrali Babra GJ P8023", "Ostro Kutch", "SANTA CRUZ II", "SANTA CRUZ III", "SANTA CRUZ IV", "Thanet"];

describe("priority sites: which Asana site", () => {
  it("prefers the site a lead picked", () => {
    expect(matchSite("Anything", "SANTA CRUZ II", SITES)).toEqual({ site: "SANTA CRUZ II", match: "set", candidates: [] });
  });

  it("matches the same name ignoring case, spaces and punctuation", () => {
    expect(matchSite("ostro  kutch", null, SITES)).toMatchObject({ site: "Ostro Kutch", match: "exact" });
    expect(matchSite("Akhfennir", null, SITES)).toMatchObject({ site: "AKHFENNIR", match: "exact" }); // not the -ALSTOM0054 one
  });

  it("matches a name one Asana site contains, or that contains it", () => {
    expect(matchSite("Cleanmax Babra- P-8003", null, SITES)).toMatchObject({ site: "Envision- Cleanmax Babra- P-8003", match: "name" });
    expect(matchSite("Envision-Amrali Babra", null, SITES)).toMatchObject({ site: "Envision-Amrali Babra GJ P8023", match: "name" });
    expect(matchSite("Thanet Offshore", null, SITES)).toMatchObject({ site: "Thanet", match: "name" });
  });

  it("does not guess when several fit, or none", () => {
    expect(matchSite("Santa Cruz", null, SITES)).toEqual({ site: null, match: "ambiguous", candidates: ["SANTA CRUZ II", "SANTA CRUZ III", "SANTA CRUZ IV"] });
    expect(matchSite("Foard City", null, SITES)).toMatchObject({ site: null, match: "none" });
    expect(matchSite("--", null, SITES)).toMatchObject({ site: null, match: "none" });
  });
});

describe("priority sites: live counts", () => {
  const t = (board: string, site: string | null, section: string, status: string | null = null, wtg: string | null = null): SiteTask => ({ board, site, section, status, wtg });
  const tasks = [
    { ...t("pipeline", "Envision- Cleanmax Babra- P-8003", "Prescreen"), inspectionType: "Blade Internal" },
    { ...t("pipeline", "Envision- Cleanmax Babra- P-8003", "Prescreen"), inspectionType: "Blade External" },
    t("pipeline", "Envision- Cleanmax Babra- P-8003", "Analysis"),
    t("pipeline", "envision- cleanmax babra- p-8003", "FQC"), // same site, other spelling
    t("pipeline", "Envision- Cleanmax Babra- P-8003", "Pending Upload"), // not counted
    t("qi", "Envision- Cleanmax Babra- P-8003", "Ops - Action Needed"),
    t("pipeline", "Ostro Kutch", "FQC"),
    t("pipeline", null, "Analysis"),
    // WTGs with a quality issue count in QI only
    t("pipeline", "Ostro Kutch", "Analysis", "Quality Issue", "OK-01"),
    t("pipeline", "Ostro Kutch", "FQC", "Priority", "OK-02"),
    t("qi", "Ostro Kutch", "Ops - Action Needed", null, "OK-02"),
    t("pipeline", "Ostro Kutch", "Prescreen", "Not Started", "OK-03"),
  ];

  it("counts WTGs per section and open quality issues", () => {
    expect(siteCounts("Cleanmax Babra- P-8003", null, tasks)).toMatchObject({ asanaSite: "Envision- Cleanmax Babra- P-8003", prescreen: 2, analysis: 1, fqc: 1, qi: 1, wtgs: 4, types: ["External", "Internal"] });
    expect(siteCounts("Ostro Kutch", "", tasks)).toMatchObject({ match: "exact", prescreen: 1, analysis: 0, fqc: 1, wtgs: 2, qi: 1 });
  });

  it("with an inspection type picked, only that type counts", () => {
    const typed = [
      { ...t("pipeline", "Thanet", "Prescreen"), inspectionType: "Blade External" },
      { ...t("pipeline", "Thanet", "Analysis"), inspectionType: "Blade Internal" },
      { ...t("qi", "Thanet", "Ops - Action Needed"), inspectionType: "Blade Internal" },
    ];
    expect(siteCounts("Thanet", null, typed, undefined, "External")).toMatchObject({ prescreen: 1, analysis: 0, qi: 0, wtgs: 1, types: ["External"] });
    expect(siteCounts("Thanet", null, typed, undefined, "Internal")).toMatchObject({ prescreen: 0, analysis: 1, qi: 1, wtgs: 1, types: ["Internal"] });
    expect(siteCounts("Thanet", null, typed, undefined, "")).toMatchObject({ wtgs: 2, qi: 1, types: ["External", "Internal"] });
  });

  it("a finished or unknown site counts zero", () => {
    expect(siteCounts("Foard City", null, tasks)).toMatchObject({ match: "none", wtgs: 0, qi: 0, types: [] });
    expect(siteCounts("Foard City", "Foard City", tasks)).toMatchObject({ match: "set", wtgs: 0 });
  });
});

describe("priority sites: filters", () => {
  const done = (s: string) => /^complete/i.test(s);
  const site = (site: string, o: Partial<{ customer: string; requestedBy: string; sla: string; status: string; comments: string; etd: string | null; match: "exact" | "none" | "ambiguous"; wtgs: number; types: string[] }> = {}) => ({
    site,
    customer: o.customer ?? "",
    requestedBy: o.requestedBy ?? "",
    sla: o.sla ?? "",
    status: o.status ?? "In progress",
    comments: o.comments ?? "",
    etd: o.etd ?? null,
    live: { asanaSite: o.match === "exact" ? site : null, match: o.match ?? "exact", wtgs: o.wtgs ?? 0, types: o.types ?? [] },
  });
  const rows = [
    site("Ostro Kutch", { customer: "Vestas", status: "In-progress", etd: "2026-11-19", wtgs: 7, sla: "Within SLA", types: ["External", "Internal"] }),
    site("Engie Tattapparai", { customer: "Vestas", status: "On hold", etd: "2026-11-24", match: "none" }),
    site("Santa Cruz", { customer: "GE", match: "ambiguous", comments: "pilot reshoot", types: ["Internal"] }),
    site("Foard City", { customer: "GE", status: "Complete", etd: "2026-11-15", match: "none", sla: "--" }),
  ];
  const today = "2026-11-23";
  const names = (f: object) => filterSites(rows, f, today, done).map((s) => s.site);

  it("multi-select fields treat spellings alike and match any picked value", () => {
    expect(names({ status: ["inprogress"] })).toEqual(["Ostro Kutch", "Santa Cruz"]); // "In-progress" and "In progress"
    expect(names({ customer: ["ge", "vestas"], status: ["onhold", "complete"] })).toEqual(["Engie Tattapparai", "Foard City"]);
    expect(names({ sla: ["_none"] })).toEqual(["Engie Tattapparai", "Santa Cruz", "Foard City"]); // "" and "--" are not set
  });

  it("inspection type matches any of a site's types; no open tasks is (not set)", () => {
    expect(names({ type: ["external"] })).toEqual(["Ostro Kutch"]);
    expect(names({ type: ["internal"] })).toEqual(["Ostro Kutch", "Santa Cruz"]);
    expect(names({ type: ["_none"] })).toEqual(["Engie Tattapparai", "Foard City"]);
    expect(siteOptions(rows, {}, "type", today, done).map((o) => [o.label, o.n])).toEqual([["External", 1], ["Internal", 2], ["(not set)", 2]]);
  });

  it("filters by ETD, Asana state and search", () => {
    expect(names({ etd: "overdue" })).toEqual(["Ostro Kutch"]); // Foard City is complete
    expect(names({ etd: "soon" })).toEqual(["Engie Tattapparai"]);
    expect(names({ etd: "none" })).toEqual(["Santa Cruz"]);
    expect(names({ asana: "wtgs" })).toEqual(["Ostro Kutch"]);
    expect(names({ asana: "none" })).toEqual(["Engie Tattapparai", "Foard City"]);
    expect(names({ asana: "pick" })).toEqual(["Santa Cruz"]);
    expect(names({ q: "RESHOOT" })).toEqual(["Santa Cruz"]);
  });

  it("flags open sites with nothing open in Asana as ready to close", () => {
    expect(names({ asana: "close" })).toEqual([]); // Engie is on hold, Foard City complete, Santa Cruz ambiguous, Ostro has WTGs
    const engie = { ...rows[1], status: "In progress" };
    expect(readyToClose(engie, done)).toBe(true);
    expect(readyToClose({ ...engie, live: { ...engie.live, qi: 2 } }, done)).toBe(false); // open quality issues
    expect(readyToClose({ ...engie, live: { ...engie.live, asanaRead: false } }, done)).toBe(false); // Asana never read
  });

  it("offers each field's values with counts under the other filters", () => {
    expect(siteOptions(rows, { customer: ["vestas"] }, "status", today, done)).toEqual([
      { value: "inprogress", label: "In-progress", n: 1 },
      { value: "onhold", label: "On hold", n: 1 },
    ]);
    // the field's own filter does not narrow its options
    expect(siteOptions(rows, { customer: ["vestas"] }, "customer", today, done).map((o) => [o.label, o.n])).toEqual([["GE", 2], ["Vestas", 2]]);
  });
});

describe("priority sites: another customer's site is not matched by name", () => {
  const task = (site: string, client: string | null, section = "FQC"): SiteTask => ({ board: "pipeline", site, section, status: "Not Started", client });
  const tasks = [task("Torrent", "Envision India"), task("Torrent", "Envision India"), task("Torrent", "Envision India", "Analysis")];

  it("keeps a customer's own site and drops a name-only match of another customer (9 Dec 2026)", () => {
    expect(siteCounts("Torrent", null, tasks, undefined, null, "Envision")).toMatchObject({ asanaSite: "Torrent", match: "exact", wtgs: 3 });
    expect(siteCounts("Torrent Gujurat", null, tasks, undefined, null, "GE")).toMatchObject({ asanaSite: null, match: "none", wtgs: 0, otherCustomer: ["Torrent"] });
    expect(siteCounts("Torrent Gujurat", null, tasks, undefined, null, "Envision")).toMatchObject({ asanaSite: "Torrent", match: "name", wtgs: 3 });
  });

  it("still matches by name when the customer or the clients are unknown, and a lead's pick always wins", () => {
    expect(siteCounts("Torrent Gujurat", null, tasks)).toMatchObject({ asanaSite: "Torrent", wtgs: 3 });
    expect(siteCounts("Torrent Gujurat", null, [task("Torrent", null)], undefined, null, "GE")).toMatchObject({ asanaSite: "Torrent", wtgs: 1 });
    expect(siteCounts("Torrent Gujurat", "Torrent", tasks, undefined, null, "GE")).toMatchObject({ asanaSite: "Torrent", match: "set", wtgs: 3 });
  });

  it("an exact name is the site whatever the customer", () => {
    expect(siteCounts("Torrent", null, tasks, undefined, null, "GE")).toMatchObject({ asanaSite: "Torrent", match: "exact" });
  });

  it("compares customers by their first word or prefix", () => {
    expect(sameCustomer("Envision", "Envision India")).toBe(true);
    expect(sameCustomer("GE", "GE Vernova")).toBe(true);
    expect(sameCustomer("GE", "Envision India")).toBe(false);
    expect(sameCustomer("Vestas", "Vestas Wind Systems")).toBe(true);
    expect(sameCustomer("", "Envision India")).toBe(true);
  });
});
