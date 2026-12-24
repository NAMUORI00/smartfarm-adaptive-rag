import { L } from "../i18n.ts";
import { isRecord, readBack } from "../storage.ts";
import { csvText } from "./book-csv.ts";
import { addMonths, addRange, fillOrder, isRepeat, monthOf, partKey, wonText } from "./crop-forecast.ts";
import type { ForecastChoice, ForecastRow, GuideMonths, OrderAnswer, Range } from "./crop-forecast.ts";

/**
 * The farm's money: what was sold and spent, what is promised, and what the
 * coming year leaves. There is no market price and no tariff in here. Every
 * amount was entered by the farmer or follows from what they entered, and each
 * one says which; where something is missing the sum is left out, not guessed.
 *
 * It is kept on this device only. The farm's server never receives it.
 */
const DAY = 86_400_000, FARM = 9 * 3_600_000;
export const farmDay = (now: number) => new Date(now + FARM).toISOString().slice(0, 10);
/** A day the calendar has: "2026-02-30" is none. */
export function day(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const at = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === v ? v : null;
}

/* -------------------------------------------------------------- the books */
/** What money goes to. Packing rises with every kilogram sold; the rest comes every month whether anything is harvested or not. */
export const MONTHLY = ["power", "fuel", "feed", "labor", "site", "seed", "other"] as const;
export type MonthlyId = (typeof MONTHLY)[number];
export type CostId = MonthlyId | "pack";
export const COSTS: readonly CostId[] = [...MONTHLY.slice(0, -1), "pack", "other"] as CostId[];
export const costName = (id: CostId): string => ({
  power: L("전기", "Electricity"), fuel: L("난방 연료", "Heating fuel"), feed: L("양액과 비료", "Nutrients"), labor: L("인건비", "Labour"),
  site: L("시설과 임차", "House and rent"), seed: L("모종", "Seedlings"), pack: L("포장과 운송", "Packing and delivery"), other: L("그 밖", "Other"),
}[id]);

export type Sale = { id: string; kind: "sale"; on: string; part: string; kg: number; won: number; /** Who bought it, or a note. */ note: string };
export type Cost = { id: string; kind: "cost"; on: string; item: CostId; won: number; note: string };
export type Entry = Sale | Cost;
export type Order = { id: string; part: string; kg: number; by: string; /** Won for a kilogram; none when not agreed yet. */ price?: number; note: string };
export type Machine = { kw?: number; hours?: number };
export type Plan = {
  /** Typed by hand: this much a month. */ monthly: Partial<Record<MonthlyId, number>>;
  /** Packing and delivery for a kilogram. */ perKg?: number;
  /** Money at hand to run the farm with. */ cash?: number;
  /** Won for a kWh, from the farm's own bill. */ rate?: number;
  /** One machine of a kind: its plate and its hours a day. */ machines: Record<string, Machine>;
};
export type Books = { entries: Entry[]; orders: Order[]; plan: Plan };

export const booksKey = (farmId: string) => `farmer.business.${farmId}`;
export const noBooks = (): Books => ({ entries: [], orders: [], plan: { monthly: {}, machines: {} } });
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const MOST_WON = 100_000_000_000, MOST_KG = 1_000_000;
const amount = (v: unknown, most: number, zero = false): number | undefined => (typeof v === "number" && Number.isFinite(v) && (zero ? v >= 0 : v > 0) && v <= most ? v : undefined);
const words = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");

