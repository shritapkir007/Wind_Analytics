import { describe, expect, it } from "vitest";
import { buildSiteDirectory, dirOptions, directoryTsv, filterDirectory, type DirTask } from "@/lib/site-directory";

const t = (board: string, section: string, site: string | null, client: string | null, type: string | null, team: string | null = "Zeitview"): DirTask => ({ board, section, site, client, inspectionType: type, analysisTeam: team });
const tasks = [
  t("pipeline", "Prescreen", "Ostro Kutch", "Vestas", "Blade External"),
  t("pipeline", "FQC", "ostro  kutch", "Vestas", "Blade External"), // same site, other spelling
  t("pipeline", "Analysis", "Caddo", "GE", "Blade External", "Accurance"),
  t("pipeline", "Analysis", "Caddo", "Allete", "Blade External", "Accurance"),
  t("pipeline", "Analysis", "Caddo", "GE", "Blade External"),
  t("pipeline", "FQC", "Lacy Creek", "NextEra", "Tower/Transition Piece"),
  t("pipeline", "FQC", "EDF Sitac", "GE", "Blade Internal", null),
  t("pipeline", "Prescreen", "EDF Sitac", "GE", "Blade External"),
  t("pipeline", "Pending Upload", "Only Pending", "GE", "Blade External"), // outside Prescreen / Analysis / FQC
  t("qi", "Ops - Action Needed", "Ostro Kutch", "Vestas", "Blade External"),
  t("pipeline", "Analysis", null, "GE", "Blade External"), // no site: left out
];

describe("All Asana sites", () => {
  const rows = buildSiteDirectory(tasks);

  it("one row per site with its customers, inspection types and teams, sorted by customer", () => {
    expect(rows.map((r) => [r.site, r.customers.join("|"), r.types.join("|"), r.teams.join("|"), r.tasks])).toEqual([
      ["Caddo", "GE|Allete", "External", "Accurance|Zeitview", 3],
      ["EDF Sitac", "GE", "External|Internal", "Zeitview", 2],
      ["Lacy Creek", "NextEra", "Tower/Transition Piece", "Zeitview", 1],
      ["Ostro Kutch", "Vestas", "External", "Zeitview", 2],
    ]);
    expect(rows.find((r) => r.site === "Ostro Kutch")).toMatchObject({ prescreen: 1, fqc: 1, qi: 0 });
  });

  it("every open task widens the list", () => {
    const all = buildSiteDirectory(tasks, "all");
    expect(all.map((r) => r.site)).toContain("Only Pending");
    expect(all.find((r) => r.site === "Ostro Kutch")).toMatchObject({ qi: 1, tasks: 3 });
  });

  it("filters by customer, type and team (any value) and search", () => {
    const names = (f: object) => filterDirectory(rows, f).map((r) => r.site);
    expect(names({ customer: ["allete"] })).toEqual(["Caddo"]);
    expect(names({ type: ["internal", "towertransitionpiece"] })).toEqual(["EDF Sitac", "Lacy Creek"]);
    expect(names({ team: ["accurance"] })).toEqual(["Caddo"]);
    expect(names({ q: "kutch" })).toEqual(["Ostro Kutch"]);
    expect(dirOptions(rows, {}, "team").map((o) => [o.label, o.n])).toEqual([["Accurance", 1], ["Zeitview", 4]]);
  });

  it("copies as a tab-separated table", () => {
    const tsv = directoryTsv(rows.slice(0, 1)).split("\n");
    expect(tsv[0]).toBe("Site\tCustomer\tInspection type\tAnalysis team\tPrescreen\tAnalysis\tFQC\tQI\tOpen tasks");
    expect(tsv[1]).toBe("Caddo\tGE, Allete\tExternal\tAccurance, Zeitview\t0\t3\t0\t0\t3");
  });
});
