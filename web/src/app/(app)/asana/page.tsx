import Link from "next/link";
import { AlertTriangle, ExternalLink, X } from "lucide-react";
import { todayIST } from "@/lib/config";
import { ANALYSIS_SECTION, explore, FILTER_FIELDS, NOT_SET, type Count, type ExplorerFilters, type FilterKey } from "@/lib/domain/asana-explorer";
import { BOARDS, COUNTED_STATUSES, splitWtg } from "@/lib/asana/boards";
import { TRACKER } from "@/lib/pipeline";
import { fmtDate } from "@/lib/domain/dates";
import type { SP } from "@/lib/view";
import { Card, CardBody, CardHeader, Empty, KpiCard, PageHeader } from "@/components/ui";
import { DataTable } from "@/components/data-table";
import { AutoSubmitForm } from "@/components/auto-submit";
import { MultiSelect } from "@/components/multi-select";
import { requirePageAccess } from "@/lib/page-guard";

export const dynamic = "force-dynamic";

const LABEL: Record<FilterKey, string> = {
  board: "Board",
  section: "Section",
  tracker: "Tracker",
  stage: "Stage",
  type: "Inspection type",
  client: "Client",
  region: "Region",
  country: "Country",
  team: "Analysis team",
  status: "Status",
  hold: "Hold reason",
};
const DEFAULT_BOARD = "pipeline";
const ALL_BOARDS = "all";
const BOARD_LABEL = Object.fromEntries(BOARDS.map((b) => [b.id, b.label]));
const BOARD_PROJECT = Object.fromEntries(BOARDS.map((b) => [b.id, b.project]));
const trackerLabel = (t: string) => TRACKER.get(t)?.label ?? t;
const stageLabel = (t: string | null, s: string | null) => (!t || !s ? "—" : s.startsWith("_") ? "Not counted" : `${trackerLabel(t)} · ${TRACKER.get(t)?.stages.find((x) => x.id === s)?.label ?? s}`);
const show = (k: FilterKey, v: string) => (k === "board" ? (BOARD_LABEL[v] ?? v) : k === "tracker" ? trackerLabel(v) : k === "stage" ? (v === "_raised" ? "not in active work" : v.replace(/_/g, " ")) : v);

