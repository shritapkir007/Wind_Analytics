import "server-only";
import Link from "next/link";
import { Lock } from "lucide-react";
import { currentUser } from "@/auth";
import { getPageAccess } from "@/lib/domain/page-access";
import { canOpen, pageById } from "@/lib/page-access";
import { Card, CardBody, PageHeader } from "@/components/ui";

/** null when the signed-in user may open the page; else the "no access" message to show instead. */
export async function requirePageAccess(id: string) {
  const [user, access] = await Promise.all([currentUser(), getPageAccess()]);
  if (canOpen(access, user.role, id)) return null;
  const title = pageById(id)?.label ?? "This page";
  return (
    <div className="fade-in">
      <PageHeader title={title} />
      <Card>
        <CardBody className="pt-5">
          <p className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
            <Lock size={15} aria-hidden className="text-ink-2" /> You don&rsquo;t have access to this page.
          </p>
          <p className="mt-1 text-[13px] text-ink-2">
            Your role is <span className="capitalize">{user.role}</span>. An admin can give your role access in Settings → Page access.{" "}
            <Link href="/dashboard" className="font-medium text-accent hover:underline">Go to the Dashboard</Link>
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
