"use server";

import { currentUser } from "@/auth";
import { syncState } from "@/lib/sync/run";

/** Polled by the header and the Sync now button while a sync runs (any signed-in user). */
export async function getSyncState() {
  await currentUser();
  return syncState();
}
