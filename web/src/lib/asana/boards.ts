// Which Asana boards feed which tracker stage, and the counting rules agreed on 2 Dec 2026.
// Pure (no network): the reader in ./read.ts fetches the open tasks, this file counts them.
//
// Rules (from the team):
// - Only open (not completed) top-level tasks are counted.
// - Wind Analysis Pipeline: sections Prescreen / Analysis / FQC, split by "Inspection Type - Wind"
//   (Blade External / Internal / ZDT). External Analysis is split by "Analysis Team_W" (Zeitview →
//   ZV Analysis, Accurance, Vindson). Nordex is identified by Client and counted in its own External
//   stages (Nordex Analysis / Nordex FQC), not in ZV Analysis / FQC.
// - Quality issues come from the Wind – Quality Issues board only, for External, Internal and ZDT
//   alike. "Awaiting Recapture/Reupload" is its own stage; "Duplicate/Cancelled" is not counted.
// - Internal / ZDT Data Process come from the Internals / ZDT Holding Queue boards.
// - Tasks in a section no rule covers (e.g. "Untitled section") are counted as "_unsorted" so they
//   show up in the comparison instead of disappearing.

export const CF = {
  inspectionType: "1210069433508947",
  analysisTeam: "1206928745133139",
  client: "1203794415454006",
} as const;

