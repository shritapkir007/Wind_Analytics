"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useSyncWatch, type SyncWatch } from "./sync-watch";
import { useEffect, useState, type ReactNode } from "react";
import {
  BarChart3,
  Bell,
  Boxes,
  Flag,
  CheckCheck,
  PencilLine,
  UserCog,
  CalendarCheck2,
  ChevronDown,
  Gauge,
  ListFilter,
  ChevronsLeft,
  ChevronsRight,
  Database,
  LayoutDashboard,
  ListChecks,
  Menu,
  Moon,
  PackageCheck,
  Search,
  Settings,
  Sun,
  Users,
  UserCheck,
  X,
} from "lucide-react";

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard; show?: (n: NavInfo) => boolean };
/** pages: the hrefs this user may open (Settings → Page access); undefined = all. */
export type NavInfo = { mode: "sheets" | "app"; role: string; pending: number; pages?: string[] };
const visible = (nav: NavInfo) => (n: NavItem) => (!n.show || n.show(nav)) && (!nav.pages || nav.pages.includes(n.href));
const RANKS: Record<string, number> = { viewer: 0, lead: 1, manager: 2, admin: 3 };
const atLeast = (n: NavInfo, r: string) => (RANKS[n.role] ?? 0) >= RANKS[r];

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: Gauge },
  { href: "/asana", label: "Asana explorer", icon: ListFilter },
  { href: "/me", label: "My workspace", icon: PencilLine, show: (n) => n.mode === "app" },
  { href: "/approvals", label: "Approvals", icon: CheckCheck, show: (n) => n.mode === "app" && atLeast(n, "lead") },
  { href: "/inventory", label: "Inventory", icon: Boxes, show: (n) => n.mode === "app" && atLeast(n, "lead") },
  { href: "/priority", label: "Sites", icon: Flag },
  { href: "/analysts", label: "Analysts", icon: UserCheck },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** Detailed pages, folded under "More" so the sidebar stays short. */
const MORE: NavItem[] = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/attendance", label: "Attendance & Leaves", icon: CalendarCheck2 },
  { href: "/output", label: "Output & Deliveries", icon: PackageCheck },
  { href: "/tasks", label: "Tasks", icon: ListChecks },
  { href: "/employees", label: "Employee Performance", icon: Users },
  { href: "/people", label: "People & Teams", icon: UserCog, show: (n) => atLeast(n, "manager") },
  { href: "/data-sources", label: "Data & Activity", icon: Database },
];

const KEEP = ["preset", "from", "to", "section", "employee"];

function NavLinks({ collapsed, alertCount, nav, onNavigate }: { collapsed: boolean; alertCount: number; nav: NavInfo; onNavigate?: () => void }) {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of KEEP) {
    const v = sp.get(k);
    if (v) keep.set(k, v);
  }
  const q = keep.toString();
  const isActive = (href: string) => path === href || path.startsWith(`${href}/`);
  const more = MORE.filter(visible(nav));
  const inMore = more.some((m) => isActive(m.href));
  const [openMore, setOpenMore] = useState(false);
  useEffect(() => {
    try {
      setOpenMore(localStorage.getItem("wind.more") === "open");
    } catch {}
  }, []);
  const showMore = openMore || inMore;
  const toggleMore = () =>
    setOpenMore((o) => {
      try {
        localStorage.setItem("wind.more", o ? "closed" : "open");
      } catch {}
      return !o;
    });
  const item = ({ href, label, icon: Icon }: NavItem) => {
    const active = isActive(href);
    return (
      <Link
        key={href}
        href={`${href}${q ? `?${q}` : ""}`}
        onClick={onNavigate}
        title={collapsed ? label : undefined}
        aria-current={active ? "page" : undefined}
        className={`group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[13.5px] font-medium transition ${active ? "nav-active text-white" : "text-sidebar-ink hover:bg-white/[0.06] hover:text-white"}`}
      >
        {active && <span className="nav-active-bar absolute top-2 bottom-2 left-0 w-[3px] rounded-r" aria-hidden />}
        <Icon size={18} className={`shrink-0 transition ${active ? "text-[#9cc0ff]" : "opacity-80 group-hover:opacity-100"}`} aria-hidden />
        {!collapsed && <span className="truncate">{label}</span>}
        {href === "/approvals" && nav.pending > 0 && (
          <span className={`tnum ml-auto rounded-full bg-warning px-1.5 text-[11px] leading-5 font-semibold text-ink ${collapsed ? "absolute top-1 right-1 px-1 text-[10px] leading-4" : ""}`}>{nav.pending > 99 ? "99+" : nav.pending}</span>
        )}
        {href === "/alerts" && alertCount > 0 && (
          <span className={`tnum ml-auto rounded-full bg-critical px-1.5 text-[11px] leading-5 font-semibold text-white ${collapsed ? "absolute top-1 right-1 px-1 text-[10px] leading-4" : ""}`}>{alertCount > 99 ? "99+" : alertCount}</span>
        )}
      </Link>
    );
  };
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 px-2">
      {NAV.filter(visible(nav)).map(item)}
      <button
        type="button"
        onClick={toggleMore}
        aria-expanded={showMore}
        className="mt-3 flex h-8 items-center gap-2 rounded-lg px-3 text-[11.5px] font-semibold tracking-wide text-sidebar-ink/70 uppercase hover:text-white"
        title={collapsed ? "More pages" : undefined}
      >
        <ChevronDown size={14} className={`shrink-0 transition ${showMore ? "" : "-rotate-90"}`} aria-hidden />
        {!collapsed && "More"}
      </button>
      {showMore && more.map(item)}
    </nav>
  );
}

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={`flex h-16 items-center ${collapsed ? "justify-center px-2" : "gap-3 px-4"}`}>
      {collapsed ? (
        <Image src="/brand/zeitview-mark.png" alt="Zeitview Wind Ops" width={233} height={114} className="h-auto w-9" priority />
      ) : (
        <span className="flex min-w-0 flex-col gap-1">
          <Image src="/brand/zeitview-logo-white.png" alt="Zeitview" width={690} height={240} className="h-[30px] w-auto self-start" priority />
          <span className="flex items-center gap-1.5 text-[11px] font-medium tracking-[0.12em] text-sidebar-ink uppercase">
            <span className="h-1 w-1 rounded-full bg-accent" aria-hidden />
            Wind Ops
          </span>
        </span>
      )}
    </div>
  );
}

