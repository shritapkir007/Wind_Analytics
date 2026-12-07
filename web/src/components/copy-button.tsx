"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { btn } from "@/components/ui";

/** Copies `text` to the clipboard; says "Copied" for a moment. */
export function CopyButton({ text, label, title }: { text: string; label: string; title?: string }) {
  const [done, setDone] = useState<null | "ok" | "fail">(null);
  return (
    <button
      type="button"
      className={btn.secondary}
      title={title}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone("ok");
        } catch {
          setDone("fail");
        }
        setTimeout(() => setDone(null), 2000);
      }}
    >
      {done === "ok" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      {done === "ok" ? "Copied" : done === "fail" ? "Copy failed" : label}
    </button>
  );
}
