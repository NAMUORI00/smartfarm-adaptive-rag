import assert from "node:assert/strict";
import { test } from "node:test";
import type { BriefItem } from "./farmer/ai-brief.ts";
import { analysisParts, briefOrder, forecastDays, lasted, openingsNow, placedWhat, preparations, reasonParts, sinceLine, unplacedWhat } from "./farmer/console/brief-lines.ts";
import { countText, fitLines, handoverSections, handoverText, harvestRows, newRows, noteOnPaper, printedLines, readHandover, rowsWithin, readingsNote, zoneTable } from "./farmer/console/handover-record.ts";
import type { HandoverSectionId, HandoverSource } from "./farmer/console/handover-record.ts";
import { checkId } from "./farmer/console/field-check.ts";
import type { FieldCheck } from "./farmer/console/field-check.ts";
import { incidents } from "./farmer/console/incidents.ts";
import { getLang, setLang } from "./farmer/i18n.ts";
import { standingAlerts, weekChanges, workGroups, workPlan } from "./farmer/report-lines.ts";

const now = Date.parse("2026-12-22T05:00:00Z"); // 14:00 in Korea
const ago = (hours: number) => new Date(now - hours * 3600_000).toISOString();
const zoneLabel = (id: string) => (id === "zone-a" ? "A구역" : id === "zone-b" ? "B구역" : id);

const item = (over: Partial<BriefItem> & Pick<BriefItem, "id" | "what">): BriefItem => ({
  tone: "attention", priority: 50, why: "", todo: "화면 보기", go: "camera", anchor: null, ask: null, sources: ["sensor"], ...over,
} as BriefItem);
const sensor = item({ id: "alert:zone-a:sensor", what: "재배실 온도 센서 이상 의심", tone: "danger", priority: 95, alertId: "farm:air_temperature_c:sensor-health", since: ago(275), todo: "센서 점검", go: "sensor", anchor: { kind: "device", zoneId: "zone-a", deviceKey: "zone-a:sensor" } });
const aisle = item({ id: "camera-event:1", what: "A구역 통로 막힘 확인", example: true, since: ago(70), anchor: { kind: "camera", zoneId: "zone-a", cameraId: "c1", bedId: null } });
const leaf = item({ id: "camera-event:2", what: "4번 베드 잎 변색 확인", example: true, anchor: { kind: "camera", zoneId: "zone-a", cameraId: "c2", bedId: "bed-04" } });
const harvest = item({ id: "harvest:bed-10", what: "10번 베드 수확 예정일 지남", todo: "수확 기록", go: "harvest", anchor: { kind: "bed", zoneId: "zone-b", bedId: "bed-10" } });
const rain = item({ id: "weather:rain:2026-12-23", what: "내일 비 40mm 예보", tone: "info", ref: "weather", go: "ask", todo: "대비 방법 묻기" });
const beds = [{ id: "bed-04", label: "4번 베드", zone_id: "zone-a", position: { x: 1.4, z: -1.2 } }, { id: "bed-10", label: "10번 베드", zone_id: "zone-b", position: { x: 1.4, z: 0 } }, { id: "bed-11", label: "11번 베드", zone_id: "zone-b", position: { x: 2.8, z: 0 } }];
const stops = workPlan([sensor, aisle, leaf, harvest, rain], beds as never[], ["zone-a", "zone-b"]);

