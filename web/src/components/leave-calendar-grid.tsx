"use client";

import Link from "next/link";
import { weekday } from "@/lib/domain/dates";
import { STATES, type CalendarRow } from "@/lib/calendar-states";



/**
 * The people × days grid, drawn in the browser from the compact rows (a month for the whole team
 * is ~1,100 cells: sending them as markup made the Attendance page ~10× heavier on every filter change).
 */
export function LeaveCalendarGrid({ days, today, rows }: { days: string[]; today: string; rows: CalendarRow[] }) {
  return (
    <div className="relative max-h-[560px] overflow-auto rounded-xl border border-line">
      <table className="border-separate border-spacing-0 text-[11px]">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-20 min-w-[170px] border-b border-line bg-surface-2 px-3 py-1.5 text-left text-[12px] font-medium text-ink-2">Employee</th>
            {days.map((d) => {
              const wd = weekday(d);
              return (
                <th key={d} className={`sticky top-0 z-10 min-w-[26px] border-b border-line bg-surface-2 px-0 py-1 text-center font-medium ${d === today ? "text-accent" : wd === 0 || wd === 6 ? "text-muted" : "text-ink-2"}`}>
                  <div>{Number(d.slice(8))}</div>
                  <div className="text-[9.5px] font-normal">{"SMTWTFS"[wd]}</div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.href}>
              <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-3 py-1 text-left text-[12px] font-medium whitespace-nowrap text-ink">
                <Link href={r.href} className="hover:text-accent">
                  {r.name}
                </Link>
              </th>
              {days.map((d, i) => {
                const leg = STATES[r.s[i]];
                const detail = r.t[i];
                const title = `${r.name} · ${d} · ${leg?.key === "pending" ? `pending ${detail ?? ""} request` : detail || (leg ? leg.label : "no record")}`;
                return (
                  <td key={d} className={`border-b border-line p-[2px] ${d === today ? "bg-accent-soft" : ""}`}>
                    <span title={title} className="flex h-[22px] w-[22px] items-center justify-center rounded-[4px] text-[9.5px] font-semibold text-ink" style={{ background: leg?.color ?? "transparent", outline: leg ? undefined : "1px dashed var(--border-strong)" }}>
                      {leg?.code}
                      <span className="sr-only">{title}</span>
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
