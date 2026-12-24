import { useEffect, useState } from "react";
import { getAlertAdvisory } from "../api";
import { adviceDue, askAgainIn } from "./console/advice-cache";
import { getLang } from "./i18n";
import type { AlertAdvisory, FarmId } from "../types";

export type AdviceState = { status: "loading" } | { status: "ready"; advisory: AlertAdvisory } | { status: "error" };

// The server keeps each analysis per alert lifecycle and limits concurrent model
// calls; the page keeps its copy for five minutes and never asks twice at once.
const cache = new Map<string, { at: number; state: AdviceState; failed: number }>();
const inflight = new Map<string, Promise<void>>();
const kept = (key: string) => { const hit = cache.get(key); return hit && { at: hit.at, status: hit.state.status, failed: hit.failed }; };

/**
 * The AI analysis for the alerts at the top of the brief, fetched one after
 * another so a slow model never holds the screen. Nothing is asked when the
 * list is empty.
 */
export function useAlertAdvice(farmId: FarmId, alertIds: string[]): { advice: Record<string, AdviceState>; refresh: (alertId: string) => void } {
  const lang = getLang();
  const key = `${lang}|${alertIds.join("|")}`;
  const [, setTick] = useState(0);
  /** Asks and keeps what comes. A failure takes back what stood there before, when there was something. */
  const fetchOne = (id: string, refresh: boolean) => {
    const cacheKey = `${farmId}:${lang}:${id}`, previous = cache.get(cacheKey), failed = previous?.failed ?? 0;
    cache.set(cacheKey, { at: Date.now(), state: { status: "loading" }, failed });
    setTick((n) => n + 1);
    const asked = getAlertAdvisory(farmId, id, { lang, ...(refresh && { refresh }) })
      .then((advisory) => { cache.set(cacheKey, { at: Date.now(), state: { status: "ready", advisory }, failed: 0 }); })
      .catch(() => { cache.set(cacheKey, refresh && previous?.state.status === "ready" ? previous : { at: Date.now(), state: { status: "error" }, failed: failed + 1 }); })
      .finally(() => { inflight.delete(cacheKey); setTick((n) => n + 1); });
    inflight.set(cacheKey, asked);
    return asked;
  };
  useEffect(() => {
    let cancelled = false, timer = 0;
    const round = async () => {
      for (const id of alertIds) {
        const cacheKey = `${farmId}:${lang}:${id}`;
        if (!inflight.has(cacheKey) && adviceDue(kept(cacheKey), Date.now())) void fetchOne(id, false);
        await inflight.get(cacheKey);
        if (cancelled) return;
      }
      setTick((n) => n + 1);
      // A failure is asked again after a minute, once: no render and no other press would bring it back.
      const waits = alertIds.flatMap((id) => askAgainIn(kept(`${farmId}:${lang}:${id}`), Date.now()) ?? []);
      if (waits.length) timer = window.setTimeout(() => void round(), Math.min(...waits) + 50);
    };
    void round();
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmId, key]);
  const out: Record<string, AdviceState> = {};
  for (const id of alertIds) {
    const hit = cache.get(`${farmId}:${lang}:${id}`);
    if (hit) out[id] = hit.state;
  }
  /** "다시 분석": ask again past the cache (the server allows it once a minute per alert). */
  const refresh = (alertId: string) => { if (!inflight.has(`${farmId}:${lang}:${alertId}`)) void fetchOne(alertId, true); };
  return { advice: out, refresh };
}
