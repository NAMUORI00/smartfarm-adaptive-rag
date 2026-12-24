import type { CropCycle } from "../../farm-spatial";
import { L, term } from "../i18n.ts";
import { isRecord, readBack } from "../storage.ts";
import { daysUntil } from "../suggestions.ts";
import type { CropRow } from "./crop-rows";

/**
 * How much there will be and when, reckoned from what the farm has on record
 * and, where it has none, from what the growing guide gives. Every figure is a
 * range and carries what it rests on. Where neither the farm nor the guide has
 * a number, there is no figure: nothing here is made up to fill a gap.
 *
 * It is plain arithmetic, so the same records always give the same answer and
 * a farmer can follow it by hand: weight of one plant × plants left. The
 * advisor is asked to explain the result, never to produce it.
 */
const DAY = 86_400_000;
const FARM = 9 * 3_600_000;

/* ------------------------------------------------------------- parts */
/** Leaves are cut again and again from a standing plant; a rhizome is dug once and the plant is gone. */
export const isRepeat = (part: string): boolean => /잎|엽/.test(part);
/** The name two crops share when they are weighed together: "잎" and "잎자루" are both cut from standing plants, but not the same thing on a scale. */
export const partKey = (part: string): string => (/^(뿌리줄기|근경)$/.test(part.trim()) ? "근경" : part.trim());

/** A part's name at the start of a label. */
export const sayPart = (part: string): string => { const t = term(part); return t.charAt(0).toUpperCase() + t.slice(1); };

/* ------------------------------------------------------------ weights */
export type Range = { low: number; mid: number; high: number };
/** Where the weight of one plant comes from: typed in by the farmer, this farm's harvests, or the grades of the official guide. */
export type WeightBasis = "own" | "records" | "guide";
export type PlantWeight = Range & {
  basis: WeightBasis;
  /** Harvests it was worked out from (records only). */
  count: number;
  /** Of the same cultivar, or of every crop harvested for the same part. */
  scope: "cultivar" | "part" | null;
};

/**
 * The shipping grades of the official guide, in grams for one rhizome: a 2 kg
 * box holds about 50 of M, 35 of L and 25 of LL. The guide gives no weight for
 * a cut of leaves.
 */
export const GRADES: Range = { low: 40, mid: 57, high: 80 };
export const GUIDE_WEIGHT = { document: "official_agronomy_kr_a3be9a6d903a_p42_42", quote: "LL(25개 내외), L(35개 내외), M(50개 내외), SS(70개 내외)로 구분하여 출하한다." };

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
/** The value a share of the way through a sorted list, between two of them where it falls between. */
export function quantile(values: number[], share: number): number {
  const s = sorted(values), at = (s.length - 1) * share, i = Math.floor(at);
  return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (at - i);
}
/** The middle of what was seen, and the range most of it falls in: the middle half once there are four, everything before that. */
export function rangeOf(values: number[]): Range | null {
  if (!values.length) return null;
  const few = values.length < 4;
  return { low: quantile(values, few ? 0 : 0.25), mid: quantile(values, 0.5), high: quantile(values, few ? 1 : 0.75) };
}

export type WeightSample = { name: string; part: string; grams: number; at: string };
/** Two cuts of one tier this close together are one harvest, finished on another day. */
const SAME_CUT = 3 * DAY;

type Cycle = Pick<CropCycle, "crop" | "cultivar" | "harvest_part" | "initial_count" | "harvests"> & { id?: string };
/** The harvests of one crop, oldest first, those of a few days taken together, each with the plants that stood before it. */
function cuts(cycle: Cycle): { at: string; kg: number; removed: number; standing: number }[] {
  const out: { at: string; kg: number; removed: number; standing: number }[] = [];
  let standing = cycle.initial_count;
  const list = [...(cycle.harvests ?? [])].filter((h) => Number.isFinite(Date.parse(h.harvested_at))).sort((a, b) => Date.parse(a.harvested_at) - Date.parse(b.harvested_at));
  for (const h of list) {
    const kg = Number(h.weight_kg) || 0, removed = Math.max(0, Number(h.removed_count) || 0), last = out.at(-1);
    if (last && Date.parse(h.harvested_at) - Date.parse(last.at) <= SAME_CUT) { last.kg += kg; last.removed += removed; }
    else out.push({ at: h.harvested_at, kg, removed, standing });
    standing = Math.max(0, standing - removed);
  }
  return out;
}

