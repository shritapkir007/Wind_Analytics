import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { nowIso } from "../config";
import { resolveAccess, type PageAccess } from "../page-access";

/** The page-access table an admin saved (or the defaults), once per request. */
export const getPageAccess = cache(async (): Promise<PageAccess> => {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "pageAccess"));
  return resolveAccess(row?.value);
});

export async function savePageAccess(access: PageAccess, by: string) {
  const db = await getDb();
  const value = resolveAccess(access);
  await db
    .insert(schema.settings)
    .values({ key: "pageAccess", value, updatedBy: by, updatedAt: nowIso() })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: by, updatedAt: nowIso() } });
  return value;
}
