import test from "node:test";
import assert from "node:assert/strict";
import { deviceLevel, deviceShortLabel, deviceSpec, lampOf, stageCues } from "./farmer/stage-cues.ts";
import type { Actuator, Metric } from "./types.ts";
import { setLang } from "./farmer/i18n.ts";

const metric = (key: string, value: string, status: Metric["status"] = "normal", extra: Partial<Metric> = {}): Metric => ({
  key, label: key, value, unit: "°C", delta: "", trend: "steady", tone: "mint", icon: "thermometer", status, zoneId: "zone-a", quality: "good", ...extra,
});
const device = (target: Actuator["target"], extra: Partial<Actuator> = {}): Actuator => ({
  key: `zone-a:${target}`, target, label: String(target), state: "off", controllable: true, executionScope: "simulator_only", zoneId: "zone-a", health: "normal",
  capability: { action: "set_actuator_state", valueType: target === "ventilation_fan" || target === "roof_vent" || target === "side_vent" || target === "shade_curtain" ? "percentage" : "boolean", minimum: 0, maximum: 100, step: 5, mcpAction: "x" },
  ...extra,
});
const thresholds = [{ metric: "air_temperature_c", lower: 6, upper: 20, unit: "°C", sourceId: null }, { metric: "root_zone_temperature_c", lower: 10, upper: 16, unit: "°C", sourceId: null }];

test("a doubtful air sensor is said as a sensor problem, not as heat", () => {
  const out = stageCues({ metrics: [metric("air_temperature_c", "65", "warning", { quality: "suspect" })], thresholds, alerts: [], actuators: [], zoneId: "zone-a", connected: true });
  assert.equal(out.air, null);
  assert.equal(out.sensor, "attention");
  assert.equal(out.cues[0].id, "sensor_suspect");
  assert.equal(out.cues[0].part, "sensor");
});

test("readings above their range become hot cues on the right part of the bed", () => {
  const out = stageCues({ metrics: [metric("air_temperature_c", "24.4", "warning"), metric("root_zone_temperature_c", "21", "critical")], thresholds, alerts: [], actuators: [], zoneId: "zone-a", connected: true });
  assert.equal(out.air, "hot");
  assert.equal(out.root, "hot");
  // Danger first, then attention.
  assert.deepEqual(out.cues.map((c) => c.id), ["root_high", "air_high"]);
  assert.match(out.cues[0].label, /근권 온도 높음 21 °C/);
  assert.equal(out.cues[0].tone, "danger");
});

test("device reports drive airflow and on-devices get a flow cue; faults come first", () => {
  const out = stageCues({
    metrics: [], thresholds, alerts: [], zoneId: "zone-a", connected: true,
    actuators: [device("ventilation_fan", { effectiveValue: 40 }), device("heater", { effectiveValue: true }), device("irrigation_pump", { health: "fault" }), device("roof_vent", { effectiveValue: 60 })],
  });
  assert.equal(out.airflow.fan, 0.4);
  assert.equal(out.airflow.heater, true);
  assert.equal(out.cues[0].label, "펌프 점검 필요");
  assert.ok(out.cues.some((c) => c.id === "running" && /가동: 난방, 환기팬 40%/.test(c.label)));
});

test("crop-risk alerts tint the plants and the cue says it is an alert level", () => {
  const out = stageCues({ metrics: [], thresholds, alerts: [{ kind: "crop_risk", severity: "critical", status: "new", zoneId: "zone-a", title: "근권 온도 경보" }], actuators: [], zoneId: "zone-a", connected: true });
  assert.equal(out.plantTone, "danger");
  assert.match(out.cues[0].note, /잰 값이 아닙니다/);
});

test("device level reads percentages and booleans in the device's words", () => {
  assert.deepEqual(deviceLevel(device("shade_curtain", { effectiveValue: 35 })), { on: true, percent: 35, text: "35% 펼침" });
  assert.deepEqual(deviceLevel(device("root_zone_chiller", { reportedValue: true })), { on: true, percent: null, text: "가동" });
  assert.deepEqual(deviceLevel(device("heater", { state: "off" })), { on: false, percent: null, text: "정지" });
  assert.equal(deviceShortLabel("air_temperature_sensor_reset", "공기 온도 센서 재보정"), "온도 센서");
});

test("a lost connection stops every flow and says the values are the last received", () => {
  const out = stageCues({ metrics: [metric("air_temperature_c", "24.4", "warning")], thresholds, alerts: [], actuators: [device("heater", { effectiveValue: true })], zoneId: "zone-a", connected: false });
  assert.equal(out.airflow.heater, false);
  assert.equal(out.air, null);
  assert.equal(out.cues[0].id, "offline");
});

