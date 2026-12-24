import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { CropCycle, FarmLayout } from "./farm-spatial";
import {
  aboutKg, addMonths, canHarvestNow, cutInterval, fillOrder, forecastMonths, forecastQuestion, forecastRows, gramRange, guidePeriod, kgRange, monthText, partsOf, plantingPlan, plantWeight, quantile, rangeOf, readChoice, usualPlants, weightSamples, weightText, wonRange, wonText,
} from "./farmer/console/crop-forecast.ts";
import { cropRows } from "./farmer/console/crop-rows.ts";
import { aheadText, outlook, outlooks } from "./farmer/console/outlook.ts";
import { SEASON_WORK, seasonWork } from "./farmer/console/season-work.ts";
import { setLang } from "./farmer/i18n.ts";

const now = Date.parse("2026-12-24T03:00:00Z"); // noon in Seoul
const layout = {
  beds: Array.from({ length: 6 }, (_, i) => ({ id: `bed-0${i + 1}`, label: `${i + 1}번 베드`, zone_id: "zone-a", position: { x: i, y: 0, z: 0 }, tiers: [1, 2, 3, 4].map((tier) => ({ id: `t${tier}`, tier, label: `${tier}단` })) })),
  zones: [{ id: "zone-a", label: "A구역", bed_ids: [] }],
} as unknown as FarmLayout;
let serial = 0;
const crop = (over: Partial<CropCycle>): CropCycle => ({
  id: `c${++serial}`, bed_id: "bed-01", tier: 1, crop: "고추냉이", cultivar: "달마", harvest_part: "근경", planted_on: "2025-06-01",
  initial_count: 24, remaining_count: 24, planned_harvest_from: null, planned_harvest_to: null, status: "growing", latest_observation: null, harvests: [], ...over,
});
const cut = (at: string, kg: number, removed = 0) => ({ harvested_at: `${at}T03:00:00Z`, weight_kg: kg, removed_count: removed });
const forecast = (cycles: CropCycle[], options: Parameters<typeof forecastRows>[2] = {}) => forecastRows(cropRows(layout, cycles, now), cycles, { now, ...options });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
afterEach(() => setLang("ko"));

/* ------------------------------------------------------------- weight */
test("a cut of leaves is weighed over the plants that stood, and one finished a day later is the same cut", () => {
  const [first, second] = weightSamples([crop({ harvest_part: "잎", initial_count: 20, remaining_count: 17, harvests: [cut("2026-09-09", 0.05), cut("2026-09-08", 0.45, 3), cut("2026-11-10", 0.34)] })]);
  near(first.grams, 25); // 0.5 kg over 20 plants
  near(second.grams, 20); // 0.34 kg over the 17 left
});

test("a rhizome is weighed over the plants dug; a harvest that dug none says nothing", () => {
  const samples = weightSamples([crop({ harvests: [cut("2026-10-01", 0.6, 10), cut("2026-10-20", 0.9, 14)] }), crop({ harvests: [cut("2026-10-01", 0.2, 0)] })]);
  assert.equal(samples.length, 1);
  near(samples[0].grams, 62.5);
});

test("the range is the middle half of what was seen, and with few harvests all of it", () => {
  assert.equal(rangeOf([]), null);
  assert.deepEqual(rangeOf([10]), { low: 10, mid: 10, high: 10 });
  assert.deepEqual(rangeOf([30, 10, 20]), { low: 10, mid: 20, high: 30 });
  assert.deepEqual(rangeOf([10, 20, 30, 40, 1000]), { low: 20, mid: 30, high: 40 });
  assert.equal(quantile([1, 2], 0.5), 1.5);
});

test("the farmer's figure goes first, then two harvests of the farm, then the guide's grades", () => {
  const dug = (kg: number, cultivar = "달마") => crop({ status: "completed", remaining_count: 0, cultivar, harvests: [cut("2026-05-01", kg, 24)] });
  const daruma = { name: "달마", part: "근경" };
  const guide = plantWeight([], daruma)!;
  assert.deepEqual([guide.basis, guide.low, guide.mid, guide.high], ["guide", 40, 57, 80]);
  assert.equal(plantWeight(weightSamples([dug(1.2)]), daruma)!.basis, "guide", "one harvest may be the odd one");
  assert.equal(plantWeight(weightSamples([dug(1.2)]), daruma, { basis: "records" })!.count, 1, "and may still be chosen");
  const two = plantWeight(weightSamples([dug(1.2), dug(1.68, "마즈마")]), daruma)!;
  assert.deepEqual([two.basis, two.scope, two.count, Math.round(two.low), Math.round(two.high)], ["records", "part", 2, 50, 70]);
  const three = plantWeight(weightSamples([dug(1.2), dug(1.44), dug(1.68), dug(4.8, "마즈마")]), daruma)!;
  assert.deepEqual([three.scope, three.count, Math.round(three.mid)], ["cultivar", 3, 60], "three of its own cultivar stand alone");
  assert.deepEqual(plantWeight([], daruma, { grams: 65, basis: "own" }), { low: 65, mid: 65, high: 65, basis: "own", count: 0, scope: null });
});

