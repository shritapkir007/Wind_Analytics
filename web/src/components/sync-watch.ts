"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSyncState } from "@/app/(app)/sync-actions";

export interface SyncWatch {
  /** Latest good sync when the page was rendered. */
  lastGoodId: number | null;
  /** The sync running when the page was rendered, if any. */
  runningId: number | null;
}

const EVERY_MS = 5000;
const GIVE_UP_MS = 8 * 60_000;

/**
 * Polls while a sync runs (or one is about to start in the background) and refreshes the page
 * when a newer good sync is in. Returns whether a sync is running now.
 */
export function useSyncWatch(watch: SyncWatch | undefined) {
  const router = useRouter();
  const [running, setRunning] = useState(Boolean(watch?.runningId));
  const lastGoodId = watch?.lastGoodId ?? null;
  const active = Boolean(watch);
  useEffect(() => {
    if (!active) return;
    let stop = false;
    let idle = 0;
    const until = Date.now() + GIVE_UP_MS;
    const tick = async () => {
      if (stop) return;
      try {
        const s = await getSyncState();
        if (stop) return;
        if (s.lastGoodId !== lastGoodId) {
          // keep showing "Syncing…" until the refreshed page (with the new data) arrives
          router.refresh();
          return;
        }
        setRunning(Boolean(s.running));
        // nothing running and nothing new: no sync is coming (e.g. it was not needed after all)
        idle = s.running ? 0 : idle + 1;
        if (idle >= 3) return;
      } catch {
        // a failed poll is retried on the next tick
      }
      if (Date.now() < until) setTimeout(tick, EVERY_MS);
    };
    const t = setTimeout(tick, EVERY_MS);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [active, lastGoodId, router]);
  return active && running;
}
