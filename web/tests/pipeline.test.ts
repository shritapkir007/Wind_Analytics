import { describe, expect, it } from "vitest";
import { parsePipeline, parsePriority } from "@/lib/sheets/parsers/inventory";
import { TRACKERS } from "@/lib/pipeline";

const ext = [
  ["Asana - Wind Analytics Daily Tracker"],
  [],
  ["Month", "Date", "Day", "Week", "Prescreen", "ZV Analysis", "Accurance Analysis", "FQC", "Quality Issues", "Total", "Nordex analysis ", "Nordex FQC "],
  ["January", "01/01/2026", "Thu", "1", "0", "0", "0", "0", "0", "0"], // not updated: skipped
  ["January", "02/01/2026", "Fri", "1", "53", "32", "0", "34", "140", "259", "5", ""],
  ["November", "27/11/2026", "Fri", "4", "9", "9", "9", "9", "9", "45"], // future: skipped
];

describe("Wind-Inventory Count sheet", () => {
  it("reads one count per tracker, stage and day; skips empty and future days", () => {
    const { rows, issues } = parsePipeline({ [TRACKERS[0].tab]: ext }, "2026-11-26");
    expect(rows).toHaveLength(7);
    const get = (stage: string) => rows.find((r) => r.stage === stage)?.count;
    expect(rows.every((r) => r.tracker === "ext" && r.date === "2026-01-02")).toBe(true);
    expect([get("prescreen"), get("zv_analysis"), get("fqc"), get("quality_issues"), get("nordex_analysis"), get("nordex_fqc")]).toEqual([53, 32, 34, 140, 5, 0]);
    // the other six tabs are missing from this input
    expect(issues.filter((i) => i.code === "missing_tab")).toHaveLength(6);
  });

  it("reads priority sites with day-first ETD and keeps '-' as blank", () => {
    const rows = parsePriority([
      [], ["Date:"], ["2026-11-12"],
      ["Priority Site", "Number of Wtgs Active", "Customer", "Prescreen", "Analysis", "FQC", "Request from - Ops Coordinator", "SLA", "Status", "Comments", "ETD"],
      ["Foard City", "0", "GE", "-", "-", "-", "Camron", "--", "Complete", "DONE", "15-11-2026"],
      ["", "", "", ""],
      ["Crookwell 2", "24", "GE", "6", "10", "8", "Daniel AU", "48h", "In progress", "", ""],
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: "sheet-5", site: "Foard City", wtgs: 0, prescreen: "", sla: "", status: "Complete", etd: "2026-11-15" });
    expect(rows[1]).toMatchObject({ site: "Crookwell 2", wtgs: 24, analysis: "10", etd: null });
  });
});

