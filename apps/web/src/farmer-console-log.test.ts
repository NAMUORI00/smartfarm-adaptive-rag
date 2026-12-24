import assert from "node:assert/strict";
import { test } from "node:test";
import { getLang, setLang } from "./farmer/i18n.ts";
import { csvText, fileName, fileStamp, partName } from "./farmer/console/book-csv.ts";
import { ageText, countText, firstAlert, incidentName, incidents, incidentSteps, incidentState, incidentWith, openIncidents, readAlertId, recurrence, recurrenceText, sameSensor, sinceText, spanOf, stoppedBy, stoppedText } from "./farmer/console/incidents.ts";
import { answerHead, around, changeBefore, joinCsv, logCsv, readingsOf, sameMachine } from "./farmer/console/log-detail.ts";
import { byDay, cameraState, cropRecords, filterRows, latestFirst, logRows, rowWith, seenAgain, spanOfDays } from "./farmer/console/log-rows.ts";
import type { LogRow } from "./farmer/console/log-rows";
import { capital, changeResult, changeText, dayHead, lasted, plainValue } from "./farmer/console/log-words.ts";

// The farm's own records of late September: one sensor in zone A set off two rules twice, with a recalibration between.
const kase = (id: string, alertId: string, openedAt: string, resolvedAt: string | null, over: Record<string, unknown> = {}) => ({
  id: `case:${id}`, incidentId: `incident-${id}`, alertId, occurrenceId: id, title: "", zoneId: alertId.includes("zone-b") ? "zone-b" : "zone-a", severity: "warning",
  status: resolvedAt ? "resolved" : "needs_action", recoveryVerdict: "not_measured", openedAt, lastObservedAt: resolvedAt ?? openedAt, acknowledgedAt: null, resolvedAt,
  expectedOutcome: "", observedOutcome: "", nextAction: "", evidence: [], actions: [], timeline: [], ...over,
});
const recalibration = { proposalId: "p-reset", status: "approved", target: "air_temperature_sensor_reset", zoneId: "zone-a", requestedValue: true, rationale: "", createdAt: "2026-09-28T01:02:48Z", approvedAt: "2026-09-28T01:02:48Z", approvedBy: "demo", executionId: "x", executedAt: "2026-09-28T01:02:49Z", expectedEffects: [], verification: null };
const cases = [
  kase("o1", "farm:air_temperature_c:sensor-health", "2026-09-28T01:10:33Z", null, { severity: "critical", title: "온도 센서 값이 물리 허용 범위를 벗어났습니다. 센서, 배선, 통신 상태를 먼저 점검하세요." }),
  kase("o2", "farm:air_temperature_c:data-quality", "2026-09-28T01:10:20Z", null, { title: "센서 데이터 품질이 운영 판단 기준을 충족하지 않습니다." }),
  kase("r3", "farm:air_temperature_c:threshold:high", "2026-09-28T01:03:28Z", "2026-09-28T01:06:22Z"),
  kase("r4", "farm:air_temperature_c:sensor-health", "2026-09-22T02:43:13Z", "2026-09-28T01:06:18Z", { title: "공기 온도와 근권 온도의 차이가 비정상적으로 큽니다. 작물 위험 판단 전에 센서 상태를 점검하세요.", actions: [recalibration] }),
  kase("r5", "farm:air_temperature_c:data-quality", "2026-09-22T02:43:01Z", "2026-09-28T01:06:18Z", { title: "센서 데이터 품질이 운영 판단 기준을 충족하지 않습니다." }),
  kase("r6", "farm:zone-b:root_zone_temperature_c:threshold:high", "2026-09-09T05:00:19Z", "2026-09-22T02:39:45Z"),
  kase("r7", "farm:zone-b:air_temperature_c:threshold:high", "2026-09-09T04:38:33Z", "2026-09-09T04:53:39Z"),
] as never[];
const live = [
  { id: "farm:air_temperature_c:sensor-health", occurrenceId: "o1", severity: "critical", title: "재배실 온도 센서 건전성 경보", detail: "온도 센서 값이 물리 허용 범위를 벗어났습니다. 센서, 배선, 통신 상태를 먼저 점검하세요.", time: "", occurredAt: "2026-09-28T01:10:33Z", status: "new", kind: "sensor_health", zoneId: "zone-a" },
  { id: "farm:air_temperature_c:data-quality", occurrenceId: "o2", severity: "warning", title: "재배실 온도 센서 건전성 경보", detail: "센서 데이터 품질이 운영 판단 기준을 충족하지 않습니다.", time: "", occurredAt: "2026-09-28T01:10:20Z", status: "new", kind: "sensor_health", zoneId: "zone-a" },
] as never[];
const all = incidents(live, cases);
const now = Date.parse("2026-10-09T11:51:31Z");

