import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { CropCycle, FarmLayout } from "./farm-spatial";
import {
  aboutWon, booksCsv, buyersOf, byMonth, checkOrders, csvCells, day, evenPrice, exactWon, exampleBooks, inUnits, isBlank, mergeBooks, moneyMonths, monthlyCosts, noBooks, parseBooks, perKgCost, powerUse, pressing, priceOf, promised, readBooks, runsOut,
  shifted, soldAgainst, spentOn, squeezed, tierMoney, tiersToCarry, wholeMonths, wonSpan, yearOf,
} from "./farmer/console/farm-money.ts";
import type { Books, Entry, Order } from "./farmer/console/farm-money.ts";
import { buildBrief } from "./farmer/ai-brief.ts";
import { fillOrder, forecastRows } from "./farmer/console/crop-forecast.ts";
import { cropRows } from "./farmer/console/crop-rows.ts";
import { setLang } from "./farmer/i18n.ts";

const now = Date.parse("2026-12-24T03:00:00Z"); // noon in Seoul
const layout = {
  beds: Array.from({ length: 6 }, (_, i) => ({ id: `bed-0${i + 1}`, label: `${i + 1}번 베드`, zone_id: "zone-a", position: { x: i, y: 0, z: 0 }, tiers: [] })),
  zones: [{ id: "zone-a", label: "A구역", bed_ids: [] }],
} as unknown as FarmLayout;
let serial = 0;
const crop = (over: Partial<CropCycle>): CropCycle => ({
  id: `c${++serial}`, bed_id: "bed-01", tier: 1, crop: "고추냉이", cultivar: "달마", harvest_part: "근경", planted_on: "2025-06-01",
  initial_count: 20, remaining_count: 20, planned_harvest_from: null, planned_harvest_to: null, status: "growing", latest_observation: null, harvests: [], ...over,
});
/** Tiers of 20 rhizomes at 50 g: a kilogram each, on the day given. */
const kilos = (...days: string[]) => {
  const cycles = days.map((d, i) => crop({ bed_id: `bed-0${i + 1}`, planned_harvest_from: d, planned_harvest_to: d }));
  return forecastRows(cropRows(layout, cycles, now), cycles, { now, choice: { 근경: { basis: "own", grams: 50 } } });
};
const sale = (over: Partial<Entry> = {}): Entry => ({ id: `s${++serial}`, kind: "sale", on: "2026-12-10", part: "근경", kg: 1, won: 100_000, note: "", ...over } as Entry);
const cost = (over: Partial<Entry> = {}): Entry => ({ id: `k${++serial}`, kind: "cost", on: "2026-11-10", item: "power", won: 60_000, note: "", ...over } as Entry);
const books = (over: Partial<Books> = {}): Books => ({ ...noBooks(), ...over });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
afterEach(() => setLang("ko"));

/* -------------------------------------------------------------- kept */
test("what is kept reads back whole, and a broken line does not take the others with it", () => {
  const good = books({ entries: [sale(), cost({ won: 0 })], orders: [{ id: "o1", part: "근경", kg: 2, by: "2027-01-05", price: 1000, note: "" }], plan: { monthly: { power: 0 }, perKg: 0, cash: 5, rate: 60.5, machines: { heater: { kw: 2, hours: 0 } } } });
  assert.deepEqual(readBooks(JSON.stringify(good)), good);
  const mixed = { entries: [null, { kind: "sale", on: "2026-02-30", part: "근경", kg: 1, won: 1 }, { kind: "sale", on: "2026-02-03", part: "근경", kg: -1, won: 1 }, { kind: "cost", on: "2026-02-03", item: "yacht", won: 1 }, good.entries[0]], orders: "none", plan: { monthly: { power: "5", feed: 7 }, cash: -1 } };
  assert.deepEqual(readBooks(JSON.stringify(mixed)), books({ entries: [good.entries[0]], plan: { monthly: { feed: 7 }, machines: {} } }));
  for (const junk of [null, "", "[]", "{", "3"]) assert.ok(isBlank(readBooks(junk)));
  assert.ok(!isBlank(good));
  assert.equal(day("2026-02-30"), null);
  assert.equal(day("2028-02-29"), "2028-02-29");
});

