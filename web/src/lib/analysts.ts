// Assigned analysts (decision 10 Dec 2026): the assignee of each Prescreen / Analysis / FQC subtask
// in Asana. Pure: live workload, completions, the check against User Input, and turnaround.

import { diffDays } from "./domain/dates";
import { inTeamScope } from "./teams";
import type { Employee, OutputSubmission } from "./types";

export type Stage = "prescreen" | "analysis" | "fqc";
export const STAGES: Stage[] = ["prescreen", "analysis", "fqc"];
export const STAGE_LABEL: Record<Stage, string> = { prescreen: "Prescreen", analysis: "Analysis", fqc: "FQC" };

/** The stored subtask fields these views use. */
export interface StageRow {
  gid: string;
  stage: string;
  parentGid: string | null;
  wtgName: string | null;
  inspectionType: string | null;
  team: string | null;
  section: string | null;
  status: string | null;
  /** Day this app first saw the current status (Asana keeps no change date). */
  statusSince?: string | null;
  assignee: string | null;
  assigneeEmail: string | null;
  assignedOn: string | null;
  /** When the subtask was created (IST date): how long unassigned work has waited. */
  createdOn?: string | null;
  dueOn: string | null;
  completed: boolean;
  completedOn: string | null;
}

export interface Analyst {
  /** Roster key when matched, else "asana:<name>". */
  key: string;
  name: string;
  employee: Employee | null;
}

const normName = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** Who an assignee is on the roster: by email, else by a name only one person has. */
export function analystMatcher(employees: Employee[]): (r: Pick<StageRow, "assignee" | "assigneeEmail">) => Analyst | null {
  const byEmail = new Map<string, Employee>();
  for (const e of employees) {
    if (e.email) byEmail.set(e.email.toLowerCase(), e);
    if (e.key.includes("@")) byEmail.set(e.key.toLowerCase(), e);
  }
  const byName = new Map<string, Employee | null>();
  for (const e of employees) {
    const n = normName(e.name);
    byName.set(n, byName.has(n) ? null : e); // two people with one name: no match by name
  }
  return (r) => {
    if (!r.assignee && !r.assigneeEmail) return null;
    const e = (r.assigneeEmail && byEmail.get(r.assigneeEmail.toLowerCase())) || (r.assignee ? byName.get(normName(r.assignee)) : undefined) || null;
    return e ? { key: e.key, name: e.name, employee: e } : { key: `asana:${r.assignee ?? r.assigneeEmail}`, name: r.assignee ?? r.assigneeEmail!, employee: null };
  };
}

/** Team / person filter: people off the roster only show with no team or person chosen. */
export function inScope(a: Analyst, f: { section?: string; employee?: string }): boolean {
  if (f.employee) return a.key === f.employee;
  if (f.section) return Boolean(a.employee) && inTeamScope(a.employee!, f.section);
  return true;
}

const isAccurance = (r: Pick<StageRow, "team" | "section">) => /accurance/i.test(r.team ?? "") || /accurance/i.test(r.section ?? "");

// ---------------------------------------------------------------------------------------------
// Live workload

export interface Workload {
  analyst: Analyst;
  open: number;
  byStage: Record<Stage, number>;
  inProgress: number;
  priority: number;
  blocked: number; // on hold or with a quality issue
  overdue: number; // customer date passed
  oldestAssigned: string | null;
  tasks: StageRow[];
}

/** Open subtasks with an assignee, per person (most open first), and those ready but unassigned. */
export function workload(rows: StageRow[], who: (r: StageRow) => Analyst | null, today: string, f: { section?: string; employee?: string } = {}) {
  const people = new Map<string, Workload>();
  const unassigned: Record<Stage, number> = { prescreen: 0, analysis: 0, fqc: 0 };
  for (const r of rows) {
    if (r.completed || !STAGES.includes(r.stage as Stage)) continue;
    const st = r.stage as Stage;
    const a = who(r);
    if (!a) {
      // ready to pick up: in the board's Active section, not the Accurance vendor's
      if (/^active$/i.test(r.section ?? "") && !isAccurance(r)) unassigned[st]++;
      continue;
    }
    if (!inScope(a, f)) continue;
    let w = people.get(a.key);
    if (!w) people.set(a.key, (w = { analyst: a, open: 0, byStage: { prescreen: 0, analysis: 0, fqc: 0 }, inProgress: 0, priority: 0, blocked: 0, overdue: 0, oldestAssigned: null, tasks: [] }));
    w.open++;
    w.byStage[st]++;
    if (/in progress/i.test(r.status ?? "")) w.inProgress++;
    if (/priority/i.test(r.status ?? "")) w.priority++;
    if (/hold|quality/i.test(r.status ?? "")) w.blocked++;
    if (r.dueOn && r.dueOn < today) w.overdue++;
    if (r.assignedOn && (!w.oldestAssigned || r.assignedOn < w.oldestAssigned)) w.oldestAssigned = r.assignedOn;
    w.tasks.push(r);
  }
  const list = [...people.values()].sort((a, b) => b.open - a.open || a.analyst.name.localeCompare(b.analyst.name));
  return { people: list, unassigned };
}

