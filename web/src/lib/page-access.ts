// Page access (decision 9 Dec 2026): an admin chooses, page by page, which roles may open it.
// Admins always see every page. Dashboard and Settings are always open (no one can be locked
// out). A page that needs a minimum role for what it does (Approvals, Inventory: lead; People &
// Teams: manager) can never be opened below that role, whatever is ticked. The defaults are what
// the app did before, so nothing changes until an admin edits the table.
// Pure, safe to import anywhere (also in the client sidebar).

export type Role = "viewer" | "lead" | "manager" | "admin";
const RANK: Record<Role, number> = { viewer: 0, lead: 1, manager: 2, admin: 3 };
/** The roles an admin chooses for (admins always have access). */
export const ACCESS_ROLES = ["viewer", "lead", "manager"] as const;
export type AccessRole = (typeof ACCESS_ROLES)[number];

export interface PageSpec {
  id: string;
  href: string;
  label: string;
  group: "Main" | "More";
  /** The lowest role the page can ever be opened by. */
  floor: AccessRole;
  /** Always open to every role it allows (cannot be turned off). */
  locked?: boolean;
  note?: string;
}

export const PAGES: PageSpec[] = [
  { id: "dashboard", href: "/dashboard", label: "Dashboard", group: "Main", floor: "viewer", locked: true, note: "Always open: the home page" },
  { id: "asana", href: "/asana", label: "Asana explorer", group: "Main", floor: "viewer" },
  { id: "me", href: "/me", label: "My workspace", group: "Main", floor: "viewer", note: "Only with in-app data entry" },
  { id: "approvals", href: "/approvals", label: "Approvals", group: "Main", floor: "lead", note: "Leads and up; only with in-app data entry" },
  { id: "inventory", href: "/inventory", label: "Inventory", group: "Main", floor: "lead", note: "Leads and up; only with in-app data entry" },
  { id: "priority", href: "/priority", label: "Sites", group: "Main", floor: "viewer" },
  { id: "analysts", href: "/analysts", label: "Analysts", group: "Main", floor: "viewer", note: "Who has which WTG in Asana" },
  { id: "reports", href: "/reports", label: "Reports", group: "Main", floor: "viewer", note: "Also the report downloads" },
  { id: "alerts", href: "/alerts", label: "Alerts", group: "Main", floor: "viewer" },
  { id: "settings", href: "/settings", label: "Settings", group: "Main", floor: "viewer", locked: true, note: "Always open: only admins can change anything" },
  { id: "overview", href: "/overview", label: "Overview", group: "More", floor: "viewer" },
  { id: "attendance", href: "/attendance", label: "Attendance & Leaves", group: "More", floor: "viewer" },
  { id: "output", href: "/output", label: "Output & Deliveries", group: "More", floor: "viewer" },
  { id: "tasks", href: "/tasks", label: "Tasks", group: "More", floor: "viewer" },
  { id: "employees", href: "/employees", label: "Employee Performance", group: "More", floor: "viewer", note: "Also each person's profile and Compare" },
  { id: "people", href: "/people", label: "People & Teams", group: "More", floor: "manager", note: "Managers and up" },
  { id: "data-sources", href: "/data-sources", label: "Data & Activity", group: "More", floor: "viewer" },
];

export type PageId = string;
/** Stored by admins: page id → roles allowed (admins are implied). Missing pages use the default. */
export type PageAccess = Record<PageId, AccessRole[]>;

const allowedByFloor = (p: PageSpec) => ACCESS_ROLES.filter((r) => RANK[r] >= RANK[p.floor]);

/** What the app did before page access existed: every page open to every role its floor allows. */
export function defaultAccess(): PageAccess {
  return Object.fromEntries(PAGES.map((p) => [p.id, allowedByFloor(p)]));
}

/** Stored settings made safe: unknown pages and roles dropped, floors and locked pages enforced. */
export function resolveAccess(stored: unknown): PageAccess {
  const s = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  const out: PageAccess = {};
  for (const p of PAGES) {
    const floor = allowedByFloor(p);
    const v = s[p.id];
    out[p.id] = p.locked || !Array.isArray(v) ? floor : floor.filter((r) => v.includes(r));
  }
  return out;
}

export const pageById = (id: string) => PAGES.find((p) => p.id === id);

/** The page a path belongs to ("/employees/AB12" → employees); undefined for pages not listed. */
export function pageForPath(path: string): PageSpec | undefined {
  return PAGES.find((p) => path === p.href || path.startsWith(`${p.href}/`));
}

/** Whether this role may open the page (admins always; unknown pages are open). */
export function canOpen(access: PageAccess, role: string, id: string): boolean {
  if (role === "admin") return true;
  const p = pageById(id);
  if (!p) return true;
  return (access[p.id] ?? allowedByFloor(p)).includes(role as AccessRole);
}

/** The hrefs this role may open (for the sidebar and quick links). */
export function openHrefs(access: PageAccess, role: string): string[] {
  return PAGES.filter((p) => canOpen(access, role, p.id)).map((p) => p.href);
}

/** Whether a link (path with an optional query) goes to a page this role may open. */
export function canOpenHref(access: PageAccess, role: string, href: string): boolean {
  const p = pageForPath(href.split(/[?#]/)[0]);
  return !p || canOpen(access, role, p.id);
}