/** What one plant gave, for every harvest on record: a cut of leaves over the plants that stood, a rhizome over the plants dug. */
export function weightSamples(cycles: readonly Cycle[]): WeightSample[] {
  return cycles.flatMap((c) => {
    const part = partKey(c.harvest_part), name = c.cultivar || c.crop;
    if (isRepeat(part)) return cuts(c).filter((h) => h.kg > 0 && h.standing > 0).map((h) => ({ name, part, grams: (h.kg * 1000) / h.standing, at: h.at }));
    const dug = cuts(c).filter((h) => h.kg > 0 && h.removed > 0), plants = dug.reduce((n, h) => n + h.removed, 0);
    return plants ? [{ name, part, grams: (dug.reduce((n, h) => n + h.kg, 0) * 1000) / plants, at: dug.at(-1)!.at }] : [];
  });
}

/** Harvests of one cultivar that stand on their own; with fewer, every crop harvested for the part is taken together. */
const ENOUGH = 3;
/** Harvests that take the guide's place. One alone may be the odd one. */
const TRUSTED = 2;

/** What this farm's harvests say about a crop, or null when there is none of its part. */
export function recordedWeight(samples: readonly WeightSample[], crop: { name: string; part: string }): PlantWeight | null {
  const same = samples.filter((s) => s.part === partKey(crop.part)), own = same.filter((s) => s.name === crop.name);
  const use = own.length >= ENOUGH ? own : same, range = rangeOf(use.map((s) => s.grams));
  return range && { ...range, basis: "records", count: use.length, scope: use === own ? "cultivar" : "part" };
}
/** Whether a guide has a weight for the part at all. */
export const guideWeight = (part: string): PlantWeight | null => (partKey(part) === "근경" ? { ...GRADES, basis: "guide", count: 0, scope: null } : null);

/**
 * The weight one plant is reckoned at. The farmer's own figure goes before
 * everything; then the farm's harvests, once there are two; then the guide.
 */
export function plantWeight(samples: readonly WeightSample[], crop: { name: string; part: string }, choice: ForecastChoice = {}): PlantWeight | null {
  const own = choice.grams && choice.grams > 0 ? { low: choice.grams, mid: choice.grams, high: choice.grams, basis: "own" as const, count: 0, scope: null } : null;
  const records = recordedWeight(samples, crop), guide = guideWeight(crop.part);
  if (choice.basis === "own" && own) return own;
  if (choice.basis === "records" && records) return records;
  if (choice.basis === "guide" && guide) return guide;
  return records && (records.count >= TRUSTED || !guide) ? records : guide ?? records;
}

/* ------------------------------------------------------------- timing */
/** Months from planting to harvest, as the growing guide states them. */
export type GuideMonths = { min: number; max: number };
/** The period a guide gives for harvesting this part, with both its ends; null when it gives none. */
export function guidePeriod(guide: { passages: { for_harvest?: boolean; periods?: { months_min: number | null; months_max: number | null }[] }[] } | null | undefined): GuideMonths | null {
  for (const p of guide?.passages ?? []) {
    if (!p.for_harvest) continue;
    const w = p.periods?.find((x) => x.months_min && x.months_max && x.months_max >= x.months_min);
    if (w) return { min: w.months_min!, max: w.months_max! };
  }
  return null;
}

/** Registered dates, the farm's own days between two cuts, or the guide's months after planting. */
export type Timing = { basis: "dates" | "interval" | "guide"; from: string; to: string };

const dayOf = (t: number) => new Date(t + FARM).toISOString().slice(0, 10);
/** A date some months later; the 31st becomes the last day of a shorter month. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Days between two cuts of the same tier, over the whole farm; null until one tier has been cut twice. */
export function cutInterval(cycles: readonly Cycle[], part: string): { days: number; count: number } | null {
  const gaps = cycles.filter((c) => isRepeat(c.harvest_part) && partKey(c.harvest_part) === partKey(part)).flatMap((c) => {
    const list = cuts(c);
    return list.slice(1).map((h, i) => (Date.parse(h.at) - Date.parse(list[i].at)) / DAY);
  });
  return gaps.length ? { days: Math.round(quantile(gaps, 0.5)), count: gaps.length } : null;
}

export function harvestTiming(row: Pick<CropRow, "from" | "to" | "part" | "plantedOn" | "records">, { months, interval }: { months: GuideMonths | null; interval: { days: number } | null }, now = Date.now()): Timing | null {
  if (row.from) return { basis: "dates", from: row.from, to: row.to ?? row.from };
  if (isRepeat(row.part)) {
    const last = Math.max(...row.records.map((r) => Date.parse(r.at)).filter(Number.isFinite));
    if (!interval || !Number.isFinite(last)) return null;
    const next = dayOf(Math.max(now, last + interval.days * DAY));
    return { basis: "interval", from: next, to: next };
  }
  return months && /^\d{4}-\d{2}-\d{2}$/.test(row.plantedOn) ? { basis: "guide", from: addMonths(row.plantedOn, months.min), to: addMonths(row.plantedOn, months.max) } : null;
}

