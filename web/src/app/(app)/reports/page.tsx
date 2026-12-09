import Link from "next/link";
import { AlertOctagon, AlertTriangle, CalendarDays, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileText, Info, Lightbulb, SlidersHorizontal, CalendarClock } from "lucide-react";
import { loadPage } from "@/lib/page";
import { FilterBar } from "@/components/filter-bar";
import { Badge, Card, CardBody, CardHeader, KpiCard, PageHeader, btn, cn } from "@/components/ui";
import { DataTable, type Cell, type Col } from "@/components/data-table";
import { BarRank, ColumnChart, LineTrend } from "@/components/charts";
import { REPORT_SECTIONS, reportRange, type InsightTone, type ReportChart, type ReportKind, type ReportTable } from "@/lib/domain/reports";
import { buildFullReport } from "@/lib/domain/report-full";
import { previousWorkingDay } from "@/lib/domain/metrics";
import { addDays, fmtDate, fmtRange, monthEnd, monthStart } from "@/lib/domain/dates";
import { qs, type SP } from "@/lib/view";
import { requirePageAccess } from "@/lib/page-guard";

export const dynamic = "force-dynamic";

const KINDS: [ReportKind, string, string, typeof CalendarDays][] = [
  ["daily", "Daily", "Attendance, leave, output, deliveries, tasks and issues for one day", CalendarDays],
  ["weekly", "Weekly", "Productivity, attendance trend, target achievement and workload for a Mon–Sun week", CalendarRange],
  ["monthly", "Monthly", "Ranking, output trends, attendance & leave by team, quality and tasks for a month", CalendarClock],
  ["custom", "Custom range", "Any date range from the filter bar", SlidersHorizontal],
];

