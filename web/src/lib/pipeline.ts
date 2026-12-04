// Wind inventory pipeline: the trackers and stages the dashboard counts. Every count comes from
// Asana (decision 4 Dec: the Wind-Inventory Count sheet, which the team filled in by hand from
// Asana, is no longer read; its counts are kept as history for the days before Asana was read).
// Safe to import in client components.

export interface Stage {
  id: string;
  label: string;
}

export interface Tracker {
  id: string;
  label: string;
  group: "External Blade" | "Internal Blade" | "Zero Down Time" | "Uploads" | "Quality & audit";
  /** What the total means on the dashboard. */
  unit: "WTGs" | "QIs" | "items" | "damages" | "defects";
  stages: Stage[];
}

const s = (id: string, label: string): Stage => ({ id, label });

export const TRACKERS: Tracker[] = [
  {
    id: "ext",
    label: "External Blade Analytics",
    group: "External Blade",
    unit: "WTGs",
    stages: [
      s("prescreen", "Prescreen"),
      s("zv_analysis", "ZV Analysis"),
      s("accurance_analysis", "Accurance Analysis"),
      s("vindson_analysis", "Vindson Analysis"),
      s("nordex_analysis", "Nordex Analysis"),
      s("nordex_fqc", "Nordex FQC"),
      s("fqc", "FQC"),
      s("quality_issues", "Quality Issues"),
    ],
  },
  {
    id: "ext_qi",
    label: "External Quality Issues",
    group: "External Blade",
    unit: "QIs",
    stages: [
      s("eng_review", "Engineering – needs review"),
      s("ops_action", "Ops – action needed"),
      s("ready_analysis", "Ready for analysis"),
      s("product_issue", "Product-related issues"),
      s("awaiting_reupload", "Awaiting recapture / reupload"),
    ],
  },
  {
    id: "int",
    label: "Internal Blade Analytics",
    group: "Internal Blade",
    unit: "WTGs",
    stages: [s("prescreen_analysis", "Prescreen + Analysis"), s("fqc", "FQC"), s("quality_issues", "Quality Issues")],
  },
  {
    id: "int_dp",
    label: "Internal Data Process",
    group: "Internal Blade",
    unit: "WTGs",
    stages: [
      s("pending_upload", "Pending upload"),
      s("data_available", "Data available to download"),
      s("preprocessing", "In pre-processing"),
      s("pilot_uploader", "Pilot uploader"),
    ],
  },
  {
    id: "zdt",
    label: "Zero Down Time Analytics",
    group: "Zero Down Time",
    unit: "WTGs",
    stages: [s("prescreen_analysis", "Prescreen + Analysis"), s("fqc", "FQC"), s("quality_issues", "Quality Issues")],
  },
  {
    id: "zdt_dp",
    label: "ZDT Data Process",
    group: "Zero Down Time",
    unit: "WTGs",
    stages: [s("pending_upload", "Pending upload"), s("preprocessing", "ZDT pre-processing"), s("pilot_uploader", "ZDT pilot uploader")],
  },
  {
    id: "skyspecs",
    label: "ZV–Skyspecs GE Upload",
    group: "Uploads",
    unit: "items",
    stages: [s("yet_to_upload", "Yet to upload"), s("in_progress", "In progress"), s("issue_error", "Issue / error")],
  },
  // ---- Quality & audit panels (decision 2 Dec) ----
  {
    id: "critical",
    label: "Critical Damages",
    group: "Quality & audit",
    unit: "damages",
    stages: [s("needs_review", "Needs review"), s("notify_customer", "Notify customer")],
  },
  {
    id: "missed",
    label: "Missed Defects (analysts)",
    group: "Quality & audit",
    unit: "defects",
    stages: [s("prescreen", "Prescreen missed"), s("analysis", "Analysis missed"), s("fqc", "FQC missed")],
  },
  {
    id: "accurance_missed",
    label: "Accurance Missed Defects",
    group: "Quality & audit",
    unit: "defects",
    stages: [s("yet_to_review", "Yet to be reviewed")],
  },
];

/** The pipeline cards (the quality & audit boards have their own panels). */
export const PIPELINE_TRACKERS = TRACKERS.filter((t) => t.group !== "Quality & audit");
export const QUALITY_TRACKERS = TRACKERS.filter((t) => t.group === "Quality & audit");

export const TRACKER = new Map(TRACKERS.map((t) => [t.id, t]));

/** Priority-site statuses offered in the app (values copied from the old sheet are kept as they are). */
export const PRIORITY_STATUSES = ["Not started", "In progress", "On hold", "Complete"] as const;

export function isDone(status: string) {
  return /^(complete|completed|done|delivered)$/i.test(status.trim());
}
