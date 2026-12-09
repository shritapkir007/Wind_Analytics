import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { currentUser } from "@/auth";
import { getPageAccess } from "@/lib/domain/page-access";
import { canOpen } from "@/lib/page-access";
import { getDataset } from "@/lib/domain/dataset";
import { reportRange, type Report, type ReportKind, type ReportKpi } from "@/lib/domain/reports";
import { buildFullReport } from "@/lib/domain/report-full";
import { parseView } from "@/lib/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const csvEsc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** "+12% vs 1–7 Dec" / "+3.5 pts vs …" for the exports. */
function change(k: ReportKpi) {
  const d = k.delta;
  if (!d || d.abs == null) return "";
  const v = d.pct != null ? `${d.pct > 0 ? "+" : ""}${Math.round(d.pct)}%` : `${d.abs > 0 ? "+" : ""}${Math.round(d.abs * 10) / 10}${d.suffix ?? ""}`;
  return `${v} ${d.label}`;
}
const TONE_LABEL = { critical: "Critical", warning: "Warning", info: "Info", good: "Good" } as const;

function toCsv(r: Report) {
  const lines: string[] = [csvEsc(r.title), `Scope,${csvEsc(r.scope)}`, `Generated,${r.generatedAt}`, "", "KPI,Value,Change,Note", ...r.kpis.map((k) => [k.label, k.value, change(k), k.note ?? ""].map(csvEsc).join(","))];
  for (const t of r.tables) {
    lines.push("", csvEsc(`${t.section} · ${t.title}`), t.columns.map(csvEsc).join(","), ...t.rows.map((row) => row.map(csvEsc).join(",")));
    if (t.note) lines.push(csvEsc(`Note: ${t.note}`));
  }
  lines.push("", "Finding,Severity", ...r.insights.map((i) => [i.text, TONE_LABEL[i.tone]].map(csvEsc).join(",")));
  return "﻿" + lines.join("\n");
}

async function toXlsx(r: Report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Wind Ops";
  wb.created = new Date();
  const sum = wb.addWorksheet("Summary");
  sum.addRow([r.title]).font = { bold: true, size: 14 };
  sum.addRow([`Scope: ${r.scope}`]);
  sum.addRow([`Generated: ${r.generatedAt}`]);
  sum.addRow([]);
  const head = (row: ExcelJS.Row) => {
    row.font = { bold: true, color: { argb: "FFFFFFFF" } };
    row.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2459D6" } }));
  };
  head(sum.addRow(["KPI", "Value", "Change", "Note"]));
  for (const k of r.kpis) sum.addRow([k.label, k.value, change(k), k.note ?? ""]);
  sum.addRow([]);
  head(sum.addRow(["Finding", "Severity"]));
  const FILL = { critical: "FFFDE8E8", warning: "FFFDF3DC", info: "FFF1F4F9", good: "FFE4F5EA" } as const;
  for (const i of r.insights) {
    const row = sum.addRow([i.text, TONE_LABEL[i.tone]]);
    row.getCell(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL[i.tone] } };
    row.getCell(1).alignment = { wrapText: true, vertical: "top" };
  }
  sum.columns = [{ width: 70 }, { width: 18 }, { width: 26 }, { width: 50 }];
  const used = new Set<string>();
  for (const t of r.tables) {
    let name = t.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
    while (used.has(name)) name = `${name.slice(0, 28)}_${used.size}`;
    used.add(name);
    const ws = wb.addWorksheet(name);
    const hr = ws.addRow(t.columns);
    head(hr);
    for (const row of t.rows) ws.addRow(row);
    if (t.note) {
      ws.addRow([]);
      ws.addRow([t.note]).font = { italic: true };
    }
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } };
    ws.columns.forEach((c, i) => (c.width = Math.min(48, Math.max(10, t.columns[i].length + 2, ...t.rows.slice(0, 200).map((r2) => String(r2[i] ?? "").length + 2)))));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function toPdf(r: Report) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  doc.setFontSize(16);
  doc.text(r.title, 40, 44);
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(`Scope: ${r.scope} · Generated ${r.generatedAt.slice(0, 16).replace("T", " ")} UTC`, 40, 60);
  doc.setTextColor(0);
  autoTable(doc, { startY: 74, head: [["KPI", "Value", "Change", "Note"]], body: r.kpis.map((k) => [k.label, k.value, change(k), k.note ?? ""]), styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: { fillColor: [36, 89, 214] }, margin: { left: 40, right: 40 } });
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  doc.setFontSize(11);
  doc.text("Key findings", 40, y);
  doc.setFontSize(8.5);
  y += 14;
  for (const i of r.insights) {
    const lines = doc.splitTextToSize(`• [${TONE_LABEL[i.tone]}] ${i.text}`, W - 80);
    if (y + lines.length * 11 > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 40;
    }
    doc.text(lines, 40, y);
    y += lines.length * 11 + 2;
  }
  for (const t of r.tables) {
    doc.addPage();
    doc.setFontSize(12);
    doc.setFontSize(8);
    doc.setTextColor(110);
    doc.text(t.section.toUpperCase(), 40, 30);
    doc.setTextColor(0);
    doc.setFontSize(12);
    doc.text(t.title, 40, 44);
    autoTable(doc, {
      startY: 54,
      head: [t.columns],
      body: t.rows.map((row) => row.map((c) => (c == null ? "—" : String(c)))),
      styles: { fontSize: 7.5, cellPadding: 2.5, overflow: "linebreak" },
      headStyles: { fillColor: [36, 89, 214] },
      margin: { left: 40, right: 40 },
    });
    if (t.note) {
      const fy = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;
      doc.setFontSize(8);
      doc.setTextColor(90);
      doc.text(t.note, 40, fy);
      doc.setTextColor(0);
    }
  }
  return Buffer.from(doc.output("arraybuffer"));
}

export async function GET(req: NextRequest) {
  const [user, access] = await Promise.all([currentUser(), getPageAccess()]);
  if (!canOpen(access, user.role, "reports")) return NextResponse.json({ error: "Your role does not have access to Reports" }, { status: 403 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const ds = await getDataset();
  const kind = (["daily", "weekly", "monthly", "custom"].includes(sp.kind) ? sp.kind : "daily") as ReportKind;
  const v = parseView(sp, ds.today);
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date : v.to;
  const range = reportRange(kind, anchor, { from: v.from, to: v.to });
  const report = await buildFullReport(ds, kind, range, { section: v.section, employee: v.employee });
  const base = `wind-ops-${kind}-${range.from}_${range.to}`;
  const format = sp.format ?? "xlsx";
  if (format === "csv") return new NextResponse(toCsv(report), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${base}.csv"` } });
  if (format === "pdf") return new NextResponse(toPdf(report), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${base}.pdf"` } });
  if (format === "json") return NextResponse.json(report);
  return new NextResponse(await toXlsx(report), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${base}.xlsx"` } });
}
