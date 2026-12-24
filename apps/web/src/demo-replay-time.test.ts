import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ANSWER_READS_MS, carryOn, conversation, countPeriods, findPost, heldValue, kept, missingTimes, recordedId, recordShift, shiftTimes } from "./demo/replay-core.ts";
import type { Asked, ReplayManifest, Telemetry } from "./demo/replay-core.ts";

const MINUTE = 60_000;
const recorded = (file: string) => new URL(`../public/demo-data/${file}`, import.meta.url);
const data = (file: string) => JSON.parse(readFileSync(recorded(file), "utf8"));
// The recording is kept on the demo branch only: what is checked against it is left out where it is not.
const here = existsSync(recorded("manifest.json")), needsRecording = { skip: here ? false : "the recording is on the demo branch" };
const manifest = (here ? data("manifest.json") : null) as ReplayManifest;
const captured = here ? Date.parse(manifest.captured_at) : Date.parse("2026-10-09T11:35:00Z");

test("the recording moves once, by whole minutes, and never past the moment the page was opened", () => {
  const opened = captured + 74 * 86_400_000 + 37_000, shift = recordShift(captured, opened);
  assert.equal(shift % MINUTE, 0);
  assert.ok(captured + shift <= opened && opened - (captured + shift) < MINUTE);
  // A change made at 34:51 and carried out at 34:52 is told as one minute wherever it is read.
  const told = JSON.parse(shiftTimes(JSON.stringify({ made: "2026-10-09T11:34:51Z", done: "2026-10-09T11:34:52Z" }), shift));
  assert.equal(told.made.slice(0, 16), told.done.slice(0, 16));
  assert.equal(recordShift(captured, captured + 2_000), 0);
});

