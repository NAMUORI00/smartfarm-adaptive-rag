import assert from "node:assert/strict";
import { test } from "node:test";
import { byHarvest, harvestIsNear, harvestPhrase, harvestState } from "./farmer/console/harvest.ts";
import { setLang } from "./farmer/i18n.ts";

const now = Date.parse("2026-10-09T03:00:00Z"); // noon in Seoul
const at = (from: string | null, to: string | null = null) => harvestState({ planned_harvest_from: from, planned_harvest_to: to }, now);

test("a crop inside its window is in season, not late", () => {
  assert.deepEqual([at("2026-09-29", "2026-10-09").phase, at("2026-09-29", "2026-10-09").text], ["now", "수확 기간, 오늘까지"]);
  assert.equal(at("2026-10-05", "2026-10-12").text, "수확 기간, 3일 남음");
  assert.equal(at("2026-10-09", "2026-10-12").phase, "now");
});

test("late is counted from the last registered day", () => {
  const late = at("2026-09-26", "2026-10-06");
  assert.deepEqual([late.phase, late.days, late.tone, late.short], ["past", 3, "warn", "3일 지남"]);
  // With only a first date, that date is the plan.
  assert.deepEqual([at("2026-10-08").phase, at("2026-10-08").days], ["past", 1]);
  assert.equal(at("2026-10-09").phase, "now");
});

test("before the window the days are counted down, and no date is said plainly", () => {
  assert.deepEqual([at("2026-10-12").phase, at("2026-10-12").short, at("2026-10-12").tone], ["before", "D-3", "info"]);
  assert.equal(at("2027-05-01", "2027-05-15").tone, "plain");
  assert.deepEqual([at(null).phase, at(null).text], ["none", "수확 예정일 없음"]);
});

test("the most pressing crop comes first", () => {
  const states = [at("2026-10-12"), at("2026-10-05", "2026-10-12"), at("2026-09-26", "2026-10-06"), at(null)].sort(byHarvest);
  assert.deepEqual(states.map((s) => s.phase), ["past", "now", "before", "none"]);
  assert.deepEqual(states.map(harvestIsNear), [true, true, true, false]);
});

test("beside a crop's name the harvest is one phrase, with no comma inside it", () => {
  const states = [at("2026-09-29", "2026-10-09"), at("2026-10-05", "2026-10-12"), at("2026-09-26", "2026-10-06"), at("2026-10-12"), at(null)];
  assert.deepEqual(states.slice(0, 2).map(harvestPhrase), ["수확 오늘까지", "수확 3일 남음"]);
  for (const s of states) assert.doesNotMatch(harvestPhrase(s), /,/, s.phase);
  setLang("en");
  try { assert.deepEqual([at("2026-09-29", "2026-10-09"), at("2026-10-05", "2026-10-10")].map(harvestPhrase), ["harvest ends today", "harvest ends in 1 day"]); } finally { setLang("ko"); }
});