test("alerts of one sensor whose open times overlap are one incident", () => {
  assert.equal(all.length, 5);
  const [open] = openIncidents(all);
  assert.deepEqual([open.id, open.severity, open.openedAt, open.alerts.map((a) => a.occurrenceId)], ["o1", "critical", "2026-09-28T01:10:20Z", ["o1", "o2"]]);
  assert.equal(countText(openIncidents(all)), "1건, 이상 2가지");
  // Either alert finds it, so an address written for one of them still opens the incident.
  assert.equal(incidentWith(all, "o2")?.id, "o1");
});

test("a live alert and its handling record are one alert, and either alone is enough", () => {
  assert.equal(incidents(live, []).length, 1);
  assert.equal(incidents([], cases).length, 5);
  assert.equal(incidents([], []).length, 0);
  // The live reading is the newer of the two: what still stands is open.
  const cleared = [kase("o1", "farm:air_temperature_c:sensor-health", "2026-09-28T01:10:33Z", "2026-10-01T00:00:00Z")] as never[];
  assert.equal(incidents([live[0]], cleared)[0].open, true);
});

test("an incident's name says the thing and what is wrong with it", () => {
  assert.deepEqual(all.map(incidentName), ["재배실 온도 센서: 나오기 어려운 값", "재배실 온도 높음", "재배실 온도 센서: 근권 온도와 차이 큼", "근권 온도 높음", "재배실 온도 높음"]);
  assert.deepEqual(readAlertId("farm:zone-b:irrigation-flow:crop-risk"), { metric: "irrigation_flow_l_min", rule: "flow", kind: "crop_risk" });
  const unknown = incidents([{ ...(live[0] as object), id: "farm:pump-7", occurrenceId: "u", kind: "equipment_fault", title: "관수 펌프 응답 없음 경보" }] as never[], []);
  assert.equal(incidentName(unknown[0]), "관수 펌프 응답 없음");
});

test("the grade of an open incident is the highest that still stands", () => {
  const half = incidents([live[1]], [{ ...(cases[0] as object), status: "resolved", resolvedAt: "2026-09-28T03:00:00Z" }, cases[1]] as never[]);
  assert.deepEqual([half.length, half[0].open, half[0].severity, half[0].id], [1, true, "warning", "o2"]);
});

test("a recurrence is told by its times and by what had been done, without a cause", () => {
  const back = recurrence(openIncidents(all)[0], all)!;
  assert.equal(back.gapMs, 242_000);
  assert.equal(recurrenceText(back, now), "09.28 10:02 온도 센서 재보정 뒤 풀렸다가 4분 만에 다시 열림");
  assert.equal(recurrence(all[4], all), null);
  assert.deepEqual(sameSensor(openIncidents(all)[0], all).map((i) => i.id), ["r3", "r4"]);
  assert.equal(lasted(spanOf(openIncidents(all)[0], now)), "11일 11시간");
});

