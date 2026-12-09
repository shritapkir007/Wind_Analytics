import Link from "next/link";
import { siteDirectory } from "@/lib/domain/pipeline";
import { DIR_FILTER_KEYS, dirOptions, directoryTsv, filterDirectory, siteExplorerHref, type DirFilterKey, type DirFilters, type DirScope } from "@/lib/site-directory";
import { ExternalLink, ListFilter } from "lucide-react";
import type { SP } from "@/lib/view";
import { Card, CardBody, CardHeader, Empty, Table, td, th } from "@/components/ui";
import { AutoSubmitForm } from "@/components/auto-submit";
import { MultiSelect } from "@/components/multi-select";
import { CopyButton } from "@/components/copy-button";

const LABEL: Record<DirFilterKey, string> = { customer: "Customer", type: "Inspection type", team: "Analysis team" };
const SCOPE: Record<DirScope, string> = { work: "Prescreen to FQC", all: "Anywhere in Asana" };
const box = "h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] text-ink";

function readFilters(sp: SP): DirFilters & { scope: DirScope } {
  const many = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter(Boolean);
  };
  const f: DirFilters & { scope: DirScope } = { scope: sp.scope === "all" ? "all" : "work", q: typeof sp.q === "string" && sp.q.trim() ? sp.q.trim() : undefined };
  for (const k of DIR_FILTER_KEYS) if (many(k).length) f[k] = many(k);
  return f;
}

function href(f: DirFilters & { scope: DirScope }, change: Record<string, string | string[] | undefined> = {}) {
  const p = new URLSearchParams({ view: "asana" });
  const all: Record<string, string | string[] | undefined> = { ...f, scope: f.scope === "all" ? "all" : undefined, ...change };
  for (const [k, v] of Object.entries(all)) for (const x of Array.isArray(v) ? v : v ? [v] : []) p.append(k, x);
  return `/priority?${p}`;
}

/** A site's Insights links: "Open" for the most recent site inspection, then 2, 3, … for older ones. */
export function InsightsLinks({ site, urls }: { site: string; urls: string[] }) {
  if (urls.length === 0) return <span className="text-muted" title="No Core Insights Link on this site's tasks">—</span>;
  return (
    <span className="flex flex-nowrap items-center gap-x-2.5">
      {urls.map((u, i) => (
        <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent hover:underline" aria-label={`Open ${site} in Insights${urls.length > 1 ? `, inspection ${i + 1} of ${urls.length}` : ""}`} title={urls.length > 1 ? `Inspection ${i + 1} of ${urls.length} (most recent first)` : "Site inspection in Insights"}>
          {i === 0 ? "Open" : i + 1}
          <ExternalLink size={12} aria-hidden />
        </a>
      ))}
    </span>
  );
}

