# Wind Ops: notes for Claude

Wind Ops is the wind team's operations app: attendance, output, productivity, the Asana pipeline,
priority sites, assigned analysts and alerts. It runs at https://wind-analytics-drab.vercel.app
on Vercel (region bom1) with a Supabase Postgres database.

Read these first: `docs/ARCHITECTURE.md` (how everything works, with every decision and its date)
and `docs/HANDOVER.md` (access, roles, and which accounts the app depends on).

## Hard rules

- **Read-only sources.** The app only reads the Google Sheets (Work Study, Leave Tracker, OT tracker)
  and Asana. Never write to them.
- **Secrets stay in Vercel.** `ASANA_TOKEN`, `DATABASE_URL`, `GOOGLE_SERVICE_ACCOUNT_JSON`,
  `AUTH_*` live only in Vercel → Settings → Environment Variables. Never ask the user to paste a
  secret into the chat, never print or commit one.
- **No passwords to keep.** The user does not want extra secrets such as `CRON_SECRET` or an
  external cron service. Syncs run from the app itself.
- Never commit generated data, `.env*` files or the local PGlite folders.
- Do not run prettier on whole files; keep diffs small.
- Never skip or weaken a test to get green.

## How we work

- Code is in `web/` (Next.js 15 App Router, React 19, Drizzle ORM, Tailwind v4, Vitest, Playwright).
- Work on a branch and open a pull request to `main`; the user reviews and merges. Before reusing a
  branch, check whether its last pull request was merged; if it was, start again from `main`.
- PR descriptions: what changes, in plain words, then the checks that were run.
- Keep `docs/ARCHITECTURE.md` up to date with every behaviour change (dated decisions).
- Before a PR, run from `web/`:
  - `npx tsc --noEmit`
  - `npx eslint src tests e2e`
  - `npx vitest run`
  - `npx next build`
  - `npx playwright test --trace off` (and `-c playwright.inapp.config.ts` for in-app data entry;
    delete `.next` and `.data/e2e-inapp` first)
- Database changes: edit `src/lib/db/schema.ts`, then `npx drizzle-kit generate --name <name>`.
  Migrations run automatically when the app connects.
- Local preview without real data: `AUTH_DEV_BYPASS=1 APP_TODAY=<date> PGLITE_DIR=<folder> npx next dev`
  (an embedded PGlite database; see ARCHITECTURE for seeding). The live site and the real
  database are not reachable from cloud sessions.
- The user prefers short, plain answers, with screenshots of UI changes.

## Asana (read with `ASANA_TOKEN`)

- Wind Analysis Pipeline (WTG tasks): project `1209994775498763`.
- Stage boards (subtasks of the WTG tasks): Prescreen - Wind `1209964707152152`, Analysis - Wind
  `1209964707152155`, FQC - Wind `1209964707152158`.
- Stage custom fields: Subtask Status `1209981608738450`, Task Assigned Date `1208622485145355`,
  Inspection Type `1210069433508947`, Analysis Team `1206928745133139`. "Analyst Assigned"
  (`1210920058177238`) holds the previous stage's person and is not used.
- **Assigned analyst = the subtask's assignee** (decision 10 Dec 2026). Assignees are often empty
  until work is picked up; Task Assigned Date is mostly blank. The Accurance vendor's work is left
  out of "ready, unassigned".
- Asana completions are only complete from `trackedFrom` (settings `asanaStages`); never compare
  earlier days, so missing history never shows as a gap.

## Product decisions worth knowing

- Team Leads and Tech. Associates log output only occasionally: they are not "no output" and their
  productivity counts only days they logged.
- Date presets include Tomorrow (planned attendance); a Friday's Tomorrow is Saturday, which is fine.
- Unplanned leave counts as leave; only LoP is "absent".
- Productivity targets are kept in the app (Settings), not the sheet's Target tab.
- The Inventory sheet is no longer read; the pipeline comes from Asana.
- Alerts are grouped per person or stage (never one per subtask); thresholds live in Settings.
- Keep pages fast: one wave of database queries per page, React `cache` for repeated reads
  (ARCHITECTURE §10a).
