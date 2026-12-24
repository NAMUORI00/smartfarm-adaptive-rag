import test from "node:test";
import assert from "node:assert/strict";
import { changeMark, farmDays, findPost, normalizeQuestion, requestKey, seriesIndex, shiftTimes, stableBody } from "./demo/replay-core.ts";
import type { ReplayPost } from "./demo/replay-core.ts";
import { recordOf } from "./farmer/console/work-recheck.ts";
import type { Approval } from "./types";

test("a request is named by its path and its sorted, non-empty query", () => {
  assert.equal(requestKey("/v1/telemetry/series", "?zone_id=zone-a&hours=10"), "/v1/telemetry/series?hours=10&zone_id=zone-a");
  assert.equal(requestKey("/v1/audit/events", "?limit=25&q="), "/v1/audit/events?limit=25");
  assert.equal(requestKey("/v1/farm/layout", ""), "/v1/farm/layout");
});

test("recorded times move to now; dates move by whole days only when asked", () => {
  const day = 86_400_000;
  const text = JSON.stringify({ observed_at: "2026-10-09T11:09:05Z", at: "2026-10-09T11:09:05.123456+09:00", planted_on: "2026-09-20", note: "2026-10-09T11:09:05Z 기록" });
  const moved = JSON.parse(shiftTimes(text, 2 * day + 60_000, { days: 2 }));
  assert.equal(moved.observed_at, "2026-10-11T11:10:05.000Z");
  assert.equal(moved.at, "2026-10-11T02:10:05.123Z");
  assert.equal(moved.planted_on, "2026-09-22");
  assert.equal(JSON.parse(shiftTimes(text, 2 * day)).planted_on, "2026-09-20");
  assert.equal(shiftTimes(text, 0), text);
});

test("a time told in a sentence moves in its own clock; one inside an id stays", () => {
  const day = 86_400_000;
  const text = JSON.stringify({ a: "관측 시각: 2026-10-09T11:47:05+00:00", b: "| 항목 | 2026-10-09 20:40 관측 |", c: "Latest readings at **2026-10-09 11:47:05 UTC**", id: "series:zone-a:temperature:2026-10-09T11:10:00Z", at: "값\n2026-10-09T20:47:05+09:00 기준" });
  const moved = JSON.parse(shiftTimes(text, 74 * day + 3_600_000));
  assert.equal(moved.a, "관측 시각: 2026-12-22T12:47:05+00:00");
  assert.equal(moved.b, "| 항목 | 2026-12-22 21:40 관측 |");
  assert.equal(moved.c, "Latest readings at **2026-12-22 12:47:05 UTC**");
  assert.equal(moved.id, "series:zone-a:temperature:2026-10-09T11:10:00Z");
  assert.equal(moved.at, "값\n2026-12-22T21:47:05+09:00 기준");
});

test("what happened before the recording keeps one time in every frame of it", () => {
  const minute = 60_000, now = Date.parse("2026-12-22T10:00:00Z"), captured = Date.parse("2026-10-09T12:01:33Z"), began = Date.parse("2026-10-09T11:50:31Z");
  const frame = (at: string) => JSON.stringify({ created_at: "2026-09-28T01:10:33Z", observed_at: at });
  const show = (at: string) => JSON.parse(shiftTimes(frame(at), now - Date.parse(at), { past: { before: began, deltaMs: now - captured } }));
  const first = show("2026-10-09T11:51:31Z"), last = show("2026-10-09T12:01:22Z");
  assert.equal(first.created_at, last.created_at);
  assert.equal(first.observed_at, "2026-12-22T10:00:00.000Z");
  assert.equal(last.observed_at, "2026-12-22T10:00:00.000Z");
  assert.ok(Math.abs(Date.parse(first.created_at) - (Date.parse("2026-09-28T01:10:33Z") + now - captured)) < minute);
});

test("a crop is never harvested before the day it was planted", () => {
  // Recorded at 21:01, seen at 00:50: the hours have moved 74 days and a bit, the calendar 75.
  const day = 86_400_000;
  const text = JSON.stringify({ planted_on: "2026-09-09", occurred_at: "2026-09-09T02:31:00Z", planned_harvest_to: "2026-10-06" });
  const moved = JSON.parse(shiftTimes(text, 74 * day + 13_740_000, { days: 75 }));
  assert.equal(moved.planted_on, "2026-11-22");
  assert.equal(moved.occurred_at, "2026-11-22T06:20:00.000Z");
  assert.equal(moved.planned_harvest_to, "2026-12-20", "a date still to come keeps its distance from today");
});

test("dates follow the farm's calendar, not whole days of elapsed time", () => {
  const captured = Date.parse("2026-10-09T12:01:33Z");
  assert.equal(farmDays(captured, Date.parse("2026-12-21T23:00:00Z")), 74, "08:00 on 22 December in Korea");
  assert.equal(farmDays(captured, Date.parse("2026-12-22T14:59:00Z")), 74, "a minute before that midnight");
  assert.equal(farmDays(captured, Date.parse("2026-12-22T15:00:00Z")), 75);
});

test("a recorded sequence loops", () => {
  assert.equal(seriesIndex(0, 10_000, 6), 0);
  assert.equal(seriesIndex(25_000, 10_000, 6), 2);
  assert.equal(seriesIndex(65_000, 10_000, 6), 0);
  assert.equal(seriesIndex(1_000, 10_000, 0), -1);
});

test("a write is matched by what was asked, not by its request ids", () => {
  const posts: ReplayPost[] = [
    { method: "POST", path: "/v1/advisor/questions", body: { question: "고추냉이 잎이 누렇게 변하는 원인", client_turn_id: "a", selected_zone_ids: ["zone-a"], session_id: "s" }, file: "json/1.json", status: 200, recorded_at: "2026-10-09T00:00:00Z" },
    { method: "POST", path: "/v1/video/cameras/ask", body: { camera_id: "cam-a1", question: "잎?", lang: "ko" }, file: "json/2.json", status: 200, recorded_at: "2026-10-09T00:00:00Z" },
  ];
  const asked = findPost(posts, "POST", "/v1/advisor/questions", { session_id: "s", selected_zone_ids: ["zone-a"], question: " 고추냉이 잎이 누렇게 변하는 원인? ", client_turn_id: "b" });
  assert.equal(asked?.file, "json/1.json");
  assert.equal(findPost(posts, "POST", "/v1/advisor/questions", { question: "고추냉이 잎이 누렇게 변하는 원인", selected_zone_ids: ["zone-b"], session_id: "s" }), null, "the same question about another place is another question");
  assert.equal(findPost(posts, "POST", "/v1/video/cameras/ask", { camera_id: "cam-a1", question: "잎?", lang: "en" }), null);
  assert.equal(normalizeQuestion("  잎이   누렇다?? "), "잎이 누렇다");
  assert.equal(stableBody({ b: 1, a: { request_id: "x", q: 2 } }), '{"a":{"q":2},"b":1}');
});

test("a change made in the replay is filed under its request, where a lost answer is looked up", () => {
  const record = { id: "a", correlationId: changeMark("7a052e83-7ee6") } as Approval;
  assert.equal(recordOf([record], "7a052e83-7ee6"), record);
  assert.equal(recordOf([record], "another"), null);
});
