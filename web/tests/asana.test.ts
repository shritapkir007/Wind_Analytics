import { describe, expect, it } from "vitest";
import { CF, countStages, splitWtg, type OpenTask } from "@/lib/asana/boards";
import { TRACKERS } from "@/lib/pipeline";

const known = Object.fromEntries(TRACKERS.map((t) => [t.id, t.stages.map((s) => s.id)]));
const t = (section: string, type?: string, team?: string, client?: string): OpenTask => ({
  section,
  fields: { [CF.inspectionType]: type ?? null, [CF.analysisTeam]: team ?? null, [CF.client]: client ?? null },
});
const get = (rows: ReturnType<typeof countStages>, tracker: string, stage: string) => rows.find((r) => r.tracker === tracker && r.stage === stage)?.count;

describe("Asana counting rules (decision 2 Dec)", () => {
  it("splits the pipeline by inspection type, analysis team and Nordex client", () => {
    const rows = countStages(
      {
        pipeline: [
          t("Prescreen", "Blade External", "Zeitview", "GE"),
          t("Prescreen", "Blade External", "Zeitview", "Nordex"), // Nordex prescreen stays in Prescreen
          t("Analysis", "Blade External", "Zeitview", "GE"),
          t("Analysis", "Blade External", "Accurance", "Vestas"),
          t("Analysis", "Blade External", "Vindson", "GE"),
          t("Analysis", "Blade External", "Zeitview", "Nordex Energy"),
          t("FQC", "Blade External", "Zeitview", "Nordex"),
          t("FQC", "Blade External", "Zeitview", "GE"),
          t("FQC", "Tower/Transition Piece", "Zeitview", "GE"), // towers count with External (decision 7 Dec)
          t("Prescreen", "Blade Internal"),
          t("Analysis", "Blade Internal"),
          t("FQC", "Blade Internal"),
          t("Analysis", "Blade ZDT"),
          t("Analysis", "Nacelle"),
          t("Analysis"),
        ],
      },
      known,
    );
    expect([get(rows, "ext", "prescreen"), get(rows, "ext", "zv_analysis"), get(rows, "ext", "accurance_analysis"), get(rows, "ext", "nordex_analysis"), get(rows, "ext", "nordex_fqc"), get(rows, "ext", "fqc")]).toEqual([2, 2, 1, 1, 1, 2]); // a Vindson task counts in ZV Analysis
    expect([get(rows, "int", "prescreen_analysis"), get(rows, "int", "fqc"), get(rows, "zdt", "prescreen_analysis"), get(rows, "zdt", "fqc")]).toEqual([2, 1, 1, 0]);
    expect([get(rows, "pipeline", "_other_inspection_type"), get(rows, "pipeline", "_no_inspection_type")]).toEqual([1, 1]);
    // quality issues are not taken from the pipeline
    expect(get(rows, "ext", "quality_issues")).toBeUndefined();
  });

  it("takes every quality issue from the QI board, split by inspection type", () => {
    const rows = countStages(
      {
        qi: [
          t("Engineering - Needs Review", "Blade External"),
          t("Ops - Action Needed", "Blade External"),
          t("Ops - Action Needed", "Blade External"),
          t("Awaiting Recapture/Reupload", "Blade External"),
          t("Resolved/Reviewed Ready for Analysis", "Blade Internal"),
          t("Ops - Action Needed", "Blade ZDT"),
          t("Untitled section", "Blade External"),
        ],
      },
      known,
    );
    expect([get(rows, "ext_qi", "eng_review"), get(rows, "ext_qi", "ops_action"), get(rows, "ext_qi", "awaiting_reupload"), get(rows, "ext_qi", "product_issue"), get(rows, "ext_qi", "_unsorted")]).toEqual([1, 2, 1, 0, 1]);
    expect([get(rows, "ext", "quality_issues"), get(rows, "int", "quality_issues"), get(rows, "zdt", "quality_issues")]).toEqual([4, 1, 1]);
  });

  it("maps holding queues, Skyspecs and the quality & audit boards section by section", () => {
    const rows = countStages(
      {
        int_hq: [t("Pending Upload"), t("Data Available in G-Drive"), t("Pre-Processing"), t("Pre-Processing"), t("Pilot Uploader"), t("Untitled section")],
        zdt_hq: [t("Pending Upload"), t("Pre-Processing")],
        skyspecs: [t("In Progress"), t("In Progress"), t("Issue/Error")],
        critical: [t("Needs review"), t("Notify customer")],
        missed: [t("Prescreen Missed CheckPoints"), t("Analysis Missed Checkpoints"), t("FQC Missed Checkpoints")],
        accurance_missed: [t("Yet_To_Be_Reviewed")],
      },
      known,
    );
    expect([get(rows, "int_dp", "pending_upload"), get(rows, "int_dp", "data_available"), get(rows, "int_dp", "preprocessing"), get(rows, "int_dp", "pilot_uploader"), get(rows, "int_dp", "_unsorted")]).toEqual([1, 1, 2, 1, 1]);
    expect([get(rows, "zdt_dp", "pending_upload"), get(rows, "zdt_dp", "preprocessing"), get(rows, "zdt_dp", "pilot_uploader")]).toEqual([1, 1, 0]);
    expect([get(rows, "skyspecs", "yet_to_upload"), get(rows, "skyspecs", "in_progress"), get(rows, "skyspecs", "issue_error")]).toEqual([0, 2, 1]);
    expect([get(rows, "critical", "needs_review"), get(rows, "critical", "notify_customer"), get(rows, "missed", "analysis"), get(rows, "accurance_missed", "yet_to_review")]).toEqual([1, 1, 1, 1]);
  });

  it("leaves boards that could not be read out entirely (their last counts stay)", () => {
    const rows = countStages({ skyspecs: [t("In Progress")] }, known);
    expect(new Set(rows.map((r) => r.tracker))).toEqual(new Set(["skyspecs"]));
  });
});

