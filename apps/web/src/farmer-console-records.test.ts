import assert from "node:assert/strict";
import { test } from "node:test";
import { lasted } from "./farmer/console/brief-lines.ts";
import { daysBetween, stoodText } from "./farmer/console/day-count.ts";
import { listKey, readMarks, withMark, withoutMark } from "./farmer/console/day-marks.ts";
import { modeText } from "./farmer/console/device-words.ts";
import { countText, handoverSections, handoverText, manualText, noteTyped } from "./farmer/console/handover-record.ts";
import type { HandoverSectionId, HandoverSource } from "./farmer/console/handover-record.ts";
import { LOG_FROM, LOG_KINDS } from "./farmer/console/log-rows.ts";
import { ALL_READ, unreadList, unreadNote, unreadText, unreadWord, withReads, worstOf } from "./farmer/console/record-state.ts";
import type { RecordStates } from "./farmer/console/record-state.ts";
import { getLang, setLang } from "./farmer/i18n.ts";
import { cameraWorkDone, workText } from "./farmer/report-lines.ts";
import type { WorkStop } from "./farmer/report-lines.ts";

const kst = (text: string) => Date.parse(`2026-12-${text}:00+09:00`), iso = (text: string) => new Date(kst(text)).toISOString();
const HOUR = 3_600_000;

const zones = [{ id: "zone-a", label: "A구역" }, { id: "zone-b", label: "B구역" }], beds = [{ id: "bed-10", label: "10번 베드", zone_id: "zone-b" }];
const machine = (target: string, zoneId: string, over: Record<string, unknown> = {}) => ({ key: `${zoneId}:${target}`, target, label: target, zoneId, mode: "scheduled", state: "off", health: "normal", effectiveValue: false, reportedValue: false, capability: null, feedbackAt: iso("22T09:00"), ...over });
const alert = { id: "farm:air_temperature_c:sensor-health", occurrenceId: "occ-1", title: "재배실 온도 센서 건전성 경보", detail: "온도 센서 값이 물리 허용 범위를 벗어났습니다.", severity: "critical", status: "new", kind: "sensor_health", zoneId: "zone-a", occurredAt: iso("11T13:13") };
const stop = (over: Record<string, unknown> = {}): WorkStop => ({ id: "alert:zone-a:sensor", anchor: { kind: "device", zoneId: "zone-a", deviceKey: "zone-a:sensor" }, urgent: true, item: { id: "alert:zone-a:sensor", what: "재배실 온도 센서 이상 의심", tone: "danger", todo: "센서 점검", go: "sensor", alertId: alert.id, anchor: { kind: "device", zoneId: "zone-a", deviceKey: "zone-a:sensor" } }, ...over }) as never;
const event = (id: string, over: Record<string, unknown> = {}) => ({ id, check_id: "", title: "통로 막힘 확인", title_en: "", status: "new", outcome: null, created_at: iso("21T10:00"), history: [], zone_id: "zone-a", bed_id: null, synthetic: true, ...over });
const farm = (over: Record<string, unknown> = {}): HandoverSource => ({
  farmName: null, zones, beds, connected: true, thresholds: [], cycles: [], approvals: [], cases: [], patrol: [], stops: [stop()], done: [],
  snapshot: { metrics: [], alerts: [alert], actuators: [machine("heater", "zone-a", { state: "on", effectiveValue: true, reportedValue: true, label: "난방기" }), machine("ventilation_fan", "zone-a", { state: "40%", effectiveValue: 40, reportedValue: 40, label: "환기팬" }), machine("irrigation_pump", "zone-a", { label: "관수 펌프" }), machine("air_temperature_sensor_reset", "zone-a", { mode: "manual" })] },
  ...over,
}) as never;
const made = (source: HandoverSource, now: number, hours = 12, records: RecordStates = ALL_READ) => handoverSections(source, [], [], { from: now - hours * HOUR, now }, records);
const part = (sections: ReturnType<typeof made>, id: HandoverSectionId) => sections.find((s) => s.id === id)!;

test("a list that did not come is never called none, and one that came once stays", () => {
  const known = { cases: "loading", changes: "loading" } as const;
  const first = withReads(known, { cases: false, changes: true });
  assert.deepEqual(first, { cases: "failed", changes: "ready" });
  const second = withReads(first, { cases: true, changes: false });
  assert.deepEqual(second, { cases: "ready", changes: "ready" }, "what was read before is only as old as the connection says");
  assert.equal(withReads(second, { cases: true, changes: false }), second, "nothing new draws nothing again");
  assert.deepEqual([unreadWord("failed"), unreadWord("loading"), unreadWord("ready")], ["받지 못함", "받는 중", ""]);
  assert.equal(unreadText("crops", "failed"), "재배 기록을 받지 못했습니다.");
  assert.equal(unreadText("camera", "loading"), "카메라 기록을 받는 중입니다.");
  assert.equal(unreadText("crops", "ready"), "");
  assert.deepEqual(LOG_KINDS.map((k) => LOG_FROM[k]), ["cases", "changes", "crops", "answers", "camera"]);
});

