import assert from "node:assert/strict";
import { test } from "node:test";
import type { BriefItem } from "./farmer/ai-brief.ts";
import { numbered, numberJobs, planPins, readNumbers } from "./farmer/console/brief-numbers.ts";
import { readMark } from "./farmer/console/brief-return.ts";
import { addTold, calling, occurrences, readTold, untold, urgentNames, urgentSaid, urgentTitle } from "./farmer/console/brief-urgent.ts";
import { checkLine, doneText, newCheck } from "./farmer/console/field-check.ts";
import { incidents } from "./farmer/console/incidents.ts";
import { setLang } from "./farmer/i18n.ts";
import { workGroups, workPlan } from "./farmer/report-lines.ts";

const TODAY = "2026-12-23";
const none = readNumbers(null, TODAY);
const item = (id: string, no?: number, over: Partial<BriefItem> = {}): BriefItem => ({
  id, no, what: id, tone: "attention", priority: 50, why: "", todo: "보기", go: "camera", ask: null, sources: ["camera"], anchor: { kind: "zone", zoneId: "zone-a" }, ...over,
} as BriefItem);

/* --------------------------------------------------------- numbers */
test("a job keeps its number all day: put away, ticked or over, it is not given to another", () => {
  const morning = numberJobs(none, ["sensor", "aisle", "water"]);
  assert.deepEqual(morning.of, { sensor: 1, aisle: 2, water: 3 }, "in the order of urgency when first seen");
  assert.equal(numberJobs(morning, ["sensor", "water"]), morning, "one gone changes nothing");
  const later = numberJobs(morning, ["fault", "water", "sensor", "leaf"]);
  assert.deepEqual(later.of, { sensor: 1, aisle: 2, water: 3, fault: 4, leaf: 5 }, "a new one goes on from the last, however urgent it is");
  assert.equal(numberJobs(later, ["aisle"]).of.aisle, 2, "brought back, it has its old number");
  assert.deepEqual(numberJobs(none, ["a", "a", "b"]).of, { a: 1, b: 2 });
});

test("numbers are kept with their day, and another day starts from one", () => {
  const stored = JSON.stringify(numberJobs(none, ["sensor", "aisle"]));
  assert.deepEqual(readNumbers(stored, TODAY).of, { sensor: 1, aisle: 2 });
  assert.deepEqual(readNumbers(stored, "2026-12-24"), { day: "2026-12-24", of: {} });
  for (const bad of [null, "", "7", "[]", "{", '{"day":"2026-12-23"}', '{"day":"2026-12-23","of":3}']) assert.deepEqual(readNumbers(bad, TODAY).of, {}, String(bad));
  assert.deepEqual(readNumbers('{"day":"2026-12-23","of":{"a":2,"b":"3","c":-1}}', TODAY).of, { a: 2 }, "what is no number is left out");
});

test("what is no job to go to is not numbered", () => {
  assert.equal(numbered(item("reconnect", undefined, { go: "reconnect" })), false);
  assert.equal(numbered(item("weather:rain", undefined, { go: "ask", ref: "weather" })), false);
  assert.ok(numbered(item("harvest:bed-10", undefined, { go: "harvest" })));
});

test("today's work stands in walking order, each job under its own number", () => {
  const beds = [{ id: "bed-04", zone_id: "zone-a", position: { x: 1, z: 0 } }, { id: "bed-10", zone_id: "zone-b", position: { x: 1, z: 1 } }];
  const at = (id: string, bedId: string, zoneId: string, no: number) => item(id, no, { anchor: { kind: "bed", zoneId, bedId } });
  const stops = workPlan([at("water", "bed-10", "zone-b", 1), at("leaf", "bed-04", "zone-a", 2)], beds, ["zone-a", "zone-b"]);
  assert.deepEqual(stops.map((s) => s.id), ["leaf", "water"]);
  assert.deepEqual(workGroups(stops).map((g) => g.stops.map((s) => s.n)), [[2], [1]]);
});

