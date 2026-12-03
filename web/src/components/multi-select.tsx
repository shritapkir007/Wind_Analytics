"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface MultiOption {
  value: string;
  label: string;
  group?: string;
}

/**
 * A dropdown of checkboxes inside an AutoSubmitForm. Ticking boxes does not reload the page; the
 * choice is applied when the list closes (Done, click outside, Esc), so several values can be
 * picked in one go. The picked values are sent as repeated hidden inputs (`name=a&name=b`).
 */
export function MultiSelect({
  id,
  name,
  options,
  selected,
  allLabel = "All",
  emptyValue,
}: {
  id: string;
  name: string;
  options: MultiOption[];
  selected: string[];
  allLabel?: string;
  /** Sent when nothing is ticked (for a filter whose default is not "all"). */
  emptyValue?: string;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>(selected);
  const box = useRef<HTMLDivElement>(null);
  const initial = useRef(selected.slice().sort().join("\u0000"));

  const close = () => {
    setOpen(false);
    // apply only when the choice changed
    if (picked.slice().sort().join("\u0000") !== initial.current)
      box.current?.closest("form")?.requestSubmit();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  });

  const toggle = (v: string) =>
    setPicked((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));
  const labelOf = (v: string) =>
    options.find((o) => o.value === v)?.label.replace(/ \(\d[\d,]*\)$/, "") ??
    v;
  const summary =
    picked.length === 0
      ? allLabel
      : picked.length <= 2
        ? picked.map(labelOf).join(", ")
        : `${picked.length} selected`;
  const groups = [...new Set(options.map((o) => o.group ?? ""))];

  return (
    <div ref={box} className="relative">
      {picked.map((v) => (
        <input key={v} type="hidden" name={name} value={v} />
      ))}
      {picked.length === 0 && emptyValue && <input type="hidden" name={name} value={emptyValue} />}
      <button
        id={id}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="flex h-9 w-full items-center justify-between gap-1 rounded-lg border border-line-strong bg-surface px-2 text-left text-[13px] text-ink"
      >
        <span className="truncate">{summary}</span>
        <ChevronDown size={14} className="shrink-0 text-muted" aria-hidden />
      </button>
      {open && (
        <div
          role="group"
          aria-labelledby={id}
          className="absolute right-0 left-0 z-30 mt-1 min-w-56 rounded-lg border border-line-strong bg-surface p-1 shadow-lg"
        >
          <div className="max-h-72 overflow-y-auto">
            {groups.map((g) => (
              <div key={g || "_"}>
                {g && (
                  <p className="px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted uppercase">
                    {g}
                  </p>
                )}
                {options
                  .filter((o) => (o.group ?? "") === g)
                  .map((o) => (
                    <label
                      key={o.value}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-ink hover:bg-surface-2"
                    >
                      <input
                        type="checkbox"
                        checked={picked.includes(o.value)}
                        // keep the form from applying on every tick
                        onChange={(e) => {
                          e.stopPropagation();
                          toggle(o.value);
                        }}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    </label>
                  ))}
              </div>
            ))}
            {options.length === 0 && (
              <p className="px-2 py-1.5 text-[13px] text-muted">No values</p>
            )}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 border-t border-line px-1 pt-1">
            <button
              type="button"
              onClick={() => setPicked([])}
              disabled={picked.length === 0}
              className="h-8 rounded-md px-2 text-[12.5px] text-ink-2 hover:bg-surface-2 disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={close}
              className="inline-flex h-8 items-center gap-1 rounded-md bg-accent px-3 text-[12.5px] font-medium text-accent-ink"
            >
              <Check size={13} aria-hidden /> Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
