import { useEffect, useState } from "react";
import type { FarmId } from "../../types";
import { getCameraSegments } from "../../video-api";
import type { CameraFeed, CameraSegment } from "../../video-api";

/** A camera's kept recordings, newest first, asked for again when it sends a new one. Null until they arrive. */
export function useSegments(farmId: FarmId, feed: CameraFeed | null) {
  const [kept, setKept] = useState<{ of: string; list: CameraSegment[] | null; failed: boolean }>({ of: "", list: null, failed: false });
  const [turn, setTurn] = useState(0);
  const id = feed?.id ?? null, latest = feed?.latest?.id;
  useEffect(() => {
    if (!id) return;
    let live = true;
    getCameraSegments(farmId, id, AbortSignal.timeout(10_000)).then(
      (list) => { if (live) setKept({ of: id, list, failed: false }); },
      // What was received before stays; only the failure is added.
      () => { if (live) setKept((now) => ({ of: id, list: now.of === id ? now.list : null, failed: true })); },
    );
    return () => { live = false; };
  }, [farmId, id, latest, turn]);
  // Another camera's recordings are never shown while this one's are on their way.
  const mine = kept.of === id;
  return { list: mine ? kept.list : null, failed: mine && kept.failed, again: () => setTurn((n) => n + 1) };
}
