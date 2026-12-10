import { loadPage } from "@/lib/page";
import { FilterBar } from "@/components/filter-bar";
import { Card, CardBody, CardHeader, Empty, KpiCard, PageHeader } from "@/components/ui";
import { DataTable } from "@/components/data-table";
import { ColumnChart } from "@/components/charts";
import { requirePageAccess } from "@/lib/page-guard";
import { analystData } from "@/lib/domain/analysts";
import { analystMatcher, checkAgainstUserInput, completions, completionsByDay, STAGE_LABEL, STAGES, turnaround, workload, workloadLines, type Analyst } from "@/lib/analysts";
import { diffDays, eachDay, fmtDate, fmtRange } from "@/lib/domain/dates";
import { teamLabel } from "@/lib/teams";
import { fmtNum, fmtPct, qs, type SP } from "@/lib/view";

export const dynamic = "force-dynamic";

const STAGE_COLOR = { prescreen: "var(--s1)", analysis: "var(--s2)", fqc: "var(--s3)" } as const;

export default async function Analysts({ searchParams }: { searchParams: Promise<SP> }) {
  const denied = await requirePageAccess("analysts");
  if (denied) return denied;
  const [{ ds, sp, v, barProps }, { rows, trackedFrom, readAt }] = await Promise.all([loadPage(searchParams), analystData()]);
  const scope = { section: v.section, employee: v.employee };
  const who = analystMatcher(ds.employees);
  const today = ds.today;

  // Asana completions are complete only from the first read: never compare earlier days
  const from = trackedFrom && v.from < trackedFrom ? trackedFrom : v.from;
  const to = v.to > today ? today : v.to;
  const period = { from, to };
  const clipped = from !== v.from;
  const empty = from > to;

  const load = workload(rows, who, today, scope);
  const lines = workloadLines(load.people, today);
  const done = empty ? [] : completions(rows, who, period, scope);
  const byDay = empty ? new Map() : completionsByDay(rows, who, period, scope);
  const check = empty ? [] : checkAgainstUserInput(rows, who, ds.submissions, period, scope);
  const tat = empty ? [] : turnaround(rows, who, period, scope);

  const openTotal = load.people.reduce((n, w) => n + w.open, 0);
  const inProgress = load.people.reduce((n, w) => n + w.inProgress, 0);
  const overdue = load.people.reduce((n, w) => n + w.overdue, 0);
  const unassigned = STAGES.reduce((n, s) => n + load.unassigned[s], 0);
  const doneTotal = done.reduce((n, c) => n + c.total, 0);
  const flagged = check.filter((c) => c.flag);
  const allDays = empty ? [] : [...eachDay(from, to)];

  const person = (a: Analyst) => ({ v: a.name, href: a.employee ? `/employees/${encodeURIComponent(a.employee.key)}${qs(sp, { employee: null })}` : undefined });
  const team = (a: Analyst) => (a.employee ? teamLabel(a.employee.section) : "Not on the roster");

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
          <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Assigned now" value={fmtNum(openTotal)} sub={STAGES.map((s) => `${STAGE_LABEL[s]} ${load.people.reduce((n, w) => n + w.byStage[s], 0)}`).join(" · ")} formula="Open Prescreen / Analysis / FQC subtasks that have an assignee in Asana." />
            <KpiCard label="In progress" value={fmtNum(inProgress)} sub={`${load.people.length} analysts with work`} />
            <KpiCard label="Past customer date" value={fmtNum(overdue)} tone={overdue ? "warning" : "default"} sub="assigned, not done" formula="Assigned subtasks whose due date (the customer's expected delivery date) has passed." />
            <KpiCard label="Ready, unassigned" value={fmtNum(unassigned)} tone={unassigned ? "warning" : "default"} sub={STAGES.map((s) => `${STAGE_LABEL[s]} ${load.unassigned[s]}`).join(" · ")} formula="Subtasks in a stage board's Active section with no assignee (the Accurance vendor's work left out)." />
            <KpiCard label="Completed in period" value={fmtNum(doneTotal)} sub={empty ? "no Asana data for these days" : fmtRange(from, to)} formula="Subtasks completed in Asana in the period, credited to their assignee." />
            <KpiCard label="Gaps vs User Input" value={fmtNum(flagged.length)} tone={flagged.length ? "warning" : "default"} sub="person × work type" href="#check" formula="Asana completions vs quantity logged in User Input, per person and work type; a gap is ≥ 2 WTGs and ≥ 20 %." />
          </div>
          {clipped && (
            <p className="mb-4 rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-[13px] text-ink-2">
              Asana completions are kept from {fmtDate(trackedFrom!, true)}, so the period figures below start there{empty ? ": nothing to show for the chosen dates" : ""}.
            </p>
          )}

          <Card className="mb-4">
            <CardHeader title="Live workload" subtitle="Open subtasks assigned right now, one row per person, stage and inspection type, so each status belongs to that work. The period filter does not apply; search narrows by name, stage or type." />
            <CardBody>
              {load.people.length ? (
                <DataTable
                  filename="analyst-workload"
                  pageSize={30}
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
                  rows={lines.map((l) => {
                    const age = l.oldestAssigned ? diffDays(l.oldestAssigned, today) : null;
                    return {
                      name: person(l.analyst),
                      stage: STAGE_LABEL[l.stage],
                      type: l.inspectionType,
                      open: { v: l.open, label: String(l.open), badge: true, tone: l.open >= 15 ? "warning" : "muted" },
                      prog: l.inProgress,
                      prio: l.priority,
                      ns: l.notStarted,
                      hold: { v: l.onHold, tone: l.onHold ? "warning" : undefined },
                      qi: { v: l.qi, tone: l.qi ? "warning" : undefined },
                      other: l.other,
                      overdue: { v: l.overdue, tone: l.overdue ? "critical" : undefined },
                      age: { v: age, label: age == null ? "—" : age === 0 ? "today" : `${age} d (${fmtDate(l.oldestAssigned!)})`, tone: age != null && age > 3 ? "warning" : undefined },
                      total: l.personOpen,
                    };
                  })}
                />
              ) : (
                <Empty title="Nobody in this filter has open Asana work" />
              )}
            </CardBody>
          </Card>

          {!empty && (
            <div className="mb-4 grid gap-4 xl:grid-cols-2">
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
            <Card className="mb-4" id="check">
              <CardHeader
                title="Asana vs User Input"
                subtitle="What each person completed in Asana next to what they logged in the User Input sheet, per work type. Internal and ZDT Prescreen + Analysis count once per WTG. Gaps of at least 2 WTGs and 20 % are flagged."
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
