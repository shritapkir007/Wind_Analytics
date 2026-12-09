import Link from "next/link";
import { can, currentUser } from "@/auth";
import { todayIST } from "@/lib/config";
import { addDays, fmtDate } from "@/lib/domain/dates";
import { prioritySitesWithNames, type PrioritySite } from "@/lib/domain/pipeline";
import { PRIORITY_STATUSES, isDone } from "@/lib/pipeline";
import { SITE_FILTER_KEYS, atRisk, filterSites, readyToClose, siteOptions, type SiteFilterKey, type SiteFilters } from "@/lib/priority";
import type { SP } from "@/lib/view";
import { Badge, Card, CardBody, CardHeader, PageHeader, Table, td, th } from "@/components/ui";
import { DeletePrioritySite, MarkSiteComplete, PrioritySiteForm } from "@/components/entry/forms";
import { AutoSubmitForm } from "@/components/auto-submit";
import { MultiSelect } from "@/components/multi-select";
import { AsanaSitesTab, InsightsLinks } from "./asana-sites";
import { ListFilter } from "lucide-react";
import { requirePageAccess } from "@/lib/page-guard";

export const dynamic = "force-dynamic";

/** How the site was found in Asana, in a few words. */
function matchNote(s: PrioritySite) {
  const l = s.live;
  if (l.match === "ambiguous") return { tone: "warning" as const, text: `Several Asana sites fit: ${l.candidates.slice(0, 3).join(", ")}${l.candidates.length > 3 ? "…" : ""} — pick one` };
  if (l.match === "none" && l.otherCustomer?.length) return { tone: "muted" as const, text: `No open WTGs in Asana for ${s.customer} (${l.otherCustomer.slice(0, 2).join(", ")} is another customer's; pick it in Edit if it is this site)` };
  if (l.match === "none") return { tone: "muted" as const, text: "No open WTGs in Asana" };
  if (l.asanaSite && l.asanaSite !== s.site) return { tone: "muted" as const, text: `Asana site: ${l.asanaSite}` };
  return null;
}

const LABEL: Record<SiteFilterKey, string> = { status: "Status", customer: "Customer", type: "Inspection type", by: "Requested by", sla: "SLA" };
const ETD = { overdue: "Overdue", soon: "Due in 2 days", risk: "At risk (forecast)", none: "No ETD" } as const;
const ASANA = { wtgs: "Has WTGs in Asana", none: "No open WTGs", pick: "Asana site to pick", close: "Ready to close" } as const;
const FORECAST_TONE: Record<string, string> = { at_risk: "font-medium text-critical", stalled: "font-medium text-warning", late: "text-critical", on_track: "text-good", no_etd: "text-ink-2", done: "text-muted", measuring: "text-muted", unknown: "text-muted" };
const FORECAST_HELP = "Estimated finish: WTGs still to do (being worked + quality issues) ÷ the WTGs this site finished per day over the last 14 days (left the pipeline for Complete, not to Quality Issues). A guide, not a promise.";
const box = "h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] text-ink";

function readFilters(sp: SP): SiteFilters {
  const many = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter(Boolean);
  };
  const one = <T extends string>(k: string, ok: readonly T[]) => (typeof sp[k] === "string" && ok.includes(sp[k] as T) ? (sp[k] as T) : undefined);
  const f: SiteFilters = { etd: one("etd", Object.keys(ETD) as (keyof typeof ETD)[]), asana: one("asana", Object.keys(ASANA) as (keyof typeof ASANA)[]), q: typeof sp.q === "string" && sp.q.trim() ? sp.q.trim() : undefined };
  for (const k of SITE_FILTER_KEYS) if (many(k).length) f[k] = many(k);
  return f;
}

/** The query string for these filters (+ changes); undefined removes a key. */
function href(f: SiteFilters, change: Record<string, string | string[] | undefined> = {}) {
  const p = new URLSearchParams();
  const all: Record<string, string | string[] | undefined> = { ...f, ...change };
  for (const [k, v] of Object.entries(all)) for (const x of Array.isArray(v) ? v : v ? [v] : []) p.append(k, x);
  const q = p.toString();
  return `/priority${q ? `?${q}` : ""}`;
}