test("the plan carries the same numbers under every tab, and the line has its stops in walking order", () => {
  const sensor = item("sensor", 1, { tone: "danger" }), aisle = item("aisle", 2), water = item("water", 3), leaf = item("leaf", 4), rain = item("rain", undefined, { anchor: null });
  const stops = [sensor, aisle, leaf, water].map((i) => ({ id: i.id, item: i, anchor: i.anchor, urgent: i.tone === "danger" }));
  const pins = (over: Partial<Parameters<typeof planPins>[0]>) => planPins({ top: [sensor, aisle, water], stops, done: [], tab: false, route: false, ...over }).map((p) => `${p.rank}${p.stop ? "*" : ""} ${p.id}`);
  assert.deepEqual(pins({}), ["1 sensor", "2 aisle", "3 water"]);
  assert.deepEqual(pins({ tab: true, route: true }), ["1* sensor", "2* aisle", "4* leaf", "3* water"]);
  assert.deepEqual(pins({ tab: true }), pins({ tab: true, route: true }), "without the line the work is still marked");
  assert.deepEqual(pins({ route: true }), pins({ tab: true, route: true }), "the line is the walk, not the order of urgency");
  assert.deepEqual(pins({ tab: true, done: ["aisle"] }), ["1* sensor", "4* leaf", "3* water"]);
  assert.deepEqual(pins({ route: true, done: ["aisle"] }), ["1* sensor", "4* leaf", "3* water", "2 aisle"], "ticked, it is still among the first places and off the line");
  assert.deepEqual(pins({ top: [sensor, rain] }), ["1 sensor"], "what has no place has no plate");
});

/* ---------------------------------------------------- urgent alerts */
const alert = (occurrenceId: string, over: Record<string, unknown> = {}) => ({ id: "farm:zone-b:root_zone_temperature_c:threshold:high", occurrenceId, title: "근권 온도 높음", detail: "", severity: "critical", status: "new", kind: "crop", zoneId: "zone-b", occurredAt: "2026-12-23T01:00:00Z", ...over });
const doubt = (occurrenceId: string, over: Record<string, unknown> = {}) => alert(occurrenceId, { id: "farm:zone-a:air_temperature_c:sensor-health", kind: "sensor_health", zoneId: "zone-a", occurredAt: "2026-12-11T13:00:00Z", ...over });
const seen = (occurrenceId: string) => ({ id: occurrenceId, incidentId: occurrenceId, occurrenceId, alertId: "farm:zone-b:root_zone_temperature_c:threshold:high", severity: "critical", zoneId: "zone-b", status: "needs_action", openedAt: "2026-12-23T01:00:00Z", acknowledgedAt: "2026-12-23T01:05:00Z", resolvedAt: null, actions: [] });
const calls = (alerts: unknown[], cases: unknown[] = []) => calling(incidents(alerts as never[], cases as never[]));

test("each urgent alert nobody has seen is told once, whatever stands above it", () => {
  let told: string[] = [];
  const tell = (alerts: unknown[], cases: unknown[] = []) => { const now = calls(alerts, cases), fresh = untold(now, told); told = addTold(told, now.flatMap(occurrences)); return fresh.flatMap(occurrences); };
  assert.deepEqual(tell([doubt("a1")]), ["a1"]);
  assert.deepEqual(tell([doubt("a1"), alert("b1")]), ["b1"], "the one that has stood for days does not keep the new one quiet");
  assert.deepEqual(tell([doubt("a1"), alert("b1")]), []);
  assert.deepEqual(tell([doubt("a1")]), []);
  assert.deepEqual(tell([doubt("a1"), alert("b2")]), ["b2"], "opening again is news");
  assert.deepEqual(tell([doubt("a1"), doubt("a2", { id: "farm:zone-a:air_temperature_c:data-quality" }), alert("b2")]), [], "a second rule on the same sensor is not");
  assert.deepEqual(tell([doubt("a2", { id: "farm:zone-a:air_temperature_c:data-quality" })]), [], "nor is the first of the two clearing");
  assert.deepEqual(tell([alert("b3"), alert("c1", { id: "farm:zone-a:root_zone_temperature_c:threshold:high", zoneId: "zone-a" })]).sort(), ["b3", "c1"], "two at once are one telling");
});

test("a caution, a cleared one and one that somebody has seen are not told", () => {
  assert.deepEqual(calls([alert("b1", { severity: "warning" })]), []);
  assert.deepEqual(calls([alert("b1", { status: "acknowledged" })], [seen("b1")]), []);
  assert.deepEqual(calls([], [{ ...seen("b1"), acknowledgedAt: null, status: "resolved", resolvedAt: "2026-12-23T02:00:00Z" }]), []);
});

test("what was told is read from the list, and from the single one an earlier version kept", () => {
  assert.deepEqual(readTold(null), []);
  assert.deepEqual(readTold('["a","b",3]'), ["a", "b"]);
  assert.deepEqual(readTold("alert-occurrence-1"), ["alert-occurrence-1"]);
  assert.deepEqual(readTold("camera-event:1@2026-12-20T02:00:00Z"), ["camera-event:1@2026-12-20T02:00:00Z"]);
  assert.deepEqual(readTold("20261211"), ["20261211"]);
  assert.deepEqual(addTold(["a", "b"], ["b", "c"]), ["a", "b", "c"]);
  assert.equal(addTold(Array.from({ length: 200 }, (_, i) => `n${i}`), ["last"]).length, 200);
});