test("a sensor in doubt is amber on the stage, as everywhere, however grave its alert", () => {
  const out = stageCues({ metrics: [metric("air_temperature_c", "65", "critical", { quality: "suspect" })], thresholds, alerts: [{ kind: "sensor_health", severity: "critical", status: "new", zoneId: "zone-a", title: "재배실 온도 센서 건전성 경보" }], actuators: [], zoneId: "zone-a", connected: true });
  assert.equal(out.sensor, "attention");
  assert.equal(out.cues[0].tone, "attention");
  assert.equal(out.cues[0].label, "센서 확인");
});

test("in English cues and device words are English", () => {
  setLang("en");
  try {
    const out = stageCues({ metrics: [metric("root_zone_temperature_c", "21", "critical")], thresholds, alerts: [], actuators: [device("ventilation_fan", { effectiveValue: 40 }), device("heater", { effectiveValue: true })], zoneId: "zone-a", connected: true });
    assert.equal(out.cues[0].label, "Root temp high 21 °C");
    assert.ok(out.cues.some((c) => c.id === "running" && c.label === "Running: Heater, Fan 40%"));
    assert.deepEqual(deviceLevel(device("shade_curtain", { effectiveValue: 35 })), { on: true, percent: 35, text: "35% extended" });
    assert.equal(deviceLevel(device("ventilation_fan", { effectiveValue: 40 })).text, "running at 40%");
    assert.equal(deviceLevel(device("heater", { effectiveValue: false })).text, "stopped");
    assert.equal(deviceShortLabel("root_zone_chiller", "x"), "Chiller");
  } finally {
    setLang("ko");
  }
});

test("nothing the farm reports is left out of the picture, and many machines in one trouble share a line", () => {
  const all = [...thresholds, { metric: "relative_humidity_pct", lower: 60, upper: 80, unit: "%", sourceId: null }, { metric: "substrate_moisture_pct", lower: 50, upper: 70, unit: "%", sourceId: null }, { metric: "ppfd_umol_m2_s", lower: 100, upper: 200, unit: "x", sourceId: null }];
  const bad = [metric("air_temperature_c", "24", "warning"), metric("root_zone_temperature_c", "21", "critical"), metric("relative_humidity_pct", "95", "warning"), metric("substrate_moisture_pct", "20", "critical"), metric("ppfd_umol_m2_s", "10", "warning")];
  const two = stageCues({ metrics: bad, thresholds: all, alerts: [], zoneId: "zone-a", connected: true, actuators: [device("irrigation_pump", { health: "fault" }), device("root_zone_chiller", { health: "offline" })] });
  assert.deepEqual(two.cues.filter((c) => c.part !== "device").map((c) => c.id).sort(), ["air_high", "humid_high", "light_low", "root_high", "soil_low"]);
  assert.deepEqual(two.cues.filter((c) => c.part === "device").map((c) => c.label), ["냉각기 응답 없음", "펌프 점검 필요"]);
  const three = stageCues({ metrics: [], thresholds: all, alerts: [], zoneId: "zone-a", connected: true, actuators: [device("irrigation_pump", { health: "offline" }), device("root_zone_chiller", { health: "offline" }), device("heater", { health: "offline" })] });
  assert.equal(three.cues.length, 1);
  assert.match(three.cues[0].label, /^응답 없음: /);
  for (const name of ["펌프", "냉각기", "난방"]) assert.ok(three.cues[0].label.includes(name));
});

test("a pump is drawn with the level, flow and pressure its own zone reports, and with none of them when the report is in doubt", () => {
  const told = [metric("tank_level_pct", "40"), metric("irrigation_flow_l_min", "0"), metric("irrigation_pressure_bar", "2.1"), metric("tank_level_pct", "90", "normal", { zoneId: "zone-b" })];
  const pump = device("irrigation_pump", { effectiveValue: true });
  const { on, tank, flow, pressure } = deviceSpec(pump, false, null, told);
  assert.deepEqual({ on, tank, flow, pressure }, { on: true, tank: 0.4, flow: 0, pressure: 2.1 });
  const doubted = deviceSpec(pump, false, null, told.map((m) => ({ ...m, quality: "bad" })));
  assert.deepEqual([doubted.tank, doubted.flow, doubted.pressure], [null, null, null]);
  assert.equal(deviceSpec(device("heater"), false, null, told).tank, null);
});

test("lamps are drawn as bright as the zone's own light reading, and dark without one", () => {
  const range = [{ metric: "ppfd_umol_m2_s", lower: 200, upper: 400, unit: "x", sourceId: null }], light = [metric("ppfd_umol_m2_s", "100"), metric("ppfd_umol_m2_s", "300", "normal", { zoneId: "zone-b" })];
  assert.equal(lampOf(light, range, "zone-a"), 0.5);
  assert.equal(lampOf(light, range, "zone-b"), 1);
  assert.equal(lampOf(light, range, "zone-c"), null);
  assert.equal(lampOf([metric("ppfd_umol_m2_s", "100", "warning", { quality: "bad" })], range, "zone-a"), null);
});
