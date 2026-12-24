import type { CropCycle, FarmLayout } from "../../farm-spatial";
import { plantScale } from "../growth-display.ts";
import { L, place, term } from "../i18n.ts";
import { stamp } from "../time-format.ts";
import { csvText } from "./book-csv.ts";
import { byHarvest, harvestIsNear, harvestState } from "./harvest.ts";
import type { HarvestState } from "./harvest";
import { capital } from "./log-words.ts";

const DAY = 86_400_000;

/**
 * One planted tier, as every view of the crop screen lists it. It holds only
 * what is registered and recorded: dates, counts, a recorded growth where one
 * was written down, and the weights harvested. Nothing here is an estimate;
 * what the crops may give is worked out from it in crop-forecast.ts.
 */
export type CropRow = {
  /** The crop cycle's own id. */
  id: string;
  bedId: string;
  /** The bed's name in the layout, "10번 베드". */
  bed: string;
  /** The bed's place in the layout, for sorting. */
  order: number;
  zoneId: string;
  tier: number;
  /** Cultivar, or the crop when no cultivar was registered. */
  name: string;
  part: string;
  plantedOn: string;
  /** Whole days since planting in farm time; null when the date cannot be read. */
  days: number | null;
  initial: number;
  remaining: number;
  from: string | null;
  to: string | null;
  harvest: HarvestState;
  measured: { percent: number; at: string } | null;
  /** Harvest records of this cycle, corrections already applied by the server. */
  records: { at: string; kg: number }[];
  kg: number;
};

export type HarvestEntry = { id: string; cycleId: string; bedId: string; bed: string; tier: number; name: string; at: string; kg: number; removed: number; corrected: boolean };
export type ClosedCrop = { id: string; bedId: string; bed: string; tier: number; name: string; part: string; plantedOn: string; endedAt: string | null; reason: string; initial: number; kg: number; records: number };

type Placed = { bed: string; order: number; zoneId: string };
const placeOf = (layout: FarmLayout) => new Map<string, Placed>(layout.beds.map((b, i) => [b.id, { bed: b.label, order: i, zoneId: b.zone_id }]));
/** Weights are recorded to the gram, so sums are kept to it too. */
const gram = (kg: number) => Math.round(kg * 1000) / 1000;
const sumKg = (cycle: Pick<CropCycle, "harvests">) => gram((cycle.harvests ?? []).reduce((sum, h) => sum + (Number(h.weight_kg) || 0), 0));

export const slotId = (bedId: string, tier: number) => `${bedId}:${tier}`;

/** Every tier with a crop on it, in the order of the beds, lowest tier first. */
export function cropRows(layout: FarmLayout, cycles: CropCycle[], now = Date.now()): CropRow[] {
  const at = placeOf(layout), taken = new Set<string>(), rows: CropRow[] = [];
  for (const c of cycles) {
    const where = at.get(c.bed_id), key = slotId(c.bed_id, c.tier);
    if (c.status !== "growing" || !where || taken.has(key)) continue;
    taken.add(key);
    const start = Date.parse(`${c.planted_on}T00:00:00+09:00`);
    rows.push({
      id: c.id, bedId: c.bed_id, ...where, tier: c.tier, name: c.cultivar || c.crop, part: c.harvest_part, plantedOn: c.planted_on,
      days: Number.isFinite(start) ? Math.floor((now - start) / DAY) : null,
      initial: c.initial_count, remaining: c.remaining_count, from: c.planned_harvest_from, to: c.planned_harvest_to ?? c.planned_harvest_from,
      harvest: harvestState(c, now),
      measured: c.latest_observation ? { percent: c.latest_observation.growth_percent, at: c.latest_observation.observed_at } : null,
      records: (c.harvests ?? []).map((h) => ({ at: h.harvested_at, kg: Number(h.weight_kg) || 0 })), kg: sumKg(c),
    });
  }
  return rows.sort((a, b) => a.order - b.order || a.tier - b.tier);
}

