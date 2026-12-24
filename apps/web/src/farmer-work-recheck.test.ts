import assert from "node:assert/strict";
import test from "node:test";
import { controlRequestKey } from "./control-request-key.ts";
import { endOf, endsToTell, givenUpText, lookUp, lookupText, recordOf, refusedAgain, settled, STILL_AT_WORK_MS } from "./farmer/console/work-recheck.ts";
import type { Lookup } from "./farmer/console/work-recheck.ts";
import { setLang } from "./farmer/i18n.ts";
import { controlInFlight, forgetControl, pendingControls, pendingItemId, rememberControl, sendControl, unconfirmedControls } from "./farmer/pending-controls.ts";
import type { PendingControl } from "./farmer/pending-controls.ts";
import type { Approval } from "./types";

const KEY = "7a052e83-4d10-4c31-9a77-8f1f1f0f2b11";
/** The list as the farm sends it: a change is kept under "control-" and the number it was sent with. */
const record = (more: Partial<Approval> = {}) => ({ id: "p1", correlationId: `control-${KEY}`, status: "approved", executionStatus: "applied_to_simulator", ...more }) as Approval;
const other = record({ id: "p0", correlationId: "control-another-number" });
/** A farm whose list reads as given, one reading after the other; the last one repeats. */
const farm = (...lists: (Approval[] | null)[]) => {
  let read = 0;
  return { calls: () => read, list: async () => { const at = lists[Math.min(read++, lists.length - 1)]; return at ? { state: "connected" as const, data: at } : { state: "unavailable" as const, data: [] }; } };
};
const SENT = 1_000_000;
const look = (f: ReturnType<typeof farm>, later: number, dropped = false, waits: number[] = []) => {
  let now = SENT + later;
  return lookUp({ sentAt: SENT, dropped }, KEY, f.list, async (ms) => { waits.push(ms); now += ms; }, () => now);
};

test("a change on record is shown by its number, and one reading is enough", async () => {
  const f = farm([other, record()]);
  const found = await look(f, 9_000);
  assert.equal(found.kind, "ended");
  assert.equal(found.kind === "ended" && found.record.id, "p1");
  assert.equal(f.calls(), 1);
  // The number a request is sent with is the one it is kept under.
  assert.equal(await controlRequestKey(KEY), KEY);
  assert.equal(recordOf([other], KEY), null);
});

test("a failed or refused record ends the matter too", async () => {
  assert.equal((await look(farm([record({ status: "failed", executionStatus: "failed" })]), 9_000)).kind, "ended");
  assert.equal((await look(farm([record({ status: "rejected", executionStatus: "not_executed" })]), 9_000)).kind, "ended");
});

test("'not there' is said by the second reading, never by one that was already on its way", async () => {
  const late = farm([other], [other, record()]);
  assert.equal((await look(late, 60_000)).kind, "ended");
  const never = farm([other]);
  assert.equal((await look(never, 60_000)).kind, "absent");
  assert.equal(never.calls(), 2);
  // A line that failed at once: the second reading waits until the request would have crossed the first.
  const waits: number[] = [];
  assert.equal((await look(farm([other]), 500, true, waits)).kind, "absent");
  assert.ok(waits[0] > 0);
});

test("while the farm may still be at work on it, nothing is said to be missing", async () => {
  assert.equal((await look(farm([other]), 9_000)).kind, "early");
  assert.equal((await look(farm([record({ status: "waiting", executionStatus: "not_executed" })]), 9_000)).kind, "early");
  assert.equal((await look(farm([record({ status: "waiting", executionStatus: "not_executed" })]), STILL_AT_WORK_MS)).kind, "open");
  // Saved by an earlier version, without the time it was sent.
  assert.equal((await lookUp({}, KEY, farm([other]).list, async () => undefined)).kind, "absent");
});

test("records that do not come leave it unknown", async () => {
  assert.equal((await look(farm(null), 60_000)).kind, "unread");
  assert.equal((await look(farm([other], null), 60_000)).kind, "unread");
});

test("each outcome is said in the reader's language, and only an absent one is said not to have arrived", () => {
  const kinds: Exclude<Lookup["kind"], "ended">[] = ["absent", "open", "early", "unread"];
  assert.match(lookupText("absent"), /앞의 요청은 장치에 닿지 않았습니다/);
  for (const k of ["open", "early", "unread"] as const) assert.doesNotMatch(lookupText(k), /닿지 않았습니다/);
  for (const k of ["early", "unread"] as const) assert.match(lookupText(k), /다시 보내지는 않았습니다/);
  setLang("en");
  try { for (const k of kinds) assert.doesNotMatch(lookupText(k), /[가-힣]/); } finally { setLang("ko"); }
});

const waiting = (id: string, target = "side_vent"): PendingControl => ({ requestId: id, revision: "r", draft: { target, zoneId: "zone-a", value: 15 } as unknown as PendingControl["draft"], sentAt: SENT });

