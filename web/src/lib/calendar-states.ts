/** Leave-calendar cell states, shared by the server (which encodes them) and the browser grid. */
export const STATES: Record<string, { key: string; label: string; color: string; code: string }> = {
  p: { key: "present", label: "Present", color: "var(--cal-present)", code: "" },
  w: { key: "wfh", label: "WFH", color: "var(--cal-wfh)", code: "W" },
  t: { key: "training", label: "Training", color: "var(--cal-training)", code: "T" },
  l: { key: "leave", label: "Approved leave", color: "var(--cal-leave)", code: "L" },
  h: { key: "half_leave", label: "Half-day leave", color: "var(--cal-half)", code: "½" },
  q: { key: "pending", label: "Pending leave", color: "var(--cal-pending)", code: "P" },
  a: { key: "absent", label: "Absent (LoP)", color: "var(--cal-absent)", code: "A" },
  o: { key: "week_off", label: "Week off", color: "var(--cal-off)", code: "" },
  x: { key: "holiday", label: "Holiday", color: "var(--cal-holiday)", code: "H" },
};

/** One row of the calendar, sent compactly: one state letter per day, plus the sheet code where it says more. */
export interface CalendarRow {
  name: string;
  href: string;
  /** One char per day: a key of STATES, or "." for no record. */
  s: string;
  /** Day index → text shown on hover (the Calendar View code, or the pending request's leave type). */
  t: Record<number, string>;
}
