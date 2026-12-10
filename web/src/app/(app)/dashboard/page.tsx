import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { AlertTriangle, CalendarClock, Flag, Trophy } from "lucide-react";
import { currentUser } from "@/auth";
import { getDb, schema } from "@/lib/db";
import { loadPage } from "@/lib/page";
import { addDays, fmtDate, fmtRange, PRESET_LABELS } from "@/lib/domain/dates";
import { attentionItems, delta, outputTrend, pipelineTrend } from "@/lib/domain/dashboard";
import { exploreRows } from "@/lib/domain/asana-explorer";
import { ColumnChart, LineTrend } from "@/components/charts";
import { comparisonPeriod, dayStatus, deliverySummary, headcount, latestOutputDay, outputSeries, outputSummary, previousWorkingDay, submissionsInScope, teamPerformance, teamTotals, upcomingLeave, type Grain } from "@/lib/domain/metrics";
import { asanaPanelsView, pipelineView, prioritySites } from "@/lib/domain/pipeline";
import { defectsView } from "@/lib/domain/defects";
import { DefectsCard } from "@/components/defects-card";
import { canApproveFor, getDataMode, whoAmI } from "@/lib/entry/store";
import { FAMILIES } from "@/lib/processes";
import { isDone } from "@/lib/pipeline";
import { atRisk } from "@/lib/priority";
import { teamOf, teamTree } from "@/lib/teams";
import { FAMILY_COLOR, fmtNum, fmtPct, qs, type SP } from "@/lib/view";
import { FilterBar } from "@/components/filter-bar";
import { QuickLinks } from "@/components/quick-links";
import { getPageAccess } from "@/lib/domain/page-access";
import { canOpenHref, openHrefs } from "@/lib/page-access";
import { Badge, Card, CardBody, CardHeader, Empty } from "@/components/ui";
import { SegmentedBar } from "@/components/segmented";
import { AutoRefresh } from "@/components/auto-refresh";
import { AttentionStrip, HeroStat, SectionTitle, TrackerCard, Turbines } from "@/components/dashboard";

export const dynamic = "force-dynamic";

const GROUPS = ["External Blade", "Internal Blade", "Zero Down Time", "Uploads"] as const;