/** "달마 48포기 (10번, 11번), 고추냉이 12포기 (17번, 18번)": what grows in the beds a machine reaches, the most plants first. */
export function plantedText(rows: readonly Pick<CropRow, "bedId" | "bed" | "name" | "remaining">[], bedIds: readonly string[]): string {
  const kinds = new Map<string, { plants: number; beds: Set<string> }>();
  for (const r of rows) {
    if (!bedIds.includes(r.bedId)) continue;
    const kind = kinds.get(r.name) ?? { plants: 0, beds: new Set<string>() };
    kind.plants += r.remaining;
    kind.beds.add(r.bed.replace(/\s*베드$/, ""));
    kinds.set(r.name, kind);
  }
  return [...kinds].sort(([, a], [, b]) => b.plants - a.plants).map(([name, { plants, beds }]) => {
    const list = [...beds];
    return L(`${term(name)} ${plants}포기 (${list.join(", ")})`, `${term(name)}, ${plants} ${plants === 1 ? "plant" : "plants"} (${list.length === 1 ? "bed" : "beds"} ${list.map((b) => b.replace(/번$/, "")).join(", ")})`);
  }).join(L(", ", "; "));
}

export function cropTotals(layout: FarmLayout, rows: Pick<CropRow, "remaining">[]) {
  return { tiers: layout.beds.reduce((sum, b) => sum + b.tiers.length, 0), planted: rows.length, plants: rows.reduce((sum, r) => sum + r.remaining, 0) };
}

const SEEDLING = plantScale({ fraction: 0, basis: "schedule", days: 0 });
/**
 * How far a crop has grown, 0 to 1, for a bar: the measured share as it was
 * written down, else what the drawn size stands for. A seedling is drawn at a
 * quarter of full size so it can be seen, and a bar must not say that. Null
 * when nothing sets the size.
 */
export function growthShare(row: Pick<CropRow, "measured">, scale: number | undefined): number | null {
  const share = row.measured ? row.measured.percent / 100 : scale === undefined ? null : (scale - SEEDLING) / (1 - SEEDLING);
  return share === null ? null : Math.max(0, Math.min(1, share));
}

/**
 * What to harvest, by when: late, open now or opening within a week; opening
 * within thirty days; and whatever comes after that, soonest first, so a quiet
 * month still says when the next harvest is.
 */
export function harvestAgenda(rows: CropRow[]) {
  const dated = rows.filter((r) => r.harvest.phase !== "none").sort((a, b) => byHarvest(a.harvest, b.harvest) || a.order - b.order || a.tier - b.tier);
  const week = dated.filter((r) => harvestIsNear(r.harvest));
  const later = dated.filter((r) => !week.includes(r));
  return { week, month: later.filter((r) => r.harvest.days <= 30), after: later.filter((r) => r.harvest.days > 30), undated: rows.length - dated.length };
}

/** The schedule's groups, most pressing first; crops without a date stand last. */
export function scheduleGroups(rows: CropRow[]): { phase: HarvestState["phase"]; rows: CropRow[] }[] {
  return (["past", "now", "before", "none"] as const)
    .map((phase) => ({ phase, rows: rows.filter((r) => r.harvest.phase === phase).sort((a, b) => byHarvest(a.harvest, b.harvest) || a.order - b.order || a.tier - b.tier) }))
    .filter((g) => g.rows.length > 0);
}

