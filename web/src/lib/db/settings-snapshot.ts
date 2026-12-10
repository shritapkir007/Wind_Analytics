import "server-only";
import { cache } from "react";
import { getDb, schema, type DB } from "./index";

export type SettingRow = typeof schema.settings.$inferSelect;

/**
 * Every row of the small `settings` table, read once per page render (it holds a handful of keys:
 * app, processTargets, pageAccess, dataMode, dataVersion, asanaDoneSince). Pages used to read it
 * one key at a time, 7–8 round trips per page. React's cache only memoises during a render, so
 * server actions and API routes still read fresh values after a save.
 */
export const settingsSnapshot = cache(async (): Promise<Map<string, SettingRow>> => {
  const db = await getDb();
  const rows = await db.select().from(schema.settings);
  return new Map(rows.map((r) => [r.key, r]));
});

/** One setting row: from the per-render snapshot, or read fresh when a db/transaction is given. */
export async function settingRow(key: string, db?: DB): Promise<SettingRow | undefined> {
  if (!db) return (await settingsSnapshot()).get(key);
  const { eq } = await import("drizzle-orm");
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  return row;
}