test("a leaf crop without a harvest on the farm has no figure, because no guide gives one", () => {
  const [r] = forecast([crop({ harvest_part: "잎" })]);
  assert.deepEqual([r.weight, r.kg], [null, null]);
  assert.equal(weightText(null, "잎"), "포기당 무게를 알 수 있는 기록이나 자료가 없습니다.");
});

/* ------------------------------------------------------------- timing */
test("months run by the calendar, and the 31st becomes the last day of a shorter month", () => {
  assert.equal(addMonths("2026-12-24", 18), "2028-06-24");
  assert.equal(addMonths("2026-08-31", 6), "2027-02-28");
});

test("a harvest is dated by the registered day, else by the guide's months for that part", () => {
  const months = guidePeriod({ passages: [
    { for_harvest: false, periods: [{ months_min: 1, months_max: 2 }] },
    { for_harvest: true, periods: [{ months_min: null, months_max: 14 }, { months_min: 18, months_max: 24 }] },
  ] });
  assert.deepEqual(months, { min: 18, max: 24 });
  assert.equal(guidePeriod({ passages: [] }), null);
  const rows = forecast([
    crop({ planned_harvest_from: "2027-05-01", planned_harvest_to: "2027-05-15" }),
    crop({ bed_id: "bed-02", planted_on: "2026-08-20" }),
    crop({ bed_id: "bed-03", planned_harvest_from: "2026-12-01", planned_harvest_to: "2026-12-20" }),
  ], { months: { 근경: months } });
  assert.deepEqual(rows.map((r) => [r.row.bedId, r.when?.basis, r.when?.from, r.month]), [
    ["bed-03", "dates", "2026-12-01", "2026-12"], ["bed-01", "dates", "2027-05-01", "2027-05"], ["bed-02", "guide", "2028-02-20", "2028-02"],
  ]);
  assert.deepEqual(rows.map((r) => canHarvestNow(r, now)), [true, false, false]);
  assert.equal(forecast([crop({ planted_on: "2026-08-20" })])[0].when, null, "without a guide there is no date");
});

test("an overdue harvest is counted this month, not in the month that has passed", () => {
  assert.equal(forecast([crop({ planned_harvest_from: "2026-10-01", planned_harvest_to: "2026-10-11" })])[0].month, "2026-12");
});

test("leaves are dated by the farm's own days between two cuts, and not before a tier was cut twice", () => {
  const twice = crop({ harvest_part: "잎", harvests: [cut("2026-10-01", 0.4), cut("2026-11-10", 0.4)] });
  const once = crop({ harvest_part: "잎", bed_id: "bed-02", harvests: [cut("2026-12-01", 0.4)] });
  assert.equal(cutInterval([once], "잎"), null);
  assert.deepEqual(cutInterval([twice, once], "잎"), { days: 40, count: 1 });
  const rows = forecast([twice, once]);
  assert.deepEqual(rows.map((r) => [r.row.bedId, r.when?.basis, r.when?.from]), [["bed-01", "interval", "2026-12-24"], ["bed-02", "interval", "2027-01-10"]]);
  assert.equal(forecast([once])[0].when, null);
});

/* -------------------------------------------------------------- months */
test("the months run a year ahead and on to the last harvest, with empty months left standing", () => {
  const near = forecastMonths(forecast([crop({ planned_harvest_from: "2027-02-10", planned_harvest_to: "2027-02-20" }), crop({ bed_id: "bed-02", planned_harvest_from: "2027-02-25" })]), now);
  assert.equal(near.length, 12);
  assert.deepEqual([near[0].month, near[0].tiers, near[2].month, near[2].tiers], ["2026-12", 0, "2027-02", 2]);
  assert.equal(aboutKg(near[2].kg.mid), "2.7");
  const far = forecastMonths(forecast([crop({ planned_harvest_from: "2028-05-01" })]), now);
  assert.equal(far.at(-1)!.month, "2028-05");
  assert.equal(forecastMonths(forecast([crop({ planned_harvest_from: "2031-05-01" })]), now).length, 24);
});

