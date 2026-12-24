import { useEffect, useState } from "react";
import type { CropCycle, FarmLayout } from "../../farm-spatial";
import type { FarmId } from "../../types";
import { kept } from "../storage.ts";

/** An order as the briefing speaks of it: no buyer's name, because the first screen hangs where anyone passes. */
export type WatchedOrder = { id: string; part: string; kg: number; by: string; days: number; /** Kilograms the harvest is likely to fall short; 0 when it will do, null when nothing tells. */ missing: number | null };

/** Told to this window when the books changed: the browser tells only the others. */
export const BOOKS_EVENT = "farmer-books";
const NONE: WatchedOrder[] = [];

/** The orders the first screen should speak of. The sums are fetched only by a farm that has orders on this device. */
export function useOrderWatch(farmId: FarmId, layout: FarmLayout | null | undefined, cycles: readonly CropCycle[], ready: boolean, day: string): WatchedOrder[] {
  const [list, setList] = useState(NONE), [turn, setTurn] = useState(0);
  useEffect(() => {
    const again = () => setTurn((n) => n + 1);
    window.addEventListener("storage", again);
    window.addEventListener(BOOKS_EVENT, again);
    return () => { window.removeEventListener("storage", again); window.removeEventListener(BOOKS_EVENT, again); };
  }, []);
  useEffect(() => {
    let live = true;
    // The name of the key is farm-money.ts's own (booksKey); a look at it costs nothing, the sums behind it do.
    if (!layout || !ready || !kept.get(`farmer.business.${farmId}`)?.includes('"by":')) { setList((had) => (had.length ? NONE : had)); return; }
    void import("./order-sums").then((m) => m.ordersToWatch(farmId, layout, cycles)).then((found) => { if (live) setList(found); }).catch(() => undefined);
    return () => { live = false; };
  }, [farmId, layout, cycles, ready, day, turn]);
  return list;
}