const TONE: Record<InsightTone, { icon: typeof Info; cls: string; label: string; badge: "critical" | "warning" | "neutral" | "good" }> = {
  critical: { icon: AlertOctagon, cls: "border-[color-mix(in_srgb,var(--critical)_35%,transparent)] bg-critical-soft text-critical", label: "Critical", badge: "critical" },
  warning: { icon: AlertTriangle, cls: "border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-warning-soft text-[color-mix(in_srgb,var(--warning)_65%,var(--ink))]", label: "Warning", badge: "warning" },
  info: { icon: Info, cls: "border-line bg-surface-2 text-accent", label: "Info", badge: "neutral" },
  good: { icon: CheckCircle2, cls: "border-[color-mix(in_srgb,var(--good)_30%,transparent)] bg-good-soft text-good", label: "Good", badge: "good" },
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Anchor for the previous / next period of the same kind. */
function shift(kind: ReportKind, anchor: string, dir: -1 | 1) {
  if (kind === "daily") return addDays(anchor, dir);
  if (kind === "weekly") return addDays(anchor, 7 * dir);
  return dir < 0 ? addDays(monthStart(anchor), -1) : addDays(monthEnd(anchor), 1);
}

function Chart({ c }: { c: ReportChart }) {
  const label = `${c.title}${c.subtitle ? `, ${c.subtitle}` : ""}`;
  return (
    <Card>
      <CardHeader title={c.title} subtitle={c.subtitle} />
      <CardBody>
        {c.type === "bar" ? (
          <BarRank labels={c.categories} values={c.series[0].data.map((v) => v ?? 0)} color={c.series[0].color} label={label} valueSuffix={c.valueSuffix} refLine={c.refLine} />
        ) : c.type === "line" ? (
          <LineTrend categories={c.categories} series={c.series} label={label} refLine={c.refLine} area={c.series.length === 1} />
        ) : (
          <ColumnChart categories={c.categories} series={c.series} label={label} refLine={c.refLine} />
        )}
      </CardBody>
    </Card>
  );
}

function TableCard({ t, file }: { t: ReportTable; file: string }) {
  const cols: Col[] = t.columns.map((h, i) => ({
    key: `c${i}`,
    header: h,
    // right-align a column when every value in it is a number
    align: t.rows.length && t.rows.every((r) => r[i] == null || typeof r[i] === "number") ? "right" : "left",
  }));
  const rows = t.rows.map((r) => Object.fromEntries(r.map((v, i) => [`c${i}`, v as Cell])));
  return (
    <Card id={`t-${slug(t.title)}`} className="scroll-mt-24">
      <CardHeader title={t.title} subtitle={t.note} />
      <CardBody>
        <DataTable columns={cols} rows={rows} pageSize={25} searchable={t.rows.length > 8} filename={`${file}-${slug(t.title)}`} emptyText="Nothing to report for this period." dense />
      </CardBody>
    </Card>
  );
}

export default async function Reports({ searchParams }: { searchParams: Promise<SP> }) {
  const denied = await requirePageAccess("reports");
  if (denied) return denied;
  const { ds, sp, v, barProps } = await loadPage(searchParams);
  const kind = ((Array.isArray(sp.kind) ? sp.kind[0] : sp.kind) as ReportKind) ?? "daily";
  const k: ReportKind = KINDS.some(([x]) => x === kind) ? kind : "daily";
  const dateParam = Array.isArray(sp.date) ? sp.date[0] : sp.date;
  const anchor = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : k === "daily" && !sp.preset ? previousWorkingDay(ds, ds.today) : v.to;
  const range = reportRange(k, anchor, { from: v.from, to: v.to });
  const report = await buildFullReport(ds, k, range, { section: v.section, employee: v.employee });
  const exportHref = (format: string) => `/api/export${qs({ ...sp }, { kind: k, date: anchor, format })}`;
  const file = `wind-ops-${k}-${range.from}_${range.to}`;
  const prevAnchor = shift(k, anchor, -1);
  const nextAnchor = shift(k, anchor, 1);
  const nextOk = reportRange(k, nextAnchor).from <= ds.today;
  const counts = (["critical", "warning", "info", "good"] as InsightTone[]).map((t) => [t, report.insights.filter((i) => i.tone === t).length] as const).filter(([, n]) => n > 0);
  const sections = REPORT_SECTIONS.filter((s) => report.tables.some((t) => t.section === s) || report.charts.some((c) => c.section === s));

  return (
    <div className="fade-in">
      <PageHeader
        title="Reports & analytics"
        subtitle="Generated live from the synced Google Sheets and Asana. Exports contain exactly what is shown here."
        actions={
          <>
            <a className={btn.secondary} href={exportHref("xlsx")}>
              <FileSpreadsheet size={15} aria-hidden /> Excel
            </a>
            <a className={btn.secondary} href={exportHref("csv")}>
              <Download size={15} aria-hidden /> CSV
            </a>
            <a className={btn.primary} href={exportHref("pdf")}>
              <FileText size={15} aria-hidden /> PDF
            </a>
          </>
        }
      />

      <nav className="no-print mb-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Report type">
        {KINDS.map(([key, label, desc, Icon]) => {
          const on = k === key;
          return (
            <Link
              key={key}
              href={`/reports${qs(sp, { kind: key, date: null })}`}
              aria-current={on ? "page" : undefined}
              className={cn("lift card-sheen flex items-start gap-3 rounded-2xl border bg-surface p-3.5 shadow-card", on ? "border-accent ring-2 ring-[color-mix(in_srgb,var(--accent)_18%,transparent)]" : "border-line")}
            >
              <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", on ? "brand-grad text-white" : "bg-accent-soft text-accent")}>
                <Icon size={17} aria-hidden />
              </span>
              <span className="min-w-0">
                <span className={cn("block text-[14px] font-semibold", on ? "text-accent" : "text-ink")}>{label}</span>
                <span className="mt-0.5 block text-[12px] leading-snug text-ink-2">{desc}</span>
              </span>
            </Link>
          );
        })}
      </nav>

      <FilterBar {...barProps} />

      {k !== "custom" && (
        <div className="no-print mb-5 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
          <Link className={btn.secondary} href={`/reports${qs(sp, { kind: k, date: prevAnchor })}`} aria-label={`Previous ${k === "daily" ? "day" : k === "weekly" ? "week" : "month"}`}>
            <ChevronLeft size={15} aria-hidden /> Previous
          </Link>
          <form className="flex flex-wrap items-center gap-2" action="/reports">
            {Object.entries(sp).map(([key, val]) => (key !== "date" && key !== "kind" && typeof val === "string" ? <input key={key} type="hidden" name={key} value={val} /> : null))}
            <input type="hidden" name="kind" value={k} />
            <label htmlFor="r-date">{k === "daily" ? "Report date" : k === "weekly" ? "Any day in the week" : "Any day in the month"}</label>
            <input id="r-date" type="date" name="date" defaultValue={anchor} max={ds.today} className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-ink" />
            <button className={btn.secondary} type="submit">
              Show
            </button>
          </form>
          {nextOk ? (
            <Link className={btn.secondary} href={`/reports${qs(sp, { kind: k, date: nextAnchor })}`} aria-label={`Next ${k === "daily" ? "day" : k === "weekly" ? "week" : "month"}`}>
              Next <ChevronRight size={15} aria-hidden />
            </Link>
          ) : (
            <span className={cn(btn.secondary, "pointer-events-none opacity-50")} aria-disabled="true">
              Next <ChevronRight size={15} aria-hidden />
            </span>
          )}
        </div>
      )}

      {/* ---------- report header ---------- */}
      <section className="wind-hero relative mb-5 overflow-hidden rounded-3xl border border-white/10 px-5 py-5 text-white md:px-7" aria-labelledby="report-title">
        <p className="text-[11px] font-semibold tracking-[0.14em] text-white/75 uppercase">{KINDS.find(([x]) => x === k)![1]} report</p>
        <h2 id="report-title" className="mt-1 text-[22px] font-bold tracking-[-0.02em] md:text-[26px]">
          {report.title}
        </h2>
        <p className="mt-1 text-[13px] text-white/80">
          Scope: {report.scope} · compared with {k === "daily" ? fmtDate(report.prev.from, true) : fmtRange(report.prev.from, report.prev.to)} · generated {new Date(report.generatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
        </p>
        <nav aria-label="Report contents" className="no-print mt-4 flex flex-wrap gap-1.5">
          {[["Summary", "#summary"], ["Key findings", "#findings"], ...sections.map((s) => [s, `#s-${slug(s)}`])].map(([label, href]) => (
            <a key={href} href={href} className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[12px] font-medium text-white backdrop-blur-sm transition hover:bg-white/20">
              {label}
            </a>
          ))}
        </nav>
      </section>

      {/* ---------- summary ---------- */}
      <h2 id="summary" className="mb-3 flex scroll-mt-24 items-center gap-2.5 text-[12.5px] font-semibold tracking-[0.08em] text-ink-2 uppercase">
        <span className="brand-grad h-3.5 w-1 rounded-full" aria-hidden />
        Summary
      </h2>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {report.kpis.map((kp) => (
          <KpiCard key={kp.label} label={kp.label} value={kp.value} sub={kp.note} delta={kp.delta} tone={kp.tone} />
        ))}
      </div>

      {/* ---------- findings ---------- */}
      <Card id="findings" className="mb-6 scroll-mt-24">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Lightbulb size={16} className="text-accent" aria-hidden /> Key findings &amp; improvement opportunities
            </span>
          }
          subtitle="Rule-based checks on this period, most urgent first. Each one is backed by a table below."
          actions={
            <span className="flex flex-wrap gap-1.5">
              {counts.map(([t, n]) => (
                <Badge key={t} tone={TONE[t].badge}>
                  {n} {TONE[t].label.toLowerCase()}
                </Badge>
              ))}
            </span>
          }
        />
        <CardBody>
          <ul className="flex flex-col gap-2">
            {report.insights.map((i) => {
              const T = TONE[i.tone];
              return (
                <li key={i.text} className={cn("flex items-start gap-2.5 rounded-xl border px-3 py-2.5", T.cls)}>
                  <T.icon size={16} className="mt-0.5 shrink-0" aria-hidden />
                  <span className="sr-only">{T.label}: </span>
                  <span className="text-[13px] leading-relaxed text-ink">{i.text}</span>
                </li>
              );
            })}
          </ul>
        </CardBody>
      </Card>

      {/* ---------- chapters ---------- */}
      {sections.map((s) => {
        const charts = report.charts.filter((c) => c.section === s);
        const tables = report.tables.filter((t) => t.section === s && t.rows.length > 0);
        const empty = report.tables.filter((t) => t.section === s && t.rows.length === 0);
        return (
          <section key={s} id={`s-${slug(s)}`} className="mb-6 scroll-mt-24" aria-labelledby={`h-${slug(s)}`}>
            <h2 id={`h-${slug(s)}`} className="mb-3 flex items-center gap-2.5 text-[12.5px] font-semibold tracking-[0.08em] text-ink-2 uppercase">
              <span className="brand-grad h-3.5 w-1 rounded-full" aria-hidden />
              {s}
            </h2>
            {charts.length > 0 && (
              <div className="mb-4 grid gap-4 xl:grid-cols-2">
                {charts.map((c) => (
                  <Chart key={c.id} c={c} />
                ))}
              </div>
            )}
            <div className="flex flex-col gap-4">
              {tables.map((t) => (
                <TableCard key={t.title} t={t} file={file} />
              ))}
              {empty.length > 0 && (
                <p className="rounded-xl border border-dashed border-line-strong px-4 py-3 text-[12.5px] text-ink-2">
                  <span className="font-medium text-ink">Nothing to report this period:</span> {empty.map((t) => t.title).join(" · ")}
                </p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