const percent = { valueType: "percentage", minimum: 0, maximum: 100, step: 5 };
const metric = (key: string, label: string, zoneId: string, value: string, unit = "°C", quality = "good") => ({ key, label, zoneId, value, unit, quality, status: "normal", observedAt: ago(0) });
const machine = (key: string, target: string, label: string, zoneId: string, over: Record<string, unknown> = {}) => ({ key: `${zoneId}:${key}`, target, label, zoneId, mode: "manual", state: "off", health: "normal", effectiveValue: false, reportedValue: false, capability: null, feedbackAt: ago(5), ...over });
const cycle = (bed: string, from: string, to: string, harvests: { weight_kg: number; harvested_at: string }[] = []) => ({ id: `cycle-${bed}`, bed_id: bed, tier: 1, crop: "고추냉이", cultivar: "달마", remaining_count: 24, planned_harvest_from: from, planned_harvest_to: to, status: "growing", harvests });
const change = (id: string, hours: number, over: Record<string, unknown> = {}) => ({ id, createdAtIso: ago(hours), target: "root_zone_chiller", zoneId: "zone-b", device: "A동 2구역 · 근권 냉각기", requestedValue: "냉각 켜기", status: "approved", executionStatus: "applied_to_simulator", origin: null, advisorRunId: null, verification: { outcome: "device_applied", requestedValue: true }, ...over });
const event = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, check_id: "", title, title_en: "", status: "new", outcome: null, created_at: ago(70), history: [], zone_id: "zone-a", bed_id: null, synthetic: true, ...over });
const kase = (over: Record<string, unknown> = {}) => ({ id: "case-1", occurrenceId: "occ-1", alertId: "farm:air_temperature_c:sensor-health", title: "재배실 온도 센서 건전성 경보", severity: "critical", zoneId: "zone-a", status: "needs_action", openedAt: ago(275), acknowledgedAt: null, resolvedAt: null, actions: [], ...over });

const source = (over: Record<string, unknown> = {}): HandoverSource => ({
  farmName: "고추냉이 고설베드 A동", zones: [{ id: "zone-a", label: "A구역" }, { id: "zone-b", label: "B구역" }], beds, connected: true,
  thresholds: [{ metric: "air_temperature_c", lower: 6, upper: 20 }],
  snapshot: {
    metrics: [metric("air_temperature_c", "재배실 온도", "zone-a", "65.0", "°C", "bad"), metric("air_temperature_c", "재배실 온도", "zone-b", "18.0"), metric("root_zone_temperature_c", "근권 온도", "zone-b", "16.0")],
    alerts: [
      { id: "farm:air_temperature_c:sensor-health", occurrenceId: "occ-1", title: "재배실 온도 센서 건전성 경보", detail: "온도 센서 값이 물리 허용 범위를 벗어났습니다.", severity: "critical", status: "new", kind: "sensor_health", zoneId: "zone-a", occurredAt: ago(274) },
      { id: "farm:air_temperature_c:data-quality", occurrenceId: "occ-2", title: "재배실 온도 센서 건전성 경보", detail: "", severity: "warning", status: "new", kind: "sensor_health", zoneId: "zone-a", occurredAt: ago(275) },
    ],
    actuators: [
      machine("fan", "ventilation_fan", "환기팬", "zone-b", { feedbackAt: ago(725), state: "100%", effectiveValue: 100, capability: percent }), machine("chiller", "root_zone_chiller", "근권 냉각기", "zone-b", { state: "on", effectiveValue: true }),
      machine("sensor", "air_temperature_sensor_reset", "온도 센서", "zone-a"), machine("heater", "heater", "난방", "zone-a", { mode: "scheduled" }),
    ],
  },
  cycles: [cycle("bed-10", "2026-12-09", "2026-12-19", [{ weight_kg: 1.2, harvested_at: ago(3) }, { weight_kg: 9, harvested_at: ago(100) }]), cycle("bed-11", "2026-12-12", "2026-12-22"), cycle("bed-04", "2027-02-01", "2027-02-10")],
  approvals: [change("now", 1), change("ai", 2, { advisorRunId: "run-1", requestedValue: "냉각 끄기", verification: { outcome: "unrecovered", requestedValue: false } }), change("old", 30)],
  cases: [kase()], patrol: [event("1", "통로 막힘 확인"), event("2", "잎 변색 확인", { bed_id: "bed-04" }), event("3", "바닥 물 고임 확인", { status: "resolved", outcome: "handled", history: [{ at: ago(200), label: "현장 조치 완료" }] })],
  stops, done: [], weather: null, ...over,
}) as unknown as HandoverSource;
const range = { from: now - 12 * 3600_000, now };
/** A tick as an older version kept it, without its hour. */
const tick = (id: string) => ({ id, at: null, text: "" });
const part = (id: HandoverSectionId, over: Record<string, unknown> = {}) => handoverSections(source(over), [], [], range).find((s) => s.id === id)!;

