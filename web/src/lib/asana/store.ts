import "server-only";
import { and, eq } from "drizzle-orm";
import { schema, type DB } from "../db";
import { nowIso, todayIST } from "../config";
import { TRACKERS } from "../pipeline";
import { countStages } from "./boards";
import { asanaConfigured, readAllBoards } from "./read";

/**
 * Read the Asana boards and store today's open-task counts per tracker stage (the day's latest count
 * replaces earlier ones). Boards that could not be read keep their previous rows.
 */
export async function syncAsana(db: DB): Promise<{ read: number; inserted: number; updated: number; deleted: number; error?: string } | null> {
  if (!asanaConfigured()) return null;
  const today = todayIST();
  const { boards, errors, tasks } = await readAllBoards();
  const known = Object.fromEntries(TRACKERS.map((t) => [t.id, t.stages.map((s) => s.id)]));
  const counts = countStages(boards, known);
  const at = nowIso();
  const trackers = [...new Set(counts.map((c) => c.tracker))];
  await db.transaction(async (tx) => {
    for (const t of trackers) await tx.delete(schema.asanaCounts).where(and(eq(schema.asanaCounts.tracker, t), eq(schema.asanaCounts.date, today)));
    if (counts.length) await tx.insert(schema.asanaCounts).values(counts.map((c) => ({ ...c, date: today, capturedAt: at })));
  });
  const err = Object.values(errors).join("; ");
  return { read: tasks, inserted: counts.length, updated: 0, deleted: 0, ...(err ? { error: err } : {}) };
}
