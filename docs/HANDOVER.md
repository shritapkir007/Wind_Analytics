# Wind Ops: access and handover guide

How to give co-leads and managers access, and how to make the app run without depending on any
one person. **Settings → Ownership & handover** in the app shows the current state of the checks
below (managers and admins).

App: https://wind-analytics-drab.vercel.app. Anyone with a verified **@zeitview.com** Google
account can sign in; nobody outside the domain can.

---

## 1. Give someone access (2 minutes, no technical steps)

1. An admin opens **Settings → Users & roles → Add user**, types the person's @zeitview.com
   address and picks a role. (People who sign in without being added get **Viewer**.)
2. Send them the app link. They sign in with Google.

| Role | Can do |
|---|---|
| Viewer | Read every page, export reports; log their own output, leave and overtime |
| Lead | + tasks, alerts; approve and enter for **their own team**; inventory; attendance marks |
| Manager | + delete tasks, Sync now, approve for everyone, roster; sees Ownership & handover |
| Admin | + settings, roles, holidays, productivity targets, go-live switches |

A lead's "own team" is the team of their row in the Calendar View sheet, matched by email. A lead
without a row there can see everything but approves nobody; give them Manager if they approve
across teams.

Roles can be changed at any time in the same list; the change applies within 10 minutes (or at
the next sign-in).

**Which pages each role sees** is set in **Settings → Page access** (admins): tick the roles that
may open each page. A hidden page leaves the sidebar, the dashboard's quick links and search, and
its address shows "You don't have access to this page". Admins always see every page; Dashboard
and Settings are always open; Approvals and Inventory need at least Lead, People & Teams at least
Manager. Until an admin changes it, every role sees what it did before.

## 2. Never have a single admin

* Make **at least two admins** in Settings (e.g. you and the manager, or two co-leads).
* Also put them in **`ADMIN_EMAILS`** in Vercel (comma-separated, then redeploy). These accounts
  are always admin, so nobody can be locked out by a wrong role change.

## 3. Accounts behind the app: move them off personal accounts

The app runs on five services. Each one should be owned by the company (or by at least two
people), not by one person's personal account. Settings → Ownership & handover checks what it can
see (admins, Asana token, Google service account); the rest is checked here.

| Service | What it does | Make it independent |
|---|---|---|
| **GitHub** `shritapkir007/Wind_Analytics` | The code; Vercel deploys from it | Transfer the repository to a company GitHub organization (Settings → Danger Zone → Transfer), or at least add a co-owner as a collaborator with Admin. Vercel follows a transfer after you reconnect the Git repository in the project settings. |
| **Vercel** project | Hosting; holds every secret as an environment variable | Move the project to a company **Vercel Team** (Project → Settings → General → Transfer Project) and invite co-leads as members. The Hobby plan is for non-commercial use only, so a team on the Pro plan is the right home for a work tool. Environment variables and the URL move with the project. |
| **Supabase** project | The database (all app data: priority sites, roles, settings, history) | Put the project in a Supabase **organization** owned by the company (Project → Settings → General → Transfer project) and invite a second Owner. |
| **Google Cloud** project | The service account that reads the sheets, and the OAuth client for "Sign in with Google" | Make sure the project sits in the company's Google Cloud organization (not a personal Gmail one), and add a second **Owner** in IAM & Admin → IAM. |
| **Asana** token (`ASANA_TOKEN`) | Reads the boards for the pipeline, explorer, Sites and Critical damages | A personal access token stops working when its owner leaves or loses access to a board. Create the token from a **shared account** (an Asana service account, or a team mailbox user) that is a member of every board the app reads, replace `ASANA_TOKEN` in Vercel, and set `ASANA_TOKEN_SHARED=1`. The app only reads; the account needs no edit rights. |

The **Google Sheets** (Work Study, Leave Tracker, OT tracker) must stay shared with the service
account address shown in Settings → Ownership & handover (Viewer). Whoever owns those sheets can
keep owning them.

## 4. Secrets (where they live, never in chat or in the code)

All are Vercel environment variables (Project → Settings → Environment Variables). After
changing one, redeploy (Deployments → … → Redeploy).

| Variable | What | How to replace it |
|---|---|---|
| `DATABASE_URL` | Supabase connection (Session pooler, port 5432) | Supabase → Connect → Session pooler; reset the database password there if it leaks |
| `AUTH_SECRET` | Signs the sign-in cookies | `npx auth secret`; everyone is signed out once |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client for sign-in | Google Cloud → APIs & Services → Credentials |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Service account key that reads the sheets | Google Cloud → IAM → Service accounts → Keys → Add key (JSON); delete the old key |
| `ASANA_TOKEN` | Asana read access | Asana → My settings → Apps → Developer apps → Personal access token (from the shared account) |
| `ADMIN_EMAILS` | Always-admin accounts | Edit the list |
| `ASANA_TOKEN_SHARED` | `1` once the Asana token is from a shared account | — |
| `ALLOWED_EMAIL_DOMAIN` | `zeitview.com` | — |

## 5. Day to day: nothing to run

* **Data refresh** is automatic: opening any page starts a quick sync when the last one is more
  than 15 minutes old. Managers can press **Sync now** (Data Sources).
* **If something looks wrong:** Data Sources shows every sync run and its errors; `/api/health`
  shows whether the database answers; Vercel → Deployments → Logs has the server errors.
* **Changing the app** (new pages, rules) needs someone with access to the GitHub repository and
  Vercel. `docs/ARCHITECTURE.md` records every rule and decision, so a new developer (or a Claude
  Code session on the repository) can pick it up.

## 6. Handover checklist

- [ ] Co-leads and the manager added in Settings → Users & roles with their roles
- [ ] At least two admins, both in `ADMIN_EMAILS`
- [ ] GitHub repository in a company organization, or a second admin collaborator
- [ ] Vercel project in a company team, co-leads invited
- [ ] Supabase project in a company organization, second owner invited
- [ ] Google Cloud project: second owner in IAM
- [ ] `ASANA_TOKEN` from a shared Asana account, `ASANA_TOKEN_SHARED=1`
- [ ] Settings → Ownership & handover shows no warnings
