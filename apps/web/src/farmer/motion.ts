import { useEffect, useRef, useSyncExternalStore } from "react";
import { kept } from "./storage.ts";

/**
 * Whether pictures move by themselves. The device may already ask for less
 * (its operating system's setting), and it can be asked for here on this device
 * alone: either one is enough. The page carries the answer as data-still, which
 * the styles (farmer.css) read; the 3D (model/view.ts) asks here.
 */
const KEY = "farmer.still";
const heard = new Set<() => void>();
const media = () => (typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null);

export const systemStill = () => media()?.matches ?? false;
export const chosenStill = () => kept.get(KEY) === "true";
/** Clips then wait to be played, and nothing slides on its way. */
export const reducedMotion = () => systemStill() || chosenStill();

export function setStill(still: boolean) {
  kept.set(KEY, String(still));
  heard.forEach((fn) => fn());
}
/** Calls back when either answer may have changed. Gives back how to stop. */
export function subscribe(fn: () => void) {
  const query = media();
  // Another window of the console may be where it was asked for. A cleared storage names no key.
  const told = (e: StorageEvent) => { if (e.key === KEY || e.key === null) fn(); };
  heard.add(fn);
  query?.addEventListener("change", fn);
  window.addEventListener("storage", told);
  return () => { heard.delete(fn); query?.removeEventListener("change", fn); window.removeEventListener("storage", told); };
}

/** Both answers, drawn again when either changes. */
export function useStill() {
  const system = useSyncExternalStore(subscribe, systemStill, () => false);
  const chosen = useSyncExternalStore(subscribe, chosenStill, () => false);
  return { still: system || chosen, system };
}

/** Stops what plays the moment less motion is asked for, here, in another window or by the device. It does not start again by itself. */
export function useStopWhenStill(stop: () => void) {
  const { still } = useStill(), newest = useRef(stop);
  newest.current = stop;
  useEffect(() => { if (still) newest.current(); }, [still]);
}
