import test from "node:test";
import assert from "node:assert/strict";
import { alertMetricKey, buildBrief, canHide, farmWords, isPutAway, placeAndTitle, townName } from "./farmer/ai-brief.ts";
import type { BriefInput } from "./farmer/ai-brief.ts";
import { analysisParts } from "./farmer/console/brief-lines.ts";
import type { DemoCamera } from "./farmer/demo-cameras.ts";
import { setLang } from "./farmer/i18n.ts";

const zoneLabel = (id?: string | null) => (id === "zone-a" ? "A구역" : id === "zone-b" ? "B구역" : "농장");
const metric = (key: string, label: string, value: string, unit: string, extra: Partial<BriefInput["metrics"][number]> = {}) =>
  ({ key, label, value, unit, status: "normal", quality: "good", zoneId: "zone-a", ...extra }) as BriefInput["metrics"][number];
const device = (key: string, target: string, label: string, state: string, extra: Partial<BriefInput["actuators"][number]> = {}) =>
  ({ key, target, label, zoneId: "zone-a", state, health: "normal", effectiveValue: null, reportedValue: null, capability: { valueType: "boolean" }, ...extra }) as BriefInput["actuators"][number];
const quiet: BriefInput = {
  connected: true, alerts: [], metrics: [], thresholds: [], actuators: [], pending: [], cycles: [],
  beds: [{ id: "bed-04", label: "4번 베드", zone_id: "zone-a" }, { id: "bed-10", label: "10번 베드", zone_id: "zone-b" }],
  zoneLabel, cameras: [], turns: [], now: Date.parse("2026-09-28T01:00:00Z"),
};

test("the metric an alert is about is read from its id", () => {
  assert.equal(alertMetricKey("farm-wasabi-a:air_temperature_c:sensor-health"), "air_temperature_c");
  assert.equal(alertMetricKey("farm-wasabi-a:root_zone_temperature_c:threshold:high"), "root_zone_temperature_c");
  // The server leaves the first zone out of its ids and writes any other one in.
  assert.equal(alertMetricKey("farm-wasabi-a:zone-b:root_zone_temperature_c:threshold:high"), "root_zone_temperature_c");
  assert.equal(alertMetricKey("farm-wasabi-a:zone-b:irrigation-flow:crop-risk"), "irrigation_flow_l_min");
  assert.equal(alertMetricKey("weird"), null);
});

test("alerts of the second zone are read as closely as those of the first, and two of them stay two", () => {
  const b = { zoneId: "zone-b" };
  const items = buildBrief({
    ...quiet,
    alerts: [
      { id: "farm-wasabi-a:zone-b:root_zone_temperature_c:threshold:high", severity: "warning", title: "근권 온도 경보", detail: "", kind: "crop_risk", zoneId: "zone-b" },
      { id: "farm-wasabi-a:zone-b:supply_ec_ds_m:threshold:high", severity: "warning", title: "공급 EC 경보", detail: "", kind: "crop_risk", zoneId: "zone-b" },
      { id: "farm-wasabi-a:zone-b:irrigation-flow:crop-risk", severity: "critical", title: "관수 유량 경보", detail: "펌프가 작동 중이지만 관수 유량이 낮습니다. 필터와 관수 라인을 점검하세요.", kind: "crop_risk", zoneId: "zone-b" },
    ],
    metrics: [metric("root_zone_temperature_c", "근권 온도", "22.1", "°C", { status: "warning", ...b }), metric("supply_ec_ds_m", "공급 EC", "3.12", "dS/m", { status: "warning", ...b }), metric("irrigation_flow_l_min", "관수 유량", "0.4", "L/min", { status: "warning", ...b })],
    thresholds: [{ metric: "root_zone_temperature_c", lower: 15, upper: 18 }, { metric: "supply_ec_ds_m", lower: 1.6, upper: 2.6 }],
    actuators: [device("zone-b:root_zone_chiller", "root_zone_chiller", "근권 냉각기", "off", { reportedValue: false, ...b }), device("zone-b:irrigation_pump", "irrigation_pump", "관수 펌프", "on", { reportedValue: true, ...b })],
  });
  assert.deepEqual(items.map((i) => i.what), ["관수 유량 낮음", "근권 온도 높음", "공급 EC 높음"]);
  assert.match(items[0].why, /펌프가 가동 중인데도 벗어나 있어/);
  assert.equal(items[1].why, "22.1°C로 기준 15.0~18.0°C보다 높습니다. 냉각기가 정지 상태입니다.");
  assert.deepEqual(items[1].anchor, { kind: "device", zoneId: "zone-b", deviceKey: "zone-b:root_zone_chiller" });
});

