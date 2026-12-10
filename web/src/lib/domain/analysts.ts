import "server-only";
import { getDb, schema } from "../db";
import { settingRow } from "../db/settings-snapshot";
import type { StageRow } from "../analysts";
import type { StageSyncState } from "../asana/stage-store";

/** Stored stage subtasks, and from which day Asana completions are complete. */
export async function analystData(): Promise<{ rows: StageRow[]; trackedFrom: string | null; readAt: string | null }> {
  const db = await getDb();
  const t = schema.asanaStageTasks;
  const [rows, state] = await Promise.all([
    db
      .select({ gid: t.gid, stage: t.stage, parentGid: t.parentGid, wtgName: t.wtgName, inspectionType: t.inspectionType, team: t.team, section: t.section, status: t.status, assignee: t.assignee, assigneeEmail: t.assigneeEmail, assignedOn: t.assignedOn, dueOn: t.dueOn, completed: t.completed, completedOn: t.completedOn })
      .from(t),
    settingRow("asanaStages"),
  ]);
  const s = (state?.value ?? {}) as StageSyncState;
  return { rows, trackedFrom: s.trackedFrom ?? null, readAt: s.since ?? null };
}
