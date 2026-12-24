import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { CropCycle, FarmLayout } from "./farm-spatial";
import { bag, monthStart, monthTicks, nextCell, PLANT_MAX, PLANT_MIN, plants, rackSheet, racksFit, rackX, scheduleAxis, scheduleBar, sprouts, TIER_NAME } from "./farmer/console/crop-geometry.ts";
import { closedCrops, cropCsv, cropRows, cropText, cropTotals, growthShare, harvestAgenda, harvestLog, isSort, periodText, recentDay, scheduleGroups, shortPeriod, slotId, sortRows, spotText, totalKg } from "./farmer/console/crop-rows.ts";
import { labelWidth } from "./farmer/console/plan-geometry.ts";
import { datePlace, dateRoom } from "./farmer/console/schedule-dates.ts";
import { plantScale } from "./farmer/growth-display.ts";
import { setLang } from "./farmer/i18n.ts";

const now = Date.parse("2026-10-09T03:00:00Z"); // noon in Seoul
const layout = {
  beds: Array.from({ length: 18 }, (_, i) => ({
    id: `bed-${String(i + 1).padStart(2, "0")}`, label: `${i + 1}번 베드`, zone_id: i < 9 ? "zone-a" : "zone-b", position: { x: i, y: 0, z: 0 },
    tiers: [1, 2, 3, 4].map((tier) => ({ id: `t${tier}`, tier, label: `${tier}단` })),
  })),
  zones: [{ id: "zone-a", label: "A구역", bed_ids: [] }, { id: "zone-b", label: "B구역", bed_ids: [] }],
} as unknown as FarmLayout;

let serial = 0;
const crop = (over: Partial<CropCycle>): CropCycle => ({
  id: `c${++serial}`, bed_id: "bed-01", tier: 1, crop: "고추냉이", cultivar: "달마", harvest_part: "근경", planted_on: "2026-08-01",
  initial_count: 24, remaining_count: 24, planned_harvest_from: null, planned_harvest_to: null, status: "growing", latest_observation: null, harvests: [], ...over,
});
afterEach(() => setLang("ko"));

/* ---------------------------------------------------------------- rows */
test("only growing crops on a known bed are rows, one per tier, in bed order", () => {
  const rows = cropRows(layout, [
    crop({ bed_id: "bed-10", tier: 2 }), crop({ bed_id: "bed-10", tier: 1 }), crop({ bed_id: "bed-02", tier: 4 }),
    crop({ bed_id: "bed-10", tier: 1, cultivar: "겹친 기록" }), crop({ bed_id: "bed-03", status: "completed" }), crop({ bed_id: "gone" }),
  ], now);
  assert.deepEqual(rows.map((r) => slotId(r.bedId, r.tier)), ["bed-02:4", "bed-10:1", "bed-10:2"]);
  assert.equal(rows[1].name, "달마");
  assert.deepEqual([rows[0].zoneId, rows[0].order], ["zone-a", 1]);
});

test("the count in the head is the farm's own arithmetic", () => {
  const rows = cropRows(layout, [crop({ remaining_count: 17 }), crop({ bed_id: "bed-02", remaining_count: 8 })], now);
  assert.deepEqual(cropTotals(layout, rows), { tiers: 72, planted: 2, plants: 25 });
  assert.deepEqual(cropTotals(layout, []), { tiers: 72, planted: 0, plants: 0 });
});

test("days are counted from midnight in farm time, and a crop without a cultivar goes by its crop", () => {
  const [a, b] = cropRows(layout, [crop({ planted_on: "2026-10-01", cultivar: "" }), crop({ bed_id: "bed-02", planted_on: "not a date" })], now);
  assert.deepEqual([a.days, a.name, b.days], [8, "고추냉이", null]);
});

test("a growth percentage exists only where someone measured one", () => {
  const [a, b] = cropRows(layout, [crop({ latest_observation: { growth_percent: 65, observed_at: "2026-09-01T00:00:00Z" } }), crop({ bed_id: "bed-02" })], now);
  assert.equal(a.measured?.percent, 65);
  assert.equal(b.measured, null);
});