test("how long a thing has lasted is counted in whole units and never guessed", () => {
  assert.equal(lasted(ago(275), now), "11일째");
  assert.equal(lasted(ago(5.9), now), "5시간째");
  assert.equal(lasted(ago(0.2), now), "12분째");
  assert.equal(lasted(null, now), null);
  assert.equal(sinceLine("not a time", now), null);
  assert.equal(sinceLine(ago(275), now), "12.11 03:00부터, 11일째");
});

test("an urgent alert somebody has seen stays above everything that is not urgent", () => {
  const seen = { ...sensor, acknowledgedAt: ago(1), priority: 30 };
  const unseen = item({ id: "alert:zone-b:crop", what: "근권 온도 높음", tone: "danger", alertId: "x" });
  const offline = item({ id: "reconnect", what: "농장 데이터 수신 끊김", go: "reconnect" });
  const ordered = briefOrder([aisle, unseen, rain, harvest, seen, offline]);
  assert.deepEqual(ordered.map((i) => i.id), ["reconnect", "alert:zone-b:crop", "alert:zone-a:sensor", "camera-event:1", "harvest:bed-10", "weather:rain:2026-12-23"], "a forecast stands under a bed past its dates");
  assert.deepEqual(briefOrder(ordered), ordered, "ordering an ordered list changes nothing");
});

test("a conclusion says where it is once, whichever heading it stands under", () => {
  assert.equal(placedWhat(sensor, zoneLabel), "A구역 재배실 온도 센서 이상 의심");
  assert.equal(placedWhat(aisle, zoneLabel), "A구역 통로 막힘 확인");
  assert.equal(placedWhat(harvest, zoneLabel), "10번 베드 수확 예정일 지남");
  assert.equal(placedWhat(leaf, zoneLabel), "4번 베드 잎 변색 확인");
  assert.equal(unplacedWhat(aisle, zoneLabel), "통로 막힘 확인");
  assert.equal(unplacedWhat(rain, zoneLabel), "내일 비 40mm 예보");
  setLang("en");
  try {
    const door = item({ id: "camera-event:3", what: "Entrance: Person entering", anchor: { kind: "camera", zoneId: "zone-b", cameraId: "c3", bedId: null } });
    assert.equal(placedWhat(door, zoneLabel), "Zone B, Entrance: Person entering");
    assert.equal(placedWhat({ ...sensor, what: "Room temperature sensor suspect" }, zoneLabel), "Zone A: Room temperature sensor suspect");
  } finally { setLang("ko"); }
});

test("the open card gives one or two short sentences and keeps the rest for later", () => {
  assert.deepEqual(reasonParts("수신값 65.0°C는 온실에서 나오기 어려운 값입니다. 같은 구역 근권 온도 18.0°C, 상대 습도 72%에는 이상 표시가 없어 실제 환경보다 센서 문제로 보입니다. 점검 전까지 이 값으로 설비를 조절하지 않습니다."), {
    lead: "수신값 65.0°C는 온실에서 나오기 어려운 값입니다.",
    rest: "같은 구역 근권 온도 18.0°C, 상대 습도 72%에는 이상 표시가 없어 실제 환경보다 센서 문제로 보입니다. 점검 전까지 이 값으로 설비를 조절하지 않습니다.",
  });
  assert.equal(reasonParts("장치가 보고를 보내지 않습니다. 전원과 통신을 확인하세요.").rest, "");
});

