// Asana is the only source of the pipeline counts (decision 4 Dec: the Wind-Inventory Count sheet,
// which the team typed in from Asana, is no longer read). This card shows what was read and when.
import { ExternalLink } from "lucide-react";
import { asanaReadStatus, pipelineView } from "@/lib/domain/pipeline";
import { BOARDS, BOARD_URL } from "@/lib/asana/boards";
import { Badge, Card, CardBody, CardHeader } from "./ui";

const ist = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—");
const n = (v: number) => v.toLocaleString("en-IN");

export async function AsanaStatusCard({ today, configured, lastError }: { today: string; configured: boolean; lastError: string | null }) {
  const [status, views] = await Promise.all([asanaReadStatus(today), pipelineView(today, 7)]);
  return (
    <Card className="mb-6" id="asana">
      <CardHeader
        title="Asana"
        subtitle={configured ? `Open tasks counted on every sync · last read ${ist(status.lastRead)}. The pipeline cards and priority-site counts come from here.` : "ASANA_TOKEN is not set in Vercel, so Asana is not read yet."}
        actions={configured ? (lastError ? <Badge tone="warning">Partly read</Badge> : status.lastRead ? <Badge tone="good">Reading Asana</Badge> : <Badge>Waiting for the first sync</Badge>) : <Badge tone="warning">Not connected</Badge>}
      />
      <CardBody>
        {lastError && (
          <p role="alert" className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-ink">
            Last read: {lastError}
          </p>
        )}
        <div className="grid gap-3 lg:grid-cols-2">
          {views.map((v) => (
            <details key={v.tracker.id} className="rounded-xl border border-line p-3">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="font-semibold text-ink">{v.tracker.label}</span>
                <span className="tnum text-ink-2">
                  <strong className="text-ink">{v.asOf ? n(v.total) : "—"}</strong> {v.tracker.unit}
                </span>
              </summary>
              <table className="mt-2 w-full text-[12.5px]">
                <tbody>
                  {v.stages.map((s) => (
                    <tr key={s.id} className="border-t border-line">
                      <td className="py-1 text-ink">{s.label}</td>
                      <td className="tnum py-1 text-right">{v.asOf ? n(s.count) : "—"}</td>
                    </tr>
                  ))}
                  {(v.raised ?? 0) > 0 && (
                    <tr className="border-t border-line text-ink-2">
                      <td className="py-1">Not in active work (On Hold, Quality Issue, QI Resolved, Review Completed, Complete) — not counted</td>
                      <td className="tnum py-1 text-right">{n(v.raised!)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </details>
          ))}
        </div>
        {status.diagnostics.length > 0 && (
          <p className="mt-3 text-[12px] text-ink-2">
            Not counted in any tracker:{" "}
            {status.diagnostics.map((d) => `${d.count} ${d.tracker === "qi" ? "QI" : "pipeline"} task(s) ${d.stage === "_no_inspection_type" ? "without an Inspection Type" : "of another inspection type (Nacelle, Hub, …)"}`).join("; ")}.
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
