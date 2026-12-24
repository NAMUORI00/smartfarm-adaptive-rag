import assert from "node:assert/strict";
import test from "node:test";
import { count, farmClock, farmDay, farmParts, fixed } from "./farmer/formats.ts";

test("values of a kind keep the same count of decimals", () => {
  assert.equal(fixed(18, 1), "18.0");
  assert.equal(fixed(16.12, 1), "16.1");
  assert.equal(fixed(1234.5, 0), "1,235");
  assert.equal(fixed(-0.049, 2), "-0.05");
  assert.equal(count(1204), "1,204");
});

test("the farm's day turns at midnight in Seoul, wherever the browser is", () => {
  assert.equal(farmDay(Date.parse("2026-09-22T14:59:59Z")), "2026-09-22");
  assert.equal(farmDay(new Date("2026-09-22T15:00:00Z")), "2026-09-23");
});

test("midnight is 00, never 24", () => {
  const midnight = Date.parse("2026-09-22T15:00:00Z");
  assert.deepEqual(farmParts(midnight), { year: "2026", month: "09", day: "23", hour: "00", minute: "00" });
  assert.equal(farmClock(midnight), "00:00:00");
  assert.equal(farmClock(Date.parse("2026-09-23T06:20:07Z")), "15:20:07");
});