/* ------------------------------------------------------------- price */
test("a price typed in stands before what the sales came to; old sales and free ones say nothing", () => {
  const sold = [sale({ kg: 2, won: 300_000 }), sale({ kg: 1, won: 90_000 }), sale({ on: "2025-11-01", kg: 9, won: 9 }), sale({ won: 0 }), sale({ part: "잎", won: 5 })];
  assert.deepEqual(priceOf("근경", undefined, sold, now), { won: 130_000, basis: "sales", count: 2 });
  assert.deepEqual(priceOf("뿌리줄기", undefined, sold, now)?.won, 130_000);
  assert.deepEqual(priceOf("근경", { price: 7 }, sold, now), { won: 7, basis: "own", count: 0 });
  assert.equal(priceOf("근경", {}, [], now), null);
});

/* ------------------------------------------------------------- costs */
test("the books are averaged over the whole months they cover, this one left out", () => {
  assert.equal(wholeMonths([cost({ on: "2026-12-01" })], now), null);
  assert.deepEqual(wholeMonths([cost({ on: "2026-10-31" })], now), { from: "2026-10", count: 2 });
  assert.deepEqual(wholeMonths([cost({ on: "2024-01-01" })], now), { from: "2025-12", count: 12 });
  const b = books({ entries: [cost({ on: "2026-10-05", won: 40_000 }), cost({ won: 60_000 }), cost({ on: "2026-12-02", won: 999_999 }), cost({ on: "2026-11-02", item: "feed", won: 10_000 })] });
  const by = Object.fromEntries(monthlyCosts(b, [], now).map((c) => [c.id, c]));
  assert.deepEqual([by.power.won, by.power.basis, by.power.months], [50_000, "books", 2]);
  assert.equal(by.feed.won, 5_000);
  assert.deepEqual([by.labor.won, by.labor.basis], [null, null]);
});

test("a figure typed in wins, nothing at all included, and the machines speak only where the books are silent", () => {
  const devices = [{ target: "heater" }, { target: "heater" }, { target: "roof_vent" }, { target: "irrigation_pump" }];
  const plan = { monthly: {}, rate: 100, machines: { heater: { kw: 1, hours: 12 }, irrigation_pump: { kw: 0.5 } } };
  const [heater, pump] = powerUse(devices, plan);
  assert.deepEqual([heater.count, pump.target, pump.won], [2, "irrigation_pump", null]);
  near(heater.kwh!, 730);
  assert.deepEqual(monthlyCosts(books({ plan }), devices, now)[0], { id: "power", won: 73_000, basis: "machines", months: 0 });
  assert.equal(monthlyCosts(books({ plan, entries: [cost()] }), devices, now)[0].basis, "books");
  assert.deepEqual(monthlyCosts(books({ plan: { ...plan, monthly: { power: 0 } }, entries: [cost()] }), devices, now)[0], { id: "power", won: 0, basis: "own", months: 0 });
  assert.equal(monthlyCosts(books({ plan: { ...plan, rate: undefined } }), devices, now)[0].won, null);
});

test("packing for a kilogram comes from the books when it was not typed in", () => {
  assert.equal(perKgCost(books({ entries: [sale()] })), null);
  assert.deepEqual(perKgCost(books({ entries: [sale({ kg: 4 }), cost({ item: "pack", won: 20_000 })] })), { won: 5_000, basis: "books" });
  assert.deepEqual(perKgCost(books({ plan: { monthly: {}, machines: {}, perKg: 0 } })), { won: 0, basis: "own" });
});

/* ---------------------------------------------------------- the year */
test("each month takes its harvest in and its costs off, and what is left goes on to the next", () => {
  const parts = [{ part: "근경", rows: kilos("2026-12-20", "2027-02-10", "2028-05-01"), price: 100_000 }];
  const months = moneyMonths(parts, { fixed: 30_000, perKg: 10_000, cash: 20_000, now });
  assert.equal(months.length, 12);
  assert.deepEqual(months.slice(0, 3).map((m) => [m.month, Math.round(m.income.mid), Math.round(m.cost), Math.round(m.net.mid), Math.round(m.held.mid)]), [["2026-12", 100_000, 40_000, 60_000, 80_000], ["2027-01", 0, 30_000, -30_000, 50_000], ["2027-02", 100_000, 40_000, 60_000, 110_000]]);
  const year = yearOf(months);
  near(year.income.mid, 200_000); // the one of 2028 is not in it
  near(year.net.mid, 200_000 - 20_000 - 360_000);
  assert.equal(runsOut(months)?.month, "2027-06");
  assert.equal(runsOut(moneyMonths(parts, { fixed: 0, now })), null);
});

