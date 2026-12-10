// Which Asana boards feed which tracker stage, and the counting rules agreed on 2 Dec 2026.
// Pure (no network): the reader in ./read.ts fetches the open tasks, this file counts them.
//
// Rules (from the team):
// - Only open (not completed) top-level tasks are counted.
// - Wind Analysis Pipeline: sections Prescreen / Analysis / FQC, split by "Inspection Type - Wind"
//   (Blade External / Internal / ZDT). External Analysis is split by "Analysis Team_W" (Accurance →
//   Accurance Analysis; any other team or none → ZV Analysis). Nordex is identified by Client and counted in its own External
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
  // used by the Asana explorer filters
  region: "1206757408964567",
  country: "1209991978841459",
  site: "1207278562611403",
  wtg: "1204062090198221",
  subtaskStatus: "1209981608738450",
  holdReason: "1210069440029528",
  qiStatus: "1210069361284507",
  dueDate: "1205877280553813", // Customer Expected Delivery Date
  coreInsightsLink: "1220395947317539", // the WTG's inspection in Zeitview Insights (newer tasks)
  insightsLink: "1204080084928951", // the mission's share link (every task)
  linkW: "1203753039169955", // "Link_W": the WTG's anomalies page (new Insights or old dronebase address)
} as const;

/** Only plain https links from Asana are used as links. */
const httpsUrl = (v: string | null | undefined) => (v && /^https:\/\/[^\s]+$/i.test(v.trim()) ? v.trim() : null);
const insightsInspectionUrl = (v: string | null | undefined) => {
  const u = httpsUrl(v);
  return u && /^https:\/\/insights\.zeitview\.com\/inspections\/[A-Za-z0-9]+\/[A-Za-z0-9]+(?:[/?]|$)/i.test(u) ? u : null;
};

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
  { id: "pipeline", label: "Wind Analysis Pipeline", project: "1209994775498763", fields: true, skip: ["complete"] },
  { id: "qi", label: "Wind – Quality Issues", project: "1210262316127969", fields: true, skip: ["duplicatecancelled"] },
  { id: "int_hq", label: "Internals Holding Queue", project: "1211245133525979", fields: true },
  { id: "zdt_hq", label: "ZDT Holding Queue", project: "1211143510350507", fields: true },
  { id: "skyspecs", label: "ZV-Skyspecs- GE Upload Tracker", project: "1213956782776996", fields: false, skip: ["uploadedtoskyspecs"] },
  { id: "critical", label: "Critical Damages – Wind", project: "1210499739086160", fields: true, skip: ["complete"] },
  { id: "missed", label: "Master_Missed_Defect_Tracker_2026", project: "1212715157734920", fields: false, skip: ["reviewed"] },
  { id: "accurance_missed", label: "Accurance_Missed_Defect_Tracker_2026", project: "1212715159490708", fields: false, skip: ["reviewed"] },
];

export const BOARD_URL = (b: BoardSpec) => `https://app.asana.com/0/${b.project}/list`;

