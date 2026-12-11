import Link from "next/link";
import { ExternalLink, X } from "lucide-react";
import { loadPage } from "@/lib/page";
import { FilterBar } from "@/components/filter-bar";
import { Card, CardBody, CardHeader, Empty, KpiCard, PageHeader } from "@/components/ui";
import { DataTable } from "@/components/data-table";
import { ColumnChart } from "@/components/charts";
import { AutoSubmitForm } from "@/components/auto-submit";
import { MultiSelect } from "@/components/multi-select";
import { requirePageAccess } from "@/lib/page-guard";
import { analystData, personDays } from "@/lib/domain/analysts";
import {
  analystMatcher,
  capacity,
  FULL_DAYS,
  PACE_DAYS,
  ROOM_DAYS,
  ROOM_LABEL,
  suggestPickups,
  type Room,
  checkAgainstUserInput,
  completions,
  completionsByDay,
  filterOptions,
  isReadyUnassigned,
  matchesOpen,
  matchesWork,
  STAGE_LABEL,
  STAGES,
  STATUS_LABEL,
  statusGroup,
  turnaround,
  workload,
  workloadLines,
  type Analyst,
  type Stage,
  type StageRow,
  type StatusGroup,
  type WorkFilters,
} from "@/lib/analysts";
import { BOARDS, STAGE_BOARDS } from "@/lib/asana/boards";
import { addDays, diffDays, eachDay, fmtDate, fmtRange } from "@/lib/domain/dates";
import { teamLabel } from "@/lib/teams";
import { fmtNum, fmtPct, type SP } from "@/lib/view";

export const dynamic = "force-dynamic";

const STAGE_COLOR = { prescreen: "var(--s1)", analysis: "var(--s2)", fqc: "var(--s3)" } as const;
const STATUS_TONE: Record<StatusGroup, "good" | "warning" | "critical" | "muted"> = { inProgress: "good", priority: "critical", notStarted: "muted", onHold: "warning", qi: "warning", other: "muted" };
const STAGE_PROJECT = Object.fromEntries(STAGE_BOARDS.map((b) => [b.id, b.project]));
const PIPELINE_PROJECT = BOARDS.find((b) => b.id === "pipeline")!.project;
const VIEWS = [
  { id: "analyst", label: "By analyst" },
  { id: "tasks", label: "Assigned tasks" },
  { id: "unassigned", label: "Ready, unassigned" },
  { id: "capacity", label: "Capacity" },
] as const;
const ROOM_TONE: Record<Room, "good" | "warning" | "critical" | "muted"> = { room: "good", busy: "muted", new: "muted", full: "critical", away: "muted" };
type View = (typeof VIEWS)[number]["id"];
/** Work filters kept in the address bar (several values each, except due and q). */
const WORK_KEYS = ["stage", "type", "client", "analyst", "status", "due", "q"] as const;
/** Page-level filters (period, team, person) that every link and the filter form keep. */
const KEEP = ["preset", "from", "to", "section", "employee", "grain"] as const;

