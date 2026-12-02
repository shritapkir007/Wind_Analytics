// Parallel run (decision 2 Dec): Asana counts next to the Inventory sheet, per tracker and stage.
import { ExternalLink } from "lucide-react";
import { compareSources } from "@/lib/domain/pipeline";
import { getPipelineSource } from "@/lib/domain/settings";
import { BOARDS, BOARD_URL } from "@/lib/asana/boards";
import { fmtDate } from "@/lib/domain/dates";
import { Badge, Card, CardBody, CardHeader } from "./ui";
import { PipelineSourceSwitch } from "./asana-client";

const ist = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—");
const n = (v: number | null) => (v == null ? "—" : v.toLocaleString("en-IN"));

export async function AsanaCompareCard({ today, configured, lastError, admin }: { today: string; configured: boolean; lastError: string | null; admin: boolean }) {
  const [cmp, source] = await Promise.all([compareSources(today), getPipelineSource()]);
  return (
    <Card className="mb-6" id="asana">
      <CardHeader
        title="Asana vs Inventory sheet"
        subtitle={configured ? `Open Asana tasks counted on every sync · last read ${ist(cmp.lastRead)} · compared with the sheet at the first count after ${process.env.ASANA_MORNING_AT ?? "09:30"} IST, when the team counts` : "ASANA_TOKEN is not set in Vercel, so Asana is not read yet."}
        actions={configured ? (lastError ? <Badge tone="warning">Partly read</Badge> : cmp.lastRead ? <Badge tone="good">Reading Asana</Badge> : <Badge>Waiting for the first sync</Badge>) : <Badge tone="warning">Not connected</Badge>}
      />
      <CardBody>
        {lastError && (
          <p role="alert" className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-ink">
            Last read: {lastError}
          </p>
        )}
        <div className="mb-4">
          <PipelineSourceSwitch source={source} canSwitch={admin} />
          <p className="mt-1 text-[12px] text-muted">Compare the two for a few days. When they agree (or the differences are explained), switch; manual counting can then stop.</p>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {cmp.trackers.map((t) => {
            const diff = t.asanaTotal != null && t.sheetTotal != null ? t.asanaTotal - t.sheetTotal : null;
            return (
              <details key={t.tracker.id} className="rounded-xl border border-line p-3" open={diff != null && diff !== 0}>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-ink">{t.tracker.label}</span>
                  <span className="tnum flex items-center gap-2 text-ink-2">
                    Asana <strong className="text-ink">{n(t.asanaTotal)}</strong> · sheet <strong className="text-ink">{n(t.sheetTotal)}</strong>
                    {diff != null && <Badge tone={diff === 0 ? "good" : "warning"}>{diff === 0 ? "match" : `${diff > 0 ? "+" : ""}${diff}`}</Badge>}
                  </span>
                </summary>
                <p className="mt-1 text-[11.5px] text-muted">
                  Sheet counted {t.sheetDate ? fmtDate(t.sheetDate, true) : "—"} · Asana {t.basis === "morning" ? "morning count" : "read"} {ist(t.asanaAt)}
                  {t.basis === "morning" && t.asanaNowTotal != null ? ` · now ${n(t.asanaNowTotal)}` : t.basis === "latest" ? " (no morning count yet: compared with the latest read)" : ""}
                </p>
                <table className="mt-2 w-full text-[12.5px]">
                  <thead className="text-left text-[11.5px] text-muted">
                    <tr>
                      <th className="py-1 font-medium">Stage</th>
                      <th className="py-1 text-right font-medium">{t.basis === "morning" ? "Asana (morning)" : "Asana"}</th>
                      <th className="py-1 text-right font-medium">Sheet</th>
                      <th className="py-1 text-right font-medium">Diff</th>
                      {t.basis === "morning" && <th className="py-1 text-right font-medium">Asana now</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {t.rows.map((r) => {
                      const d = r.asana != null && r.sheet != null ? r.asana - r.sheet : null;
                      return (
                        <tr key={r.stage} className="border-t border-line">
                          <td className={`py-1 ${r.stage.startsWith("_") ? "text-warning" : "text-ink"}`}>{r.label}{r.sheet == null && !r.stage.startsWith("_") ? <span className="ml-1 text-[11px] text-muted">(new from Asana)</span> : null}</td>
                          <td className="tnum py-1 text-right">{n(r.asana)}</td>
                          <td className="tnum py-1 text-right">{n(r.sheet)}</td>
                          <td className={`tnum py-1 text-right ${d ? "font-medium text-serious" : "text-muted"}`}>{d == null ? "" : d === 0 ? "0" : `${d > 0 ? "+" : ""}${d}`}</td>
                          {t.basis === "morning" && <td className="tnum py-1 text-right text-ink-2">{n(r.now)}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </details>
            );
          })}
        </div>
        {cmp.diagnostics.length > 0 && (
          <p className="mt-3 text-[12px] text-ink-2">
            Not counted in any tracker:{" "}
            {cmp.diagnostics.map((d) => `${d.count} ${d.tracker === "qi" ? "QI" : "pipeline"} task(s) ${d.stage === "_no_inspection_type" ? "without an Inspection Type" : "of another inspection type (Nacelle, Hub, …)"}`).join("; ")}.
          </p>
        )}
        <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
          Boards read:
          {BOARDS.map((b) => (
            <a key={b.id} href={BOARD_URL(b)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-accent hover:underline">
              {b.label} <ExternalLink size={11} aria-hidden />
            </a>
          ))}
        </p>
      </CardBody>
    </Card>
  );
}
