import assert from "node:assert/strict";
import { test } from "node:test";
import { alertSpans, askedOn, clusters, eventLanes, happenings, machineRuns, notesFor, noteText, stack } from "./farmer/console/climate-events.ts";
import {
  airState, axisEnd, climateCsv, climateTracks, coveredText, csvMissing, csvName, cut, durationText, firstChoice, fromTo, movement, offeredHours, onlyZone, pastOf, pastWords, plotHeight, rangeText, readAddress, recordEnds, tableRows, timeOutside, toggleKey, writeAddress,
} from "./farmer/console/climate-model.ts";
import { incidents } from "./farmer/console/incidents.ts";
import { logRows } from "./farmer/console/log-rows.ts";
import { ALL_READ } from "./farmer/console/record-state.ts";
import { domain, spacingOf, ticks } from "./farmer/console/readings.ts";
import { samePh } from "./farmer/console/climate-model.ts";
import { setLang } from "./farmer/i18n.ts";

const MIN = 60_000, HOUR = 60 * MIN;
const START = Date.UTC(2026, 9, 9, 2, 0); // 11:00 in Seoul
const iso = (min: number) => new Date(START + min * MIN).toISOString();
const samples = (values: number[], step = 10) => values.map((value, i) => ({ time: iso(i * step), value }));

/** A house of two zones, each point carrying what the test sets. */
function house({ a = {}, b = {}, metrics = [], alerts = [], count = 7 }: { a?: Record<string, number[]>; b?: Record<string, number[]>; metrics?: object[]; alerts?: object[]; count?: number } = {}) {
  const base: Record<string, number> = { temperature: 18, humidity: 72, co2: 560, ec: 2.05, rootZoneTemperature: 16, substrateMoisture: 59, irrigationFlow: 0, irrigationPressure: 0.2, ppfd: 430, supplyPh: 6.2, drainEc: 2.3 };
  const points = (over: Record<string, number[]>) => Array.from({ length: count }, (_, i) => ({ time: iso(i * 10), ...base, ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, v[i] ?? base[k]])) }));
  const metric = (key: string, label: string, unit: string, value: string, zoneId: string, over = {}) => ({ key, label, unit, value, zoneId, quality: "good", status: "normal", ...over });
  const rows = ["zone-a", "zone-b"].flatMap((z) => [
    metric("air_temperature_c", "재배실 온도", "°C", "18", z), metric("relative_humidity_pct", "상대 습도", "%", "72", z), metric("root_zone_temperature_c", "근권 온도", "°C", "16", z),
    metric("supply_ec_ds_m", "공급 EC", "dS/m", "2.05", z), metric("tank_level_pct", "양액 탱크", "%", "78", z),
  ]);
  for (const m of metrics as { key: string; zoneId: string }[]) { const i = rows.findIndex((r) => r.key === m.key && r.zoneId === m.zoneId); if (i >= 0) rows[i] = { ...rows[i], ...m }; else rows.push({ ...metric("", "", "", "", ""), ...m }); }
  return { generatedAt: iso(70), metrics: rows, alerts, telemetryByZone: { "zone-a": points(a), "zone-b": points(b) }, actuators: [] } as never;
}
const ranges = [{ metric: "air_temperature_c", lower: 6, upper: 20, unit: "°C" }, { metric: "relative_humidity_pct", lower: 55, upper: 78, unit: "%" }] as never[];
const zones = ["zone-a", "zone-b"];
const doubt = [{ kind: "sensor_health", status: "new", zoneId: "zone-a" }];

test("dryness and dew point follow the Magnus formula", () => {
  const s = airState(17.9992, 71.9992)!;
  assert.equal(s.vpd.toFixed(2), "0.58");
  assert.equal(s.dew.toFixed(1), "12.9");
  assert.equal(s.gap.toFixed(1), "5.1");
  assert.equal(airState(20, 100)!.vpd, 0);
  assert.ok(Math.abs(airState(20, 100)!.gap) < 1e-9);
  assert.equal(airState(18, 0), null);
  assert.equal(airState(NaN, 60), null);
});