test("whatever suggested question is pressed, its own answer is the newest at that place", needsRecording, () => {
  type Turn = { id: string; question: string; created_at: string; query_context: { bed_id: string | null; tier: number | null; selected_zone_ids: string[] }; response: { response_id: string } };
  const { turns } = data(manifest.get[manifest.advisor!.session_key].file) as { turns: Turn[] };
  const place = (t: Turn) => `${t.query_context.bed_id ?? ""}/${t.query_context.tier ?? ""}/${t.query_context.selected_zone_ids.join()}`;
  const posts = manifest.posts.filter((p) => p.path === "/v1/advisor/questions");
  const groups = new Map<string, Turn[]>();
  for (const p of posts) {
    const t = turns.find((x) => x.id === p.body!.client_turn_id)!, key = `${place(t)} ${p.body!.answer_language ?? "ko"}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  assert.ok(groups.size >= 6, "the whole farm, a zone and a bed, in both languages");
  const orders = <T,>(list: T[]): T[][] => (list.length < 2 ? [list] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));
  const shift = 80 * 86_400_000;
  for (const [key, list] of groups) for (const order of orders(list)) {
    // Every order, and the first one pressed once more at the end.
    const pressed = [...order, order[0]], asked: Asked[] = [];
    let newest = "";
    pressed.forEach((t, i) => {
      const at = captured + shift + (i + 1) * MINUTE;
      asked.push({ turn: t.id, at });
      const all = conversation(turns, manifest.advisor!.base_turns, asked, shift) as unknown as Turn[], top = all.filter((x) => place(x) === place(t)).at(-1)!;
      assert.equal(top.question, t.question, `${key}: ${order.map((x) => x.question.slice(0, 12)).join(" > ")}`);
      assert.notEqual(top.id, newest, "a new turn is announced");
      assert.equal(Date.parse(top.created_at), at, "told as of the asking");
      assert.equal(recordedId(top.response.response_id), t.response.response_id);
      newest = top.id;
    });
    assert.equal(new Set((conversation(turns, manifest.advisor!.base_turns, asked, shift) as unknown as Turn[]).map((t) => t.id)).size, asked.length + manifest.advisor!.base_turns.length);
  }
});

test("an answer tells the readings of the asking, and older records where they stand", () => {
  const turn = { id: "a", created_at: "2026-10-09T11:41:50Z", observed_at: "2026-10-09T11:41:48Z", controlled_at: "2026-10-09T11:34:52Z", response: { response_id: "r" } };
  const shift = 86_400_000, at = Date.parse("2026-10-10T13:00:00Z");
  const [told] = conversation([turn], [], [{ turn: "a", at }], shift) as unknown as (typeof turn)[];
  assert.equal(told.created_at, "2026-10-10T13:00:00.000Z");
  assert.equal(told.observed_at, "2026-10-10T12:59:58.000Z");
  assert.equal(told.controlled_at, "2026-10-10T11:34:52.000Z");
  assert.ok(ANSWER_READS_MS < 5 * MINUTE);
  assert.deepEqual(conversation([turn], ["a"], [], shift).map((t) => t.created_at), ["2026-10-10T11:41:50.000Z"], "what was there from the start is a record");
});

test("a recorded line stays where it was drawn and goes on to now", () => {
  const t = (iso: string, value: number) => ({ timestamp: `2026-10-09T${iso}Z`, value });
  const line: Telemetry = { start_at: "2026-10-09T01:51:10Z", end_at: "2026-10-09T11:51:10Z", series: [{ sensor: "air_temperature_c", zone_id: "zone-b", points: [t("01:59:58", 20), t("11:39:59", 21), t("11:49:59", 22), t("11:51:10", 23)] }] };
  const now = Date.parse("2026-10-09T12:25:00Z");
  assert.deepEqual(missingTimes(line.series[0].points, now).map((x) => new Date(x).toISOString().slice(11, 19)), ["11:59:59", "12:09:59", "12:19:59", "12:25:00"]);
  const seen: string[] = [];
  const next = carryOn(line, now, (at, zone, sensor) => { seen.push(`${zone}:${sensor}`); return at === now ? 25 : 24; });
  assert.deepEqual(next.series[0].points.map((p) => [p.timestamp.slice(11, 19), p.value]), [["11:39:59", 21], ["11:49:59", 22], ["11:59:59", 24], ["12:09:59", 24], ["12:19:59", 24], ["12:25:00", 25]], "the point of 01:59 has left the ten hours, and the recording's own now is not a step");
  assert.equal(next.start_at, "2026-10-09T02:25:00.000Z");
  assert.equal(next.end_at, "2026-10-09T12:25:00.000Z");
  assert.ok(seen.every((s) => s === "zone-b:air_temperature_c"));
  assert.deepEqual(carryOn(line, now, () => null).series[0].points.length, 2, "a value the page did not show is not made up");
});

test("a guide's harvest period is counted in months from the moved planting day", needsRecording, () => {
  const guide = { planted_on: "2026-11-02", passages: [{ periods: [{ label: null, months_min: 18, months_max: 24, from: "2028-05-05", to: "2028-11-03" }, { label: "밭재배", months_min: null, months_max: 14, from: null, to: "2028-01-03" }] }] };
  assert.deepEqual(countPeriods(guide).passages[0].periods.map((p) => [p.from, p.to]), [["2028-05-02", "2028-11-02"], [null, "2028-01-02"]]);
  const short = { planted_on: "2026-08-31", passages: [{ periods: [{ months_min: 18, months_max: 6, from: "", to: "" }] }] };
  assert.deepEqual(countPeriods(short).passages[0].periods[0], { months_min: 18, months_max: 6, from: "2028-02-29", to: "2027-02-28" });
  // On the day of the recording the sum gives what the server gave.
  for (const [key, entry] of Object.entries(manifest.get)) if (key.startsWith("/v1/knowledge/harvest-guide")) {
    const recorded = data(entry.file);
    assert.deepEqual(countPeriods(recorded), recorded, key);
  }
});

test("one irrigation stops by itself after two minutes; other changes hold", () => {
  const at = Date.parse("2026-12-22T10:00:00Z"), created_at = "2026-12-22T10:00:00Z";
  assert.equal(heldValue({ target: "irrigation_pump", value: true, created_at }, at + 119_000), true);
  assert.equal(heldValue({ target: "irrigation_pump", value: true, created_at }, at + 120_000), false);
  assert.equal(heldValue({ target: "root_zone_chiller", value: true, created_at }, at + 3_600_000), true);
  assert.equal(heldValue({ target: "side_vent", value: 40, created_at }, at + 3_600_000), 40);
});

test("a file that did not come is asked for again; one that came is not", async () => {
  let asks = 0;
  const read = kept(async () => { if (++asks === 1) throw new TypeError("Failed to fetch"); return "manifest"; });
  await assert.rejects(Promise.all([read(), read()]));
  assert.equal(asks, 1, "two who need it at once wait for the same one");
  assert.equal(await read(), "manifest");
  assert.equal(await read(), "manifest");
  assert.equal(asks, 2);
});

test("an answer asked for twice is looked up under its recorded id", needsRecording, () => {
  assert.equal(recordedId("advisor-75b7d13f9372#2"), "advisor-75b7d13f9372");
  assert.equal(recordedId("advisor-75b7d13f9372"), "advisor-75b7d13f9372");
  const recheck = manifest.posts.find((p) => p.path.endsWith("/recheck"))!;
  assert.ok(findPost(manifest.posts, "POST", recheck.path, { response_id: recordedId(`${recheck.body!.response_id}#3`) }));
});
