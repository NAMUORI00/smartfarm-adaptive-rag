import { useEffect, useMemo, useState } from "react";
import type { CropCycle } from "../../farm-spatial";
import type { FarmId } from "../../types";
import { harvestGuide } from "../assist-api";
import { kept } from "../storage";
import { choiceKey, guidePeriod, isRepeat, partKey, readChoice } from "./crop-forecast";
import type { ForecastChoice, GuideMonths } from "./crop-forecast";

/** What the farmer set for this farm, kept on this device: the weight of one plant and the price of a kilogram, by part. */
export function useChoice(farmId: string) {
  const key = choiceKey(farmId);
  const [held, setHeld] = useState(() => ({ key, of: readChoice(kept.get(key)) }));
  const of = held.key === key ? held.of : readChoice(kept.get(key));
  const set = (part: string, change: ForecastChoice) => {
    const next = { ...of, [part]: { ...of[part], ...change } };
    kept.set(key, JSON.stringify(next));
    setHeld({ key, of: next });
  };
  return [of, set] as const;
}

const guides = new Map<string, Promise<GuideMonths | null>>();
/** One crop of each part to ask the guides by: one without a date where there is one, else any. */
function asksOf(cycles: readonly CropCycle[]): { part: string; id: string }[] {
  const by = new Map<string, CropCycle>();
  for (const c of cycles) {
    const part = partKey(c.harvest_part), had = by.get(part);
    if (c.status !== "growing" || isRepeat(part)) continue;
    if (!had || (had.planned_harvest_from && !c.planned_harvest_from)) by.set(part, c);
  }
  return [...by].map(([part, c]) => ({ part, id: c.id }));
}
/** Asked for once. One that failed is asked for again the next time. */
function askGuide(farmId: FarmId, id: string): Promise<GuideMonths | null> {
  const key = `${farmId}:${id}`, ask = guides.get(key) ?? harvestGuide(farmId, id).then(guidePeriod).catch(() => { guides.delete(key); return null; });
  guides.set(key, ask);
  return ask;
}
export const guideMonthsOf = async (farmId: FarmId, cycles: readonly CropCycle[]): Promise<Record<string, GuideMonths | null>> =>
  Object.fromEntries(await Promise.all(asksOf(cycles).map(async ({ part, id }) => [part, await askGuide(farmId, id)] as const)));

/** The months the growing guides give for each part, as they come in. */
export function useGuideMonths(farmId: FarmId, cycles: readonly CropCycle[]): Record<string, GuideMonths | null> {
  const [months, setMonths] = useState<Record<string, GuideMonths | null>>({});
  const asks = useMemo(() => asksOf(cycles), [cycles]), wanted = asks.map((a) => `${a.part}:${a.id}`).join("|");
  useEffect(() => {
    let live = true;
    for (const { part, id } of asks) void askGuide(farmId, id).then((m) => { if (live) setMonths((was) => ({ ...was, [part]: m })); });
    return () => { live = false; };
  }, [farmId, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  return months;
}
