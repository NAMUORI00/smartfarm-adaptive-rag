import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { changeGate, gateText } from "./farmer/console/work-gate.ts";
import type { Gate } from "./farmer/console/work-gate.ts";
import { machineText, unwellText } from "./farmer/console/work-health.ts";
import { setLang } from "./farmer/i18n.ts";
import type { Actuator, DashboardSnapshot } from "./types";

const NOW = Date.parse("2026-12-23T05:00:00Z");
const vent = { key: "side_vent", target: "side_vent", zoneId: "zone-b", health: "normal", capability: { action: "set_actuator_percentage", valueType: "percentage" } } as unknown as Actuator;
const sensor = { ...vent, key: "sensor", target: "air_temperature_sensor_reset", capability: { action: "recalibrate_air_temperature_sensor" } } as unknown as Actuator;
const air = { key: "air_temperature_c", label: "재배실 온도", value: "18.0", unit: "°C", status: "normal", quality: "good", zoneId: "zone-b", observedAt: new Date(NOW - 5_000).toISOString() };
const farm = (more: Partial<Record<keyof DashboardSnapshot, unknown>> = {}) => ({ operationalControlAllowed: true, metrics: [air], alerts: [], ...more }) as unknown as DashboardSnapshot;
const sensorAlert = { id: "zone-b:air_temperature_c:sensor-health", kind: "sensor_health", status: "active", zoneId: "zone-b", occurrenceId: "o1" };

test("nothing stands in the way of a machine that reports and is not held", () => {
  assert.equal(changeGate(vent, farm(), true, NOW), null);
});

test("a machine the farm does not report cannot be changed, whatever the proposal says", () => {
  assert.deepEqual(changeGate(null, farm(), true, NOW), { why: "absent" });
  assert.equal(gateText({ why: "absent" }, "B구역"), "이 설비의 보고가 없어 바꿀 수 없습니다.");
});

test("a lost line, a silent machine, a closed input and a hold each stop it, in the order the server would", () => {
  assert.equal(changeGate(null, farm(), false, NOW)?.why, "line");
  assert.equal(changeGate({ ...vent, health: "offline" } as Actuator, farm(), true, NOW)?.why, "silent");
  assert.equal(changeGate({ ...sensor, health: "offline" } as Actuator, farm(), true, NOW)?.why, "silent");
  assert.equal(changeGate(vent, farm({ operationalControlAllowed: false }), true, NOW)?.why, "closed");
  assert.equal(changeGate({ ...vent, zoneId: null } as unknown as Actuator, farm(), true, NOW)?.why, "unplaced");
  const paused = changeGate(vent, farm({ alerts: [sensorAlert] }), true, NOW);
  assert.ok(paused?.why === "hold" && paused.hold.zoneWide);
  // The reading it is judged by is an hour old.
  const late = changeGate(vent, farm({ metrics: [{ ...air, observedAt: new Date(NOW - 3_600_000).toISOString() }] }), true, NOW);
  assert.ok(late?.why === "hold" && late.hold.metric?.key === "air_temperature_c");
});

test("the sensor itself can be recalibrated while its alert holds the rest of the zone", () => {
  assert.equal(changeGate(sensor, farm({ alerts: [sensorAlert] }), true, NOW), null);
});

test("a machine that runs weakly may still be changed", () => {
  assert.equal(changeGate({ ...vent, health: "degraded" } as Actuator, farm(), true, NOW), null);
});

test("each reason is said in the reader's language", () => {
  const gates: Gate[] = [...(["line", "absent", "silent", "closed", "unplaced"] as const).map((why) => ({ why })), { why: "hold", hold: { metric: null, issue: "Sensor alert", zoneWide: true } }, { why: "hold", hold: { metric: null, issue: "No readings" } }];
  for (const g of gates) assert.match(gateText(g, "B구역"), /[가-힣].*\.$/);
  setLang("en");
  try { for (const g of gates) assert.doesNotMatch(gateText(g, "Zone B"), /[가-힣]/); } finally { setLang("ko"); }
});

test("the one place that sends a change asks the gate at the press", () => {
  const source = readFileSync(new URL("./farmer/FarmerWorkspace.tsx", import.meta.url), "utf8");
  assert.equal(source.match(/createControlProposal\(/g)?.length, 1);
  const send = source.slice(source.indexOf("  function execute() {"), source.indexOf("createControlProposal("));
  assert.match(send, /pending\.uncertain[^]*const gate = changeGate\(d, snapshot, r\.connected\);\s*if \(gate\) return[^]*deviceRevision\(d, snapshot\)[^]*sendControl\(/);
});

test("a machine that runs weakly says so beside what it does, in the words of the plan and the tables", () => {
  assert.equal(machineText("normal", "가동"), "가동");
  assert.equal(machineText(undefined, "가동"), "가동");
  assert.equal(machineText("degraded", "12% 열림"), "12% 열림, 성능 저하");
  // One that failed or went silent does nothing that could be trusted.
  assert.equal(machineText("fault", "가동"), "점검");
  assert.equal(machineText("offline", "가동"), "응답 없음");
  for (const file of ["./farmer/FarmPlan.tsx", "./farmer/console/schematic.ts"]) assert.match(readFileSync(new URL(file, import.meta.url), "utf8"), /성능 저하/);
  setLang("en");
  try { assert.equal(machineText("degraded", "Running"), "Running, degraded"); } finally { setLang("ko"); }
});

test("under a zone's name stands which machine is not well, or how many", () => {
  const list = (...health: Actuator["health"][]) => health.map((h, i) => ({ name: ["난방", "펌프", "측창"][i], health: h }));
  assert.equal(unwellText(list("normal", undefined)), null);
  assert.equal(unwellText(list("degraded", "normal")), "난방 성능 저하");
  assert.equal(unwellText(list("normal", "fault")), "펌프 점검");
  assert.equal(unwellText(list("offline")), "난방 응답 없음");
  assert.equal(unwellText(list("degraded", "degraded")), "설비 2대 성능 저하");
  assert.equal(unwellText(list("degraded", "fault", "offline")), "설비 3대 점검");
});