test("the gap before a recurrence comes off the handling records, whatever clock the live alert is told by", () => {
  const later = live.map((a) => ({ ...(a as object), occurredAt: new Date(Date.parse((a as { occurredAt: string }).occurredAt) + 600_000).toISOString() })) as never[];
  const moved = incidents(later, cases), [open] = openIncidents(moved);
  assert.equal(open.openedAt, "2026-09-28T01:20:20.000Z");
  assert.equal(recurrence(open, moved)!.gapMs, 242_000);
  // Without a record there is only the live time to go by.
  assert.equal(recurrence(openIncidents(incidents(live, cases.slice(2)))[0], incidents(live, cases.slice(2)))!.gapMs, 242_000);
});

test("an open incident's age is told in its largest unit", () => {
  const age = (ms: number) => ageText({ openedAt: new Date(now - ms).toISOString(), resolvedAt: null }, now), HOUR = 3600_000;
  assert.deepEqual([age(20_000), age(12 * 60_000), age(5 * HOUR + 60_000), age(26 * HOUR), age(275 * HOUR)], ["방금", "12분째", "5시간째", "1일째", "11일째"]);
});

test("the alert an incident began with stays the same while others join and the lead changes", () => {
  const [both] = openIncidents(all), [alone] = openIncidents(incidents([live[1]], [cases[1]]));
  assert.deepEqual([both.id, firstAlert(both).occurrenceId], ["o1", "o2"]);
  assert.deepEqual([alone.id, firstAlert(alone).occurrenceId], ["o2", "o2"]);
});

test("a room temperature sensor alert holds every machine of its zone and the VPD, and nothing next door", () => {
  const machine = (target: string, zoneId = "zone-a") => ({ key: `${zoneId}:${target}`, target, label: target, zoneId });
  const farm = { metrics: [], actuators: [machine("heater"), machine("roof_vent"), machine("air_temperature_sensor_reset"), machine("heater", "zone-b")] } as never;
  const stopped = stoppedBy(openIncidents(all)[0], farm, true, now)!;
  assert.deepEqual([stopped.devices.length, stopped.whole, stopped.vpd, stoppedText(stopped)], [2, true, true, "설비 조작 2대, VPD 계산"]);
  assert.equal(stoppedBy(all[1], farm, true, now), null);
});

test("steps without a record say so instead of being filled in", () => {
  const open = incidentSteps(openIncidents(all)[0]);
  assert.deepEqual(open.map((s) => [s.label, s.done, s.text]), [["감지", true, null], ["확인", false, "아직 없음"], ["처리", false, "아직 없음"], ["해소", false, "아직 없음"]]);
  const past = incidentSteps(incidentWith(all, "r5")!);
  assert.deepEqual(past.map((s) => [s.done, s.at, s.text]), [[true, "2026-09-22T02:43:01Z", null], [false, null, "기록 없음"], [true, "2026-09-28T01:02:49Z", "온도 센서 재보정"], [true, "2026-09-28T01:06:18Z", null]]);
});

test("an open incident says how long it has stood and keeps its colour after someone has seen it", () => {
  const [open] = openIncidents(all);
  assert.deepEqual([sinceText(open, now), incidentState(open)], ["09.28 10:10부터, 11일째", { word: "미확인", tone: "danger" }]);
  assert.equal(sinceText(incidentWith(all, "r7")!, now), "09.09 13:38부터 15분");
  assert.deepEqual(incidentState({ ...open, acknowledged: true }), { word: "확인함", tone: "danger" });
  assert.deepEqual(incidentState(incidentWith(all, "r7")!), { word: "해소", tone: "ok" });
});

test("an incident counts as seen only when every alert that stands has been seen", () => {
  const seen = (ids: string[]) => cases.map((c) => (ids.includes((c as { occurrenceId: string }).occurrenceId) ? { ...(c as object), acknowledgedAt: "2026-10-09T11:00:00Z" } : c)) as never[];
  assert.equal(openIncidents(incidents(live, seen(["o1"])))[0].acknowledged, false);
  const both = openIncidents(incidents(live, seen(["o1", "o2"])))[0];
  assert.deepEqual([both.acknowledged, both.acknowledgedAt], [true, "2026-10-09T11:00:00Z"]);
});