test("nothing is worked out from a sensor in doubt", () => {
  const list = climateTracks(house({ alerts: doubt, metrics: [{ key: "air_temperature_c", zoneId: "zone-a", value: "65", quality: "bad" }] }), ranges, zones, true);
  const air = list.find((t) => t.key === "air_temperature_c")!, vpd = list.find((t) => t.key === "vpd_kpa")!;
  assert.deepEqual([air.zones[0].state, air.zones[0].text, air.zones[0].samples.length], ["suspect", "65.0", 0]);
  assert.deepEqual([vpd.zones[0].state, vpd.zones[0].value, vpd.zones[0].samples.length], ["held", null, 0]);
  assert.equal(vpd.zones[1].state, "none");
  assert.equal(vpd.zones[1].samples.length, 7);
  assert.equal(air.recorded, true, "the record exists even while one zone is in doubt");
});

test("a reading without a record is listed and not drawable, and an unknown one is not lost", () => {
  const list = climateTracks(house({ metrics: [{ key: "leaf_wetness", label: "잎 젖음", zoneId: "zone-a", value: "3", unit: "" }] }), ranges, zones, true);
  assert.equal(list.find((t) => t.key === "tank_level_pct")!.recorded, false);
  const extra = list.find((t) => t.key === "leaf_wetness")!;
  assert.deepEqual([extra.group, extra.zones[0].text, extra.zones[1].state], ["other", "3.0", "missing"]);
});

test("past readings that did not arrive are not called a record the farm does not keep", () => {
  const whole = house({ metrics: [{ key: "leaf_wetness", label: "잎 젖음", zoneId: "zone-a", value: "3", unit: "" }] }) as unknown as { telemetryByZone: Record<string, unknown[]> };
  const without = (...gone: string[]) => ({ ...whole, telemetryByZone: Object.fromEntries(Object.entries(whole.telemetryByZone).filter(([id]) => !gone.includes(id))) }) as never;
  const of = (snapshot: never, state: "loading" | "ready" | "failed", key: string) => climateTracks(snapshot, ranges, zones, true, state).find((t) => t.key === key)!;
  const none = without("zone-a", "zone-b");
  assert.deepEqual(["air_temperature_c", "vpd_kpa", "leaf_wetness"].map((key) => pastOf(of(none, "failed", key))), ["failed", "failed", "ready"], "what the farm keeps no record of is not missing");
  assert.equal(of(none, "failed", "air_temperature_c").zones[0].text, "18.0", "the reading of now stays");
  assert.equal(pastOf(of(none, "loading", "air_temperature_c")), "loading");
  const half = of(without("zone-b"), "failed", "air_temperature_c");
  assert.deepEqual([half.zones.map((z) => z.past), pastOf(half)], [["ready", "failed"], "ready"]);
  assert.deepEqual(of(house(), "failed", "air_temperature_c").zones.map((z) => z.past), ["ready", "ready"], "lines received earlier stay");

  assert.equal(pastWords("ready", true), null);
  assert.equal(pastWords("loading", true), null, "a refresh behind the charts says nothing");
  assert.deepEqual([pastWords("failed", false)!.title, pastWords("failed", false)!.again], ["지난 측정값을 받지 못했습니다", true]);
  assert.deepEqual([pastWords("failed", true)!.title, pastWords("failed", true)!.again], ["지난 측정값을 받지 못함", true]);
  assert.deepEqual([pastWords("ready", false)!.title, pastWords("ready", false)!.again], ["지난 기록이 아직 없습니다", false]);
  assert.equal(pastWords("loading", false)!.title, "지난 측정값 받는 중");
});

test("a zone keeps its colour when it is shown alone", () => {
  const list = climateTracks(house(), ranges, zones, true);
  assert.deepEqual(onlyZone(list, null)[0].zones.map((z) => z.slot), [1, 2]);
  assert.ok(onlyZone(list, "zone-b").every((t) => t.zones.length === 1 && t.zones[0].zoneId === "zone-b" && t.zones[0].slot === 2));
  assert.equal(list[0].zones.length, 2, "the whole house is left as it was");
  // A third and a fourth zone are never drawn as one of the first two (the dashes are in charts.css).
  const more = climateTracks(house(), ranges, [...zones, "zone-c", "zone-d"], true)[0].zones.map((z) => z.slot);
  assert.equal(new Set(more).size, 4);
});

