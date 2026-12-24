import assert from "node:assert/strict";
import { test } from "node:test";
import type { CropCycle, FarmLayout } from "./farm-spatial.ts";
import type { LogRow } from "./farmer/console/log-rows.ts";
import type { WallList } from "./farmer/console/wall-state.ts";
import { ago, apart, changesToday, clockText, dateText, doubtSince, harvestToday, linesOf, openEvents, receive, receptionState, secondStamp, shareRows, standing, stoodStill, valuesOf, wallPlanGeometry, wallShape, wallSpot, zoneCorners } from "./farmer/console/wall-state.ts";
import { setLang } from "./farmer/i18n.ts";

const now = Date.parse("2026-10-09T03:00:00Z"); // noon in Seoul
const iso = (ms: number) => new Date(now + ms).toISOString();

test("a unit is the same share of every 16:9 wall, and an odd window still gets a layout", () => {
  assert.deepEqual(wallShape(1920, 1080), { shape: "wide", u: 19.2 });
  assert.deepEqual(wallShape(3840, 2160), { shape: "wide", u: 38.4 });
  assert.equal(wallShape(1366, 768).shape, "wide");
  assert.ok(Math.abs(wallShape(1366, 768).u - 768 / 56.25) < 0.01);
  // A very wide display is measured by its height, a taller one by its width.
  assert.equal(wallShape(2560, 1080).u, 19.2);
  assert.equal(wallShape(1440, 900).u, 14.4);
  assert.equal(wallShape(1080, 1920).shape, "tall");
  assert.equal(wallShape(1024, 768).shape, "wide");
  // Where a unit is too small for the smallest letter, the page scrolls instead of squeezing.
  assert.deepEqual([wallShape(390, 844), wallShape(1200, 400), wallShape(900, 600)].map((s) => s.shape), ["small", "small", "small"]);
});

test("the clock and the date are the farm's, and midnight is 00", () => {
  assert.deepEqual(clockText(now), { time: "12:00", seconds: "00" });
  assert.deepEqual(clockText(Date.parse("2026-10-08T15:00:07Z")), { time: "00:00", seconds: "07" });
  assert.equal(dateText(now), "10월 9일 금요일");
  assert.equal(secondStamp(iso(-5000), now), "11:59:55");
  assert.equal(secondStamp(iso(-24 * 3600_000), now), "10.08 12:00:00");
  assert.equal(secondStamp(null, now), "-");
});

test("elapsed time is said in one unit, rounded down", () => {
  assert.deepEqual([ago(35_400), ago(3 * 60_000 + 59_000), ago(2 * 3600_000), ago(3 * 86_400_000)], ["35초 전", "3분 전", "2시간 전", "3일 전"]);
  assert.deepEqual([standing(iso(-11.4 * 86_400_000), now), standing(iso(-5.5 * 3600_000), now), standing(iso(-4 * 60_000), now), standing(iso(20_000), now), standing(null, now)], ["11일째", "5시간째", "4분째", "방금", ""]);
  // From 10:00:38 to a clock at 12:00 the two printed times are two hours apart, whatever the seconds say.
  assert.deepEqual([standing(iso(-7200_000 + 38_000), now), standing(iso(-22_000), now)], ["2시간째", "1분째"]);
});

test("reception is judged by arrival on this screen, not by the two clocks agreeing", () => {
  // The server's clock runs 40 seconds behind; every new reading still arrives on time.
  let r = receive(null, iso(-40_000), "a", now);
  r = receive(r, iso(-38_000), "a", now + 2000);
  assert.equal(r.seenAt, now + 2000);
  const on = { connected: true, connecting: false }, off = { connected: false, connecting: false };
  assert.equal(receptionState(r, on, 10, now + 4000), "ok");
  // Nothing newer for longer than the farm allows.
  assert.equal(receptionState(receive(r, iso(-38_000), "a", now + 14_000), on, 10, now + 14_000), "late");
  assert.equal(receptionState(r, off, 10, now + 4000), "lost");
});

