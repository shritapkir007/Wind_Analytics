import "server-only";
import { and, eq, lt, notInArray, sql } from "drizzle-orm";
import { schema, type DB } from "../db";
import { nowIso } from "../config";
import { STAGE_BOARDS, istDate, toStageTask, type StageTask } from "./boards";
import { readStageBoard } from "./read";

/** First read: subtasks completed in the last BACKFILL_DAYS. */
export const BACKFILL_DAYS = 14;
/** Every open subtask is re-read this often, so deleted or moved ones disappear. */
export const FULL_EVERY_MS = 2 * 60 * 60 * 1000;
/** Completed subtasks older than this are dropped. */
export const KEEP_DAYS = 120;
/** Each changed-since read starts a little before the previous read began. */
const OVERLAP_MS = 5 * 60 * 1000;

/** since: start of the last complete read; fullAt: last full read of open subtasks; trackedFrom: completions are complete from this IST date. */
export type StageSyncState = { since?: string; fullAt?: string; trackedFrom?: string };
type State = StageSyncState;

/**
 * Stage subtasks (Prescreen / Analysis / FQC - Wind) into asana_stage_tasks: what changed since the
 * last read (incl. completions), plus every open subtask every two hours. The read time only moves
 * on when every board was read, so nothing is skipped after a failure.
 */
export async function syncStageBoards(db: DB, now = new Date()): Promise<{ read: number; errors: Record<string, string> }> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "asanaStages"));
  const state = (row?.value ?? {}) as State;
  const startedAt = now.toISOString();
  const since = state.since ? new Date(Date.parse(state.since) - OVERLAP_MS).toISOString() : new Date(now.getTime() - BACKFILL_DAYS * 86_400_000).toISOString();
  const full = !state.fullAt || now.getTime() - Date.parse(state.fullAt) >= FULL_EVERY_MS;
  const errors: Record<string, string> = {};
  const at = nowIso();
  let read = 0;

  await Promise.all(
    STAGE_BOARDS.map(async (b) => {
      try {
        const [changed, open] = await Promise.all([readStageBoard(b.project, { changedSince: since }), full ? readStageBoard(b.project, { open: true }) : Promise.resolve(null)]);
        const rows = new Map<string, StageTask>();
        for (const t of changed) rows.set(t.gid, toStageTask(b.id, b.project, t));
        for (const t of open ?? []) if (!rows.has(t.gid)) rows.set(t.gid, toStageTask(b.id, b.project, t));
        read += rows.size;
        await upsert(db, [...rows.values()], at, istDate(startedAt));
        // a full read knows every open subtask: stored open ones it did not see were deleted or moved
        if (open) {
          const seen = [...rows.keys()];
          const stillOpen = and(eq(schema.asanaStageTasks.stage, b.id), eq(schema.asanaStageTasks.completed, false));
          await db.delete(schema.asanaStageTasks).where(seen.length ? and(stillOpen, notInArray(schema.asanaStageTasks.gid, seen)) : stillOpen);
        }
      } catch (e) {
        errors[`stage_${b.id}`] = `${b.label}: ${(e as Error).message}`;
      }
    }),
  );
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  await db.delete(schema.asanaStageTasks).where(and(eq(schema.asanaStageTasks.completed, true), lt(schema.asanaStageTasks.completedOn, cutoff)));
  if (!Object.keys(errors).length) {
    const value: State = { since: startedAt, fullAt: full ? startedAt : state.fullAt, trackedFrom: state.trackedFrom ?? istDate(since) };
    await db
      .insert(schema.settings)
      .values({ key: "asanaStages", value, updatedBy: "Asana", updatedAt: at })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: at } });
  }
  return { read, errors };
}

/**
 * Asana does not say when the status changed, so status_since is the day this app first saw the
 * current status: kept while the status stays, reset when it changes.
 */
async function upsert(db: DB, rows: StageTask[], at: string, today: string) {
  const t = schema.asanaStageTasks;
  const cols = ["stage", "parentGid", "wtgName", "inspectionType", "team", "section", "status", "assignee", "assigneeEmail", "assignedOn", "createdOn", "dueOn", "completed", "completedAt", "completedOn", "syncedAt"] as const;
  const set = {
    ...Object.fromEntries(cols.map((c) => [c, sql.raw(`excluded."${t[c].name}"`)])),
    statusSince: sql.raw(`CASE WHEN "asana_stage_tasks"."status" IS DISTINCT FROM excluded."status" THEN excluded."status_since" ELSE COALESCE("asana_stage_tasks"."status_since", excluded."status_since") END`),
  };
  for (let i = 0; i < rows.length; i += 500)
    await db
      .insert(t)
      .values(rows.slice(i, i + 500).map((r) => ({ ...r, statusSince: today, syncedAt: at })))
      .onConflictDoUpdate({ target: t.gid, set });
}