describe("missed defects (decision 2 Dec: analyst = assignee)", async () => {
  const { DEFECT_BOARDS, toLoggedDefect } = await import("@/lib/asana/boards");
  const missed = DEFECT_BOARDS[0];
  const raw = (over: Partial<Parameters<typeof toLoggedDefect>[1]> = {}) => ({
    gid: "1",
    name: " Kentish  Flats ",
    created_at: "2026-12-01T20:00:00.000Z", // 2 Dec 01:30 in India
    completed: false,
    assignee: { name: "Asha Rao" },
    memberships: [{ project: { gid: missed.project }, section: { name: "Analysis Missed Checkpoints" } }],
    custom_fields: [
      { gid: "1212715178638704", display_value: "Analysis" },
      { gid: "1212715178638690", display_value: "Sev 4" },
      { gid: "1212715179091642", display_value: "Crack, Erosion" },
      { gid: "1212671693756596", display_value: "T-14" },
    ],
    ...over,
  });

  it("reads one task: India date, assignee, fields, reviewed by section or completion", () => {
    expect(toLoggedDefect(missed, raw())).toMatchObject({ name: "Kentish Flats", loggedOn: "2026-12-02", analyst: "Asha Rao", workType: "Analysis", severity: "Sev 4", defectType: "Crack, Erosion", wtg: "T-14", reviewed: false });
    expect(toLoggedDefect(missed, raw({ memberships: [{ project: { gid: missed.project }, section: { name: "Reviewed" } }] })).reviewed).toBe(true);
    expect(toLoggedDefect(missed, raw({ completed: true })).reviewed).toBe(true);
    expect(toLoggedDefect(missed, raw({ assignee: null })).analyst).toBeNull();
    expect(toLoggedDefect(DEFECT_BOARDS[1], raw({ custom_fields: [{ gid: "1212715197615513", display_value: "4" }] })).severity).toBe("Sev 4");
  });
});