test("a sensor fault is told apart from a real change by the other sensors of the zone", () => {
  const [item] = buildBrief({
    ...quiet,
    alerts: [{ id: "farm-wasabi-a:air_temperature_c:sensor-health", severity: "critical", title: "재배실 온도 센서 건전성 경보", detail: "", kind: "sensor_health", zoneId: "zone-a", occurredAt: "2026-09-28T00:00:00Z" }],
    metrics: [
      metric("air_temperature_c", "재배실 온도", "64.9992", "°C", { status: "warning", quality: "suspect" }),
      metric("root_zone_temperature_c", "근권 온도", "16.0008", "°C"),
      metric("relative_humidity_pct", "상대 습도", "71.9992", "%"),
    ],
    actuators: [device("zone-a:air_temperature_sensor_reset", "air_temperature_sensor_reset", "재배실 온도 센서 재보정", "normal"), device("zone-a:heater", "heater", "난방", "on", { mode: "scheduled", effectiveValue: true })],
  });
  assert.equal(item.what, "재배실 온도 센서 이상 의심");
  assert.equal(item.tone, "danger");
  assert.match(item.why, /65\.0°C는 온실에서 나오기 어려운 값/);
  assert.match(item.why, /근권 온도 16\.0°C, 상대 습도 72%에는 이상 표시가 없어 실제 환경보다 센서 문제/);
  assert.match(item.why, /점검 전까지 이 값으로 설비를 조절하지 않습니다/);
  // What goes on by itself on the doubted reading is said right after it, where nobody has to open anything.
  assert.match(item.why, /어려운 값입니다\. 난방은 예약대로 가동 중이니 현장에서 확인하세요\. 같은 구역/);
  // Pinned on the sensor itself, and the question is one the growing guides answer.
  assert.deepEqual(item.anchor, { kind: "device", zoneId: "zone-a", deviceKey: "zone-a:air_temperature_sensor_reset" });
  assert.equal(item.ask, "온도 센서 고장 점검 방법");
  assert.equal(item.alertId, "farm-wasabi-a:air_temperature_c:sensor-health");
});

test("a reading out of range names the device that moves it and whether it runs", () => {
  const input: BriefInput = {
    ...quiet,
    alerts: [{ id: "farm-wasabi-a:root_zone_temperature_c:threshold:high", severity: "warning", title: "근권 온도 경보", detail: "", kind: "crop_risk", zoneId: "zone-a" }],
    metrics: [metric("root_zone_temperature_c", "근권 온도", "22.1", "°C", { status: "warning" })],
    thresholds: [{ metric: "root_zone_temperature_c", lower: 15, upper: 18 }],
    actuators: [device("zone-a:root_zone_chiller", "root_zone_chiller", "근권 냉각기", "off", { reportedValue: false })],
  };
  const [off] = buildBrief(input);
  assert.equal(off.what, "근권 온도 높음");
  assert.equal(off.why, "22.1°C로 기준 15.0~18.0°C보다 높습니다. 냉각기가 정지 상태입니다.");
  assert.equal(off.todo, "냉각기 조절");
  assert.equal(off.anchor?.kind, "device");
  assert.equal(off.ask, "고추냉이 근권 온도 높을 때 관리");
  const [on] = buildBrief({ ...input, actuators: [device("zone-a:root_zone_chiller", "root_zone_chiller", "근권 냉각기", "on", { reportedValue: true })] });
  assert.match(on.why, /냉각기가 가동 중인데도 벗어나 있어/);
  assert.equal(on.todo, "냉각기 확인");
});

test("no connection comes first and nothing is claimed from stale values", () => {
  const items = buildBrief({ ...quiet, connected: false, cycles: [{ bed_id: "bed-10", tier: 1, crop: "고추냉이", remaining_count: 8, planned_harvest_from: "2026-09-20", status: "growing" }] });
  assert.equal(items[0].id, "reconnect");
  assert.equal(items[0].anchor, null);
});

