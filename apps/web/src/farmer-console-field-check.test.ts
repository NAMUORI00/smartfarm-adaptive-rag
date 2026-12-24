import assert from "node:assert/strict";
import test from "node:test";
import { canCheck, checkId, checksIn, doneCount, doneText, foundText, gapText, isEmpty, meterValue, newCheck, parseChecks, readChecks, saveCheck, sensorName, watchChecks } from "./farmer/console/field-check.ts";
import type { FieldCheck } from "./farmer/console/field-check.ts";
import type { AlertRecord, Incident } from "./farmer/console/incidents.ts";
import { setLang } from "./farmer/i18n.ts";

const record = (occurrenceId: string, openedAt: string) => ({ occurrenceId, openedAt }) as AlertRecord;
const incident = { alerts: [record("second", "2026-12-11T00:06:05Z"), record("first", "2026-12-11T00:06:00Z")], zoneId: "zone-a", metric: "air_temperature_c", open: true, kind: "sensor_health" } as unknown as Incident;
const check = (over: Partial<FieldCheck> = {}): FieldCheck => ({ ...newCheck(incident, new Date("2026-12-22T05:00:00Z")), ...over });

test("a check belongs to the alert the incident began with, so the next alert starts a new one", () => {
  assert.equal(checkId(incident), "first");
  assert.equal(check().id, "first");
  assert.ok(canCheck(incident));
  assert.ok(!canCheck({ open: false, kind: "sensor_health" }));
  assert.ok(!canCheck({ open: true, kind: "crop_risk" }));
});

test("only a figure a meter could show is taken", () => {
  assert.equal(meterValue(" 18,2 ", "air_temperature_c"), 18.2);
  assert.equal(meterValue("-3", "air_temperature_c"), -3);
  assert.equal(meterValue("180", "air_temperature_c"), null);
  assert.equal(meterValue("180", "ppfd_umol_m2_s"), 180);
  for (const bad of ["", "18.", "1e3", "십팔", "18 도"]) assert.equal(meterValue(bad, "air_temperature_c"), null, bad);
});

test("the meter and the sensor are set side by side, and neither is called right", () => {
  setLang("ko");
  assert.equal(gapText(check({ hand: 18.2, sensor: 65 }), "°C"), "센서 65.0 °C보다 46.8 °C 낮음");
  assert.equal(gapText(check({ hand: 65.04, sensor: 65 }), "°C"), "센서 65.0 °C와 같음");
  assert.equal(gapText(check({ hand: 18.2 }), "°C"), "");
  setLang("en");
  assert.equal(gapText(check({ hand: 70, sensor: 65 }), "°C"), "5.0 °C above the sensor, 65.0 °C");
  setLang("ko");
});

test("the count and the line for the record say what was noted and nothing else", () => {
  const c = check({ hand: 18.2, sensor: 65, parts: { body: "ok", wiring: "bad" }, memo: " 단자 조임 " });
  assert.equal(doneCount(c), 3);
  assert.equal(doneText(c), "5개 중 3개 적음");
  assert.equal(doneText(null), "아직 적지 않음");
  assert.equal(foundText(c, "°C"), "휴대용 18.2 °C, 센서 65.0 °C. 이상 있음: 배선과 단자. 이상 없음: 센서 본체. 메모: 단자 조임");
  assert.equal(sensorName("air_temperature_c"), "재배실 온도 센서");
  assert.ok(isEmpty(check({ memo: "  " })));
});

test("checks are kept one per alert, newest first, and an emptied one is dropped", () => {
  const farm = "farm-test-check";
  let heard = 0;
  const stop = watchChecks(() => { heard += 1; });
  saveCheck(farm, check({ parts: { body: "ok" } }));
  saveCheck(farm, check({ id: "other", parts: { link: "bad" }, at: "2026-12-22T06:00:00Z" }));
  saveCheck(farm, check({ parts: { body: "bad" }, at: "2026-12-22T07:00:00Z" }));
  assert.deepEqual(readChecks(farm).map((c) => [c.id, c.parts]), [["first", { body: "bad" }], ["other", { link: "bad" }]]);
  saveCheck(farm, check());
  assert.deepEqual(readChecks(farm).map((c) => c.id), ["other"]);
  assert.equal(heard, 4);
  stop();
  saveCheck(farm, check({ id: "other" }));
  assert.equal(heard, 4);
  assert.deepEqual(readChecks(farm), []);
});

test("what was stored by hand or by another version never breaks the screen", () => {
  assert.deepEqual(parseChecks("not json"), []);
  assert.deepEqual(parseChecks('{"id":1}'), []);
  assert.deepEqual(parseChecks('[null, 3, {"id":"a"}, {"id":"a","at":"never"}]'), []);
  const [c] = parseChecks('[{"id":"a","at":"2026-12-22T05:00:00Z","hand":"18","parts":{"body":"maybe","link":"ok","roof":"ok"}}]');
  assert.deepEqual([c.hand, c.parts, c.memo, c.metric], [null, { link: "ok" }, "", null]);
});

test("a shift's record carries the checks of open alerts and those written in the period", () => {
  const at = (h: number) => `2026-12-22T0${h}:00:00Z`, now = Date.parse(at(8));
  const all = [check({ id: "old-open", at: "2026-12-12T00:00:00Z" }), check({ id: "old-closed", at: "2026-12-12T00:00:00Z" }), check({ id: "today", at: at(5) })];
  assert.deepEqual(checksIn(all, new Set(["old-open"]), Date.parse(at(4)), now).map((c) => c.id), ["today", "old-open"]);
});
