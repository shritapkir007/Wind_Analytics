import { describe, expect, it } from "vitest";
import { CF, countStages, type OpenTask } from "@/lib/asana/boards";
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
    expect([get(rows, "ext", "prescreen"), get(rows, "ext", "zv_analysis"), get(rows, "ext", "accurance_analysis"), get(rows, "ext", "vindson_analysis"), get(rows, "ext", "nordex_analysis"), get(rows, "ext", "nordex_fqc"), get(rows, "ext", "fqc")]).toEqual([2, 1, 1, 1, 1, 1, 1]);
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
