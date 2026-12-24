import { useCallback, useEffect, useRef } from "react";
import type { FarmId } from "../types";
import { listPatrolEvents } from "../video-api";
import type { PatrolEvent } from "../video-api";
import { useVideoSession, useVideoValue } from "../video-context";
import type { VideoRequest } from "../video-session";
import type { ReadState } from "./console/record-state";

const KEY = "events.catalog";
/** A list that has never come is asked for again this soon; one that came once waits for the slow refresh. */
const AGAIN_MS = 5_000;

/**
 * Patrol records for the farm, shared with any other screen through the video
 * session. One fetch on mount, then a slow refresh while the tab is visible;
 * a disabled video service (404) stops the refresh instead of retrying.
 */
export function usePatrolEvents(farmId: FarmId) {
  const session = useVideoSession();
  const [records] = useVideoValue<VideoRequest<PatrolEvent[]>>(KEY, { status: "idle" });
  /** True when the list, or word that there is none here, came. */
  const reload = useCallback(
    async () => {
      await session.run(KEY, (signal) => listPatrolEvents(farmId, signal), true);
      const now = session.read<VideoRequest<PatrolEvent[]>>(KEY);
      return now?.status === "ready" || !!now?.error?.includes("(404)");
    },
    [farmId, session],
  );
  useEffect(() => {
    void session.run(KEY, (signal) => listPatrolEvents(farmId, signal));
    const timer = window.setInterval(() => {
      const current = session.read<VideoRequest<PatrolEvent[]>>(KEY);
      if (document.visibilityState !== "visible" || current?.error?.includes("(404)")) return;
      void reload();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [farmId, session, reload]);
  // A list being read again, or missed once, keeps the last one on screen: records do not vanish because a refresh failed.
  const last = useRef<PatrolEvent[] | null>(null);
  if (records.value) last.current = records.value;
  // Without the video service there are no camera records to receive, which is not the same as not receiving them.
  const off = !!records.error?.includes("(404)");
  const read: ReadState = last.current || off ? "ready" : records.status === "error" ? "failed" : "loading";
  // Whether the last answer was that the list did not come, which stays so while it is asked for again.
  const old = useRef(false);
  if (records.status === "ready" || off) old.current = false;
  else if (records.status === "error") old.current = true;
  // A second try is still a list that did not come, so the state stays "failed" while it runs.
  const missed = useRef(false);
  missed.current = read === "failed" || (missed.current && read === "loading");
  useEffect(() => {
    if (read !== "failed") return;
    const timer = window.setTimeout(() => { if (document.visibilityState === "visible") void reload(); }, AGAIN_MS);
    return () => window.clearTimeout(timer);
  }, [read, reload]);
  return { events: records.value ?? last.current ?? [], status: records.status, error: records.error, read: missed.current ? "failed" as const : read, /** What is shown came earlier; the newest list did not. */ old: old.current, /** No camera records are kept here. */ off, reload };
}
export type PatrolRuntime = ReturnType<typeof usePatrolEvents>;