/* ------------------------------------------------------------ the list */
export type ForecastRow = {
  row: CropRow;
  weight: PlantWeight | null;
  /** The whole tier: a rhizome crop in full, a leaf crop once over. Null when nothing tells the weight. */
  kg: Range | null;
  when: Timing | null;
  /** The month it is counted in, "2026-12": the one its harvest opens in, or this one when that has passed. Null without a date. */
  month: string | null;
};

const scale = (r: Range, by: number): Range => ({ low: r.low * by, mid: r.mid * by, high: r.high * by });
export const addRange = (list: readonly (Range | null)[]): Range => list.reduce<Range>((s, r) => (r ? { low: s.low + r.low, mid: s.mid + r.mid, high: s.high + r.high } : s), { low: 0, mid: 0, high: 0 });
export const monthOf = (now: number) => dayOf(now).slice(0, 7);

/** Every growing tier with what it will give and when, the soonest first and the undated last. */
export function forecastRows(rows: readonly CropRow[], cycles: readonly CropCycle[], { choice = {}, months = {}, now = Date.now() }: {
  /** What the farmer set, by part. */ choice?: Record<string, ForecastChoice>;
  /** The guide's months to harvest, by part. */ months?: Record<string, GuideMonths | null>;
  now?: number;
} = {}): ForecastRow[] {
  const samples = weightSamples(cycles), today = dayOf(now);
  return rows.filter((r) => r.remaining > 0).map((row) => {
    const part = partKey(row.part);
    const weight = plantWeight(samples, row, choice[part]);
    const when = harvestTiming(row, { months: months[part] ?? null, interval: cutInterval(cycles, part) }, now);
    return { row, weight, kg: weight && scale(weight, row.remaining / 1000), when, month: when && (when.from < today ? today : when.from).slice(0, 7) };
  }).sort((a, b) => (a.when?.from ?? "9999").localeCompare(b.when?.from ?? "9999") || a.row.order - b.row.order || a.row.tier - b.row.tier);
}

/** What one crop will give, for a line about its tier elsewhere on the console. */
export function expectedKg(crop: Pick<CropCycle, "crop" | "cultivar" | "harvest_part" | "remaining_count">, cycles: readonly CropCycle[], choice: Record<string, ForecastChoice> = {}): { kg: Range; weight: PlantWeight } | null {
  const weight = plantWeight(weightSamples(cycles), { name: crop.cultivar || crop.crop, part: crop.harvest_part }, choice[partKey(crop.harvest_part)]);
  return weight && crop.remaining_count > 0 ? { kg: scale(weight, crop.remaining_count / 1000), weight } : null;
}

/** The parts grown now, the one with the most plants first. */
export function partsOf(rows: readonly CropRow[]): string[] {
  const plants = new Map<string, number>();
  for (const r of rows) if (r.remaining > 0) plants.set(partKey(r.part), (plants.get(partKey(r.part)) ?? 0) + r.remaining);
  return [...plants].sort((a, b) => b[1] - a[1]).map(([part]) => part);
}

export type ForecastMonth = { month: string; kg: Range; tiers: number };
/** Months from this one on, at least a year of them and as far as the last harvest, up to two years; an empty month is a month without a harvest. */
export function forecastMonths(rows: readonly ForecastRow[], now = Date.now()): ForecastMonth[] {
  const first = `${monthOf(now)}-01`, last = rows.reduce((m, r) => (r.month && r.month > m ? r.month : m), "");
  const out: ForecastMonth[] = [];
  for (let i = 0; i < 24; i++) {
    const month = addMonths(first, i).slice(0, 7);
    if (i >= 12 && month > last) break;
    const here = rows.filter((r) => r.month === month && r.kg);
    out.push({ month, kg: addRange(here.map((r) => r.kg)), tiers: here.length });
  }
  return out;
}

/* ------------------------------------------------- filling an order */
export type OrderVerdict = "enough" | "tight" | "short";
export type OrderAnswer = {
  verdict: OrderVerdict;
  /** Everything that can be harvested by the day. */
  ready: ForecastRow[];
  kg: Range;
  /** The tiers it takes, the longest waiting first, until the usual weight covers the order. */
  use: ForecastRow[];
  useKg: Range;
  /** What is missing at the usual weight. */
  missing: number;
  /** When it is short: the first day the usual weight would cover it, with what stands in the racks now. */
  later: Timing | null;
  /** Tiers without a date that were counted: whether they can be cut is for the farmer's eye. */
  undated: number;
  /** What earlier orders take out of the same tiers first, at the usual weight. */
  held: number;
};