export interface BoardSpec {
  id: string;
  label: string;
  project: string;
  /** Read custom fields too (bigger responses); only where a rule needs them. */
  fields: boolean;
  /** Sections to read (normalised names). Omitted: every section except `skip`. */
  only?: string[];
  /** Finished sections, never read. */
  skip?: string[];
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export const BOARDS: BoardSpec[] = [
  { id: "pipeline", label: "Wind Analysis Pipeline", project: "1209994775498763", fields: true, only: ["prescreen", "analysis", "fqc"] },
  { id: "qi", label: "Wind – Quality Issues", project: "1210262316127969", fields: true, skip: ["duplicatecancelled"] },
  { id: "int_hq", label: "Internals Holding Queue", project: "1211245133525979", fields: false },
  { id: "zdt_hq", label: "ZDT Holding Queue", project: "1211143510350507", fields: false },
  { id: "skyspecs", label: "ZV-Skyspecs- GE Upload Tracker", project: "1213956782776996", fields: false, skip: ["uploadedtoskyspecs"] },
  { id: "critical", label: "Critical Damages – Wind", project: "1210499739086160", fields: false, skip: ["complete"] },
  { id: "missed", label: "Master_Missed_Defect_Tracker_2026", project: "1212715157734920", fields: false, skip: ["reviewed"] },
  { id: "accurance_missed", label: "Accurance_Missed_Defect_Tracker_2026", project: "1212715159490708", fields: false, skip: ["reviewed"] },
];

export const BOARD_URL = (b: BoardSpec) => `https://app.asana.com/0/${b.project}/list`;

export interface OpenTask {
  section: string; // section name as in Asana
  fields: Record<string, string | null>; // custom field gid -> display value
}

export interface StageCount {
  tracker: string;
  stage: string;
  count: number;
}

const SECTION_STAGE: Record<string, Record<string, string>> = {
  qi: {
    engineeringneedsreview: "eng_review",
    opsactionneeded: "ops_action",
    productrelated: "product_issue",
    resolvedreviewedreadyforanalysis: "ready_analysis",
    awaitingrecapturereupload: "awaiting_reupload",
  },
  int_hq: { pendingupload: "pending_upload", dataavailableingdrive: "data_available", preprocessing: "preprocessing", pilotuploader: "pilot_uploader" },
  zdt_hq: { pendingupload: "pending_upload", preprocessing: "preprocessing", pilotuploader: "pilot_uploader" },
  skyspecs: { yettouploaddata: "yet_to_upload", inprogress: "in_progress", issueerror: "issue_error" },
  critical: { needsreview: "needs_review", notifycustomer: "notify_customer" },
  missed: { prescreenmissedcheckpoints: "prescreen", analysismissedcheckpoints: "analysis", fqcmissedcheckpoints: "fqc" },
  accurance_missed: { yettobereviewed: "yet_to_review" },
};

/** Tracker fed by a board whose sections map one-to-one to stages. */
const BOARD_TRACKER: Record<string, string> = { int_hq: "int_dp", zdt_hq: "zdt_dp", skyspecs: "skyspecs", critical: "critical", missed: "missed", accurance_missed: "accurance_missed" };

const TYPE_TRACKER: Record<string, "ext" | "int" | "zdt"> = { bladeexternal: "ext", bladeinternal: "int", bladezdt: "zdt" };

/** Count open tasks per tracker stage. Every known stage of a counted board gets a row (0 when empty). */
export function countStages(boards: Record<string, OpenTask[]>, knownStages: Record<string, string[]>): StageCount[] {
  const out = new Map<string, number>();
  const add = (tracker: string, stage: string, n = 1) => out.set(`${tracker}|${stage}`, (out.get(`${tracker}|${stage}`) ?? 0) + n);
  const seed = (tracker: string) => {
    for (const s of knownStages[tracker] ?? []) add(tracker, s, 0);
  };

  if (boards.pipeline) {
    for (const t of ["ext", "int", "zdt"]) for (const s of knownStages[t] ?? []) if (s !== "quality_issues") add(t, s, 0);
    for (const task of boards.pipeline) {
      const sec = norm(task.section);
      const tracker = TYPE_TRACKER[norm(task.fields[CF.inspectionType] ?? "")];
      if (!tracker) {
        add("pipeline", task.fields[CF.inspectionType] ? "_other_inspection_type" : "_no_inspection_type");
        continue;
      }
      if (tracker === "ext") {
        const nordex = /nordex/i.test(task.fields[CF.client] ?? "");
        const team = norm(task.fields[CF.analysisTeam] ?? "");
        if (sec === "prescreen") add("ext", "prescreen");
        else if (sec === "analysis") add("ext", nordex ? "nordex_analysis" : team === "accurance" ? "accurance_analysis" : team === "vindson" ? "vindson_analysis" : "zv_analysis");
        else if (sec === "fqc") add("ext", nordex ? "nordex_fqc" : "fqc");
      } else {
        if (sec === "prescreen" || sec === "analysis") add(tracker, "prescreen_analysis");
        else if (sec === "fqc") add(tracker, "fqc");
      }
    }
  }

  if (boards.qi) {
    seed("ext_qi");
    for (const t of ["ext", "int", "zdt"]) add(t, "quality_issues", 0);
    for (const task of boards.qi) {
      const tracker = TYPE_TRACKER[norm(task.fields[CF.inspectionType] ?? "")];
      const stage = SECTION_STAGE.qi[norm(task.section)];
      if (!stage) {
        add("ext_qi", "_unsorted");
        continue;
      }
      if (!tracker) {
        add("qi", task.fields[CF.inspectionType] ? "_other_inspection_type" : "_no_inspection_type");
        continue;
      }
      add(tracker, "quality_issues");
      if (tracker === "ext") add("ext_qi", stage);
    }
  }

  for (const [board, tracker] of Object.entries(BOARD_TRACKER)) {
    const tasks = boards[board];
    if (!tasks) continue;
    seed(tracker);
    for (const task of tasks) add(tracker, SECTION_STAGE[board][norm(task.section)] ?? "_unsorted");
  }

  return [...out].map(([k, count]) => {
    const [tracker, stage] = k.split("|");
    return { tracker, stage, count };
  });
}

// ---------------------------------------------------------------------------------------------
// Missed-defect boards: every task is kept (decision 2 Dec) so the dashboard can show what was
// logged per day / week / month / range, by analyst (= the task's assignee).

export interface DefectBoard {
  id: "missed" | "accurance_missed";
  project: string;
  fields: { workType?: string; severity: string; defectType: string; wtg: string };
}

export const DEFECT_BOARDS: DefectBoard[] = [
  { id: "missed", project: "1212715157734920", fields: { workType: "1212715178638704", severity: "1212715178638690", defectType: "1212715179091642", wtg: "1212671693756596" } },
  { id: "accurance_missed", project: "1212715159490708", fields: { severity: "1212715197615513", defectType: "1207111639051391", wtg: "1212715197615489" } },
];

export interface RawDefectTask {
  gid: string;
  name: string;
  created_at: string;
  completed: boolean;
  assignee: { name: string } | null;
  memberships?: { project?: { gid: string }; section?: { name: string } }[];
  custom_fields?: { gid: string; display_value: string | null }[];
}

export interface LoggedDefect {
  gid: string;
  board: DefectBoard["id"];
  name: string;
  loggedOn: string;
  analyst: string | null;
  workType: string | null;
  severity: string | null;
  defectType: string | null;
  wtg: string | null;
  reviewed: boolean;
  section: string | null;
}

/** Calendar date in India of an ISO timestamp. */
export const istDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));

export function toLoggedDefect(b: DefectBoard, t: RawDefectTask): LoggedDefect {
  const f = Object.fromEntries((t.custom_fields ?? []).map((c) => [c.gid, c.display_value?.trim() || null]));
  const section = t.memberships?.find((m) => m.project?.gid === b.project)?.section?.name ?? null;
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  return {
    gid: t.gid,
    board: b.id,
    name: clean(t.name),
    loggedOn: istDate(t.created_at),
    analyst: t.assignee?.name ? clean(t.assignee.name) : null,
    workType: b.fields.workType ? f[b.fields.workType] ?? null : null,
    severity: f[b.fields.severity] ? f[b.fields.severity]!.replace(/^(\d)$/, "Sev $1") : null, // Accurance board stores "3"
    defectType: f[b.fields.defectType] ?? null,
    wtg: f[b.fields.wtg] ?? null,
    reviewed: t.completed || norm(section ?? "") === "reviewed",
    section,
  };
}
