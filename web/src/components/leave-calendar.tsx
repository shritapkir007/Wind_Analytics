import { LeaveCalendarGrid } from "./leave-calendar-grid";
import { STATES, type CalendarRow } from "@/lib/calendar-states";
import type { Dataset } from "@/lib/domain/metrics";
import { isPendingLeave } from "@/lib/domain/metrics";
import { eachDay } from "@/lib/domain/dates";
import type { Employee } from "@/lib/types";

export const CAL_LEGEND: { key: string; label: string; color: string; code: string }[] = [
  { key: "present", label: "Present", color: "var(--cal-present)", code: "" },
  { key: "wfh", label: "WFH", color: "var(--cal-wfh)", code: "W" },
  { key: "training", label: "Training", color: "var(--cal-training)", code: "T" },
  { key: "leave", label: "Approved leave", color: "var(--cal-leave)", code: "L" },
  { key: "half_leave", label: "Half-day leave", color: "var(--cal-half)", code: "½" },
  { key: "pending", label: "Pending leave", color: "var(--cal-pending)", code: "P" },
  { key: "absent", label: "Absent (LoP)", color: "var(--cal-absent)", code: "A" },
  { key: "week_off", label: "Week off", color: "var(--cal-off)", code: "" },
  { key: "holiday", label: "Holiday", color: "var(--cal-holiday)", code: "H" },
];
const LETTER: Record<string, string> = Object.fromEntries(Object.entries(STATES).map(([c, v]) => [v.key, c]));

/**
 * People × days matrix for one month. Colours and a letter code (so state is never colour-only).
 * "Pending leave" = a request not yet approved/declined covering a day the calendar shows as working.
 */
export function LeaveCalendar({ ds, people, from, to, linkQs }: { ds: Dataset; people: Employee[]; from: string; to: string; linkQs: string }) {
  const days = [...eachDay(from, to)];
  const pending = new Map<string, string>();
  for (const l of ds.leave) {
    if (!isPendingLeave(l) || !l.startDate || !l.endDate) continue;
    for (const d of eachDay(l.startDate < from ? from : l.startDate, l.endDate > to ? to : l.endDate)) pending.set(`${l.employeeKey}|${d}`, l.leaveType);
  }
  const state = (k: string, d: string) => {
    const c = ds.calendar.get(`${k}|${d}`);
    if (!c) return null;
    if (c.category === "lop") return "absent";
    if ((c.category === "present" || c.category === "wfh") && pending.has(`${k}|${d}`)) return "pending";
    if (c.category === "unknown") return "absent";
    return c.category;
  };
  const rows: CalendarRow[] = people.map((e) => {
    const t: Record<number, string> = {};
    let str = "";
    days.forEach((d, i) => {
      const st = state(e.key, d);
      str += (st && LETTER[st]) || ".";
      const text = st === "pending" ? pending.get(`${e.key}|${d}`) : ds.calendar.get(`${e.key}|${d}`)?.rawCode;
      if (text) t[i] = text;
    });
    return { name: e.name, href: `/employees/${encodeURIComponent(e.key)}${linkQs}`, s: str, t };
  });
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Legend">
        {CAL_LEGEND.map((l) => (
          <li key={l.key} className="flex items-center gap-1.5 text-[12px] text-ink-2">
            <span className="flex h-4 w-4 items-center justify-center rounded-[4px] text-[9px] font-semibold text-ink" style={{ background: l.color }} aria-hidden>
              {l.code}
            </span>
            {l.label}
          </li>
        ))}
      </ul>
      <LeaveCalendarGrid days={days} today={ds.today} rows={rows} />
    </div>
  );
}
