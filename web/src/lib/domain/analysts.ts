import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { settingRow } from "../db/settings-snapshot";
import type { ParentInfo, StageRow } from "../analysts";
import type { StageSyncState } from "../asana/stage-store";

/** Stored stage subtasks, their WTG tasks' client and Insights link, and from which day completions are complete. */
export async function analystData(): Promise<{ rows: StageRow[]; parents: Map<string, ParentInfo>; trackedFrom: string | null; readAt: string | null }> {
  const db = await getDb();
  const t = schema.asanaStageTasks;
  const p = schema.asanaTasks;
  const [rows, wtgs, state] = await Promise.all([
    db
      .select({ gid: t.gid, stage: t.stage, parentGid: t.parentGid, wtgName: t.wtgName, inspectionType: t.inspectionType, team: t.team, section: t.section, status: t.status, assignee: t.assignee, assigneeEmail: t.assigneeEmail, assignedOn: t.assignedOn, createdOn: t.createdOn, dueOn: t.dueOn, completed: t.completed, completedOn: t.completedOn })
      .from(t),
    db.select({ gid: p.gid, client: p.client, insightsUrl: p.insightsUrl }).from(p).where(eq(p.board, "pipeline")),
    settingRow("asanaStages"),
  ]);
  const s = (state?.value ?? {}) as StageSyncState;
  return { rows, parents: new Map(wtgs.map((w) => [w.gid, { client: w.client, insightsUrl: w.insightsUrl }])), trackedFrom: s.trackedFrom ?? null, readAt: s.since ?? null };
}
