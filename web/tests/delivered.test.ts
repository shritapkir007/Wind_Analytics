import { describe, expect, it } from "vitest";
import { deliveredFromFqc } from "@/lib/domain/dataset";

const row = (stream: "External" | "Internal" | "ZDT", date: string, delivered: number, manual = false) => ({
  stream, date, delivered, expected: 0, uploaded: 0, inventory: 5, qualityIssues: 0, duplicates: 0, lateUploads: 0, auditCount: 0, deliveredManual: manual, enteredBy: null, updatedAt: null,
});

describe("delivered = FQC output", () => {
  const subs: { date: string; entries: Record<string, number> }[] = [
    { date: "2026-12-01", entries: { Ext_FQC: 10, "Ext_QI Resolved": 4, Ext_Prescreen: 30 } },
    { date: "2026-12-01", entries: { Ext_FQC: 2, Int_FQC: 1, "Full Internal Inspection(P+A+FQC)": 2, "Int_QI Resolved+Blade swap": 3 } },
    { date: "2026-12-01", entries: { "ZDT FQC": 6, "ZDT Pitch Beraring FQC": 3, "ZDT QI Resolved": 7 } },
    { date: "2026-12-02", entries: { Int_FQC: 1 } },
  ];
  it("counts only FQC processes (incl. Full Internal), never QI Resolved", () => {
    const out = deliveredFromFqc([row("External", "2026-12-01", 99), row("Internal", "2026-12-01", 99), row("ZDT", "2026-12-01", 99)], subs);
    expect(Object.fromEntries(out.filter((d) => d.date === "2026-12-01").map((d) => [d.stream, d.delivered]))).toEqual({ External: 12, Internal: 3, ZDT: 9 });
    expect(out.find((d) => d.stream === "External")!.inventory).toBe(5); // other columns untouched
  });
  it("adds days that only have FQC output, and a typed figure wins", () => {
    const out = deliveredFromFqc([row("External", "2026-12-01", 15, true)], subs);
    expect(out.find((d) => d.stream === "External")!.delivered).toBe(15);
    expect(out.find((d) => d.stream === "Internal" && d.date === "2026-12-02")!.delivered).toBe(1);
  });
});
