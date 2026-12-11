# Wind Ops — Phase 2: System Architecture

Status: **approved 23 Nov 2026** · Source analysis date: 23 Nov 2026

This document is the reference for the data model, the mapping from each sheet,
the synchronisation logic and every KPI formula. The implementation lives in `web/`.

---

## 1. Decisions recorded

| # | Decision |
|---|---|
| D1 | Only the three Google Sheets are sources. **No Asana.** |
| D2 | Attendance follows the sheets exactly; output is attributed to the days and processes actually worked. |
| D3 | Productivity = Σ(actual ÷ process daily target) per present day (formula in §6). |
| D4 | Fractional outputs (0.33, 1.33…) are partial turbines (e.g. 1 of 3 blades) and are kept as decimals. |
| D5 | `User Input` is unique per (employee email, Output_Date); the form enforces it. A repeat is a **data error** (flagged, never summed). |
| D6 | Leave workbook: only `Tracker`, `Dashboard`, `Calendar View`, `Leave Tracker` are read. |
| D7 | Deliveries are count-level (from `Active ZV` + per-person output). Tasks are created and stored **in the app**. |
| D8 | The official roster is `Calendar View`. Others appear in an "unmatched people" data-quality list. |
| D9 | Hosting: Next.js on Vercel + Postgres (Supabase); read-only Google service account. |
| D10 | Login: Google sign-in restricted to `@zeitview.com`. |

---

## 2. Source → module mapping

### 2.1 Work Study Wind WTGs/Day – 2026 (`1cw3ymBS…`)

| Tab | Read? | Key | Maps to |
|---|---|---|---|
| `User Input` | **Yes — primary** | (email in col A, `Output_Date`) | `output_submissions`, `output_entries` |
| `Active ZV` | **Yes** | (stream, Date) | `delivery_daily` |
| `Target` | **Yes** | (Method, Process) | `processes.target_per_day`, `minutes_per_wtg` |
| `Employee List` | Yes (roster cross-check only) | email | `employees` reconciliation |
| ~30 process pivot tabs (`Ext_FQC`, `Audit-2026`, …) | **Validation only** | — | nightly reconciliation test: our per-person/day totals must equal these pivots |
| `Daily Output`, `Summary`, `[Chart1]…` | No | — | derived / broken (`#N/A`) |

`User Input` columns:

| Col | Header | Use |
|---|---|---|
| A | `Emplyoee Name` (actually an email) | employee key |
| B | `Output_Date` (D/M/YYYY, padding varies) | **the work date** — always used for reporting |
| C | `Data Added By` | audit (who entered it; flag when ≠ A) |
| D | `Timestamp` (DD/MM/YYYY HH:MM:SS, IST) | submission time; "late entry" = Timestamp date > Output_Date + 1 |
| E | `Which Backend Sheets Updated ?` | ignored (derivable) |
| F | `Output Entry Status` | every row counts (the pivot tabs count them all); any value other than `Updated` is listed as a data-quality note |
| G–AI | 29 numeric process columns | `output_entries` (long format, qty > 0 only) |
| AJ | `Other_Work` | free text → `output_submissions.other_work_note` (not summed) |
| AK | `Team Lead's Notes` | free text → note |

### 2.2 Wind Leave Request Tracker – 2026 (`1Rc9nVVE…`)

| Tab | Read? | Maps to |
|---|---|---|
| `Calendar View` | **Yes — attendance truth** | `employees` (roster + section), `calendar_days` |
| `Leave Tracker` | **Yes — request log** | `leave_requests` |
| `Tracker` | Yes — reconciliation | every `Leave Tracker` Workflow ID must exist in `Tracker` and vice versa |
| `Dashboard` | Yes — validation | our totals must match its cards (Total / Approved / Declined / Pending …) |

`Calendar View` layout: row 1 = dates (`Jan 1`…, with month-label columns in between that must be skipped),
row 2 = weekday, row 3 = headcount formula, row 4 = `93 − headcount`, rows 5+ = people.
Column A name, B email, C role. Section header rows (single cell in A) define groups:
*(main)*, `WFH`, `Properties-Wind-Utilities Cross Vertical`, `Data Process`, `LM Blade Pilot`,
`GWO`, `Resigned/Layed OFF People`, `Department Changed`, `Encord Project`.

Cell codes seen: *(blank)*, `Working`, `WFH`, `Week Off`, `Public Holiday`, `EL`, `CL`, `WL`, `PL`,
`EL CF`, `Comp Off`, `First Half X` / `Second Half X` (X ∈ CL, EL, EL CF, WL). LoP is added manually.

`Leave Tracker` columns used: Workflow ID (key), Request from (email), Request (Planned / Unplanned /
Compensatory Off), Request Type (EL/CL/WL/PL/EL CF/Comp Off), Start/End Date (DD/MM/YYYY),
Application Time Stamp & Closures Time Stamp (prose → parsed), Approval Status, Reviewed by,
Leads Comment, Status With Calendar View (`Processed` / `Revert Leave` / `Not Processed`),
Comment from Calendar View, Zoho Applied ?, Manager's Note.

### 2.3 Wind Team – OT tracker 2025-2026 (`1x0qPTBH…`)