export function Shell({
  children,
  user,
  sync,
  alertCount,
  nav,
}: {
  children: ReactNode;
  user: { name: string; email: string; role: string };
  sync: { label: string; tone: "good" | "warning" | "critical"; title: string; watch?: SyncWatch };
  alertCount: number;
  nav: NavInfo;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("wind.sidebar") === "collapsed");
      const t = localStorage.getItem("wind.theme") as "light" | "dark" | null;
      if (t) {
        document.documentElement.dataset.theme = t;
        setTheme(t);
      }
    } catch {}
  }, []);
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("wind.sidebar", c ? "expanded" : "collapsed");
      } catch {}
      return !c;
    });
  };
  const toggleTheme = () => {
    const cur = theme ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem("wind.theme", next);
    } catch {}
  };
  const syncing = useSyncWatch(sync.watch);
  const dot = sync.tone === "good" ? "bg-[var(--good-mark)]" : sync.tone === "warning" ? "bg-warning" : "bg-critical";

  return (
    <div className="flex min-h-screen">
      {/* desktop sidebar */}
      <aside className={`sidebar-bg sticky top-0 hidden h-screen shrink-0 flex-col bg-sidebar transition-[width] duration-200 lg:flex ${collapsed ? "w-[68px]" : "w-[248px]"}`}>
        <Brand collapsed={collapsed} />
        <div className="flex-1 overflow-y-auto py-2">
          <NavLinks collapsed={collapsed} alertCount={alertCount} nav={nav} />
        </div>
        <button type="button" onClick={toggleCollapsed} className="m-2 flex h-9 items-center gap-2 rounded-xl px-3 text-[12.5px] text-sidebar-ink hover:bg-white/[0.06] hover:text-white" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          {!collapsed && "Collapse"}
        </button>
      </aside>

      {/* mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="sidebar-bg absolute inset-y-0 left-0 flex w-[270px] flex-col bg-sidebar fade-in">
            <div className="flex items-center justify-between pr-2">
              <Brand collapsed={false} />
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-sidebar-ink hover:bg-sidebar-2" aria-label="Close navigation">
                <X size={18} />
              </button>
            </div>
            <NavLinks collapsed={false} alertCount={alertCount} nav={nav} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-line px-4 md:px-6">
          <button type="button" onClick={() => setOpen(true)} className="rounded-lg p-2 text-ink-2 hover:bg-surface-2 lg:hidden" aria-label="Open navigation">
            <Menu size={18} />
          </button>
          <form action="/search" className="relative max-w-md flex-1" role="search">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
            <label htmlFor="global-search" className="sr-only">
              Search employees, IDs, tasks, leave requests, processes or dates
            </label>
            <input id="global-search" name="q" placeholder="Search name, ID, task, leave, process, date…" className="h-9 w-full rounded-xl border border-line bg-surface/80 pr-3 pl-9 text-[13px] text-ink shadow-[inset_0_1px_2px_rgba(16,24,40,0.04)] transition placeholder:text-muted focus:border-accent focus:bg-surface focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_16%,transparent)] focus:outline-none" />
          </form>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/data-sources" title={sync.title} className="hidden items-center gap-2 rounded-full border border-line bg-surface/70 px-3 py-1.5 text-[12px] font-medium text-ink-2 shadow-card transition hover:bg-surface sm:flex">
              <span className={`h-2 w-2 rounded-full ${dot} ring-[3px] ring-[color-mix(in_srgb,var(--ink)_7%,transparent)]`} aria-hidden />
              <span className="sr-only">Sync status:</span>
              {syncing ? "Syncing…" : sync.label}
            </Link>
            <button type="button" onClick={toggleTheme} className="rounded-xl border border-transparent p-2 text-ink-2 transition hover:border-line hover:bg-surface" aria-label="Toggle dark mode">
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg p-1 hover:bg-surface-2 [&::-webkit-details-marker]:hidden" aria-label="Account">
                <span className="brand-grad flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-semibold text-white ring-2 ring-surface shadow-[0_4px_12px_-4px_color-mix(in_srgb,var(--accent)_70%,transparent)]">
                  {user.name
                    .split(/\s+/)
                    .map((s) => s[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase()}
                </span>
              </summary>
              <div className="fade-in absolute right-0 mt-2 w-60 rounded-2xl border border-line bg-surface p-3 shadow-lift">
                <p className="text-[13px] font-medium text-ink">{user.name}</p>
                <p className="truncate text-[12px] text-ink-2">{user.email}</p>
                <p className="mt-1 text-[12px] text-muted capitalize">Role: {user.role}</p>
                <Link href="/logout" className="mt-3 block rounded-lg border border-line-strong px-3 py-1.5 text-center text-[12.5px] font-medium text-ink hover:bg-surface-2">
                  Sign out
                </Link>
              </div>
            </details>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 md:px-6">{children}</main>
      </div>
    </div>
  );
}