/** Every harvest on record, latest first. A corrected record carries the corrected numbers. */
export function harvestLog(layout: FarmLayout, cycles: CropCycle[]): HarvestEntry[] {
  const at = placeOf(layout);
  return cycles.flatMap((c) => (c.harvests ?? []).map((h, i) => ({
    id: `${c.id}:${i}`, cycleId: c.id, bedId: c.bed_id, bed: at.get(c.bed_id)?.bed ?? c.bed_id, tier: c.tier, name: c.cultivar || c.crop,
    at: h.harvested_at, kg: Number(h.weight_kg) || 0, removed: h.removed_count, corrected: !!(h as { corrects?: string | null }).corrects,
  }))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
export const totalKg = (entries: Pick<HarvestEntry, "kg">[]) => gram(entries.reduce((sum, e) => sum + e.kg, 0));

/** Crops that have ended, latest first, with the reason the record gives. */
export function closedCrops(layout: FarmLayout, cycles: CropCycle[]): ClosedCrop[] {
  const at = placeOf(layout);
  const words: Record<string, () => string> = { discarded: () => L("폐기", "Discarded"), dead: () => L("고사", "Died"), stopped: () => L("재배 중단", "Stopped") };
  return cycles.filter((c) => c.status !== "growing").map((c) => {
    const close = [...(c.events ?? [])].reverse().find((e) => (e.effective_kind ?? e.kind) === "closure");
    const last = close?.occurred_at ?? c.harvests?.at(-1)?.harvested_at ?? null;
    return {
      id: c.id, bedId: c.bed_id, bed: at.get(c.bed_id)?.bed ?? c.bed_id, tier: c.tier, name: c.cultivar || c.crop, part: c.harvest_part, plantedOn: c.planted_on,
      endedAt: last, reason: close?.reason ? (words[close.reason]?.() ?? close.reason) : c.remaining_count <= 0 ? L("남은 포기 없음", "No plants left") : L("이유 기록 없음", "No reason on record"),
      initial: c.initial_count, kg: sumKg(c), records: c.harvests?.length ?? 0,
    };
  }).sort((a, b) => Date.parse(b.endedAt ?? "") - Date.parse(a.endedAt ?? ""));
}

/* ------------------------------------------------------------- wording */
/** "10번" in Korean, "Bed 10" in English. */
export const bedShort = (bed: string) => L(bed.replace(/\s*베드$/, ""), place(bed));
/** "10번 1단", "Bed 10, tier 1". */
export const spotText = (r: { bed: string; tier: number }) => L(`${bedShort(r.bed)} ${r.tier}단`, `${bedShort(r.bed)}, tier ${r.tier}`);
export const nameText = (r: { name: string }) => term(r.name);
/** The harvested part, alone in its cell. */
export const partText = (r: { part: string }) => capital(term(r.part));
/** "달마 24포기", "Daruma, 24 plants". */
export const cropText = (r: { name: string; remaining: number }) => L(`${nameText(r)} ${r.remaining}포기`, `${nameText(r)}, ${r.remaining} ${r.remaining === 1 ? "plant" : "plants"}`);
/** "2025.03.15" from "2025-03-15". */
export const dayText = (date: string | null | undefined) => (date ? date.replaceAll("-", ".") : "-");
/** The date a record was made on, in farm time. */
export const recordDay = (at: string | null | undefined) => (at ? stamp(at).slice(0, 10) : "-");
/** "2026.12.09~12.19": the second date drops a year it shares with the first. */
export function periodText(from: string | null, to: string | null): string {
  if (!from) return "";
  if (!to || to === from) return dayText(from);
  const end = to.slice(0, 4) === from.slice(0, 4) ? dayText(to).slice(5) : dayText(to);
  return L(`${dayText(from)}~${end}`, `${dayText(from)} to ${end}`);
}
/** Drops this year from a written date: "12.09~12.19" now, "2027.02.22~03.04" for next year. */
const thisYear = (text: string, now: number) => text.replaceAll(stamp(new Date(now).toISOString()).slice(0, 5), "");
export const shortPeriod = (from: string | null, to: string | null, now = Date.now()) => thisYear(periodText(from, to), now);
export const recentDay = (at: string | null | undefined, now = Date.now()) => thisYear(recordDay(at), now);
/** "0.45", "0.796": a weight without padding, for a sentence. */
export const kgText = (kg: number) => String(gram(kg));
export const daysText = (days: number | null) => (days === null ? "-" : days < 0 ? L("정식 전", "Not planted") : L(`${days}일째`, `Day ${days}`));
export const phaseText = (phase: HarvestState["phase"]) => ({ past: L("지남", "Overdue"), now: L("기간 중", "In window"), before: L("다가옴", "Coming"), none: L("예정일 없음", "No date") })[phase];

/* ------------------------------------------------------------- sorting */
export const SORTS = ["bed", "tier", "name", "part", "planted", "days", "initial", "remaining", "growth", "harvest", "state"] as const;
export type CropSort = (typeof SORTS)[number];
export const isSort = (key: string | undefined): key is CropSort => (SORTS as readonly string[]).includes(key ?? "");

/** Rows in one column's order. A crop without that value stands last whichever way the column runs. */
export function sortRows(rows: CropRow[], key: CropSort, down = false): CropRow[] {
  const value = (r: CropRow): number | string | null =>
    key === "bed" ? r.order : key === "tier" ? r.tier : key === "name" ? nameText(r) : key === "part" ? partText(r)
    : key === "planted" ? r.plantedOn : key === "days" ? r.days : key === "initial" ? r.initial : key === "remaining" ? r.remaining
    : key === "growth" ? r.measured?.percent ?? null : r.from;
  const missing = (r: CropRow) => (key === "state" ? r.harvest.phase === "none" : value(r) === null);
  return [...rows].sort((a, b) => {
    if (missing(a) !== missing(b)) return missing(a) ? 1 : -1;
    const x = value(a), y = value(b);
    const order = key === "state" ? byHarvest(a.harvest, b.harvest) : typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""));
    return (down ? -order : order) || a.order - b.order || a.tier - b.tier;
  });
}