/** Priority (the fast-track list) | All Asana sites (every site with open Asana work). */
function Tabs({ active }: { active: "priority" | "asana" }) {
  const tab = (on: boolean) => `inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium ${on ? "bg-accent text-accent-ink" : "border border-line-strong bg-surface text-ink hover:bg-surface-2"}`;
  return (
    <nav aria-label="Sites views" className="mb-4 flex flex-wrap gap-2">
      <Link href="/priority" className={tab(active === "priority")} aria-current={active === "priority" ? "page" : undefined}>Priority sites</Link>
      <Link href="/priority?view=asana" className={tab(active === "asana")} aria-current={active === "asana" ? "page" : undefined}>All Asana sites</Link>
    </nav>
  );
}

export default async function Priority({ searchParams }: { searchParams: Promise<SP> }) {
  const denied = await requirePageAccess("priority");
  if (denied) return denied;
  const sp = await searchParams;
  if (sp.view === "asana")
    return (
      <div className="fade-in">
        <PageHeader title="Sites" subtitle="Every site with open work in Asana: its customer, inspection type and analysis team, read live on every sync. Copy the names, e.g. to give a third-party team access." />
        <Tabs active="asana" />
        <AsanaSitesTab sp={sp} />
      </div>
    );
  const user = await currentUser();
  const edit = can(user, "lead");
  const today = todayIST();
  const { sites, names } = await prioritySitesWithNames();
  const editing = edit && typeof sp.edit === "string" ? sites.find((s) => s.id === sp.edit) : undefined;
  const open = sites.filter((s) => !isDone(s.status));
  const f = readFilters(sp);
  const shown = filterSites(sites, f, today, isDone);
  const filtered = SITE_FILTER_KEYS.some((k) => f[k]?.length) || Boolean(f.etd || f.asana || f.q);
  const chips: { label: string; to: string }[] = [
    ...SITE_FILTER_KEYS.flatMap((k) => (f[k] ?? []).map((v) => ({ label: `${LABEL[k]}: ${siteOptions(sites, f, k, today, isDone).find((o) => o.value === v)?.label ?? v}`, to: href(f, { [k]: f[k]!.filter((x) => x !== v) }) }))),
    ...(f.etd ? [{ label: `ETD: ${ETD[f.etd]}`, to: href(f, { etd: undefined }) }] : []),
    ...(f.asana ? [{ label: ASANA[f.asana], to: href(f, { asana: undefined }) }] : []),
    ...(f.q ? [{ label: `Search: ${f.q}`, to: href(f, { q: undefined }) }] : []),
  ];
  const n = (v: number, m: PrioritySite["live"]["match"]) => (m === "ambiguous" ? "?" : String(v));

  return (
    <div className="fade-in">
      <PageHeader
        title="Sites"
        subtitle={`${open.length} open · sites the Ops coordinators asked to fast-track. WTG counts are read live from Asana; the list is kept here (it replaces the Priority tab of the Inventory sheet).`}
        actions={edit ? <a href="#edit" className="inline-flex h-9 items-center rounded-lg bg-accent px-3 text-[13px] font-medium text-accent-ink">+ Add site</a> : null}
      />
      <Tabs active="priority" />
      <div className="grid gap-4">
        <Card>
          <CardBody>
            <AutoSubmitForm action="/priority" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-9">
              {SITE_FILTER_KEYS.map((k) => (
                <div key={k} className="min-w-0">
                  <label htmlFor={`pf-${k}`} className="mb-0.5 block text-[11.5px] font-medium text-ink-2">{LABEL[k]}</label>
                  <MultiSelect
                    key={`${k}=${(f[k] ?? []).join("|")}`}
                    id={`pf-${k}`}
                    name={k}
                    options={siteOptions(sites, f, k, today, isDone).map((o) => ({ value: o.value, label: `${o.label} (${o.n})` }))}
                    selected={f[k] ?? []}
                  />
                </div>
              ))}
              <div className="min-w-0">
                <label htmlFor="pf-etd" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">ETD</label>
                <select key={`etd=${f.etd ?? ""}`} id="pf-etd" name="etd" defaultValue={f.etd ?? ""} className={box}>
                  <option value="">Any</option>
                  {Object.entries(ETD).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="pf-asana" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">Asana</label>
                <select key={`asana=${f.asana ?? ""}`} id="pf-asana" name="asana" defaultValue={f.asana ?? ""} className={box}>
                  <option value="">Any</option>
                  {Object.entries(ASANA).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div className="min-w-0 sm:col-span-2">
                <label htmlFor="pf-q" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">Search site, customer, comments</label>
                <div className="flex gap-2">
                  <input key={`q=${f.q ?? ""}`} id="pf-q" name="q" type="search" defaultValue={f.q ?? ""} placeholder="e.g. Babra" className={box} />
                  <button className="h-9 shrink-0 rounded-lg bg-accent px-3 text-[13px] font-medium text-accent-ink">Apply</button>
                </div>
              </div>
            </AutoSubmitForm>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12.5px]">
              <span className="text-ink-2">
                Showing <strong className="text-ink">{shown.length}</strong> of {sites.length}
              </span>
              {chips.map((c) => (
                <Link key={c.label} href={c.to} className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface-2 px-2 py-0.5 text-ink hover:bg-surface" aria-label={`Remove filter ${c.label}`}>
                  {c.label} <span aria-hidden>×</span>
                </Link>
              ))}
              {filtered && <Link href="/priority" className="ml-1 text-accent hover:underline">Clear all</Link>}
              <span className="ml-auto flex gap-1.5">
                {sites.some((x) => readyToClose(x, isDone)) && (
                  <Link href={href({ asana: "close" })} className="rounded-full border border-good/50 px-2 py-0.5 text-ink hover:bg-good-soft">
                    Ready to close ({sites.filter((x) => readyToClose(x, isDone)).length})
                  </Link>
                )}
                {open.some((x) => atRisk(x)) && (
                  <Link href={href({ etd: "risk" })} className="rounded-full border border-warning/60 px-2 py-0.5 text-ink hover:bg-warning-soft">
                    At risk ({open.filter((x) => atRisk(x)).length})
                  </Link>
                )}
                <Link href={href({ etd: "overdue" })} className="rounded-full border border-critical/50 px-2 py-0.5 text-ink hover:bg-critical-soft">Overdue</Link>
                <Link href={href({ status: siteOptions(sites, {}, "status", today, isDone).filter((o) => !isDone(o.label)).map((o) => o.value) })} className="rounded-full border border-line-strong px-2 py-0.5 text-ink hover:bg-surface-2">Open only</Link>
              </span>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Priority sites" subtitle="Prescreen, Analysis and FQC = WTGs being worked in those sections of the Wind Analysis Pipeline · QI = open tasks on Wind – Quality Issues (a WTG with a quality issue counts in QI only) · WTGs = Prescreen + Analysis + FQC" />
          <Table className="max-h-[70vh] overflow-y-auto">
            <thead>
              <tr>
                {["Site", "Customer", "Inspection type", "Prescreen", "Analysis", "FQC", "QI", "WTGs", "Insights", "Asana", "Requested by", "SLA", "ETD", "Status", ...(edit ? [""] : [])].map((h, i) => (
                  <th key={i} className={`${th} ${i >= 3 && i <= 7 ? "text-right" : ""}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const note = matchNote(s);
                const late = !isDone(s.status) && s.etd && s.etd < today;
                const soon = !isDone(s.status) && s.etd && !late && s.etd <= addDays(today, 2);
                return (
                  <tr key={s.id} className={isDone(s.status) ? "opacity-60" : undefined}>
                    <td className={`${td} min-w-[11rem] font-medium`}>
                      {s.site}
                      {note && <span className={`block text-[11.5px] font-normal ${note.tone === "warning" ? "text-warning" : "text-muted"}`}>{note.text}</span>}
                      {s.comments && <span className="block text-[11.5px] font-normal text-ink-2">{s.comments}</span>}
                    </td>
                    <td className={td}>{s.customer || "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>{s.live.types.join(", ") || "—"}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.prescreen, s.live.match)}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.analysis, s.live.match)}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.fqc, s.live.match)}</td>
                    <td className={`${td} tnum text-right`}>{n(s.live.qi, s.live.match)}</td>
                    <td className={`${td} tnum text-right font-medium`}>{n(s.live.wtgs, s.live.match)}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      <InsightsLinks site={s.site} urls={s.links.insights} />
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {s.links.href && s.links.tasks > 0 ? (
                        <Link href={s.links.href} className="inline-flex items-center gap-1 font-medium text-accent hover:underline" aria-label={`${s.site}: open its ${s.links.tasks} Asana tasks`} title="The site's open tasks on the Wind Analysis Pipeline and Quality Issues boards, in the explorer, each with its own Asana and Insights link">
                          <ListFilter size={12} aria-hidden /> {s.links.tasks} {s.links.tasks === 1 ? "task" : "tasks"}
                        </Link>
                      ) : (
                        <span className="text-muted" title={s.live.match === "ambiguous" ? "Pick the Asana site first" : "No open tasks in Asana"}>—</span>
                      )}
                    </td>
                    <td className={td}>{s.requestedBy || "—"}</td>
                    <td className={td}>{s.sla || "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      <span className={late ? "font-medium text-critical" : soon ? "font-medium text-warning" : undefined}>{s.etd ? `${late ? "Overdue · " : ""}${fmtDate(s.etd, true)}` : "—"}</span>
                      {s.forecast.text && (
                        <span className={`mt-0.5 block text-[11.5px] ${FORECAST_TONE[s.forecast.state]}`} title={FORECAST_HELP}>
                          {s.forecast.text}
                        </span>
                      )}
                    </td>
                    <td className={td}>
                      <Badge tone={isDone(s.status) ? "good" : /hold/i.test(s.status) ? "warning" : "neutral"}>{s.status || "—"}</Badge>
                      {readyToClose(s, isDone) && (
                        <span className="mt-1 block text-[11.5px] text-ink-2">
                          Nothing open in Asana{edit ? " — done?" : ""}
                          {edit && <span className="mt-1 block"><MarkSiteComplete id={s.id} site={s.site} /></span>}
                        </span>
                      )}
                    </td>
                    {edit && (
                      <td className={`${td} whitespace-nowrap`}>
                        <Link href={`${href(f, { edit: s.id })}#edit`} className="mr-1 text-[13px] text-accent hover:underline">Edit</Link>
                        <DeletePrioritySite id={s.id} site={s.site} />
                      </td>
                    )}
                  </tr>
                );
              })}
              {shown.length === 0 && <tr><td className={td} colSpan={15}>{sites.length === 0 ? "No priority sites yet." : "No sites match these filters."}</td></tr>}
            </tbody>
          </Table>
        </Card>
        {edit && (
          <Card id="edit">
            <CardHeader
              title={editing ? `Edit · ${editing.site}` : "Add a priority site"}
              actions={editing ? <Link href={`${href(f)}#edit`} className="text-[13px] text-accent hover:underline">+ Add a new site instead</Link> : null}
            />
            <CardBody>
              <PrioritySiteForm
                key={editing?.id ?? "new"}
                statuses={PRIORITY_STATUSES}
                asanaSites={names}
                value={editing ? { id: editing.id, site: editing.site, customer: editing.customer, requestedBy: editing.requestedBy, sla: editing.sla, status: editing.status, comments: editing.comments, etd: editing.etd, asanaSite: editing.asanaSite, inspectionType: editing.inspectionType } : undefined}
              />
            </CardBody>
          </Card>
        )}

      </div>
    </div>
  );
}
