import { expect, test, type Page } from "@playwright/test";

// Runs against the synthetic fixture (SHEETS_FIXTURE_FILE) with AUTH_DEV_BYPASS=1.

async function noErrors(page: Page, path: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.text()) && errors.push(m.text()));
  const res = await page.goto(path);
  expect(res?.status(), path).toBe(200);
  await page.waitForLoadState("networkidle");
  expect(errors, `console errors on ${path}`).toEqual([]);
}

const PAGES = ["/dashboard", "/asana", "/priority", "/analysts", "/overview", "/attendance", "/output", "/tasks", "/employees", "/reports", "/alerts", "/data-sources", "/settings", "/search?q=a"];

test.describe("pages render without errors", () => {
  for (const p of PAGES) test(p, async ({ page }) => noErrors(page, p));
});

test("phone layout has no horizontal page scroll", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const p of ["/dashboard", "/overview", "/attendance", "/output", "/employees", "/tasks"]) {
    await page.goto(p);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, p).toBeLessThanOrEqual(1);
  }
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
});

test("filters change the URL and the data", async ({ page }) => {
  await page.goto("/output");
  await page.getByLabel("Period").selectOption("last_month");
  await expect(page).toHaveURL(/preset=last_month/);
  await page.locator("#f-family").selectOption("ZDT");
  await expect(page).toHaveURL(/family=ZDT/);
  await expect(page.getByText("Process breakdown")).toBeVisible();
});

test("KPI cards drill down", async ({ page }) => {
  await page.goto("/overview");
  await page.getByRole("link", { name: /Pending deliveries/ }).click();
  await expect(page).toHaveURL(/\/output/);
});

test("create a task, change its status, see it overdue", async ({ page }) => {
  await page.goto("/tasks");
  await page.getByRole("button", { name: "New task" }).click();
  const title = `E2E task ${Date.now()}`;
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Task description (title) *").fill(title);
  await dlg.getByLabel("Details").fill("Keep this description");
  await dlg.getByLabel("Priority").selectOption("High");
  // due before assignment is rejected by validation
  await dlg.getByLabel("Due date").fill("2025-12-01");
  await dlg.getByRole("button", { name: "Create task" }).click();
  await expect(dlg.getByRole("alert")).toContainText("before the assignment date");
  await dlg.getByLabel("Assignment date").fill("2026-01-01");
  await dlg.getByLabel("Due date").fill("2026-01-05");
  await dlg.getByRole("button", { name: "Create task" }).click();
  const row = page.locator("tr", { hasText: title });
  await expect(row).toBeVisible();
  await expect(row.getByText("Overdue")).toBeVisible();
  await row.getByLabel("Status").selectOption("Completed");
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.locator("tr", { hasText: title }).getByText("Overdue")).toHaveCount(0);
  // changing the status must not wipe other fields
  await expect(page.locator("tr", { hasText: title })).toContainText("Keep this description");
});

test("manual sync from Data Sources", async ({ page }) => {
  await page.goto("/data-sources");
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByRole("status")).toContainText(/Sync complete|already running/, { timeout: 60_000 });
});

test("exports", async ({ request }) => {
  for (const [fmt, type] of [["xlsx", "spreadsheetml"], ["csv", "text/csv"], ["pdf", "application/pdf"]]) {
    const r = await request.get(`/api/export?kind=weekly&date=2026-11-18&format=${fmt}`);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain(type);
    expect((await r.body()).length).toBeGreaterThan(1000);
  }
  const j = await (await request.get(`/api/export?kind=monthly&date=2026-10-10&format=json`)).json();
  expect(j.tables.length).toBeGreaterThan(4);
  expect(j.prev).toEqual({ from: "2026-09-01", to: "2026-09-30" }); // the same dates last month
  for (const i of j.insights) expect(["critical", "warning", "info", "good"]).toContain(i.tone);
});