function readEntry(v: unknown): Entry | null {
  if (!isRecord(v)) return null;
  const on = day(v.on), won = amount(v.won, MOST_WON, true), id = typeof v.id === "string" && v.id ? v.id : newId();
  if (!on || won === undefined) return null;
  if (v.kind === "sale") {
    const kg = amount(v.kg, MOST_KG);
    return kg && typeof v.part === "string" && v.part ? { id, kind: "sale", on, part: partKey(v.part), kg, won, note: words(v.note) } : null;
  }
  const item = COSTS.find((c) => c === v.item);
  return v.kind === "cost" && item ? { id, kind: "cost", on, item, won, note: words(v.note) } : null;
}
function readOrder(v: unknown): Order | null {
  if (!isRecord(v)) return null;
  const by = day(v.by), kg = amount(v.kg, MOST_KG), price = amount(v.price, MOST_WON);
  return by && kg && typeof v.part === "string" && v.part && typeof v.id === "string" ? { id: v.id, part: partKey(v.part), kg, by, ...(price && { price }), note: words(v.note) } : null;
}
/** What is kept, read back piece by piece: one line that does not read does not take the others with it. */
export function readBooks(text: string | null): Books {
  const v = readBack(text, isRecord);
  if (!v) return noBooks();
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []), there = <T,>(x: T | null): x is T => x !== null;
  const plan = isRecord(v.plan) ? v.plan : {}, monthly = isRecord(plan.monthly) ? plan.monthly : {}, machines = isRecord(plan.machines) ? plan.machines : {};
  const some = <K extends string>(key: K, n: number | undefined) => (n === undefined ? {} : { [key]: n }) as Partial<Record<K, number>>;
  return {
    entries: list(v.entries).map(readEntry).filter(there),
    orders: list(v.orders).map(readOrder).filter(there),
    plan: {
      monthly: Object.assign({}, ...MONTHLY.map((id) => some(id, amount(monthly[id], MOST_WON, true)))),
      ...some("perKg", amount(plan.perKg, MOST_WON, true)), ...some("cash", amount(plan.cash, MOST_WON, true)), ...some("rate", amount(plan.rate, 100_000)),
      machines: Object.fromEntries(Object.entries(machines).flatMap(([k, m]) => (isRecord(m) ? [[k, { ...some("kw", amount(m.kw, 10_000)), ...some("hours", amount(m.hours, 24, true)) }]] : []))),
    },
  };
}
/** Nothing entered yet: the screen then says where to begin. */
export const isBlank = (b: Books): boolean => !b.entries.length && !b.orders.length && !Object.keys(b.plan.monthly).length && b.plan.perKg === undefined && b.plan.cash === undefined;

/* --------------------------------------------------------- what they tell */
/** A price older than this says little about the next sale. */
const PRICE_DAYS = 365;
export type Price = { won: number; basis: "own" | "sales"; count: number };
/** What a kilogram brings: the price typed in, else what this farm's sales of the past year came to. */
export function priceOf(part: string, choice: ForecastChoice | undefined, entries: readonly Entry[], now = Date.now()): Price | null {
  if (choice?.price) return { won: choice.price, basis: "own", count: 0 };
  const since = farmDay(now - PRICE_DAYS * DAY), sold = entries.filter((e): e is Sale => e.kind === "sale" && e.part === partKey(part) && e.on >= since && e.won > 0);
  const kg = sold.reduce((n, e) => n + e.kg, 0);
  return kg > 0 ? { won: Math.round(sold.reduce((n, e) => n + e.won, 0) / kg), basis: "sales", count: sold.length } : null;
}

const monthsApart = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
/** Whole months the books cover, this one left out because it is not over: a year of them at most. */
export function wholeMonths(entries: readonly Entry[], now = Date.now()): { from: string; count: number } | null {
  const first = entries.reduce((m, e) => (e.on.slice(0, 7) < m ? e.on.slice(0, 7) : m), "9999-99"), here = monthOf(now);
  if (!(first < here)) return null;
  const count = Math.min(12, monthsApart(first, here));
  return { from: addMonths(`${here}-01`, -count).slice(0, 7), count };
}

