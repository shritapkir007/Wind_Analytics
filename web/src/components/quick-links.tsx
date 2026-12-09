// One-click access from the Dashboard to every detailed view, carrying the dashboard's filters.
import Link from "next/link";
import { BarChart3, Bell, Boxes, CalendarCheck2, CheckCheck, Flag, ListChecks, ListFilter, PackageCheck, PencilLine, Users } from "lucide-react";

const RANK: Record<string, number> = { viewer: 0, lead: 1, manager: 2, admin: 3 };

/** pages: the hrefs this user may open (Settings → Page access); undefined = all. */
export function QuickLinks({ query, mode, role, pages }: { query: string; mode: "sheets" | "app"; role: string; pages?: string[] }) {
  const lead = (RANK[role] ?? 0) >= 1;
  const links = [
    { href: "/attendance", label: "Attendance & leave", icon: CalendarCheck2, keep: true },
    { href: "/output", label: "Output & deliveries", icon: PackageCheck, keep: true },
    { href: "/employees", label: "People performance", icon: Users, keep: true },
    { href: "/reports", label: "Reports & exports", icon: BarChart3, keep: true },
    { href: "/asana", label: "Asana explorer", icon: ListFilter, keep: false },
    { href: "/priority", label: "Sites", icon: Flag, keep: false },
    { href: "/tasks", label: "Tasks", icon: ListChecks, keep: true },
    { href: "/alerts", label: "Alerts", icon: Bell, keep: true },
    ...(mode === "app" ? [{ href: "/me", label: "My workspace", icon: PencilLine, keep: false }] : []),
    ...(mode === "app" && lead
      ? [
          { href: "/approvals", label: "Approvals", icon: CheckCheck, keep: false },
          { href: "/inventory", label: "Inventory", icon: Boxes, keep: false },
        ]
      : []),
  ];
  return (
    <nav aria-label="Quick access" className="mb-1 flex flex-wrap gap-2">
      {links.filter((l) => !pages || pages.includes(l.href)).map(({ href, label, icon: Icon, keep }) => (
        <Link
          key={href}
          href={`${href}${keep ? query : ""}`}
          className="lift group inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface pr-3 pl-1.5 text-[13px] font-medium text-ink shadow-card hover:text-accent"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-accent-soft text-accent transition group-hover:bg-accent group-hover:text-white">
            <Icon size={14} aria-hidden />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  );
}