/* ------------------------------------------------------------------ rows */
const change = (id: string, over: Record<string, unknown> = {}) => ({ id, target: "root_zone_chiller", zoneId: "zone-b", requestedValue: "냉각 켜기", device: "A동 2구역 · 근권 냉각기", status: "approved", executionStatus: "applied_to_simulator", createdAtIso: "2026-10-09T11:42:16Z", origin: null, advisorRunId: null, verification: { outcome: "device_applied", requestedValue: true }, ...over });
const cycle = { id: "c1", bed_id: "bed-02", tier: 1, crop: "고추냉이", cultivar: "달마", harvest_part: "잎", planted_on: "2026-08-01", initial_count: 20, remaining_count: 17, planned_harvest_from: null, planned_harvest_to: null, status: "growing", latest_observation: null, harvests: [], events: [
  { id: "e1", kind: "observation", occurred_at: "2026-09-08T08:15:53Z", growth_percent: 65 },
  { id: "e2", kind: "harvest", occurred_at: "2026-09-08T08:32:36Z", weight_kg: 0.2, removed_count: 3 },
  { id: "e3", kind: "correction", effective_kind: "harvest", corrects: "e2", occurred_at: "2026-09-08T08:32:36Z", recorded_at: "2026-09-08T09:00:00Z", weight_kg: 0.1, removed_count: 1 },
  { id: "e4", kind: "closure", occurred_at: "2026-09-09T02:31:20Z", reason: "discarded", removed_count: 7 },
] };
const zoneLabel = (id?: string | null) => (id === "zone-b" ? "B구역" : "A구역");
const kindWord = (k: string) => ({ alert: "경보", control: "설비", crop: "재배", ai: "AI 상담", camera: "카메라" })[k] ?? k;
const rows = logRows({ alerts: live, approvals: [change("p1"), change("p2", { target: "side_vent", requestedValue: "15%", verification: null, createdAtIso: "2026-09-28T05:02:49Z" })] as never[], turns: [], patrol: [], cases, cycles: [cycle] as never[] }, zoneLabel, () => null, (q) => q, now);

test("the log holds cleared alerts and crop work beside what stands now, each once", () => {
  assert.equal(rows.length, 5 + 2 + 5);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert.deepEqual(rows.filter((r) => r.open).map((r) => [r.id, r.text, r.note, r.result, r.tone]), [["alert-o1", "재배실 온도 센서: 나오기 어려운 값", "이상 2가지", "미확인", "danger"]]);
  assert.equal(rowWith(rows, "alert-o2")?.id, "alert-o1");
  assert.deepEqual([rows[0].id, rows[0].text, rows[0].result, rows[0].by], ["control-p1", "냉각기 가동", "적용 확인", "작업자 직접"]);
});

test("crop work is told in its own units, and a corrected line stays", () => {
  const mine = cropRecords([cycle] as never[]);
  assert.deepEqual(mine.map((r) => [r.id, r.what, r.result, r.corrected]), [
    ["crop-c1-planted", "정식", "20포기", false], ["crop-e1", "자람 정도", "65%", false], ["crop-e2", "수확", "0.2 kg, 3포기", true], ["crop-e3", "수확 정정", "0.1 kg, 1포기", false], ["crop-e4", "재배 종료", "폐기, 7포기", false],
  ]);
  assert.equal(mine[3].at, "2026-09-08T09:00:00Z");
  // A planting has a day and no hour: it is the start of that day in farm time.
  assert.deepEqual([mine[0].dateOnly, new Date(mine[0].at).toISOString()], [true, "2026-07-31T15:00:00.000Z"]);
  assert.equal(rows.find((r) => r.id === "crop-e2")?.where, "2번 베드 1단");
});