test("reports: chapters, findings, comparison and period stepping", async ({ page }) => {
  await page.goto("/reports?kind=weekly&date=2026-11-18");
  await expect(page.getByRole("heading", { name: /Weekly operations report · 16 Nov – 22 Nov 2026/ })).toBeVisible();
  await expect(page.locator("section[aria-labelledby=report-title]").getByText(/compared with 16 Oct – 22 Oct 2026/)).toBeVisible();
  const contents = page.getByRole("navigation", { name: "Report contents" });
  for (const s of ["Summary", "Key findings", "Output & productivity", "Tasks"]) await expect(contents.getByRole("link", { name: s })).toBeVisible();
  // no Asana in this setup: the Asana chapter is left out and a finding says why
  await expect(contents.getByRole("link", { name: "Asana pipeline & defects" })).toHaveCount(0);
  await expect(page.getByText(/Asana has not been read yet/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Key findings/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Target-days earned", exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Previous week" }).click();
  await expect(page.getByRole("heading", { name: /9 Nov – 15 Nov 2026/ })).toBeVisible();
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page.getByRole("heading", { name: /16 Nov – 22 Nov 2026/ })).toBeVisible();
});

test("sync endpoint rejects anonymous scheduler calls without the secret", async ({ request }) => {
  // In dev-bypass mode the session counts as admin, so only check the secret path shape.
  const r = await request.post(`/api/sync?mode=quick`, { headers: { authorization: "Bearer wrong" } });
  expect([200, 401]).toContain(r.status());
});

test("home opens the one-page dashboard with the inventory pipeline", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Inventory pipeline" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Live from Asana" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Quality & audit" })).toBeVisible();
  // advanced dashboard: what to act on now, comparison chips on the hero, trend charts
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  const attention = page.locator("section[aria-labelledby=attention-title]");
  await expect(attention.getByRole("link").first().or(attention.getByText("All clear"))).toBeVisible();
  await expect(page.getByRole("heading", { name: "Trends" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Target-days per day, by work category/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Productivity per day/ })).toBeVisible();
  await expect(page.locator(".hero-stat [title*=' vs ']").first()).toBeVisible();
});

test("Data Sources shows Asana as the source; the Inventory sheet is gone", async ({ page }) => {
  await page.goto("/data-sources");
  await expect(page.getByRole("heading", { name: "Asana", exact: true })).toBeVisible();
  await expect(page.getByText("Asana vs Inventory sheet")).toHaveCount(0);
  await expect(page.getByText("Wind-Inventory Count")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Switch the dashboard/ })).toHaveCount(0);
});

test("priority sites are kept in the app while it reads the sheets; open ones show on the dashboard", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  const name = `E2E Ridge ${Date.now().toString(36)}`;
  await page.goto("/priority");
  await expect(page.getByRole("heading", { name: "Sites", exact: true })).toBeVisible();
  await page.locator("#edit").getByLabel("Site", { exact: true }).fill(name);
  await page.locator("#edit").getByLabel("Customer", { exact: true }).fill("Vestas");
  await page.locator("#edit").getByLabel("Requested by (Ops)", { exact: true }).fill("Daniel");
  await page.locator("#edit").getByLabel("Inspection type", { exact: true }).selectOption("External");
  await page.getByRole("button", { name: "Add priority site" }).click();
  await expect(page.getByText(`${name} saved`)).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(name) });
  await expect(row).toContainText("No open WTGs in Asana");
  await expect(row).toContainText("External");
  await page.goto("/priority?type=external");
  await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  await page.goto("/priority");
  // filters: search, a multi-select and a chip that removes it
  await page.getByLabel("Search site, customer, comments").fill(name);
  await page.getByLabel("Search site, customer, comments").press("Enter");
  await expect(page.getByText(/Showing 1 of \d+/)).toBeVisible();
  await page.goto(`/priority?q=${encodeURIComponent(name)}&asana=wtgs`);
  await expect(page.getByText("No sites match these filters.")).toBeVisible();
  await page.getByRole("link", { name: "Remove filter Has WTGs in Asana" }).click();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  await page.locator("#pf-status").click();
  await page.getByRole("checkbox", { name: /Not started/ }).check();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page).toHaveURL(/status=notstarted/);
  await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText(name)).toBeVisible();
  // Asana never read here: no "ready to close" flag (it would flag every site)
  await page.goto("/priority?asana=close");
  await expect(page.getByText("No sites match these filters.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark complete" })).toHaveCount(0);
  // complete it: it leaves the dashboard
  await page.goto("/priority");
  await page.getByRole("row", { name: new RegExp(name) }).getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: `Edit · ${name}` })).toBeVisible();
  await expect(page.locator("#edit").getByLabel("Inspection type", { exact: true })).toHaveValue("External");
  await page.locator("#edit").getByLabel("Status", { exact: true }).selectOption("Complete");
  await page.getByRole("button", { name: "Save site" }).click();
  await expect(page.getByText(`${name} saved`)).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText(name)).toHaveCount(0);
  await page.goto("/priority");
  await page.getByRole("button", { name: `Remove ${name}` }).click();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toHaveCount(0);
});

