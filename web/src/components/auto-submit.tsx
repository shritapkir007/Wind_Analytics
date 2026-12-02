"use client";

import type { ReactNode } from "react";

/** A GET form that applies itself as soon as a filter changes (no Apply click needed). */
export function AutoSubmitForm({ action, children, className }: { action: string; children: ReactNode; className?: string }) {
  return (
    <form
      action={action}
      className={className}
      onSubmit={(e) => {
        // send only the filters that are set (cleaner, shareable URLs)
        for (const el of Array.from(e.currentTarget.elements) as HTMLInputElement[]) if (el.name && el.value === "" && !el.disabled) el.disabled = true;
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