test("before the first reply nothing is lost, and after a failed one nothing is on its way", () => {
  assert.equal(receptionState(null, { connected: false, connecting: true }, 10, now), "waiting");
  assert.equal(receptionState(null, { connected: false, connecting: false }, 10, now), "lost");
  // Reached, but the farm has no readings to send.
  assert.equal(receptionState(null, { connected: true, connecting: false }, 10, now), "none");
  assert.equal(receptionState(receive(null, null, "", now), { connected: true, connecting: false }, 10, now), "none");
});

test("a reading that was old when the screen opened is late at once", () => {
  assert.equal(receptionState(receive(null, iso(-300_000), "a", now), { connected: true, connecting: false }, 10, now), "late");
});

test("values that do not move are said to stand still, from the last change on", () => {
  const values = valuesOf([{ zoneId: "zone-a", key: "co2_ppm", value: "560" }]);
  let r = receive(null, iso(0), values, now);
  for (let s = 2; s <= 70; s += 2) r = receive(r, iso(s * 1000), values, now + s * 1000);
  assert.equal(stoodStill(r, now + 30_000), null);
  assert.equal(stoodStill(r, now + 70_000), now);
  r = receive(r, iso(72_000), valuesOf([{ zoneId: "zone-a", key: "co2_ppm", value: "561" }]), now + 72_000);
  assert.equal(stoodStill(r, now + 80_000), null);
  assert.equal(r.stillSince, now + 72_000);
});

test("a doubtful reading is dated by its own alert, not by another sensor's", () => {
  const alert = (id: string, zoneId: string | null, occurredAt: string | null, over = {}) => ({ id, kind: "sensor_health" as const, status: "new" as const, zoneId, occurredAt, ...over }) as Parameters<typeof doubtSince>[0][number];
  const alerts = [
    alert("zone-a:air_temperature_c:quality", "zone-a", iso(-9e6)), alert("occurrence-1", "zone-a", iso(-9e7)), alert("zone-a:relative_humidity_pct:quality", "zone-a", iso(-3e6)),
    alert("zone-a:relative_humidity_pct:old", "zone-a", iso(-9e9), { status: "resolved" }), alert("zone-b:air_temperature_c:quality", "zone-b", iso(-9e8)),
  ];
  assert.equal(doubtSince(alerts, "air_temperature_c", "zone-a"), iso(-9e7));
  assert.equal(doubtSince(alerts, "relative_humidity_pct", "zone-a"), iso(-3e6));
  // In doubt by its quality mark alone: no alert says since when.
  assert.equal(doubtSince(alerts, "co2_ppm", "zone-a"), null);
});

const row = (over: Partial<LogRow>): LogRow => ({ id: "r", at: iso(0), kind: "alert", where: "A구역", text: "", result: "", tone: "plain", ...over });
test("open events are listed urgent first and oldest first, and closed ones are left out", () => {
  const list = openEvents([
    row({ id: "warm", open: true, tone: "attention", at: iso(-9e6) }), row({ id: "done", at: iso(-1e6) }), row({ id: "new", open: true, tone: "danger", at: iso(-1e6) }),
    row({ id: "old", open: true, tone: "danger", at: iso(-9e8) }), row({ id: "change", kind: "control", open: true }),
  ]);
  assert.deepEqual(list.map((e) => e.id), ["old", "new", "warm"]);
});

test("today is the farm's day", () => {
  const events = [row({ id: "noon", kind: "control" }), row({ id: "dawn", kind: "control", at: "2026-10-08T15:01:00Z" }), row({ id: "last night", kind: "control", at: "2026-10-08T14:59:00Z" }), row({ id: "alert" })];
  assert.deepEqual(changesToday(events, now).map((e) => e.id), ["noon", "dawn"]);
});

const cycle = (id: string, from: string | null, to: string | null, harvests: unknown[] = [], status = "growing") =>
  ({ id, bed_id: "bed-01", tier: 1, crop: "고추냉이", cultivar: "", status, planned_harvest_from: from, planned_harvest_to: to, harvests }) as unknown as CropCycle;