const HOURS_MONTH = 365 / 12;
/** The machines whose running makes the bill. Vents and curtains move for a minute and stop. */
export const DRAWS = ["root_zone_chiller", "heater", "ventilation_fan", "irrigation_pump"] as const;
export type Draw = { target: string; count: number; kwh: number | null; won: number | null };
/** What each kind of machine takes in a month: plate × hours × how many there are. Null until both are entered. */
export function powerUse(devices: readonly { target: string }[], plan: Plan): Draw[] {
  return DRAWS.flatMap((target) => {
    const count = devices.filter((d) => d.target === target).length, m = plan.machines[target] ?? {};
    if (!count) return [];
    const kwh = m.kw !== undefined && m.hours !== undefined ? m.kw * m.hours * count * HOURS_MONTH : null;
    return [{ target, count, kwh, won: kwh !== null && plan.rate ? kwh * plan.rate : null }];
  });
}

export type MonthlyCost = { id: MonthlyId; won: number | null; basis: "own" | "books" | "machines" | null; /** Months behind an average. */ months: number };
/** What each kind of cost comes to in a month: typed in, else the books' average, else reckoned from the machines. */
export function monthlyCosts(books: Books, devices: readonly { target: string }[], now = Date.now()): MonthlyCost[] {
  const span = wholeMonths(books.entries, now), here = monthOf(now), draws = powerUse(devices, books.plan).filter((d) => d.won !== null);
  return MONTHLY.map((id) => {
    const own = books.plan.monthly[id];
    if (own !== undefined) return { id, won: own, basis: "own" as const, months: 0 };
    const spent = span ? books.entries.filter((e) => e.kind === "cost" && e.item === id && e.on.slice(0, 7) >= span.from && e.on.slice(0, 7) < here).reduce((n, e) => n + e.won, 0) : 0;
    if (span && spent > 0) return { id, won: spent / span.count, basis: "books" as const, months: span.count };
    if (id === "power" && draws.length) return { id, won: draws.reduce((n, d) => n + d.won!, 0), basis: "machines" as const, months: 0 };
    return { id, won: null, basis: null, months: 0 };
  });
}
/** Packing and delivery for a kilogram: typed in, else what the books spent on it over what they sold. */
export function perKgCost(books: Books): { won: number; basis: "own" | "books" } | null {
  if (books.plan.perKg !== undefined) return { won: books.plan.perKg, basis: "own" };
  const kg = books.entries.reduce((n, e) => n + (e.kind === "sale" ? e.kg : 0), 0), spent = books.entries.reduce((n, e) => n + (e.kind === "cost" && e.item === "pack" ? e.won : 0), 0);
  return kg > 0 && spent > 0 ? { won: spent / kg, basis: "books" } : null;
}

/* --------------------------------------------------------- the year ahead */
export type PartMoney = { part: string; rows: readonly ForecastRow[]; price: number | null };
export type MoneyMonth = { month: string; /** What the harvest sells for. */ income: Range; /** What the month costs, packing of its harvest at the usual weight included. */ cost: number; net: Range; /** What is at hand when it ends. */ held: Range; tiers: number };
const times = (r: Range, by: number): Range => ({ low: r.low * by, mid: r.mid * by, high: r.high * by });
const plus = (a: Range, b: Range): Range => addRange([a, b]);
const less = (r: Range, by: number): Range => ({ low: r.low - by, mid: r.mid - by, high: r.high - by });
export const YEAR = 12;

/** Twelve months from this one: what each brings, costs and leaves. A crop without a price or a month is not in it. */
export function moneyMonths(parts: readonly PartMoney[], { fixed, perKg = 0, cash = 0, now = Date.now() }: { fixed: number; perKg?: number; cash?: number; now?: number }): MoneyMonth[] {
  let held: Range = { low: cash, mid: cash, high: cash };
  return Array.from({ length: YEAR }, (_, i) => {
    const month = addMonths(`${monthOf(now)}-01`, i).slice(0, 7);
    const here = parts.flatMap((p) => (p.price === null ? [] : p.rows.filter((r) => r.month === month && r.kg).map((r) => ({ kg: r.kg!, price: p.price! }))));
    const income = addRange(here.map((h) => times(h.kg, h.price))), packed = addRange(here.map((h) => times(h.kg, perKg)));
    const net = less({ low: income.low - packed.low, mid: income.mid - packed.mid, high: income.high - packed.high }, fixed);
    held = plus(held, net);
    return { month, income, cost: fixed + packed.mid, net, held, tiers: here.length };
  });
}
export type YearMoney = { income: Range; cost: number; net: Range };
export const yearOf = (months: readonly MoneyMonth[]): YearMoney => ({ income: addRange(months.map((m) => m.income)), cost: months.reduce((n, m) => n + m.cost, 0), net: addRange(months.map((m) => m.net)) });
/** The first month that ends with less than nothing at the usual weight. */
export const runsOut = (months: readonly MoneyMonth[]): MoneyMonth | null => months.find((m) => m.held.mid < 0) ?? null;

