import "server-only";
import { getDb, schema } from "../db";
import { RAISED_BOARDS, isRaisedStatus } from "../asana/boards";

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
export type ExplorerFilters = Partial<Record<FilterKey, string>> & { overdue?: boolean; inWork?: boolean; q?: string; raised?: RaisedMode };

/** On the pipeline board or a holding queue, with a Subtask Status other than Priority / In Progress / Not Started. */
export const isRaised = (r: { board: string; status: string | null }) => RAISED_BOARDS.has(r.board) && isRaisedStatus(r.status);

/** Sections where the team itself is working the task (not waiting on the customer, pilots or uploads). */
export const IN_WORK_SECTIONS = ["Prescreen", "Analysis", "FQC"];
const inWork = (r: ExplorerRow) => IN_WORK_SECTIONS.includes(r.section.trim());
const late = (r: ExplorerRow, today: string) => Boolean(r.dueOn && r.dueOn < today);

export const NOT_SET = "(not set)";
const val = (r: ExplorerRow, k: FilterKey) => (r[FILTER_FIELDS[k]] as string | null) ?? NOT_SET;

function matches(r: ExplorerRow, f: ExplorerFilters, today: string, skip?: FilterKey): boolean {
  for (const k of Object.keys(FILTER_FIELDS) as FilterKey[]) {
    if (k === skip) continue;
    const want = f[k];
    if (want && val(r, k) !== want) return false;
  }
  if (f.overdue && !late(r, today)) return false;
  if (f.inWork && !inWork(r)) return false;
  const mode = f.raised ?? "exclude";
  if (mode === "exclude" && isRaised(r)) return false;
  if (mode === "only" && !isRaised(r)) return false;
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
  const options = Object.fromEntries((Object.keys(FILTER_FIELDS) as FilterKey[]).map((k) => [k, countBy(all.filter((r) => matches(r, f, today, k)), k)])) as Record<FilterKey, Count[]>;
  return {
    rows,
    total: rows.length,
    overdue: rows.filter((r) => late(r, today)).length,
    /** Not-in-active-work tasks matching every other filter (whatever the switch says), by status. */
    raised: countBy(all.filter((r) => isRaised(r) && matches(r, { ...f, raised: "include" }, today)), "status"),
    lateInWork: rows.filter((r) => late(r, today) && inWork(r)).length,
    onHold: rows.filter((r) => /on hold/i.test(r.status ?? "")).length,
    inQi: rows.filter((r) => r.board === "qi").length,
    by: {
      section: countBy(rows, "section"),
      client: countBy(rows, "client"),
      region: countBy(rows, "region"),
      type: countBy(rows, "type"),
      team: countBy(rows, "team"),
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