test("harvest lists what is due and adds up what was cut today", () => {
  const cut = { harvested_at: "2026-10-09T01:00:00Z", weight_kg: 0.45, removed_count: 3 };
  const h = harvestToday([
    cycle("later", "2026-10-20", "2026-10-25"), cycle("last-day", "2026-10-01", "2026-10-09"), cycle("late", "2026-09-26", "2026-10-06", [cut, { ...cut, harvested_at: "2026-10-08T01:00:00Z" }]),
    cycle("ended", "2026-09-01", "2026-09-02", [{ ...cut, weight_kg: 0.1 }], "completed"),
  ], now);
  assert.deepEqual(h.due.map((d) => [d.cycle.id, d.state.short]), [["late", "3일 지남"], ["last-day", "오늘까지"]]);
  assert.deepEqual([h.kg, h.plants, h.times], [0.55, 6, 2]);
});

const list = (n: number, over: Partial<WallList> = {}): WallList => ({ rows: Array.from({ length: n }, () => 5), head: 3, rest: 2, least: 1, most: 9, ...over });
test("every list keeps a row before any list gets a second", () => {
  assert.deepEqual(shareRows(60, [list(3), list(1), list(2)]), [3, 1, 2]);
  // 3+5+5+2 for the first, 3+5+2 for the second, 3+5+2 for the third.
  assert.deepEqual(shareRows(35, [list(3), list(4), list(4)]), [2, 1, 1]);
  assert.deepEqual(shareRows(60, [list(9, { most: 3 }), list(0)]), [3, 0]);
});

test("the line that says a list is empty comes after every row that has something to say", () => {
  const nothing = list(1, { idle: true });
  // Heads 6 and three rows 15 leave no room for the empty list's own line until the column has 5 more.
  assert.deepEqual(shareRows(24, [nothing, list(3)]), [0, 3]);
  assert.deepEqual(shareRows(26, [nothing, list(3)]), [1, 3]);
});

test("a title takes as many lines as its words need, and a word is never broken", () => {
  assert.equal(linesOf("", 1.7, 20), 1);
  assert.equal(linesOf("A구역 통로 막힘 확인", 1.7, 40), 1);
  const words = "A구역 재배실 온도 센서 이상 의심".split(" "), text = words.join(" ");
  // The narrower the column the more lines, up to a word a line.
  const lines = [40, 20, 14, 9, 6, 1].map((width) => linesOf(text, 2, width));
  assert.deepEqual([...lines].sort((a, b) => a - b), lines);
  assert.deepEqual([lines[0], lines.at(-1)], [1, words.length]);
  // The same words in larger letters need no fewer lines.
  assert.ok(linesOf(text, 2.4, 20) >= linesOf(text, 1.7, 20));
});

test("the rows given never take more than the column, and the last lists give way first", () => {
  const lists = [list(3, { least: 3 }), list(4), list(5), list(2)];
  for (let room = 12; room < 90; room += 1) {
    const n = shareRows(room, lists);
    const used = lists.reduce((sum, l, i) => sum + l.head + n[i] * 5 + (n[i] > 0 && n[i] < l.rows.length ? l.rest : 0), 0);
    assert.ok(used <= room || n.every((v) => v === 0), `${room}: ${n} takes ${used}`);
  }
  // Four heads take 12 and the first list's rows 15; a row of the second with its remainder takes 7 more.
  assert.deepEqual([shareRows(34, lists), shareRows(33, lists), shareRows(27, lists), shareRows(26, lists)], [[3, 1, 0, 0], [3, 0, 0, 0], [3, 0, 0, 0], [2, 0, 0, 0]]);
});

const layout = {
  zones: [{ id: "zone-a", label: "A구역" }, { id: "zone-b", label: "B구역" }],
  beds: Array.from({ length: 6 }, (_, i) => ({ id: `bed-${i + 1}`, zone_id: i === 0 || i === 1 || i === 3 ? "zone-a" : "zone-b", position: { x: i % 3, y: 0, z: Math.floor(i / 3) } })),
} as unknown as FarmLayout;
test("a zone's plate hangs over its first bed", () => {
  assert.deepEqual([...zoneCorners(layout)], [["zone-a", { col: 0, row: 0 }], ["zone-b", { col: 2, row: 0 }]]);
});