/** The "All Asana sites" tab: every site with open Asana work, its customer(s) and inspection type(s), to copy. */
export async function AsanaSitesTab({ sp }: { sp: SP }) {
  const f = readFilters(sp);
  const { rows, syncedAt } = await siteDirectory(f.scope);
  const shown = filterDirectory(rows, f);
  const filtered = DIR_FILTER_KEYS.some((k) => f[k]?.length) || Boolean(f.q);
  const customers = new Set(shown.flatMap((s) => s.customers));
  const chips = [
    ...DIR_FILTER_KEYS.flatMap((k) => (f[k] ?? []).map((v) => ({ label: `${LABEL[k]}: ${dirOptions(rows, f, k).find((o) => o.value === v)?.label ?? v}`, to: href(f, { [k]: f[k]!.filter((x) => x !== v) }) }))),
    ...(f.q ? [{ label: `Search: ${f.q}`, to: href(f, { q: undefined }) }] : []),
  ];
  const read = syncedAt ? new Date(syncedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : null;

  return (
    <div className="grid gap-4">
      <Card>
        <CardBody>
          <AutoSubmitForm action="/priority" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
            <input type="hidden" name="view" value="asana" />
            {DIR_FILTER_KEYS.map((k) => (
              <div key={k} className="min-w-0">
                <label htmlFor={`df-${k}`} className="mb-0.5 block text-[11.5px] font-medium text-ink-2">{LABEL[k]}</label>
                <MultiSelect key={`${k}=${(f[k] ?? []).join("|")}`} id={`df-${k}`} name={k} options={dirOptions(rows, f, k).map((o) => ({ value: o.value, label: `${o.label} (${o.n})` }))} selected={f[k] ?? []} />
              </div>
            ))}
            <div className="min-w-0">
              <label htmlFor="df-scope" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">Open work in</label>
              <select key={`scope=${f.scope}`} id="df-scope" name="scope" defaultValue={f.scope === "all" ? "all" : ""} className={box}>
                <option value="">{SCOPE.work}</option>
                <option value="all">{SCOPE.all}</option>
              </select>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <label htmlFor="df-q" className="mb-0.5 block text-[11.5px] font-medium text-ink-2">Search site or customer</label>
              <div className="flex gap-2">
                <input key={`q=${f.q ?? ""}`} id="df-q" name="q" type="search" defaultValue={f.q ?? ""} placeholder="e.g. Envision" className={box} />
                <button className="h-9 shrink-0 rounded-lg bg-accent px-3 text-[13px] font-medium text-accent-ink">Apply</button>
              </div>
            </div>
          </AutoSubmitForm>
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12.5px]">
            <span className="text-ink-2">
              <strong className="text-ink">{shown.length}</strong> of {rows.length} sites · {customers.size} customers
            </span>
            {chips.map((c) => (
              <Link key={c.label} href={c.to} className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface-2 px-2 py-0.5 text-ink hover:bg-surface" aria-label={`Remove filter ${c.label}`}>
                {c.label} <span aria-hidden>×</span>
              </Link>
            ))}
            {filtered && <Link href={href({ scope: f.scope })} className="ml-1 text-accent hover:underline">Clear all</Link>}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="All Asana sites"
          subtitle={`Every site with open work in ${f.scope === "all" ? "Asana (pipeline, Quality Issues, holding queues and critical damages)" : "Prescreen, Analysis or FQC of the Wind Analysis Pipeline"}, as named in Asana${read ? ` · read ${read}` : ""}. Updated on every sync.`}
          actions={
            shown.length ? (
              <div className="flex flex-wrap gap-2">
                <CopyButton text={shown.map((s) => s.site).join("\n")} label="Copy site names" title="One site per line, as named in Asana" />
                <CopyButton text={directoryTsv(shown)} label="Copy table" title="Paste into a spreadsheet: one column per field" />
              </div>
            ) : null
          }
        />
        {rows.length === 0 ? (
          <CardBody>
            <Empty title="No Asana data yet">Sync to read the open Asana tasks.</Empty>
          </CardBody>
        ) : (
          <Table className="max-h-[70vh] overflow-y-auto">
            <thead>
              <tr>
                {["Site", "Customer", "Inspection type", "Analysis team", "Prescreen", "Analysis", "FQC", "QI", "Open tasks", "Insights", "Asana"].map((h, i) => (
                  <th key={h} className={`${th} ${i >= 4 && i <= 8 ? "text-right" : ""}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.site}>
                  <td className={`${td} font-medium whitespace-pre-wrap`}>{s.site}</td>
                  <td className={td}>{s.customers.join(", ") || "—"}</td>
                  <td className={`${td} whitespace-nowrap`}>{s.types.join(", ") || "—"}</td>
                  <td className={`${td} whitespace-nowrap`}>{s.teams.join(", ") || "—"}</td>
                  <td className={`${td} tnum text-right`}>{s.prescreen}</td>
                  <td className={`${td} tnum text-right`}>{s.analysis}</td>
                  <td className={`${td} tnum text-right`}>{s.fqc}</td>
                  <td className={`${td} tnum text-right`}>{s.qi}</td>
                  <td className={`${td} tnum text-right font-medium`}>{s.tasks}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    <InsightsLinks site={s.site} urls={s.insights} />
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    <Link href={siteExplorerHref(s.site, f.scope)} className="inline-flex items-center gap-1 font-medium text-accent hover:underline" aria-label={`${s.site}: open its ${s.tasks} Asana tasks`} title="The site's Asana tasks in the explorer, each with its own Asana and Insights link">
                      <ListFilter size={12} aria-hidden /> {s.tasks} {s.tasks === 1 ? "task" : "tasks"}
                    </Link>
                  </td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td className={td} colSpan={11}>No sites match these filters.</td></tr>}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