// ---------------------------------------------------------------------------------------------
// Completions in a period

export interface Completions {
  analyst: Analyst;
  byStage: Record<Stage, number>;
  total: number;
}

const doneIn = (r: StageRow, p: { from: string; to: string }) => r.completed && r.completedOn != null && r.completedOn >= p.from && r.completedOn <= p.to && STAGES.includes(r.stage as Stage);

export function completions(rows: StageRow[], who: (r: StageRow) => Analyst | null, p: { from: string; to: string }, f: { section?: string; employee?: string } = {}): Completions[] {
  const out = new Map<string, Completions>();
  for (const r of rows) {
    if (!doneIn(r, p)) continue;
    const a = who(r);
    if (!a || !inScope(a, f)) continue;
    let c = out.get(a.key);
    if (!c) out.set(a.key, (c = { analyst: a, byStage: { prescreen: 0, analysis: 0, fqc: 0 }, total: 0 }));
    c.byStage[r.stage as Stage]++;
    c.total++;
  }
  return [...out.values()].sort((a, b) => b.total - a.total || a.analyst.name.localeCompare(b.analyst.name));
}

/** Subtasks completed per day and stage (everyone in scope). */
export function completionsByDay(rows: StageRow[], who: (r: StageRow) => Analyst | null, p: { from: string; to: string }, f: { section?: string; employee?: string } = {}) {
  const days = new Map<string, Record<Stage, number>>();
  for (const r of rows) {
    if (!doneIn(r, p)) continue;
    const a = who(r);
    if (!a || !inScope(a, f)) continue;
    let d = days.get(r.completedOn!);
    if (!d) days.set(r.completedOn!, (d = { prescreen: 0, analysis: 0, fqc: 0 }));
    d[r.stage as Stage]++;
  }
  return days;
}

// ---------------------------------------------------------------------------------------------
// Asana vs User Input

/**
 * Which User Input columns hold the same work. Internal and ZDT log Prescreen + Analysis as one
 * WTG, so those two stages are counted once per WTG (parent task) and day.
 */
export interface Bucket {
  id: string;
  label: string;
  columns: string[];
  /** Inspection type (from Asana) and stages that fill this bucket. */
  type: RegExp;
  stages: Stage[];
  /** Count one per WTG per day across the stages (Prescreen + Analysis logged as one). */
  perWtg?: boolean;
}

export const BUCKETS: Bucket[] = [
  { id: "ext_pre", label: "External Prescreen", columns: ["Ext_Prescreen"], type: /external/i, stages: ["prescreen"] },
  { id: "ext_ana", label: "External Analysis", columns: ["Ext_Analysis"], type: /external/i, stages: ["analysis"] },
  { id: "ext_fqc", label: "External FQC", columns: ["Ext_FQC"], type: /external/i, stages: ["fqc"] },
  { id: "int_pa", label: "Internal Prescreen + Analysis", columns: ["Int_Pre+Analysis"], type: /internal/i, stages: ["prescreen", "analysis"], perWtg: true },
  { id: "int_fqc", label: "Internal FQC", columns: ["Int_FQC"], type: /internal/i, stages: ["fqc"] },
  { id: "zdt_pa", label: "ZDT Prescreen + Analysis", columns: ["ZDT Prescreen+Analysis", "ZDT Pitch Beraring Prescreen+Analysis"], type: /zdt/i, stages: ["prescreen", "analysis"], perWtg: true },
  { id: "zdt_fqc", label: "ZDT FQC", columns: ["ZDT FQC", "ZDT Pitch Beraring FQC"], type: /zdt/i, stages: ["fqc"] },
];

