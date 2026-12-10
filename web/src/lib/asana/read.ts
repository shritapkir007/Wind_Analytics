import "server-only";
// Read-only Asana client: open tasks per section of the boards in ./boards.ts.
// Uses the personal access token in ASANA_TOKEN (Vercel → Settings → Environment Variables).

import { BOARDS, norm, type BoardSpec, type OpenTask } from "./boards";

const API = "https://app.asana.com/api/1.0";

export function asanaConfigured() {
  return Boolean(process.env.ASANA_TOKEN?.trim());
}

async function get<T>(path: string, attempt = 0): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${process.env.ASANA_TOKEN!.trim()}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 429 && attempt < 4) {
    const wait = Math.min(Number(res.headers.get("retry-after") ?? 5), 30);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return get<T>(path, attempt + 1);
  }
  if (!res.ok) {
    let detail = "";
    try {
      detail = ((await res.json()) as { errors?: { message?: string }[] }).errors?.[0]?.message ?? "";
    } catch {}
    const hint = res.status === 401 ? " — check ASANA_TOKEN in Vercel" : res.status === 403 || res.status === 404 ? " — the token's account cannot see this board" : "";
    throw new Error(`Asana ${res.status}${detail ? `: ${detail}` : ""}${hint}`);
  }
  return (await res.json()) as T;
}

let ownerCache: { at: number; v: { name: string | null; email: string | null } | { error: string } } | null = null;
/** Whose account ASANA_TOKEN belongs to (cached for an hour). null when no token is set. */
export async function asanaTokenOwner(): Promise<{ name: string | null; email: string | null } | { error: string } | null> {
  if (!asanaConfigured()) return null;
  if (ownerCache && Date.now() - ownerCache.at < 3_600_000) return ownerCache.v;
  let v: { name: string | null; email: string | null } | { error: string };
  try {
    const r = await get<{ data: { name?: string; email?: string } }>("/users/me?opt_fields=name,email");
    v = { name: r.data.name ?? null, email: r.data.email?.toLowerCase() ?? null };
  } catch (e) {
    v = { error: e instanceof Error ? e.message : String(e) };
  }
  ownerCache = { at: Date.now(), v };
  return v;
}

type Page<T> = { data: T[]; next_page: { offset: string } | null };

async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let offset: string | undefined;
  for (let i = 0; i < 400; i++) {
    const sep = path.includes("?") ? "&" : "?";
    const page = await get<Page<T>>(`${path}${sep}limit=100${offset ? `&offset=${encodeURIComponent(offset)}` : ""}`);
    out.push(...page.data);
    if (!page.next_page) break;
    offset = page.next_page.offset;
  }
  return out;
}

type RawTask = { gid: string; name?: string; created_at?: string; custom_fields?: { gid: string; display_value: string | null }[] };

/** Open (incomplete) top-level tasks of one board, with their section name. */
export async function readBoard(b: BoardSpec): Promise<OpenTask[]> {
  const sections = await all<{ gid: string; name: string }>(`/projects/${b.project}/sections?opt_fields=name`);
  const wanted = sections.filter((s) => {
    const n = norm(s.name);
    if (b.only) return b.only.includes(n);
    return !(b.skip ?? []).includes(n);
  });
  const fields = b.fields ? "name,created_at,custom_fields.gid,custom_fields.display_value" : "name,created_at";
  const out: OpenTask[] = [];
  for (const s of wanted) {
    const tasks = await all<RawTask>(`/tasks?section=${s.gid}&completed_since=now&opt_fields=${fields}`);
    for (const t of tasks)
      out.push({ gid: t.gid, name: t.name, createdAt: t.created_at, section: s.name, fields: Object.fromEntries((t.custom_fields ?? []).map((f) => [f.gid, f.display_value])) });
  }
  return out;
}

/** Every board, three at a time. A board that fails is reported and left out (its counts are not updated). */
export async function readAllBoards(): Promise<{ boards: Record<string, OpenTask[]>; errors: Record<string, string>; tasks: number }> {
  const boards: Record<string, OpenTask[]> = {};
  const errors: Record<string, string> = {};
  const queue = [...BOARDS];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let b = queue.shift(); b; b = queue.shift()) {
        try {
          boards[b.id] = await readBoard(b);
        } catch (e) {
          errors[b.id] = `${b.label}: ${(e as Error).message}`;
        }
      }
    }),
  );
  return { boards, errors, tasks: Object.values(boards).reduce((a, t) => a + t.length, 0) };
}

/** Every task (open and completed) of a missed-defect board. */
export async function readDefectBoard(b: import("./boards").DefectBoard): Promise<import("./boards").RawDefectTask[]> {
  return all(`/tasks?project=${b.project}&opt_fields=name,created_at,completed,assignee.name,memberships.project.gid,memberships.section.name,custom_fields.gid,custom_fields.display_value`);
}

const STAGE_FIELDS = "completed,completed_at,created_at,due_on,assignee.name,assignee.email,parent.gid,parent.name,memberships.project.gid,memberships.section.name,custom_fields.gid,custom_fields.display_value";

/**
 * Subtasks of one stage board: every open one (`open`), or every one changed since a time
 * (`changedSince`, which includes those completed since then).
 */
export async function readStageBoard(project: string, q: { open: true } | { changedSince: string }): Promise<import("./boards").RawStageTask[]> {
  const filter = "open" in q ? "completed_since=now" : `modified_since=${encodeURIComponent(q.changedSince)}`;
  return all(`/tasks?project=${project}&${filter}&opt_fields=${STAGE_FIELDS}`);
}
