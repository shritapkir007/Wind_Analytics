import "server-only";
import path from "node:path";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;

const g = globalThis as unknown as { __windDb?: Promise<DB> };

const MIGRATIONS = path.join(process.cwd(), "drizzle");

async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const { Pool } = (await import("pg")).default;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error("DATABASE_URL is not a valid URL. Check for spaces, a leftover [YOUR-PASSWORD], or special characters in the password.");
    }
    const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
    // Encryption is set here, not from the URL: cloud databases are always encrypted (as before,
    // without certificate pinning); "sslmode=disable" in the URL turns it off.
    const sslmode = parsed.searchParams.get("sslmode");
    parsed.searchParams.delete("sslmode");
    const pool = new Pool({
      connectionString: parsed.toString(),
      ssl: local || sslmode === "disable" ? false : { rejectUnauthorized: false },
      // Supabase's session pooler allows only pool_size (15) connections in total, shared by every
      // running copy of every page. Keep each copy small and give idle connections back quickly.
      max: Number(process.env.DB_POOL_MAX ?? (process.env.VERCEL ? 3 : 5)),
      idleTimeoutMillis: Number(process.env.DB_IDLE_MS ?? 5_000),
      connectionTimeoutMillis: 15_000,
      maxLifetimeSeconds: 600,
    });
    pool.on("error", (e) => console.error("idle database connection error", e.message));
    // Vercel pauses functions between requests; without this, a paused copy keeps its idle
    // connections open and the pooler runs out ("EMAXCONNSESSION max clients reached").
    if (process.env.VERCEL) {
      const { attachDatabasePool } = await import("@vercel/functions");
      attachDatabasePool(pool);
    }
    const db = drizzle(pool, { schema });
    if (process.env.DB_AUTO_MIGRATE !== "0") {
      // Several copies of the app can start at once (Vercel runs one per page). A session-level
      // advisory lock makes them apply pending migrations one at a time; the others wait, then find
      // nothing left to do. Without it the second copy fails with "relation … already exists".
      const lock = await pool.connect();
      try {
        await lock.query("select pg_advisory_lock(727274001)");
        await migrate(db, { migrationsFolder: MIGRATIONS });
      } finally {
        await lock.query("select pg_advisory_unlock(727274001)").catch(() => {});
        lock.release();
      }
    }
    return db;
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_EMBEDDED_DB !== "1") {
    throw new Error("DATABASE_URL is not set. Configure the Postgres connection string (see web/README.md).");
  }
  // Local development: embedded Postgres (PGlite) stored on disk.
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  if (dir !== ":memory:") (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir === ":memory:" ? undefined : dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as DB;
}

export function getDb(): Promise<DB> {
  if (!g.__windDb) g.__windDb = connect().catch((e) => {
    g.__windDb = undefined;
    throw e;
  });
  return g.__windDb;
}

export { schema };

/**
 * Human-readable cause of a database error (drizzle wraps the driver error, which holds the
 * useful part, e.g. "password authentication failed"). Never includes the connection string.
 */
export function describeDbError(e: unknown): string {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let i = 0; cur && i < 4; i++) {
    const err = cur as { message?: string; code?: string; cause?: unknown };
    if (err.message) parts.push(err.code ? `${err.message} (${err.code})` : err.message);
    cur = err.cause;
  }
  const url = process.env.DATABASE_URL;
  let text = parts.filter((p, i) => parts.indexOf(p) === i).join(" ← ");
  if (url) {
    text = text.split(url).join("[DATABASE_URL]");
    try {
      const pw = decodeURIComponent(new URL(url).password);
      if (pw.length >= 4) text = text.split(pw).join("[password]");
    } catch {}
  }
  return text.replace(/postgres(ql)?:\/\/[^\s"]+/g, "[connection string]");
}

export class DbTimeoutError extends Error {
  constructor(what: string, ms: number) {
    super(`The database did not answer within ${Math.round(ms / 1000)} s (${what}). Check the Supabase project status and DATABASE_URL, then try again.`);
    this.name = "DbTimeoutError";
  }
}

/** Fail fast instead of letting a stuck query run into the platform's 300 s function limit. */
export async function withDbTimeout<T>(p: Promise<T>, what: string, ms = Number(process.env.DB_QUERY_TIMEOUT_MS ?? 25_000)): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DbTimeoutError(what, ms)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Short, readable error for the UI and sync log: the driver's own reason (e.g. "duplicate key
 * value violates unique constraint …") instead of drizzle's "Failed query: <whole SQL>" wrapper.
 */
export function shortDbError(e: unknown, max = 400): string {
  const chain: { message?: string; code?: string; detail?: string }[] = [];
  let cur: unknown = e;
  for (let i = 0; cur && i < 5; i++) {
    chain.push(cur as never);
    cur = (cur as { cause?: unknown }).cause;
  }
  const root = [...chain].reverse().find((x) => x.message && !/^Failed query:/.test(x.message)) ?? chain[0] ?? {};
  let text = `${root.message ?? String(e)}${root.detail ? ` — ${root.detail}` : ""}${root.code ? ` (${root.code})` : ""}`;
  text = describeDbError({ message: text });
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