test("lines of one minute stand in the order they were written", () => {
  const at = "2026-09-09T02:31:20.741Z";
  const events = [
    { id: "h", kind: "harvest", effective_kind: "harvest", occurred_at: at, recorded_at: "2026-09-09T02:31:20.768Z", weight_kg: 0.2, removed_count: 3 },
    { id: "f", kind: "correction", effective_kind: "harvest", corrects: "h", occurred_at: at, recorded_at: "2026-09-09T02:31:20.782Z", weight_kg: 0.1, removed_count: 1 },
    { id: "c", kind: "closure", effective_kind: "closure", occurred_at: at, recorded_at: "2026-09-09T02:31:20.792Z", reason: "discarded", removed_count: 7 },
  ];
  const own = { ...cycle, events };
  const ids = (list: { id: string }[]) => list.map((r) => r.id).filter((id) => !id.endsWith("-planted"));
  assert.deepEqual(ids(logRows({ alerts: [], approvals: [], turns: [], patrol: [], cycles: [own] as never[] }, zoneLabel, () => null, (q) => q)), ["crop-c", "crop-f", "crop-h"]);
  assert.deepEqual(ids(cropRecords([own] as never[]).sort(latestFirst)), ["crop-c", "crop-f", "crop-h"]);
});

test("filters keep a zone's beds with the zone and match every word", () => {
  const zoneOfBed = (id: string) => (id === "bed-02" ? "zone-a" : null);
  const keep = (over: object) => filterRows(rows, { kind: null, zoneId: null, words: "", ...over }, zoneOfBed, kindWord).map((r) => r.id);
  assert.deepEqual(keep({ zoneId: "zone-b" }), ["control-p1", "control-p2", "alert-r6", "alert-r7"]);
  assert.equal(keep({ zoneId: "zone-a", kind: "crop" }).length, 5);
  // The line that was corrected says so, and is found with its correction.
  assert.deepEqual(keep({ words: "수확 정정" }), ["crop-e3", "crop-e2"]);
  assert.deepEqual(keep({ words: "B구역 냉각기" }), ["control-p1"]);
  assert.deepEqual(keep({ words: "없는 낱말" }), []);
  // The grade and the second rule stand in the record, not on the line; either word finds it.
  assert.deepEqual(keep({ words: "긴급" }), ["alert-o1"]);
  assert.deepEqual(keep({ words: "값의 품질" }), ["alert-o1", "alert-r4"]);
  // The line that was corrected gives up its cultivar for the note, and is still found by it.
  assert.equal(keep({ words: "달마" }).length, 5);
});

test("open alerts stand apart and the rest falls under the farm's own days", () => {
  const { open, days } = byDay(rows, new Date(now));
  assert.deepEqual(open.map((r) => r.id), ["alert-o1"]);
  assert.deepEqual([days[0].key, days[0].text, days[0].near], ["2026.10.09", "10.09 금", "오늘"]);
  assert.equal(days.reduce((n, d) => n + d.rows.length, 0) + open.length, rows.length);
  // 15:10Z on the 21st is already the 22nd in Seoul.
  assert.deepEqual(dayHead("2026.12.22", new Date("2026-12-21T15:10:00Z")), { text: "12.22 화", near: "오늘" });
  assert.deepEqual(dayHead("2025.03.15", new Date(now)), { text: "2025.03.15 토", near: null });
});

test("a machine that took a value and a room that recovered end in different words", () => {
  const end = (outcome: string | null, over = {}) => { const r = changeResult({ status: "approved", executionStatus: "applied_to_simulator", verification: outcome && { outcome }, ...over } as never); return [r.word, r.tone]; };
  assert.deepEqual(end("device_applied"), ["적용 확인", "plain"]);
  assert.deepEqual(end("recovery_pending"), ["회복 지켜보는 중", "info"]);
  assert.deepEqual(end("resolved"), ["회복 확인", "ok"]);
  assert.deepEqual(end("unrecovered"), ["회복 안 됨", "attention"]);
  assert.deepEqual(end("unavailable"), ["판단할 기록 부족", "attention"]);
  assert.deepEqual(end(null, { status: "rejected" }), ["거절", "plain"]);
});

