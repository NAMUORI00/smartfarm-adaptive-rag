import test from "node:test";
import assert from "node:assert/strict";
import { joinLines } from "./farmer/snapshot-lines.ts";
import { hasReading, lastRead, readingOr, sharedReads } from "./reads.ts";
import type { DashboardSnapshot } from "./types";

/** A server whose answers are let go by hand. */
function server() {
  const out: { state: string; answer: () => void }[] = [];
  let state = "new";
  return { out, change: (to: string) => { state = to; }, ask: () => new Promise<string>((done) => { const seen = state; out.push({ state: seen, answer: () => done(seen) }); }) };
}

test("two who read a list at once share one read", async () => {
  const s = server(), reads = sharedReads();
  const both = Promise.all([reads.read("cases", s.ask), reads.read("cases", s.ask)]);
  assert.equal(s.out.length, 1);
  s.out[0].answer();
  assert.deepEqual(await both, ["new", "new"]);
  void reads.read("cases", s.ask);
  assert.equal(s.out.length, 2, "the next one asks again");
});

test("a read made after a change never shares one that left before it", async () => {
  const s = server(), reads = sharedReads();
  const before = reads.read("cases", s.ask);
  await reads.write(async () => { s.change("acknowledged"); });
  const after = reads.read("cases", s.ask);
  assert.equal(s.out.length, 2);
  s.out[0].answer();
  assert.equal(await before, "new");
  // The old one coming in does not open the way for a third while the new one is still out.
  const third = reads.read("cases", s.ask);
  assert.equal(s.out.length, 2);
  s.out[1].answer();
  assert.deepEqual(await Promise.all([after, third]), ["acknowledged", "acknowledged"]);
});

test("a change that failed also ends the sharing: nobody knows how far it got", async () => {
  const s = server(), reads = sharedReads();
  void reads.read("cases", s.ask);
  await assert.rejects(reads.write(async () => { throw new Error("timeout"); }));
  void reads.read("cases", s.ask);
  assert.equal(s.out.length, 2);
});

test("a late answer does not put back what the screen has moved on from", async () => {
  const leave = lastRead(), shown: string[] = [];
  const read = async (key: string, value: string, wait: Promise<void>) => { const latest = leave(key); await wait; if (latest()) shown.push(value); };
  let slow = () => {};
  const first = read("turns", "without the answer", new Promise((done) => { slow = done; }));
  await read("turns", "with the answer", Promise.resolve());
  await read("records", "seen", Promise.resolve());
  slow();
  await first;
  assert.deepEqual(shown, ["with the answer", "seen"]);
});

test("a sensor that sent no value is left out; zero and no are values", () => {
  for (const value of [0, -3.2, 64.9992, "18.0", false, true]) assert.ok(hasReading(value), String(value));
  for (const value of [null, undefined, "", " ", "NaN", Number.NaN, Infinity, {}, []]) assert.equal(hasReading(value), false, JSON.stringify(value));
  assert.deepEqual([0, false, 12, null, undefined, Number.NaN].map(readingOr), [0, false, 12, null, null, null], "a machine that is off, or at zero, has reported so");
});

test("past readings that did not come take nothing else with them", () => {
  type Shown = Pick<DashboardSnapshot, "generatedAt" | "zones" | "telemetry" | "telemetryByZone"> & { metrics: string };
  const line = (n: number) => Array.from({ length: n }, () => ({})) as DashboardSnapshot["telemetry"];
  const next: Shown = { generatedAt: "2026-12-22T10:00:30Z", zones: ["zone-a", "zone-b"], telemetry: [], telemetryByZone: { "zone-b": line(2) }, metrics: "new" };
  const first = joinLines<Shown>(null, next, ["zone-a"]);
  assert.equal(first.metrics, "new", "the readings of now are shown");
  assert.deepEqual(Object.keys(first.telemetryByZone), ["zone-b"]);
  const had: Shown = { ...next, generatedAt: "2026-12-22T10:00:31Z", telemetry: line(5), telemetryByZone: { "zone-a": line(5), "zone-b": line(1) }, metrics: "newer" };
  const joined = joinLines(had, next, ["zone-a"]);
  assert.equal(joined.metrics, "newer", "a late read does not put back older values");
  assert.deepEqual([joined.telemetry.length, joined.telemetryByZone["zone-a"].length, joined.telemetryByZone["zone-b"].length], [5, 5, 2]);
});