test("parts are kept apart, the one with the most plants first", () => {
  assert.deepEqual(partsOf(cropRows(layout, [crop({ harvest_part: "잎", remaining_count: 5 }), crop({ bed_id: "bed-02" }), crop({ bed_id: "bed-03", harvest_part: "뿌리줄기" })], now)), ["근경", "잎"]);
});

/* --------------------------------------------------------------- order */
test("an order is met, tight or short by what light, usual and heavy plants would give", () => {
  const rows = forecast([
    crop({ planned_harvest_from: "2026-12-10" }), crop({ bed_id: "bed-02", planned_harvest_from: "2027-01-05" }), crop({ bed_id: "bed-03", planned_harvest_from: "2027-05-01" }),
  ]); // 0.96, 1.368 and 1.92 kg each
  const ask = (kg: number, by = "2027-01-31") => fillOrder(rows, kg, by);
  assert.deepEqual([ask(1.5).verdict, ask(2.5).verdict, ask(3).verdict], ["enough", "tight", "short"]);
  assert.deepEqual(ask(1).use.map((r) => r.row.bedId), ["bed-01"], "the one waiting longest goes first, and no more than it takes");
  assert.equal(ask(3).ready.length, 2, "a tier that comes later does not count");
  near(ask(3).missing, 3 - 2 * 1.368);
  assert.equal(ask(1, "2026-12-01").ready.length, 0);
  assert.deepEqual([ask(4).later?.from, ask(5).later, ask(1.5).later], ["2027-05-01", null, null], "a later day that what is planted would meet");
});

test("leaves without a date can be cut for an order, and are said to be undated", () => {
  const rows = forecast([crop({ harvest_part: "잎", harvests: [cut("2026-12-01", 0.24)] })]);
  const answer = fillOrder(rows, 0.2, "2026-12-31");
  assert.deepEqual([answer.verdict, answer.undated], ["enough", 1]);
});

test("what is missing is turned into plants, tiers and the time they need", () => {
  const plan = plantingPlan(3, { low: 40, mid: 57, high: 80 }, { perTier: 24, free: 9, months: { min: 18, max: 24 }, now })!;
  assert.deepEqual(plan, { plants: 53, tiers: 3, free: 9, from: "2028-06-24", to: "2028-12-24" });
  assert.equal(plantingPlan(0, { low: 40, mid: 57, high: 80 }, { perTier: 24, free: 9, months: null, now }), null);
  assert.equal(plantingPlan(1, null, { perTier: 24, free: 9, months: null, now }), null);
  assert.equal(usualPlants([crop({}), crop({ initial_count: 20 }), crop({ initial_count: 24 }), crop({ harvest_part: "잎", initial_count: 3 })], "근경"), 24);
  assert.equal(usualPlants([], "근경"), null);
});

/* -------------------------------------------------------------- wording */
test("a weight is said as roughly as it is known, and one number is not written as a range", () => {
  assert.deepEqual([0, 0.004, 0.384, 1, 5.47, 12.4].map(aboutKg), ["0", "0.01", "0.38", "1", "5.5", "12"]);
  assert.equal(kgRange({ low: 0.96, mid: 1.4, high: 1.92 }), "0.96~1.9 kg");
  assert.equal(kgRange({ low: 1.4, mid: 1.4, high: 1.4 }), "1.4 kg");
  assert.equal(gramRange({ low: 14.8, mid: 19, high: 26.9 }), "15~27 g");
  assert.deepEqual([wonText(8400), wonText(960), wonText(1_234_567)], ["8,000원", "960원", "123만 원"]);
  assert.equal(wonRange({ low: 1, mid: 1.5, high: 2 }, 160_000), "16만~32만 원");
  assert.deepEqual([monthText("2026-12", now), monthText("2027-05", now)], ["12월", "2027년 5월"]);
  setLang("en");
  assert.equal(kgRange({ low: 0.96, mid: 1.4, high: 1.92 }), "0.96 to 1.9 kg");
  assert.equal(monthText("2027-05", now), "May 2027");
});

test("the question carries the farm's own figures and no date, so a recorded answer still fits on another day", () => {
  const rows = forecast([crop({ planned_harvest_from: "2026-12-10" }), crop({ bed_id: "bed-02" })]);
  const asked = forecastQuestion("근경", "고추냉이", rows, rows[0].weight);
  assert.match(asked, /고추냉이 근경 48포기의 수확량을 1\.9~3\.8kg으로 셈했습니다/);
  assert.match(asked, /재배 자료의 출하 등급 무게 40~80g/);
  assert.doesNotMatch(asked, /\d{4}|\d+월/);
});