test("the plan fills its box and the racks stay inside their cells", () => {
  const g = wallPlanGeometry(1300, 470, 19.2, 6, 3);
  assert.ok(g.house.x + g.cellW * 6 <= 1300 && g.house.y + g.cellH * 3 <= 470);
  assert.ok(g.aisle + g.rackH < g.cellH && g.rackW < g.cellW && g.numW < g.rackW * 0.55);
  assert.deepEqual([g.stacked, g.headH, g.tierH * 4], [false, 0, g.rackH]);
  // The walls stand on the page's margin at both sides, and a camera outside the lower wall has room.
  const u = 19.2, edged = wallPlanGeometry(1300, 470, u, 6, 3, 1, 0, 2.5);
  assert.deepEqual([edged.house.x, edged.house.x + edged.house.w], [48, 1300 - 48]);
  assert.ok(470 - (edged.house.y + edged.house.h) >= u * 1.5);
});

test("the number's column grows with the longest harvest tag, but leaves the tiers close to half the rack", () => {
  // A short browser window: wide racks for the size of the letters.
  const width = (tag?: number) => wallPlanGeometry(1038, 253, 11.1, 6, 3, 1, tag).numW, { rackW } = wallPlanGeometry(1038, 253, 11.1, 6, 3);
  assert.equal(width(0), width());
  assert.ok(width(0) < rackW / 2);
  assert.equal(width(width(0) - 1), width(0));
  assert.equal(width(rackW * 0.52), rackW * 0.52);
  assert.equal(width(rackW), rackW * 0.54);
});

test("where the cells are taller than wide the number stands over the tiers, with a second line when a tag needs one", () => {
  const one = wallPlanGeometry(390, 560, 13, 6, 3), two = wallPlanGeometry(390, 560, 13, 6, 3, 2);
  assert.deepEqual([one.stacked, one.numW, two.numW], [true, 0, 0]);
  assert.ok(two.headH > one.headH && two.headH <= two.rackH / 2);
  assert.ok(Math.abs(two.headH + two.tierH * 4 - two.rackH) < 1e-6);
  assert.ok(one.rackW < one.cellW && one.rackW > one.cellW * 0.85);
});

test("a place without a mark of its own is said at its zone, and marks never cover each other", () => {
  const spots = new Map([["zone:zone-a", { x: 10, y: 10 }], ["bed:bed-3", { x: 90, y: 10 }], ["camera:cam-1", { x: 50, y: 50 }]]);
  assert.deepEqual(wallSpot({ kind: "device", zoneId: "zone-a", deviceKey: "zone-a:heater" }, spots), { x: 10, y: 10 });
  assert.deepEqual(wallSpot({ kind: "camera", zoneId: "zone-a", cameraId: "cam-1", bedId: null }, spots), { x: 50, y: 50 });
  assert.deepEqual(wallSpot({ kind: "camera", zoneId: "zone-a", cameraId: "cam-9", bedId: "bed-3" }, spots), { x: 90, y: 10 });
  assert.equal(wallSpot({ kind: "zone", zoneId: "zone-z" }, spots), null);
  assert.deepEqual(apart([{ x: 10, y: 10 }, { x: 10, y: 10 }, { x: 12, y: 10 }, { x: 10, y: 60 }], 20).map((m) => m.x), [10, 30, 52, 10]);
  // Marks that only touch leave no gap between them, whatever the sums of fractions round to.
  const size = 38.4 * 1.9, side = apart(Array.from({ length: 5 }, () => ({ x: 0.1, y: 7 })), size).map((m) => m.x);
  side.forEach((x, i) => assert.ok(Math.abs(x - (0.1 + size * i)) < 0.1, `mark ${i} at ${x}`));
  // Near the right edge the next one goes to the left instead of off the wall, and even a first one is kept on it.
  assert.deepEqual(apart([{ x: 70, y: 10 }, { x: 70, y: 10 }, { x: 70, y: 10 }], 20, 95).map((m) => m.x), [70, 50, 30]);
  assert.deepEqual(apart([{ x: 99, y: 10 }, { x: 99, y: 40 }], 20, 100).map((m) => m.x), [90, 90]);
});

test("the wall speaks both languages", () => {
  setLang("en");
  try {
    assert.equal(dateText(now), "Friday 9 October");
    assert.deepEqual([ago(35_000), standing(iso(-86_400_000), now)], ["35 s ago", "1 day"]);
  } finally { setLang("ko"); }
});