| Tab | Read? | Maps to |
|---|---|---|
| `Wind OT tracker 2026` | **Yes** | `overtime_entries` |
| `Employee ID` | **Yes** | `employees.employee_code` (FW###) |
| `Wind OT tracker 2025`, `Total OT Days`, dashboard tab | No | historical / derived |

---

## 3. Data-quality rules (applied on every sync)

| Rule | Handling | Surfaced as |
|---|---|---|
| Dates are **day-first** everywhere except the leave `Dashboard` A1 (M/D) | strict `d/M/yyyy` parser; ambiguous or invalid → row rejected | `sync_issues` (severity: error) |
| Slack prose timestamps ("December 31st, 2025 at 11:39 AM GMT+5:30") | dedicated parser | issue if unparsable |
| Employee identity | key = lower-cased, trimmed email with zero-width chars removed; `+suffix` stripped (`name+old@` → `name@`) | — |
| Name spelling variants across tabs | display name comes from `Calendar View` only | — |
| Output for an email not in `Calendar View` | kept, attributed to an "unmatched" employee | Data Quality → Unmatched people |
| Repeat (email, Output_Date) in `User Input` | **first row kept, others quarantined** (never summed) | issue (error) |
| Output logged on a non-present day (leave / week off / holiday) | kept, counted | issue (warning) "output on leave/off day" |
| Present working day with no `User Input` row | not "absent" | "No output logged" list (warning); never for Team Leads / Tech. Associates |
| Non-numeric value in a numeric process column | treated as 0 | issue (warning) with the raw value |
| `Approval Status = Approved` but calendar status `Revert Leave` / "Leave Reverted" | **not** counted as leave | — |
| Leave request with no matching calendar code (or vice versa) | — | issue (warning) "request/calendar mismatch" |
| Resigned person still has an email in Calendar View | treated as inactive | issue (info) |
| Row 4 of Calendar View hard-codes 93 people | ignored; we compute from the roster | issue (info) |
| Calendar headcount formula gives half-day **WL** 0 | app uses 0.5 (decision 23 Nov); the headcount reconciliation excludes this difference | issue (info) |

---

## 4. Database schema (Postgres)

```
employees            id, email (unique), name, role, section, is_active, employee_code (FW###),
                     first_seen, last_seen
employee_aliases     alias (unique, normalised), employee_id         -- names/emails seen in other tabs
processes            id, source_column (unique), label, family (External|Internal|ZDT|Data Process|
                     Turbine|Audit|Upload|Other), target_per_day (nullable), minutes_per_wtg (nullable),
                     counts_as_delivery (bool)
output_submissions   id, employee_id, output_date, submitted_at, added_by, entry_status,
                     other_work_note, lead_note, source_row, row_hash   UNIQUE(employee_id, output_date)
output_entries       submission_id, process_id, qty numeric(10,2)       PK(submission_id, process_id)
calendar_days        employee_id, date, raw_code, category (present|wfh|leave|half_leave|week_off|
                     holiday|lop|unknown), leave_type, presence_weight numeric(2,1)   PK(employee_id, date)
leave_requests       workflow_id PK, employee_id, request_kind (planned|unplanned|comp_off),
                     leave_type, start_date, end_date, days, comment, applied_at, closed_at,
                     approval_status, reviewed_by, lead_comment, calendar_status, calendar_comment,
                     zoho_applied, manager_note, row_hash
delivery_daily       stream (External|Internal|ZDT), date, delivered, expected, uploaded,
                     inventory, quality_issues, duplicates, late_uploads, audit_count  PK(stream, date)
overtime_entries     id, employee_id, date, process, department, time_start, time_end, shift_weight,
                     turbines_text, turbines_parsed (nullable), supervisor, row_hash
tasks                id, code (TSK-0001), title, description, project, process_id, assignee_id,
                     assigned_by, priority, assigned_on, due_on, completed_on, status, remarks,
                     created_at, updated_at
task_dependencies    task_id, depends_on_task_id
task_events          id, task_id, actor, field, old_value, new_value, at          -- audit trail
alert_rules          id, kind, threshold jsonb, enabled, channels text[]
alerts               id, rule_id, kind, severity, subject_type, subject_id, message, date,
                     first_seen, last_seen, resolved_at, acknowledged_by
sync_runs            id, source, tab, started_at, finished_at, status, rows_read, inserted,
                     updated, deleted, error
sync_issues          id, run_id, source, tab, row_ref, severity, code, message, raw jsonb, resolved
users                email PK, role (admin|manager|lead|viewer), employee_id (nullable), last_login
settings             key PK, value jsonb                                    -- thresholds, schedule
```

Every KPI is a SQL view over these tables, so each number can be traced to rows
(`output_entries → output_submissions.source_row`, `calendar_days`, `leave_requests.workflow_id`).

---

## 5. Synchronisation

* **Auth**: a Google Cloud service account with Sheets API read-only scope
  (`spreadsheets.readonly`). The three sheets are shared with it as *Viewer*. Its key lives only
  in server environment variables.
* **Schedule** (two layers, decided 3 Dec 2026):
  1. **On page open**: when someone opens any page and no sync has started in the last 15 minutes,
     a quick sync runs in the background after the page is sent (`syncIfStale` in
     `src/lib/sync/run.ts`, called with `after()` from `src/app/(app)/layout.tsx`). A Postgres
     advisory lock makes many pages opened at once start only one sync. Runs show as trigger
     `auto · page opened`. On by default on Vercel; `AUTO_SYNC=0` turns it off.
     While it runs, the header shows *Syncing…* and the open page polls (`getSyncState`) and refreshes
     itself when the new data is in. *Sync now* pressed during a running sync waits for it and then
     refreshes, instead of refusing (decision 4 Dec). A run still marked running after
     `RUN_LIMIT_MIN` (6) minutes was cut off by Vercel's 300 s function limit and no longer blocks a
     new sync; the next page open marks it *Interrupted*. `SYNC_TEST_DELAY_MS` (ignored on Vercel)
     slows a sync down for tests.
  2. **External scheduler** (cron-job.org) calling `POST /api/sync?mode=quick` every 15 minutes and
     `POST /api/sync?mode=full` at 02:00 IST, with header `Authorization: Bearer <CRON_SECRET>`
     (`CRON_SECRET` is a Vercel environment variable). This keeps data fresh when nobody has the
     app open. The GitHub Actions workflow `.github/workflows/wind-ops-sync.yml` can do the same,
     but GitHub runs schedules late or not at all on quiet repositories (about 3 runs a day were
     seen instead of every 15 minutes), so it is kept only as a fallback and stays off unless the
     repository variable `WIND_OPS_SYNC_ENABLED` is `true`.
* **Manual refresh**: "Sync now" button (admin/manager) → same route.
* **Per tab**: `spreadsheets.values.batchGet` (FORMATTED_VALUE) → parse → validate (zod) →
  compute `row_hash` per business key → upsert changed rows, mark vanished keys deleted →
  write `sync_runs` + `sync_issues`. Runs in one transaction per tab, so a failing tab never
  leaves partial data and the last good data stays visible.
* **Change detection**: inserts/updates since the previous run are shown as "new/updated records".
* **Failure**: run marked `failed`, a "Data sync failed" alert is raised, and the header shows
  *Last successful sync* with a warning badge.
* **Read-only**: nothing is written back to the sheets (tasks live in the app database).

---

## 6. KPI definitions

Notation: *d* = a date, *e* = employee, *p* = process. All periods are in IST.
"Active employee" = in `Calendar View`, has an email, and is not under *Resigned/Layed OFF* or
*Department Changed*.

### 6.1 Attendance (mirrors the sheet's own headcount formula)

| Code | presence_weight | category |
|---|---|---|
| blank, `Working` | 1 | present |
| `WFH` | 1 | present (WFH) |
| `First/Second Half` CL, EL, EL CF, WL | 0.5 | half leave (half-day WL = 0.5 by decision 23 Nov; the sheet's own formula gives it 0, and the reconciliation check allows for that) |
| EL, CL, WL, PL, EL CF, Comp Off | 0 | leave |
| LoP | 0 | absent (unpaid) |
| `GWO Training` (any code with "Training") | 1 for attendance, **0 for productivity** | training (decision 25 Nov) |
| `Bereavement`, `Leave` | 0 | leave, shown as their own leave types (decision 25 Nov) |
| Typos `Fisrt/Frist Half …`, `Secound Half …` | as the intended half-day code | half leave |
| `Week Off` | — | not a working day |
| `Public Holiday` | — | not a working day |

* **Approved "Working" requests** (Leave Tracker type `Working`: working a day, e.g. a weekend, to
  earn comp off) are **not leave**. If Calendar View shows Week Off / Public Holiday for that date,
  the day counts as a present working day (decision 25 Nov).
* **Present today** = Σ presence_weight over active employees for today.
* **On leave today** = count of active employees with a leave or half-leave code today.
* **Absent today** = count with **LoP** in Calendar View. Unplanned leave (an approved
  *Time Off – Unplanned* request) is **leave**, counted in *On leave* and tagged "Unplanned"
  (decision 25 Nov).
  Without one of these, nobody is counted absent (a missing output entry is "no output logged",
  not absence).
* **Scheduled days(e, period)** = days that are not `Week Off` / `Public Holiday`.
* **Attendance %** = Σ presence_weight ÷ scheduled days × 100.

### 6.2 Output

* **Output(e, d, p)** = qty from `User Input` for that Output_Date (decimals kept).
* **Daily / weekly (Mon–Sun) / monthly output** = Σ Output over the period, by process or family.
* **Total output (headline)** = Σ qty over all processes, labelled **"WTG process-steps"**, because one
  turbine passing Prescreen, Analysis and FQC counts 3 times. It is always shown with the
  per-process breakdown, and **Delivered** (§6.4) is the turbine-level count.
* **Target-day share** of a row = `qty ÷ target_per_day(p)`. One target-day = one full day's
  expected work, which makes different processes comparable.

### 6.3 Productivity & target achievement (D3)

* **Target-days earned(e, d)** = Σ_p Output(e,d,p) ÷ target_per_day(p), over processes that have a target.
* **Productivity %(e, period)** = Σ_d target-days earned ÷ Σ_d presence_weight(e,d) × 100.
  The denominator is the present days from the calendar, so a present day with no output
  lowers productivity. Output on an off day still counts in the numerator and is flagged.
* **Team Leads and Tech. Associates** (Calendar View role, decision 9 Dec 2026) lead, review and
  support, and log output only now and then. For them the denominator is the present days **on
  which they logged output**, so leading days don't count as zero-output days. Their output always
  counts toward the team, attendance is unchanged, and someone who logged nothing shows no figure
  (not 0 %). The rule follows the role (`logsOccasionally` in `metrics.ts`), so anyone who later
  takes one of these roles is covered automatically.
* **Target coverage %** = share of a person's raw output in processes that have a target. It is
  shown next to every productivity figure, so people doing mostly untargeted work (Pilot uploads,
  Critical Review…) aren't mis-ranked. Ranking uses only employees with coverage ≥ 70 % and ≥ 5 present days in the period (editable in Settings).
* **Team productivity %** = Σ_e target-days earned ÷ Σ_e presence days × 100.
* **Target vs actual (process p, period)**: target = target_per_day(p) × presence-days spent on p
  (a day counts toward p when the person logged p that day, split by target-day share);
  actual = Σ Output. Shown per process.

Process → target mapping (from `Target` tab, using the *Average WTG/Day* column):

| User Input column | Target/day | Source row |
|---|---|---|
| Ext_Prescreen | 19 | External · PreScreen |
| Ext_Analysis | 7.5 | External · Analysis |
| Ext_FQC | 11 | External · FQC |
| Int_Pre+Analysis | 3.1 | Internal · PreScreen + Analysis |
| Int_FQC | 3.3 | Internal · FQC |
| ZDT Prescreen+Analysis | 9.5 | ZDT · PreScreen + Analysis |
| ZDT FQC | 11.5 | ZDT · FQC |
| ZDT Data Process | 8 | ZDT · Data Processing |
| Data Process | 7 | Internal-DP · Data Processing |
| Audit-2026 | 11 | Audit · Audit Work |
| ZDT Pitch Beraring Data Process | 8 | same as ZDT · Data Processing (decision 23 Nov) |
| ZDT Pitch Beraring Prescreen+Analysis | 9.5 | same as ZDT · PreScreen + Analysis |
| ZDT Pitch Beraring FQC | 11.5 | same as ZDT · FQC |
| Skyspecs Data upload | **in productivity; target read from the `Target` tab** | no row exists yet, so it shows "target missing" until one is added |
| Full Internal Inspection(P+A+FQC) | only if a `Target` tab row exists (none today) | no derived values (decision 23 Nov) |
| Ext_QI Resolved, Critical Review, SN Update Insights, Ext/Int_Eng Review, Int_QI Resolved+Blade swap, Pilot-Uploaders, Data Process_QI-Rework, Nacelle, Tower, Cooler Top, HUB Inspection, Nordex Calculation, ZDT QI Resolved | counted as output, **excluded** from productivity | decision 23 Nov |

Targets are **never hard-coded or derived**. They are read from the `Target` tab on every sync,
and the mapping above only links a `User Input` column to a `Target` row (Method + Process).
The target used is always shown next to each productivity figure. The `Target` tab's range
(e.g. "10-12") and average (11) are both shown; the average is used in the calculation.
The per-person targets in the leave tracker's `Team` tab (a January snapshot that is no longer
maintained) differ from these and are **not** used.

### 6.4 Deliveries (per stream External / Internal / ZDT)

* **Delivered (period)** = FQC output from `User Input` (decision 3 Dec 2026: for all three
  inspections the FQC output is the delivery), in both data modes: External = `Ext_FQC`;
  Internal = `Int_FQC` + `Full Internal Inspection(P+A+FQC)`; ZDT = `ZDT FQC` +
  `ZDT Pitch Beraring FQC`. QI Resolved is rework, not a delivery. The `Active ZV`
  `Delivered/Day` column is no longer used. In app mode a typed delivered figure wins.
  Code: `DELIVERED_FROM` / `deliveredFromFqc` in `src/lib/domain/dataset.ts`.
* The other figures below still come from `Active ZV` (sheets mode) or the in-app inventory form.
* **Uploaded (period)** = Σ `Upload/Day`.
* **Pending deliveries** = `Current Inventory` on the latest date with data.
* **Quality issues open** = `Quality Issue` on the latest date; trend shown daily.
* **Duplicates / Late uploads / Audit count** = Σ over the period.
* **Delivery rate %** = delivered ÷ (delivered + inventory at period end) × 100.
* **Rework/QI resolved** = Σ of `Ext_QI Resolved`, `Int_QI Resolved+Blade swap`, `ZDT QI Resolved`,
  `Data Process_QI-Rework` from `User Input`.
* Not available from the sheets (shown as "not tracked"): per-WTG status, WTG IDs, project names,
  aging of individual WTGs, reshoot lists.

### 6.5 Leave

* **Leave request counts** = `Leave Tracker` by Approval Status. Pending = status not in
  {Approved, Declined}; reconciled to the `Dashboard` cards.
* **Effective leave** = Approved **and** calendar status ≠ `Revert Leave`.
* **Upcoming leaves** = effective leave with start date > today.
* **Leave days** = counted from `calendar_days` (half codes = 0.5), not from request date ranges.
* **Unplanned leave** = Request = *Time Off – Unplanned*.

### 6.6 Tasks (in-app)

Statuses: Not Started, In Progress, Pending, Under Review, On Hold, Completed. **Overdue** is
computed (due_on < today and status ≠ Completed), never stored. Workload = open tasks per assignee.

### 6.7 Change vs the same dates last month

Every KPI card compares with **the same dates last month** (decision 9 Dec 2026, was the
equal-length period just before) and shows Δ and Δ %, labelled with the dates ("vs 1 – 9 Nov").
`samePeriodLastMonth` in `dates.ts`: 1–9 Dec → 1–9 Nov; a range ending on its month's last day
ends on the last day of the earlier month (1–31 Dec → 1–30 Nov, 1–31 Mar → 1–28 Feb); a day
the earlier month lacks becomes its last day (29–30 Mar → 28 Feb); a range longer than a month
moves back by the months it covers (Sep–Nov → Jun–Aug), so the two never overlap. A single day
compares with the **previous working day** (a day on which at least half the active roster was
scheduled, so Saturdays with a few people working are skipped). Daily / weekly / monthly output
windows end at the latest working day that most present people have logged (people log at the
end of their day). If the previous value is 0 the % is shown as "—".

### 6.7a Looking ahead: the "Tomorrow" period

The date filter offers **Tomorrow** (decision 10 Dec 2026) to plan the next day. Who is in, on
leave or WFH comes straight from the calendar as it stands (approved leave is already there).
On Attendance, a period wholly after today shows **Planned attendance** and **Leave days planned**
(`attendanceFor(..., { planned: true })`). Everything else stops at today: productivity and
output never count a day that hasn't happened, so they show "—" or 0, never a fake 0 %.

### 6.8 Overtime

`Wind OT tracker 2026` rows are matched to people by Employee ID, then by name (Calendar View,
Employee ID and Employee List names). Shift "Half Day" = 0.5, otherwise 1. Shown per person on
the profile page; output itself always comes from User Input, so overtime is never double-counted.

---

## 7. Alerts (in-app; channel adapters for email/Slack/Teams are stubbed and disabled)

| Alert | Default threshold |
|---|---|
| On leave today | always (info) |
| Unplanned absence | approved unplanned request or LoP today |
| Low daily output | productivity for the day < 60 % on a present day |
| Missed target (week) | weekly productivity < 80 % |
| No output logged | present working day with no `User Input` row by 10:00 next day (not for Team Leads / Tech. Associates) |
| Inventory rising | current inventory up > 15 % in 5 working days |
| Quality issues high | open quality issues > configurable count |
| Overdue task | due date passed |
| Data sync failure | any failed run |
| Data-quality errors | new error-severity `sync_issues` |

All thresholds are editable in Settings.

---

## 8. Application structure

```
app/
  (auth)/login                 Google sign-in, @zeitview.com only
  (app)/overview               KPI cards, trends, attention panel
  (app)/attendance             today, calendar heat-map, leave log, distribution, trends
  (app)/output                 per-process/person output, deliveries (Active ZV), QI/rework
  (app)/tasks                  board + table, create/assign/update, workload
  (app)/employees/[email]      profile & performance; /employees/compare
  (app)/reports                daily / weekly / monthly / custom; charts, findings, Asana chapter; export XLSX, CSV, PDF
  (app)/alerts                 feed + rules
  (app)/data-sources           sheets, sync runs, data-quality issues, "Sync now"
  (app)/settings               targets override, thresholds, users & roles
  api/sync                     protected sync endpoint (cron secret / admin session)
  api/export/[report]          server-side exports
lib/
  sheets/                      Google client + one parser per tab
  domain/                      KPI calculations (pure, unit-tested)
  db/                          Drizzle schema & migrations
```

Stack: Next.js 15 (App Router, React Server Components), TypeScript, Tailwind + shadcn/ui,
Apache ECharts, TanStack Table, Drizzle ORM, Supabase Postgres, Auth.js (Google, `hd`
claim + server-side domain check), zod, exceljs / papaparse, server-rendered PDF.
Roles: admin, manager, lead, viewer (the employee-login role is reserved for later).

Look and feel (decision 7 Dec 2026): one theme layer drives every page. Colours, depth and
gradients are CSS variables in `web/src/app/globals.css` (light, plus dark under both
`prefers-color-scheme` and `data-theme="dark"`): a soft aurora page background, cards with a
top sheen and layered shadow, a blue-to-cyan brand gradient (`.brand-grad`, `.btn-brand`),
a glass header (`.glass`), a navy sidebar with a glowing active item, and `.lift` hover on
clickable cards. Shared pieces (`Card`, `PageHeader`, `KpiCard`, `Badge`, `btn`, `input`,
`th`/`td`) live in `web/src/components/ui.tsx`, so restyling there changes the whole app.
Motion (card lift, staggered fade-in, turning rotors) is off under `prefers-reduced-motion`.

## 9. Testing & validation

* Unit tests for every parser (date formats, codes, prose timestamps) and every KPI.
* **Reconciliation tests on live data**: per-person per-day output vs each process pivot tab;
  delivered vs `Active ZV`; headcount vs `Calendar View` row 3; leave counts vs `Dashboard`.
  Any mismatch is shown in Data Sources.
* Playwright checks for each page at desktop, tablet and phone widths.

## 10. What is needed from you

Access for co-leads and managers, and handing the app over: [`HANDOVER.md`](HANDOVER.md).

Step-by-step setup is in [`web/README.md`](../web/README.md): a Google Cloud project (service
account + OAuth client), a Supabase project and a Vercel project.

## 10b. Assigned analysts (decision 10 Dec 2026)

Every WTG task on the Wind Analysis Pipeline has three stage subtasks, **Prescreen, Analysis and
FQC**, each living in its own board ("Prescreen - Wind", "Analysis - Wind", "FQC - Wind"). The
**subtask's assignee is the analyst** for that stage. The "Analyst Assigned" field is not used: it
usually holds the previous stage's person.

* **Sync** (`lib/asana/stage-store.ts`, part of every Asana sync): reads what changed since the last
  read (incl. completions), and every open subtask every 2 hours so deleted or moved ones disappear.
  The first read takes the last 14 days. Completed subtasks are kept 120 days. Table
  `asana_stage_tasks`; state in settings `asanaStages` (`trackedFrom` = first complete day).
* **Matching**: Asana email = roster email, else a name only one roster person has; anyone else
  shows as "Not on the roster" (only without a team/person filter).
* **Analysts page** (`/analysts`, `lib/analysts.ts`):
  * Live workload: one row per person, stage and **inspection type**, so every status count belongs
    to that work: in progress, priority, not started, on hold, quality issue (any other status shows
    in "Other status"; the statuses add up to Open), past the customer date (the subtask's due date),
    oldest Task Assigned Date, and the person's total. "Ready, unassigned"
    = Active section, no assignee, not Accurance.
  * **Work filters** (address bar, several values each, combine with period / team / person):
    stage, inspection type, client (from the WTG task on the pipeline), analyst, status group,
    due date (past / within 3 days / none) and a search over WTG, analyst, client and Asana id.
    Active filters show as removable chips. The KPI cards open the matching view.
  * **Views**: By analyst (the Open count opens that person's tasks), Assigned tasks (one row per
    open subtask with links to the WTG task and the subtask in Asana, and to Insights) and Ready,
    unassigned (soonest due first, with the Asana link to assign it there). The app stays read-only.
  * Completions and turnaround follow every work filter; the User Input check follows only stage,
    type and analyst, because the sheet has no client or WTG.
  * Completed per day / per analyst in the period.
  * **Asana vs User Input**: completions vs logged quantity per person and work type
    (Ext_Prescreen / Ext_Analysis / Ext_FQC; Int_Pre+Analysis and ZDT Prescreen+Analysis count one
    per WTG per day; Int_FQC; ZDT FQC incl. pitch bearing). Flag: gap ≥ 2 WTGs and ≥ 20 %.
  * Turnaround: Task Assigned Date → completion date, median days and same-day share.
  * Period figures never start before `trackedFrom`, so missing history is never shown as a gap.
  * **Capacity** view (11 Dec 2026): per roster analyst, today's and tomorrow's attendance
    (Calendar View), open work, Asana completions in the last 14 days (never before
    `trackedFrom`), pace = completions per present day, days of work = open ÷ pace. Room: Away
    today, Has room (< 1 day), Busy (< 2.5), Full, or No pace yet. "Could take" suggests who could
    pick up each ready, unassigned subtask: in today, completed the same stage and inspection type
    in the window, least work held, until they would hold 2 days. A hint only: assigning stays in Asana.
* **Workload alerts** (11 Dec 2026, `computeAlerts` with the stored stage subtasks; thresholds in
  Settings), one per person or stage, not per subtask:
  * Analyst overloaded: more open assigned subtasks than `analystOpenMax` (25; critical at twice).
  * Work stuck: On hold / Quality issue for `stuckDays` (3) or more. Asana keeps no status-change
    date, so `status_since` is the day the app first saw the current status (reset when it
    changes); the clock starts from the first sync after this change.
  * Unassigned work due: ready, unassigned and due within `unassignedDueDays` (2) or late, per
    stage (critical when any is late).
  * Asana vs User Input gap: last full week, flagged gaps (info), only for weeks from `trackedFrom`.
  * Each links to the Analysts page already filtered.

## 10a. Keeping pages fast (10 Dec 2026)

On Vercel each copy of the app holds at most 3 database connections, so every extra round trip to
Supabase queues. Rules the code follows:

* **Settings once per render**: `settingsSnapshot()` (`lib/db/settings-snapshot.ts`) reads the whole
  small `settings` table once per page; `getSettings`, `getProcessTargets`, `getPageAccess`,
  `getDataMode`, `getDataVersion` read from it. React's `cache` only memoises during a render, so
  server actions and API routes still read fresh values after a save.
* **One wave in `getDataset`**: sync run, settings and tasks are read together; the big tables are
  read only when a newer sync or in-app write exists (in-memory cache per server copy).
* **Asana counts once per render** (`asanaCountRows`), shared by the pipeline cards, their "raised"
  figures and the quality panels.
* **Compact payloads**: the leave calendar sends one letter per person-day and draws the grid in the
  browser (`leave-calendar-grid.tsx`); the Attendance page went from ~650 KB to ~130 KB per change.

Dashboard: 24 → 15 queries per load; Attendance: 12 → 6.

## 11. Deployment notes (learned while going live)

* **Database connection:** use Supabase's **Session pooler** (port 5432). The Transaction pooler
  (6543) made pages that run ~10 queries at once hang until Vercel's 300 s limit, even with
  query pipelining disabled; the Direct connection is IPv6-only and unreachable from Vercel.
* **Safety nets:** database calls on pages fail after 25–60 s with a readable message
  (`withDbTimeout`), pages show a loading skeleton and an error panel instead of a blank screen,
  and `/api/health` reports the database's own error text (secrets redacted).
* **Cross-check values** (`reference_values`) are de-duplicated per key and can never fail a sync.
  The leave Dashboard is read only from its summary-card row.

### Identity matching (added 25 Nov)

* `@dronebase.com` addresses are the same people as `@zeitview.com` (`EMAIL_DOMAIN_ALIASES`).
* Calendar View rows without an email (e.g. the *Resigned* section) are linked to the email their
  output / leave uses when exactly one email matches the name (`src/lib/sync/identity.ts`); every
  link is listed as a `linked_by_name` note in Data Sources.
* OT tracker names fall back to "first name + surname initial" when that is unique
  ("Guruprasad B" → "Guruprasad basavaraju").

### Teams (decision 25 Nov)

Calendar View sections are **sub-teams** grouped into teams (`src/lib/teams.ts`):

| Team | Sub-teams (Calendar View section) |
|---|---|
| Wind Team | **Wind Team (core)** = the unnamed first section + Data Process + WFH sections · GWO (Field operations) · LM Blade Pilot |
| Properties-Wind-Utilities Cross Vertical | — |
| Encord Team | Encord Project |
| Former members (inactive) | Resigned/Layed OFF People · Department changed |

The Team filter accepts a whole team or one sub-team. A new section added to Calendar View
appears as its own team until it is added to the mapping.

## 12a. Productivity targets kept in the app (decision 26 Nov)

Targets no longer come from the Target tab. Settings key `processTargets` holds one range per User
Input process column (e.g. `Ext_FQC: "10-12"`); the **upper end** is the per-day target (100%).
Until an admin saves, the table agreed on 26 Nov is used (`src/lib/targets.ts`): Ext Prescreen 19,
Ext Analysis 7-8, Ext FQC 10-12, Full Internal Inspection 2-3, Int FQC 2-3, Int Pre+Analysis 2-3,
Data Process 7-8, ZDT Data Process 10, ZDT Pitch Bearing Data Process 13-15, ZDT Prescreen+Analysis 10,
ZDT Pitch Bearing Prescreen+Analysis 13-15, ZDT FQC 12, ZDT Pitch Bearing FQC 15, Audit 10,
Skyspecs Data upload 130. Pitch Bearing columns now have their own targets. A process with no range
is left out of productivity. Applies in both data modes; the Target tab is still synced but unused.

## 12. In-app data entry (decision 25 Nov: grow the current app, start fresh, team leads approve)

Settings key `dataMode` = `sheets` (default) or `app`. `switchToAppMode("START FRESH")` (admin) deletes
output, calendar, leave, delivery, overtime, references, sync issues and alerts, keeps roster, targets,
users, tasks and settings, and sets the mode. From then on `runSync` no longer reads the sheets: it
regenerates the calendar and refreshes alerts.

| Data | Entered by | Screen | Table |
|---|---|---|---|
| Daily output + extra work | the person (viewer edits own last `entry.selfEditDays` days); leads for their team | My workspace | `output_submissions` (one row per person per day) |
| Leave / WFH / working-day request | the person, or their lead | My workspace → Approvals | `leave_requests` (Pending → Approved / Declined / Cancelled) |
| Overtime | the person, or their lead | My workspace → Approvals | `overtime_entries.status` (only Approved counts) |
| Inventory per stream | lead+ | Inventory | `delivery_daily` (`delivered_manual` false = calculated from FQC output) |
| Priority sites (in every mode, see §16) | lead+ | Priority sites | `priority_sites` |
| Roster | manager+ | People & Teams | `employees` (`week_off`, `work_location`, `joined_on`, `left_on`) |
| Manual attendance mark | lead+ for their team | Attendance | `attendance_overrides` |
| Holidays, targets | admin | Settings | `holidays`, `targets` |

**Calendar engine** (`src/lib/domain/calendar-engine.ts`) writes Calendar-View-equivalent codes into
`calendar_days`, so every KPI keeps working unchanged. Per person and day, first match wins: outside
join/leave dates → no row; manual mark; holiday (approved OT → Working); week off (approved OT or
working-day request → Working); approved leave (half day → "First/Second Half X"); approved WFH or
usual place = home → WFH; else present. Window: 1 Jan of the current year to today + 120 days.

**Permissions**: `canActFor` (self; leads for the same top-level team; managers/admins for all) and
`canApproveFor` (same, but never your own request unless admin). Every write is in `audit_events`
and bumps settings `dataVersion`, which invalidates the in-memory dataset cache.

## 13. One-page Dashboard and the inventory pipeline (decision 26 Nov)

`/` opens **/dashboard**, a single "command center" page that auto-refreshes every 60 s:
hero (date, people today, productivity, latest output day, approvals/alerts), **inventory
pipeline** (one card per Asana tracker: total, change since the previous count, 60-day trend,
every stage), priority sites, work logged per process (never added across processes),
attendance + upcoming leave, productivity by team + top performers, deliveries and alerts.
The sidebar shows Dashboard, Asana explorer, Priority sites, My workspace, Approvals, Inventory,
Reports, Alerts, Settings; the detailed pages sit under "More".

> **4 Dec 2026: the Inventory sheet is no longer read** (see §16). The rest of this section describes
> how the sheet was read until then; its counts stay in `pipeline_counts` as history.

**Former source: "Wind-Inventory Count – 2026"** (`1Xad0Er1…`, env `SHEET_INVENTORY_ID` overrides the
built-in ID). Tabs read: the 7 tracker tabs and `Priority` (Summary, Headcount, Log-In and
Asana Sections are not read: the dashboard recomputes them, and the app logs who changed what).

| Tracker (tab) | Stages |
|---|---|
| External Blade Analytics (Asana - Wind Analytics Daily Tracker) | Prescreen, ZV Analysis, Accurance Analysis, Nordex Analysis, Nordex FQC, FQC, Quality Issues |
| External Quality Issues | Engineering – needs review, Ops – action needed, Ready for analysis, Product-related issues |
| Internal Blade Analytics | Prescreen + Analysis, FQC, Quality Issues |
| Internal Data Process | Pending upload, Data available to download, In pre-processing, Pilot uploader |
| Zero Down Time Analytics | Prescreen + Analysis, FQC, Quality Issues |
| ZDT Data Process | ZDT pre-processing, ZDT pilot uploader |
| ZV–Skyspecs GE Upload | Yet to upload, In progress, Issue / error |

Rules: a tracker's total is the sum of its stages (each WTG sits in one stage). Unlike the sheet's
Summary (2121 on 26 Nov), the External total **includes Nordex Analysis and Nordex FQC** — the
sheet's Total column sits before the Nordex columns. Trackers are never added together. Update days (checked against the sheet on 1 Dec 2026): a day
on which at least 4 of the 7 trackers have numbers is an update day, and every tracker's row counts on
it, zeros included (a genuinely empty pipeline); on other days only trackers with numbers count (e.g. a
Saturday when only Skyspecs was filled). Counts carry forward until the next count. The Priority tab's
closing "Total" row is not a site. Verified: on 1 Dec the app's totals equal the Summary tab for every
tracker (External differs only by Nordex, see above).
Tables: `pipeline_counts (tracker, stage, date)` (history only since 4 Dec), `priority_sites`
(kept in the app since 4 Dec). The in-app daily count form on **Inventory** was removed on 4 Dec.

### Database connections on Vercel (fixed 1 Dec 2026)
Supabase's session pooler (port 5432) allows `pool_size` = 15 client connections in total. Vercel
runs one copy per page and pauses copies between requests, and a paused copy kept its idle
connections, so pages failed with `EMAXCONNSESSION max clients reached`. The app now uses
node-postgres (`pg`) with `attachDatabasePool` from `@vercel/functions`, which keeps a copy alive
just long enough to close idle connections before it is paused. Each copy opens at most 3
connections (`DB_POOL_MAX`) and closes idle ones after 5 s (`DB_IDLE_MS`). Measured locally: 5
connections while six pages load at once, 0 eight seconds later. Cloud connections are encrypted;
`sslmode=disable` in `DATABASE_URL` turns that off.

## 14. Asana as the source of the pipeline (decision 2 Dec 2026)

The Inventory sheet's tracker tabs are manual daily counts of Asana sections. The app now reads Asana
directly (read-only, personal access token in `ASANA_TOKEN`) on every sync, counts **open top-level
tasks** per stage and stores one row per tracker/stage/day in `asana_counts` (the day's latest count
wins). Rules live in `web/src/lib/asana/boards.ts`:

| Tracker | Asana board | Rule |
|---|---|---|
| External / Internal / ZDT Blade | Wind Analysis Pipeline | sections Prescreen / Analysis / FQC, split by *Inspection Type - Wind*. External Analysis by *Analysis Team_W* (Accurance → Accurance Analysis; any other team or none → ZV Analysis. A separate Vindson stage was removed on 4 Dec: no tasks had it); Client contains "Nordex" → Nordex Analysis / Nordex FQC. Inspection type *Tower/Transition Piece* counts with Blade External (decision 7 Dec), e.g. in External FQC |
| Quality Issues (all three) + External QIs | Wind – Quality Issues | by *Inspection Type*; stages Engineering – Needs Review, Ops – Action Needed, Product Related, Resolved/Reviewed Ready for Analysis, **Awaiting Recapture/Reupload** (own stage); Duplicate/Cancelled not counted |
| Internal Data Process | Internals Holding Queue | Pending Upload, Data Available in G-Drive, Pre-Processing, Pilot Uploader |
| ZDT Data Process | ZDT Holding Queue | **Pending Upload** (new), Pre-Processing, Pilot Uploader |
| ZV–Skyspecs | ZV-Skyspecs- GE Upload Tracker | Yet to Upload Data, In Progress, Issue/Error (Uploaded = done) |
| Critical Damages *(new panel)* | Critical Damages – Wind | Needs review, Notify customer |
| Missed Defects *(new panel)* | Master_Missed_Defect_Tracker_2026 | Prescreen / Analysis / FQC Missed Checkpoints |
| Accurance Missed *(new panel)* | Accurance_Missed_Defect_Tracker_2026 | Yet_To_Be_Reviewed |

Tasks in sections no rule covers are stored as `_unsorted` (and pipeline/QI tasks of other inspection
types as diagnostics) so they show on Data Sources instead of disappearing.

**Only tasks in active work are counted** (decision 3 Dec 2026). In Prescreen, Analysis and FQC of
the Wind Analysis Pipeline a task counts in its stage only when its *Subtask Status - Wind* is
**Priority, In Progress or Not Started** (or not set). Any other status — On Hold, Quality Issue,
Quality Issue RESOLVED, Review Completed, Complete — means the WTG is with Ops / Engineering or not
being worked, so it is stored in the `_raised` diagnostic stage instead: not in any total, shown on
each Dashboard card as "+N not in active work, not counted" (linking to them) and on the Data
Sources Asana card. The holding queues are not affected (their Pending Upload tasks are
"On Hold · Awaiting Data Delivery" by design: waiting for data, not raised), nor is the QI board
(its tasks are the quality issues). The
Asana explorer leaves these tasks out by default too, with a switch (*Not in active work*: Not
counted / Counted too / Only these) and a card listing them by status.

**Morning count.** Each day's row keeps `count` (latest read) and `morning_count` (first read at or
after `ASANA_MORNING_AT`, default 09:30 IST). It was used to compare with the sheet, which the team
counted around 09:30 IST; it is kept for reference. Note: on the two missed-defect boards, handled tasks stay *open* in the "Reviewed" section,
so "awaiting review" is often 0 (correct, not an error).

**Rollout (2–4 Dec).** A parallel run compared Asana with the Inventory sheet on Data Sources, with
an admin switch (settings key `pipelineSource`). Both were removed on 4 Dec, when Asana became the
only source (§16). A board that cannot be read keeps its previous counts and the sync is marked
partial.

### Missed defects by period (decision 2 Dec)
Every task of *Master_Missed_Defect_Tracker_2026* and *Accurance_Missed_Defect_Tracker_2026* (open
and completed) is stored in `asana_defects` on each sync: logged date (task creation, India date),
**analyst = assignee**, work stage (*Work Type*), severity, defect type (multi-select: counted once per
type), WTG, reviewed (completed or in "Reviewed"). The Dashboard card *Missed defects logged* shows
Today / This week (Monday–today) / This month / a date range, with totals, "awaiting review",
breakdowns by analyst, stage, severity and type, and the list with links to Asana.

## 15. Dashboard filters, quick access and the Asana explorer (decision 2 Dec)

**Dashboard.** One filter bar (period preset or range, team/sub-team, person) drives every card:
people (single-day period, otherwise today), productivity, team bars, top performers, output day,
deliveries and missed defects (person = analyst/assignee). The pipeline and critical damages are live
counts and do not depend on the period. A quick-access row opens Attendance, Output, People,
Reports, Asana explorer, Priority sites, Tasks, Alerts (and My workspace / Approvals / Inventory in in-app mode),
carrying the same filters. Every pipeline stage links to its tasks in the explorer.

**Asana explorer (`/asana`).** Open tasks of the Pipeline (all open sections), Quality Issues, both
Holding Queues and Critical Damages are stored in `asana_tasks` on each sync with: section, the
tracker/stage they count in (same `classifyTask` rules as the counts), inspection type, client,
region, country, analysis team, site, WTG, subtask status, hold reason, QI status, customer expected
delivery date. Filters (all combinable, dropdowns narrowed by the other filters, applied on change):
board, section, tracker, stage, inspection type, client, region, country, analysis team, status, hold
reason, text search, past delivery date. **Every filter takes several values** (a dropdown of checkboxes,
applied when the list closes; URL `client=A&client=B`; Status is grouped into active work and not in
active work). *Not in active work* stays a single choice (not counted / counted too / only these).
The explorer opens on the **Wind Analysis Pipeline** board (decision 3 Dec): with no Board in the URL
and no Tracker, Board = pipeline. A Tracker link (Dashboard cards, e.g. External Quality Issues or the
holding queues) opens on every board, since those tasks live on other boards. Unticking the board or
removing its chip writes `board=all`. *By analysis team* counts tasks in the **Analysis** section only (decision 4 Dec): the
Analysis Team field stays set after a task moves to FQC, so counting every section made Zeitview +
Accurance exceed the Analysis count. Clicking a team filters Section = Analysis too. The *Quality issues* KPI counts the QI board with every filter
but Board.
Statuses picked by hand are shown even when they are not in active work, so picking *Quality Issue*
lists those tasks without changing the *Not in active work* switch. KPIs, click-to-filter breakdowns, and a sortable task table
with CSV export and links to Asana. Each task also links to its WTG in Zeitview Insights (*Open WTG*,
new tab): the *Core Insights Link* field (the inspection, newer tasks), else the *Insights link* field
(the mission's share link). Only plain `https://` values are used as links. Skyspecs (3,000+ upload tasks without these fields) stays as counts.

## 16. Asana only: the Inventory sheet is retired (decision 4 Dec 2026)

The team filled in the Wind-Inventory Count sheet by hand from Asana, and the sheet is being removed,
so the app reads Asana directly for everything that sheet held.

* **Sync.** The sheet is no longer read (`WORKBOOKS` has three workbooks; the Inventory parser is
  gone) and `pipeline_counts` / `priority_sites` are no longer replaced by the sync.
* **Pipeline cards** always come from `asana_counts`. For trends, `pipeline_counts` (the sheet's old
  counts) is used only for days before a tracker's first Asana count; a tracker Asana has never
  counted shows no count, rather than the sheet's last value. The source switch, the
  *Asana vs Inventory sheet* comparison and the in-app daily count form were removed. Data Sources
  shows an **Asana** card instead: last read, today's count per tracker and stage, tasks not in
  active work, diagnostics and links to the boards.
* **Priority sites** (`/priority`, every data mode; leads and above edit, everyone can view). The
  list (site, customer, requested by, SLA, status, ETD, comments) is kept in `priority_sites`. The
  rows already copied from the sheet's Priority tab stay. The WTG counts are **live from Asana**
  (`web/src/lib/priority.ts`), using the open tasks in `asana_tasks`:
  * Which Asana *Site*: the one a lead picked (`asana_site`, offered from the open tasks' sites);
    otherwise the site with the same name (ignoring case, spaces and punctuation); otherwise the
    only Asana site that contains the name or is contained in it ("Cleanmax Babra- P-8003" →
    "Envision- Cleanmax Babra- P-8003"). When several fit ("Santa Cruz" → II, III, IV), nothing
    is counted and the page asks a lead to pick one. When none fits, the site has no open WTGs.
    A name-only match must also be the same customer (9 Dec 2026, `sameCustomer`: same first word
    or one name a prefix of the other, e.g. "Envision" ~ "Envision India", "GE" ~ "GE Vernova"):
    "Torrent Gujurat" (GE) used to take Envision's Asana site "Torrent" and showed its WTGs. An
    Asana site whose tasks all have another client is dropped, and the row says so ("… is another
    customer's; pick it in Edit if it is this site"). Unknown customer or client still matches by
    name; an exact name or a lead's pick is always used.
  * **Filters** (decision 4 Dec, same pattern as the explorer, in the URL so views can be shared):
    multi-select Status, Customer, Inspection type, Requested by, SLA (spellings such as "In-progress" / "In progress"
    count as one value; "" and "--" are "(not set)"), ETD (overdue = past and not complete, due in 2
    days, no ETD), Asana (has WTGs, no open WTGs, site to pick) and a search over site, customer,
    requester, comments and Asana site. Removable chips, "Showing n of m", quick *Overdue* and
    *Open only* links. Logic in `filterSites` / `siteOptions` (`web/src/lib/priority.ts`).
  * Prescreen / Analysis / FQC = open tasks in those sections of the Wind Analysis Pipeline that
    are being worked (Subtask Status Priority / In Progress / Not Started or not set, as on the
    Dashboard). QI = open tasks on Wind – Quality Issues. A WTG with a quality issue counts in QI
    only (decision 4 Dec): its pipeline task ("Quality Issue" status), or any pipeline task whose
    WTG is open on the QI board for the same site, is left out of Prescreen / Analysis / FQC.
  * Inspection type = the "Inspection Type - Wind" values of the site's open pipeline and QI tasks,
    shortened ("Blade External" → External), External / Internal / ZDT first; "—" when none.
    A lead can also pick the site's inspection type in the form (`priority_sites.inspection_type`,
    migration 0009; External / Internal / ZDT, empty = all types): then only that type's tasks are
    counted (Prescreen, Analysis, FQC, QI) and the column shows the picked type.
    The *Inspection type* filter (multi-select) keeps sites with any picked type; "(not set)" = no
    open tasks.
  * **Sites page, two tabs** (decision 7 Dec): the nav item is now *Sites* (`/priority`). Tab
    *Priority sites* is the list above. Tab *All Asana sites* (`/priority?view=asana`) lists every
    site with open Asana work, built on each sync from `asana_tasks` (`web/src/lib/site-directory.ts`):
    site as named in Asana (one row per name ignoring case and spacing), customer(s) (*Client*),
    inspection type(s), analysis team(s), open tasks in Prescreen / Analysis / FQC / QI. Scope
    "Prescreen to FQC" (default) or "Anywhere in Asana" (every board the app reads). Filters:
    customer, inspection type, analysis team (e.g. Accurance), search. *Copy site names* (one per
    line) and *Copy table* (tab-separated, pastes into a spreadsheet) copy what is shown, e.g. to
    give a third-party team access.
  * **Ready to close** (decision 4 Dec): Status is set by leads, never from Asana. A site that is
    not Complete and not On hold, with no WTG in Prescreen / Analysis / FQC and no open quality
    issue in Asana, shows "Nothing open in Asana — done?" and a *Mark complete* button (leads; asks
    to confirm, sets Status = Complete, audited as "completed"). Not shown before Asana has been
    read, nor when several Asana sites fit. Filter Asana = "Ready to close" and a quick
    *Ready to close (n)* link list them (`readyToClose` in `web/src/lib/priority.ts`). WTGs = Prescreen + Analysis + FQC, as in the
    old sheet. The old typed-in columns (`wtgs`, `prescreen`, `analysis`, `fqc`) are kept but no
    longer shown.
* **What did not reproduce.** On 4 Dec the sheet said ZV Analysis 845 and External QI "Ops – action
  needed" 83. Asana that evening gave ZV Analysis 753 (Zeitview, active statuses) and 759 (any
  status), and Ops – Action Needed 22. The Ops figure equals Ops + Awaiting Recapture/Reupload +
  Duplicate/Cancelled (22 + 49 + 12), which suggests the sheet put every QI not with Engineering
  under Ops. No Asana view gave 845. The app keeps its rules (§14), which are documented and
  repeatable.

## 17. Advanced Reports (decision 8 Dec 2026)

The Reports page and its exports are built by one function, `buildFullReport`
(`web/src/lib/domain/report-full.ts`), so the page and the Excel / CSV / PDF files always agree.

- **Comparison.** Daily reports compare with the day before; weekly, monthly and custom ones with
  the same dates last month (§6.7, decision 9 Dec 2026).
  Counts show the percent change and the difference; percentages (attendance, productivity,
  target vs actual) show the change in points.
- **Chapters.** Tables and charts are grouped into People & attendance, Output & productivity,
  Delivery & quality, Asana pipeline & defects, and Tasks. The page has a contents bar; empty
  tables collapse into one "Nothing to report" line; every table can be sorted, searched and
  downloaded as CSV on its own.
- **Charts** (page only; the exports carry the tables behind them): target-days per day or week,
  productivity against the 100% line, productivity by team (or sub-team), output by process this
  period vs the previous one, WTGs in the Asana pipeline per day, missed defects by severity.
- **Asana chapter** (`report-asana.ts`, pure and unit-tested):
  - pipeline at the start vs the end of the period, per tracker and stage, plus Critical Damages.
    Start = the last Asana count on or before the day before the period; End = the last count on
    or before its last day. Counts carry forward to days without a count;
  - "WTGs in the pipeline" = External + Internal + ZDT totals at the end of the period;
  - missed defects logged in the period, from the Missed Defects and Accurance Missed Defects
    boards: by analyst, severity and defect type, plus the full log. With a person selected,
    only that analyst's defects.
- **Findings** are tagged critical, warning, info or good and listed most urgent first. The PDF and
  Excel files carry the tag; Excel colours it and adds filters to every sheet.
- Previous / Next buttons step through days, weeks or months (Next stops at today).

### Sites: Insights and Asana links (8 Dec 2026)

The "All Asana sites" tab has two link columns:
- **Insights**: the site inspection's Assets list in Insights (Inspections › <site>, every WTG).
  WTGs of one site inspection share `/inspections/<mission>/<site inspection>` in their Core
  Insights Links; the link is `…/<mission>/<site inspection>/assets?view=list&tab=assets&assetClass=Wind&oid=<org>`
  (`siteInsightsUrl`, address confirmed by the user). Both earlier forms were wrong: without
  `/assets` Insights shows another page, and the WTG's own link (with `assetInspectionId`) opens
  that one WTG. A site with several inspections gets one link each, newest first (by the newest
  task's Asana created date). The per-mission share link ("Insights link") is not a site
  inspection, so a site with only those shows "—". "Copy table" adds an "Insights link" column.
  Older tasks have no Core Insights Link; their "Link_W" is used instead when it is a new Insights
  address (`insights.zeitview.com/inspections/…`), not an old `ge.insights.dronebase.com` one. A
  site still shows "—" when none of its tasks has either, e.g. new WTGs in Internals Holding /
  pre-processing, whose Core Insights Link Asana fills in later.
- **Asana**: Asana has no site-level item (each WTG is a task), so the link opens the Asana
  explorer on that site (`/asana?site=…`), where every task opens in Asana and in Insights. The
  explorer's `site` filter matches the site ignoring case, spaces and punctuation (as the Sites
  page groups names), and the link also sets the row's scope and every status, so the explorer
  shows exactly the row's "Open tasks".

The **Priority sites** tab has the same two columns (9 Dec 2026, `prioritySiteLinks`), built from
the open tasks of the priority site's matched Asana site on the boards its counts come from
(Wind Analysis Pipeline and Wind – Quality Issues), only of the picked inspection type when one is
set. The Asana link opens the explorer on those boards, that site, every section and status (and
the picked type as named in Asana), so "N tasks" is what the explorer lists. It can be more than
WTGs + QI, which count only WTGs being worked. A site with no matched Asana site (none, or several
to pick from) or no open tasks shows "—".


### Advanced Dashboard (8 Dec 2026)

`lib/domain/dashboard.ts` (pure, unit-tested) feeds three additions to the Dashboard:
- **Needs attention** strip under the filter bar: things to act on now, critical first. Each opens
  the list behind it, with the same count:
  - WTGs past their delivery date in Prescreen / Analysis / FQC → `/asana?overdue=1&inwork=1`;
  - open critical damages → `/asana?tracker=critical`;
  - priority sites past ETD, and due within 2 days → `/priority`;
  - critical alerts → `/alerts`;
  - WTGs not in active work in Prescreen / Analysis / FQC (on hold, quality issue, …, the three
    biggest statuses named) → `/asana?raised=only&inwork=1`;
  - approvals waiting (in-app entry);
  - people present on the last working day who logged no output → `/attendance#today`.

  The Asana counts use the explorer's own filter (`exploreRows`), so the link shows the same
  number. With nothing to show it says "All clear".
- **Comparison chips** on the hero stats. Present, on leave, absent and the output day compare
  with the previous working day; productivity compares with the same dates last month
  (`comparisonPeriod`), in percentage points. Green = better, red = worse; hovering gives the
  exact change. No chip when both values are 0.
- **Trends**:
  - WTGs in the pipeline over the last 30 days, by tracker (Asana counts carried forward);
  - output in target-days, stacked by work category;
  - productivity, with the 100% target line.

  The output and productivity charts follow the filter bar's period (a single day shows the 14
  days up to it), per day, per week above 45 days and per month above 120. They stop at the
  latest day whose output is in, so a half-logged today doesn't show as a drop. Days with no
  presence and no output (weekends, holidays) are left out.

### Asana explorer: Site, WTG ID and Serial columns (8 Dec 2026)

The task table has separate **Site** (Asana "Site Name"), **WTG ID** and **Serial #** columns.
Asana keeps the WTG as one field, "WTG ID#" = `<WTG ID> - <serial>` (e.g. `F-07 - 342206300`),
which `splitWtg` splits. A value without " - " is all WTG ID, and an empty half shows "—". The
CSV download has the same columns.

### Priority sites: "will we make it?" (9 Dec 2026)

Each open priority site gets an estimated finish, compared with its ETD (`lib/forecast.ts`, pure
and tested):
- **Finishes are recorded by the sync** (`asana_done`, migration 0010). Before the open tasks are
  replaced, pipeline tasks that were open at the last sync and are gone now (moved to Complete,
  which is not read) are recorded as finished that day, unless the same site + WTG is now open on
  Quality Issues (sent back, not done). Both boards must have been read; if over half of a large
  pipeline (50+ tasks) vanishes at once it is treated as a partial read and nothing is recorded.
  `settings.asanaDoneSince` is the first day this ran: history starts with the deploy.
- **Pace** = the site's own finishes over the last 14 days (or the days since tracking started),
  matched like the counts (same Asana site ignoring case and punctuation, the picked inspection
  type). **Estimated finish** = today + WTGs still to do (being worked + QI) ÷ pace.
- **States** under the ETD on the Sites table: *on track* (green), *N days after ETD* (red, "at
  risk"), *No WTG finished in N days* (amber, "stalled"), *Measuring pace* for the first 3 days,
  nothing for sites with no or several Asana matches. Paces under one a day show per week.
- **At risk** = estimate after the ETD, or stalled with an ETD still ahead (`atRisk`; overdue
  sites stay under Overdue). ETD filter "At risk (forecast)", a quick "At risk (n)" chip, a
  "Priority sites at risk" box in the dashboard's Needs attention, and "est. <date>" on the
  dashboard's Priority sites card.
- A guide, not a promise: it assumes the recent pace continues and that tasks leave the pipeline
  only when finished.

### Page access (9 Dec 2026)

**Settings → Page access** lets an admin choose, page by page, which roles (Viewer, Lead,
Manager) may open it; admins always see everything. Stored as `settings.pageAccess`
(`{ pageId: roles[] }`); `lib/page-access.ts` (pure, tested) holds the page list and the rules,
`lib/domain/page-access.ts` reads and saves it (once per request).
- Defaults are the app's behaviour before (every page open, role pages from their floor), so
  nothing changes until an admin saves.
- Floors can't be lowered: Approvals and Inventory need Lead, People & Teams needs Manager.
  Dashboard and Settings are locked open, so no one is locked out.
- Enforced on the server: each page starts with `requirePageAccess(id)` (`lib/page-guard.tsx`),
  which renders "You don't have access to this page" instead of the page. A page's sub-pages count
  as the page (`/employees/<key>`, `/employees/compare`). The report download (`/api/export`)
  follows Reports and answers 403.
- Hidden from the sidebar (`NavInfo.pages`), the dashboard quick links, hero cards and attention
  strip (shown without a link), and search results (people and leave follow Employee
  Performance, tasks follow Tasks, processes follow Output; date links each their page).
- Local testing: with `AUTH_DEV_BYPASS=1`, `DEV_USER_ROLE=viewer|lead|manager` signs in as that
  role (never in production).

### Access and handover (8 Dec 2026)

[`docs/HANDOVER.md`](HANDOVER.md) explains how to give co-leads and managers access, and how to
move every account behind the app off one person. **Settings → Ownership & handover**
(managers and admins; `lib/ownership.ts`, pure and tested) checks what the app can see:
- at least two admins;
- at least two `ADMIN_EMAILS`;
- whose account `ASANA_TOKEN` belongs to (Asana `GET /users/me`, cached for an hour). It warns
  until `ASANA_TOKEN_SHARED=1` says the token is from a shared account;
- the Google service account the sheets must stay shared with.

Each item is **done** (green tick), **to do** (grey dashed circle) or **needs action** (amber):
- *To do* is for handover steps that can wait, because the app works today but depends on one
  person: one admin, one `ADMIN_EMAILS` entry, or a personal Asana token. The owner chose to keep
  these on their name for now (8 Dec).
- *Needs action* is for something missing or broken: no admin, no `ADMIN_EMAILS`, no or a failing
  Asana token, or no Google service account.

### Zeitview branding (8 Dec 2026)

* **Logos** in `web/public/brand/`:
  * `zeitview-logo.png`, dark wordmark, for light backgrounds;
  * `zeitview-logo-white.png`, for the dark sidebar and dark mode;
  * `zeitview-mark.png`, the purple arc alone, for the collapsed sidebar.

  The browser tab icon (`src/app/icon.png`, `apple-icon.png`) is the arc on white. The sign-in
  page switches between the two wordmarks with `.logo-on-light` / `.logo-on-dark`, which follow
  both the system theme and the theme toggle. The middleware lets `/brand/` and the icons through
  without sign-in.
* **Colours** follow the logo:
  * accent Zeitview purple `#5B48FB` (dark mode `#8B7DFF`, for contrast);
  * neutral near-black ink `#181A1C`, and neutral greys instead of the earlier blue-tinted ones;
  * the sidebar, hero, gradients and glows are purple.

  Chart series colours are unchanged, so the External / Internal / ZDT colours stay the same.