test("an example camera finding is marked as an example and asks a searchable question", () => {
  const camera = {
    id: "cam-a2", label_ko: "4번 베드 근접", label_en: "Bed 4 close-up", zone_id: "zone-a", bed_id: "bed-04", col: 0, row: 0, angle: 0, image: "", summary_ko: "", summary_en: "",
    questions: [{ id: "q1", question_ko: "잎 끝이 황변하고 있습니까?", question_en: "", decision: "answer", answer_ko: "예, 앞쪽 잎의 가장자리에 황변이 보입니다.", answer_en: "", reason_ko: "", reason_en: "", confidence: 0.99, box: null, alert: true, finding_ko: "잎 가장자리 황변", ask_ko: "고추냉이 잎이 누렇게 변하는 원인" }],
  } as DemoCamera;
  const [item] = buildBrief({ ...quiet, cameras: [camera] });
  assert.equal(item.what, "4번 베드 잎 가장자리 황변");
  assert.equal(item.example, true);
  assert.match(item.why, /확신도 99%/);
  assert.equal(item.ask, "고추냉이 잎이 누렇게 변하는 원인");
  assert.deepEqual(item.askAt, { zoneId: "zone-a", bedId: "bed-04" });
  // Abstentions never raise an item.
  const abstain = { ...camera, questions: [{ ...camera.questions[0], decision: "abstain" as const }] };
  assert.equal(buildBrief({ ...quiet, cameras: [abstain] }).length, 0);
});

test("an answer rewritten after a sensor change is reported with how much changed", () => {
  const [item] = buildBrief({
    ...quiet,
    turns: [{ id: "t1", status: "complete", recordedAt: "2026-09-28T00:50:00Z", queryContext: { bedId: "bed-04", selectedSourceIds: [], includeSimulationContext: true, selectedZoneIds: ["zone-a"], zoneScopeMode: "focused", sourceVisibility: "public" }, stateReview: { mode: "selective", status: "updated", baseline_revision: 3, previous_response_id: "r0", refresh_count: 1, changed_units: ["state"], units: [] } }],
  });
  assert.equal(item.what, "4번 베드 답변을 새 값으로 고침");
  assert.match(item.why, /답에서 1곳을 다시 확인하고 고쳤습니다/);
  assert.deepEqual(item.anchor, { kind: "bed", zoneId: "zone-a", bedId: "bed-04" });
});

test("overdue and near harvests are pinned to their bed", () => {
  const items = buildBrief({ ...quiet, cycles: [
    { bed_id: "bed-10", tier: 1, crop: "고추냉이", remaining_count: 8, planned_harvest_from: "2026-09-20", status: "growing" },
    { bed_id: "bed-04", tier: 1, crop: "고추냉이", remaining_count: 24, planned_harvest_from: "2026-12-20", status: "growing" },
  ] });
  assert.equal(items.length, 1);
  assert.equal(items[0].what, "10번 베드 수확 예정일 지남");
  assert.deepEqual(items[0].anchor, { kind: "bed", zoneId: "zone-b", bedId: "bed-10" });
  // No form changes a planned date, so the item never asks for that.
  assert.equal(items[0].why, "1단 고추냉이 8포기, 예정일 09.20. 수확했으면 기록을 남기세요.");
  const [window] = buildBrief({ ...quiet, cycles: [{ bed_id: "bed-10", tier: 1, crop: "고추냉이", remaining_count: 8, planned_harvest_from: "2026-09-18", planned_harvest_to: "2026-09-30", status: "growing" }] });
  assert.equal(window.why, "1단 고추냉이 8포기, 예정일 09.18~09.30.");
});

test("the AI alert analysis gives its first check and first adjustment line", () => {
  const warning = "**현재 상황**\n- 경보: 활성.\n\n**우선 점검**\n1. 재배실 온도 64.9992°C 관측은 **계측 이상**으로 판단됩니다.\n2. 배선 점검.\n\n**조정 제안**\n- 센서값이 검증되기 전에는 환경장치 조정을 실행하지 마세요.\n\n**운영 원칙**\n- 원칙.";
  // What the server writes around it, the alert said again and the standing rule, is left out.
  assert.deepEqual(analysisParts(farmWords(warning, zoneLabel)), [
    { title: "우선 점검", lines: ["재배실 온도 65°C 관측은 계측 이상으로 판단됩니다.", "배선 점검."] },
    { title: "조정 제안", lines: ["센서값이 검증되기 전에는 환경장치 조정을 실행하지 마세요."] },
  ]);
  assert.deepEqual(analysisParts("no sections"), [{ title: "", lines: ["no sections"] }]);
});