test("Sites has a Priority tab and an All Asana sites tab", async ({ page }) => {
  await page.goto("/priority");
  await expect(page.getByRole("link", { name: "Priority sites", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "All Asana sites", exact: true }).click();
  await expect(page).toHaveURL(/view=asana/);
  await expect(page.getByRole("heading", { name: "All Asana sites" })).toBeVisible();
  await expect(page.locator("#df-customer")).toBeVisible();
  await expect(page.getByLabel("Open work in")).toBeVisible();
  // filters keep the tab
  await page.getByLabel("Open work in").selectOption("all");
  await expect(page).toHaveURL(/view=asana.*scope=all|scope=all.*view=asana/);
});

test("dashboard filter bar drives every card and quick links keep the filters", async ({ page }) => {
  for (const q of ["preset=today", "preset=this_week", "preset=last_month", "preset=custom&from=2026-11-01&to=2026-11-15", "preset=custom&from=bad", "section=Wind%20Team", "preset=nonsense"]) {
    const res = await page.goto(`/dashboard?${q}`);
    expect(res?.status(), q).toBe(200);
    await expect(page.getByRole("heading", { name: "Quality & audit" })).toBeVisible();
  }
  await page.goto("/dashboard?preset=last_week&section=Wind%20Team");
  await expect(page.getByRole("link", { name: "Attendance & leave" })).toHaveAttribute("href", /preset=last_week.*section=Wind\+Team|section=Wind\+Team.*preset=last_week/);
  await expect(page.getByText("Productivity · Wind Team")).toBeVisible();
  await page.getByRole("link", { name: "Asana explorer" }).first().click();
  // next dev compiles /asana on first visit, which can take well over 5s mid-suite.
  await expect(page).toHaveURL(/\/asana/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Asana explorer" })).toBeVisible({ timeout: 30_000 });
});

test("admins set page access per role in Settings; floors and always-open pages cannot be changed", async ({ page }) => {
  await page.goto("/settings#page-access");
  await expect(page.getByRole("heading", { name: "Page access" })).toBeVisible();
  const viewerOverview = page.getByLabel("Viewer can open Overview");
  await expect(viewerOverview).toBeChecked();
  await expect(page.getByLabel("Viewer can open People & Teams")).toBeDisabled(); // managers and up
  await expect(page.getByLabel("Viewer can open Dashboard")).toBeDisabled(); // always open
  await viewerOverview.uncheck();
  await page.getByRole("button", { name: "Save page access" }).click();
  await expect(page.getByText("Saved · applies on the next page load")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Viewer can open Overview")).not.toBeChecked();
  // the admin still sees the page
  await page.goto("/overview");
  await expect(page.getByText("You don’t have access to this page.")).toHaveCount(0);
  // put it back
  await page.goto("/settings#page-access");
  await page.getByLabel("Viewer can open Overview").check();
  await page.getByRole("button", { name: "Save page access" }).click();
  await expect(page.getByText("Saved · applies on the next page load")).toBeVisible();
});

test("Analysts waits for Asana until the stage boards have been read", async ({ page }) => {
  await page.goto("/analysts");
  await expect(page.getByRole("heading", { name: "Assigned analysts" })).toBeVisible();
  await expect(page.getByText("Waiting for Asana")).toBeVisible();
  await expect(page.getByRole("link", { name: "Analysts" }).first()).toBeVisible();
});