test("a crop without a price is left out, not counted as nothing sold", () => {
  const rows = kilos("2027-01-10");
  assert.equal(moneyMonths([{ part: "근경", rows, price: null }], { fixed: 1, now }).reduce((n, m) => n + m.tiers, 0), 0);
  assert.equal(moneyMonths([{ part: "근경", rows, price: 1 }], { fixed: 1, now })[1].tiers, 1);
});

test("at the price that comes out even the year leaves nothing", () => {
  const main = { part: "근경", rows: kilos("2026-12-20", "2027-02-10"), price: 90_000 }, base = { fixed: 10_000, perKg: 5_000, now };
  const even = evenPrice("근경", [main], base)!;
  near(even, 65_000);
  near(yearOf(moneyMonths([{ ...main, price: even }], base)).net.mid, 0);
  assert.equal(evenPrice("근경", [{ ...main, rows: kilos("2028-05-01") }], base), null);
  assert.equal(evenPrice("근경", [main, { part: "잎", rows: kilos("2027-01-01"), price: 10_000_000 }], base), 0);
});

test("moving price, harvest and costs moves the year by as much", () => {
  const parts = [{ part: "근경", rows: kilos("2026-12-20"), price: 100_000 }], base = { fixed: 5_000, perKg: 10_000, now };
  const net = (by: object) => yearOf(shifted(parts, base, { price: 0, yield: 0, cost: 0, ...by })).net.mid;
  near(net({}), 30_000);
  near(net({ price: -10 }), 20_000);
  near(net({ yield: -10 }), 21_000); // less to pack as well
  near(net({ cost: 10 }), 23_000);
});

test("a tier's earnings are set against the months it is taken up", () => {
  const weight = { low: 40, mid: 50, high: 60 };
  const t = tierMoney("근경", { plants: 20, weight, price: 110_000, perKg: 10_000, months: { min: 18, max: 22 }, interval: null })!;
  assert.deepEqual([Math.round(t.won.low), Math.round(t.won.mid), t.months, Math.round(t.perMonth!)], [80_000, 100_000, 20, 5_000]);
  assert.equal(tiersToCarry(12_000, t), 3);
  assert.equal(tierMoney("잎", { plants: 20, weight, price: 1, months: { min: 1, max: 2 }, interval: null })!.months, null);
  assert.equal(tierMoney("근경", { plants: 20, weight, price: null, months: null, interval: null }), null);
  assert.equal(tiersToCarry(0, t), null);
});

/* ------------------------------------------------------------ orders */
const order = (by: string, kg: number, over: Partial<Order> = {}): Order => ({ id: `o${++serial}`, part: "근경", kg, by, note: "", ...over });

test("what the first order takes is gone for the next", () => {
  const rows = kilos("2026-12-20", "2027-02-10");
  const [first, second, third] = checkOrders([order("2027-03-01", 0.5), order("2026-12-30", 0.7), order("2027-01-10", 0.6)], rows, now);
  assert.deepEqual([first.days, first.answer?.verdict], [6, "enough"]);
  assert.equal(second.answer?.verdict, "short");
  near(second.answer!.missing, 0.3);
  // The second took the 0.3 kg there was; February's kilogram is whole for the third.
  assert.equal(third.answer?.verdict, "enough");
  near(third.answer!.kg.mid, 1);
});

test("a tier the earlier orders use up is not offered again", () => {
  const rows = kilos("2026-12-20", "2026-12-21", "2026-12-22");
  assert.deepEqual(fillOrder(rows, 1, "2027-01-01", 1).use.map((r) => r.row.bedId), ["bed-02"]);
  assert.deepEqual(fillOrder(rows, 1, "2027-01-01", 0.5).use.map((r) => r.row.bedId), ["bed-01", "bed-02"]);
  assert.deepEqual(fillOrder(rows, 1, "2027-01-01").use.map((r) => r.row.bedId), ["bed-01"]);
  assert.equal(fillOrder(rows, 1, "2027-01-01", 9).kg.mid, 0);
});