/** What the farm gives within the year, by part: only what has a month in it. */
export function yearKg(part: PartMoney, now = Date.now()): Range {
  const last = addMonths(`${monthOf(now)}-01`, YEAR - 1).slice(0, 7);
  return addRange(part.rows.filter((r) => r.month !== null && r.month <= last).map((r) => r.kg));
}
/**
 * The price of a kilogram of one part at which the year comes out even, the
 * other parts sold at theirs. Null when none of it is harvested within the
 * year, and 0 when the others already pay for everything.
 */
export function evenPrice(part: string, parts: readonly PartMoney[], { fixed, perKg = 0, now = Date.now() }: { fixed: number; perKg?: number; now?: number }): number | null {
  const main = parts.find((p) => p.part === part), kg = main ? yearKg(main, now).mid : 0;
  if (!(kg > 0)) return null;
  const others = parts.filter((p) => p.part !== part && p.price !== null).reduce((n, p) => n + yearKg(p, now).mid * (p.price! - perKg), 0);
  return Math.max(0, (fixed * YEAR - others) / kg + perKg);
}

/** What changes the year: shares of today's figures, 10 for a tenth more. */
export type Shift = { price: number; yield: number; cost: number };
export const NO_SHIFT: Shift = { price: 0, yield: 0, cost: 0 };
export function shifted(parts: readonly PartMoney[], base: { fixed: number; perKg?: number; cash?: number; now?: number }, by: Shift): MoneyMonth[] {
  const p = 1 + by.price / 100, y = 1 + by.yield / 100, c = 1 + by.cost / 100;
  return moneyMonths(parts.map((x) => ({ ...x, price: x.price === null ? null : x.price * p, rows: x.rows.map((r) => ({ ...r, kg: r.kg && times(r.kg, y) })) })), { ...base, fixed: base.fixed * c, perKg: (base.perKg ?? 0) * c });
}

export type TierMoney = { part: string; plants: number; /** Won from one tier: the whole crop, or one cut of leaves; packing taken off. */ won: Range; /** Months a crop holds the tier, or those between two cuts. Null when nothing tells. */ months: number | null; perMonth: number | null };
/** What one tier earns, so that parts can be compared for the empty ones. */
export function tierMoney(part: string, { plants, weight, price, perKg = 0, months, interval }: { plants: number | null; weight: Range | null; price: number | null; perKg?: number; months: GuideMonths | null; interval: { days: number } | null }): TierMoney | null {
  if (!plants || !weight || price === null) return null;
  const won = times(weight, (plants / 1000) * (price - perKg)), held = isRepeat(part) ? (interval ? interval.days / HOURS_MONTH : null) : months ? (months.min + months.max) / 2 : null;
  return { part, plants, won, months: held, perMonth: held ? won.mid / held : null };
}
/** Tiers of one part it takes to earn a month's costs, all of them planted in turn. */
export const tiersToCarry = (fixed: number, t: TierMoney | null): number | null => (t?.perMonth && t.perMonth > 0 && fixed > 0 ? Math.ceil(fixed / t.perMonth - 1e-9) : null);

/* ---------------------------------------------------------------- orders */
export type OrderState = { order: Order; /** Days from today; below 0 when it is past. */ days: number; answer: OrderAnswer | null };
/**
 * Every order against the harvest, the earliest first: what one takes is gone
 * for the next. One that comes up short takes only what there is.
 */
