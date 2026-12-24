import assert from "node:assert/strict";
import test from "node:test";
import { manualDays, modeText } from "./farmer/console/device-words.ts";
import { changedSince, changeFailure, changeNote, changeStep, nextStep, NO_REASON, notApplied, reasonText, RECENT_CHANGE_MS } from "./farmer/console/work-change.ts";
import { setLang } from "./farmer/i18n.ts";
import { deviceRevision } from "./farmer/workspace-state.ts";
import type { Actuator, Approval, DashboardSnapshot } from "./types";

const chiller = { key: "chiller", zoneId: "zone-b", target: "root_zone_chiller", capability: { action: "set_actuator", valueType: "boolean" }, reportedValue: true, desiredValue: true, mode: "manual", health: "normal" } as unknown as Actuator;
const snapshot = (alerts: { occurrenceId: string; status: string; zoneId: string }[] = [], allowed = true) => ({ operationalControlAllowed: allowed, alerts }) as unknown as DashboardSnapshot;

test("a review whose machine has not moved says nothing", () => {
  assert.deepEqual(changedSince(deviceRevision(chiller, snapshot()), deviceRevision({ ...chiller }, snapshot()), "root_zone_chiller"), []);
});

test("each thing that moved under an open review is said by itself", () => {
  const then = deviceRevision(chiller, snapshot([{ occurrenceId: "a", status: "active", zoneId: "zone-b" }]));
  const now = deviceRevision({ ...chiller, reportedValue: false, desiredValue: false, mode: "scheduled", health: "fault" } as Actuator, snapshot([{ occurrenceId: "b", status: "active", zoneId: "zone-b" }], false));
  assert.deepEqual(changedSince(then, now, "root_zone_chiller"), [
    "지금 상태가 가동에서 정지로 바뀜", "운전이 수동에서 예약으로 바뀜", "설비가 고장을 보고함", "설비 조절이 막힘", "새 경보 1건", "풀린 경보 1건",
  ]);
});

test("a value only asked for is not said to be the present one", () => {
  const vent = { ...chiller, target: "roof_vent", capability: { action: "set_actuator", valueType: "percentage" }, reportedValue: 12, desiredValue: 12 } as unknown as Actuator;
  assert.deepEqual(changedSince(deviceRevision(vent, snapshot()), deviceRevision({ ...vent, desiredValue: 40 } as Actuator, snapshot()), "roof_vent"), ["요청한 값이 12% 열림에서 40% 열림으로 바뀜"]);
});

test("a revision that cannot be read is still said to have moved", () => {
  assert.equal(changedSince("{", "[]", "heater").length, 1);
});

test("the steps keep the machine's reply apart from the recovery", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const asked = (outcome: string | null, more: object = {}) => ({ createdAtIso: "2026-12-22T11:50:00Z", status: "approved", executionStatus: "applied_to_simulator", verification: outcome ? { outcome } : null, ...more }) as unknown as Approval;
  assert.equal(changeStep(asked("device_pending"), now), 3);
  assert.equal(changeStep(asked("device_applied"), now), 4);
  assert.equal(changeStep(asked(null), now), 4);
  assert.equal(changeStep(asked("recovery_pending"), now), 4);
  assert.equal(changeStep(asked("resolved"), now), 5);
  assert.equal(changeStep(asked("mismatch"), now), 0);
  assert.equal(changeStep(asked(null, { status: "failed", executionStatus: "failed" }), now), 0);
  assert.equal(changeStep(asked("device_applied"), now + RECENT_CHANGE_MS), 0);
  assert.equal(changeStep(null, now), 0);
});

test("a machine that stands between two steps goes to the nearest one on that side", () => {
  assert.equal(nextStep(12, 1, 0, 100, 5), 15);
  assert.equal(nextStep(12, -1, 0, 100, 5), 10);
  assert.equal(nextStep(15, 1, 0, 100, 5), 20);
  assert.equal(nextStep(15, -1, 0, 100, 5), 10);
  assert.equal(nextStep(98, 1, 0, 100, 5), 100);
  assert.equal(nextStep(100, 1, 0, 100, 5), 100);
  assert.equal(nextStep(3, -1, 0, 100, 5), 0);
  assert.equal(nextStep(0, -1, 0, 100, 5), 0);
});

