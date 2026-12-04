import "server-only";

/** Workbooks and the tabs read from each (decision D6: only four tabs of the leave workbook). */
export const WORKBOOKS = {
  workstudy: {
    label: "Work Study Wind WTGs/Day – 2026",
    env: "SHEET_WORKSTUDY_ID",
    tabs: ["User Input", "Active ZV", "Target", "Employee List"],
  },
  leave: {
    label: "Wind Leave Request Tracker – 2026",
    env: "SHEET_LEAVE_ID",
    tabs: ["Calendar View", "Leave Tracker", "Tracker", "Dashboard"],
  },
  overtime: {
    label: "Wind Team – OT tracker 2025-2026",
    env: "SHEET_OVERTIME_ID",
    tabs: ["Wind OT tracker 2026", "Employee ID"],
  },
} as const;

// The Wind-Inventory Count sheet is no longer read (decision 4 Dec): the pipeline counts come from
// Asana only, and the priority sites are kept in the app.

export type WorkbookId = keyof typeof WORKBOOKS;

export function sheetId(wb: WorkbookId): string | null {
  return process.env[WORKBOOKS[wb].env]?.trim() || null;
}

export function sheetUrl(wb: WorkbookId): string | null {
  const id = sheetId(wb);
  return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : null;
}

export const ALLOWED_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN ?? "zeitview.com").toLowerCase();

/** "Today" in IST, overridable for tests / fixture demos with APP_TODAY=YYYY-MM-DD. */
export function todayIST(): string {
  if (process.env.APP_TODAY) return process.env.APP_TODAY;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export function nowIso(): string {
  return new Date().toISOString();
}
