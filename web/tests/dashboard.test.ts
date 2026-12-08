import { describe, expect, it } from "vitest";
import { attentionItems, delta, outputTrend, pipelineTrend } from "@/lib/domain/dashboard";
import type { TrackerView } from "@/lib/domain/pipeline";
import type { SeriesPoint } from "@/lib/domain/metrics";

const none = { lateInWork: 0, waiting: [], critical: null, sitesLate: 0, sitesSoon: 0, criticalAlerts: 0, approvals: null, notLogged: null };

describe("dashboard: needs attention", () => {
  it("is empty when nothing needs action", () => {
    expect(attentionItems(none)).toEqual([]);
    expect(attentionItems({ ...none, critical: 0, approvals: 0, notLogged: { n: 0, date: "2026-12-07" } })).toEqual([]);
  });

  it("lists critical first, links to the matching explorer filters, and names the top waiting statuses", () => {
    const items = attentionItems({
      ...none,
      notLogged: { n: 2, date: "2026-12-07" },
      waiting: [{ key: "On Hold", n: 4 }, { key: "Quality Issue", n: 9 }, { key: "Complete", n: 1 }, { key: "QI Resolved", n: 2 }],
      sitesSoon: 1,
      lateInWork: 5,
      critical: 3,
    });
    expect(items.map((i) => [i.id, i.tone, i.count])).toEqual([
      ["late", "critical", 5],
      ["critical", "critical", 3],
      ["waiting", "warning", 16],
      ["sites-soon", "warning", 1],
      ["not-logged", "info", 2],
    ]);
    expect(items[0].href).toBe("/asana?overdue=1&inwork=1");
    expect(items[2].href).toBe("/asana?raised=only&inwork=1");
    expect(items[2].detail).toBe("Quality Issue 9 · On Hold 4 · QI Resolved 2");
    expect(items[4].detail).toBe("2 people present 7 Dec, nothing logged");
  });
});

describe("dashboard: comparison chips", () => {
  it("marks direction and whether it is good", () => {
    expect(delta(37, 35, { upIsGood: true, vs: "20 Nov" })).toEqual({ text: "▲ 2", good: true, title: "+2 vs 20 Nov" });
    expect(delta(1, 3, { upIsGood: false, vs: "20 Nov" })).toMatchObject({ text: "▼ 2", good: true });
    expect(delta(65.2, 71.4, { upIsGood: true, vs: "Oct", pts: true, digits: 0 })).toMatchObject({ text: "▼ 6 pts", good: false });
    expect(delta(5, 5, { upIsGood: true, vs: "x" })).toMatchObject({ text: "no change", good: null });
    expect(delta(0, 0, { upIsGood: true, vs: "x" })).toBeNull();
    expect(delta(null, 3, { upIsGood: true, vs: "x" })).toBeNull();
  });
});

describe("dashboard: trends", () => {
  it("carries pipeline counts forward from the first counted day", () => {
    const v = (id: string, group: string, series: { date: string; total: number }[]) => ({ tracker: { id, group }, series }) as unknown as TrackerView;
    const t = pipelineTrend([v("ext", "External Blade", [{ date: "2026-12-05", total: 10 }, { date: "2026-12-07", total: 14 }]), v("int", "Internal Blade", [{ date: "2026-12-06", total: 3 }]), v("ext_qi", "External Blade", [{ date: "2026-12-05", total: 99 }])], "2026-12-08", 30);
    expect(t.categories).toEqual(["5 Dec", "6 Dec", "7 Dec", "8 Dec"]);
    expect(t.series.map((x) => [x.name, x.data])).toEqual([
      ["External Blade", [10, 10, 14, 14]],
      ["Internal Blade", [null, 3, 3, 3]],
    ]);
    expect(pipelineTrend([], "2026-12-08").categories).toEqual([]);
  });

  it("drops days with no presence and no output, and stacks output by category", () => {
    const p = (bucket: string, td: Record<string, number>, presentDays: number, pct: number | null) => ({ bucket, tdByFamily: td, byFamily: {}, total: 0, targetDays: Object.values(td).reduce((a, b) => a + b, 0), presentDays, productivityPct: pct }) as SeriesPoint;
    const t = outputTrend([p("2026-12-05", { "Blade External": 10.04, ZDT: 2 }, 15, 80.4), p("2026-12-06", {}, 0, null), p("2026-12-07", { "Blade External": 12 }, 16, 75)], { "Blade External": "var(--s1)" }, (b) => b.slice(8));
    expect(t.categories).toEqual(["05", "07"]);
    expect(t.output).toEqual([
      { name: "Blade External", color: "var(--s1)", stack: "td", data: [10, 12] },
      { name: "ZDT", color: "var(--s8)", stack: "td", data: [2, 0] },
    ]);
    expect(t.productivity[0].data).toEqual([80, 75]);
  });
});