export default async function Analysts({ searchParams }: { searchParams: Promise<SP> }) {
  const denied = await requirePageAccess("analysts");
  if (denied) return denied;
  const [{ ds, sp, v, barProps }, { rows, parents, trackedFrom, readAt }] = await Promise.all([loadPage(searchParams), analystData()]);
  const scope = { section: v.section, employee: v.employee };
  const who = analystMatcher(ds.employees);
  const today = ds.today;

  // ---- filters from the address bar
  const many = (k: string) => [...new Set(([] as (string | undefined)[]).concat(sp[k]).filter((x): x is string => Boolean(x)))];
  const one = (k: string) => many(k)[0];
  const dueParam = one("due");
  const work: WorkFilters = {
    stage: many("stage").filter((x): x is Stage => (STAGES as string[]).includes(x)),
    type: many("type"),
    client: many("client"),
    analyst: many("analyst"),
    status: many("status").filter((x): x is StatusGroup => x in STATUS_LABEL),
    due: dueParam === "past" || dueParam === "soon" || dueParam === "none" ? dueParam : undefined,
    q: one("q")?.trim() || undefined,
  };
  const viewParam = one("view");
  const view: View = VIEWS.some((x) => x.id === viewParam) ? (viewParam as View) : "analyst";
  const href = (over: Record<string, string | string[] | null | undefined> = {}, hash = "") => {
    const p = new URLSearchParams();
    const base: Record<string, string | string[] | undefined> = { view: view === "analyst" ? undefined : view };
    for (const k of KEEP) base[k] = one(k);
    for (const k of WORK_KEYS) base[k] = many(k);
    for (const [k, val] of Object.entries({ ...base, ...over })) for (const x of ([] as (string | null | undefined)[]).concat(val)) if (x) p.append(k, x);
    const q = p.toString();
    return `/analysts${q ? `?${q}` : ""}${hash}`;
  };

  // Asana completions are complete only from the first read: never compare earlier days
  const from = trackedFrom && v.from < trackedFrom ? trackedFrom : v.from;
  const to = v.to > today ? today : v.to;
  const period = { from, to };
  const clipped = from !== v.from;
  const empty = from > to;

  // ---- filtered work
  const options = filterOptions(rows, who, parents);
  const inWork = rows.filter((r) => matchesWork(r, who(r), work, parents));
  const openAssigned = inWork.filter((r) => !r.completed && matchesOpen(r, work, today));
  const load = workload(openAssigned, who, today, scope);
  const lines = workloadLines(load.people, today);
  const tasks = load.people.flatMap((w) => w.tasks.map((t) => ({ t, a: w.analyst })));
  const ready = rows
    .filter((r) => isReadyUnassigned(r) && matchesWork(r, null, { ...work, analyst: undefined }, parents) && matchesOpen(r, work, today))
    .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || (a.createdOn ?? "").localeCompare(b.createdOn ?? ""));
  // capacity: each person's whole Asana load (not narrowed by stage / type), pace from the last two weeks
  const paceFrom = trackedFrom && addDays(today, -PACE_DAYS) < trackedFrom ? trackedFrom : addDays(today, -PACE_DAYS);
  const paceWindow = { from: paceFrom, to: addDays(today, -1) };
  const cap = (paceWindow.from <= paceWindow.to ? capacity(rows, who, personDays(ds, today, paceWindow), paceWindow, scope) : []).filter((c) => !work.analyst?.length || work.analyst.includes(c.analyst.key));
  const suggested = suggestPickups(ready, cap);
  const done = empty ? [] : completions(inWork, who, period, scope);
  const byDay = empty ? new Map<string, Record<Stage, number>>() : completionsByDay(inWork, who, period, scope);
  // the sheet has no client or WTG: the check follows the analyst filter, then stage / type by work type
  const checkRows = work.analyst?.length ? rows.filter((r) => { const a = who(r); return a && work.analyst!.includes(a.key); }) : rows;
  const check = (empty ? [] : checkAgainstUserInput(checkRows, who, ds.submissions, period, scope)).filter(
    (c) => (!work.stage?.length || c.bucket.stages.some((st) => work.stage!.includes(st))) && (!work.type?.length || work.type.some((t) => c.bucket.type.test(t))),
  );
  const tat = empty ? [] : turnaround(inWork, who, period, scope);

  const openTotal = load.people.reduce((n, w) => n + w.open, 0);
  const inProgress = load.people.reduce((n, w) => n + w.inProgress, 0);
  const overdue = load.people.reduce((n, w) => n + w.overdue, 0);
  const doneTotal = done.reduce((n, c) => n + c.total, 0);
  const flagged = check.filter((c) => c.flag);
  const allDays = empty ? [] : [...eachDay(from, to)];
  const activeCount = WORK_KEYS.reduce((n, k) => n + many(k).length, 0);

  const person = (a: Analyst) => ({ v: a.name, href: href({ view: "tasks", analyst: a.key }) });
  const team = (a: Analyst) => (a.employee ? teamLabel(a.employee.section) : "Not on the roster");
  const asanaLink = (r: StageRow) => ({ v: r.gid, label: "Open\u00a0↗", href: `https://app.asana.com/0/${STAGE_PROJECT[r.stage]}/${r.gid}` });
  const wtgCell = (r: StageRow) => ({ v: r.wtgName ?? r.parentGid ?? "—", label: r.wtgName ?? "—", href: r.parentGid ? `https://app.asana.com/0/${PIPELINE_PROJECT}/${r.parentGid}` : undefined });
  const insights = (r: StageRow) => {
    const u = r.parentGid ? parents.get(r.parentGid)?.insightsUrl : null;
    return u ? { v: u, label: "Open\u00a0WTG\u00a0↗", href: u, tone: "good" as const } : { v: null, label: "—" };
  };
  const client = (r: StageRow) => (r.parentGid && parents.get(r.parentGid)?.client) || "—";
  const statusCell = (r: StageRow) => {
    const g = statusGroup(r.status);
    return { v: STATUS_LABEL[g], label: r.status || STATUS_LABEL[g], badge: true, tone: STATUS_TONE[g] };
  };
  const dueCell = (r: StageRow) => {
    if (!r.dueOn) return { v: null, label: "—" };
    const d = diffDays(today, r.dueOn);
    return { v: r.dueOn, label: `${fmtDate(r.dueOn)}${d < 0 ? ` · ${-d} d late` : d === 0 ? " · today" : ""}`, tone: d < 0 ? ("critical" as const) : d <= 3 ? ("warning" as const) : undefined };
  };
  const ageCell = (day: string | null | undefined) => {
    if (!day) return { v: null, label: "—" };
    const n = diffDays(day, today);
    return { v: day, label: n <= 0 ? `today` : `${n} d (${fmtDate(day)})`, tone: n > 3 ? ("warning" as const) : undefined };
  };
  const show: Record<string, (x: string) => string> = { stage: (x) => STAGE_LABEL[x as Stage] ?? x, status: (x) => STATUS_LABEL[x as StatusGroup] ?? x, analyst: (x) => options.analyst.find((o) => o.key === x)?.name ?? x.replace(/^asana:/, ""), due: (x) => ({ past: "Past due", soon: "Due in 3 days", none: "No due date" })[x] ?? x, q: (x) => `"${x}"` };
  const LABEL: Record<string, string> = { stage: "Stage", type: "Type", client: "Client", analyst: "Analyst", status: "Status", due: "Due", q: "Search" };

  return (
    <div className="fade-in">
      <PageHeader
        title="Assigned analysts"
        subtitle={<>Who has which WTG in Asana: the assignee of each Prescreen, Analysis and FQC subtask{readAt ? <> · read {fmtDate(readAt.slice(0, 10))}</> : null}</>}
      />
      <FilterBar {...barProps} />
      {!rows.length ? (
        <Card>
          <CardBody className="py-10">
            <Empty title="Waiting for Asana">
              Analysts appear after the next sync reads the Prescreen, Analysis and FQC boards (ASANA_TOKEN in Vercel).
            </Empty>
          </CardBody>
        </Card>
      ) : (
        <>
          <Card className="mb-4">
            <CardBody className="pt-4">
              <AutoSubmitForm action="/analysts" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                {KEEP.map((k) => (one(k) ? <input key={k} type="hidden" name={k} value={one(k)} /> : null))}
                {view !== "analyst" && <input type="hidden" name="view" value={view} />}
                {(
                  [
                    ["stage", STAGES.map((st) => ({ value: st, label: STAGE_LABEL[st] }))],
                    ["type", options.type.map((o) => ({ value: o.key, label: `${o.key} (${o.n})` }))],
                    ["client", options.client.map((o) => ({ value: o.key, label: `${o.key} (${o.n})` }))],
                    ["analyst", options.analyst.map((o) => ({ value: o.key, label: `${o.name} (${o.n})` }))],
                    ["status", options.status.map((o) => ({ value: o.key, label: `${STATUS_LABEL[o.key]} (${o.n})` }))],
                  ] as const
                ).map(([k, opts]) => (
                  <div key={k} className="min-w-0">
                    <label htmlFor={`w-${k}`} className="mb-0.5 block text-[11.5px] font-medium text-ink-2">
                      {LABEL[k]}
                    </label>
                    <MultiSelect key={`${k}=${many(k).join("|")}`} id={`w-${k}`} name={k} options={[...opts, ...many(k).filter((x) => !opts.some((o) => o.value === x)).map((x) => ({ value: x, label: show[k]?.(x) ?? x }))]} selected={many(k)} />
                  </div>
                ))}
                <div className="min-w-0">
                  <label htmlFor="w-due" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">
                    Due date
                  </label>
                  <select key={`due=${work.due ?? ""}`} id="w-due" name="due" defaultValue={work.due ?? ""} className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] text-ink">
                    <option value="">Any</option>
                    <option value="past">Past due</option>
                    <option value="soon">Due in 3 days</option>
                    <option value="none">No due date</option>
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="w-q" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">
                    Search WTG, site, analyst
                  </label>
                  <input key={`q=${work.q ?? ""}`} id="w-q" type="search" name="q" defaultValue={work.q ?? ""} placeholder="Press Enter" className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-ink placeholder:text-muted" />
                </div>
              </AutoSubmitForm>
              {activeCount > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {WORK_KEYS.flatMap((k) =>
                    many(k).map((x) => (
                      <Link key={`${k}=${x}`} href={href({ [k]: many(k).filter((y) => y !== x) })} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] font-medium text-accent hover:opacity-80" title="Remove this filter">
                        {LABEL[k]}: {show[k]?.(x) ?? x}
                        <X size={12} aria-hidden />
                      </Link>
                    )),
                  )}
                  <Link href={href(Object.fromEntries(WORK_KEYS.map((k) => [k, null])))} className="ml-1 text-[12px] font-medium text-muted hover:text-accent">
                    Clear filters
                  </Link>
                </div>
              )}
            </CardBody>
          </Card>

          <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Assigned now" value={fmtNum(openTotal)} href={href({ view: "tasks" })} sub={STAGES.map((st) => `${STAGE_LABEL[st]} ${load.people.reduce((n, w) => n + w.byStage[st], 0)}`).join(" · ")} formula="Open Prescreen / Analysis / FQC subtasks that have an assignee in Asana (with the filters above)." />
            <KpiCard label="In progress" value={fmtNum(inProgress)} href={href({ view: "tasks", status: "inProgress" })} sub={`${load.people.length} analysts with work`} />
            <KpiCard label="Past customer date" value={fmtNum(overdue)} href={href({ view: "tasks", due: "past" })} tone={overdue ? "warning" : "default"} sub="assigned, not done" formula="Assigned subtasks whose due date (the customer's expected delivery date) has passed." />
            <KpiCard label="Ready, unassigned" value={fmtNum(ready.length)} href={href({ view: "unassigned" })} tone={ready.length ? "warning" : "default"} sub={STAGES.map((st) => `${STAGE_LABEL[st]} ${ready.filter((r) => r.stage === st).length}`).join(" · ")} formula="Subtasks in a stage board's Active section with no assignee (the Accurance vendor's work left out)." />
            <KpiCard label="Completed in period" value={fmtNum(doneTotal)} href={href({}, "#completed")} sub={empty ? "no Asana data for these days" : fmtRange(from, to)} formula="Subtasks completed in Asana in the period, credited to their assignee." />
            <KpiCard label="Gaps vs User Input" value={fmtNum(flagged.length)} href={href({}, "#check")} tone={flagged.length ? "warning" : "default"} sub="person × work type" formula="Asana completions vs quantity logged in User Input, per person and work type; a gap is ≥ 2 WTGs and ≥ 20 %." />
          </div>
          {clipped && (
            <p className="mb-4 rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-[13px] text-ink-2">
              Asana completions are kept from {fmtDate(trackedFrom!, true)}, so the period figures below start there{empty ? ": nothing to show for the chosen dates" : ""}.
            </p>
          )}

          <Card className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
              <nav className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface-2 p-1" aria-label="Views">
                {VIEWS.map((x) => {
                  const n = x.id === "analyst" ? load.people.length : x.id === "tasks" ? tasks.length : x.id === "unassigned" ? ready.length : cap.filter((c) => c.room === "room").length;
                  return (
                    <Link key={x.id} href={href({ view: x.id === "analyst" ? null : x.id })} aria-current={view === x.id ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-[13px] font-medium ${view === x.id ? "bg-accent text-white shadow-sm" : "text-ink-2 hover:text-ink"}`}>
                      {x.label} <span className={view === x.id ? "opacity-80" : "text-muted"}>({fmtNum(n)})</span>
                    </Link>
                  );
                })}
              </nav>
              <p className="text-[12.5px] text-muted">
                {view === "analyst" ? "One row per person, stage and inspection type. Click a name or count for the tasks." : view === "tasks" ? "Every open subtask with an assignee. WTG and Open link to Asana." : view === "unassigned" ? "Ready in a stage board's Active section, nobody assigned. Soonest due first, with who could take it." : `Who can take more today: open work against their pace (Asana completions per present day, last ${PACE_DAYS} days).`}
              </p>
            </div>
            <CardBody className="pt-4">
              {view === "analyst" &&
                (lines.length ? (
                  <DataTable
                    key="analyst"
                    filename="analyst-workload"
                    pageSize={200}
                    maxHeight="65vh"
                    columns={[
                      { key: "name", header: "Analyst" },
                      { key: "stage", header: "Stage" },
                      { key: "type", header: "Inspection type" },
                      { key: "open", header: "Open", align: "right" },
                      { key: "prog", header: "In progress", align: "right", hideOnMobile: true },
                      { key: "prio", header: "Priority", align: "right", hideOnMobile: true },
                      { key: "ns", header: "Not started", align: "right", hideOnMobile: true },
                      { key: "hold", header: "On hold", align: "right", hideOnMobile: true },
                      { key: "qi", header: "Quality issue", align: "right", hideOnMobile: true },
                      ...(lines.some((l) => l.other) ? [{ key: "other", header: "Other status", align: "right" as const, hideOnMobile: true }] : []),
                      { key: "overdue", header: "Past due", align: "right" },
                      { key: "age", header: "Oldest assigned", align: "right", hideOnMobile: true },
                      { key: "total", header: "Person total", align: "right", hideOnMobile: true },
                    ]}
                    rows={lines.map((l) => ({
                      name: person(l.analyst),
                      stage: STAGE_LABEL[l.stage],
                      type: l.inspectionType,
                      open: { v: l.open, label: String(l.open), badge: true, tone: l.open >= 15 ? "warning" : "muted", href: href({ view: "tasks", analyst: l.analyst.key, stage: l.stage, type: l.inspectionType }) },
                      prog: l.inProgress,
                      prio: l.priority,
                      ns: l.notStarted,
                      hold: { v: l.onHold, tone: l.onHold ? "warning" : undefined },
                      qi: { v: l.qi, tone: l.qi ? "warning" : undefined },
                      other: l.other,
                      overdue: { v: l.overdue, tone: l.overdue ? "critical" : undefined },
                      age: ageCell(l.oldestAssigned),
                      total: l.personOpen,
                    }))}
                  />
                ) : (
                  <Empty title="Nobody matches these filters" />
                ))}
              {view === "tasks" &&
                (tasks.length ? (
                  <DataTable
                    key="tasks"
                    filename="analyst-tasks"
                    pageSize={200}
                    maxHeight="65vh"
                    initialSort={{ key: "due" }}
                    columns={[
                      { key: "wtg", header: "WTG (Asana)" },
                      { key: "name", header: "Analyst" },
                      { key: "stage", header: "Stage" },
                      { key: "type", header: "Inspection type", hideOnMobile: true },
                      { key: "client", header: "Client", hideOnMobile: true },
                      { key: "status", header: "Status" },
                      { key: "assigned", header: "Assigned", align: "right", hideOnMobile: true },
                      { key: "due", header: "Due", align: "right" },
                      { key: "asana", header: "Subtask" },
                      { key: "insights", header: "Insights", hideOnMobile: true },
                    ]}
                    rows={tasks.map(({ t, a }) => ({
                      wtg: wtgCell(t),
                      name: person(a),
                      stage: STAGE_LABEL[t.stage as Stage],
                      type: t.inspectionType ?? "—",
                      client: client(t),
                      status: statusCell(t),
                      assigned: ageCell(t.assignedOn),
                      due: dueCell(t),
                      asana: asanaLink(t),
                      insights: insights(t),
                    }))}
                  />
                ) : (
                  <Empty title="No assigned subtasks match these filters" />
                ))}
              {view === "unassigned" &&
                (ready.length ? (
                  <DataTable
                    key="unassigned"
                    filename="ready-unassigned"
                    pageSize={200}
                    maxHeight="65vh"
                    columns={[
                      { key: "wtg", header: "WTG (Asana)" },
                      { key: "stage", header: "Stage" },
                      { key: "type", header: "Inspection type", hideOnMobile: true },
                      { key: "client", header: "Client", hideOnMobile: true },
                      { key: "status", header: "Status" },
                      { key: "waiting", header: "Waiting since", align: "right", hideOnMobile: true },
                      { key: "due", header: "Due", align: "right" },
                      { key: "who", header: "Could take it" },
                      { key: "asana", header: "Assign in Asana" },
                      { key: "insights", header: "Insights", hideOnMobile: true },
                    ]}
                    rows={ready.map((t) => ({
                      wtg: wtgCell(t),
                      stage: STAGE_LABEL[t.stage as Stage],
                      type: t.inspectionType ?? "—",
                      client: client(t),
                      status: statusCell(t),
                      waiting: ageCell(t.createdOn),
                      due: dueCell(t),
                      who: suggested.has(t.gid) ? person(suggested.get(t.gid)!) : { v: null, label: "—" },
                      asana: asanaLink(t),
                      insights: insights(t),
                    }))}
                  />
                ) : (
                  <Empty title="Nothing waiting to be assigned" />
                ))}
              {view === "capacity" &&
                (cap.length ? (
                  <>
                    <DataTable
                      key="capacity"
                      filename="analyst-capacity"
                      pageSize={200}
                      maxHeight="65vh"
                      columns={[
                        { key: "name", header: "Analyst" },
                        { key: "room", header: "Room" },
                        { key: "today", header: "Today" },
                        { key: "tomorrow", header: "Tomorrow", hideOnMobile: true },
                        { key: "open", header: "Open", align: "right" },
                        { key: "prog", header: "In progress", align: "right", hideOnMobile: true },
                        { key: "ns", header: "Not started", align: "right", hideOnMobile: true },
                        { key: "blocked", header: "On hold / QI", align: "right", hideOnMobile: true },
                        { key: "done", header: `Done (${PACE_DAYS} d)`, align: "right", hideOnMobile: true },
                        { key: "pace", header: "Pace / day", align: "right", hideOnMobile: true },
                        { key: "held", header: "Days of work", align: "right" },
                        { key: "take", header: "Could take", align: "right" },
                      ]}
                      rows={cap.map((c) => ({
                        name: person(c.analyst),
                        room: { v: ROOM_LABEL[c.room], badge: true, tone: ROOM_TONE[c.room] },
                        today: { v: c.days.today, tone: c.days.inToday ? undefined : "warning" },
                        tomorrow: c.days.tomorrow,
                        open: c.open,
                        prog: c.inProgress,
                        ns: c.notStarted,
                        blocked: { v: c.blocked, tone: c.blocked ? "warning" : undefined },
                        done: c.done,
                        pace: c.pace == null ? { v: null, label: "—" } : { v: c.pace, label: c.pace.toFixed(1) },
                        held: c.daysHeld == null ? { v: null, label: "—" } : { v: c.daysHeld, label: `${c.daysHeld.toFixed(1)} d`, tone: c.daysHeld >= FULL_DAYS ? "critical" : undefined },
                        take: c.suggested ? { v: c.suggested, label: String(c.suggested), badge: true, tone: "good", href: href({ view: "unassigned" }) } : 0,
                      }))}
                    />
                    <p className="mt-3 text-[12px] text-muted">
                      Days of work = open ÷ pace. Has room under {ROOM_DAYS} day, Busy up to {FULL_DAYS}, Full from {FULL_DAYS}. Could take = ready, unassigned subtasks of a stage and inspection type the person completed in the last {PACE_DAYS} days, given to whoever holds the least work, while they are in today. A hint for leads: assign in Asana.
                    </p>
                  </>
                ) : (
                  <Empty title="No analysts with Asana work in scope" />
                ))}
              <p className="mt-3 flex items-center gap-1.5 text-[12px] text-muted">
                <ExternalLink size={12} aria-hidden /> Asana links open the task in Asana (read-only here: assign and update there).
              </p>
            </CardBody>
          </Card>

          {!empty && (
            <div id="completed" className="mb-4 grid scroll-mt-20 gap-4 xl:grid-cols-2">
              <Card>
                <CardHeader title="Completed per day" subtitle={`Subtasks completed in Asana · ${fmtRange(from, to)}`} />
                <CardBody>
                  {doneTotal ? (
                    <ColumnChart
                      label="Subtasks completed per day by stage"
                      categories={allDays.map((d) => fmtDate(d))}
                      series={STAGES.map((s) => ({ name: STAGE_LABEL[s], color: STAGE_COLOR[s], stack: "s", data: allDays.map((d) => byDay.get(d)?.[s] ?? 0) }))}
                    />
                  ) : (
                    <Empty title="Nothing completed in these days" />
                  )}
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Completed by analyst" subtitle={fmtRange(from, to)} />
                <CardBody>
                  <DataTable
                    filename="analyst-completions"
                    pageSize={10}
                    initialSort={{ key: "total", desc: true }}
                    columns={[
                      { key: "name", header: "Analyst" },
                      { key: "team", header: "Team", hideOnMobile: true },
                      { key: "prescreen", header: "Prescreen", align: "right" },
                      { key: "analysis", header: "Analysis", align: "right" },
                      { key: "fqc", header: "FQC", align: "right" },
                      { key: "total", header: "Total", align: "right" },
                    ]}
                    rows={done.map((c) => ({ name: person(c.analyst), team: team(c.analyst), prescreen: c.byStage.prescreen, analysis: c.byStage.analysis, fqc: c.byStage.fqc, total: c.total }))}
                  />
                </CardBody>
              </Card>
            </div>
          )}

          {!empty && (
            <Card className="mb-4 scroll-mt-20" id="check">
              <CardHeader
                title="Asana vs User Input"
                subtitle="What each person completed in Asana next to what they logged in the User Input sheet, per work type. Internal and ZDT Prescreen + Analysis count once per WTG. Gaps of at least 2 WTGs and 20 % are flagged. Follows the stage, type and analyst filters (not client or search: the sheet has no client)."
              />
              <CardBody>
                {check.length ? (
                  <DataTable
                    filename="asana-vs-user-input"
                    pageSize={15}
                    columns={[
                      { key: "name", header: "Analyst" },
                      { key: "work", header: "Work" },
                      { key: "asana", header: "Completed in Asana", align: "right" },
                      { key: "logged", header: "Logged in User Input", align: "right" },
                      { key: "diff", header: "Difference", align: "right" },
                      { key: "flag", header: "Check" },
                    ]}
                    rows={check.map((c) => ({
                      name: person(c.analyst),
                      work: c.bucket.label,
                      asana: c.asana,
                      logged: c.logged,
                      diff: { v: c.diff, label: c.diff > 0 ? `+${fmtNum(c.diff)}` : fmtNum(c.diff), tone: c.flag ? "warning" : undefined },
                      flag: { v: c.flag ? 1 : 0, label: c.flag ? (c.diff < 0 ? "Logged less" : "Logged more") : "OK", badge: true, tone: c.flag ? "warning" : "good" },
                    }))}
                  />
                ) : (
                  <Empty title="No Asana work or User Input entries to compare" />
                )}
              </CardBody>
            </Card>
          )}

          {!empty && (
            <Card className="mb-4">
              <CardHeader title="Turnaround" subtitle="Days from Asana's Task Assigned Date to completion (0 = same day), for subtasks completed in the period" />
              <CardBody>
                {tat.length ? (
                  <DataTable
                    filename="analyst-turnaround"
                    pageSize={15}
                    columns={[
                      { key: "name", header: "Analyst" },
                      { key: "stage", header: "Stage" },
                      { key: "n", header: "WTGs", align: "right" },
                      { key: "median", header: "Median days", align: "right" },
                      { key: "same", header: "Same day", align: "right" },
                    ]}
                    rows={tat.map((t) => ({
                      name: person(t.analyst),
                      stage: STAGE_LABEL[t.stage],
                      n: t.n,
                      median: { v: t.medianDays, label: fmtNum(t.medianDays, 1), tone: t.medianDays > 2 ? "warning" : undefined },
                      same: { v: t.sameDayPct, label: fmtPct(t.sameDayPct) },
                    }))}
                  />
                ) : (
                  <Empty title="No completed subtasks with an assigned date" />
                )}
              </CardBody>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