test("time outside the range stands until the next sample and never bridges a hole", () => {
  const s = samples([18, 22, 22, 19, 5, 10]);
  assert.deepEqual(timeOutside(s, 6, 20, Date.parse(iso(50))), { outside: 30, missing: 0 });
  // The last sample is counted up to one step past itself, no further.
  assert.equal(timeOutside(samples([18, 18, 22]), 6, 20, Date.parse(iso(24)))!.outside, 4);
  assert.equal(timeOutside(samples([18, 18, 22]), 6, 20, Date.parse(iso(600)))!.outside, 10);
  assert.deepEqual(timeOutside(samples([18, 18, 22]), 6, 20, Date.parse(iso(600))), { outside: 10, missing: 570 }, "a record that stops early is silent to the end");
  const hole = [...samples([22, 22, 22, 22]), { time: iso(120), value: 18 }];
  assert.deepEqual(timeOutside(hole, 6, 20, Date.parse(iso(120))), { outside: 40, missing: 80 });
  // A reading without a range is not judged, yet its silence is told all the same.
  assert.deepEqual(timeOutside(s, null, null, 0), { outside: null, missing: 0 });
  assert.deepEqual(timeOutside(hole, null, null, Date.parse(iso(120))), { outside: null, missing: 80 });
  assert.equal(timeOutside([], 6, 20, 0), null);
  assert.equal(durationText(95), "1시간 35분");
  assert.equal(durationText(120), "2시간");
});

test("a record that starts late, or stops early, is silent at the period's own ends", () => {
  const s = samples([18, 18, 18, 18]), at = (min: number) => Date.parse(iso(min));
  assert.deepEqual(timeOutside(s, 6, 20, at(30), at(-240)), { outside: 0, missing: 240 });
  assert.deepEqual(timeOutside(s, 6, 20, at(210), at(0)), { outside: 0, missing: 170 });
  assert.deepEqual(timeOutside(s, 6, 20, at(210), at(-240)), { outside: 0, missing: 410 });
  // Less than two usual steps and a half is the record's own rhythm, not a silence.
  assert.deepEqual(timeOutside(s, 6, 20, at(50), at(-20)), { outside: 0, missing: 0 });
});

test("only periods the record fills are offered", () => {
  assert.deepEqual(offeredHours(0, 9.85 * HOUR), [3, 6, 10]);
  assert.deepEqual(offeredHours(0, 6 * HOUR), [3, 6]);
  assert.deepEqual(offeredHours(0, 1.4 * HOUR), [2]);
  assert.deepEqual(offeredHours(null, 5), []);
});

test("a day both ends share is said once, and a range is written as the farm registered it", () => {
  assert.deepEqual([fromTo(START, START + HOUR), fromTo(START, START + 14 * HOUR)], ["10.09 11:00~12:00", "10.09 11:00~10.10 01:00"]);
  // From yesterday into today: without its day the end was read as an hour of yesterday.
  const now = Date.now(), night = fromTo(now - 24 * HOUR, now);
  assert.match(night, /^\d\d\.\d\d \d\d:\d\d~\d\d\.\d\d \d\d:\d\d$/);
  assert.notEqual(night.slice(0, 5), night.split("~")[1].slice(0, 5));
  assert.match(fromTo(now, now), /^\d\d:\d\d~\d\d:\d\d$/, "today alone needs no day");
  assert.deepEqual([rangeText(6, 20), rangeText(1.6, null), rangeText(null, 78)], ["6~20", "1.6 이상", "78 이하"]);
  setLang("en");
  try {
    assert.equal(fromTo(START, START + HOUR), "10.09 11:00 to 12:00");
    assert.deepEqual([rangeText(6, 20), rangeText(1.6, null), rangeText(null, 78)], ["6 to 20", "1.6 or more", "78 or less"]);
  } finally { setLang("ko"); }
});

test("the axis ends at the last answer, rounded up to a minute", () => {
  assert.equal(axisEnd(iso(70.4), START), START + 71 * MIN);
  assert.equal(axisEnd(null, START), START);
  assert.equal(axisEnd(null, null), null);
});

test("what is outside, in doubt or moving is opened first, then the everyday three", () => {
  const end = START + 70 * MIN;
  const plain = climateTracks(house(), ranges, zones, true);
  assert.deepEqual(firstChoice(plain, end), ["air_temperature_c", "relative_humidity_pct", "root_zone_temperature_c"]);
  const moved = climateTracks(house({ b: { rootZoneTemperature: [16, 16, 16, 18, 18, 16, 16] }, alerts: doubt }), ranges, zones, true);
  assert.deepEqual(firstChoice(moved, end), ["air_temperature_c", "root_zone_temperature_c", "relative_humidity_pct"]);
  const damp = climateTracks(house({ alerts: doubt, metrics: [{ key: "relative_humidity_pct", zoneId: "zone-b", value: "84" }] }), ranges, zones, true);
  assert.equal(firstChoice(damp, end)[0], "relative_humidity_pct");
});

