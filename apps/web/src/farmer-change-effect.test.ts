import assert from "node:assert/strict";
import test from "node:test";
import { appliedAt, earlier, effectOf, stretchOf } from "./farmer/console/change-effect.ts";
import { around } from "./farmer/console/log-detail.ts";
import { gapText } from "./farmer/flow-model.ts";

const at = (clock: string) => `2026-10-09T${clock}:00Z`;
const change = (id: string, clock: string, over: Record<string, unknown> = {}) => ({ id, target: "root_zone_chiller", zoneId: "zone-b", status: "approved", executionStatus: "applied_to_simulator", createdAtIso: at(clock), executedAt: at(clock), ...over }) as never;
// The chiller of zone B: stopped at 20:34 and started again at 20:42. The root zone warmed to 18 between, then cooled.
const stop = change("stop", "20:34"), start = change("start", "20:42");
const list = [start, stop, change("refused", "20:36", { status: "rejected", executionStatus: "not_executed" }), change("other", "20:37", { zoneId: "zone-a" }), change("failed", "20:38", { executionStatus: "failed" })];
const record = ([["20:10", 16], ["20:20", 16], ["20:30", 16], ["20:40", 18], ["20:51", 16.4], ["21:00", 16]] as [string, number][]).map(([clock, value]) => ({ time: at(clock), value }));
const points = record.map((r) => ({ t: Date.parse(r.time), v: r.value }));

test("a change is judged only while the machine stood as it left it", () => {
  assert.deepEqual(stretchOf(stop, list), { from: null, until: at("20:42") });
  assert.deepEqual(stretchOf(start, list), { from: at("20:34"), until: null });
  const stopped = effectOf(points, at("20:34"), stretchOf(stop, list))!, started = effectOf(points, at("20:42"), stretchOf(start, list))!;
  // What followed the stop is the 18 degrees at 20:40, not the 16 the next start brought.
  assert.deepEqual([stopped.before, stopped.after], [{ v: 16, n: 3 }, { t: Date.parse(at("20:40")), v: 18 }]);
  assert.equal(stopped.points.at(-1)!.t, Date.parse(at("20:40")));
  // And the start is set beside the 18 it began from, not the average of an hour before the stop.
  assert.deepEqual([started.before, started.after.v], [{ v: 18, n: 1 }, 16]);
});

test("a change made again before any reading came has no result to show", () => {
  assert.equal(effectOf(points, at("20:41"), { from: null, until: at("20:42") }), null);
  assert.equal(effectOf([{ t: Date.parse(at("20:30")), v: NaN }, { t: Date.parse(at("20:50")), v: 16 }], at("20:42")), null);
  // Without other changes everything within an hour and a half on either side counts.
  assert.equal(effectOf(points, at("20:34"))!.after.v, 16);
});

test("the readings beside a change in the log end at the machine's next change too", () => {
  const { from, until } = stretchOf(stop, list), seen = around(record, at("20:34"), until, from)!;
  assert.deepEqual([seen.before?.value, seen.after?.value, seen.points.length], [16, 18, 4]);
  const next = stretchOf(start, list), after = around(record, at("20:42"), next.until, next.from)!;
  assert.deepEqual([after.before?.value, after.after?.value], [18, 16]);
  // Changed twice within ten minutes: nothing was read in between, and nothing earlier is passed off as it.
  const quick = around(record, at("20:36"), at("20:38"), at("20:34"))!;
  assert.deepEqual([quick.before, quick.after], [null, null]);
  assert.deepEqual([earlier(null, "b"), earlier(at("20:42"), at("20:34")), earlier(at("20:34"), null)], ["b", at("20:34"), at("20:34")]);
});

test("a recovery is timed from when the machine was seen to have taken the change", () => {
  const action = { executedAt: "2026-09-28T01:02:49Z", verification: { checkedAt: "2026-09-28T01:03:30Z" } };
  assert.equal(gapText(appliedAt(action), "2026-09-28T01:06:18Z"), "2분 48초");
  assert.equal(appliedAt({ executedAt: at("20:34"), verification: null }), at("20:34"));
  assert.equal(appliedAt({}), null);
});
