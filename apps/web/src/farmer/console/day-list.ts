import { useMemo } from "react";
import { kept } from "../storage";
import { keptUp, listKey, readMarks, withMark, withoutMark } from "./day-marks";
import type { DayMark, Marked } from "./day-marks";
import { useKept } from "./use-kept";

/** What was marked on a day, for a screen that only counts it, or for a night shift that hands over what it did before midnight too. */
export const marksOn = (farmId: string, name: string, day: string): DayMark[] => readMarks(kept.get(listKey(farmId, name, day)));

/**
 * One day's list on this device: what is ticked, or put away, until midnight in
 * Korea. The next day starts from its own list, never from yesterday's, and two
 * windows of the console keep one list between them.
 */
export function useDayList(farmId: string, name: string, day: string): { marks: DayMark[]; /** False when the list is lost once the page closes. */ saved: boolean; put: (item: Marked, text?: string) => void; take: (item: Marked) => void; /** Follows what stands now (keptUp). */ keepUp: (items: readonly Marked[], mended?: readonly string[]) => void } {
  const { raw, saved, latest, set } = useKept(listKey(farmId, name, day));
  const marks = useMemo(() => readMarks(raw), [raw]);
  const change = (to: (marks: DayMark[]) => DayMark[]) => { const before = readMarks(latest()), after = to(before); if (after !== before) set(JSON.stringify(after)); };
  return { marks, saved, put: (item, text) => change((now) => withMark(now, item, new Date().toISOString(), text)), take: (item) => change((now) => withoutMark(now, item)), keepUp: (items, mended) => change((now) => keptUp(now, items, mended)) };
}