test("a growth bar is as long as the measured share, and never shows the size a seedling is drawn at", () => {
  assert.equal(growthShare({ measured: { percent: 65, at: "2026-09-01T00:00:00Z" } }, plantScale({ fraction: 0.65, basis: "observation", days: 60 })), 0.65);
  const byDate = (fraction: number) => growthShare({ measured: null }, plantScale({ fraction, basis: "schedule", days: 60 }));
  assert.ok(Math.abs((byDate(0.4) ?? 0) - 0.4) < 1e-9);
  assert.deepEqual([byDate(0), byDate(1), growthShare({ measured: null }, undefined)], [0, 1, null]);
});

test("what to harvest is split into this week, the next thirty days and all that comes after", () => {
  const rows = cropRows(layout, [
    crop({ bed_id: "bed-01", planned_harvest_from: "2026-12-20", planned_harvest_to: "2026-12-28" }),
    crop({ bed_id: "bed-02", planned_harvest_from: "2026-10-30", planned_harvest_to: "2026-11-03" }),
    crop({ bed_id: "bed-03", planned_harvest_from: "2026-10-15", planned_harvest_to: "2026-10-20" }),
    crop({ bed_id: "bed-04", planned_harvest_from: "2026-09-26", planned_harvest_to: "2026-10-06" }),
    crop({ bed_id: "bed-05", planned_harvest_from: "2026-10-05", planned_harvest_to: "2026-10-12" }),
    crop({ bed_id: "bed-06" }),
    crop({ bed_id: "bed-07", planned_harvest_from: "2026-11-30", planned_harvest_to: "2026-12-04" }),
  ], now);
  const agenda = harvestAgenda(rows);
  assert.deepEqual(agenda.week.map((r) => r.bedId), ["bed-04", "bed-05", "bed-03"]);
  assert.deepEqual(agenda.month.map((r) => r.bedId), ["bed-02"]);
  assert.deepEqual(agenda.after.map((r) => r.bedId), ["bed-07", "bed-01"]);
  assert.equal(agenda.undated, 1);
  assert.equal(agenda.week.length + agenda.month.length + agenda.after.length + agenda.undated, rows.length);
});

test("the schedule runs overdue, in window, coming, then without a date, and leaves empty groups out", () => {
  const rows = cropRows(layout, [
    crop({ bed_id: "bed-06" }), crop({ bed_id: "bed-02", planned_harvest_from: "2026-10-30" }), crop({ bed_id: "bed-01", planned_harvest_from: "2026-10-12" }),
    crop({ bed_id: "bed-04", planned_harvest_from: "2026-09-26", planned_harvest_to: "2026-10-06" }),
  ], now);
  assert.deepEqual(scheduleGroups(rows).map((g) => [g.phase, g.rows.map((r) => r.bedId)]), [["past", ["bed-04"]], ["before", ["bed-01", "bed-02"]], ["none", ["bed-06"]]]);
});

test("harvest records keep their corrected weights, latest first, and add up to the gram", () => {
  const cycles = [
    crop({ id: "a", harvests: [{ weight_kg: 0.45, removed_count: 3, harvested_at: "2026-09-20T01:00:00Z" }, { weight_kg: 0.001, removed_count: 0, harvested_at: "2026-10-01T01:00:00Z" }] }),
    crop({ id: "b", bed_id: "bed-17", status: "completed", harvests: [{ weight_kg: 0.12, removed_count: 0, harvested_at: "2026-09-25T01:00:00Z", corrects: "event-1" } as CropCycle["harvests"][number]] }),
  ];
  const log = harvestLog(layout, cycles);
  assert.deepEqual(log.map((e) => e.kg), [0.001, 0.12, 0.45]);
  assert.deepEqual(log.map((e) => e.corrected), [false, true, false]);
  assert.equal(totalKg(log), 0.571);
  assert.equal(log[1].bed, "17번 베드");
});