test("a refusal and a missing reply are said in the reader's language", () => {
  const refused = (message: string, status?: number) => Object.assign(new Error(message), status ? { status } : {});
  assert.match(changeFailure(refused("이미 선택한 상태입니다. 새 명령은 만들지 않았습니다.", 409)), /이미 그 상태/);
  assert.match(changeFailure(refused("장치나 측정값, 앞선 요청의 상태가 달라졌습니다.", 409)), /지금 상태에서 다시/);
  assert.match(changeFailure(refused("Failed to fetch")), /아직 모릅니다.*다시 보내지는 않습니다/);
  assert.match(changeFailure(refused("Internal Server Error", 500)), /아직 모릅니다.*다시 보내지는 않습니다/);
  assert.equal(changeFailure(refused("조정 사유은 500자 이내로 입력해 주세요.", 422)), "조정 사유은 500자 이내로 입력해 주세요.");
  assert.equal(NO_REASON, "운영자가 선택한 설비 조절", "what is stored stays as it was");
  assert.equal(reasonText(NO_REASON), "작업자가 고른 설비 조절");
  setLang("en");
  try {
    for (const e of [refused("이미 선택한 상태입니다.", 409), refused("권한", 403), refused("조정 사유은 500자", 422), refused("x", 500)]) assert.doesNotMatch(changeFailure(e), /[가-힣]/);
    assert.doesNotMatch(reasonText(NO_REASON), /[가-힣]/);
    assert.equal(reasonText("환기 필요"), "환기 필요");
    assert.doesNotMatch(reasonText("1구역 활성 critical 경보 '재배실 온도 센서 건전성 경보'에 대응하는 장치 조정안입니다."), /[가-힣]|critical/);
  } finally { setLang("ko"); }
});

test("a value set before midnight was set yesterday, however few minutes ago", () => {
  const set = { mode: "manual", feedbackAt: "2026-12-22T14:45:00Z" } as Pick<Actuator, "mode" | "feedbackAt">; // 23:45 on the farm
  assert.equal(manualDays(set, Date.parse("2026-12-22T14:59:00Z")), 0);
  assert.equal(modeText(set, Date.parse("2026-12-22T14:59:00Z")), "수동, 오늘 바꿈");
  assert.equal(manualDays(set, Date.parse("2026-12-22T15:03:00Z")), 1);
  assert.equal(modeText(set, Date.parse("2026-12-22T15:03:00Z")), "수동, 어제 바꿈");
  assert.equal(modeText(set, Date.parse("2026-12-24T01:00:00Z")), "수동, 2일째 그대로");
  assert.equal(modeText({ mode: "manual", feedbackAt: null } as unknown as typeof set), "수동");
  assert.equal(manualDays({ ...set, mode: "scheduled" }), null);
});

test("a failed change never shows the servers' own words", () => {
  const raw = ["Telemetry service request failed: Server error '503 Service Unavailable' for url 'http://telemetry:8000/v1/control'", "Control execution conflict: Telemetry execution does not match the approved control proposal", "'execution_id'", "", null];
  try {
    for (const lang of ["ko", "en"] as const) {
      setLang(lang);
      for (const reason of raw) assert.doesNotMatch(notApplied(reason), /http|Telemetry|execution|503/i);
      assert.doesNotMatch(notApplied("장치 전원이 꺼져 있습니다."), lang === "en" ? /[가-힣]/ : /적용하지 못했습니다/);
    }
  } finally { setLang("ko"); }
  assert.match(notApplied(raw[0]), /응답을 받지 못했습니다/);
  assert.match(notApplied(raw[1]), /상태가 달라져/);
});

test("how a recorded change ended is said in both languages, and nothing is added when it was simply applied", () => {
  const ended = (outcome: string | null, more: object = {}) => ({ status: "approved", executionStatus: "applied_to_simulator", target: "roof_vent", failureReason: null, verification: outcome ? { outcome, detail: "" } : null, ...more }) as unknown as Approval;
  assert.equal(changeNote(ended("device_applied")), "");
  assert.equal(changeNote(ended(null)), "");
  assert.equal(changeNote(ended("mismatch", { verification: { outcome: "mismatch", detail: "요청 40%, 보고 35%입니다." } })), "요청 40%, 보고 35%입니다.");
  assert.match(changeNote(ended(null, { status: "failed", executionStatus: "failed", failureReason: "timed out" })), /응답을 받지 못했습니다/);
  setLang("en");
  try { for (const o of ["resolved", "recovery_pending", "unrecovered", "device_pending", "mismatch", "unavailable"]) assert.match(changeNote(ended(o, { verification: { outcome: o, detail: "한국어 설명입니다." } })), /^[A-Z][^가-힣]+\.$/); }
  finally { setLang("ko"); }
});

test("a machine that began to run weakly is not said to be well again", () => {
  const was = (health: string) => deviceRevision({ ...chiller, health } as Actuator, snapshot());
  assert.deepEqual(changedSince(was("normal"), was("degraded"), "root_zone_chiller"), ["설비가 성능 저하를 보고함"]);
  assert.deepEqual(changedSince(was("degraded"), was("normal"), "root_zone_chiller"), ["설비가 다시 정상으로 응답함"]);
});