test("an order is spoken of three days ahead, one that comes up short a month ahead", () => {
  const rows = kilos("2026-12-20"), say = (o: Order) => pressing(checkOrders([o], rows, now)[0]);
  assert.deepEqual([say(order("2026-12-27", 0.1)), say(order("2026-12-28", 0.1)), say(order("2027-01-20", 5)), say(order("2027-02-20", 5)), say(order("2026-12-01", 0.1))], [true, false, true, false, true]);
  near(promised([order("2027-01-01", 1), order("2027-02-01", 2), order("2027-01-01", 4, { part: "잎" })], "뿌리줄기", "2027-01-15"), 1);
  assert.equal(checkOrders([order("2027-01-01", 1, { part: "꽃" })], rows, now)[0].answer, null);
});

test("of two orders on one day the one promised first is served first", () => {
  const [first, second] = checkOrders([order("2027-01-01", 0.8, { id: "z" }), order("2027-01-01", 0.8, { id: "a" })], kilos("2026-12-20"), now);
  assert.deepEqual([first.order.id, first.answer?.verdict, second.order.id, second.answer?.verdict], ["z", "enough", "a", "short"]);
});

test("one more order names those it would leave short, and only those", () => {
  const rows = kilos("2026-12-20", "2027-02-10"), near = order("2027-01-10", 0.8), far = order("2027-03-01", 0.5), lost = order("2027-01-05", 9);
  assert.deepEqual(squeezed([near, far], order("2027-01-01", 0.5), rows, now).map((o) => o.id), [near.id]);
  assert.deepEqual(squeezed([near], order("2027-04-01", 5), rows, now), []);
  assert.deepEqual(squeezed([lost], order("2027-01-01", 0.5), rows, now), []); // short already
});

test("the first screen speaks of an order without its buyer, and lifts one that cannot wait", () => {
  const say = (days: number, missing: number | null) => {
    const by = new Date(now + days * 86_400_000).toISOString().slice(0, 10);
    const [i] = buildBrief({ connected: true, alerts: [], metrics: [], thresholds: [], actuators: [], pending: [], cycles: [], beds: [], zoneLabel: () => "", cameras: [], turns: [], now, orders: [{ id: "o", part: "근경", kg: 3, by, days, missing }] });
    return [i.what, i.tone, i.priority, i.go, i.late ?? null];
  };
  assert.deepEqual(say(2, 0), ["근경 3 kg 납품 D-2", "info", 35, "order", null]);
  assert.deepEqual(say(0, 0), ["근경 3 kg 납품 오늘", "attention", 57, "order", null]);
  assert.deepEqual(say(20, 1.234), ["근경 3 kg 납품 모자람", "info", 41, "order", null]);
  assert.deepEqual(say(-2, null), ["근경 3 kg 납품 날짜 지남", "attention", 57, "order", "2일 지남"]);
  setLang("en");
  assert.equal(say(1, 0)[0], "3 kg of rhizome due in 1 day");
});

/* ------------------------------------------------------------- books */
test("the books stand by month, the latest first", () => {
  const months = byMonth([sale({ on: "2026-11-02", won: 5 }), cost({ on: "2026-12-01", won: 3 }), sale({ on: "2026-12-05", won: 9 })]);
  assert.deepEqual(months.map((m) => [m.month, m.sold, m.spent, m.entries.map((e) => e.on)]), [["2026-12", 9, 3, ["2026-12-05", "2026-12-01"]], ["2026-11", 5, 0, ["2026-11-02"]]]);
});

test("sales are held against the harvests since the books began", () => {
  const harvests = [{ part: "근경", at: "2026-11-30T15:30:00Z", kg: 2 }, { part: "근경", at: "2026-10-01T00:00:00Z", kg: 50 }, { part: "잎", at: "2026-12-02T00:00:00Z", kg: 1 }];
  assert.equal(soldAgainst([cost()], harvests), null);
  assert.deepEqual(soldAgainst([sale({ on: "2026-12-20", kg: 3 })], harvests), { since: "2026-12", parts: [{ part: "근경", harvested: 2, sold: 3 }, { part: "잎", harvested: 1, sold: 0 }] });
});