test("a report names the lists it was made without, in either language", () => {
  const records: RecordStates = { ...ALL_READ, cases: "failed", crops: "failed", camera: "loading" };
  const kinds = ["cases", "changes", "crops", "camera"] as const;
  assert.equal(unreadNote(ALL_READ, kinds, "report"), "");
  assert.equal(unreadNote(records, kinds, "report"), "경보 처리 기록, 재배 기록을 받지 못한 채 만든 보고서입니다. 카메라 기록은 아직 받는 중입니다.");
  assert.equal(unreadNote(records, ["changes"], "report"), "", "a list the report does not use is not its business");
  assert.equal(unreadList(records, kinds), "경보 처리 기록, 재배 기록 받지 못함, 카메라 기록 받는 중");
  assert.deepEqual([worstOf(records, kinds), worstOf(records, ["camera"]), worstOf(records, ["changes"])], ["failed", "loading", "ready"]);
  const before = getLang();
  setLang("en");
  try {
    assert.equal(unreadNote(records, kinds, "handover"), "This handover was made without the alert handling records and crop records, which were not received. The camera records are still loading.");
    assert.equal(unreadText("changes", "failed"), "Equipment changes were not received.");
    assert.equal(unreadText("answers", "failed"), "AI answers were not received.");
  } finally { setLang(before); }
});

test("a handover made without a list says so in each part, in the copied text and at its head", () => {
  const now = kst("22T14:00"), records: RecordStates = { ...ALL_READ, cases: "failed", changes: "failed", crops: "failed", camera: "failed", answers: "loading" };
  const sections = made(farm(), now, 12, records), said = Object.fromEntries(sections.map((s) => [s.id, countText(s.id, s.rows.length, s.unread)]));
  assert.deepEqual(said, { alerts: "1건", left: "1건", done: "받지 못함", changes: "받지 못함", manual: "없음", camera: "받지 못함", answers: "받는 중" });
  assert.equal(part(sections, "left").lacks, "재배 기록, 카메라 기록 받지 못함", "a part with rows says what it is without");
  assert.equal(part(sections, "alerts").rows[0].state, "처리 기록 받지 못함", "nobody knows whether it was seen");
  const text = handoverText(sections, { range: { from: now - 12 * HOUR, now }, missing: unreadNote(records, ["cases"], "handover") });
  assert.match(text, /\n경보 처리 기록을 받지 못한 채 만든 인수인계입니다\.\n/);
  assert.match(text, /\n끝낸 일: 받지 못함\n설비 변경과 결과: 받지 못함\n/);
  assert.match(text, /\n남은 일: 1건, 재배 기록, 카메라 기록 받지 못함\n/);
  const whole = made(farm(), now);
  assert.deepEqual(whole.map((s) => countText(s.id, s.rows.length, s.unread)), ["1건", "1건", "없음", "없음", "없음", "없음", "없음"], "what was read and is empty is none, as before");
  assert.equal(part(whole, "alerts").rows[0].state, "미확인");
  assert.ok(whole.every((s) => !s.lacks && !s.unread));
});

test("a night shift hands over what it finished before midnight, and it does not come back as work to do", () => {
  const done = [{ id: "alert:zone-a:sensor", at: iso("21T23:50"), text: "A구역 센서 점검" }, { id: "camera-event:9", at: iso("21T23:52"), text: "A구역 화면 보기" }];
  for (const now of [kst("21T23:58"), kst("22T00:00"), kst("22T06:30")]) {
    const sections = made(farm({ done }), now);
    assert.deepEqual(part(sections, "done").rows.map((r) => [r.at, r.text, r.state]), [[done[1].at, "A구역 화면 보기", "완료 표시"], [done[0].at, "A구역 센서 점검", "완료 표시"]], "one that has left the briefing keeps its words");
    assert.equal(part(sections, "left").rows.length, 0);
  }
  const noon = made(farm({ done }), kst("22T12:30"));
  assert.deepEqual([part(noon, "done").rows.length, part(noon, "left").rows.length], [0, 1], "past the period the new day's list speaks again");
  const today = made(farm({ done: [{ ...done[0], at: iso("22T01:00") }] }), kst("22T14:00"));
  assert.deepEqual([part(today, "done").rows.length, part(today, "left").rows.length], [0, 0], "ticked earlier today, it is neither this shift's work nor still to do");
  const twice = made(farm({ done: [done[0], { ...done[0], at: iso("22T00:10") }] }), kst("22T01:00"));
  assert.deepEqual(part(twice, "done").rows.map((r) => r.at), [iso("22T00:10")], "ticked on both days, it was done once");
});