test("a flicker smaller than one printed step is no movement", () => {
  const list = climateTracks(house({ a: { substrateMoisture: [59, 59.003, 59, 59, 59, 59, 59] }, metrics: [{ key: "substrate_moisture_pct", label: "배지 수분지수", unit: "%", zoneId: "zone-a", value: "59" }] }), ranges, zones, true);
  assert.equal(movement(list.find((t) => t.key === "substrate_moisture_pct")!), 0);
});

test("a fourth reading takes the place of the least pressing or the oldest", () => {
  assert.deepEqual(toggleKey(["a", "b"], "c", false), { keys: ["a", "b", "c"], dropped: null });
  assert.deepEqual(toggleKey(["a", "b", "c"], "b", false), { keys: ["a", "c"], dropped: null });
  assert.deepEqual(toggleKey(["a", "b", "c"], "d", true), { keys: ["a", "b", "d"], dropped: "c" });
  assert.deepEqual(toggleKey(["a", "b", "c"], "d", false), { keys: ["b", "c", "d"], dropped: "a" });
});

test("the address keeps the choice, and an emptied chart area stays empty", () => {
  const known = ["air_temperature_c", "supply_ec_ds_m"], offered = [3, 6, 10];
  const read = (p: Record<string, string>) => readAddress(p, known, zones, offered);
  assert.deepEqual(read({}), { keys: null, hours: 10, zone: null, view: "chart" });
  assert.deepEqual(read({ m: "supply_ec_ds_m,nope,supply_ec_ds_m", h: "3", z: "zone-b", v: "table" }), { keys: ["supply_ec_ds_m"], hours: 3, zone: "zone-b", view: "table" });
  assert.deepEqual(read({ m: "nope", h: "7", z: "zone-x" }), { keys: null, hours: 10, zone: null, view: "chart" });
  const none = writeAddress({ keys: [], hours: 10, zone: null, view: "chart" }, offered);
  assert.deepEqual(none, { m: "-", h: "", z: "", v: "" });
  assert.deepEqual(read(none).keys, []);
  const some = { keys: ["supply_ec_ds_m"], hours: 6, zone: "zone-a", view: "table" as const };
  assert.deepEqual(read(writeAddress(some, offered)), some);
});

test("every printed axis number stands at its own value", () => {
  for (const [values, digits, extra] of [[[16, 18], 1, []], [[18, 18], 1, [6, 20]], [[559.6, 559.6], 0, []], [[0.0008, 0.0016], 1, []], [[2.05, 2.08], 2, [1.6, 2.6]], [[428.7], 0, []]] as [number[], number, number[]][]) {
    const [lo, hi] = domain(values, digits, extra);
    const marks = ticks(lo, hi, 4);
    const whole = marks.every((n) => Math.abs(n - Math.round(n)) < 1e-9);
    assert.ok(marks.length >= 2, `${values}`);
    for (const v of marks) assert.ok(Math.abs(Number(v.toFixed(whole ? 0 : digits)) - v) < 1e-9, `${v} is printed as ${v.toFixed(whole ? 0 : digits)}`);
    if (Math.min(...values) >= 0) assert.ok(lo >= 0);
  }
});

test("the table shares a row between zones sampled in the same minute, latest first", () => {
  const list = climateTracks(house({ alerts: doubt, b: { temperature: [18, 18, 18, 18, 18, 18, 21] }, metrics: [{ key: "air_temperature_c", zoneId: "zone-b", value: "21" }] }), ranges, zones, true).filter((t) => t.key === "air_temperature_c" || t.key === "relative_humidity_pct");
  const rows = tableRows(list);
  assert.equal(rows.length, 7);
  assert.ok(rows[0].at > rows[1].at);
  assert.deepEqual(rows[0].cells.map((c) => [c.text, c.state]), [["센서 확인", "doubt"], ["21.0", "high"], ["72", "in"], ["72", "in"]]);
});

