// One-click access from the Dashboard to every detailed view, carrying the dashboard's filters.
import Link from "next/link";
import { BarChart3, Bell, Boxes, CalendarCheck2, CheckCheck, Flag, ListChecks, ListFilter, PackageCheck, PencilLine, Users } from "lucide-react";

const RANK: Record<string, number> = { viewer: 0, lead: 1, manager: 2, admin: 3 };

export function QuickLinks({ query, mode, role }: { query: string; mode: "sheets" | "app"; role: string }) {
  const lead = (RANK[role] ?? 0) >= 1;
  const links = [
    { href: "/attendance", label: "Attendance & leave", icon: CalendarCheck2, keep: true },
    { href: "/output", label: "Output & deliveries", icon: PackageCheck, keep: true },
    { href: "/employees", label: "People performance", icon: Users, keep: true },
    { href: "/reports", label: "Reports & exports", icon: BarChart3, keep: true },
    { href: "/asana", label: "Asana explorer", icon: ListFilter, keep: false },
    { href: "/priority", label: "Priority sites", icon: Flag, keep: false },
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
      {links.map(({ href, label, icon: Icon, keep }) => (
        <Link
          key={href}
          href={`${href}${keep ? query : ""}`}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink shadow-card transition hover:border-accent hover:text-accent"
        >
          <Icon size={15} aria-hidden /> {label}
        </Link>
      ))}
    </nav>
  );
}