test("an ended crop carries its closing date and its reason in plain words", () => {
  const ended = closedCrops(layout, [
    crop({ id: "a", status: "completed", remaining_count: 0, events: [{ id: "1", kind: "planting", occurred_at: "2026-08-01T00:00:00Z" }, { id: "2", kind: "closure", reason: "discarded", occurred_at: "2026-09-01T00:00:00Z" }] }),
    crop({ id: "b", status: "completed", remaining_count: 0, harvests: [{ weight_kg: 1.2, removed_count: 24, harvested_at: "2026-09-10T00:00:00Z" }] }),
    crop({ id: "c" }),
  ]);
  assert.deepEqual(ended.map((c) => [c.id, c.reason]), [["b", "남은 포기 없음"], ["a", "폐기"]]);
  assert.equal(ended[0].endedAt, "2026-09-10T00:00:00Z");
});

test("a column sorts both ways and keeps rows without a value at the end", () => {
  const rows = cropRows(layout, [
    crop({ bed_id: "bed-01", planned_harvest_from: "2027-01-01" }), crop({ bed_id: "bed-02" }), crop({ bed_id: "bed-03", planned_harvest_from: "2026-11-01" }),
  ], now);
  assert.deepEqual(sortRows(rows, "harvest").map((r) => r.bedId), ["bed-03", "bed-01", "bed-02"]);
  assert.deepEqual(sortRows(rows, "harvest", true).map((r) => r.bedId), ["bed-01", "bed-03", "bed-02"]);
  assert.deepEqual(sortRows(rows, "bed", true).map((r) => r.bedId), ["bed-03", "bed-02", "bed-01"]);
  assert.deepEqual([isSort("harvest"), isSort("password"), isSort(undefined)], [true, false, false]);
});

test("words follow the language", () => {
  const [row] = cropRows(layout, [crop({ bed_id: "bed-10", planned_harvest_from: "2026-12-28", planned_harvest_to: "2027-01-05" })], now);
  assert.deepEqual([spotText(row), cropText(row), periodText(row.from, row.to)], ["10번 1단", "달마 24포기", "2026.12.28~2027.01.05"]);
  assert.equal(periodText("2026-12-09", "2026-12-19"), "2026.12.09~12.19");
  assert.equal(periodText("2026-12-09", null), "2026.12.09");
  assert.deepEqual([shortPeriod("2026-12-09", "2026-12-19", now), shortPeriod("2026-12-28", "2027-01-05", now), shortPeriod("2027-02-22", "2027-03-04", now)], ["12.09~12.19", "12.28~2027.01.05", "2027.02.22~03.04"]);
  assert.deepEqual([recentDay("2026-10-08T20:00:00Z", now), recentDay("2025-11-30T00:00:00Z", now)], ["10.09", "2025.11.30"]);
  setLang("en");
  assert.deepEqual([spotText(row), cropText(row), cropText({ name: "달마", remaining: 1 })], ["Bed 10, tier 1", "Daruma, 24 plants", "Daruma, 1 plant"]);
});

test("the file has one line per crop, quotes what needs it and never starts a cell with a formula", () => {
  const cycles = [crop({ cultivar: '=SUM(A1), "달마"' }), crop({ id: "z", bed_id: "bed-02", status: "completed", remaining_count: 0 })];
  const text = cropCsv(cropRows(layout, cycles, now), closedCrops(layout, cycles));
  const lines = text.split("\r\n");
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^베드,단,품종,부위,정식일/);
  assert.match(lines[1], /^1번 베드,1,"'=SUM\(A1\), ""달마""",근경,2026-08-01,69,24,24,,,,,수확 예정일 없음,0,$/);
  assert.match(lines[2], /끝남, 남은 포기 없음/);
});

/* --------------------------------------------------------------- racks */
test("the racks fill their box and keep every tier tall enough for two lines and the plants", () => {
  // 1440x900, 1024x768, 1366x768, 1280x720 and 1920x1080, each with the console's bar, the head and two zones.
  for (const [w, h] of [[1100, 347], [988, 288], [1026, 288], [1244, 264], [1580, 434]]) {
    const s = rackSheet(w, h, 9, 4);
    assert.ok(racksFit(w, 9));
    assert.equal(s.w, w);
    assert.ok(s.h <= h, `${w}x${h}: ${s.h}`);
    assert.ok(s.plantH >= PLANT_MIN, `${w}x${h}: plants ${s.plantH}`);
    assert.ok(rackX(s, 0) >= TIER_NAME && rackX(s, 8) + s.rackW <= w, `${w}x${h}`);
    // Neighbouring racks never touch.
    assert.ok(rackX(s, 1) - (rackX(s, 0) + s.rackW) >= 7);
  }
});