test("the AI analysis is shown in headed parts, without its marks and without what the item has said", () => {
  const frame = "**현재 상황**\n- 재배실 온도 센서 건전성 경보: 활성 상태입니다.\n\n", rule = "\n**운영 원칙**\n- 센서와 작업 이력을 먼저 확인하세요.";
  assert.deepEqual(analysisParts(`${frame}**우선 점검**\n1. 센서·배선 점검이 필요합니다.\n활성 경보와 장치 상태에 맞는 조정안을 아래에 준비했습니다. 사용자가 허용하면 장치에 반영합니다.\n3. **먼저** 전원 — 통신 순서로 봅니다.\n\n**조정 제안**\n- 센서 건전성 조정 카드가 현재 경보에 연결되는지 확인하세요.\n\n## 확인 필요\n\n${rule}`), [
    { title: "우선 점검", lines: ["센서, 배선 점검이 필요합니다.", "먼저 전원, 통신 순서로 봅니다."] },
    { title: "조정 제안", lines: ["센서 상태 조정안이 현재 경보에 연결되는지 확인하세요."] },
  ]);
  assert.deepEqual(analysisParts(frame + rule).map((p) => p.title), ["현재 상황", "운영 원칙"], "with nothing else in it, it is shown as it came");
  assert.deepEqual(analysisParts("전원을 확인하세요."), [{ title: "", lines: ["전원을 확인하세요."] }]);
});

const weather = (days: Record<string, number | null>[], over: Record<string, unknown> = {}) => ({ configured: true, available: true, label: "제주", source: "Open-Meteo", fetched_at: ago(0), reference_only: true, latitude: 0, longitude: 0, days: days.map((d, i) => ({ date: `2026-12-2${2 + i}`, ...d })), ...over }) as never;

test("the forecast marks only the cells that leave the farm's own range", () => {
  const air = [{ metric: "air_temperature_c", lower: 6, upper: 20 }] as never[];
  const days = forecastDays(weather([{ t_max: 20, t_min: 6, precip_mm: 0, rh_max: 99 }, { t_max: 20.5, t_min: 3.2, precip_mm: 39.7, rh_max: 98 }, { t_max: null, t_min: null, precip_mm: null, rh_max: null }]), air);
  assert.deepEqual(days.map((d) => d.day), ["오늘", "내일", "모레"]);
  assert.deepEqual([days[0].high.mark, days[0].low.mark, days[0].rain.mark, days[0].humidity.mark], [null, null, null, null]);
  assert.deepEqual([days[1].high.mark, days[1].low.mark, days[1].rain.mark, days[1].humidity.mark], ["기준 20 넘음", "기준 6 아래", "30 mm 이상", null]);
  assert.equal(days[2].high.text, "-");
  assert.deepEqual(preparations(days).map((p) => p.id), ["hot", "cold", "rain"]);
  assert.deepEqual(preparations(days.slice(0, 1)), []);
  assert.equal(forecastDays(weather([{ t_max: 40, t_min: 0, precip_mm: 0, rh_max: 50 }]), [])[0].high.mark, null, "without a range nothing is over it");
  assert.deepEqual(forecastDays({ configured: false } as never, air), []);
  assert.deepEqual(forecastDays(null, air), []);
});

test("the vents and the shade are read out as they stand, zone by zone", () => {
  const at = (target: string, label: string, value: number) => machine(target, target, label, "zone-a", { state: `${value}%`, effectiveValue: value, reportedValue: value, capability: percent });
  assert.deepEqual(openingsNow([at("shade_curtain", "차광 커튼", 92), at("roof_vent", "천창", 12)] as never[], ["zone-a", "zone-b"], zoneLabel), [{ zone: "A구역", text: "천창 12% 열림, 차광 92% 펼침" }]);
});

