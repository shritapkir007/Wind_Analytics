import { describe, expect, it } from "vitest";
import { canOpen, canOpenHref, defaultAccess, openHrefs, pageForPath, resolveAccess } from "@/lib/page-access";

describe("page access", () => {
  it("defaults to what the app did before: every page open, role-gated pages from their floor", () => {
    const a = defaultAccess();
    expect(a.asana).toEqual(["viewer", "lead", "manager"]);
    expect(a.approvals).toEqual(["lead", "manager"]);
    expect(a.people).toEqual(["manager"]);
    expect(resolveAccess(undefined)).toEqual(a);
    expect(openHrefs(a, "viewer")).not.toContain("/people");
    expect(openHrefs(a, "viewer")).toContain("/asana");
  });

  it("applies what an admin ticked, but never below a page's floor, and locked pages stay open", () => {
    const a = resolveAccess({ asana: ["lead", "manager"], people: ["viewer", "lead", "manager"], dashboard: [], settings: [], output: ["admin", "nonsense"], extra: ["viewer"] });
    expect(a.asana).toEqual(["lead", "manager"]);
    expect(a.people).toEqual(["manager"]); // viewer and lead are below the floor
    expect(a.dashboard).toEqual(["viewer", "lead", "manager"]); // locked
    expect(a.settings).toEqual(["viewer", "lead", "manager"]);
    expect(a.output).toEqual([]); // unknown roles dropped; nobody but admins
    expect(a).not.toHaveProperty("extra");
    expect(canOpen(a, "viewer", "asana")).toBe(false);
    expect(canOpen(a, "lead", "asana")).toBe(true);
    expect(canOpen(a, "manager", "output")).toBe(false);
  });

  it("admins open everything; unknown pages are open", () => {
    const a = resolveAccess({ output: [] });
    expect(canOpen(a, "admin", "output")).toBe(true);
    expect(canOpen(a, "viewer", "search")).toBe(true);
  });

  it("maps paths and links to their page", () => {
    expect(pageForPath("/employees/AB12")?.id).toBe("employees");
    expect(pageForPath("/employees/compare")?.id).toBe("employees");
    expect(pageForPath("/overviewx")).toBeUndefined();
    const a = resolveAccess({ attendance: ["manager"] });
    expect(canOpenHref(a, "viewer", "/attendance?preset=today")).toBe(false);
    expect(canOpenHref(a, "viewer", "/output#deliveries")).toBe(true);
    expect(canOpenHref(a, "viewer", "/search?q=x")).toBe(true);
  });
});
