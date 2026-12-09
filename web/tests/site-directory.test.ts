import { describe, expect, it } from "vitest";
import { buildSiteDirectory, dirOptions, directoryTsv, filterDirectory, siteExplorerHref, prioritySiteLinks, siteInsightsUrl, type DirTask } from "@/lib/site-directory";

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
    expect(tsv[0]).toBe("Site\tCustomer\tInspection type\tAnalysis team\tPrescreen\tAnalysis\tFQC\tQI\tOpen tasks\tInsights link");
    expect(tsv[1]).toBe("Caddo\tGE, Allete\tExternal\tAccurance, Zeitview\t0\t3\t0\t0\t3\t");
  });

  it("links each site to its Insights inspection(s) and its Asana tasks", () => {
    // live format (CleanMax Honavad, Dec 2026): WTGs of one site inspection differ only in assetInspectionId
    const wtg = (id: string, insp = "DBSI0105167191") => `https://insights.zeitview.com/inspections/DBML1457236262/${insp}?assetInspectionId=${id}&oid=DBORG0802691941`;
    const page = (insp = "DBSI0105167191") => `https://insights.zeitview.com/inspections/DBML1457236262/${insp}/assets?view=list&tab=assets&assetClass=Wind&oid=DBORG0802691941`;
    expect(siteInsightsUrl(wtg("8552df35"))).toBe(page());
    expect(siteInsightsUrl("https://insights.zeitview.com/inspections/DBML1/DBSI2/DBI5-22?oid=O1&assetClass=Wind&inspectionTab=anomalies")).toBe("https://insights.zeitview.com/inspections/DBML1/DBSI2/assets?view=list&tab=assets&assetClass=Wind&oid=O1");
    expect(siteInsightsUrl("https://insights.zeitview.com/inspections/DBML4369276006/DBSI7233732971/DBI983657152533-224837983?assetInspectionId=beac1836&assetClass=Wind&oid=DBORG4561578294&inspectionTab=anomalies")).toBe("https://insights.zeitview.com/inspections/DBML4369276006/DBSI7233732971/assets?view=list&tab=assets&assetClass=Wind&oid=DBORG4561578294");
    // per-mission share links are not a site inspection; non-https and junk are refused
    expect(siteInsightsUrl("https://insights.zeitview.com/api/share/mission/DBM8714552473/url?redirect=true")).toBeNull();
    expect(siteInsightsUrl("http://insights.zeitview.com/inspections/A/B")).toBeNull();
    expect(siteInsightsUrl("not a url")).toBeNull();
    expect(siteInsightsUrl(null)).toBeNull();

    const task = (section: string, insightsUrl: string | null, createdOn: string) => ({ ...t("pipeline", section, "Honavad", "Envision", "Blade External"), insightsUrl, createdOn });
    const withLinks = [
      task("Analysis", wtg("old-inspection", "DBSI9"), "2026-10-02"),
      task("FQC", wtg("hon-32"), "2026-11-26"),
      task("FQC", wtg("hon-79"), "2026-12-06"),
      task("Analysis", wtg("hon-02"), "2026-12-02"),
      task("FQC", "https://insights.zeitview.com/api/share/mission/DBM1/url?redirect=true", "2026-12-07"),
      task("FQC", null, "2026-12-07"),
    ];
    const [v] = buildSiteDirectory(withLinks);
    // one Assets-list page per site inspection, newest inspection first
    expect(v.insights).toEqual([page(), page("DBSI9")]);
    expect(directoryTsv([v]).split("\n")[1].endsWith(`\t${v.insights.join(" ")}`)).toBe(true);

    expect(siteExplorerHref("Envision_  CleanMax Honavad", "work")).toBe("/asana?site=Envision_++CleanMax+Honavad&raised=include&inwork=1");
    expect(siteExplorerHref("Caddo", "all")).toBe("/asana?site=Caddo&raised=include&board=all");
  });
});

describe("priority site links", () => {
  const ins = (insp: string) => `https://insights.zeitview.com/inspections/DBML1/${insp}?assetInspectionId=x&oid=O1`;
  const page = (insp: string) => `https://insights.zeitview.com/inspections/DBML1/${insp}/assets?view=list&tab=assets&assetClass=Wind&oid=O1`;
  const tasks = [
    { board: "pipeline", site: "Envision- Cleanmax Babra", inspectionType: "Blade External", insightsUrl: ins("OLD"), createdOn: "2026-10-01" },
    { board: "pipeline", site: "envision -cleanmax babra", inspectionType: "Blade External", insightsUrl: ins("NEW"), createdOn: "2026-12-01" },
    { board: "qi", site: "Envision- Cleanmax Babra", inspectionType: "Blade Internal", insightsUrl: ins("INT"), createdOn: "2026-11-01" },
    { board: "critical", site: "Envision- Cleanmax Babra", inspectionType: "Blade External", insightsUrl: ins("CRIT"), createdOn: "2026-12-05" },
    { board: "pipeline", site: "Ostro Kutch", inspectionType: "Blade External", insightsUrl: ins("OTHER"), createdOn: "2026-12-06" },
  ];

  it("lists the matched site's pipeline and QI tasks, newest inspection first, and links the explorer to them", () => {
    const l = prioritySiteLinks("Envision- Cleanmax Babra", null, tasks);
    expect(l.tasks).toBe(3);
    expect(l.insights).toEqual([page("NEW"), page("INT"), page("OLD")]);
    expect(l.href).toBe("/asana?site=Envision-+Cleanmax+Babra&raised=include&board=pipeline&board=qi");
  });

  it("keeps to the picked inspection type, filtering the explorer on the type as named in Asana", () => {
    const l = prioritySiteLinks("Envision- Cleanmax Babra", "External", tasks);
    expect(l.tasks).toBe(2);
    expect(l.insights).toEqual([page("NEW"), page("OLD")]);
    expect(l.href).toContain("&type=Blade+External");
  });

  it("has no links until an Asana site is matched", () => {
    expect(prioritySiteLinks(null, null, tasks)).toEqual({ insights: [], tasks: 0, href: null });
  });
});
