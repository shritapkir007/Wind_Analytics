import { describe, expect, it } from "vitest";
import { ownershipChecks } from "@/lib/ownership";

const base = { admins: ["a@zeitview.com"], envAdmins: ["a@zeitview.com"], asanaOwner: { name: "A Lead", email: "a@zeitview.com" }, serviceAccount: "reader@proj.iam.gserviceaccount.com" };
const byId = (x: Parameters<typeof ownershipChecks>[0]) => Object.fromEntries(ownershipChecks(x).map((c) => [c.id, c]));

describe("ownership & handover checks", () => {
  it("flags a single admin, a single always-admin and a personal Asana token", () => {
    const c = byId(base);
    expect(c.admins.status).toBe("todo");
    expect(c.admins.now).toBe("Only one admin: a@zeitview.com.");
    expect(c["env-admins"].status).toBe("todo");
    expect(c.asana.status).toBe("todo");
    expect(c.asana.now).toContain("A Lead (a@zeitview.com)");
    expect(c.sheets.status).toBe("good");
  });

  it("is all clear with two admins, two always-admins and a shared Asana account", () => {
    const c = ownershipChecks({ ...base, admins: ["b@zeitview.com", "A@zeitview.com"], envAdmins: ["a@zeitview.com", "m@zeitview.com"], asanaShared: true });
    expect(c.every((x) => x.status === "good")).toBe(true);
    // admins from the app and from ADMIN_EMAILS are counted once each
    expect(c[0].now).toBe("3 admins: a@zeitview.com, b@zeitview.com, m@zeitview.com.");
  });

  it("reports a missing or broken token and a missing service account", () => {
    expect(byId({ ...base, asanaOwner: null }).asana.now).toMatch(/No ASANA_TOKEN/);
    expect(byId({ ...base, asanaOwner: { error: "Asana 401: Not Authorized" } }).asana.now).toBe("The Asana token does not work: Asana 401: Not Authorized.");
    expect(byId({ ...base, serviceAccount: null }).sheets.status).toBe("warning");
    // broken or missing stays a warning; one admin / a personal token is a to-do
    expect(byId({ ...base, asanaOwner: null }).asana.status).toBe("warning");
    expect(byId({ ...base, asanaOwner: { error: "x" } }).asana.status).toBe("warning");
    expect(byId({ ...base, admins: [], envAdmins: [] }).admins.status).toBe("warning");
    expect(byId({ ...base, envAdmins: [] })["env-admins"].status).toBe("warning");
    expect(byId({ ...base, admins: [], envAdmins: [] }).admins.now).toBe("No admin is set.");
  });
});