test("several urgent alerts are said as one, the first by name", () => {
  assert.equal(urgentSaid(["B구역 근권 온도 높음"]), "새 긴급 경보: B구역 근권 온도 높음");
  assert.equal(urgentSaid(["가", "나"]), "새 긴급 경보 2건: 가, 나");
  assert.equal(urgentNames(["가", "나", "다"]), "가, 나, 다");
  assert.equal(urgentNames(["가", "나", "다", "라", "마"]), "가, 나 외 3건");
  setLang("en");
  try {
    assert.equal(urgentTitle(1), "Urgent alert");
    assert.equal(urgentSaid(["Zone B: Root zone temperature high"]), "New urgent alert: Zone B: Root zone temperature high");
    assert.equal(urgentSaid(["a", "b", "c", "d"]), "4 new urgent alerts: a; b and 2 more");
  } finally { setLang("ko"); }
});

/* -------------------------------------------- back, and on site */
test("the way back to a row of the briefing is read from the browser's step, or not at all", () => {
  const mark = { id: "harvest:bed-10", tab: "work", button: 0, tops: [0, 436] };
  assert.deepEqual(readMark({ brief: mark, left: { open: true } }), mark);
  assert.deepEqual(readMark({ brief: { id: "a", tab: "brief", tops: ["x"] } }), { id: "a", tab: "brief", button: -1, tops: [0] });
  for (const other of [null, undefined, {}, { brief: undefined }, { brief: { id: "a", tab: "map", tops: [] } }, { brief: { id: 3, tab: "work", tops: [] } }]) assert.equal(readMark(other), null);
});

test("what was found wrong on site is said beside the count", () => {
  const check = newCheck(calls([doubt("a1")])[0], new Date("2026-12-23T01:00:00Z"));
  const found = { ...check, hand: 18.4, sensor: 65, parts: { body: "ok", wiring: "bad" } } as typeof check;
  assert.equal(checkLine(found), "5개 중 3개 적음, 이상 있음: 배선과 단자");
  assert.equal(doneText(found), "5개 중 3개 적음", "where the marks are in view, the count alone");
  assert.equal(checkLine({ ...found, parts: { body: "ok" } }), "5개 중 2개 적음");
  assert.equal(checkLine(null), "아직 적지 않음");
});

test("an alert that opens again is told again, though the records still show the one before it as open", () => {
  const id = "farm-wasabi-a:air_temperature_c:sensor-health";
  const live = (occurrenceId: string, occurredAt: string, zoneId = "zone-a") => ({ id, occurrenceId, occurredAt, zoneId, status: "open", severity: "critical", kind: "sensor_health", title: "t", detail: "d" }) as never;
  const record = (occurrenceId: string, openedAt: string, over = {}) => ({ id: `case:${occurrenceId}`, alertId: id, occurrenceId, zoneId: "zone-a", title: "t", severity: "critical", status: "needs_action", openedAt, lastObservedAt: "2026-12-23T03:00:00Z", resolvedAt: null, acknowledgedAt: null, actions: [], timeline: [], ...over }) as never;
  const before = record("first", "2026-12-23T01:00:00Z"), again = live("second", "2026-12-23T03:05:00Z");
  const now = incidents([again], [before]).filter((i) => i.open);
  assert.equal(now.length, 1);
  assert.deepEqual(occurrences(now[0]), ["second"]);
  assert.equal(untold(calling(now), ["first"]).length, 1, "news");
  // The records come a moment later: still the same one, not news a second time.
  const caught = incidents([again], [record("first", "2026-12-23T01:00:00Z", { status: "resolved", resolvedAt: "2026-12-23T03:01:00Z" }), record("second", "2026-12-23T03:05:00Z")]).filter((i) => i.open);
  assert.equal(untold(calling(caught), ["first", "second"]).length, 0);
  // The records can also come first, while the readings still show the one before.
  const first = incidents([live("first", "2026-12-23T01:00:00Z")], [record("second", "2026-12-23T03:05:00Z")]).filter((i) => i.open);
  assert.deepEqual(first.flatMap(occurrences), ["second"]);
  // Another zone's alert under the same rule stands on its own.
  assert.equal(incidents([live("other", "2026-12-23T03:05:00Z", "zone-b")], [before]).filter((i) => i.open).length, 2);
});