test("a requested value reads in one set of words however it was sent", () => {
  assert.deepEqual(["냉각 켜기", "off", "95%", 15, true, "관수 멈춤", ""].map((v) => plainValue(v)), [true, false, 95, 15, true, false, null]);
  assert.deepEqual([changeText("side_vent", 15), changeText("shade_curtain", "10%"), changeText("ventilation_fan", 95), changeText("ventilation_fan", 0), changeText("irrigation_pump", "관수 시작"), changeText("air_temperature_sensor_reset", true)],
    ["측창 15% 열림", "차광 10% 펼침", "환기팬 95% 가동", "환기팬 정지", "펌프 가동", "온도 센서 재보정"]);
  assert.deepEqual([lasted(20_000), lasted(242_000), lasted(3 * 3600_000), lasted(26 * 3600_000 + 60_000)], ["1분 미만", "4분", "3시간", "1일 2시간"]);
  // Two minutes and 54 seconds stand between two printed times three minutes apart; a full day is never 24 hours.
  assert.deepEqual([lasted(174_000), lasted(86_399_000), lasted(86_400_000), lasted(60_000)], ["3분", "1일", "1일", "1분"]);
});

test("the log names a camera's record as the camera screen does", async () => {
  const camera = await import("./farmer/console/camera-model.ts");
  for (const status of ["new", "reviewing", "resolved"] as const) assert.equal(cameraState({ status, outcome: undefined } as never).word, camera.recordStatus(status));
  for (const outcome of ["authorized", "false_alarm", "handled"]) assert.deepEqual(cameraState({ status: "resolved", outcome } as never), { word: camera.outcomeWord(outcome), tone: "plain" });
  const event = { source: "camera_reading", history: ["확인 필요", "다시 보임", "다시 보임"].map((l) => ({ at: "", label: `AI 카메라 판독: ${l}` })) } as never;
  assert.deepEqual([seenAgain(event), camera.seenAgain(event)], [2, 2]);
});

test("English rows carry no Korean words of the console's own", () => {
  const before = getLang();
  setLang("en");
  try {
    const en = logRows({ alerts: live, approvals: [change("p1")] as never[], turns: [], patrol: [], cases, cycles: [cycle] as never[] }, zoneLabel, () => null, (q) => q, now);
    assert.deepEqual(en.filter((r) => /[가-힣]/.test([r.where, r.text, r.note, r.result, r.by].join(" "))), []);
    assert.equal(en.find((r) => r.id === "alert-o1")?.text, "Room temperature sensor: outside the possible range");
    assert.equal(capital("outside the possible range"), "Outside the possible range");
    assert.equal(stoppedText({ devices: ["Heater", "Fan"], whole: false, vpd: true }), "Changes to heater and fan, VPD");
    assert.equal(recurrenceText(recurrence(openIncidents(all)[0], all)!, now), "Cleared after temp sensor recalibration at 09.28 10:02, open again 4 min later");
  } finally { setLang(before); }
});

/* ---------------------------------------------------------------- detail */
test("a change is set beside the same machine's earlier one, which is the only value on record before it", () => {
  const list = [change("a", { createdAtIso: "2026-10-09T11:42:16Z" }), change("b", { createdAtIso: "2026-10-09T11:34:51Z", requestedValue: "냉각 끄기" }), change("c", { createdAtIso: "2026-10-09T11:40:00Z", status: "rejected" }), change("d", { createdAtIso: "2026-10-09T11:41:00Z", zoneId: "zone-a" })] as never[];
  assert.deepEqual(sameMachine(list[0] as never, list as never[]).map((p) => (p as { id: string }).id), ["c", "b"]);
  // A rejected change moved nothing, so it is not what stood before.
  assert.equal((changeBefore(list[0] as never, list as never[]) as { id: string } | null)?.id, "b");
  assert.equal(changeBefore(list[1] as never, list as never[]), null);
  assert.deepEqual([readingsOf("root_zone_chiller"), readingsOf("irrigation_pump"), readingsOf("air_temperature_sensor_reset")], [["root_zone_temperature_c"], ["substrate_moisture_pct", "irrigation_flow_l_min"], ["air_temperature_c"]]);
});