/**
 * Whether an order can be met: enough when even light plants cover it, tight
 * when plants of the usual weight do, short when they do not. What is already
 * promised by then (`held`, in kilograms) comes out of the tiers first.
 */
export function fillOrder(rows: readonly ForecastRow[], want: number, by: string, held = 0): OrderAnswer {
  // A leaf crop without dates can be cut at any time; the guide too says to harvest as the market asks.
  const ready = rows.filter((r) => r.kg && (r.when ? r.when.from <= by : isRepeat(r.row.part)));
  const all = addRange(ready.map((r) => r.kg)), left = (v: number) => Math.max(0, v - held), kg = { low: left(all.low), mid: left(all.mid), high: left(all.high) }, use: ForecastRow[] = [];
  let have = -held;
  // A tier that the earlier orders use up is theirs; one they only begin is shared.
  for (const r of ready) { if (have >= want) break; have += r.kg!.mid; if (have > 1e-9) use.push(r); }
  const late = rows.filter((r) => r.kg && r.when && r.when.from > by).sort((a, b) => a.when!.from.localeCompare(b.when!.from));
  let sum = all.mid - held, later: Timing | null = null;
  for (const r of late) { sum += r.kg!.mid; if (sum >= want) { later = r.when; break; } }
  return {
    later: kg.mid >= want ? null : later,
    verdict: kg.low >= want ? "enough" : kg.mid >= want ? "tight" : "short",
    ready, kg, use, useKg: addRange(use.map((r) => r.kg)), missing: Math.max(0, want - kg.mid), undated: use.filter((r) => !r.when).length, held,
  };
}

export type PlantingPlan = { plants: number; tiers: number; free: number; from: string | null; to: string | null };
/** What to plant today for a weight that is missing: plants, tiers at the farm's usual count, and when they would be ready. */
export function plantingPlan(kg: number, weight: Range | null, { perTier, free, months, now = Date.now() }: { perTier: number | null; free: number; months: GuideMonths | null; now?: number }): PlantingPlan | null {
  if (!(kg > 0) || !weight || !(weight.mid > 0) || !perTier) return null;
  const plants = Math.ceil((kg * 1000) / weight.mid - 1e-9), today = dayOf(now);
  return { plants, tiers: Math.ceil(plants / perTier), free, from: months ? addMonths(today, months.min) : null, to: months ? addMonths(today, months.max) : null };
}
/** How many plants this farm sets on a tier for a part: the middle one of what it has set. */
export function usualPlants(cycles: readonly Pick<CropCycle, "harvest_part" | "initial_count">[], part: string): number | null {
  const set = cycles.filter((c) => partKey(c.harvest_part) === partKey(part) && c.initial_count > 0).map((c) => c.initial_count);
  return set.length ? Math.round(quantile(set, 0.5)) : null;
}

/* ---------------------------------------- what the farmer set, on this device */
export type ForecastChoice = { basis?: WeightBasis; /** Grams for one plant. */ grams?: number; /** Won for a kilogram. */ price?: number };
export const choiceKey = (farmId: string) => `farmer.forecast.${farmId}`;
export function readChoice(text: string | null): Record<string, ForecastChoice> {
  const kept = readBack(text, isRecord) ?? {}, out: Record<string, ForecastChoice> = {};
  const positive = (v: unknown, most: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= most ? v : undefined);
  for (const [part, v] of Object.entries(kept)) {
    if (!isRecord(v)) continue;
    const grams = positive(v.grams, 5000), price = positive(v.price, 100_000_000), basis = (["own", "records", "guide"] as const).find((b) => b === v.basis);
    out[part] = { ...(basis && { basis }), ...(grams && { grams }), ...(price && { price }) };
  }
  return out;
}

/* ------------------------------------------------------------- wording */
/** A weight nobody has put on a scale is said in two figures at most: 12, 5.5, 0.38. */
export function aboutKg(kg: number): string {
  if (!(kg > 0)) return "0";
  return kg >= 10 ? String(Math.round(kg)) : kg >= 1 ? (Math.round(kg * 10) / 10).toFixed(1).replace(/\.0$/, "") : String(Math.round(kg * 100) / 100 || 0.01);
}
/** "2.9~5.8", or one number when both ends read the same. */
export function rangeText(r: Range, say: (v: number) => string = aboutKg): string {
  const low = say(r.low), high = say(r.high);
  return low === high ? low : L(`${low}~${high}`, `${low} to ${high}`);
}
export const kgRange = (r: Range): string => `${rangeText(r)} kg`;
const grams = (v: number) => String(Math.round(v));
export const gramRange = (r: Range): string => `${rangeText(r, grams)} g`;