test("on a wall screen the tiers and the plants stop growing", () => {
  const s = rackSheet(2220, 613, 9, 4);
  assert.ok(s.tierH < 613 / 4 && s.h < 613);
  assert.equal(s.plantH, PLANT_MAX);
  // A nearly empty farm on a small screen must not divide by nothing either.
  assert.ok(rackSheet(1100, 347, 0, 0).h > 0);
});

test("a box too narrow for its racks grows instead of squeezing the words", () => {
  const s = rackSheet(500, 330, 9, 4);
  assert.equal(racksFit(500, 9), false);
  assert.ok(s.w > 500);
  assert.ok(s.rackW >= 84);
});

test("a tier shows as many plants as are left, inside its rack and under its words", () => {
  for (const n of [1, 4, 17, 24, 60]) {
    const p = plants(n, 100, 96, 200, 24);
    assert.equal(p.at.length, n);
    assert.ok(p.at.every((x) => x > 100 && x < 196));
    // Every command in a leaf takes x and y in pairs, so the heights are every second number.
    const ys = (p.leaves.match(/-?[\d.]+/g) ?? []).map(Number).filter((_, i) => i % 2 === 1);
    assert.ok(Math.min(...ys) >= 200 - 24 - 1, `${n}: ${Math.min(...ys)}`);
  }
  assert.deepEqual(plants(0, 0, 96, 200, 24), { stems: "", leaves: "", at: [] });
});

test("plants without a basis for their size are counted, one short stem each", () => {
  for (const n of [0, 1, 8, 24]) {
    const d = sprouts(plants(n, 100, 96, 200, PLANT_MIN).at, 200);
    assert.equal(d.split("M").length - 1, n);
    assert.ok([...d.matchAll(/ 200v(-?\d+)/g)].every((m) => Number(m[1]) === -PLANT_MIN));
  }
});

test("a bag is one closed outline of the asked size", () => {
  const d = bag(10, 20, 90, 9);
  assert.ok(d.startsWith("M") && d.endsWith("Z"));
  assert.doesNotMatch(d, /NaN/);
});

test("arrow keys walk the shown rows and step past a zone's last row into the next zone", () => {
  const zones = [[["a1:2", "a2:2", "a3:2"], ["a1:1", "a2:1", "a3:1"]], [["b1:2", "b2:2"], ["b1:1", "b2:1"]]];
  const go = (from: string, ...keys: string[]) => keys.reduce<string | null>((at, key) => (at === null ? null : nextCell(zones, at, key)), from);
  assert.equal(go("a1:2", "ArrowRight"), "a2:2");
  assert.equal(go("a1:2", "ArrowDown"), "a1:1");
  assert.equal(go("a3:1", "ArrowDown"), "b2:2", "a shorter row takes its last cell");
  assert.equal(go("b1:2", "ArrowUp"), "a1:1");
  assert.equal(go("a2:2", "End"), "a3:2");
  assert.equal(go("a3:2", "Home"), "a1:2");
  for (const [from, key] of [["a1:2", "ArrowLeft"], ["a1:2", "ArrowUp"], ["a3:2", "ArrowRight"], ["b1:1", "ArrowDown"], ["zz", "ArrowDown"], ["a1:2", "Enter"]]) assert.equal(go(from, key), null, `${from} ${key}`);
});

/* ------------------------------------------------------------ schedule */
const iso = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(0, 10);
const rowsOf = (cycles: CropCycle[]) => cropRows(layout, cycles, now);

test("months start at midnight in farm time", () => {
  assert.equal(new Date(monthStart(now)).toISOString(), "2026-09-30T15:00:00.000Z");
  assert.equal(iso(monthStart(now, 3)), "2027-01-01");
  assert.equal(iso(monthStart(now, -10)), "2025-12-01");
});