test("the day's walk keeps its numbers under the zone headings and leaves the weather to its table", () => {
  assert.deepEqual(stops.map((s) => s.id), ["alert:zone-a:sensor", "camera-event:2", "camera-event:1", "harvest:bed-10"]);
  const groups = workGroups(stops, ["camera-event:2"]);
  assert.deepEqual(groups.map((g) => [g.zoneId, g.stops.map((s) => s.n)]), [["zone-a", [1, 3]], ["zone-b", [4]]]);
});

test("the walk goes on to the nearest stop, and a camera counts where it hangs", () => {
  const house = Array.from({ length: 18 }, (_, i) => ({ id: `bed-${String(i + 1).padStart(2, "0")}`, zone_id: "", position: { x: i % 6, z: Math.floor(i / 6) } }));
  const hung = [{ id: "c1", col: -0.12, row: -0.12 }, { id: "c2", col: 4, row: 0.97 }, { id: "c3", col: 6.08, row: 3.08 }, { id: "c4", col: 0.62, row: 3.06 }];
  const camera = (id: string) => item({ id, what: id, anchor: { kind: "camera", zoneId: "zone-b", cameraId: id, bedId: null } });
  const bed = (id: string) => item({ id, what: id, go: "harvest", anchor: { kind: "bed", zoneId: "zone-b", bedId: id } });
  const order = (cameras?: typeof hung) => workPlan([leaf, camera("c4"), sensor, bed("bed-11"), aisle, camera("c3"), bed("bed-10")], house, ["zone-a", "zone-b"], cameras).map((s) => s.id);
  assert.deepEqual(order(hung), [sensor.id, aisle.id, leaf.id, "bed-10", "bed-11", "c3", "c4"]);
  assert.deepEqual(order(), [sensor.id, leaf.id, aisle.id, "bed-10", "bed-11", "c4", "c3"], "cameras whose place is not known come after the beds");
});

test("the handover lists open items first, then the records, without repeats", () => {
  const sections = handoverSections(source(), [], [], range);
  assert.deepEqual(sections.map((s) => s.id), ["alerts", "left", "done", "changes", "manual", "camera", "answers"]);
  const alerts = sections[0];
  assert.equal(alerts.rows.length, 1, "two alerts from one sensor are one fact");
  assert.equal(countText("alerts", alerts.rows.length), "1건");
  assert.equal(alerts.rows[0].text, "A구역 재배실 온도 센서 이상 의심", "the alert keeps the briefing's name");
  assert.equal(alerts.rows[0].detail, "12.11 03:00부터, 11일째, 이상 2가지, 설비 조작 1대 보류", "and what cannot be changed from here while it stands");
  assert.equal(alerts.rows[0].state, "미확인");
});

test("alerts of one fault are seen once every one of them is, and are handed over while they stay open", () => {
  const first = kase({ acknowledgedAt: ago(1) }), other = { id: "case-2", occurrenceId: "occ-2", severity: "warning", alertId: "farm:air_temperature_c:data-quality" };
  assert.equal(part("alerts", { cases: [first, kase(other)] }).rows[0].state, "미확인", "one of two is not the whole");
  const alerts = part("alerts", { cases: [first, kase({ ...other, acknowledgedAt: ago(0.5) })] });
  assert.equal(alerts.rows[0].state, "확인함 13:30");
  assert.equal(part("alerts", { cases: [kase({ status: "handoff", acknowledgedAt: ago(1) }), kase({ ...other, acknowledgedAt: ago(0.5) })] }).rows[0].state, "현장 점검 필요", "what still has to happen says more than that it was seen");
});