export interface CheckRow {
  analyst: Analyst;
  bucket: Bucket;
  asana: number;
  logged: number;
  diff: number; // logged − asana
  flag: boolean;
}

/** A gap worth a look: at least 2 WTGs and at least 20 % of the larger figure. */
export const gapFlag = (asana: number, logged: number) => Math.abs(logged - asana) >= Math.max(2, 0.2 * Math.max(asana, logged));

/** Per roster person and bucket: WTGs completed in Asana vs quantity logged in User Input. */
export function checkAgainstUserInput(rows: StageRow[], who: (r: StageRow) => Analyst | null, subs: Pick<OutputSubmission, "employeeKey" | "date" | "entries">[], p: { from: string; to: string }, f: { section?: string; employee?: string } = {}): CheckRow[] {
  const asana = new Map<string, number>(); // person|bucket
  const people = new Map<string, Analyst>();
  const perWtg = new Set<string>();
  for (const r of rows) {
    if (!doneIn(r, p)) continue;
    const a = who(r);
    if (!a?.employee || !inScope(a, f)) continue;
    const b = BUCKETS.find((x) => x.type.test(r.inspectionType ?? "") && x.stages.includes(r.stage as Stage));
    if (!b) continue;
    if (b.perWtg) {
      const k = `${a.key}|${b.id}|${r.completedOn}|${r.parentGid ?? r.gid}`;
      if (perWtg.has(k)) continue;
      perWtg.add(k);
    }
    people.set(a.key, a);
    asana.set(`${a.key}|${b.id}`, (asana.get(`${a.key}|${b.id}`) ?? 0) + 1);
  }
  const logged = new Map<string, number>();
  for (const s of subs) {
    if (s.date < p.from || s.date > p.to) continue;
    for (const b of BUCKETS) {
      const q = b.columns.reduce((n, c) => n + (s.entries[c] ?? 0), 0);
      if (q) logged.set(`${s.employeeKey}|${b.id}`, (logged.get(`${s.employeeKey}|${b.id}`) ?? 0) + q);
    }
  }
  const out: CheckRow[] = [];
  for (const [k, a] of people)
    for (const b of BUCKETS) {
      const n = asana.get(`${k}|${b.id}`) ?? 0;
      const l = Math.round((logged.get(`${k}|${b.id}`) ?? 0) * 100) / 100;
      if (!n && !l) continue;
      out.push({ analyst: a, bucket: b, asana: n, logged: l, diff: Math.round((l - n) * 100) / 100, flag: gapFlag(n, l) });
    }
  return out.sort((x, y) => Number(y.flag) - Number(x.flag) || Math.abs(y.diff) - Math.abs(x.diff) || x.analyst.name.localeCompare(y.analyst.name));
}

// ---------------------------------------------------------------------------------------------
// Turnaround: Task Assigned Date → completion date (days; 0 = same day)

export interface Turnaround {
  analyst: Analyst;
  stage: Stage;
  n: number;
  medianDays: number;
  sameDayPct: number;
}

