import test from "node:test";
import assert from "node:assert/strict";
import { isWrite } from "./farmer/console/work-form.ts";
import { holdsEnter, onePress } from "./farmer/console/press-once.ts";
import { pendingControls } from "./farmer/pending-controls.ts";
import { isRecord, kept, readBack, readIds, visit } from "./farmer/storage.ts";

const odd = [null, "null", "5", "true", "{}", '"word"', '{"a":', "[null,1,{}]", '{"path":5,"payload":null}'];

test("a kept list of ids is a list of ids, whatever was left under its key", () => {
  for (const text of odd) assert.deepEqual(readIds(text), [], String(text));
  assert.deepEqual(readIds('["alert:a","alert:b"]'), ["alert:a", "alert:b"]);
  assert.deepEqual(readIds('["alert:a",4,null]'), ["alert:a"]);
});

test("a kept save is asked about only when it could be sent again", () => {
  for (const text of odd) assert.equal(readBack(text, isWrite), null, String(text));
  const write = { path: "/v1/cultivation/cycles/c1/events", payload: { kind: "harvest", weight_kg: 1.2, request_id: "r" } };
  assert.deepEqual(readBack(JSON.stringify(write), isWrite), write);
  assert.equal(readBack("[]", isRecord), null);
});

test("a kept equipment change that cannot be read is passed over; one of the version before is still asked about", () => {
  const farm = "farm-wasabi-a", at = (id: string) => `farmer.control.${farm}.${id}`;
  const draft = { id: "manual:zone-b:heater", origin: "manual", action: "set_actuator_state", zoneId: "zone-b", target: "heater", value: true, rationale: "", evidenceIds: [], advisorMessageId: null, advisorRunId: null, alertId: null, alertOccurrenceId: null, beforeState: "off" };
  odd.forEach((text, i) => { if (text !== null) kept.set(at(`odd-${i}`), text); });
  kept.set(at("no-value"), JSON.stringify({ draft: { target: "heater" }, requestId: "r" }));
  kept.set(at("req-old"), JSON.stringify({ draft, revision: "r1", requestId: "req-old", uncertain: true }));
  visit.set("farmer.pendingControl", JSON.stringify({ draft, revision: "r1", requestId: "req-older" }));
  assert.deepEqual(pendingControls(farm).map((p) => p.requestId).sort(), ["req-old", "req-older"]);
  assert.equal(visit.get("farmer.pendingControl"), null);
});

test("presses that run into one another are one press; another thing, or a pause, is another", () => {
  let t = 0;
  const press = onePress(() => t);
  const at = (ms: number, what = "growth") => { t = ms; return press(what); };
  assert.equal(at(0), true);
  for (const ms of [80, 400, 900, 1400]) assert.equal(at(ms), false, `${ms} ms, still the same run`);
  assert.equal(at(1450, "another question"), true);
  assert.equal(at(2100, "another question"), true, "after a pause it is meant");
});

test("Enter held down sends once, and still makes lines in a text", () => {
  const key = (k: string, repeat: boolean, tagName = "INPUT") => holdsEnter({ key: k, repeat, target: { tagName } });
  assert.equal(key("Enter", false), false);
  assert.equal(key("Enter", true), true);
  assert.equal(key("Enter", true, "BUTTON"), true);
  assert.equal(key("Enter", true, "TEXTAREA"), false);
  assert.equal(key("Backspace", true), false);
});
