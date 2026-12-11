import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { settingRow } from "../db/settings-snapshot";
import type { ParentInfo, PersonDays, StageRow } from "../analysts";
import { addDays, eachDay } from "./dates";
import type { Dataset } from "./metrics";
import type { StageSyncState } from "../asana/stage-store";

/** Stored stage subtasks, their WTG tasks' client and Insights link, and from which day completions are complete. */
export async function analystData(): Promise<{ rows: StageRow[]; parents: Map<string, ParentInfo>; trackedFrom: string | null; readAt: string | null }> {
  const db = await getDb();
  const t = schema.asanaStageTasks;
  const p = schema.asanaTasks;
  const [rows, wtgs, state] = await Promise.all([
    db
      .select({ gid: t.gid, stage: t.stage, parentGid: t.parentGid, wtgName: t.wtgName, inspectionType: t.inspectionType, team: t.team, section: t.section, status: t.status, statusSince: t.statusSince, assignee: t.assignee, assigneeEmail: t.assigneeEmail, assignedOn: t.assignedOn, createdOn: t.createdOn, dueOn: t.dueOn, completed: t.completed, completedOn: t.completedOn })
      .from(t),
    db.select({ gid: p.gid, client: p.client, insightsUrl: p.insightsUrl }).from(p).where(eq(p.board, "pipeline")),
    settingRow("asanaStages"),
  ]);
  const s = (state?.value ?? {}) as StageSyncState;
  return { rows, parents: new Map(wtgs.map((w) => [w.gid, { client: w.client, insightsUrl: w.insightsUrl }])), trackedFrom: s.trackedFrom ?? null, readAt: s.since ?? null };
}

const DAY_LABEL: Record<string, string> = { present: "Present", wfh: "WFH", training: "Training", half_leave: "Half day", leave: "Leave", lop: "LoP", week_off: "Week off", holiday: "Holiday", unknown: "Not set" };

/** Today's and tomorrow's attendance and present days in the pace window, from Calendar View. */
export function personDays(ds: Pick<Dataset, "calendar">, today: string, window: { from: string; to: string }): (key: string) => PersonDays {
  const tomorrow = addDays(today, 1);
  return (key) => {
    const t = ds.calendar.get(`${key}|${today}`);
    const n = ds.calendar.get(`${key}|${tomorrow}`);
    let presentDays = 0;
    for (const d of eachDay(window.from, window.to)) presentDays += ds.calendar.get(`${key}|${d}`)?.presence ?? 0;
    return { today: t ? DAY_LABEL[t.category] ?? t.rawCode : "No record", tomorrow: n ? DAY_LABEL[n.category] ?? n.rawCode : "No record", inToday: (t?.presence ?? 0) > 0, presentDays };
  };
}