export function turnaround(rows: StageRow[], who: (r: StageRow) => Analyst | null, p: { from: string; to: string }, f: { section?: string; employee?: string } = {}): Turnaround[] {
  const groups = new Map<string, { a: Analyst; stage: Stage; days: number[] }>();
  for (const r of rows) {
    if (!doneIn(r, p) || !r.assignedOn) continue;
    const a = who(r);
    if (!a || !inScope(a, f)) continue;
    const d = diffDays(r.assignedOn, r.completedOn!);
    if (d < 0) continue; // assigned date typed after completion: not a turnaround
    const k = `${a.key}|${r.stage}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { a, stage: r.stage as Stage, days: [] }));
    g.days.push(d);
  }
  return [...groups.values()]
    .map(({ a, stage, days }) => {
      const s = [...days].sort((x, y) => x - y);
      const mid = Math.floor(s.length / 2);
      return { analyst: a, stage, n: s.length, medianDays: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2, sameDayPct: (s.filter((x) => x === 0).length / s.length) * 100 };
    })
    .sort((x, y) => x.analyst.name.localeCompare(y.analyst.name) || STAGES.indexOf(x.stage) - STAGES.indexOf(y.stage));
}

// ---------------------------------------------------------------------------------------------
// Workload lines: one row per analyst, stage and inspection type, so every status count belongs
// to one kind of work (decision 10 Dec 2026)

export type StatusGroup = "inProgress" | "priority" | "notStarted" | "onHold" | "qi" | "other";

export function statusGroup(status: string | null): StatusGroup {
  const s = (status ?? "").toLowerCase();
  if (/in progress/.test(s)) return "inProgress";
  if (/priority/.test(s)) return "priority";
  if (/not started|^$/.test(s)) return "notStarted";
  if (/hold/.test(s)) return "onHold";
  if (/quality/.test(s)) return "qi";
  return "other";
}

export interface WorkloadLine extends Record<StatusGroup, number> {
  analyst: Analyst;
  /** All open subtasks of this person (for ordering and the "Person total" column). */
  personOpen: number;
  stage: Stage;
  inspectionType: string;
  open: number;
  overdue: number;
  oldestAssigned: string | null;
}

export function workloadLines(people: Workload[], today: string): WorkloadLine[] {
  const out: WorkloadLine[] = [];
  for (const w of people) {
    const lines = new Map<string, WorkloadLine>();
    for (const r of w.tasks) {
      const type = r.inspectionType?.trim() || "Not set";
      const k = `${r.stage}|${type}`;
      let l = lines.get(k);
      if (!l) lines.set(k, (l = { analyst: w.analyst, personOpen: w.open, stage: r.stage as Stage, inspectionType: type, open: 0, inProgress: 0, priority: 0, notStarted: 0, onHold: 0, qi: 0, other: 0, overdue: 0, oldestAssigned: null }));
      l.open++;
      l[statusGroup(r.status)]++;
      if (r.dueOn && r.dueOn < today) l.overdue++;
      if (r.assignedOn && (!l.oldestAssigned || r.assignedOn < l.oldestAssigned)) l.oldestAssigned = r.assignedOn;
    }
    out.push(...[...lines.values()].sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || b.open - a.open || a.inspectionType.localeCompare(b.inspectionType)));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Work filters (Analysts page): stage, inspection type, client, analyst and search apply to every
// view; status and due date only to open work.

export interface ParentInfo {
  client: string | null;
  insightsUrl: string | null;
}

export interface WorkFilters {
  stage?: Stage[];
  type?: string[];
  client?: string[];
  analyst?: string[]; // Analyst.key
  status?: StatusGroup[];
  due?: "past" | "soon" | "none";
  q?: string;
}

export const STATUS_LABEL: Record<StatusGroup, string> = { inProgress: "In progress", priority: "Priority", notStarted: "Not started", onHold: "On hold", qi: "Quality issue", other: "Other status" };
export const NOT_SET = "Not set";
const typeOf = (r: Pick<StageRow, "inspectionType">) => r.inspectionType?.trim() || NOT_SET;
const clientOf = (r: StageRow, parents: Map<string, ParentInfo>) => (r.parentGid && parents.get(r.parentGid)?.client) || NOT_SET;
/** Due within this many days counts as "due soon". */
export const SOON_DAYS = 3;

/** Filters that apply to every view (open work and completions alike). */
export function matchesWork(r: StageRow, a: Analyst | null, f: WorkFilters, parents: Map<string, ParentInfo>): boolean {
  if (f.stage?.length && !f.stage.includes(r.stage as Stage)) return false;
  if (f.type?.length && !f.type.includes(typeOf(r))) return false;
  if (f.client?.length && !f.client.includes(clientOf(r, parents))) return false;
  if (f.analyst?.length && !(a && f.analyst.includes(a.key))) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    const hay = [r.wtgName, r.assignee, a?.name, clientOf(r, parents), r.gid, r.parentGid].filter(Boolean).join(" ").toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

/** Status and due-date filters, for open work only. */
export function matchesOpen(r: StageRow, f: WorkFilters, today: string): boolean {
  if (f.status?.length && !f.status.includes(statusGroup(r.status))) return false;
  if (f.due === "past" && !(r.dueOn && r.dueOn < today)) return false;
  if (f.due === "soon" && !(r.dueOn && r.dueOn >= today && diffDays(today, r.dueOn) <= SOON_DAYS)) return false;
  if (f.due === "none" && r.dueOn) return false;
  return true;
}

/** Ready to pick up: open, no assignee, in the stage board's Active section, not the Accurance vendor's. */
export const isReadyUnassigned = (r: StageRow) => !r.completed && !r.assignee && !r.assigneeEmail && /^active$/i.test(r.section ?? "") && !isAccurance(r) && STAGES.includes(r.stage as Stage);

/** Values (with counts) for the filter dropdowns, from open work and the period's completions. */
export function filterOptions(rows: StageRow[], who: (r: StageRow) => Analyst | null, parents: Map<string, ParentInfo>) {
  const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  const type = new Map<string, number>(), client = new Map<string, number>(), status = new Map<string, number>(), analyst = new Map<string, { name: string; n: number }>();
  for (const r of rows) {
    if (r.completed || !STAGES.includes(r.stage as Stage)) continue;
    count(type, typeOf(r));
    count(client, clientOf(r, parents));
    count(status, statusGroup(r.status));
    const a = who(r);
    if (a) analyst.set(a.key, { name: a.name, n: (analyst.get(a.key)?.n ?? 0) + 1 });
  }
  const sorted = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([key, n]) => ({ key, n }));
  return {
    type: sorted(type),
    client: sorted(client),
    status: (Object.keys(STATUS_LABEL) as StatusGroup[]).map((key) => ({ key, n: status.get(key) ?? 0 })).filter((o) => o.n),
    analyst: [...analyst].sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([key, v]) => ({ key, name: v.name, n: v.n })),
  };
}

// ---------------------------------------------------------------------------------------------
// Workload alerts (decision 11 Dec 2026): grouped per person or stage so a busy board does not
// raise one alert per subtask.

export interface StuckGroup {
  analyst: Analyst;
  tasks: StageRow[];
  oldestSince: string;
}

/** Open assigned subtasks On hold or with a Quality issue for at least `days` days, per person. */
export function stuckWork(rows: StageRow[], who: (r: StageRow) => Analyst | null, today: string, days: number): StuckGroup[] {
  const out = new Map<string, StuckGroup>();
  for (const r of rows) {
    if (r.completed || !r.statusSince || !STAGES.includes(r.stage as Stage)) continue;
    const g = statusGroup(r.status);
    if (g !== "onHold" && g !== "qi") continue;
    if (diffDays(r.statusSince, today) < days) continue;
    const a = who(r);
    if (!a) continue;
    let s = out.get(a.key);
    if (!s) out.set(a.key, (s = { analyst: a, tasks: [], oldestSince: r.statusSince }));
    s.tasks.push(r);
    if (r.statusSince < s.oldestSince) s.oldestSince = r.statusSince;
  }
  return [...out.values()].sort((x, y) => y.tasks.length - x.tasks.length || x.analyst.name.localeCompare(y.analyst.name));
}

/** Ready, unassigned subtasks due within `days` days (or already late), per stage. */
export function unassignedDue(rows: StageRow[], today: string, days: number): { stage: Stage; soon: number; late: number; firstDue: string }[] {
  const out = new Map<Stage, { stage: Stage; soon: number; late: number; firstDue: string }>();
  for (const r of rows) {
    if (!isReadyUnassigned(r) || !r.dueOn || diffDays(today, r.dueOn) > days) continue;
    const st = r.stage as Stage;
    let g = out.get(st);
    if (!g) out.set(st, (g = { stage: st, soon: 0, late: 0, firstDue: r.dueOn }));
    if (r.dueOn < today) g.late++;
    else g.soon++;
    if (r.dueOn < g.firstDue) g.firstDue = r.dueOn;
  }
  return STAGES.flatMap((st) => (out.has(st) ? [out.get(st)!] : []));
}

// ---------------------------------------------------------------------------------------------
// Capacity (decision 11 Dec 2026): who can take more today, from open Asana work, the usual pace
// (Asana completions per present day) and today's / tomorrow's attendance.

export type Room = "away" | "full" | "busy" | "room" | "new";
export const ROOM_LABEL: Record<Room, string> = { away: "Away today", full: "Full", busy: "Busy", room: "Has room", new: "No pace yet" };
/** Days of work held: below ROOM_DAYS has room, from FULL_DAYS full. */
export const ROOM_DAYS = 1;
export const FULL_DAYS = 2.5;
/** Suggestions stop once a person would hold this many days of work. */
export const SUGGEST_UP_TO_DAYS = 2;
/** Past days read for the pace. */
export const PACE_DAYS = 14;

export interface PersonDays {
  /** Attendance label today and tomorrow (Present, WFH, Leave, Week off, ...). */
  today: string;
  tomorrow: string;
  /** Works today (present, WFH, training or half day). */
  inToday: boolean;
  /** Present days in the pace window (half day = 0.5). */
  presentDays: number;
}

export interface CapacityRow {
  analyst: Analyst;
  days: PersonDays;
  open: number;
  inProgress: number;
  notStarted: number;
  blocked: number;
  done: number;
  /** Asana completions per present day in the pace window. */
  pace: number | null;
  /** Open work ÷ pace: working days of work already held. */
  daysHeld: number | null;
  room: Room;
  /** "stage|inspection type" this person completed in the pace window. */
  skills: Set<string>;
  suggested: number;
}

const skill = (r: Pick<StageRow, "stage" | "inspectionType">) => `${r.stage}|${(r.inspectionType ?? "").trim().toLowerCase()}`;

/**
 * One row per roster analyst in scope with open or recently completed Asana work. Off-roster
 * assignees are left out: the app has no attendance for them.
 */
export function capacity(rows: StageRow[], who: (r: StageRow) => Analyst | null, days: (key: string) => PersonDays, window: { from: string; to: string }, f: { section?: string; employee?: string } = {}): CapacityRow[] {
  const out = new Map<string, CapacityRow>();
  const get = (a: Analyst) => {
    let c = out.get(a.key);
    if (!c) out.set(a.key, (c = { analyst: a, days: days(a.key), open: 0, inProgress: 0, notStarted: 0, blocked: 0, done: 0, pace: null, daysHeld: null, room: "new", skills: new Set(), suggested: 0 }));
    return c;
  };
  for (const r of rows) {
    if (!STAGES.includes(r.stage as Stage)) continue;
    const a = who(r);
    if (!a?.employee || !a.employee.isActive || !inScope(a, f)) continue;
    if (!r.completed) {
      const c = get(a);
      c.open++;
      const g = statusGroup(r.status);
      if (g === "inProgress" || g === "priority") c.inProgress++;
      else if (g === "notStarted") c.notStarted++;
      else if (g === "onHold" || g === "qi") c.blocked++;
    } else if (doneIn(r, window)) {
      const c = get(a);
      c.done++;
      c.skills.add(skill(r));
    }
  }
  for (const c of out.values()) {
    c.pace = c.done && c.days.presentDays > 0 ? Math.round((c.done / c.days.presentDays) * 10) / 10 : null;
    c.daysHeld = c.pace ? Math.round((c.open / c.pace) * 10) / 10 : null;
    c.room = !c.days.inToday ? "away" : c.daysHeld == null ? "new" : c.daysHeld >= FULL_DAYS ? "full" : c.daysHeld >= ROOM_DAYS ? "busy" : "room";
  }
  const order: Record<Room, number> = { room: 0, busy: 1, new: 2, full: 3, away: 4 };
  return [...out.values()].sort((x, y) => order[x.room] - order[y.room] || (x.daysHeld ?? 99) - (y.daysHeld ?? 99) || x.analyst.name.localeCompare(y.analyst.name));
}

/**
 * Who could take each ready, unassigned subtask (soonest due first): someone working today who
 * completed the same stage and inspection type recently, with the fewest days of work held, until
 * they would hold SUGGEST_UP_TO_DAYS. A hint for the lead; the app assigns nothing.
 */
export function suggestPickups(ready: StageRow[], cap: CapacityRow[]): Map<string, Analyst> {
  const out = new Map<string, Analyst>();
  const held = new Map(cap.map((c) => [c.analyst.key, c.open]));
  for (const r of ready) {
    let best: CapacityRow | null = null;
    let bestDays = Infinity;
    for (const c of cap) {
      if (!c.days.inToday || !c.pace || !c.skills.has(skill(r))) continue;
      const d = held.get(c.analyst.key)! / c.pace;
      if (d >= SUGGEST_UP_TO_DAYS || d >= bestDays) continue;
      best = c;
      bestDays = d;
    }
    if (!best) continue;
    out.set(r.gid, best.analyst);
    held.set(best.analyst.key, held.get(best.analyst.key)! + 1);
    best.suggested++;
  }
  return out;
}