describe("defect periods", async () => {
  const { defectRange, summarizeDefects } = await import("@/lib/domain/defects");
  it("day, week (from Monday), month, range", () => {
    // Wed 2 Dec 2026
    expect(defectRange("day", "2026-12-02")).toEqual({ from: "2026-12-02", to: "2026-12-02" });
    expect(defectRange("week", "2026-12-02")).toEqual({ from: "2026-11-30", to: "2026-12-02" });
    expect(defectRange("month", "2026-12-02")).toEqual({ from: "2026-12-01", to: "2026-12-02" });
    expect(defectRange("range", "2026-12-02", "2026-11-10", "2026-11-20")).toEqual({ from: "2026-11-10", to: "2026-11-20" });
    expect(defectRange("range", "2026-12-02", "2026-11-20", "2026-11-10")).toEqual({ from: "2026-11-10", to: "2026-11-20" });
    expect(defectRange("range", "2026-12-02", "bad")).toEqual({ from: "2026-11-03", to: "2026-12-02" });
  });

  it("counts what was logged in the range, per analyst, stage, severity and each defect type", () => {
    const row = (loggedOn: string, analyst: string | null, workType: string, severity: string, defectType: string, reviewed: boolean) => ({ gid: `${loggedOn}${analyst}${workType}`, board: "missed", name: "x", loggedOn, analyst, workType, severity, defectType, wtg: null, reviewed, section: null, syncedAt: "" });
    const s = summarizeDefects(
      [
        row("2026-12-01", "Asha Rao", "Analysis", "Sev 4", "Crack, Erosion", true),
        row("2026-12-02", "Asha Rao", "FQC", "Sev 3", "Crack", false),
        row("2026-12-02", null, "Analysis", "Sev 5", "Split", false),
        row("2026-11-20", "Ravi Menon", "Prescreen", "Sev 3", "Crack", true), // outside
      ],
      { from: "2026-11-30", to: "2026-12-02" },
    );
    expect(s.total).toBe(3);
    expect(s.awaitingReview).toBe(2);
    expect(s.byAnalyst).toEqual([{ key: "Asha Rao", n: 2 }, { key: "Unassigned", n: 1 }]);
    expect(s.byWorkType).toEqual([{ key: "Analysis", n: 2 }, { key: "FQC", n: 1 }]);
    expect(s.byDefectType).toEqual([{ key: "Crack", n: 2 }, { key: "Erosion", n: 1 }, { key: "Split", n: 1 }]);
    expect(s.rows[0].loggedOn).toBe("2026-12-02");
  });
});

