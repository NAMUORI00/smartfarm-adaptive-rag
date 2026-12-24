import { useEffect, useState } from "react";
import type { BriefItem } from "../ai-brief";
import type { PlanPin } from "../FarmPlan";
import type { WorkStop } from "../report-lines";
import { kept } from "../storage.ts";

/**
 * One job, one number, all day. It is given when the job is first seen, in the
 * order of urgency then, and is the same in every list, on the plan and on the
 * wall. A job that is put away, ticked or over keeps its number, so nobody
 * who was told "number 3" is sent to another place.
 */
export type DayNumbers = { day: string; of: Record<string, number> };

/** What this device has numbered on `day`. Another day's numbers, or a text that does not read, are none. */
export function readNumbers(stored: string | null, day: string): DayNumbers {
  try {
    const saved = JSON.parse(stored ?? "null") as Partial<DayNumbers> | null;
    if (saved?.day !== day || !saved.of || typeof saved.of !== "object") return { day, of: {} };
    return { day, of: Object.fromEntries(Object.entries(saved.of).filter(([, n]) => Number.isInteger(n) && n > 0)) };
  } catch { return { day, of: {} }; }
}

/** Numbers for `ids`, most pressing first. What has one keeps it; a new one goes on from the highest given that day. */
export function numberJobs(had: DayNumbers, ids: readonly string[]): DayNumbers {
  const fresh = [...new Set(ids)].filter((id) => !Object.hasOwn(had.of, id));
  if (!fresh.length) return had;
  const last = Math.max(0, ...Object.values(had.of));
  return { day: had.day, of: { ...had.of, ...Object.fromEntries(fresh.map((id, i) => [id, last + i + 1])) } };
}

/** What today's work can hold: a lost connection and what is only forecast are said, and are no job to go to. */
export const numbered = (item: Pick<BriefItem, "go" | "ref">) => item.go !== "reconnect" && item.ref !== "weather" && item.ref !== "outlook";

/** The day's numbers on this device. Until everything has come in once (`settled`) the order still moves, and nothing is kept. */
export function useJobNumbers(farmId: string, day: string, ids: readonly string[], settled: boolean): Record<string, number> {
  const key = `farmer.briefNumbers.${farmId}`;
  const [held, setHeld] = useState(() => ({ key, numbers: readNumbers(kept.get(key), day) }));
  const had = held.key === key && held.numbers.day === day ? held.numbers : readNumbers(kept.get(key), day);
  const jobs = ids.join("\n");
  useEffect(() => {
    if (!settled) return;
    // Another window of this device may have numbered one meanwhile: what is kept goes first.
    const stored = readNumbers(kept.get(key), day), numbers = numberJobs(Object.keys(stored.of).length ? stored : had, ids);
    if (numbers !== stored && Object.keys(numbers.of).length) kept.set(key, JSON.stringify(numbers));
    setHeld({ key, numbers });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, day, jobs, settled]);
  return numberJobs(had, ids).of;
}

/**
 * The plates on the plan, each with its job's number. While today's work is
 * open or its line is drawn: every stop still to walk, in walking order. Else
 * the first places to look at. The line joins the stops as they come here.
 */
export function planPins({ top, stops, done, tab, route }: { /** The first places to look at. */ top: readonly BriefItem[]; stops: readonly WorkStop[]; done: readonly string[]; /** Today's work is the open list. */ tab: boolean; route: boolean }): PlanPin[] {
  const pin = (item: BriefItem, stop: boolean): PlanPin[] => (item.anchor && item.no ? [{ id: item.id, rank: item.no, tone: item.tone, anchor: item.anchor, label: item.what, ...(stop && { stop }) }] : []);
  const walk = tab || route ? stops.filter((s) => !done.includes(s.id)).flatMap((s) => pin(s.item, true)) : [];
  return tab ? walk : [...walk, ...top.filter((item) => !walk.some((p) => p.id === item.id)).flatMap((item) => pin(item, false))];
}