test("ticks move work from left to done, and example cameras are counted and not mixed in", () => {
  const left = part("left");
  assert.deepEqual(left.rows.map((r) => r.text), ["A구역 센서 점검", "10번 베드 1단 수확", "11번 베드 1단 수확"]);
  assert.deepEqual(left.rows.map((r) => r.detail), ["", "달마 24포기, 예정 12.09~12.19", "달마 24포기, 예정 12.12~12.22"], "the alert above has said what is wrong; a harvest carries its dates");
  assert.deepEqual(left.rows.map((r) => r.state), ["", "3일 지남", "오늘까지"]);
  assert.equal(left.summary, "예시 카메라 2건은 카메라 기록에");
  const ticked = { done: [tick("alert:zone-a:sensor")] };
  assert.deepEqual(part("left", ticked).rows.map((r) => r.text), ["10번 베드 1단 수확", "11번 베드 1단 수확"]);
  assert.deepEqual(part("left", { done: [tick("harvest:bed-10")] }).rows.map((r) => r.text), ["A구역 센서 점검", "11번 베드 1단 수확"], "a ticked bed leaves the list, bed 11 is still there without a stop of its own");
  assert.deepEqual(part("done", ticked).rows.map((r) => [r.text, r.state]), [["A구역 센서 점검", "완료 표시"], ["10번 베드 1단 수확 1.2 kg", "기록함"]]);
  const quiet = { ...source().snapshot!, alerts: [] };
  const cleared = part("done", { snapshot: quiet, cases: [kase({ status: "resolved", resolvedAt: ago(2) }), kase({ id: "case-2", occurrenceId: "occ-2", alertId: "farm:air_temperature_c:data-quality", status: "resolved", resolvedAt: ago(2.1) }), kase({ id: "case-3", occurrenceId: "occ-3", status: "resolved", openedAt: ago(400), resolvedAt: ago(300) })] });
  assert.deepEqual(cleared.rows.map((r) => [r.text, r.state]), [["A구역 재배실 온도 센서: 나오기 어려운 값", "경보 해소"], ["10번 베드 1단 수확 1.2 kg", "기록함"]]);
});

test("changes of the period carry who asked and how they ended", () => {
  const changes = part("changes");
  assert.deepEqual(changes.rows.map((r) => [r.text, r.detail, r.state]), [["B구역 냉각기 가동", "작업자 직접 요청", "적용 확인"], ["B구역 냉각기 정지", "AI 제안", "회복 안 됨"]]);
  assert.equal(changes.summary, "결과 확인 필요 1건");
});

test("machines left on manual are listed longest first, without the sensor's recalibration", () => {
  const manual = part("manual");
  assert.deepEqual(manual.rows.map((r) => [r.text, r.detail, r.state]), [["B구역 환기팬", "100% 가동", "30일째"], ["B구역 냉각기", "가동", "오늘부터"]]);
  assert.equal(manual.summary, "가장 오래된 것 30일째");
  assert.equal(countText("manual", manual.rows.length), "2대");
});

test("beds to harvest are those inside or past their registered dates, or due soon when asked", () => {
  assert.deepEqual(harvestRows(source(), now).map((r) => [r.text, r.state]), [["10번 베드 1단", "3일 지남"], ["11번 베드 1단", "오늘까지"]]);
  const near = source({ cycles: [cycle("bed-04", "2026-12-27", "2026-12-30")] });
  assert.equal(harvestRows(near, now).length, 0);
  assert.equal(harvestRows(near, now, 7)[0].state, "5일 뒤");
});

test("camera records keep their example mark, and one closed before the period is left out", () => {
  const camera = part("camera");
  assert.deepEqual(camera.rows.map((r) => r.text), ["A구역 통로 막힘 확인", "4번 베드 잎 변색 확인"]);
  assert.ok(camera.rows.every((r) => r.example));
  assert.equal(camera.summary, "모두 예시 카메라");
});