test("ticks keep their hour and words, and lists of an older version are still read", () => {
  assert.equal(listKey("farm", "workDone", "2026-12-22"), "farmer.workDone.farm.2026-12-22", "the key on the device stays");
  assert.deepEqual(readMarks('["a","b"]'), [{ id: "a", at: null, text: "" }, { id: "b", at: null, text: "" }]);
  assert.deepEqual(readMarks(JSON.stringify([{ id: "a", at: iso("22T01:00"), text: "가" }, { id: "b", at: "soon" }, { text: "no id" }, 3, null])), [{ id: "a", at: iso("22T01:00"), text: "가" }, { id: "b", at: null, text: "" }]);
  for (const broken of [null, "{broken", "{}", "3", "null"]) assert.deepEqual(readMarks(broken), []);
  assert.equal(workText({ zones, beds }, stop().item), "A구역 센서 점검");
});

test("two windows never undo each other's ticks", () => {
  const mark = (id: string) => ({ id, at: iso("22T10:00"), text: "" }), at = iso("22T10:05"), old = [mark("a")];
  // The other window ticked b after this one was drawn with a alone.
  const kept = [mark("a"), mark("b")];
  assert.deepEqual(withMark(kept, { id: "c" }, at).map((m) => m.id), ["a", "b", "c"]);
  assert.deepEqual(withoutMark(kept, { id: "a" }).map((m) => m.id), ["b"], "taking one back takes back that one only");
  assert.equal(withMark(kept, { id: "b" }, at), kept, "ticked in both, it is written once and not again");
  assert.equal(withoutMark(old, { id: "b" }), old, "no change writes nothing");
});

test("a note typed in two windows keeps both, whichever wrote last", () => {
  assert.equal(noteTyped("펌프", "펌프 확인", "펌프"), "펌프 확인");
  assert.equal(noteTyped("펌프", "", "펌프"), "", "a note may be cleared");
  assert.equal(noteTyped("펌프", "펌프 확인", "펌프, 측창 닫음"), "펌프, 측창 닫음 확인");
  assert.equal(noteTyped("펌프", "난방", "측창"), "측창\n난방");
});

test("days are counted by one rule everywhere: the farm's calendar, and hours before a day is over", () => {
  const now = kst("23T00:05");
  assert.equal(lasted(iso("11T13:13"), now), "12일째", "an alert and a machine begun on one day read the same");
  assert.equal(manualText({ mode: "manual", feedbackAt: iso("11T17:06") }, now), "12일째");
  assert.equal(modeText({ mode: "manual", feedbackAt: iso("11T17:06") }, now), "수동, 12일째 그대로");
  assert.equal(manualText({ mode: "manual", feedbackAt: iso("22T23:45") }, now), "어제부터", "twenty minutes ago is not a day");
  assert.equal(manualText({ mode: "manual", feedbackAt: iso("23T00:01") }, now), "오늘부터");
  assert.equal(lasted(iso("22T23:45"), now), "20분째");
  assert.equal(stoodText(kst("22T00:06"), now), "23시간째");
  assert.equal(stoodText(kst("22T00:05"), now), "1일째", "a whole day is never less than one");
  assert.equal(stoodText(now, now), "방금");
  assert.deepEqual([daysBetween(kst("22T23:59"), now), daysBetween(now, kst("22T23:59"))], [1, 0]);
});

test("a camera finding somebody dealt with is work done, once, and one it had wrong is not", () => {
  const now = kst("22T14:00"), closed = (id: string, outcome: string, at: string, label: string) => event(id, { status: "resolved", outcome, history: [{ at: iso("21T10:00"), label: "AI가 처음 봄" }, { at: iso(at), label }] });
  const patrol = [closed("1", "handled", "22T13:00", "현장 조치 완료"), closed("2", "authorized", "22T12:00", "허가된 출입"), closed("3", "false_alarm", "22T11:00", "오탐"), closed("4", "handled", "21T11:00", "현장 조치 완료"), event("5")] as never[];
  assert.deepEqual(cameraWorkDone(patrol as { id: string }[] as never[], now - 12 * HOUR, now).map((e: { id: string }) => e.id), ["1", "2"]);
  const sections = made(farm({ patrol, done: [{ id: "camera-event:1", at: iso("22T12:50"), text: "A구역 화면 보기" }] }), now);
  assert.deepEqual(part(sections, "done").rows.map((r) => [r.text, r.state, r.example]), [["A구역 통로 막힘 확인", "조치 완료", true], ["A구역 통로 막힘 확인", "허가된 출입", true]], "ticked as well, it is one piece of work");
  assert.deepEqual(part(sections, "camera").rows.map((r) => r.state), ["잘못 본 것", "확인 전"], "and is not told a second time among the camera records");
});

test("an alert in the handover says what is held and what goes on by itself", () => {
  const now = kst("22T14:00");
  assert.equal(part(made(farm(), now), "alerts").rows[0].detail, "12.11 13:13부터, 11일째, 설비 조작 3대 보류, 난방과 환기팬은 예약대로 가동 중");
  assert.equal(part(made(farm({ connected: false }), now), "alerts").rows[0].detail, "12.11 13:13부터, 11일째", "with no fresh reports nothing is said to be running");
});