describe("Asana explorer", async () => {
  const { toExplorerTask, classifyTask } = await import("@/lib/asana/boards");
  const { exploreRows } = await import("@/lib/domain/asana-explorer");
  const task = (section: string, f: Record<string, string>, extra: Record<string, string> = {}) => ({ gid: `${section}${JSON.stringify(f)}`, name: " Amadeus -  B04 ", createdAt: "2026-12-01T20:00:00Z", section, fields: { ...f }, ...extra });

  it("keeps the fields and the same tracker/stage as the counts; Pending Upload counts nowhere", () => {
    const t = toExplorerTask("pipeline", task("Analysis", { [CF.inspectionType]: "Blade External", [CF.analysisTeam]: "Accurance", [CF.client]: "GE", [CF.region]: "NORAM", [CF.dueDate]: "2026-12-15", [CF.subtaskStatus]: "Not Started" }))!;
    expect(t).toMatchObject({ name: "Amadeus - B04", tracker: "ext", stage: "accurance_analysis", client: "GE", region: "NORAM", dueOn: "2026-12-15", status: "Not Started", createdOn: "2026-12-02" });
    expect(classifyTask("pipeline", task("Pending Upload", { [CF.inspectionType]: "Blade External" }))).toBeNull();
    expect(toExplorerTask("pipeline", task("Pending Upload", {}))).toMatchObject({ tracker: null, stage: null });
  });

  it("links the WTG in Insights: Core Insights Link first, else the Insights link; only https links", () => {
    const core = "https://insights.zeitview.com/inspection/123";
    const share = "https://insights.zeitview.com/share/abc";
    expect(toExplorerTask("pipeline", task("FQC", { [CF.coreInsightsLink]: core, [CF.insightsLink]: share }))!.insightsUrl).toBe(core);
    expect(toExplorerTask("pipeline", task("FQC", { [CF.insightsLink]: ` ${share} ` }))!.insightsUrl).toBe(share);
    // no Core link (older tasks, e.g. Century Oak): Link_W in the new Insights format, never an old dronebase one
    const linkW = "https://insights.zeitview.com/inspections/DBML4369276006/DBSI7233732971/DBI983657152533-224837983?assetInspectionId=beac1836&assetClass=Wind&oid=DBORG4561578294&inspectionTab=anomalies";
    expect(toExplorerTask("pipeline", task("FQC", { [CF.linkW]: linkW, [CF.insightsLink]: share }))!.insightsUrl).toBe(linkW);
    expect(toExplorerTask("pipeline", task("FQC", { [CF.coreInsightsLink]: core, [CF.linkW]: linkW }))!.insightsUrl).toBe(core);
    expect(toExplorerTask("pipeline", task("FQC", { [CF.linkW]: "https://ge.insights.dronebase.com/DBML4369276006/DBSA6795982719/abb9/b7ac/DBI458817795255-225119642", [CF.insightsLink]: share }))!.insightsUrl).toBe(share);
    expect(toExplorerTask("pipeline", task("FQC", { [CF.insightsLink]: "javascript:alert(1)" }))!.insightsUrl).toBeNull();
    expect(toExplorerTask("pipeline", task("FQC", { [CF.insightsLink]: "see mission 12" }))!.insightsUrl).toBeNull();
    expect(toExplorerTask("pipeline", task("FQC", {}))!.insightsUrl).toBeNull();
  });

  it("filters by any field, narrows each dropdown by the other filters, flags overdue", () => {
    const row = (o: Record<string, unknown>) => ({ board: "pipeline", gid: String(Math.random()), name: "x", section: "Analysis", tracker: "ext", stage: "zv_analysis", inspectionType: "Blade External", client: "GE", region: "NORAM", country: "US", analysisTeam: "Zeitview", site: "S", wtg: "W", status: "Not Started", holdReason: null, qiStatus: null, dueOn: "2026-12-15", createdOn: "2026-12-01", syncedAt: "", ...o });
    const all = [row({}), row({ client: "Vestas", region: "LATAM", dueOn: "2026-11-30" }), row({ section: "FQC", region: "LATAM", client: null }), row({ status: "On Hold", holdReason: "Reupload" })] as never[];
    const r = exploreRows(all, { region: ["LATAM"] }, "2026-12-02");
    expect(r.total).toBe(2);
    expect(r.overdue).toBe(1);
    expect(r.by.client).toEqual([{ key: "(not set)", n: 1 }, { key: "Vestas", n: 1 }]);
    // the region dropdown still offers every region (it ignores its own filter); client options follow the region filter
    expect(r.options.region.map((o) => o.key).sort()).toEqual(["LATAM", "NORAM"]);
    expect(r.options.client.map((o) => o.key).sort()).toEqual(["(not set)", "Vestas"]);
    expect(exploreRows(all, { overdue: true }, "2026-12-02").total).toBe(1);
    expect(exploreRows(all, { q: "vest" }, "2026-12-02").total).toBe(1);
    // site = one site, spelled any way (as the Sites page groups it); with the Sites link's filters
    // (in work + every status) it shows exactly the tasks the Sites row counts
    const sites = [row({ site: "Envision_  CleanMax Honavad" }), row({ site: "Envision_ CleanMax Honavad", section: "FQC" }), row({ site: "Envision_ CleanMax Honavad", status: "On Hold" }), row({ site: "Envision_ CleanMax Honavad", section: "Pending Upload" }), row({ site: "Envision CleanMax Bijapur" })] as never[];
    expect(exploreRows(sites, { site: "envision cleanmax honavad" }, "2026-12-02").total).toBe(3);
    expect(exploreRows(sites, { site: "Envision_  CleanMax Honavad", inWork: true, raised: "include" }, "2026-12-02").total).toBe(3);
    expect(exploreRows(sites, { site: "!!" }, "2026-12-02").total).toBe(4); // nothing left to match on: ignored
    // the On Hold task is not in active work: left out unless asked for
    expect(exploreRows(all, {}, "2026-12-02").onHold).toBe(0);
    expect(exploreRows(all, { raised: "include" }, "2026-12-02").onHold).toBe(1);
  });

  it("counts only Priority, In Progress and Not Started (or no status) in a section; the rest is shown apart", () => {
    const st = (status: string | null) => ({ board: "pipeline", gid: String(Math.random()), name: "x", section: "Analysis", tracker: "ext", stage: "zv_analysis", inspectionType: "Blade External", client: "GE", region: "NORAM", country: "US", analysisTeam: "Zeitview", site: "S", wtg: "W", status, holdReason: null, qiStatus: null, dueOn: "2026-11-01", createdOn: "2026-11-01", syncedAt: "" });
    const all = [st("Priority"), st("In Progress"), st("Not Started"), st(null), st("On Hold"), st("Quality Issue"), st("Quality Issue RESOLVED"), st("Review Completed"), st("Complete"), { ...st("Quality Issue"), board: "qi", section: "Ops - Action Needed" }, { ...st("On Hold"), section: "Pending Upload" }, { ...st("On Hold"), board: "int_hq", section: "Pending Upload" }] as never[];
    const today = "2026-12-03";
    const x = exploreRows(all, {}, today);
    expect(x.total).toBe(7); // 4 in active work + the QI-board task + the two Pending Upload tasks (rule is for Prescreen / Analysis / FQC only)
    expect(x.raised.reduce((a, c) => a + c.n, 0)).toBe(5);
    expect(x.lateInWork).toBe(4);
    expect(exploreRows(all, { raised: "only" }, today).total).toBe(5);
    expect(exploreRows(all, { raised: "include" }, today).total).toBe(12);
  });

  it("Status takes several values; statuses picked by hand show even when not in active work", () => {
    const st = (status: string | null) => ({ board: "pipeline", gid: String(Math.random()), name: "x", section: "Analysis", tracker: "ext", stage: "zv_analysis", inspectionType: "Blade External", client: "GE", region: "NORAM", country: "US", analysisTeam: "Zeitview", site: "S", wtg: "W", status, holdReason: null, qiStatus: null, dueOn: null, createdOn: "2026-11-01", syncedAt: "" });
    const all = [st("Priority"), st("In Progress"), st("In Progress"), st("Not Started"), st(null), st("On Hold"), st("Quality Issue"), st("Quality Issue")] as never[];
    const today = "2026-12-03";
    expect(exploreRows(all, { status: ["In Progress", "Priority"] }, today).total).toBe(3);
    expect(exploreRows(all, { status: ["In Progress", "Quality Issue"] }, today).total).toBe(4);
    expect(exploreRows(all, { status: ["(not set)"] }, today).total).toBe(1);
    // the Status list offers every status with its count, also those not in active work
    expect(exploreRows(all, {}, today).options.status).toEqual(expect.arrayContaining([{ key: "In Progress", n: 2 }, { key: "Quality Issue", n: 2 }, { key: "On Hold", n: 1 }]));
    // other filters still narrow the Status list
    expect(exploreRows(all, { region: ["EMEA"] }, today).options.status).toEqual([]);
    expect(exploreRows(all, { raised: "only" }, today).options.status.map((o) => o.key).sort()).toEqual(["On Hold", "Quality Issue"]);
  });

  it("Client and Region take several values, combined with the other filters", () => {
    const row = (client: string | null, region: string) => ({ board: "pipeline", gid: String(Math.random()), name: "x", section: "Analysis", tracker: "ext", stage: "zv_analysis", inspectionType: "Blade External", client, region, country: "US", analysisTeam: "Zeitview", site: "S", wtg: "W", status: "In Progress", holdReason: null, qiStatus: null, dueOn: null, createdOn: "2026-11-01", syncedAt: "" });
    const all = [row("GE", "NORAM"), row("GE", "EMEA"), row("Vestas", "EMEA"), row("Nordex", "LATAM"), row(null, "APAC")] as never[];
    const today = "2026-12-03";
    expect(exploreRows(all, { client: ["GE", "Vestas"] }, today).total).toBe(3);
    expect(exploreRows(all, { region: ["EMEA", "LATAM"] }, today).total).toBe(3);
    expect(exploreRows(all, { client: ["GE", "Nordex"], region: ["EMEA", "LATAM"] }, today).total).toBe(2);
    expect(exploreRows(all, { client: ["(not set)"] }, today).total).toBe(1);
    // each list is narrowed by the other filters, not by its own picks
    const x = exploreRows(all, { client: ["GE"], region: ["EMEA"] }, today);
    expect(x.options.client.map((o) => o.key).sort()).toEqual(["GE", "Vestas"]);
    expect(x.options.region.map((o) => o.key).sort()).toEqual(["EMEA", "NORAM"]);
  });

  it("every other filter takes several values too", () => {
    const row = (o: Record<string, unknown>) => ({ board: "pipeline", gid: String(Math.random()), name: "x", section: "Analysis", tracker: "ext", stage: "zv_analysis", inspectionType: "Blade External", client: "GE", region: "NORAM", country: "US", analysisTeam: "Zeitview", site: "S", wtg: "W", status: "In Progress", holdReason: null, qiStatus: null, dueOn: null, createdOn: "2026-11-01", syncedAt: "", ...o });
    const all = [row({}), row({ section: "FQC", stage: "fqc", analysisTeam: "Accurance", country: "IN" }), row({ section: "Prescreen", stage: "prescreen", inspectionType: "Blade Internal", tracker: "int", country: "BR" }), row({ board: "qi", section: "Ops - Action Needed", holdReason: "Reshoot" })] as never[];
    const today = "2026-12-03";
    expect(exploreRows(all, { section: ["Analysis", "FQC"] }, today).total).toBe(2);
    expect(exploreRows(all, { board: ["pipeline", "qi"] }, today).total).toBe(4);
    expect(exploreRows(all, { tracker: ["ext", "int"], stage: ["fqc", "prescreen"] }, today).total).toBe(2);
    expect(exploreRows(all, { type: ["Blade Internal"] }, today).total).toBe(1);
    expect(exploreRows(all, { country: ["IN", "BR"] }, today).total).toBe(2);
    expect(exploreRows(all, { team: ["Zeitview"], hold: ["Reshoot", "(not set)"] }, today).total).toBe(3);
  });

  it("By analysis team counts tasks in Analysis only, so the teams add up to the Analysis section", () => {
    const row = (section: string, analysisTeam: string) => ({ board: "pipeline", gid: String(Math.random()), name: "x", section, tracker: "ext", stage: "zv_analysis", inspectionType: "Blade External", client: "GE", region: "NORAM", country: "US", analysisTeam, site: "S", wtg: "W", status: "In Progress", holdReason: null, qiStatus: null, dueOn: null, createdOn: "2026-11-01", syncedAt: "" });
    const all = [...Array(120).fill(0).map(() => row("Analysis", "Zeitview")), ...Array(60).fill(0).map(() => row("Analysis", "Accurance")), ...Array(66).fill(0).map(() => row("FQC", "Zeitview")), ...Array(63).fill(0).map(() => row("FQC", "Accurance")), ...Array(3).fill(0).map(() => row("Prescreen", "Zeitview"))] as never[];
    const x = exploreRows(all, {}, "2026-12-04");
    expect(x.total).toBe(312);
    expect(x.by.section.find((c) => c.key === "Analysis")!.n).toBe(180);
    expect(x.by.team).toEqual([{ key: "Zeitview", n: 120 }, { key: "Accurance", n: 60 }]);
    expect(x.by.team.reduce((a, c) => a + c.n, 0)).toBe(180);
    // with only FQC picked there is no Analysis work to split
    expect(exploreRows(all, { section: ["FQC"] }, "2026-12-04").by.team).toEqual([]);
  });

  it("the Quality issues count ignores the Board filter (the explorer opens on the pipeline)", () => {
    const row = (board: string, client = "GE") => ({ board, gid: String(Math.random()), name: "x", section: board === "qi" ? "Ops - Action Needed" : "Analysis", tracker: "ext", stage: "zv_analysis", inspectionType: "Blade External", client, region: "NORAM", country: "US", analysisTeam: "Zeitview", site: "S", wtg: "W", status: "In Progress", holdReason: null, qiStatus: null, dueOn: null, createdOn: "2026-11-01", syncedAt: "" });
    const all = [row("pipeline"), row("pipeline"), row("qi"), row("qi", "Vestas")] as never[];
    const x = exploreRows(all, { board: ["pipeline"] }, "2026-12-03");
    expect(x.total).toBe(2);
    expect(x.inQi).toBe(2);
    expect(exploreRows(all, { board: ["pipeline"], client: ["Vestas"] }, "2026-12-03").inQi).toBe(1);
  });

  it("the Dashboard stage counts leave out tasks not in active work in Prescreen / Analysis / FQC only", () => {
    const t = (status: string, board = "pipeline", section = "Analysis") => classifyTask(board, task(section, { [CF.inspectionType]: "Blade External", [CF.subtaskStatus]: status }));
    expect(t("In Progress")).toEqual({ tracker: "ext", stage: "zv_analysis" });
    expect(t("Priority")).toEqual({ tracker: "ext", stage: "zv_analysis" });
    expect(t("Not Started")).toEqual({ tracker: "ext", stage: "zv_analysis" });
    for (const s of ["On Hold", "Quality Issue", "Quality Issue RESOLVED", "Review Completed", "Complete"]) expect(t(s)).toEqual({ tracker: "ext", stage: "_raised" });
    // holding queues: Pending Upload tasks are "On Hold · Awaiting Data Delivery" by design, still counted
    expect(t("On Hold", "int_hq", "Pending Upload")).toEqual({ tracker: "int_dp", stage: "pending_upload" });
    expect(t("On Hold", "zdt_hq", "Pre-Processing")).toEqual({ tracker: "zdt_dp", stage: "preprocessing" });
    expect(t("Quality Issue", "qi", "Ops - Action Needed")).toEqual({ tracker: "ext_qi", stage: "ops_action" });
  });

  it("late in Prescreen / Analysis / FQC leaves out tasks waiting on uploads or the customer", () => {
    const row = (section: string, dueOn: string | null) => ({ board: "pipeline", gid: String(Math.random()), name: "x", section, tracker: null, stage: null, inspectionType: "Blade External", client: "GE", region: "NORAM", country: "US", analysisTeam: "Zeitview", site: "S", wtg: "W", status: null, holdReason: null, qiStatus: null, dueOn, createdOn: "2026-12-01", syncedAt: "" });
    const all = [row("Prescreen", "2026-11-01"), row("Analysis", "2026-11-20"), row("FQC", "2026-12-01"), row("FQC", "2026-12-09"), row("Pending Upload", "2026-11-01"), row("Awaiting Recapture/Reupload", "2026-11-01"), row("Analysis", null)] as never[];
    const today = "2026-12-03";
    expect(exploreRows(all, {}, today)).toMatchObject({ total: 7, overdue: 5, lateInWork: 3 });
    const late = exploreRows(all, { overdue: true, inWork: true }, today);
    expect(late.total).toBe(3);
    expect(late.rows.map((r) => (r as { section: string }).section).sort()).toEqual(["Analysis", "FQC", "Prescreen"]);
    expect(exploreRows(all, { inWork: true }, today).total).toBe(5); // includes not-yet-late and undated work
  });
});

describe("explorer: WTG ID and serial columns", () => {
  it("splits Asana's \"WTG ID#\" into the WTG ID and the serial", () => {
    expect(splitWtg("F-07 - 342206300")).toEqual({ id: "F-07", serial: "342206300" });
    expect(splitWtg("HON-02 - HON-02")).toEqual({ id: "HON-02", serial: "HON-02" });
    expect(splitWtg("T-25 - ")).toEqual({ id: "T-25", serial: null });
    expect(splitWtg(" - 89836")).toEqual({ id: "89836", serial: null });
    expect(splitWtg("WTG 105")).toEqual({ id: "WTG 105", serial: null });
    expect(splitWtg(null)).toEqual({ id: null, serial: null });
  });
});
