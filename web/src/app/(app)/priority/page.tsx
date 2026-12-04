import Link from "next/link";
import { can, currentUser } from "@/auth";
import { todayIST } from "@/lib/config";
import { addDays, fmtDate } from "@/lib/domain/dates";
import { asanaSites, prioritySites, type PrioritySite } from "@/lib/domain/pipeline";
import { PRIORITY_STATUSES, isDone } from "@/lib/pipeline";
import type { SP } from "@/lib/view";
import { Badge, Card, CardBody, CardHeader, PageHeader, Table, td, th } from "@/components/ui";
import { DeletePrioritySite, PrioritySiteForm } from "@/components/entry/forms";

export const dynamic = "force-dynamic";

/** How the site was found in Asana, in a few words. */
function matchNote(s: PrioritySite) {
  const l = s.live;
  if (l.match === "ambiguous") return { tone: "warning" as const, text: `Several Asana sites fit: ${l.candidates.slice(0, 3).join(", ")}${l.candidates.length > 3 ? "…" : ""} — pick one` };
  if (l.match === "none") return { tone: "muted" as const, text: "No open WTGs in Asana" };
  if (l.asanaSite && l.asanaSite !== s.site) return { tone: "muted" as const, text: `Asana site: ${l.asanaSite}` };
  return null;
}

export default async function Priority({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await currentUser();
  const edit = can(user, "lead");
  const sp = await searchParams;
  const today = todayIST();
  const [sites, names] = await Promise.all([prioritySites(), edit ? asanaSites() : Promise.resolve([])]);
  const editing = edit && typeof sp.site === "string" ? sites.find((s) => s.id === sp.site) : undefined;
  const open = sites.filter((s) => !isDone(s.status));
  const n = (v: number, m: PrioritySite["live"]["match"]) => (m === "ambiguous" ? "?" : String(v));

  return (
    <div className="fade-in">
      <PageHeader
        title="Priority sites"
        subtitle={`${open.length} open · sites the Ops coordinators asked to fast-track. WTG counts are read live from Asana; the list is kept here (it replaces the Priority tab of the Inventory sheet).`}
      />
      <div className="grid gap-4">
        {edit && (
          <Card id="edit">
            <CardHeader
              title={editing ? `Edit · ${editing.site}` : "Add a priority site"}
              actions={editing ? <Link href="/priority#edit" className="text-[13px] text-accent hover:underline">+ Add a new site instead</Link> : null}
            />
            <CardBody>
              <PrioritySiteForm
                key={editing?.id ?? "new"}
                statuses={PRIORITY_STATUSES}
                asanaSites={names}
                value={editing ? { id: editing.id, site: editing.site, customer: editing.customer, requestedBy: editing.requestedBy, sla: editing.sla, status: editing.status, comments: editing.comments, etd: editing.etd, asanaSite: editing.asanaSite } : undefined}
              />
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader title="Sites" subtitle="Prescreen, Analysis and FQC = WTGs in those sections of the Wind Analysis Pipeline · QI = open tasks on Wind – Quality Issues · WTGs = Prescreen + Analysis + FQC" />
          <Table>
            <thead>
              <tr>
                {["Site", "Customer", "Prescreen", "Analysis", "FQC", "QI", "WTGs", "Requested by", "SLA", "ETD", "Status", ...(edit ? [""] : [])].map((h, i) => (
                  <th key={i} className={`${th} ${i >= 2 && i <= 6 ? "text-right" : ""}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => {
                const note = matchNote(s);
                const late = !isDone(s.status) && s.etd && s.etd < today;
                const soon = !isDone(s.status) && s.etd && !late && s.etd <= addDays(today, 2);
                return (
                  <tr key={s.id} className={isDone(s.status) ? "opacity-60" : undefined}>
                    <td className={`${td} font-medium`}>
                      {s.site}
                      {note && <span className={`block text-[11.5px] font-normal ${note.tone === "warning" ? "text-warning" : "text-muted"}`}>{note.text}</span>}
                      {s.comments && <span className="block text-[11.5px] font-normal text-ink-2">{s.comments}</span>}
                    </td>
                    <td className={td}>{s.customer || "—"}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.prescreen, s.live.match)}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.analysis, s.live.match)}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.fqc, s.live.match)}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.qi, s.live.match)}</td>
                    <td className={`${td} tnum text-right font-medium`}>{n(s.live.wtgs, s.live.match)}</td>
                    <td className={td}>{s.requestedBy || "—"}</td>
                    <td className={td}>{s.sla || "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      <span className={late ? "font-medium text-critical" : soon ? "font-medium text-warning" : undefined}>{s.etd ? `${late ? "Overdue · " : ""}${fmtDate(s.etd, true)}` : "—"}</span>
                    </td>
                    <td className={td}><Badge tone={isDone(s.status) ? "good" : /hold/i.test(s.status) ? "warning" : "neutral"}>{s.status || "—"}</Badge></td>
                    {edit && (
                      <td className={`${td} whitespace-nowrap`}>
                        <Link href={`/priority?site=${encodeURIComponent(s.id)}#edit`} className="mr-1 text-[13px] text-accent hover:underline">Edit</Link>
                        <DeletePrioritySite id={s.id} site={s.site} />
                      </td>
                    )}
                  </tr>
                );
              })}
              {sites.length === 0 && <tr><td className={td} colSpan={12}>No priority sites yet.</td></tr>}
            </tbody>
          </Table>
        </Card>
      </div>
    </div>
  );
}