test("the file holds what the table shows, in farm time, and opens in a spreadsheet", () => {
  const list = climateTracks(house({ count: 2 }), ranges, zones, true).filter((t) => t.key === "root_zone_temperature_c");
  const rows = tableRows(list);
  const text = climateCsv(list, rows, (id) => (id === "zone-a" ? "A구역" : "B구역"), ["", "11:04 냉각기, 끄기"]);
  // The mark at the head of a file is written by the one place that saves files (book-csv.ts).
  assert.deepEqual(text.trim().split("\r\n"), [
    "시각 (한국 시간),A구역 근권 온도 (°C),B구역 근권 온도 (°C),기록",
    "2026-10-09 11:10,16.0,16.0,",
    '2026-10-09 11:00,16.0,16.0,"11:04 냉각기, 끄기"',
  ]);
  assert.equal(climateCsv([], [], (id) => id, ["=1+1"]), "시각 (한국 시간),기록\r\n");
  assert.equal(climateCsv([], [{ at: START, cells: [{ text: "-2.4", state: "in" }, { text: "=1+1", state: "in" }, { text: "-말", state: "in" }, { text: '그는 "네"', state: "in" }] }], (id) => id).split("\r\n")[1], "2026-10-09 11:00,-2.4,'=1+1,'-말,\"그는 \"\"네\"\"\"");
  assert.equal(csvName(START, START + 9 * HOUR), "환경_2026-10-09_1100-2000.csv");
  assert.equal(csvName(START - 14 * HOUR, START), "환경_2026-10-08_2100-2026-10-09_1100.csv");
});

test("cutting to a period keeps the record's own ends elsewhere", () => {
  const list = climateTracks(house(), ranges, zones, true);
  assert.deepEqual(recordEnds(list), { first: START, last: START + 60 * MIN });
  const part = cut(list, START + 25 * MIN, START + 60 * MIN);
  assert.equal(part[0].zones[0].samples.length, 4);
  assert.equal(list[0].zones[0].samples.length, 7);
  assert.equal(spacingOf(list[0].zones[0].samples), 10 * MIN);
});

/* ------------------------------------------------------------------ events */

const change = (id: string, min: number, requestedValue: string, on: boolean | null, over = {}) => ({
  id, target: "root_zone_chiller", zoneId: "zone-b", requestedValue, device: "A동 2구역 · 근권 냉각기", status: "approved", executionStatus: "applied_to_simulator", createdAtIso: iso(min), executedAt: iso(min),
  verification: on === null ? null : { outcome: "device_applied", requestedValue: on }, ...over,
});
const chiller = (over = {}) => ({ key: "zone-b:root_zone_chiller", target: "root_zone_chiller", zoneId: "zone-b", effectiveValue: true, mode: "manual", health: "normal", ...over }) as never;
const t0 = START, t1 = START + 600 * MIN;
const runs = (list: object[], device = chiller(), target = "root_zone_chiller") => machineRuns("zone-b", target, list as never[], device, t1).map((r) => [(r.from - START) / MIN, (r.to - START) / MIN, r.on]);

test("a machine's running time is drawn only where its record and its state now agree", () => {
  const list = [change("1", -9000, "냉각 켜기", true), change("2", 400, "냉각 끄기", false), change("3", 408, "냉각 켜기", true)];
  assert.deepEqual(runs(list), [[-9000, 400, true], [400, 408, false], [408, 600, true]]);
  // On a schedule, or standing differently now: the last stretch has no known end.
  assert.deepEqual(runs(list, chiller({ mode: "scheduled" })), [[-9000, 400, true], [400, 408, false]]);
  assert.deepEqual(runs(list, chiller({ effectiveValue: false })), [[-9000, 400, true], [400, 408, false]]);
  assert.deepEqual(runs([]), []);
});

test("an interlock, a refused change and one that did not take end what is known", () => {
  const heater = change("h", 200, "난방 켜기", true, { target: "heater" });
  assert.deepEqual(runs([change("1", 100, "냉각 켜기", true), heater]), [[100, 200, true]]);
  assert.deepEqual(runs([change("1", 100, "냉각 켜기", true), change("2", 300, "냉각 끄기", false, { status: "rejected" })]), [[100, 600, true]]);
  assert.deepEqual(runs([change("1", 100, "냉각 켜기", true), change("2", 300, "냉각 끄기", false, { verification: { outcome: "mismatch", requestedValue: false } })]), [[100, 300, true]]);
  assert.equal(askedOn(change("1", 0, "냉각 켜기", null) as never), true);
  assert.equal(askedOn(change("1", 0, "15%", null) as never), null);
});