export interface OpenTask {
  gid?: string;
  name?: string;
  createdAt?: string;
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

// Tower / transition-piece inspections are external work: counted with Blade External (decision 7 Dec).
const TYPE_TRACKER: Record<string, "ext" | "int" | "zdt"> = { bladeexternal: "ext", bladeinternal: "int", bladezdt: "zdt", towertransitionpiece: "ext" };

const PIPELINE_SECTIONS = new Set(["prescreen", "analysis", "fqc"]);

/**
 * Only tasks in active work are counted in Prescreen, Analysis and FQC of the pipeline board
 * (decision 3 Dec 2026): Subtask Status Priority, In Progress or Not Started (or not set). Every
 * other status (On Hold, Quality Issue, Quality Issue RESOLVED, Review Completed, Complete) means
 * the WTG is with Ops / Engineering or otherwise not being worked, so it goes to the "_raised"
 * diagnostic stage and the cards say how many were left out. Not applied to the holding queues
 * (their Pending Upload tasks are "On Hold · Awaiting Data Delivery" by design) nor the QI board.
 */
export const COUNTED_STATUSES = ["Priority", "In Progress", "Not Started"];
const COUNTED = new Set(COUNTED_STATUSES.map(norm));
export const RAISED_BOARDS = new Set(["pipeline"]);
/** Sections of RAISED_BOARDS the rule applies to. */
export const RAISED_SECTIONS = new Set(["prescreen", "analysis", "fqc"]);
/** True when this open task is in a counted section but not in active work. */
export const isNotActive = (board: string, section: string, status: string | null | undefined) => RAISED_BOARDS.has(board) && RAISED_SECTIONS.has(norm(section)) && isRaisedStatus(status);
/** True when the status is set and is not one of COUNTED_STATUSES. */
export const isRaisedStatus = (status: string | null | undefined) => Boolean(status?.trim()) && !COUNTED.has(norm(status!));

/**
 * The tracker stage one open task counts in (the agreed rules), or null when it counts nowhere
 * (e.g. pipeline tasks in Pending Upload). "_…" stages are diagnostics shown in the comparison.
 * A Blade External quality issue also counts in External "Quality Issues" (see countStages).
 */
export function classifyTask(board: string, task: OpenTask): { tracker: string; stage: string } | null {
  const sec = norm(task.section);
  if (board === "pipeline") {
    if (!PIPELINE_SECTIONS.has(sec)) return null;
    const tracker = TYPE_TRACKER[norm(task.fields[CF.inspectionType] ?? "")];
    if (!tracker) return { tracker: "pipeline", stage: task.fields[CF.inspectionType] ? "_other_inspection_type" : "_no_inspection_type" };
    if (isRaisedStatus(task.fields[CF.subtaskStatus])) return { tracker, stage: "_raised" };
    if (tracker === "ext") {
      const nordex = /nordex/i.test(task.fields[CF.client] ?? "");
      const team = norm(task.fields[CF.analysisTeam] ?? "");
      if (sec === "prescreen") return { tracker: "ext", stage: "prescreen" };
      if (sec === "analysis") return { tracker: "ext", stage: nordex ? "nordex_analysis" : team === "accurance" ? "accurance_analysis" : "zv_analysis" };
      return { tracker: "ext", stage: nordex ? "nordex_fqc" : "fqc" };
    }
    return { tracker, stage: sec === "fqc" ? "fqc" : "prescreen_analysis" };
  }
  if (board === "qi") {
    const stage = SECTION_STAGE.qi[sec];
    if (!stage) return { tracker: "ext_qi", stage: "_unsorted" };
    const tracker = TYPE_TRACKER[norm(task.fields[CF.inspectionType] ?? "")];
    if (!tracker) return { tracker: "qi", stage: task.fields[CF.inspectionType] ? "_other_inspection_type" : "_no_inspection_type" };
    return tracker === "ext" ? { tracker: "ext_qi", stage } : { tracker, stage: "quality_issues" };
  }
  const tracker = BOARD_TRACKER[board];
  if (!tracker) return null;
  return { tracker, stage: SECTION_STAGE[board]?.[sec] ?? "_unsorted" };
}

/** Count open tasks per tracker stage. Every known stage of a counted board gets a row (0 when empty). */
export function countStages(boards: Record<string, OpenTask[]>, knownStages: Record<string, string[]>): StageCount[] {
  const out = new Map<string, number>();
  const add = (tracker: string, stage: string, n = 1) => out.set(`${tracker}|${stage}`, (out.get(`${tracker}|${stage}`) ?? 0) + n);
  const seed = (tracker: string) => {
    for (const s of knownStages[tracker] ?? []) add(tracker, s, 0);
  };
  if (boards.pipeline) for (const t of ["ext", "int", "zdt"]) for (const s of knownStages[t] ?? []) if (s !== "quality_issues") add(t, s, 0);
  if (boards.qi) {
    seed("ext_qi");
    for (const t of ["ext", "int", "zdt"]) add(t, "quality_issues", 0);
  }
  for (const [board, tracker] of Object.entries(BOARD_TRACKER)) if (boards[board]) seed(tracker);

  for (const [board, tasks] of Object.entries(boards)) {
    for (const task of tasks) {
      const c = classifyTask(board, task);
      if (!c) continue;
      add(c.tracker, c.stage);
      if (board === "qi" && c.tracker === "ext_qi" && !c.stage.startsWith("_")) add("ext", "quality_issues");
    }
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

// ---------------------------------------------------------------------------------------------
// Asana explorer: one row per open task with the fields people filter on.

export interface ExplorerTask {
  board: string;
  gid: string;
  name: string;
  section: string;
  tracker: string | null;
  stage: string | null;
  inspectionType: string | null;
  client: string | null;
  region: string | null;
  country: string | null;
  analysisTeam: string | null;
  site: string | null;
  wtg: string | null;
  status: string | null;
  holdReason: string | null;
  qiStatus: string | null;
  dueOn: string | null;
  createdOn: string | null;
  /** The WTG in Zeitview Insights: Core Insights Link when set, else the Insights (mission) link. */
  insightsUrl: string | null;
}

/** Boards shown in the explorer (Skyspecs' 3,000+ upload tasks have no client/region fields). */
/** Asana's "WTG ID#" is "<WTG ID> - <serial>" (e.g. "F-07 - 342206300", "HON-02 - HON-02"): split it for the explorer's columns. */
export function splitWtg(v: string | null | undefined): { id: string | null; serial: string | null } {
  if (!v?.trim()) return { id: null, serial: null };
  const t = ` ${v} `; // so a dash at either end still splits ("T-25 - ", " - 89836")
  const i = t.indexOf(" - ");
  if (i < 0) return { id: v.trim(), serial: null };
  const id = t.slice(0, i).trim();
  const serial = t.slice(i + 3).trim();
  return { id: id || serial || null, serial: id && serial ? serial : null };
}

export const EXPLORER_BOARDS = ["pipeline", "qi", "int_hq", "zdt_hq", "critical"];

export function toExplorerTask(board: string, t: OpenTask): ExplorerTask | null {
  if (!t.gid) return null;
  const f = (gid: string) => t.fields[gid]?.trim() || null;
  const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
  const c = classifyTask(board, t);
  return {
    board,
    gid: t.gid,
    name: (t.name ?? "").replace(/\s+/g, " ").trim() || "(no name)",
    section: t.section,
    tracker: c?.tracker ?? null,
    stage: c?.stage ?? null,
    inspectionType: f(CF.inspectionType),
    client: f(CF.client),
    region: f(CF.region),
    country: f(CF.country),
    analysisTeam: f(CF.analysisTeam),
    site: f(CF.site),
    wtg: f(CF.wtg),
    status: f(CF.subtaskStatus),
    holdReason: f(CF.holdReason),
    qiStatus: f(CF.qiStatus),
    dueOn: date(f(CF.dueDate)),
    // Core Insights Link, else Link_W when it is a new-Insights inspection address (older tasks
    // have no Core link; old ge.insights.dronebase.com addresses are skipped), else the share link
    insightsUrl: httpsUrl(t.fields[CF.coreInsightsLink]) ?? insightsInspectionUrl(t.fields[CF.linkW]) ?? httpsUrl(t.fields[CF.insightsLink]),
    createdOn: t.createdAt ? istDate(t.createdAt) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Stage boards: every WTG task has Prescreen / Analysis / FQC subtasks, each living in its own
// board. The subtask's assignee is the analyst doing that stage (decision 10 Dec 2026; the
// "Analyst Assigned" field is not used: it usually holds the previous stage's person).

export type Stage = "prescreen" | "analysis" | "fqc";

export const STAGE_BOARDS: { id: Stage; label: string; project: string }[] = [
  { id: "prescreen", label: "Prescreen - Wind", project: "1209964707152152" },
  { id: "analysis", label: "Analysis - Wind", project: "1209964707152155" },
  { id: "fqc", label: "FQC - Wind", project: "1209964707152158" },
];

export const STAGE_CF = {
  status: "1209981608738450", // Subtask Status - Wind
  assignedDate: "1208622485145355", // Task Assigned Date
  inspectionType: CF.inspectionType,
  team: CF.analysisTeam,
} as const;

export interface RawStageTask {
  gid: string;
  completed?: boolean;
  completed_at?: string | null;
  created_at?: string;
  due_on?: string | null;
  assignee?: { name?: string; email?: string } | null;
  parent?: { gid: string; name?: string } | null;
  memberships?: { project?: { gid: string }; section?: { name: string } }[];
  custom_fields?: { gid: string; display_value: string | null }[];
}

export interface StageTask {
  gid: string;
  stage: Stage;
  parentGid: string | null;
  wtgName: string | null;
  inspectionType: string | null;
  team: string | null;
  section: string | null;
  status: string | null;
  assignee: string | null;
  assigneeEmail: string | null;
  assignedOn: string | null;
  createdOn: string | null;
  dueOn: string | null;
  completed: boolean;
  completedAt: string | null;
  completedOn: string | null;
}

export function toStageTask(stage: Stage, project: string, t: RawStageTask): StageTask {
  const f = Object.fromEntries((t.custom_fields ?? []).map((c) => [c.gid, c.display_value?.trim() || null]));
  const clean = (s: string | null | undefined) => (s ? s.replace(/\s+/g, " ").trim() || null : null);
  const day = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
  const completed = Boolean(t.completed);
  return {
    gid: t.gid,
    stage,
    parentGid: t.parent?.gid ?? null,
    wtgName: clean(t.parent?.name),
    inspectionType: f[STAGE_CF.inspectionType] ?? null,
    team: f[STAGE_CF.team] ?? null,
    section: t.memberships?.find((m) => m.project?.gid === project)?.section?.name ?? null,
    status: f[STAGE_CF.status] ?? null,
    assignee: clean(t.assignee?.name),
    assigneeEmail: t.assignee?.email?.trim().toLowerCase() || null,
    assignedOn: day(f[STAGE_CF.assignedDate]),
    createdOn: t.created_at ? istDate(t.created_at) : null,
    dueOn: day(t.due_on),
    completed,
    completedAt: completed && t.completed_at ? t.completed_at : null,
    completedOn: completed && t.completed_at ? istDate(t.completed_at) : null,
  };
}
