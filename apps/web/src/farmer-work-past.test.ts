import assert from "node:assert/strict";
import test from "node:test";
import { pastChange } from "./farmer/console/work-past.ts";
import { changeSaid, demoLine, endsAtReply } from "./farmer/console/work-change.ts";
import { setLang } from "./farmer/i18n.ts";
import type { Approval } from "./types";

const DAY = "2026-12-20T";
const change = (at: string, more: object = {}) => ({ id: at, target: "root_zone_chiller", zoneId: "zone-b", requestedValue: "true", status: "approved", executionStatus: "applied_to_simulator", createdAtIso: `${DAY}${at}:00Z`, executedAt: `${DAY}${at}:00Z`, failureReason: null, verification: { outcome: "device_applied", requestedValue: true, detail: "" }, ...more }) as unknown as Approval;
const root = (more: object = {}) => ({ name: "근권 온도", unit: " °C", digits: 1, doubtSince: null, samples: [["02:00", 18.4], ["03:10", 18], ["03:40", 17.1], ["04:30", 16], ["06:00", 15.2]].map(([t, value]) => ({ time: `${DAY}${t}:00Z`, value })), ...more }) as unknown as Parameters<typeof pastChange>[2][number];

test("the last change is told with its ending and the reading on either side", () => {
  const last = change("03:17");
  const said = pastChange(last, [last], [root()]);
  assert.equal(said.text, "12.20 12:17 가동, 적용 확인");
  assert.equal(said.note, "근권 온도 직전 18.0 °C, 뒤 16.0 °C (12.20 13:30)");
  setLang("en");
  try { assert.doesNotMatch(`${pastChange(last, [last], [{ ...root(), name: "Root-zone temperature" }]).text} ${pastChange(last, [last], []).note ?? ""}`, /[가-힣]/); } finally { setLang("ko"); }
});

test("a reading after the machine was changed again, or after the sensor came into doubt, is not this change's", () => {
  const last = change("03:17"), next = change("04:00", { requestedValue: "false" });
  assert.match(pastChange(last, [next, last], [root()]).note!, /뒤 17\.1 °C/);
  assert.match(pastChange(last, [last], [root({ doubtSince: `${DAY}04:10:00Z` })]).note!, /뒤 17\.1 °C/);
});

test("without readings from that time it is said so, and a change that never ran is asked for none", () => {
  const old = change("00:10");
  assert.equal(pastChange(old, [old], [root()]).note, "이때의 측정값은 남아 있지 않습니다.");
  const failed = change("03:17", { status: "failed", executionStatus: "failed" });
  assert.deepEqual(pastChange(failed, [failed], [root()]), { text: "12.20 12:17 가동, 실패" });
});

const ended = (outcome: string | null, more: object = {}) => change("03:17", { verification: outcome ? { outcome, detail: "" } : null, ...more });

test("an answer is said as far as it goes: a change that answers no alert is not said to be watched", () => {
  assert.equal(changeSaid(ended("device_applied")), "장치가 응답했습니다.");
  assert.match(changeSaid(ended("recovery_pending")), /돌아오는지 지켜봅니다/);
  assert.match(changeSaid(ended("resolved")), /환경 회복을 확인/);
  assert.match(changeSaid(ended("mismatch")), /다릅니다/);
  assert.match(changeSaid(ended(null, { status: "failed", executionStatus: "failed", failureReason: "timed out" })), /응답을 받지 못했습니다/);
  assert.match(changeSaid(ended(null, { status: "rejected", executionStatus: "not_executed" })), /실행하지 않은/);
  assert.equal(endsAtReply("device_applied"), true);
  for (const o of ["recovery_pending", "unrecovered", "device_pending", null]) assert.equal(endsAtReply(o), false);
});

test("in a replay no machine is said to have answered, and what failed is still said to have failed", () => {
  for (const o of ["device_applied", "resolved", "recovery_pending"]) {
    assert.ok(changeSaid(ended(o), true).endsWith(demoLine()));
    assert.doesNotMatch(changeSaid(ended(o), true), /장치가 응답/);
  }
  assert.doesNotMatch(changeSaid(ended(null, { status: "failed", executionStatus: "failed" }), true), /화면의 값/);
  setLang("en");
  try { for (const o of ["device_applied", "resolved", "recovery_pending", "mismatch", "device_pending"]) for (const demo of [true, false]) assert.doesNotMatch(changeSaid(ended(o), demo), /[가-힣]/); } finally { setLang("ko"); }
});