test("a request on its way is not one without an answer, wherever it is asked from", async () => {
  const p = waiting("req-on-its-way");
  rememberControl("farm-t", p);
  let reply!: (v: string) => void, sent = 0;
  const first = sendControl(p.requestId, () => { sent++; return new Promise<string>((done) => { reply = done; }); });
  // The same change pressed again, or its screen opened again, joins the one that was sent.
  assert.equal(sendControl(p.requestId, async () => { sent++; return "second"; }), first);
  assert.equal(controlInFlight(p.requestId), first);
  assert.equal(pendingControls("farm-t").length, 1);
  assert.deepEqual(unconfirmedControls("farm-t"), []);
  reply("done");
  assert.equal(await first, "done");
  assert.equal(sent, 1);
  assert.equal(controlInFlight(p.requestId), undefined);
  assert.equal(unconfirmedControls("farm-t").length, 1);
  forgetControl("farm-t", p);
  assert.deepEqual(pendingControls("farm-t"), []);
});

test("a request whose line failed stays, with when it was sent", async () => {
  const p = waiting("req-lost");
  rememberControl("farm-t", p);
  await assert.rejects(sendControl(p.requestId, async () => { throw new TypeError("Failed to fetch"); }));
  const [kept] = unconfirmedControls("farm-t");
  assert.equal(kept.uncertain, true);
  assert.equal(kept.sentAt, SENT);
  forgetControl("farm-t", p);
});

test("the briefing's item finds its own request among several", () => {
  const vent = waiting("a"), fan = waiting("b", "ventilation_fan");
  assert.equal([fan, vent].find((p) => pendingItemId(p) === "pending:zone-a:side_vent"), vent);
  assert.equal(pendingItemId({ draft: { target: "heater" } as unknown as PendingControl["draft"] }), "pending:null:heater");
});

test("a change whose answer was lost ends by the farm's own list, found by its number alone", async () => {
  const lost = { requestId: KEY }, old = { requestId: "옛 번호 #1" }, still = { requestId: "still-waiting-0001" };
  const list = [other, record({ status: "failed", executionStatus: "failed" }), record({ id: "p2", correlationId: `control-${await controlRequestKey(old.requestId)}` }), record({ id: "p3", correlationId: "control-still-waiting-0001", status: "waiting", executionStatus: "not_executed" })];
  const found = await settled([lost, old, still], list, controlRequestKey);
  assert.deepEqual(found.map((f) => [f.asked, f.record.id]), [[lost, "p1"], [old, "p2"]]);
  // On record without its machine's answer is not an end.
  assert.equal(endOf(list, still.requestId), null);
  assert.deepEqual(await settled([lost], [other], controlRequestKey), []);
  assert.deepEqual(await settled([], list, controlRequestKey), []);
});

test("a 'no' to a second sending does not say how the first one ended", () => {
  for (const kind of ["open", "unread", "early"] as const) {
    assert.match(refusedAgain(kind)!, /^이번 요청은 받아들여지지 않았습니다\. .*아직 모릅니다/);
    assert.doesNotMatch(refusedAgain(kind)!, /변경하지 않았습니다|다시 보내지는 않았습니다/);
  }
  assert.match(refusedAgain("open")!, /기록에 있지만 장치가 답하지 않아/);
  // Its end is told by the record, and one that never arrived changed nothing.
  for (const kind of ["ended", "absent", undefined] as const) assert.equal(refusedAgain(kind), null);
  assert.match(givenUpText(), /모르는 채로 남으니/);
  setLang("en");
  try { for (const said of [refusedAgain("open")!, refusedAgain("unread")!, givenUpText()]) assert.doesNotMatch(said, /[가-힣]/); } finally { setLang("ko"); }
});

test("how a change ended is said once, however often the list tells it", () => {
  const a = { asked: { requestId: "a" } }, b = { asked: { requestId: "b" } };
  assert.deepEqual(endsToTell([a, b], null, new Set()), { close: [a, b], say: [a, b] });
  // Told from its box a moment ago, and found again by a screen drawn before that.
  assert.deepEqual(endsToTell([a], null, new Set(["a"])), { close: [a], say: [] });
  assert.deepEqual(endsToTell([a, b], "a", new Set()), { close: [a], say: [a] });
  // Another question is open: nothing is closed under it.
  assert.deepEqual(endsToTell([a, b], "c", new Set()), { close: [], say: [] });
});

test("a request kept after it was turned down is still found when the page opens again", () => {
  const p = { ...waiting("req-refused-again"), earlier: true, refused: true, dropped: true };
  rememberControl("farm-t", p);
  assert.deepEqual(unconfirmedControls("farm-t").map((k) => [k.requestId, k.earlier, k.refused, k.uncertain]), [["req-refused-again", true, true, true]]);
  forgetControl("farm-t", p);
});
