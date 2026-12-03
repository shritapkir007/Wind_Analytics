"use client";

import type { ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/**
 * A GET form that applies itself as soon as a filter changes (no Apply click needed).
 * Keyed by the current query string: when the URL changes without this form (Clear all, a
 * filter chip, a breakdown row, Back), the form is rebuilt so every box shows the filters that
 * are actually applied, instead of keeping what was last picked.
 */
export function AutoSubmitForm({ action, children, className }: { action: string; children: ReactNode; className?: string }) {
  const router = useRouter();
  const query = useSearchParams().toString();
  return (
    <form
      key={query}
      action={action}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        // send only the filters that are set (cleaner, shareable URLs)
        const p = new URLSearchParams();
        for (const [k, v] of new FormData(e.currentTarget)) if (typeof v === "string" && v !== "") p.append(k, v);
        const s = p.toString();
        router.push(`${action}${s ? `?${s}` : ""}`);
      }}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.type !== "search") e.currentTarget.requestSubmit();
      }}
    >
      {children}
    </form>
  );
}
