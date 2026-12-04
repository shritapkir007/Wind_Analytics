import { describe, expect, it } from "vitest";
import { PIPELINE_TRACKERS, QUALITY_TRACKERS, TRACKERS } from "@/lib/pipeline";
import { matchSite, siteCounts, type SiteTask } from "@/lib/priority";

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
  const t = (board: string, site: string | null, section: string): SiteTask => ({ board, site, section });
  const tasks = [
    t("pipeline", "Envision- Cleanmax Babra- P-8003", "Prescreen"),
    t("pipeline", "Envision- Cleanmax Babra- P-8003", "Prescreen"),
    t("pipeline", "Envision- Cleanmax Babra- P-8003", "Analysis"),
    t("pipeline", "envision- cleanmax babra- p-8003", "FQC"), // same site, other spelling
    t("pipeline", "Envision- Cleanmax Babra- P-8003", "Pending Upload"), // not counted
    t("qi", "Envision- Cleanmax Babra- P-8003", "Ops - Action Needed"),
    t("pipeline", "Ostro Kutch", "FQC"),
    t("pipeline", null, "Analysis"),
  ];

  it("counts WTGs per section and open quality issues", () => {
    expect(siteCounts("Cleanmax Babra- P-8003", null, tasks)).toMatchObject({ asanaSite: "Envision- Cleanmax Babra- P-8003", prescreen: 2, analysis: 1, fqc: 1, qi: 1, wtgs: 4 });
    expect(siteCounts("Ostro Kutch", "", tasks)).toMatchObject({ match: "exact", fqc: 1, wtgs: 1, qi: 0 });
  });

  it("a finished or unknown site counts zero", () => {
    expect(siteCounts("Foard City", null, tasks)).toMatchObject({ match: "none", wtgs: 0, qi: 0 });
    expect(siteCounts("Foard City", "Foard City", tasks)).toMatchObject({ match: "set", wtgs: 0 });
  });
});