test("an old planting does not stretch the axis; a recent one and a late harvest do", () => {
  const old = scheduleAxis(rowsOf([crop({ planted_on: "2025-03-15" })]), now);
  assert.deepEqual([iso(old.t0), iso(old.t1)], ["2026-08-01", "2027-06-01"]);
  const recent = scheduleAxis(rowsOf([crop({ planted_on: "2026-05-20", planned_harvest_from: "2027-07-10", planned_harvest_to: "2027-07-20" })]), now);
  assert.deepEqual([iso(recent.t0), iso(recent.t1)], ["2026-05-01", "2027-08-01"]);
  // A date years away is a typing slip more often than a plan: it must not flatten the rest.
  assert.equal(iso(scheduleAxis(rowsOf([crop({ planned_harvest_from: "2036-01-01" })]), now).t1), "2028-05-01");
});

test("a bar is cut only when the planting lies before the axis, and a late crop carries its overdue days", () => {
  const [old, late] = rowsOf([crop({ planted_on: "2025-03-15" }), crop({ bed_id: "bed-02", planted_on: "2026-08-10", planned_harvest_from: "2026-09-26", planned_harvest_to: "2026-10-06" })]);
  const axis = scheduleAxis([old, late], now);
  const a = scheduleBar(old, axis, now), b = scheduleBar(late, axis, now);
  assert.deepEqual([a.grown?.from, a.grown?.cut, a.window, a.late], [0, true, null, null]);
  assert.equal(b.grown?.cut, false);
  assert.ok(b.window && b.late && b.window.from < b.window.to && b.window.to === b.late.from && b.late.to === b.grown?.to);
});

test("a window that is still open or still to come has no overdue days", () => {
  const [open, coming] = rowsOf([crop({ planned_harvest_from: "2026-10-05", planned_harvest_to: "2026-10-12" }), crop({ bed_id: "bed-02", planned_harvest_from: "2027-02-01", planned_harvest_to: "2027-02-10" })]);
  const axis = scheduleAxis([open, coming], now);
  const a = scheduleBar(open, axis, now), b = scheduleBar(coming, axis, now);
  assert.equal(a.late, null);
  assert.ok(a.window && a.grown && a.window.from < a.grown.to && a.window.to > a.grown.to);
  assert.ok(b.window && b.grown && b.window.from > b.grown.to);
});

test("a harvest's dates stand whole beside their window, and drop the year before they are cut", () => {
  const when = "2027.02.23 to 03.05", room = dateRoom(when);
  assert.ok(room > 127.7, "as wide as the browser draws it, not the 122.7 of a plain word");
  const place = (grown: number, from: number, end: number, width: number) => datePlace(when, { grown, from, end, width });
  assert.deepEqual(place(60, 140, 150, 300), { text: when, x: 159, anchor: "start" });
  // Without room after the window the dates go before it, and only where the bar leaves them that much.
  assert.deepEqual(place(20, 200, 210, 276), { text: when, x: 192, anchor: "end" });
  assert.deepEqual(place(100, 178, 190, 296), { text: "02.23 to 03.05", x: 199, anchor: "start" });
  for (let from = 0; from <= 260; from += 5) for (const width of [200, 240, 276, 320]) for (const grown of [0, 60, 120]) {
    if (from + 10 > width) continue;
    const at = place(grown, from, from + 10, width), left = at.anchor === "start" ? at.x : at.x - dateRoom(at.text);
    assert.ok(left >= 0 && left + dateRoom(at.text) <= width + 0.01, `${from} in ${width}: ${at.text} from ${left}`);
  }
});

test("month labels are thinned to fit and January says the year", () => {
  const axis = scheduleAxis(rowsOf([crop({})]), now);
  const wide = monthTicks(axis, 900), tight = monthTicks(axis, 260);
  assert.deepEqual(wide.map((t) => t.label), ["8월", "9월", "10월", "11월", "12월", "2027년", "2월", "3월", "4월", "5월"]);
  assert.ok(tight.length < wide.length && tight.some((t) => t.label === "2027년"));
  // Whatever the width, a label ends before the next month's line; the year is the longest of them.
  for (let w = 240; w <= 1900; w += 7) {
    const ticks = monthTicks(axis, w);
    for (let i = 1; i < ticks.length; i++) assert.ok((ticks[i].at - ticks[i - 1].at) * w >= labelWidth(ticks[i - 1].label, 13) + 6, `${w}px: ${ticks[i - 1].label}`);
  }
});