const row = (id: string, kind: string, min: number, over = {}) => ({ id, kind, at: iso(min), where: "B구역", text: "근권 냉각기: 냉각 끄기", result: "적용 확인", tone: "ok", ...over });

test("happenings keep the log's words and the record they open", () => {
  const list = happenings({
    events: [row("control-2", "control", 400, { zoneId: "zone-b" }), row("control-9", "control", 300), row("control-old", "control", -5), row("ai-t", "ai", 407, { text: "질문", tone: "info", zoneId: "zone-b" }), row("crop-h", "crop", 200, { text: "수확", bedId: "bed-02", tone: "plain" }), row("crop-p", "crop", 210, { text: "정식", bedId: "bed-02", dateOnly: true }), row("camera-c", "camera", -4000, { text: "통로 막힘", tone: "attention" })] as never[],
    approvals: [change("2", 400, "냉각 끄기", false), change("9", 300, "냉각 끄기", false, { status: "waiting", executionStatus: "not_executed" }), change("old", -5, "냉각 켜기", true)] as never[],
    zoneOfBed: () => "zone-a",
    camera: [{ id: "c", zone_id: "zone-a", created_at: iso(-4000), history: [{ at: iso(-4000), label: "AI 카메라 판독: 확인 필요" }, { at: iso(80), label: "AI 카메라 판독: 다시 보임" }, { at: iso(90), label: "현장 조치 완료" }] }] as never[],
  }, t0, t1);
  assert.deepEqual(list.map((h) => [h.id, h.zoneId, h.result, h.row]), [
    ["ai-t", "zone-b", "적용 확인", "ai-t"], ["control-2", "zone-b", "적용 확인", "control-2"], ["crop-h", "zone-a", "적용 확인", "crop-h"], ["camera-c@2", "zone-a", "적용 확인", "camera-c"], ["camera-c@1", "zone-a", "다시 보임", "camera-c"],
  ]);
});

test("alerts are drawn as the log groups them, in its words, for as long as they stood", () => {
  const alert = (id: string, min: number, severity: string, detail: string) => ({ id: `farm:zone-a:air_temperature_c:${id}`, occurrenceId: id, kind: "sensor_health", severity, title: "재배실 온도 센서 건전성 경보", detail, occurredAt: iso(min), status: "new", zoneId: "zone-a" });
  const past = { id: "p", occurrenceId: "p", alertId: "farm:zone-b:root_zone_temperature_c:threshold:high", title: "근권 온도 경보", zoneId: "zone-b", severity: "warning", status: "resolved", openedAt: iso(100), resolvedAt: iso(160), lastObservedAt: iso(160), acknowledgedAt: null, actions: [] };
  const gone = { ...past, id: "g", occurrenceId: "g", openedAt: iso(-300), resolvedAt: iso(-200), lastObservedAt: iso(-200) };
  const alerts = [alert("data-quality", -900, "warning", "품질이 낮습니다"), alert("sensor-health", -899, "critical", "센서 허용 범위를 벗어났습니다")] as never[], cases = [past, gone] as never[];
  const events = logRows({ alerts, approvals: [], turns: [], patrol: [], cases }, (id) => (id === "zone-a" ? "A구역" : "B구역"), () => null, (q) => q);
  const spans = alertSpans(incidents(alerts, cases), events, t0, t1);
  assert.deepEqual(spans.map((s) => [s.row, (s.from - START) / MIN, s.to === null ? null : (s.to - START) / MIN, s.look, s.count]), [["alert-sensor-health", -900, null, "danger", 2], ["alert-p", 100, 160, "closed", 1]]);
  assert.ok(spans.every((s) => events.some((r) => r.id === s.row && r.text === s.text)), "every bar opens a line of the log and says what it says");
  assert.equal(stack(spans).length, 2);
  assert.equal(stack([{ from: 0, to: 5 }, { from: 6, to: 9 }]).length, 1);
  assert.deepEqual(alertSpans(incidents(alerts, cases), [], t0, t1), [], "an alert the log does not hold is not drawn");
  // One trouble is one alert, as on the bar over every screen; how often it was detected is said beside it.
  const lanes = (zoneNames: string[]) => eventLanes({ zones: zoneNames.map((name, i) => ({ id: zones[i], name })), machineName: () => "", happenings: [], spans, approvals: [], actuators: [], t0, t1 }).filter((l) => l.kind === "alert");
  assert.deepEqual([spans[0].note, ...lanes([]).map((l) => l.sum)], ["이상 2가지", "1건, 이상 2가지", "풀린 경보 1건"]);
  setLang("en");
  try { assert.deepEqual(lanes([]).map((l) => l.sum), ["1 open, 2 problems", "1 cleared"]); } finally { setLang("ko"); }
  assert.deepEqual(lanes([])[0].bars[0].words, ["A구역 재배실 온도 센서: 나오기 어려운 값, 10.08 20:00부터", "A구역 재배실 온도 센서: 나오기 어려운 값", "재배실 온도 센서: 나오기 어려운 값", "A구역 재배실 온도 센서", "재배실 온도 센서"]);
});

