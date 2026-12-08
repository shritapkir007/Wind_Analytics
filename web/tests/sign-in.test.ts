import { describe, expect, it } from "vitest";
import authConfig from "@/auth.config";

// Who can sign in (decision: any verified @zeitview.com Google Workspace account; nobody else).
const signIn = (profile: Record<string, unknown>) => (authConfig.callbacks.signIn as (a: { profile: unknown }) => Promise<boolean>)({ profile });

describe("sign-in: who can get in", async () => {
  it("lets in any verified @zeitview.com Workspace account, whether or not an admin added it first", async () => {
    expect(await signIn({ email: "new.colead@zeitview.com", email_verified: true, hd: "zeitview.com" })).toBe(true);
    expect(await signIn({ email: "Manager.Name@ZeitView.com", email_verified: true, hd: "zeitview.com" })).toBe(true);
  });
  it("keeps everyone else out", async () => {
    expect(await signIn({ email: "someone@gmail.com", email_verified: true })).toBe(false); // personal Google
    expect(await signIn({ email: "someone@dronebase.com", email_verified: true, hd: "dronebase.com" })).toBe(false); // other domain
    expect(await signIn({ email: "x@zeitview.com", email_verified: false, hd: "zeitview.com" })).toBe(false); // unverified
    expect(await signIn({ email: "x@zeitview.com", email_verified: true })).toBe(false); // not a Workspace account
    expect(await signIn({ email: "x@zeitview.com.evil.io", email_verified: true, hd: "zeitview.com" })).toBe(false);
  });
});
