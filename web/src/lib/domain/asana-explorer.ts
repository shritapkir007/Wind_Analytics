import "server-only";
import { getDb, schema } from "../db";
import { isNotActive, norm } from "../asana/boards";

export type ExplorerRow = typeof schema.asanaTasks.$inferSelect;

/** URL filter keys of the Asana explorer and the task field each one matches. */
export const FILTER_FIELDS = {
  board: "board",
  section: "section",
  tracker: "tracker",
  stage: "stage",
  type: "inspectionType",
  client: "client",
  region: "region",
  country: "country",
  team: "analysisTeam",
  status: "status",
  hold: "holdReason",
} as const satisfies Record<string, keyof ExplorerRow>;

export type FilterKey = keyof typeof FILTER_FIELDS;
/** Tasks not in active work (Subtask Status not Priority / In Progress / Not Started): left out by default. */
export type RaisedMode = "exclude" | "include" | "only";
/** Each filter takes one or more values (a task matches any of them). */
export type ExplorerFilters = Partial<Record<FilterKey, string[]>> & { overdue?: boolean; inWork?: boolean; q?: string; raised?: RaisedMode; /** One site, matched ignoring case, spaces and punctuation (as the Sites page groups them). */ site?: string };

/** In Prescreen / Analysis / FQC of the pipeline, with a Subtask Status other than Priority / In Progress / Not Started. */
export const isRaised = (r: { board: string; section: string; status: string | null }) => isNotActive(r.board, r.section, r.status);

/** Sections where the team itself is working the task (not waiting on the customer, pilots or uploads). */
export const IN_WORK_SECTIONS = ["Prescreen", "Analysis", "FQC"];
const inWork = (r: ExplorerRow) => IN_WORK_SECTIONS.includes(r.section.trim());
const late = (r: ExplorerRow, today: string) => Boolean(r.dueOn && r.dueOn < today);

export const NOT_SET = "(not set)";
export const ANALYSIS_SECTION = "Analysis";
const val = (r: ExplorerRow, k: FilterKey) => (r[FILTER_FIELDS[k]] as string | null) ?? NOT_SET;

function matches(r: ExplorerRow, f: ExplorerFilters, today: string, skip?: FilterKey): boolean {
  for (const k of Object.keys(FILTER_FIELDS) as FilterKey[]) {
    if (k === skip) continue;
    const want = f[k];
    if (want?.length && !want.includes(val(r, k))) return false;
  }
  if (f.overdue && !late(r, today)) return false;
  if (f.inWork && !inWork(r)) return false;
  const mode = f.raised ?? "exclude";
  // Statuses picked by hand are shown as picked, even ones not in active work.
  if (mode === "exclude" && isRaised(r) && !f.status?.length) return false;
  if (mode === "only" && !isRaised(r)) return false;
  if (f.site && norm(f.site) && norm(r.site ?? "") !== norm(f.site)) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    if (![r.name, r.site, r.wtg, r.client].some((x) => x?.toLowerCase().includes(q))) return false;
  }
  return true;
}

export interface Count {
  key: string;
  n: number;
}
const countBy = (rows: ExplorerRow[], k: FilterKey): Count[] => {
  const m = new Map<string, number>();
  for (const r of rows) m.set(val(r, k), (m.get(val(r, k)) ?? 0) + 1);
  return [...m].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
};

/** Pure: apply the filters, with facet options computed from the other active filters. */
export function exploreRows(all: ExplorerRow[], f: ExplorerFilters, today: string) {
  const rows = all.filter((r) => matches(r, f, today));
  // The Status list offers every status, including those not in active work (picking one shows them).
  const optionFilters = (k: FilterKey): ExplorerFilters => (k === "status" && (f.raised ?? "exclude") === "exclude" ? { ...f, raised: "include" } : f);
  const options = Object.fromEntries((Object.keys(FILTER_FIELDS) as FilterKey[]).map((k) => [k, countBy(all.filter((r) => matches(r, optionFilters(k), today, k)), k)])) as Record<FilterKey, Count[]>;
  return {
    rows,
    total: rows.length,
    overdue: rows.filter((r) => late(r, today)).length,
    /** Not-in-active-work tasks matching every other filter (whatever the switch says), by status. */
    raised: countBy(all.filter((r) => isRaised(r) && matches(r, { ...f, raised: "include" }, today)), "status"),
    lateInWork: rows.filter((r) => late(r, today) && inWork(r)).length,
    onHold: rows.filter((r) => /on hold/i.test(r.status ?? "")).length,
    /** Open on the Quality Issues board, with every filter but Board. */
    inQi: all.filter((r) => r.board === "qi" && matches(r, f, today, "board")).length,
    by: {
      section: countBy(rows, "section"),
      client: countBy(rows, "client"),
      region: countBy(rows, "region"),
      type: countBy(rows, "type"),
      // The analysis team is the team doing the Analysis step: counted on tasks in Analysis only
      // (the field stays set after a task moves on to FQC), so the teams add up to Analysis.
      team: countBy(rows.filter((r) => r.section.trim() === ANALYSIS_SECTION), "team"),
      country: countBy(rows, "country"),
      hold: countBy(rows.filter((r) => r.holdReason), "hold"),
    },
    options,
  };
}

export async function explore(f: ExplorerFilters, today: string) {
  const db = await getDb();
  const all = await db.select().from(schema.asanaTasks);
  const syncedAt = all.reduce<string | null>((m, r) => (!m || r.syncedAt > m ? r.syncedAt : m), null);
  return { ...exploreRows(all, f, today), syncedAt, any: all.length > 0 };
}