test("behind a place's name English goes on in lower case, and what is written in capitals stays so", () => {
  setLang("en");
  try {
    const span = (text: string, to: number | null = null) => ({ row: "alert-1", zoneId: "zone-a", where: "Zone A", text, note: "", from: START + 60 * MIN, to, look: "danger", result: "Not seen", tone: "danger", count: 1 }) as never;
    const bars = (spans: never[]) => eventLanes({ zones: [], machineName: () => "", happenings: [], spans, approvals: [], actuators: [], t0, t1 }).flatMap((l) => l.bars.map((b) => b.title));
    assert.deepEqual(bars([span("Room temperature: above range")]), ["Zone A room temperature: above range, since 10.09 12:00, Not seen"]);
    assert.deepEqual(bars([span("CO₂: above range", START + 120 * MIN), span("EC: below range", START + 90 * MIN)]), ["Zone A CO₂: above range, 10.09 12:00 to 13:00, Not seen", "Zone A EC: below range, 10.09 12:00 to 12:30, Not seen"]);
    const approvals = [change("1", 0, "냉각 켜기", true), change("2", 400, "냉각 끄기", false)] as never[];
    const lanes = eventLanes({ zones: [{ id: "zone-b", name: "Zone B" }], machineName: () => "Chiller", happenings: [], spans: [], approvals, actuators: [chiller({ effectiveValue: false })], t0, t1 });
    assert.deepEqual([lanes[0].name, ...lanes[0].bars.flatMap((b) => [b.words[0], b.title])], ["Zone B chiller", "Running", "Chiller running, 10.09 11:00 to 17:40", "Stopped", "Chiller stopped, since 10.09 17:40"]);
  } finally { setLang("ko"); }
});

test("a lane says what it holds, and a zone nobody touched says that", () => {
  const approvals = [change("1", -9000, "냉각 켜기", true), change("2", 400, "냉각 끄기", false), change("3", 408, "냉각 켜기", true)] as never[];
  const events = [row("control-2", "control", 400, { zoneId: "zone-b" }), row("control-3", "control", 408, { zoneId: "zone-b" })] as never[];
  const lanes = eventLanes({
    zones: [{ id: "zone-a", name: "A구역" }, { id: "zone-b", name: "B구역" }], machineName: () => "냉각기", happenings: happenings({ events, approvals, camera: [], zoneOfBed: () => null }, t0, t1), spans: [], approvals, actuators: [chiller()],
    t0, t1,
  });
  assert.deepEqual(lanes.map((l) => [l.name, l.sum, l.bars.map((b) => b.words[0]).join(","), l.marks.length]), [
    ["A구역 설비", "변경 없음", "", 0], ["B구역 냉각기", "변경 2건", "가동,정지,가동", 2], ["경보", "없음", "", 0], ["카메라", "없음", "", 0], ["AI 상담", "없음", "", 0],
  ]);
  assert.deepEqual([lanes[1].bars[0].before, lanes[1].bars[0].from, lanes[1].bars[2].after], [true, t0, true]);
});

test("a lane whose list did not arrive does not say that nothing happened", () => {
  const lanes = (over: Partial<typeof ALL_READ>) => eventLanes({ zones: [{ id: "zone-a", name: "A구역" }], machineName: () => "냉각기", happenings: [], spans: [], approvals: [], actuators: [], t0, t1, records: { ...ALL_READ, ...over } }).map((l) => l.sum);
  assert.deepEqual(lanes({}), ["변경 없음", "없음", "없음", "없음"]);
  assert.deepEqual(lanes({ changes: "failed", answers: "loading" }), ["받지 못함", "없음", "없음", "받는 중"]);
  assert.deepEqual(lanes({ cases: "failed", camera: "failed" }), ["변경 없음", "받지 못함", "받지 못함", "없음"]);
});