// Rows copied from the real Wind-Inventory Count sheet (header + a few days), checked on 1 Dec 2026.
const H = (...stages: string[]) => [[], [], ["Month", "Date", "Day", "Week", ...stages]];
const r = (date: string, ...v: (string | number)[]) => ["", date, "", "", ...v.map(String)];
const REAL: Record<string, string[][]> = {
  "Asana - Wind Analytics Daily Tracker": [
    ...H("Prescreen", "ZV Analysis", "Accurance Analysis", "FQC", "Quality Issues", "Total", "Nordex analysis ", "Nordex FQC "),
    r("22/10/2026", 197, 676, 0, 380, 142, 1395, 13, 3),
    r("27/11/2026", 75, 1331, 87, 521, 126, 2140, 68, 9),
    r("28/11/2026", 0, 0, 0, 0, 0, 0, 0, 0),
    r("30/11/2026", 82, 1153, 82, 637, 139, 2093, 31, 30),
    r("01/12/2026", 131, 1075, 80, 639, 132, 2057, 32, 28),
    r("02/12/2026", 0, 0, 0, 0, 0, 0, 0, 0),
  ],
  "Asana - External Quality Issues": [...H("Engineering - Needs review", "Ops - Action needed", "Ready for Analysis", "Product Related Issue ", "Total"), r("22/10/2026", 51, 74, 20, 0, 145), r("28/11/2026", 0, 0, 0, 0, 0), r("01/12/2026", 10, 86, 31, 0, 127)],
  "Asana - Internal Blade Analytics Daily Tracker": [...H("Prescreen+Analysis", "FQC", "Quality Issues"), r("22/10/2026", 143, 58, 78), r("28/11/2026", 0, 0, 0), r("01/12/2026", 100, 28, 93)],
  "Asana - Internal Data Process Tracker": [...H("Pending Upload", "Data Avl to Download", "In-Preprocessing", "Pilot Uploader"), r("22/10/2026", 29, 46, 15, 36), r("28/11/2026", 0, 0, 0, 0), r("01/12/2026", 62, 50, 56, 16)],
  "Asana - ZDT Analytics Daily Tracker": [...H("Prescreen+Analysis", "FQC", "Quality Issues"), r("22/10/2026", 2, 16, 34), r("28/11/2026", 0, 0, 0), r("01/12/2026", 35, 38, 0)],
  "ZDT Data Process": [...H("ZDT Pre - Processing", "ZDT Pilot uploader"), r("16/10/2026", 6, 0), r("22/10/2026", 0, 0), r("28/11/2026", 0, 0), r("01/12/2026", 81, 0)],
  "ZV-Skyspecs- GE Upload Tracker": [...H("Yet to Upload Data", "In Progress", "Issue/Error"), r("22/10/2026", 0, 3083, 1000), r("28/11/2026", 0, 2273, 980), r("01/12/2026", 0, 2283, 980)],
};

describe("real sheet, 1 Dec 2026", () => {
  it("matches the Summary tab for every tracker", async () => {
    const { buildPipeline } = await import("@/lib/domain/pipeline");
    const { rows } = parsePipeline(REAL, "2026-12-01");
    const view = buildPipeline(rows as never, "2026-12-01");
    const total = (id: string) => view.find((v) => v.tracker.id === id)!.total;
    // Summary: Ext QIs 127, Internal 221, Internal DP 184, ZDT 73, ZDT DP 81, Skyspecs 3263
    expect([total("ext_qi"), total("int"), total("int_dp"), total("zdt"), total("zdt_dp"), total("skyspecs")]).toEqual([127, 221, 184, 73, 81, 3263]);
    // External: the Summary's 2057 plus Nordex Analysis 32 and Nordex FQC 28
    expect(total("ext")).toBe(2057 + 32 + 28);
    expect(view.every((v) => v.asOf === "2026-12-01")).toBe(true);
  });

  it("keeps real zeros on update days and ignores days only one tab filled", () => {
    const { rows } = parsePipeline(REAL, "2026-12-01");
    // 22 Oct: every other tracker was updated, so ZDT Data Process really was empty
    expect(rows.filter((x) => x.tracker === "zdt_dp" && x.date === "2026-10-22").map((x) => x.count)).toEqual([0, 0]);
    // Sat 28 Nov: only Skyspecs had numbers; the other trackers were not counted that day
    expect(new Set(rows.filter((x) => x.date === "2026-11-28").map((x) => x.tracker))).toEqual(new Set(["skyspecs"]));
    // future rows are ignored
    expect(rows.some((x) => x.date > "2026-12-01")).toBe(false);
  });

  it("skips the Total row of the Priority tab", () => {
    const sites = parsePriority([
      ["Priority Site", "Number of Wtgs Active", "Customer", "Prescreen", "Analysis", "FQC", "Request from - Ops Coordinator", "SLA", "Status", "Comments", "ETD"],
      ["Ostro Kutch", "7", "Vestas", "0", "0", "7", "Supriya", "Within SLA", "In-progress", "Actively working", "19-11-2026"],
      ["", "0"],
      ["Nordex Turkey(EBI)", "0", "Nordex"],
      [],
      ["Total", "168"],
    ]);
    expect(sites.map((s) => s.site)).toEqual(["Ostro Kutch", "Nordex Turkey(EBI)"]);
    expect(sites[0]).toMatchObject({ wtgs: 7, status: "In-progress", etd: "2026-11-19" });
  });
});