export function checkOrders(orders: readonly Order[], rows: readonly ForecastRow[], now = Date.now()): OrderState[] {
  const today = farmDay(now), taken = new Map<string, number>();
  // Of two on one day the one promised first stands first in the list, and stays so.
  return [...orders].sort((a, b) => a.by.localeCompare(b.by)).map((order) => {
    const mine = rows.filter((r) => partKey(r.row.part) === order.part), held = taken.get(order.part) ?? 0;
    const answer = mine.some((r) => r.kg) ? fillOrder(mine, order.kg, order.by < today ? today : order.by, held) : null;
    if (answer) taken.set(order.part, held + Math.min(order.kg, answer.kg.mid));
    return { order, days: Math.round((Date.parse(order.by) - Date.parse(today)) / DAY), answer };
  });
}
/** What is promised by a day out of one part. */
export const promised = (orders: readonly Order[], part: string, by: string): number => orders.filter((o) => o.part === partKey(part) && o.by <= by).reduce((n, o) => n + o.kg, 0);
/** The orders one more would leave short that are not short without it. */
export function squeezed(orders: readonly Order[], more: Order, rows: readonly ForecastRow[], now = Date.now()): Order[] {
  const short = (list: readonly Order[]) => new Set(checkOrders(list, rows, now).filter((s) => s.answer?.verdict === "short").map((s) => s.order.id)), before = short(orders), after = short([...orders, more]);
  return orders.filter((o) => after.has(o.id) && !before.has(o.id));
}
/** An order is spoken of on the first screen this many days ahead, and one that comes up short a month ahead: there is still something to do about it. */
export const SOON = 3, SHORT_SOON = 30;
export const pressing = (s: OrderState): boolean => s.days <= SOON || (s.answer?.verdict === "short" && s.days <= SHORT_SOON);

/* --------------------------------------------------------------- summing up */
export type MonthBook = { month: string; sold: number; spent: number; entries: Entry[] };
/** The books by month, the latest first, and within one the latest day first. */
export function byMonth(entries: readonly Entry[]): MonthBook[] {
  const months = new Map<string, MonthBook>();
  for (const e of [...entries].sort((a, b) => b.on.localeCompare(a.on) || b.id.localeCompare(a.id))) {
    const month = e.on.slice(0, 7), m = months.get(month) ?? { month, sold: 0, spent: 0, entries: [] };
    if (e.kind === "sale") m.sold += e.won; else m.spent += e.won;
    m.entries.push(e);
    months.set(month, m);
  }
  return [...months.values()];
}
export type SoldPart = { part: string; harvested: number; sold: number };
/** Harvested and sold since the books began, by part: what is missing on one side was not written down. */
export function soldAgainst(entries: readonly Entry[], harvests: readonly { part: string; at: string; kg: number }[]): { since: string; parts: SoldPart[] } | null {
  const sales = entries.filter((e): e is Sale => e.kind === "sale");
  if (!sales.length) return null;
  const since = sales.reduce((d, e) => (e.on < d ? e.on : d), "9999-99-99").slice(0, 7), out = new Map<string, SoldPart>();
  const at = (part: string) => { const key = partKey(part), p = out.get(key) ?? { part: key, harvested: 0, sold: 0 }; out.set(key, p); return p; };
  for (const s of sales) at(s.part).sold += s.kg;
  for (const h of harvests) if (farmDay(Date.parse(h.at)).slice(0, 7) >= since) at(h.part).harvested += h.kg;
  return { since, parts: [...out.values()] };
}