test("what was noted at a doubted sensor goes to the next shift, and a shift without a note has no such part", () => {
  const farm = source(), first = checkId(incidents(farm.snapshot!.alerts, farm.cases).find((i) => i.kind === "sensor_health")!);
  const check = (over: Partial<FieldCheck> = {}): FieldCheck => ({ id: first, zoneId: "zone-a", metric: "air_temperature_c", hand: 18.2, sensor: 65, parts: { body: "ok", wiring: "bad" }, memo: "", at: ago(30), ...over });
  const [open, old] = [check(), check({ id: "gone", at: ago(40) })];
  const sections = handoverSections(source({ checks: [open, old] }), [], [], range), rows = sections.find((s) => s.id === "checks")!.rows;
  assert.deepEqual(sections.slice(0, 3).map((s) => s.id), ["alerts", "checks", "left"], "it stands under the alert it is about");
  assert.equal(rows.length, 1, "a note older than the shift is passed on only while its alert is open");
  assert.equal(rows[0].text, "A구역 재배실 온도 센서");
  assert.equal(rows[0].detail, "휴대용 18.2 °C, 센서 65.0 °C. 이상 있음: 배선과 단자. 이상 없음: 센서 본체");
  assert.deepEqual([rows[0].state, rows[0].tone], ["5개 중 3개 적음", "attention"]);
  assert.equal(part("checks", { checks: [check({ id: "gone", at: ago(2), parts: {} })] }).rows[0].tone, "plain", "one written down within the shift is passed on");
  assert.ok(!handoverSections(source({ checks: [] }), [], [], range).some((s) => s.id === "checks"));
  const written = { at: ago(1), ids: rows.map((r) => r.id) };
  assert.equal(newRows(sections, written).has(rows[0].id), false);
  assert.equal(newRows(handoverSections(source({ checks: [check({ at: ago(0.5) })] }), [], [], range), written).size > 0, true, "written on after the last handover, it is new again");
});

test("without the farm's records the handover says only the parts it can know", () => {
  const since = [{ at: ago(1), kind: "recheck", text: "4번 베드 답변 다시 확인" }] as never[];
  const sections = handoverSections(null, since, [sensor, aisle, harvest], range);
  assert.deepEqual(sections.map((s) => s.id), ["alerts", "left", "changes", "camera", "answers"]);
  assert.deepEqual(sections.map((s) => s.rows.length), [1, 1, 0, 0, 1]);
  const [seen] = handoverSections(null, [], [{ ...sensor, acknowledgedAt: ago(1) }, harvest], range);
  assert.deepEqual(seen.rows.map((r) => r.state), ["확인함 13:00"], "an alert marked as seen is still handed over");
  assert.ok(!handoverSections(source({ snapshot: null }), [], [], range).some((s) => s.id === "alerts" || s.id === "manual"), "nothing is said of readings that have not arrived");
});

test("a record made without fresh readings says so", () => {
  assert.equal(readingsNote(source(), ago(0), now), "");
  assert.equal(readingsNote(source({ connected: false }), ago(2), now), "수신 끊김, 12:00 값");
  assert.match(readingsNote(source({ snapshot: null }), null, now), /받지 못해/);
  assert.match(handoverText([], { range, note: "수신 끊김, 12:00 값" }), /\n수신 끊김, 12:00 값\n/);
});

test("the zone table never writes down a doubted sensor's value", () => {
  const table = zoneTable(source(), ["air_temperature_c", "root_zone_temperature_c", "supply_ph"]);
  assert.deepEqual(table.columns.map((c) => [c.label, c.range]), [["재배실 온도", "6~20"], ["근권 온도", ""]]);
  assert.deepEqual(table.rows.map((r) => r.cells.map((c) => c.text)), [["센서 확인", "-"], ["18.0", "16.0"]]);
});

test("the last handover is remembered by its rows, and an older note by its time alone", () => {
  assert.deepEqual(readHandover(JSON.stringify({ at: ago(12), lines: ["지난 글"] })), { at: ago(12), ids: [] });
  assert.equal(readHandover("{broken"), null);
  assert.equal(readHandover(null), null);
  const sections = handoverSections(source(), [], [], range);
  const ids = sections.flatMap((s) => s.rows.map((r) => r.id));
  assert.equal(newRows(sections, { at: ago(12), ids: [] }).size, 0, "an unknown list marks nothing as new");
  assert.deepEqual([...newRows(sections, { at: ago(12), ids: ids.filter((id) => id !== "change:now") })], ["change:now"]);
});