test("readings are drawn only where the record covers the moment, and never past the start of a doubt", () => {
  const samples = Array.from({ length: 60 }, (_, i) => ({ time: new Date(Date.parse("2026-10-09T02:00:00Z") + i * 600_000).toISOString(), value: 16 + (i > 50 ? 2 : 0) }));
  const seen = around(samples, "2026-10-09T10:34:00Z")!;
  assert.deepEqual([seen.before?.value, seen.after?.value, seen.points.length], [18, 18, 17]);
  assert.equal(around(samples, "2026-09-28T01:02:48Z"), null);
  assert.equal(around(samples, "2026-10-09T10:34:00Z", "2026-10-09T01:00:00Z"), null);
  assert.ok(around(samples, "2026-10-09T04:00:00Z", "2026-10-09T04:30:00Z")!.points.every((p) => Date.parse(p.time) < Date.parse("2026-10-09T04:30:00Z")));
});

test("the head of an answer is its conclusion in plain words, cut where a sentence ends", () => {
  const head = answerHead("## 현황\n- 근권 온도 18.0 °C [1]\n\n## 판단\n**근권 온도**가 기준 안입니다 [2]. " + "잎 상태를 함께 봅니다. ".repeat(30));
  assert.equal(head.title, "판단");
  assert.ok(head.text.startsWith("근권 온도가 기준 안입니다. 잎 상태를"));
  assert.ok(head.text.length <= 260 && head.text.endsWith("."));
  // A mark that pointed to a footnote of the guide points nowhere here.
  assert.equal(answerHead("육묘상 온도는 15~20℃입니다.* 습도는 80%입니다.*").text, "육묘상 온도는 15~20℃입니다. 습도는 80%입니다.");
});

test("every saved file quotes the same way and is named by what it holds and its day on the farm", () => {
  assert.equal(csvText([["B구역, 2단", 3, null], ['"달마"', -2, "-2"], ["+1", "-", undefined]]), '"B구역, 2단",3,\r\n"""달마""",-2,-2\r\n+1,-,\r\n');
  // Only what a spreadsheet would work out is held back: a number keeps its sign, whether it came as text or not.
  assert.equal(csvText([["-2.4", "=1+1", "+말", "-말", "@말"]]), "-2.4,'=1+1,'+말,'-말,'@말\r\n");
  assert.deepEqual([fileStamp("2026-12-22T15:30:00Z"), fileStamp(Date.parse("2026-12-22T14:05:59Z"))], ["2026-12-23 00:30", "2026-12-22 23:05"]);
  // 00:30 on the farm is still the day before in UTC.
  assert.equal(fileName(["기록", "AI 상담", null, "B구역"], "2026-12-22T15:30:00Z"), "기록_AI-상담_B구역_2026-12-23.csv");
  assert.equal(fileName(["log", 'a/b: "c"'], "2026-12-22T14:30:00Z"), "log_a-b-c-_2026-12-22.csv");
});

test("a file made without a part of the record says so by its name, in both languages", () => {
  const name = fileName(["기록"], "2026-12-22T14:30:00Z");
  assert.equal(partName(name), "기록_2026-12-22_일부.csv");
  setLang("en");
  assert.equal(partName("climate_2026-12-22_1100-2000.csv"), "climate_2026-12-22_1100-2000_partial.csv");
  setLang("ko");
});

