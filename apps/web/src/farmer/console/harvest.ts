import type { CropCycle } from "../../farm-spatial";
import { L } from "../i18n.ts";
import { daysUntil } from "../suggestions.ts";

/**
 * Where a crop stands against its registered harvest dates. The plan, the
 * briefing, the crop screens and a bed's panel all say it from here, so a
 * harvest that is still inside its window is never called late in one place
 * and due in another.
 */
export type HarvestState = {
  phase: "none" | "before" | "now" | "past";
  /** Days to the first date (before), left in the window (now), or past its end (past). */
  days: number;
  tone: "plain" | "info" | "warn";
  text: string;
  /** For a small tag on the plan. */
  short: string;
};

export function harvestState(cycle: Pick<CropCycle, "planned_harvest_from" | "planned_harvest_to">, now = Date.now()): HarvestState {
  const from = daysUntil(cycle.planned_harvest_from, now);
  if (from === null) return { phase: "none", days: 0, tone: "plain", text: L("수확 예정일 없음", "No harvest date"), short: "" };
  if (from > 0) return {
    phase: "before", days: from, tone: from <= 7 ? "info" : "plain",
    text: L(`수확 ${from}일 뒤`, `Harvest in ${from} ${from === 1 ? "day" : "days"}`), short: L(`D-${from}`, `In ${from} d`),
  };
  const left = daysUntil(cycle.planned_harvest_to, now) ?? from;
  if (left >= 0) return {
    phase: "now", days: left, tone: "info",
    text: left === 0 ? L("수확 기간, 오늘까지", "Harvest window ends today") : L(`수확 기간, ${left}일 남음`, `Harvest window, ${left} ${left === 1 ? "day" : "days"} left`),
    short: left === 0 ? L("오늘까지", "Last day") : L("수확기", "Harvest"),
  };
  return {
    phase: "past", days: -left, tone: "warn",
    text: L(`수확 예정일 ${-left}일 지남`, `Harvest ${-left} ${left === -1 ? "day" : "days"} overdue`), short: L(`${-left}일 지남`, `${-left} d late`),
  };
}

const order = { past: 0, now: 1, before: 2, none: 3 } as const;
/** The most pressing of a bed's crops first: overdue, then in its window, then the nearest to come. */
export function byHarvest(a: HarvestState, b: HarvestState): number {
  return order[a.phase] - order[b.phase] || (a.phase === "past" ? b.days - a.days : a.days - b.days);
}

/** The same as one phrase inside a longer line, where a comma of its own would break it in two. */
export const harvestPhrase = (s: HarvestState): string =>
  s.phase !== "now" ? L(s.text, s.text.charAt(0).toLowerCase() + s.text.slice(1))
  : s.days === 0 ? L("수확 오늘까지", "harvest ends today") : L(`수확 ${s.days}일 남음`, `harvest ends in ${s.days} ${s.days === 1 ? "day" : "days"}`);

/** Worth a mark on the plan and in the day's list: within a week, in the window, or past it. */
export const harvestIsNear = (s: HarvestState) => s.phase === "past" || s.phase === "now" || (s.phase === "before" && s.days <= 7);