test("buyers and costs of a year, the largest first", () => {
  const list = [sale({ note: "가게", kg: 1, won: 5 }), sale({ note: "가게 ", kg: 2, won: 6 }), sale({ note: "식당", won: 9 }), sale({ on: "2025-12-31", note: "식당", won: 99 }), cost({ won: 4 }), cost({ item: "feed", won: 7 }), cost({ on: "2025-01-01", item: "site" })];
  assert.deepEqual(buyersOf(list, "2026"), [{ name: "가게", part: "근경", kg: 3, won: 11, count: 2 }, { name: "식당", part: "근경", kg: 1, won: 9, count: 1 }]);
  assert.deepEqual(spentOn(list, "2026"), [{ item: "feed", won: 7 }, { item: "power", won: 4 }]);
});

test("a saved file reads back the same, in either language and after a spreadsheet had it", () => {
  const entries = [sale({ note: '가게, "단골"' }), sale({ part: "잎", kg: 0.35, won: 12_345 }), cost({ item: "pack", note: "=합계" }), cost({ item: "other", won: 0 })];
  const bare = (list: readonly Entry[]) => list.map(({ id: _id, ...e }) => JSON.stringify(e)).sort();
  const back = parseBooks(`\uFEFF${booksCsv(entries)}`)!;
  assert.deepEqual([bare(back.entries), back.bad], [bare(entries), []]);
  setLang("en");
  const english = booksCsv(entries, (p) => (p === "잎" ? "leaf" : "rhizome"));
  assert.match(english, /Sale,2026-12-10,leaf,0\.35,12345/);
  assert.deepEqual(bare(parseBooks(english, { leaf: "잎", rhizome: "근경" })!.entries), bare(entries));
  const typed = parseBooks("구분\t날짜\t항목\t무게(kg)\t금액(원)\t거래처나 메모\r\n판매\t2026. 1. 5.\t근경\t1.5\t\"270,000\"\t\r\n지출\t2026-13-05\t전기\t\t1\t\r\n지출\t2026/2/7\t전기\t\t45,000원\t고지서\n")!;
  assert.deepEqual(typed.entries.map((e) => [e.kind, e.on, e.won]), [["sale", "2026-01-05", 270_000], ["cost", "2026-02-07", 45_000]]);
  assert.deepEqual(typed.bad, [3]);
  assert.equal(parseBooks("베드,단\n1,2\n"), null);
  assert.equal(parseBooks(""), null);
});

test("quotes, line ends and empty lines of a CSV are read as a spreadsheet writes them", () => {
  assert.deepEqual(csvCells('a,"b ""c"", d"\r\n\r\n"two\nlines",\n'), [["a", 'b "c", d'], ["two\nlines", ""]]);
});

test("a file read twice adds nothing the second time; two alike in one file are two", () => {
  const a = sale(), twin = sale(), had = [a], once = mergeBooks(had, [{ ...a, id: "x" }, { ...twin, id: "y" }]);
  assert.equal(once.added, 1);
  assert.equal(mergeBooks(once.entries, [{ ...a, id: "z" }, { ...twin, id: "w" }]).added, 0);
});

/* ------------------------------------------------------------- words */
test("money below nothing keeps its sign, and a span says its unit once", () => {
  assert.deepEqual([aboutWon(-1_234_000), aboutWon(40_400), exactWon(-1_234), exactWon(0)], ["-123만 원", "40,000원", "-1,234원", "0원"]);
  assert.equal(wonSpan({ low: -200_000, mid: 0, high: 300_000 }), "-20만~30만 원");
  assert.equal(wonSpan({ low: 50_000, mid: 0, high: 300_000 }), "50,000원~30만 원");
  assert.equal(wonSpan({ low: 5, mid: 5, high: 5 }), "5원");
  assert.deepEqual([inUnits(67_000), inUnits(1_234_000), inUnits(-300), inUnits(-52_000)], ["6.7", "123", "0", "-5.2"]);
  setLang("en");
  assert.equal(wonSpan({ low: -200_000, mid: 0, high: 300_000 }), "-₩200,000 to ₩300,000");
  assert.equal(inUnits(67_000), "67");
});

test("the example reads as books do and adds up", () => {
  const { books: b, choice } = exampleBooks(["근경", "잎"], now);
  assert.deepEqual(readBooks(JSON.stringify(b)), b);
  assert.ok(b.orders.every((o) => o.by >= "2026-12-24"));
  assert.equal(monthlyCosts(b, [], now).reduce((n, c) => n + (c.won ?? 0), 0), 67_000);
  assert.equal(priceOf("잎", choice["잎"], b.entries, now)?.won, 40_000);
  assert.equal(exampleBooks([], now).books.orders.length, 0);
});
