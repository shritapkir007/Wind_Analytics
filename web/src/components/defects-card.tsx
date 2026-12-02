// Missed defects logged per day / week / month / range (Asana; analyst = assignee).
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { DefectPeriod, DefectSummary, Tally } from "@/lib/domain/defects";
import { fmtDate } from "@/lib/domain/dates";
import { DEFECT_BOARDS } from "@/lib/asana/boards";
import { Badge, Card, CardBody, CardHeader } from "./ui";

const PERIODS: [DefectPeriod, string][] = [
  ["day", "Today"],
  ["week", "This week"],
  ["month", "This month"],
  ["range", "Range"],
];

function Bars({ title, items, max = 6 }: { title: string; items: Tally[]; max?: number }) {
  const top = items.slice(0, max);
  const peak = Math.max(1, ...top.map((t) => t.n));
  return (
    <div>
      <h4 className="mb-1.5 text-[11.5px] font-semibold tracking-wide text-muted uppercase">{title}</h4>
      {top.length === 0 ? (
        <p className="text-[12.5px] text-muted">—</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {top.map((t) => (
            <li key={t.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2" title={`${t.key}: ${t.n}`}>
              <span className="truncate text-[12.5px] text-ink">{t.key}</span>
              <span className="tnum text-[12.5px] font-semibold text-ink">{t.n}</span>
              <span className="col-span-2 block h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                <span className="block h-full rounded-full bg-[var(--s5)]" style={{ width: `${(t.n / peak) * 100}%` }} />
              </span>
            </li>
          ))}
          {items.length > max && <li className="text-[11.5px] text-muted">+{items.length - max} more</li>}
        </ul>
      )}
    </div>
  );
}

function Board({ title, s, project, withStage }: { title: string; s: DefectSummary; project: string; withStage: boolean }) {
  return (
    <section className="min-w-0">
      <div className="flex items-end justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
        {s.awaitingReview > 0 ? <Badge tone="warning">{s.awaitingReview} awaiting review</Badge> : s.total > 0 ? <Badge tone="good">all reviewed</Badge> : null}
      </div>
      <p className="mt-1">
        <span className="tnum text-[28px] leading-none font-semibold text-ink">{s.total}</span>
        <span className="ml-1.5 text-[12px] text-muted">logged</span>
      </p>
      <div className={`mt-3 grid gap-4 ${withStage ? "sm:grid-cols-2" : "sm:grid-cols-2"}`}>
        <Bars title="By analyst (assignee)" items={s.byAnalyst} max={8} />
        <div className="flex flex-col gap-4">
          {withStage && <Bars title="By work stage" items={s.byWorkType} />}
          <Bars title="By severity" items={s.bySeverity} />
          <Bars title="By defect type" items={s.byDefectType} max={5} />
        </div>
      </div>
      {s.rows.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[12.5px] font-medium text-accent">Show the {s.rows.length} defect{s.rows.length === 1 ? "" : "s"}</summary>
          <div className="relative mt-2 max-h-80 overflow-auto rounded-lg border border-line">
            <table className="w-full text-[12px]">
              <thead className="sticky top-0 bg-surface-2 text-left text-ink-2">
                <tr>
                  {["Logged", "Site / task", "WTG", "Analyst", ...(withStage ? ["Stage"] : []), "Severity", "Type", ""].map((h) => (
                    <th key={h} scope="col" className="px-2 py-1.5 font-medium whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.rows.slice(0, 200).map((r) => (
                  <tr key={r.gid} className="border-t border-line">
                    <td className="px-2 py-1 whitespace-nowrap">{fmtDate(r.loggedOn)}</td>
                    <td className="max-w-[180px] truncate px-2 py-1" title={r.name}>{r.name}</td>
                    <td className="px-2 py-1 whitespace-nowrap">{r.wtg ?? "—"}</td>
                    <td className="px-2 py-1 whitespace-nowrap">{r.analyst ?? "Unassigned"}</td>
                    {withStage && <td className="px-2 py-1 whitespace-nowrap">{r.workType ?? "—"}</td>}
                    <td className="px-2 py-1 whitespace-nowrap">{r.severity ?? "—"}</td>
                    <td className="max-w-[160px] truncate px-2 py-1" title={r.defectType ?? ""}>{r.defectType ?? "—"}</td>
                    <td className="px-2 py-1">
                      <a href={`https://app.asana.com/0/${project}/${r.gid}`} target="_blank" rel="noopener noreferrer" className="text-accent" aria-label={`Open ${r.name} in Asana`}>
                        <ExternalLink size={12} aria-hidden />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

export function DefectsCard({ period, range, missed, accurance }: { period: DefectPeriod; range: { from: string; to: string }; missed: DefectSummary; accurance: DefectSummary }) {
  const label = range.from === range.to ? fmtDate(range.from, true) : `${fmtDate(range.from)} – ${fmtDate(range.to, true)}`;
  return (
    <Card className="xl:col-span-2" id="missed-defects">
      <CardHeader title="Missed defects logged" subtitle={`${label} · from Asana · analyst = task assignee`} />
      <CardBody>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <nav aria-label="Period" className="inline-flex rounded-lg border border-line-strong p-0.5">
            {PERIODS.map(([p, l]) => (
              <Link
                key={p}
                href={p === "range" ? `/dashboard?md=range&mdFrom=${range.from}&mdTo=${range.to}#missed-defects` : `/dashboard?md=${p}#missed-defects`}
                aria-current={period === p ? "page" : undefined}
                className={`rounded-md px-3 py-1 text-[12.5px] font-medium ${period === p ? "bg-accent text-accent-ink" : "text-ink-2 hover:bg-surface-2"}`}
              >
                {l}
              </Link>
            ))}
          </nav>
          {period === "range" && (
            <form action="/dashboard#missed-defects" className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
              <input type="hidden" name="md" value="range" />
              <label htmlFor="md-from" className="text-ink-2">From</label>
              <input id="md-from" name="mdFrom" type="date" defaultValue={range.from} className="h-8 rounded-md border border-line-strong bg-surface px-2 text-ink" />
              <label htmlFor="md-to" className="text-ink-2">to</label>
              <input id="md-to" name="mdTo" type="date" defaultValue={range.to} className="h-8 rounded-md border border-line-strong bg-surface px-2 text-ink" />
              <button className="h-8 rounded-md border border-line-strong px-2.5 font-medium text-ink hover:bg-surface-2">Show</button>
            </form>
          )}
        </div>
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
          <Board title="Analysts' missed defects" s={missed} project={DEFECT_BOARDS[0].project} withStage />
          <Board title="Accurance missed defects" s={accurance} project={DEFECT_BOARDS[1].project} withStage={false} />
        </div>
      </CardBody>
    </Card>
  );
}
