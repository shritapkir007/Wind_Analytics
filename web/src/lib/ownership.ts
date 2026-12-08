// "Ownership & handover" checks on the Settings page: what the app depends on, and where a single
// person is the only way in. Pure (no database, no network), so it is unit-tested.

/** good = done; todo = handover step that can wait (works today, depends on one person); warning = broken or missing. */
export type CheckStatus = "good" | "todo" | "warning";
export interface OwnershipCheck {
  id: string;
  title: string;
  status: CheckStatus;
  /** What is set up today. */
  now: string;
  /** What to do about it (warnings only). */
  fix?: string;
}

export interface OwnershipInputs {
  /** Accounts with the admin role in the app (Settings → Users & roles). */
  admins: string[];
  /** ADMIN_EMAILS in Vercel: always admin, even if someone changes their role in the app. */
  envAdmins: string[];
  /** Whose account ASANA_TOKEN is, or the error, or null when no token is set. */
  asanaOwner: { name: string | null; email: string | null } | { error: string } | null;
  /** ASANA_TOKEN_SHARED=1 in Vercel: the token belongs to a shared account, not a person. */
  asanaShared?: boolean;
  /** The Google service account the sheets are shared with, or null when not set. */
  serviceAccount: string | null;
}

const list = (xs: string[]) => (xs.length ? xs.join(", ") : "nobody");

export function ownershipChecks(x: OwnershipInputs): OwnershipCheck[] {
  const out: OwnershipCheck[] = [];
  const admins = [...new Set([...x.admins, ...x.envAdmins].map((e) => e.toLowerCase()))].sort();
  out.push(
    admins.length >= 2
      ? { id: "admins", title: "Admins", status: "good", now: `${admins.length} admins: ${list(admins)}.` }
      : {
          id: "admins",
          title: "Admins",
          status: admins.length === 1 ? "todo" : "warning",
          now: admins.length === 1 ? `Only one admin: ${admins[0]}.` : "No admin is set.",
          fix: "Add a second admin (a co-lead or the manager) below, so roles, settings and targets never depend on one person.",
        },
  );
  out.push(
    x.envAdmins.length >= 2
      ? { id: "env-admins", title: "Admins that cannot be locked out", status: "good", now: `ADMIN_EMAILS in Vercel: ${list(x.envAdmins)}.` }
      : {
          id: "env-admins",
          title: "Admins that cannot be locked out",
          status: x.envAdmins.length === 1 ? "todo" : "warning",
          now: `ADMIN_EMAILS in Vercel: ${list(x.envAdmins)}.`,
          fix: "Add a second address to ADMIN_EMAILS (comma-separated) in Vercel → Settings → Environment Variables, then redeploy. Those accounts stay admin even if a role is changed by mistake.",
        },
  );
  const o = x.asanaOwner;
  if (o == null) out.push({ id: "asana", title: "Asana connection", status: "warning", now: "No ASANA_TOKEN is set, so the pipeline is not read from Asana.", fix: "Set ASANA_TOKEN in Vercel." });
  else if ("error" in o) out.push({ id: "asana", title: "Asana connection", status: "warning", now: `The Asana token does not work: ${o.error}.`, fix: "Create a new token (see the handover guide) and replace ASANA_TOKEN in Vercel." });
  else if (x.asanaShared)
    out.push({ id: "asana", title: "Asana connection", status: "good", now: `Asana is read with the shared account ${[o.name, o.email && `(${o.email})`].filter(Boolean).join(" ")}. The app sees exactly the boards this account sees.` });
  else
    out.push({
      id: "asana",
      title: "Asana connection",
      status: "todo",
      now: `Asana is read with the token of ${[o.name, o.email && `(${o.email})`].filter(Boolean).join(" ")}. The app sees exactly the boards this account sees.`,
      fix: "If this is a person's own token, the pipeline stops updating when they leave or lose access to a board. Use a token from a shared Asana service account (or a team mailbox account) that is a member of every board, and replace ASANA_TOKEN in Vercel. Then set ASANA_TOKEN_SHARED=1 to clear this warning.",
    });
  out.push(
    x.serviceAccount
      ? { id: "sheets", title: "Google Sheets connection", status: "good", now: `The sheets are read by the service account ${x.serviceAccount}. It belongs to the Google Cloud project, not to a person; the sheets must stay shared with it (Viewer).` }
      : { id: "sheets", title: "Google Sheets connection", status: "warning", now: "No Google service account is set.", fix: "Set GOOGLE_SERVICE_ACCOUNT_JSON in Vercel." },
  );
  return out;
}