test("an English analysis is read by its English labels, as the model may translate them", () => {
  const english = "**현재 상황**\n- 경보: 활성.\n\n**Priority checks**\n1. Check the sensor wiring first.\n\n**Adjustment suggestions**\n- Do not change heating on the suspect reading.\n\n**Needs confirmation**\n- None.";
  assert.deepEqual(analysisParts(english).map((p) => [p.title, p.lines[0]]), [
    ["우선 점검", "Check the sensor wiring first."], ["조정 제안", "Do not change heating on the suspect reading."], ["확인 필요", "None."],
  ]);
  // A Korean label with an English body still reads.
  assert.deepEqual(analysisParts("**우선 점검**\n1. Check drain EC."), [{ title: "우선 점검", lines: ["Check drain EC."] }]);
});

test("a camera record says where it is once and what was read once", () => {
  const event = { id: "e1", checkId: "aisle", cameraId: "cam-a1", cameraTitle: "A구역 통로", zoneId: "zone-a", bedId: null, title: "통로 막힘 확인", text: "수레가 통로의 일부를 차지합니다.", ask: null, synthetic: true, createdAt: "2026-09-27T00:00:00Z" };
  const [aisle] = buildBrief({ ...quiet, cameraEvents: [event] });
  assert.deepEqual([aisle.what, aisle.why], ["A구역 통로 막힘 확인", "수레가 통로의 일부를 차지합니다."]);
  assert.equal(placeAndTitle("Zone A aisle", "Aisle blocked", ": "), "Zone A aisle blocked");
  assert.equal(placeAndTitle("Entrance", "Person entering", ": "), "Entrance: Person entering");
});

test("a forecast value that did not come is not read as zero", () => {
  const weather = (day: { t_max: number | null; t_min: number | null; precip_mm: number | null }) => ({
    configured: true as const, available: true as const, label: "제주", latitude: 33.45, longitude: 126.56, source: "Open-Meteo", fetched_at: "2026-09-28T00:00:00Z", reference_only: true as const,
    days: [{ date: "2026-09-28", t_max: 20, t_min: 15, precip_mm: 0, rh_max: 80 }, { date: "2026-09-29", rh_max: 90, ...day }],
  });
  const thresholds = [{ metric: "air_temperature_c", lower: 10, upper: 20 }];
  const ids = (day: Parameters<typeof weather>[0]) => buildBrief({ ...quiet, thresholds, weather: weather(day) }).map((i) => i.id);
  // Null compared as 0 used to raise a cold warning "최저 null°C".
  assert.deepEqual(ids({ t_max: null, t_min: null, precip_mm: null }), []);
  assert.deepEqual(ids({ t_max: 27.5, t_min: 6, precip_mm: 40 }), ["weather:hot:2026-09-29", "weather:cold:2026-09-29", "weather:rain:2026-09-29"]);
});

test("the brief reads in English", () => {
  setLang("en");
  try {
    const [item] = buildBrief({
      ...quiet,
      alerts: [{ id: "farm-wasabi-a:root_zone_temperature_c:threshold:high", severity: "warning", title: "근권 온도 경보", detail: "", kind: "crop_risk", zoneId: "zone-a" }],
      metrics: [metric("root_zone_temperature_c", "근권 온도", "22.1", "°C", { status: "warning" })],
      thresholds: [{ metric: "root_zone_temperature_c", lower: 15, upper: 18 }],
      actuators: [device("zone-a:root_zone_chiller", "root_zone_chiller", "근권 냉각기", "off", { reportedValue: false })],
    });
    assert.equal(item.what, "Root-zone temperature high");
    assert.equal(item.todo, "Adjust chiller");
    const [harvest] = buildBrief({ ...quiet, cycles: [{ bed_id: "bed-10", tier: 1, crop: "고추냉이", remaining_count: 1, planned_harvest_from: "2026-09-18", planned_harvest_to: "2026-09-20", status: "growing" }] });
    assert.equal(harvest.why, "Tier 1, wasabi, 1 plant, planned 09.18 to 09.20. If it was harvested, record it.");
    assert.deepEqual([townName("제주"), townName("우리 집")], ["Jeju", "우리 집"]);
  } finally {
    setLang("ko");
  }
});