/** Money in the units it is spoken in: "57만 원", "1,204만 원", "8,000원". */
export function wonText(v: number): string {
  const n = (x: number) => Math.round(x).toLocaleString("en-US"), rough = v >= 1000 ? Math.round(v / 1000) * 1000 : v;
  return L(v >= 100_000 ? `${n(v / 10_000)}만 원` : `${n(rough)}원`, `₩${n(rough)}`);
}
export const wonRange = (r: Range, price: number): string => {
  const low = wonText(r.low * price), high = wonText(r.high * price);
  // "16만~32만 원": the unit is said once.
  return low === high ? low : L(`${low.replace(/ ?원$/, "")}~${high}`, `${low} to ${high}`);
};

/** What the weight of one plant rests on, in one line. */
export function weightText(w: PlantWeight | null, part: string): string {
  if (!w) return L("포기당 무게를 알 수 있는 기록이나 자료가 없습니다.", "No record or guide tells the weight of one plant.");
  const once = isRepeat(part);
  if (w.basis === "own") return L(`직접 적은 값, 포기당 ${grams(w.mid)} g`, `Your own figure, ${grams(w.mid)} g a plant`);
  if (w.basis === "guide") return L(`재배 자료의 출하 등급 M~LL, 포기당 ${GRADES.low}~${GRADES.high} g`, `The guide's shipping grades M to LL, ${GRADES.low} to ${GRADES.high} g a plant`);
  const cut = L(once ? "한 번 딸 때 " : "", once ? " at one cut" : "");
  const said = w.low === w.high ? `${grams(w.mid)} g` : gramRange(w);
  return L(`이 농장의 ${w.scope === "cultivar" ? "같은 품종 " : ""}수확 기록 ${w.count}번, ${cut}포기당 ${said}`, `${w.count} ${w.count === 1 ? "harvest" : "harvests"} on this farm${w.scope === "cultivar" ? " of the same cultivar" : ""}, ${said} a plant${cut}`);
}
export const timingText = (t: Timing | null): string =>
  !t ? L("시기를 알 수 없음", "Time not known") : { dates: L("등록한 수확 예정일", "Registered dates"), interval: L("이 농장의 수확 간격", "This farm's days between cuts"), guide: L("재배 자료의 재배 기간", "The guide's growing period") }[t.basis];

/** "지금", "2월", "내년 5월", "2028년 5월": a month as it is spoken, from this one. */
export function monthText(month: string, now = Date.now()): string {
  const [y, m] = month.split("-").map(Number), year = Number(monthOf(now).slice(0, 4));
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return L(y === year ? `${m}월` : `${y}년 ${m}월`, y === year ? names[m - 1] : `${names[m - 1]} ${y}`);
}

/** A tier's harvest is due or late: it can be dug today. */
export const canHarvestNow = (r: Pick<ForecastRow, "when">, now = Date.now()): boolean => !!r.when && r.when.basis === "dates" && (daysUntil(r.when.from, now) ?? 1) <= 0;

/* ---------------------------------------------- the question for the advisor */
/**
 * The figures go with the question, so the advisor explains this farm's own
 * reckoning from the growing guides instead of guessing a number. It holds
 * weights and counts only, no dates: those are on the screen it is asked from.
 */
export function forecastQuestion(part: string, crop: string, rows: readonly ForecastRow[], weight: PlantWeight | null): string {
  const plants = rows.reduce((n, r) => n + r.row.remaining, 0), kg = addRange(rows.map((r) => r.kg)), once = isRepeat(part);
  const basis = !weight ? "" : weight.basis === "own" ? `농장주가 적은 포기당 ${grams(weight.mid)}g` : weight.basis === "guide" ? "재배 자료의 출하 등급 무게 40~80g" : `이 농장의 수확 기록 ${weight.count}번에서 나온 포기당 ${grams(weight.low)}~${grams(weight.high)}g`;
  return `${crop} ${part} ${plants}포기의 ${once ? "한 번 수확량" : "수확량"}을 ${aboutKg(kg.low)}~${aboutKg(kg.high)}kg으로 셈했습니다. 근거는 ${basis}입니다. 수확량을 늘리거나 줄이는 요인과 수확 전까지 할 일을 재배 자료를 근거로 알려 주세요. 관측으로 확인한 사실과 추정을 구분해 주세요.`;
}