test("a table row carries what happened until the next one", () => {
  const at = (min: number) => ({ at: START + min * MIN });
  const h = (min: number, text: string, kind = "control") => ({ ...at(min), kind, where: "B구역", text, result: "처음 보임" }) as never;
  assert.deepEqual(notesFor([at(20), at(10), at(0)], [h(24, "냉각기 가동"), h(13, "통로 막힘", "camera"), h(12, "냉각기 정지"), h(-1, "난방 정지")]).map(noteText), ["11:24 B구역 냉각기 가동", "11:13 B구역 통로 막힘, 처음 보임; 11:12 B구역 냉각기 정지", "10:59 B구역 난방 정지"].map((t) => t.replace(/(\d\d:\d\d)/g, "2026-10-09 $1")));
  assert.deepEqual(notesFor([], [h(1, "냉각기 정지")]), []);
});

test("charts share the height they are given and never fall below a readable plot", () => {
  assert.equal(plotHeight(968, 3, 5), 181, "with the head of the event list in view");
  assert.equal(plotHeight(800, 3, 5), 136, "with only its edge when that would crush the plots");
  assert.equal(plotHeight(300, 3, 5), 132);
  assert.equal(plotHeight(2000, 1, 5), 300);
});

test("marks closer than a fingertip are pressed as one", () => {
  assert.deepEqual(clusters([{ x: 200 }, { x: 10 }, { x: 30 }, { x: 60 }], 24).map((c) => c.map((m) => m.x)), [[10, 30], [60], [200]]);
});

test("the second language has a name for every reading", () => {
  setLang("en");
  try {
    const list = climateTracks(house(), ranges, zones, true);
    assert.ok(list.every((t) => !/[가-힣]/.test(t.name)), list.map((t) => t.name).join(", "));
  } finally { setLang("ko"); }
});

test("a reading worked out from the room's temperature calls it what the screens call it", () => {
  const gap = () => climateTracks(house(), ranges, zones, true).find((t) => t.key === "dew_gap_c")!.name;
  assert.equal(gap(), "재배실 온도와 이슬점 차이");
  setLang("en");
  try { assert.equal(gap(), "Room temp minus dew point"); } finally { setLang("ko"); }
});

test("two names for one pH are said to be one only while every zone prints the same", () => {
  const row = (key: string, ...texts: string[]) => ({ key, zones: texts.map((text) => ({ text })) });
  assert.equal(samePh([row("supply_ph", "6.20", "6.18"), row("ph", "6.20", "6.18")]), true);
  assert.equal(samePh([row("supply_ph", "6.20", "6.18"), row("ph", "6.20", "6.30")]), false);
  assert.equal(samePh([row("ph", "6.20")]), false);
  assert.equal(samePh([row("supply_ph", ""), row("ph", "")]), false);
});

test("the head names the first value of the period on screen, and nothing when the period holds none", () => {
  const list = climateTracks(house(), ranges, zones, true);
  assert.equal(coveredText(cut(list, START - 9 * HOUR, START + HOUR)), fromTo(START, START + HOUR), "the record starts later than the period does");
  assert.equal(coveredText(cut(list, START + 25 * MIN, START + HOUR)), fromTo(START + 30 * MIN, START + HOUR));
  assert.equal(coveredText(cut(list, START - 9 * HOUR, START - HOUR)), null);
});

test("a file of charts names what it was made without", () => {
  const whole = house() as unknown as { telemetryByZone: Record<string, unknown[]> };
  const half = { ...whole, telemetryByZone: { "zone-a": whole.telemetryByZone["zone-a"] } } as never;
  const label = (id: string) => (id === "zone-a" ? "A구역" : "B구역");
  const air = (snapshot: never) => climateTracks(snapshot, ranges, zones, true, "failed").filter((t) => t.key === "air_temperature_c");
  assert.equal(csvMissing(air(whole as never), ALL_READ, label), "");
  assert.equal(csvMissing(air(half), ALL_READ, label), "B구역 지난 측정값 받지 못함");
  assert.equal(csvMissing(air(half), { ...ALL_READ, changes: "failed", ranges: "failed" }, label), "B구역 지난 측정값 받지 못함, 설비 변경 기록 받지 못함", "the growing ranges are no part of the file");
});