test("server wording is shown with the layout's zone names", () => {
  assert.equal(
    farmWords("1구역 활성 critical 경보에 대응합니다. 2구역과 12구역은 그대로.", zoneLabel),
    "A구역 활성 긴급 경보에 대응합니다. B구역과 12구역은 그대로.",
  );
  assert.equal(farmWords("재배실 온도 64.9992°C, 시범 운영 recipe 상한", zoneLabel), "재배실 온도 65°C, 시범 운영 재배 기준 상한");
  assert.equal(farmWords("공급 EC가 시범 recipe를 벗어나면 recipe와 비교합니다. 잎 생산 recipe이므로 그대로 둡니다.", zoneLabel), "공급 EC가 시범 재배 기준을 벗어나면 재배 기준과 비교합니다. 잎 생산 재배 기준이므로 그대로 둡니다.");
  assert.equal(farmWords("Current status: Zone 2, Zone 1 and Zone 12", (id) => (id === "zone-a" ? "Zone A" : "Zone B")), "Current status: Zone B, Zone A and Zone 12");
});

test("a change without a result stands on the equipment's report, and cannot be put away for the day", () => {
  const id = "pending:zone-a:side_vent";
  const input: BriefInput = { ...quiet, actuators: [device("side_vent", "side_vent", "측창", "15%")], pending: [{ target: "side_vent", zoneId: "zone-a" }] };
  // An earlier version let it be hidden, and kept that for the day.
  const item = buildBrief({ ...input, hidden: [id] }).find((i) => i.id === id);
  assert.ok(item);
  assert.deepEqual(item.sources, ["device"]);
  assert.equal(canHide(item), false);
  assert.equal(isPutAway(item, [id]), false);
  assert.equal(canHide({ go: "reconnect" }), false);
  assert.equal(canHide({ go: "device", alertId: "a" }), false);
  assert.equal(isPutAway({ id: "harvest", go: "harvest" }, ["harvest"]), true);
});

test("a forecast of the day after tomorrow is said too, each kind once", () => {
  const day = (date: string, t_max: number, t_min: number, precip_mm = 0) => ({ date, t_max, t_min, precip_mm, rh_max: 80 });
  const weather = {
    configured: true as const, available: true as const, label: "제주", latitude: 33.45, longitude: 126.56, source: "Open-Meteo", fetched_at: "2026-12-24T00:00:00Z", reference_only: true as const,
    days: [day("2026-12-24", 12, 4), day("2026-12-25", 11, 8), day("2026-12-26", 9, 2, 35)],
  };
  const items = buildBrief({ ...quiet, thresholds: [{ metric: "air_temperature_c", lower: 6, upper: 20 }], weather });
  assert.deepEqual(items.map((i) => i.what), ["모레 최저 2°C 예보", "모레 비 35mm 예보"]);
});

test("a reading on its way out is said before the alert, and an open alert says it alone", () => {
  const found = { bound: "upper" as const, limit: 20, hours: 1.4, perHour: 0.8, zoneId: "zone-b", metric: { key: "air_temperature_c", label: "재배실 온도", unit: "°C", value: "18.9004" } };
  const [item] = buildBrief({ ...quiet, outlooks: [found] });
  assert.deepEqual([item.id, item.tone, item.what], ["outlook:zone-b:air_temperature_c", "info", "재배실 온도 약 1시간 반 뒤 상한"]);
  assert.equal(item.why, "지금 18.9°C이고 한 시간에 0.8°C씩 오릅니다. 이대로면 약 1시간 반 뒤 기준 상한 20.0°C에 닿습니다.");
  const alerts = [{ id: "farm-wasabi-a:zone-b:air_temperature_c:threshold:high", severity: "warning" as const, title: "온도 경보", detail: "", kind: "crop_risk" as const, zoneId: "zone-b" }];
  assert.equal(buildBrief({ ...quiet, alerts, outlooks: [found] }).some((i) => i.id.startsWith("outlook:")), false);
});

test("a harvest that is due says what it may give", () => {
  const cycles = [{ bed_id: "bed-10", tier: 1, crop: "고추냉이", remaining_count: 24, planned_harvest_from: "2026-09-18", planned_harvest_to: "2026-09-20", status: "growing" as const }];
  assert.match(buildBrief({ ...quiet, cycles, expected: () => "0.96~1.9 kg" })[0].why, /예정일 09\.18~09\.20\. 예상 수확량 0\.96~1\.9 kg\. 수확했으면 기록을 남기세요\.$/);
});