export default async function AsanaExplorer({ searchParams }: { searchParams: Promise<SP> }) {
  const denied = await requirePageAccess("asana");
  if (denied) return denied;
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const raisedParam = one("raised");
  const f: ExplorerFilters = { overdue: one("overdue") === "1", inWork: one("inwork") === "1", q: one("q"), site: one("site"), raised: raisedParam === "include" || raisedParam === "only" ? raisedParam : "exclude" };
  const many = (k: string) => {
    const v = ([] as (string | undefined)[]).concat(sp[k]).filter((x): x is string => Boolean(x));
    return v.length ? [...new Set(v)] : undefined;
  };
  // Every filter takes several values (a dropdown of checkboxes).
  for (const k of Object.keys(FILTER_FIELDS) as FilterKey[]) f[k] = many(k);
  // Board: the Wind Analysis Pipeline unless another board, a tracker (whose tasks may live on
  // another board) or every board (board=all) is asked for.
  const boardAll = f.board?.includes(ALL_BOARDS) ?? false;
  if (boardAll) f.board = undefined;
  const boardDefault = !boardAll && !f.board && !f.tracker;
  if (boardDefault) f.board = [DEFAULT_BOARD];
  const today = todayIST();
  const x = await explore(f, today);

  const href = (over: Partial<Record<string, string | string[] | undefined>>) => {
    const p = new URLSearchParams();
    // the default board stays out of the URL; no board at all is written as board=all
    const board = "board" in over ? ([] as (string | undefined)[]).concat(over.board).filter(Boolean).length ? over.board : ALL_BOARDS : boardDefault ? undefined : boardAll ? ALL_BOARDS : f.board;
    for (const [k, v] of Object.entries({ ...Object.fromEntries((Object.keys(FILTER_FIELDS) as FilterKey[]).map((k) => [k, f[k]])), overdue: f.overdue ? "1" : undefined, inwork: f.inWork ? "1" : undefined, raised: f.raised === "exclude" ? undefined : f.raised, q: f.q, site: f.site, ...over, board }))
      for (const one of ([] as (string | undefined)[]).concat(v)) if (one) p.append(k, one);
    const s = p.toString();
    return `/asana${s ? `?${s}` : ""}`;
  };
  const active = (Object.keys(FILTER_FIELDS) as FilterKey[]).filter((k) => f[k]?.length);
  const statusLabel = (v: string) => (v === "Quality Issue RESOLVED" ? "QI Resolved" : v);
  const isCounted = (v: string) => v === NOT_SET || (COUNTED_STATUSES as readonly string[]).includes(v);
  const statusOptions = [...x.options.status, ...(f.status ?? []).filter((v) => !x.options.status.some((o) => o.key === v)).map((key) => ({ key, n: 0 }))]
    .sort((a, b) => Number(!isCounted(a.key)) - Number(!isCounted(b.key)))
    .map((o) => ({ value: o.key, label: `${statusLabel(o.key)} (${o.n.toLocaleString("en-IN")})`, group: isCounted(o.key) ? "Active work (counted)" : "Not in active work" }));

  // Shows every value; past about 10 rows the list scrolls inside the card.
  const Breakdown = ({ title, k, items, max = 10, note, also }: { title: string; k: FilterKey; items: Count[]; max?: number; note?: string; also?: Partial<Record<string, string[]>> }) => {
    const peak = Math.max(1, ...items.map((i) => i.n));
    const scrolls = items.length > max;
    return (
      <Card>
        <CardHeader title={title} subtitle={`${note ? `${note} · ` : ""}${scrolls ? `Click a row to filter · ${items.length} values, scroll the list` : "Click a row to filter"}`} />
        <CardBody>
          {items.length === 0 ? (
            <p className="text-[13px] text-muted">—</p>
          ) : (
            <ul className={`flex flex-col gap-1.5 ${scrolls ? "max-h-[22rem] overflow-y-auto overscroll-contain pr-1.5 [scrollbar-width:thin]" : ""}`} tabIndex={scrolls ? 0 : undefined} aria-label={scrolls ? `${title}, ${items.length} values, scrollable` : undefined}>
              {items.map((i) => (
                <li key={i.key}>
                  <Link href={href({ [k]: i.key, ...also })} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-md px-1 py-0.5 hover:bg-surface-2" title={`Filter ${LABEL[k]} = ${show(k, i.key)}`}>
                    <span className="truncate text-[12.5px] text-ink group-hover:text-accent">{show(k, i.key)}</span>
                    <span className="tnum text-[12.5px] font-semibold text-ink">{i.n.toLocaleString("en-IN")}</span>
                    <span className="col-span-2 block h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <span className="block h-full rounded-full bg-[var(--s1)]" style={{ width: `${(i.n / peak) * 100}%` }} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    );
  };

  return (
    <div className="fade-in">
      <PageHeader
        title="Asana explorer"
        subtitle={x.syncedAt ? `Open tasks of the Wind Analysis Pipeline, Quality Issues, Holding Queues and Critical Damages boards · read ${new Date(x.syncedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}` : "Open Asana tasks with every field to filter on"}
      />
      {!x.any ? (
        <Empty title="No Asana tasks read yet">They appear after the next sync that reads Asana (Data Sources → Sync now; needs ASANA_TOKEN in Vercel).</Empty>
      ) : (
        <>
          <Card className="mb-4">
            <CardBody>
              <AutoSubmitForm action="/asana" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
                {f.site && <input type="hidden" name="site" value={f.site} />}
                {(Object.keys(FILTER_FIELDS) as FilterKey[]).map((k) => (
                  <div key={k} className="min-w-0">
                    <label htmlFor={`f-${k}`} className="mb-0.5 block text-[11.5px] font-medium text-ink-2">
                      {LABEL[k]}
                    </label>
                    <MultiSelect
                      key={`${k}=${(f[k] ?? []).join("|")}`}
                      id={`f-${k}`}
                      name={k}
                      options={k === "status" ? statusOptions : [...x.options[k], ...(f[k] ?? []).filter((v) => !x.options[k].some((o) => o.key === v)).map((key) => ({ key, n: 0 }))].map((o) => ({ value: o.key, label: `${show(k, o.key)} (${o.n.toLocaleString("en-IN")})` }))}
                      selected={f[k] ?? []}
                      allLabel={k === "board" ? "All boards" : "All"}
                      emptyValue={k === "board" ? ALL_BOARDS : undefined}
                    />
                  </div>
                ))}
                <div className="min-w-0">
                  <label htmlFor="f-raised" className="mb-0.5 block text-[11.5px] font-medium text-ink-2" title="Subtask Status other than Priority, In Progress or Not Started (On Hold, Quality Issue, QI Resolved, Review Completed, Complete)">Not in active work</label>
                  <select key={`raised=${f.raised}`} id="f-raised" name="raised" defaultValue={f.raised === "exclude" ? "" : f.raised} className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] text-ink">
                    <option value="">Not counted</option>
                    <option value="include">Counted too</option>
                    <option value="only">Only these</option>
                  </select>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <label htmlFor="f-q" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">Search site, WTG, client, task</label>
                  <input key={`q=${f.q ?? ""}`} id="f-q" name="q" type="search" defaultValue={f.q ?? ""} placeholder="e.g. Amadeus or B04" className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] text-ink" />
                </div>
                <label className="flex items-end gap-2 pb-2 text-[13px] text-ink">
                  <input key={`overdue=${f.overdue}`} type="checkbox" name="overdue" value="1" defaultChecked={f.overdue} className="h-4 w-4 accent-[var(--accent)]" /> Past customer delivery date
                </label>
                <label className="flex items-end gap-2 pb-2 text-[13px] text-ink">
                  <input key={`inwork=${f.inWork}`} type="checkbox" name="inwork" value="1" defaultChecked={f.inWork} className="h-4 w-4 accent-[var(--accent)]" /> Only Prescreen, Analysis, FQC
                </label>
                <div className="flex items-end gap-2">
                  <button className="h-9 rounded-lg bg-accent px-3 text-[13px] font-medium text-accent-ink">Apply</button>
                  <Link href="/asana" title="Back to the default view: open tasks of the Wind Analysis Pipeline" className="flex h-9 items-center rounded-lg border border-line-strong px-3 text-[13px] text-ink hover:bg-surface-2">Clear all</Link>
                </div>
                <div className="flex items-end sm:col-span-2">
                  <Link
                    href={href({ overdue: "1", inwork: "1", section: undefined })}
                    aria-pressed={Boolean(f.overdue && f.inWork)}
                    className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium ${f.overdue && f.inWork ? "border-warning bg-warning/15 text-ink" : "border-warning/60 text-ink hover:bg-warning/10"}`}
                    title="Open tasks past the customer delivery date that the team is working on (Prescreen, Analysis, FQC). Keeps your other filters."
                  >
                    <AlertTriangle size={14} className="text-warning" aria-hidden /> Late in Prescreen · Analysis · FQC
                    <span className="tnum ml-0.5 rounded-md bg-warning/20 px-1.5 text-[12px]">{x.lateInWork.toLocaleString("en-IN")}</span>
                  </Link>
                </div>
              </AutoSubmitForm>
              {(active.length > 0 || f.overdue || f.inWork || f.raised !== "exclude" || f.q || f.site) && (
                <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Active filters">
                  {active.flatMap((k) =>
                    f[k]!.map((v) => (
                      <li key={`${k}=${v}`}>
                        <Link href={href({ [k]: f[k]!.filter((x) => x !== v) })} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent hover:opacity-80">
                          {LABEL[k]}: {k === "status" ? statusLabel(v) : show(k, v)}
                          {k === "board" && boardDefault && " (default)"} <X size={12} aria-label="remove" />
                        </Link>
                      </li>
                    )),
                  )}
                  {f.overdue && (
                    <li>
                      <Link href={href({ overdue: undefined })} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">Past delivery date <X size={12} aria-label="remove" /></Link>
                    </li>
                  )}
                  {f.inWork && (
                    <li>
                      <Link href={href({ inwork: undefined })} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">Prescreen · Analysis · FQC only <X size={12} aria-label="remove" /></Link>
                    </li>
                  )}
                  {f.raised !== "exclude" && (
                    <li>
                      <Link href={href({ raised: undefined })} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">{f.raised === "only" ? "Only tasks not in active work" : "Tasks not in active work counted"} <X size={12} aria-label="remove" /></Link>
                    </li>
                  )}
                  {f.site && (
                    <li>
                      <Link href={href({ site: undefined })} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">Site: {f.site} <X size={12} aria-label="remove" /></Link>
                    </li>
                  )}
                  {f.q && (
                    <li>
                      <Link href={href({ q: undefined })} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">“{f.q}” <X size={12} aria-label="remove" /></Link>
                    </li>
                  )}
                </ul>
              )}
            </CardBody>
          </Card>

          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <KpiCard label="Open tasks" value={x.total.toLocaleString("en-IN")} sub="matching the filters" />
            <KpiCard label="Past delivery date" value={x.overdue.toLocaleString("en-IN")} tone={x.overdue ? "warning" : "default"} sub="Customer Expected Delivery Date before today" href={href({ overdue: "1" })} />
            <KpiCard
              label="Not in active work"
              value={x.raised.reduce((a, c) => a + c.n, 0).toLocaleString("en-IN")}
              sub={x.raised.length ? x.raised.map((c) => `${c.key === "Quality Issue RESOLVED" ? "QI Resolved" : c.key} ${c.n.toLocaleString("en-IN")}`).join(" · ") : "none"}
              href={href({ raised: "only", status: undefined })}
              formula={f.raised === "exclude" ? "Tasks in Prescreen, Analysis or FQC whose Subtask Status is not Priority, In Progress or Not Started (On Hold, Quality Issue, QI Resolved, Review Completed, Complete). They are with Ops / Engineering or not being worked, so they are not counted here or on the Dashboard. Click to see them." : "Tasks in Prescreen, Analysis or FQC whose Subtask Status is not Priority, In Progress or Not Started."}
            />
            <KpiCard label="Quality issues" value={x.inQi.toLocaleString("en-IN")} sub="open on the Quality Issues board" href={href({ board: "qi" })} />
          </div>

          <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Breakdown title="By section" k="section" items={x.by.section} />
            <Breakdown title="By client" k="client" items={x.by.client} />
            <Breakdown title="By region" k="region" items={x.by.region} />
            <Breakdown title="By inspection type" k="type" items={x.by.type} />
            <Breakdown title="By analysis team" k="team" items={x.by.team} note="Tasks in Analysis only" also={{ section: [ANALYSIS_SECTION] }} />
            <Breakdown title="By hold reason" k="hold" items={x.by.hold} />
          </div>

          <Card>
            <CardHeader title={`Tasks (${x.total.toLocaleString("en-IN")})`} subtitle="Search, sort and download as CSV · the task name opens it in Asana · Open WTG opens it in Zeitview Insights" />
            <DataTable
              filename="asana-tasks"
              pageSize={25}
              initialSort={{ key: "due", desc: false }}
              columns={[
                { key: "task", header: "Task" },
                { key: "site", header: "Site" },
                { key: "wtg", header: "WTG ID" },
                { key: "serial", header: "Serial #", hideOnMobile: true },
                { key: "insights", header: "Insights" },
                { key: "board", header: "Board", hideOnMobile: true },
                { key: "section", header: "Section" },
                { key: "counted", header: "Counted as", hideOnMobile: true },
                { key: "client", header: "Client" },
                { key: "region", header: "Region", hideOnMobile: true },
                { key: "type", header: "Inspection", hideOnMobile: true },
                { key: "team", header: "Team", hideOnMobile: true },
                { key: "status", header: "Status", hideOnMobile: true },
                { key: "due", header: "Delivery date" },
              ]}
              rows={x.rows.map((r) => ({
                task: { v: r.name, label: r.name, href: `https://app.asana.com/0/${BOARD_PROJECT[r.board]}/${r.gid}` },
                site: r.site ?? "—",
                wtg: splitWtg(r.wtg).id ?? "—",
                serial: splitWtg(r.wtg).serial ?? "—",
                insights: r.insightsUrl ? { v: r.insightsUrl, label: "Open\u00a0WTG\u00a0↗", href: r.insightsUrl, tone: "good" } : { v: null, label: "—" },
                board: BOARD_LABEL[r.board] ?? r.board,
                section: r.section,
                counted: stageLabel(r.tracker, r.stage),
                client: r.client ?? NOT_SET,
                region: r.region ?? "—",
                type: r.inspectionType ?? "—",
                team: r.analysisTeam ?? "—",
                status: r.holdReason ? `${r.status ?? ""} · ${r.holdReason}` : (r.status ?? "—"),
                due: { v: r.dueOn ?? "9999-12-31", label: r.dueOn ? fmtDate(r.dueOn, true) : "—", tone: r.dueOn && r.dueOn < today ? "critical" : undefined },
              }))}
            />
            <p className="flex items-center gap-1 px-5 pb-4 text-[12px] text-muted">
              <ExternalLink size={12} aria-hidden /> Task names open in Asana.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
