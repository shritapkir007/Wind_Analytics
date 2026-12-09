// "Will we make it?" for priority sites (decision 9 Dec 2026). Each sync records the WTG tasks
// that left the Wind Analysis Pipeline board (moved to Complete) without going to Quality Issues:
// they finished that day. A site's pace is its own finishes over the last 14 days; its WTGs still
// to do (being worked + quality issues) ÷ that pace gives an estimated finish, compared with the
// ETD. Pure, safe to import anywhere.

import { norm } from "./asana/boards";
import { shortType } from "./priority";

export interface OpenWtgTask {
  gid: string;
  site: string | null;
  wtg?: string | null;
  inspectionType?: string | null;
  client?: string | null;
}

/** Below this many vanished tasks, any share is believable; above it, a sudden mass drop is not. */
const BULK = 50;

/**
 * Pipeline tasks open at the last sync that are gone now and whose WTG is not open on Quality
 * Issues. `null` when the drop looks like a failed or partial read (over half of a large board
 * gone at once), so nothing is recorded.
 */
export function finishedSince(prev: OpenWtgTask[], nowPipelineGids: Iterable<string>, nowQi: Pick<OpenWtgTask, "site" | "wtg">[]): OpenWtgTask[] | null {
  const open = new Set(nowPipelineGids);
  const key = (t: Pick<OpenWtgTask, "site" | "wtg">) => (t.wtg?.trim() ? `${norm(t.site ?? "")}|${norm(t.wtg)}` : null);
  const inQi = new Set(nowQi.map(key).filter((k): k is string => k != null));
  const gone = prev.filter((t) => !open.has(t.gid));
  if (gone.length > BULK && gone.length > prev.length / 2) return null;
  return gone.filter((t) => {
    const k = key(t);
    return !k || !inQi.has(k);
  });
}

export const PACE_DAYS = 14;
/** Days of history needed before a pace is trusted. */
export const MIN_HISTORY_DAYS = 3;

export type ForecastState = "done" | "on_track" | "at_risk" | "late" | "stalled" | "measuring" | "no_etd" | "unknown";

export interface Forecast {
  state: ForecastState;
  /** WTGs still to do: being worked + quality issues. */
  remaining: number;
  /** WTGs finished per day, over the pace window. */
  perDay: number | null;
  /** Estimated finish (YYYY-MM-DD). */
  finish: string | null;
  /** Short text for the table, e.g. "Est. 18 Dec · 3 days after ETD". */
  text: string;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

export interface ForecastInput {
  /** The site's matched Asana site (null: none or several fit). */
  asanaSite: string | null;
  /** Only this inspection type ("External", …) when the priority site has one. */
  type?: string | null;
  remaining: number;
  etd: string | null;
  today: string;
  /** Finishes recorded so far (all sites). */
  done: { site: string | null; inspectionType?: string | null; doneOn: string }[];
  /** The first day finishes were recorded (null: none yet). */
  since: string | null;
}

export function forecastSite(x: ForecastInput): Forecast {
  const base = { remaining: x.remaining, perDay: null, finish: null };
  if (!x.asanaSite) return { ...base, state: "unknown", text: "" };
  if (x.remaining === 0) return { ...base, state: "done", text: "Nothing left in Asana" };
  if (!x.since || days(x.since, x.today) < MIN_HISTORY_DAYS) return { ...base, state: "measuring", text: "Measuring pace (needs a few days of syncs)" };
  const window = Math.min(PACE_DAYS, days(x.since, x.today));
  const from = addDays(x.today, -window);
  const key = norm(x.asanaSite);
  const want = x.type?.trim() ? norm(x.type) : null;
  const n = x.done.filter((d) => d.site && norm(d.site) === key && d.doneOn > from && d.doneOn <= x.today && (!want || norm(shortType(d.inspectionType ?? "")) === want)).length;
  if (n === 0) return { ...base, state: x.etd && x.etd < x.today ? "late" : "stalled", text: `No WTG finished in ${window} days` };
  const perDay = n / window;
  const finish = addDays(x.today, Math.ceil(x.remaining / perDay));
  // under one a day reads better per week ("1.5/week" rather than "0.21/day")
  const pace = perDay >= 1 ? `${perDay.toFixed(1).replace(/\.0$/, "")}/day` : `${(perDay * 7).toFixed(1).replace(/\.0$/, "")}/week`;
  if (!x.etd) return { ...base, state: "no_etd", perDay, finish, text: `Est. ${fmt(finish)} · ${pace}` };
  if (x.etd < x.today) return { ...base, state: "late", perDay, finish, text: `Est. ${fmt(finish)} · ${pace}` };
  const slip = days(x.etd, finish);
  return slip > 0
    ? { ...base, state: "at_risk", perDay, finish, text: `Est. ${fmt(finish)} · ${slip} day${slip === 1 ? "" : "s"} after ETD · ${pace}` }
    : { ...base, state: "on_track", perDay, finish, text: `Est. ${fmt(finish)} · on track · ${pace}` };
}