/* ----------------------------------------------------------------- CSV */
/** The crop list as a file: growing tiers first, then the crops that ended. Dates stay as YYYY-MM-DD so a spreadsheet reads them. */
type ExpectedRow = { row: Pick<CropRow, "id">; kg: { low: number; mid: number; high: number } | null; weight: { basis: string } | null };
/** `forecast` adds what each tier may give, with what that rests on. */
export function cropCsv(rows: CropRow[], closed: ClosedCrop[], forecast: readonly ExpectedRow[] = []): string {
  const iso = (at: string | null) => (at ? recordDay(at).replaceAll(".", "-") : null);
  const head = [
    L("베드", "Bed"), L("단", "Tier"), L("품종", "Cultivar"), L("부위", "Part"), L("정식일", "Planted"), L("며칠째", "Days"), L("심은 포기", "Plants set"), L("남은 포기", "Plants left"),
    L("자람 정도(%)", "Recorded growth (%)"), L("적은 날", "Recorded on"), L("수확 시작", "Harvest from"), L("수확 끝", "Harvest to"), L("상태", "State"), L("수확 합계(kg)", "Harvested (kg)"), L("끝난 날", "Ended"),
    ...(forecast.length ? [L("예상 수확, 적으면(kg)", "Expected, low (kg)"), L("예상 수확, 보통(kg)", "Expected, usual (kg)"), L("예상 수확, 많으면(kg)", "Expected, high (kg)"), L("예상 근거", "Expected from")] : []),
  ];
  const basis: Record<string, string> = { own: L("직접 적은 값", "Own figure"), records: L("이 농장 기록", "This farm's harvests"), guide: L("재배 자료 등급", "The guide's grades") };
  const expected = (id: string) => {
    if (!forecast.length) return [];
    const f = forecast.find((x) => x.row.id === id);
    return f?.kg ? [gram(f.kg.low), gram(f.kg.mid), gram(f.kg.high), basis[f.weight?.basis ?? ""] ?? null] : [null, null, null, null];
  };
  const lines = [
    ...rows.map((r) => [place(r.bed), r.tier, nameText(r), partText(r), r.plantedOn, r.days, r.initial, r.remaining, r.measured?.percent ?? null, iso(r.measured?.at ?? null), r.from, r.to, r.harvest.text, r.kg, null, ...expected(r.id)]),
    ...closed.map((c) => [place(c.bed), c.tier, nameText(c), partText(c), c.plantedOn, null, c.initial, null, null, null, null, null, L(`끝남, ${c.reason}`, `Ended, ${c.reason}`), c.kg, iso(c.endedAt), ...expected("")]),
  ];
  return csvText([head, ...lines]);
}
