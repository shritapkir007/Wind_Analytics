"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { setPipelineSource } from "@/app/(app)/admin-actions";
import { btn } from "./ui";

export function PipelineSourceSwitch({ source, canSwitch }: { source: "sheet" | "asana"; canSwitch: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const next = source === "asana" ? "sheet" : "asana";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[13px] text-ink-2">
        Dashboard pipeline cards use: <strong className="text-ink">{source === "asana" ? "Asana (live)" : "Inventory sheet"}</strong>
      </span>
      <button
        type="button"
        className={next === "asana" ? btn.primary : btn.secondary}
        disabled={pending || !canSwitch}
        onClick={() =>
          confirm(next === "asana" ? "Use Asana for the pipeline cards? The Inventory sheet history stays for the days before Asana was first read." : "Go back to the Inventory sheet for the pipeline cards?") &&
          start(async () => {
            const r = await setPipelineSource(next);
            setErr(r.ok ? null : (r.error ?? "Failed"));
          })
        }
      >
        {pending && <Loader2 size={14} className="animate-spin" aria-hidden />}
        {next === "asana" ? "Switch the dashboard to Asana" : "Switch back to the Inventory sheet"}
      </button>
      {!canSwitch && <span className="text-[12px] text-muted">Admins only</span>}
      {err && <span role="alert" className="text-[12.5px] text-critical">{err}</span>}
    </div>
  );
}