test("one sheet shortens the longest part first and never cuts a part below its least", () => {
  assert.deepEqual(fitLines([1, 3, 0, 2], 24), [1, 3, 0, 2]);
  const cut = fitLines([1, 20, 3, 12], 24);
  assert.deepEqual([cut[0], cut[2]], [1, 3]);
  assert.ok(cut.reduce((sum, n, i) => sum + n + (n < [1, 20, 3, 12][i] ? 1 : 0), 0) <= 24);
  assert.deepEqual(fitLines([30, 30, 30], 1, [], [5, 3]), [5, 3, 1]);
  assert.equal(fitLines([1, 9], 8, [4, 1])[1], 3, "a part's own name can be taller than its rows");
  assert.deepEqual(fitLines([6, 2], 7), [4, 2], "the line that says what was left out takes a row itself");
  assert.deepEqual(fitLines([2, 2], 3), [2, 2], "two rows are never cut to one row and a line about the other");
  assert.equal(printedLines("가".repeat(45), 44), 2);
  assert.equal(printedLines("한 줄\n두 줄", 44), 2);
  assert.equal(rowsWithin([1, 2, 2, 2], 5), 3, "long rows count for what they take");
  assert.equal(rowsWithin([3, 1], 1), 1, "the first row always stays");
  assert.equal(rowsWithin([1, 1], 5), 2);
  assert.equal(noteOnPaper(" 펌프 확인\n측창 확인 ", 50, 8), "펌프 확인\n측창 확인", "a short note keeps its lines");
  assert.equal(noteOnPaper(Array(9).fill("펌프").join("\n"), 50, 8), Array(9).fill("펌프").join(" / "), "a long list runs on");
});

test("the week lists its changes and the alerts that still stand", () => {
  const changes = weekChanges(source().approvals, zoneLabel, now);
  assert.deepEqual(changes.map((c) => [c.where, c.text, c.result, c.by]), [["B구역", "냉각기 가동", "적용 확인", "작업자 직접"], ["B구역", "냉각기 정지", "회복 안 됨", "AI 제안"], ["B구역", "냉각기 가동", "적용 확인", "작업자 직접"]]);
  assert.equal(weekChanges(source({ approvals: [change("old", 200)] }).approvals, zoneLabel, now).length, 0);
  const second = kase({ id: "case-2", occurrenceId: "occ-2", alertId: "farm:air_temperature_c:data-quality", openedAt: ago(276) });
  assert.deepEqual(standingAlerts([kase(), second, kase({ id: "case-3", occurrenceId: "occ-3", status: "resolved", openedAt: ago(400), resolvedAt: ago(300) })] as never[]), { count: 1, since: ago(276) }, "two alerts of one sensor are one, as everywhere else");
});

test("the copied record holds every row and the note, in either language, without middle dots or long dashes", () => {
  const before = getLang();
  try {
    for (const lang of ["ko", "en"] as const) {
      setLang(lang);
      const sections = handoverSections(source({ done: [tick("harvest:bed-10")] }), [], [], range);
      const text = handoverText(sections, { farmName: source().farmName, range, memo: "  펌프는 멈춰 두었습니다.  " });
      assert.doesNotMatch(text, /·|—/);
      assert.equal(text.split("\n").filter((l) => l.startsWith("- ")).length, sections.reduce((n, s) => n + s.rows.length, 0));
      assert.ok(text.endsWith("펌프는 멈춰 두었습니다."));
      assert.match(text, lang === "ko" ? /^교대 인수인계, 고추냉이 고설베드 A동\n2026\.12\.22 02:00~14:00\n/ : /^Shift handover, .*\n2026\.12\.22 02:00 to 14:00\n/);
      assert.match(text, lang === "ko" ? /통로 막힘 확인 \(예시\)/ : /\(example\)/);
    }
  } finally { setLang(before); }
});