export type Buyer = { name: string; part: string; kg: number; won: number; count: number };
/** Who bought what in a year, the one that paid most first. */
export function buyersOf(entries: readonly Entry[], year: string): Buyer[] {
  const by = new Map<string, Buyer>();
  for (const e of entries) {
    if (e.kind !== "sale" || !e.on.startsWith(year)) continue;
    const key = `${e.note.trim()}/${e.part}`, b = by.get(key) ?? { name: e.note.trim(), part: e.part, kg: 0, won: 0, count: 0 };
    by.set(key, { ...b, kg: b.kg + e.kg, won: b.won + e.won, count: b.count + 1 });
  }
  return [...by.values()].sort((a, b) => b.won - a.won);
}
/** What a year's money went to, the largest first. */
export const spentOn = (entries: readonly Entry[], year: string): { item: CostId; won: number }[] =>
  COSTS.map((item) => ({ item, won: entries.reduce((n, e) => n + (e.kind === "cost" && e.item === item && e.on.startsWith(year) ? e.won : 0), 0) })).filter((s) => s.won > 0).sort((a, b) => b.won - a.won);

/* ------------------------------------------------------------------- files */
const HEAD = () => [L("구분", "Kind"), L("날짜", "Date"), L("항목", "Item"), L("무게(kg)", "Weight (kg)"), L("금액(원)", "Amount (won)"), L("거래처나 메모", "Buyer or note")];
/** The books as a file, the oldest line first. It can be read back in: on another device, or after a spreadsheet had it. */
export const booksCsv = (entries: readonly Entry[], say: (part: string) => string = (p) => p): string =>
  csvText([HEAD(), ...[...entries].sort((a, b) => a.on.localeCompare(b.on) || a.id.localeCompare(b.id)).map((e) =>
    e.kind === "sale" ? [L("판매", "Sale"), e.on, say(e.part), e.kg, e.won, e.note] : [L("지출", "Cost"), e.on, costName(e.item), null, e.won, e.note])]);