test("what is kept on the device is read back only where it makes sense", () => {
  assert.deepEqual(readChoice(JSON.stringify({ 근경: { grams: 60, price: 200000, basis: "own" }, 잎: { grams: -3, price: "비쌈", basis: "guess" }, 줄: 3 })), { 근경: { basis: "own", grams: 60, price: 200000 }, 잎: {} });
  assert.deepEqual([readChoice(null), readChoice("{"), readChoice("[1]")], [{}, {}, {}]);
});

/* -------------------------------------------------------------- outlook */
const track = (values: number[], step = 12) => values.map((value, i) => ({ time: new Date(now - (values.length - 1 - i) * step * 60_000).toISOString(), value }));
test("a reading on a steady way out of its range says when it gets there", () => {
  const rising = track([17, 17.2, 17.4, 17.6, 17.8, 18, 18.2, 18.4, 18.6, 18.8, 19]); // 1°C an hour
  const o = outlook(rising, 6, 20, 1)!;
  assert.deepEqual([o.bound, o.limit, Math.round(o.hours * 10) / 10], ["upper", 20, 1]);
  assert.equal(aheadText(o.hours), "약 1시간");
  assert.equal(outlook(rising, 6, null, 1), null, "no limit on that side");
  assert.equal(outlook(rising, 6, 30, 1), null, "too far ahead to tell");
  assert.equal(outlook(rising, 6, 18.5, 1), null, "already out, which the alert says");
  assert.equal(outlook(track([...rising.map((p) => 36 - p.value)]), 16, 20, 1)!.bound, "lower");
});

test("a value that stands, wavers, slows down or has too short a record gets no forecast", () => {
  assert.equal(outlook(track(Array(11).fill(18)), 6, 20, 1), null);
  assert.equal(outlook(track([18, 18.6, 18.1, 18.7, 18.2, 18.9, 18.3, 18.8, 18.4, 19, 18.5]), 6, 20, 1), null);
  assert.equal(outlook(track([17, 17.8, 18.4, 18.8, 19.1, 19.3, 19.42, 19.5, 19.54, 19.56, 19.57]), 6, 20, 1), null);
  assert.equal(outlook(track([18, 18.2, 18.4, 18.6]), 6, 20, 1), null);
  assert.deepEqual([aheadText(0.3), aheadText(1.4), aheadText(0.02)], ["약 20분", "약 1시간 반", "약 10분"]);
});

test("a doubted sensor is not believed", () => {
  const values = track([17, 17.2, 17.4, 17.6, 17.8, 18, 18.2, 18.4, 18.6, 18.8, 19]);
  const house = (alerts: object[]) => ({
    metrics: [{ key: "air_temperature_c", label: "재배실 온도", unit: "°C", value: "19", zoneId: "zone-a", quality: "good" }], alerts,
    telemetryByZone: { "zone-a": values.map((p) => ({ time: p.time, temperature: p.value })) },
  }) as never;
  const ranges = [{ metric: "air_temperature_c", lower: 6, upper: 20 }];
  assert.equal(outlooks(house([]), ranges, () => 1).length, 1);
  assert.equal(outlooks(house([{ kind: "sensor_health", status: "new", zoneId: "zone-a" }]), ranges, () => 1).length, 0);
  assert.equal(outlooks(null, ranges, () => 1).length, 0);
});

/* --------------------------------------------------------------- season */
test("the season's work follows the month and the parts grown, and speaks of wasabi only", () => {
  const ids = (at: string, parts: string[]) => { const s = seasonWork(["고추냉이"], parts, Date.parse(at)); return [s.now.map((w) => w.id).join(), s.next && `${s.next.month}:${s.next.work.id}`]; };
  assert.deepEqual(ids("2026-12-24T03:00:00Z", ["근경", "잎"]), ["stalk,frost,unshade", "3:plant"]);
  assert.deepEqual(ids("2026-12-24T03:00:00Z", ["잎"]), ["frost,unshade", "3:plant"]);
  assert.deepEqual(ids("2026-07-01T03:00:00Z", ["근경"]), ["shade,rot", "10:petiole"]);
  assert.deepEqual(seasonWork(["딸기"], ["과실"], now), { now: [], next: null });
  for (const w of SEASON_WORK) assert.match(w.source.quote, /[가-힣]/);
});