test("the file holds the rows as shown, quotes what must be quoted, and is never read as a formula", () => {
  const csv = logCsv([{ id: "x", at: "2026-10-09T11:42:16Z", kind: "control", where: "B구역", text: "=1+1", result: '값, "다름"', tone: "plain", by: "-" }, rows.find((r) => r.id === "crop-c1-planted")!], kindWord);
  const lines = csv.split("\r\n");
  assert.equal(lines[0], "시각,종류,자리,내용,덧붙임,결과,누가");
  assert.equal(lines[1], `2026-10-09 20:42,설비,B구역,'=1+1,,"값, ""다름""",-`);
  assert.ok(lines[2].startsWith("2026-08-01,재배,2번 베드 1단,정식"));
  assert.equal(joinCsv(["\uFEFFa,b\n1,2\n", "a,b\n3,4\n"]), "a,b\r\n1,2\r\n3,4\r\n");
});

test("an address names the days it asks for, by the farm's calendar", () => {
  // 00:30 on the 23rd at the farm, still the 22nd in UTC.
  const now = new Date("2026-12-22T15:30:00Z");
  assert.deepEqual(spanOfDays("today", now), { from: "2026.12.23", to: "2026.12.23" });
  assert.deepEqual(spanOfDays("yesterday", now), { from: "2026.12.22", to: "2026.12.22" });
  assert.deepEqual(spanOfDays("7", now), { from: "2026.12.17", to: "2026.12.23" });
  assert.deepEqual(spanOfDays("30", now), { from: "2026.11.24", to: "2026.12.23" });
  assert.deepEqual(spanOfDays("2026-12-01~2026-12-10", now), { from: "2026.12.01", to: "2026.12.10" });
  assert.deepEqual(spanOfDays("2026-12-10~2026-12-01", now), { from: "2026.12.01", to: "2026.12.10" }, "picked the wrong way round");
  assert.deepEqual(spanOfDays("~2026-12-10", now), { from: null, to: "2026.12.10" });
  for (const d of [undefined, "", "~", "9", "soon", "2026-99-99~", "2026-12-10"]) assert.equal(spanOfDays(d, now), null, String(d));
});

test("the days filter lists what happened on them, and an alert that has stood through them", () => {
  const row = (id: string, at: string, over: Partial<LogRow> = {}): LogRow => ({ id, at, kind: "control", where: "A구역", text: "", result: "", tone: "plain", ...over });
  const rows = [
    row("stands", "2026-12-11T00:33:00Z", { kind: "alert", open: true }), row("cleared", "2026-12-11T00:26:00Z", { kind: "alert" }),
    row("late", "2026-12-21T15:10:00Z"), row("evening", "2026-12-22T11:05:00Z"), row("before", "2026-12-21T14:50:00Z"),
  ];
  const kept = (days: string) => filterRows(rows, { kind: null, zoneId: null, words: "", days: spanOfDays(days, new Date("2026-12-22T12:00:00Z")) }, () => null, (k) => k).map((r) => r.id);
  assert.deepEqual(kept("today"), ["stands", "late", "evening"], "ten past midnight belongs to the new day");
  assert.deepEqual(kept("yesterday"), ["stands", "before"]);
  assert.deepEqual(kept("2026-12-11~2026-12-11"), ["stands", "cleared"]);
  assert.deepEqual(kept("~2026-12-10"), [], "before it began the alert was not there");
  assert.equal(kept("").length, 5);
});

test("in English a grade reads as a grade, a kind of record as a name, and a camera nobody has looked at as not checked", async () => {
  const { severityWord } = await import("./farmer/console/incidents.ts");
  const { urgencyWord } = await import("./farmer/console/brief-lines.ts");
  const { cameraState } = await import("./farmer/console/log-rows.ts");
  setLang("en");
  try {
    assert.deepEqual((["critical", "warning", "info"] as const).map(severityWord), ["Urgent", "Caution", "Note"]);
    assert.deepEqual((["danger", "attention", "info"] as const).map(urgencyWord), ["Urgent", "Caution", "Note"]);
    assert.equal(cameraState({ status: "new", outcome: null } as unknown as Parameters<typeof cameraState>[0]).word, "Not checked");
  } finally { setLang("ko"); }
});