/** The cells of a CSV text; commas or tabs, quotes as a spreadsheet writes them. */
export function csvCells(text: string): string[][] {
  const rows: string[][] = [], src = text.replace(/^\uFEFF/, ""), sep = src.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",";
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) { if (c !== '"') cell += c; else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
/** "2026-12-24", "2026. 12. 24.", "2026/12/24": a day however a spreadsheet wrote it. */
const anyDay = (text: string): string | null => { const m = /^\s*(\d{4})\D+(\d{1,2})\D+(\d{1,2})(?!\d)/.exec(text); return m ? day(`${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`) : null; };

/** The lines of a saved file, in either language, and the numbers of those that do not read. Null when it is not such a file. */
export function parseBooks(text: string, parts: Record<string, string> = {}): { entries: Entry[]; bad: number[] } | null {
  const [head, ...rows] = csvCells(text);
  if (!head || !/^(구분|Kind)$/i.test(head[0].trim()) || head.length < 5) return null;
  // The names in the other language are known as well: a file does not care which one is on the screen.
  const items: Record<string, CostId> = {
    전기: "power", electricity: "power", "난방 연료": "fuel", "heating fuel": "fuel", "양액과 비료": "feed", nutrients: "feed", 인건비: "labor", labour: "labor",
    "시설과 임차": "site", "house and rent": "site", 모종: "seed", seedlings: "seed", "포장과 운송": "pack", "packing and delivery": "pack", "그 밖": "other", other: "other",
  };
  const number = (t: string | undefined) => { const s = (t ?? "").replace(/[,\s원₩]/g, ""); return s === "" ? undefined : Number(s); };
  const bad: number[] = [];
  const entries = rows.flatMap((r, i): Entry[] => {
    const kind = /^(판매|sale)$/i.test(r[0]?.trim() ?? "") ? "sale" : /^(지출|cost)$/i.test(r[0]?.trim() ?? "") ? "cost" : null, name = (r[2] ?? "").trim();
    const e = readEntry({ kind, on: anyDay(r[1] ?? ""), part: parts[name.toLowerCase()] ?? name, item: items[name.toLowerCase()], kg: number(r[3]), won: number(r[4]), note: (r[5] ?? "").trim().replace(/^'(?=[=+\-@])/, "") });
    if (!e) bad.push(i + 2);
    return e ? [e] : [];
  });
  return { entries, bad };
}
const alike = (e: Entry) => [e.kind, e.on, e.kind === "sale" ? `${e.part}/${e.kg}` : e.item, e.won, e.note].join("|");
/** Lines read from a file joined to the books. A line that is there already is not written twice, though two alike in the file may both be meant. */
export function mergeBooks(had: readonly Entry[], more: readonly Entry[]): { entries: Entry[]; added: number } {
  const there = new Map<string, number>();
  for (const e of had) there.set(alike(e), (there.get(alike(e)) ?? 0) + 1);
  const fresh = more.filter((e) => { const n = there.get(alike(e)) ?? 0; if (n > 0) { there.set(alike(e), n - 1); return false; } return true; });
  return { entries: [...had, ...fresh], added: fresh.length };
}

/* ----------------------------------------------------------------- wording */
/** Money as it was written down, to the won. */
export const exactWon = (v: number): string => { const n = Math.round(Math.abs(v)).toLocaleString("en-US"), sign = v < 0 ? "-" : ""; return L(`${sign}${n}원`, `${sign}₩${n}`); };
/** Money that was reckoned, in the units it is spoken in, below nothing too. */
export const aboutWon = (v: number): string => (v < 0 ? `-${wonText(-v)}` : wonText(v));
export const wonSpan = (r: Range): string => {
  const low = aboutWon(r.low), high = aboutWon(r.high);
  return low === high ? low : L(`${low.endsWith("만 원") === high.endsWith("만 원") ? low.replace(/ ?원$/, "") : low}~${high}`, `${low} to ${high}`);
};
/** For a table that names its unit once: ten thousand won, or a thousand. */
export const UNIT = () => (L("ko", "en") === "ko" ? 10_000 : 1_000);
export const unitText = () => L("만 원", "₩ thousand");
export const inUnits = (v: number): string => { const x = v / UNIT(), n = Math.abs(x) >= 10 || Math.abs(x) < 0.05 ? Math.round(x) : Math.round(x * 10) / 10; return (Object.is(n, -0) ? 0 : n).toLocaleString("en-US"); };

/* ----------------------------------------------------------------- example */
/** Round figures to try the screen with, on no market and no bill. They stay in memory and are marked as an example wherever they stand. */
export function exampleBooks(parts: readonly string[], now = Date.now()): { books: Books; choice: Record<string, ForecastChoice> } {
  const here = `${monthOf(now)}-01`, at = (months: number, date: number) => { const d = addMonths(here, months); return `${d.slice(0, 8)}${String(date).padStart(2, "0")}`; };
  const once = parts.find((p) => !isRepeat(p)), leaf = parts.find(isRepeat), soon = farmDay(now + 5 * DAY);
  const costs: [CostId, number, number][] = [["power", 45_000, 20], ["feed", 12_000, 8], ["other", 10_000, 25]];
  return {
    books: {
      entries: [
        ...[-3, -2, -1].flatMap((m) => costs.map(([item, won, date]): Entry => ({ id: `ex-${item}${m}`, kind: "cost", on: at(m, date), item, won, note: "" }))),
        ...(leaf ? [{ id: "ex-s1", kind: "sale" as const, on: at(-3, 10), part: leaf, kg: 0.4, won: 16_000, note: L("예시 식당", "Example bistro") }, { id: "ex-s2", kind: "sale" as const, on: at(-2, 14), part: leaf, kg: 0.2, won: 8_000, note: L("예시 직판", "Example stall") }] : []),
      ],
      orders: once ? [{ id: "ex-o1", part: once, kg: 2, by: soon, price: 180_000, note: L("예시 식당", "Example bistro") }, { id: "ex-o2", part: once, kg: 3, by: addMonths(farmDay(now), 2), price: 170_000, note: L("예시 도매", "Example wholesaler") }] : [],
      plan: { monthly: {}, perKg: 5_000, cash: 300_000, machines: {} },
    },
    choice: once ? { [once]: { price: 180_000 } } : {},
  };
}