export default async function Dashboard({ searchParams }: { searchParams: Promise<SP> }) {
  // One filter bar drives every card: period (preset or range), team and person.
  const [{ ds, sp, v, filter, barProps }, user, mode] = await Promise.all([loadPage(searchParams, "this_month"), currentUser(), getDataMode()]);
  const today = ds.today;
  const period = { from: v.from, to: v.to };
  const scope = { section: v.section, employee: v.employee };
  const periodLabel = v.preset === "custom" ? fmtRange(v.from, v.to) : PRESET_LABELS[v.preset].toLowerCase();
  // "today" cards follow a single-day period (today / yesterday / one custom day)
  const day = v.from === v.to ? v.to : today;
  const personName = v.employee ? ds.emp.get(v.employee)?.name : undefined;
  const db = await getDb();
  const [pipeline, panels, defects, sites, openAlerts, asanaTasks] = await Promise.all([
    pipelineView(today, 60),
    asanaPanelsView(today),
    defectsView(period, personName),
    prioritySites(),
    db.select().from(schema.alerts).where(isNull(schema.alerts.resolvedAt)),
    db.select().from(schema.asanaTasks),
  ]);
  const SEV: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  openAlerts.sort((a, b) => (SEV[a.severity] ?? 3) - (SEV[b.severity] ?? 3) || b.date.localeCompare(a.date));

  // pending approvals in my scope (in-app entry only)
  let pending = 0;
  if (mode === "app" && user.role !== "viewer") {
    const me = await whoAmI(user);
    const [lv, ot] = await Promise.all([
      db.select({ k: schema.leaveRequests.employeeKey }).from(schema.leaveRequests).where(eq(schema.leaveRequests.approvalStatus, "Pending")),
      db.select({ k: schema.overtimeEntries.employeeKey }).from(schema.overtimeEntries).where(and(eq(schema.overtimeEntries.status, "Pending"))),
    ]);
    pending = [...lv, ...ot].filter((r) => r.k && canApproveFor(me, ds.emp.get(r.k))).length;
  }

  // people
  const hc = headcount(ds, day, scope);
  const status = dayStatus(ds, day, scope);
  const onLeave = status.filter((r) => r.status === "leave" || r.status === "half_leave");
  const absent = status.filter((r) => r.status === "absent");
  const upcoming = upcomingLeave(ds, scope, 7);

  // output: latest reported day, per process (never added across processes)
  const outDay = v.from === v.to ? v.to : latestOutputDay(ds);
  const dayOut = outputSummary(ds, { from: outDay, to: outDay, ...scope });
  const peopleOn = new Map<string, number>();
  for (const s of submissionsInScope(ds, { from: outDay, to: outDay, ...scope })) for (const p of Object.keys(s.entries)) peopleOn.set(p, (peopleOn.get(p) ?? 0) + 1);
  const processes = Object.entries(dayOut.byProcess)
    .map(([col, qty]) => ({ info: ds.processes.get(col)!, qty, people: peopleOn.get(col) ?? 0 }))
    .sort((a, b) => FAMILIES.indexOf(a.info.family) - FAMILIES.indexOf(b.info.family) || b.qty - a.qty);

  // performance for the selected period
  const totals = teamTotals(ds, filter);
  // with a team selected, show its sub-teams; otherwise the teams
  const tree = teamTree(ds.employees.filter((e) => e.isActive));
  const teamRows = v.section
    ? (tree.find((g) => g.team === v.section)?.subTeams ?? [v.section]).map((st) => ({ team: st, t: teamTotals(ds, { ...filter, section: st }) }))
    : tree.map((g) => ({ team: g.team, t: teamTotals(ds, { ...filter, section: g.team }) }));
  const teams = teamRows;
  const top = teamPerformance(ds, filter).filter((p) => p.rank != null).slice(0, 5);
  const streams = deliverySummary(ds, period);

  const openSites = sites.filter((s) => !isDone(s.status));

  // ---- comparisons on the hero stats: the previous working day, or the same dates last month
  const prevDay = previousWorkingDay(ds, day);
  const hcPrev = headcount(ds, prevDay, scope);
  const vsDay = fmtDate(prevDay);
  const cmp = comparisonPeriod(ds, period);
  const totalsPrev = teamTotals(ds, { ...filter, ...cmp });
  const prevOutDay = previousWorkingDay(ds, outDay);
  const dayOutPrev = outputSummary(ds, { from: prevOutDay, to: prevOutDay, ...scope });

  // links only to pages this user may open (Settings → Page access)
  const access = await getPageAccess();
  const link = (href: string) => (canOpenHref(access, user.role, href) ? href : undefined);

  // ---- needs attention (the Asana numbers are the explorer's own filters, so the links show the same count)
  const lateInWork = exploreRows(asanaTasks, { board: ["pipeline"], overdue: true, inWork: true }, today).total;
  const waitingRows = exploreRows(asanaTasks, { board: ["pipeline"], inWork: true, raised: "only" }, today).rows;
  const waiting = [...waitingRows.reduce((m, r) => m.set(r.status ?? "(not set)", (m.get(r.status ?? "(not set)") ?? 0) + 1), new Map<string, number>())].map(([key, n]) => ({ key, n }));
  const crit = panels.find((p) => p.tracker.id === "critical");
  const lastWorkDay = previousWorkingDay(ds, today);
  const attention = attentionItems({
    lateInWork,
    waiting,
    critical: crit?.asOf ? crit.total : null,
    sitesLate: openSites.filter((s) => s.etd && s.etd < today).length,
    sitesSoon: openSites.filter((s) => s.etd && s.etd >= today && s.etd <= addDays(today, 2)).length,
    sitesAtRisk: openSites.filter((s) => atRisk(s)).length,
    criticalAlerts: openAlerts.filter((a) => a.severity === "critical").length,
    approvals: mode === "app" && user.role !== "viewer" ? pending : null,
    notLogged: { n: headcount(ds, lastWorkDay, scope).noOutputLogged, date: lastWorkDay },
  }).map((it) => ({ ...it, href: link(it.href) ?? "" }));

  // ---- trends: the selected period (a single day shows the 14 days up to it)
  // up to the latest day whose output is in (today joins once most people have logged)
  const lastOut = latestOutputDay(ds);
  const trendTo = v.to < lastOut ? v.to : lastOut;
  const trendFrom = v.from === v.to || v.from > trendTo ? addDays(trendTo, -13) : v.from;
  const spanDays = Math.round((Date.parse(trendTo) - Date.parse(trendFrom)) / 86_400_000) + 1;
  const grain: Grain = spanDays > 120 ? "month" : spanDays > 45 ? "week" : "day";
  const outTrend = outputTrend(outputSeries(ds, { ...filter, from: trendFrom, to: trendTo }, grain), FAMILY_COLOR, (b) => (grain === "month" ? new Date(`${b}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", month: "short", year: "2-digit" }) : grain === "week" ? `w/c ${fmtDate(b)}` : fmtDate(b)));
  const pipeTrend = pipelineTrend(pipeline, today, 30);
  const trendLabel = grain === "day" ? "per day" : grain === "week" ? "per week" : "per month";
  const lastCount = pipeline.filter((p) => p.updatedAt || p.asOf).sort((a, b) => (b.asOf ?? "").localeCompare(a.asOf ?? ""))[0];
  const now = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="fade-in">
      {/* ---------------- hero ---------------- */}
      <section className="wind-hero relative overflow-hidden rounded-3xl border border-white/10 px-5 py-6 text-white md:px-8 md:py-8" aria-labelledby="dash-title">
        <Turbines className="pointer-events-none absolute top-14 right-[-20px] hidden sm:block h-[130px] w-[270px] text-white/40 sm:right-[-10px] md:top-12 md:h-[170px] md:w-[360px] md:text-white/55" />
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold tracking-[0.14em] text-white/85 uppercase backdrop-blur-sm"><span className="h-1.5 w-1.5 rounded-full bg-[#a99fff] shadow-[0_0_8px_#a99fff]" aria-hidden />Wind Analytics · Command Center</p>
            <h1 id="dash-title" className="mt-3 bg-gradient-to-r from-white via-white to-[#cfc8ff] bg-clip-text text-[28px] font-bold tracking-[-0.025em] text-transparent md:text-[34px]">
              {now}
            </h1>
            <p className="mt-1 text-[13px] text-white/80">
              {mode === "app" ? "Live from in-app entries" : "Synced from the Google Sheets"}
              {lastCount?.asOf ? ` · pipeline counted ${fmtDate(lastCount.asOf)}${lastCount.updatedBy ? ` by ${ds.emp.get(lastCount.updatedBy)?.name ?? lastCount.updatedBy.split("@")[0]}` : ""}` : ""}
            </p>
          </div>
          <AutoRefresh seconds={60} />
        </div>
        <div className="relative mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <HeroStat label={day === today ? "Present today" : `Present ${fmtDate(day)}`} value={fmtNum(hc.present, 1)} sub={`of ${hc.active} · ${hc.wfh} WFH`} href={link(`/attendance${qs(sp)}`)} delta={delta(hc.present, hcPrev.present, { upIsGood: true, vs: vsDay })} />
          <HeroStat label="On leave" value={fmtNum(hc.onLeave)} sub={hc.unplannedLeave ? `${hc.unplannedLeave} unplanned` : "planned"} href={link(`/attendance${qs(sp)}`)} delta={delta(hc.onLeave, hcPrev.onLeave, { upIsGood: false, vs: vsDay })} />
          <HeroStat label="Absent (LoP)" value={fmtNum(hc.absent)} sub={day > today ? "planned" : hc.noOutputLogged ? `${hc.noOutputLogged} not logged yet` : "everyone logged"} delta={delta(hc.absent, hcPrev.absent, { upIsGood: false, vs: vsDay, digits: 0 })} />
          <HeroStat label="Productivity" value={fmtPct(totals.productivityPct)} sub={`${periodLabel} · ${fmtNum(totals.targetDays, 0)} target-days`} href={link(`/employees${qs(sp)}`)} delta={delta(totals.productivityPct, totalsPrev.productivityPct, { upIsGood: true, vs: fmtRange(cmp.from, cmp.to), pts: true, digits: 0 })} />
          <HeroStat label={`Output ${fmtDate(outDay)}`} value={fmtNum(dayOut.targetDays, 1)} sub={`target-days · ${dayOut.people} people`} href={link(`/output${qs(sp, { preset: "custom", from: outDay, to: outDay })}`)} delta={delta(dayOut.targetDays, dayOutPrev.targetDays, { upIsGood: true, vs: fmtDate(prevOutDay) })} />
          {mode === "app" && user.role !== "viewer" ? (
            <HeroStat label="Approvals" value={pending} sub="waiting for you" href={link("/approvals")} />
          ) : (
            <HeroStat label="Open alerts" value={openAlerts.length} sub={`${openAlerts.filter((a) => a.severity === "critical").length} critical`} href={link("/alerts")} />
          )}
        </div>
      </section>

      {/* ---------------- one filter bar for every card + one-click access ---------------- */}
      <div className="mt-5">
        <FilterBar {...barProps} />
        <QuickLinks query={qs(sp)} mode={mode} role={user.role} pages={openHrefs(access, user.role)} />
      </div>

      {/* ---------------- what to act on now ---------------- */}
      <AttentionStrip items={attention} />

      {/* ---------------- pipeline ---------------- */}
      <SectionTitle
        aside={<Link href="/data-sources#asana" className="text-accent hover:underline">Live from Asana</Link>}
      >
        Inventory pipeline
      </SectionTitle>
      {pipeline.every((p) => !p.asOf) ? (
        <Empty title="No pipeline counts yet">Counts are read from Asana on every sync (ASANA_TOKEN in Vercel).</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {GROUPS.flatMap((g) => pipeline.filter((p) => p.tracker.group === g)).map((v) => (
            <TrackerCard key={v.tracker.id} v={v} today={today} />
          ))}
        </div>
      )}

      {/* ---------------- quality & audit (Asana only) ---------------- */}
      <SectionTitle aside={<Link href="/data-sources#asana" className="text-accent hover:underline">From Asana</Link>}>Quality &amp; audit</SectionTitle>
      {panels.every((p) => !p.asOf) && !defects.syncedAt ? (
        <Empty title="Waiting for Asana">Critical damages and missed defects appear here after the first sync that reads Asana (ASANA_TOKEN in Vercel).</Empty>
      ) : (
        <div className="grid gap-3 xl:grid-cols-3">
          {panels
            .filter((v) => v.tracker.id === "critical")
            .map((v) => (
              <TrackerCard key={v.tracker.id} v={v} today={today} />
            ))}
          <DefectsCard range={period} analyst={personName} missed={defects.missed} accurance={defects.accurance} />
        </div>
      )}

      {/* ---------------- trends ---------------- */}
      <SectionTitle aside={<span className="text-muted">{fmtRange(trendFrom, trendTo)}</span>}>Trends</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="WTGs in the pipeline" subtitle="Last 30 days · Asana counts, carried forward" actions={<Link href="/asana" className="text-[12.5px] font-medium text-accent hover:underline">Explorer</Link>} />
          <CardBody>
            {pipeTrend.categories.length > 1 ? <LineTrend categories={pipeTrend.categories} series={pipeTrend.series} label="WTGs in the pipeline per day, by tracker" height={240} /> : <Empty title="Not enough Asana counts yet">The trend starts after two days of counts.</Empty>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Output" subtitle={`Target-days ${trendLabel}, by work category`} actions={<Link href={`/output${qs(sp)}`} className="text-[12.5px] font-medium text-accent hover:underline">Output</Link>} />
          <CardBody>
            {outTrend.output.length ? <ColumnChart categories={outTrend.categories} series={outTrend.output} label={`Target-days ${trendLabel}, by work category`} height={240} /> : <Empty title="No output logged in this period" />}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Productivity" subtitle={`Target-days ÷ present days, ${trendLabel}`} actions={<Link href={`/employees${qs(sp)}`} className="text-[12.5px] font-medium text-accent hover:underline">People</Link>} />
          <CardBody>
            {outTrend.productivity[0].data.some((x) => x != null) ? <LineTrend categories={outTrend.categories} series={outTrend.productivity} label={`Productivity ${trendLabel}`} height={240} refLine={{ value: 100, name: "Target" }} yMax={Math.max(110, Math.ceil((Math.max(...outTrend.productivity[0].data.map((x) => x ?? 0)) + 10) / 10) * 10)} area /> : <Empty title="No attendance in this period" />}
          </CardBody>
        </Card>
      </div>

      {/* ---------------- priority + today's work ---------------- */}
      <div className="mt-7 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader title={<span className="inline-flex items-center gap-2"><Flag size={16} className="text-accent" aria-hidden /> Priority sites</span>} subtitle={`${openSites.length} open · requested by Ops coordinators`} actions={<Link href="/priority" className="text-[12.5px] font-medium text-accent hover:underline">{user.role === "viewer" ? "All sites" : "Manage"}</Link>} />
          {openSites.length === 0 ? (
            <div className="p-4"><Empty title="No open priority sites" /></div>
          ) : (
            <ul className="divide-y divide-line">
              {openSites.slice(0, 7).map((s) => {
                const late = s.etd && s.etd < today;
                const soon = s.etd && !late && s.etd <= addDays(today, 2);
                return (
                  <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-5 py-3 transition-colors hover:bg-[color-mix(in_srgb,var(--accent)_4%,transparent)]">
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium text-ink">{s.site}</span>
                      <span className="block truncate text-[12px] text-ink-2">
                        {[s.customer, s.live.match === "ambiguous" ? null : `${s.live.wtgs} WTGs`, s.requestedBy && `for ${s.requestedBy}`, s.sla && `SLA ${s.sla}`].filter(Boolean).join(" · ")}
                      </span>
                      {s.live.match === "ambiguous" ? (
                        <span className="mt-1 block text-[11.5px] text-warning">Several Asana sites fit the name: pick one on Priority sites</span>
                      ) : s.live.match === "none" ? (
                        <span className="mt-1 block text-[11.5px] text-muted">No open WTGs in Asana</span>
                      ) : (
                        <span className="tnum mt-1 flex flex-wrap gap-x-3 text-[11.5px] text-muted">
                          <span>Prescreen {s.live.prescreen}</span>
                          <span>Analysis {s.live.analysis}</span>
                          <span>FQC {s.live.fqc}</span>
                          {s.live.qi > 0 && <span>QI {s.live.qi}</span>}
                        </span>
                      )}
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <Badge tone={/hold/i.test(s.status) ? "warning" : "neutral"}>{s.status || "Open"}</Badge>
                      {s.etd && <span className={`text-[11.5px] ${late ? "font-medium text-critical" : soon ? "font-medium text-warning" : "text-muted"}`}>{late ? "overdue · " : ""}ETD {fmtDate(s.etd)}</span>}
                      {s.forecast.finish && <span className={`text-[11.5px] ${s.forecast.state === "at_risk" ? "font-medium text-critical" : s.forecast.state === "on_track" ? "text-good" : "text-ink-2"}`} title={s.forecast.text}>est. {fmtDate(s.forecast.finish)}</span>}
                      {atRisk(s) && s.forecast.state === "stalled" && <span className="text-[11.5px] font-medium text-warning" title={s.forecast.text}>nothing finished lately</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader title="Work logged" subtitle={`${fmtDate(outDay, true)} · each process counted on its own`} actions={<Link href={`/output${qs(sp, { preset: "custom", from: outDay, to: outDay })}`} className="text-[12.5px] font-medium text-accent hover:underline">Log</Link>} />
          {processes.length === 0 ? (
            <div className="p-4"><Empty title={outDay > today ? "Nothing logged yet: this day is still ahead" : outDay === today ? "Nothing logged yet today" : "Nothing logged on this day"} /></div>
          ) : (
            <ul className="grid gap-2 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
              {processes.map(({ info, qty, people }) => (
                <li key={info.column} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: FAMILY_COLOR[info.family] }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-ink">{info.label}</span>
                    <span className="block text-[11.5px] text-muted">{info.family} · {people} {people === 1 ? "person" : "people"}</span>
                  </span>
                  <span className="tnum text-right text-[15px] font-semibold text-ink">{fmtNum(qty, 2)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* ---------------- people + performance ---------------- */}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title={day === today ? "Attendance today" : `Attendance ${fmtDate(day, true)}`} subtitle={`${hc.active} active people${v.section ? ` · ${v.section}` : ""}`} actions={<Link href={`/attendance${qs(sp)}`} className="text-[12.5px] font-medium text-accent hover:underline">Details</Link>} />
          <CardBody>
            <SegmentedBar
              label="Attendance today"
              parts={[
                { name: "Office", value: Math.max(0, hc.present - hc.wfh - hc.training), color: "var(--s1)" },
                { name: "WFH", value: hc.wfh, color: "var(--s3)" },
                { name: "Training", value: hc.training, color: "var(--s7)" },
                { name: "Leave", value: hc.onLeave, color: "var(--s2)" },
                { name: "Absent", value: hc.absent, color: "var(--critical)" },
              ]}
              format={(v) => fmtNum(v, 1)}
            />
            <h3 className="mt-4 mb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">On leave {day === today ? "today" : fmtDate(day)}</h3>
            {onLeave.length + absent.length === 0 ? (
              <p className="text-[13px] text-ink-2">Everyone is in.</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {[...onLeave, ...absent].map((r) => (
                  <li key={r.employee.key}>
                    <Badge tone={r.status === "absent" ? "critical" : r.unplanned ? "warning" : "neutral"}>
                      {r.employee.name} · {r.status === "absent" ? "LoP" : `${r.status === "half_leave" ? "½ " : ""}${r.leaveType ?? "leave"}`}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <h3 className="mt-4 mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase"><CalendarClock size={13} aria-hidden /> Next 7 days</h3>
            {upcoming.length === 0 ? (
              <p className="text-[13px] text-ink-2">No approved leave coming up.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[12.5px]">
                {upcoming.slice(0, 6).map((l) => (
                  <li key={l.workflowId} className="flex justify-between gap-2">
                    <span className="truncate text-ink">{ds.emp.get(l.employeeKey)?.name ?? l.employeeKey}</span>
                    <span className="tnum shrink-0 text-ink-2">{l.leaveType} · {fmtDate(l.startDate!)}{l.endDate && l.endDate !== l.startDate ? `–${fmtDate(l.endDate)}` : ""}</span>
                  </li>
                ))}
                {upcoming.length > 6 && <li className="text-muted">+{upcoming.length - 6} more</li>}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={v.section ? `Productivity · ${v.section}` : "Productivity by team"} subtitle={`${periodLabel} · target-days ÷ present days`} actions={<Link href={`/employees${qs(sp)}`} className="text-[12.5px] font-medium text-accent hover:underline">People</Link>} />
          <CardBody>
            <ul className="flex flex-col gap-3">
              {teams.map(({ team, t }) => {
                const pct = t.productivityPct;
                const w = pct == null ? 0 : Math.min(pct, 130) / 1.3;
                return (
                  <li key={team}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] text-ink">{team}</span>
                      <span className="tnum text-[13px] font-semibold text-ink">{fmtPct(pct)}</span>
                    </div>
                    <div className="relative mt-1 h-2 rounded-full bg-surface-2" title={`${team}: ${fmtPct(pct)} (${fmtNum(t.targetDays, 1)} target-days / ${fmtNum(t.presentDays, 1)} present days)`}>
                      <span className="brand-grad absolute inset-y-0 left-0 rounded-full" style={{ width: `${w}%` }} />
                      <span className="absolute -top-1 -bottom-1 w-[2px] bg-ink-2" style={{ left: `${100 / 1.3}%` }} aria-hidden />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-right text-[11.5px] text-muted">Marker = 100% of target</p>
            <h3 className="mt-4 mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase"><Trophy size={13} aria-hidden /> Top performers</h3>
            {top.length === 0 ? (
              <p className="text-[13px] text-ink-2">Nobody meets the ranking rule in this period.</p>
            ) : (
              <ol className="flex flex-col gap-1 text-[13px]">
                {top.map((p) => (
                  <li key={p.employee.key} className="flex items-center gap-2">
                    <span className="tnum w-5 text-muted">{p.rank}</span>
                    <Link href={`/employees/${encodeURIComponent(p.employee.key)}`} className="min-w-0 flex-1 truncate text-ink hover:text-accent hover:underline">{p.employee.name}</Link>
                    <span className="hidden truncate text-[11.5px] text-muted sm:inline">{teamOf(p.employee.section).subTeam}</span>
                    <span className="tnum font-semibold text-ink">{fmtPct(p.productivityPct)}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Deliveries & alerts" subtitle={`${periodLabel} · per stream`} actions={<Link href={`/output${qs(sp)}#deliveries`} className="text-[12.5px] font-medium text-accent hover:underline">Output</Link>} />
          <CardBody>
            <ul className="grid grid-cols-3 gap-2">
              {streams.map((st) => (
                <li key={st.stream} className="rounded-xl border border-line bg-surface-2 p-2.5">
                  <span className="block text-[11.5px] text-muted">{st.stream}</span>
                  <span className="tnum block text-[18px] font-semibold text-ink">{fmtNum(st.delivered)}</span>
                  <span className="block text-[11px] text-ink-2">delivered</span>
                  <span className="tnum mt-1 block text-[11.5px] text-ink-2">{fmtNum(st.inventory)} pending</span>
                </li>
              ))}
            </ul>
            <h3 className="mt-4 mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase"><AlertTriangle size={13} aria-hidden /> Alerts</h3>
            {openAlerts.length === 0 ? (
              <p className="text-[13px] text-ink-2">No open alerts.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {openAlerts.slice(0, 5).map((a) => (
                  <li key={a.key} className="flex items-start gap-2 text-[12.5px]">
                    <Badge tone={a.severity === "critical" ? "critical" : a.severity === "warning" ? "warning" : "neutral"}>{a.severity}</Badge>
                    <span className="min-w-0 text-ink">{a.title}</span>
                  </li>
                ))}
                {openAlerts.length > 5 && (
                  <li>
                    <Link href="/alerts" className="text-[12.5px] text-accent hover:underline">All {openAlerts.length} alerts</Link>
                  </li>
                )}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
