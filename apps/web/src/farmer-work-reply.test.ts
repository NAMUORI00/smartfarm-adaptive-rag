import assert from "node:assert/strict";
import test from "node:test";
import { changeFailure } from "./farmer/console/work-change.ts";
import { placeText, saveFailure, savePlace } from "./farmer/console/work-form.ts";
import { recordRepair } from "./farmer/console/work-repair.ts";
import { replyKind } from "./farmer/console/work-reply.ts";
import { setLang } from "./farmer/i18n.ts";

const error = (status?: number, text = "x") => Object.assign(new Error(text), status ? { status } : {});

test("only a plain refusal means that nothing was done", () => {
  for (const status of [400, 403, 404, 409, 422]) assert.equal(replyKind(error(status)), "refused");
  for (const status of [undefined, 408, 500, 502, 503, 504]) assert.equal(replyKind(error(status)), "unknown");
  assert.equal(replyKind(error(429)), "busy");
  assert.equal(replyKind(null), "unknown");
});

test("a wait given up on is said as not known, and one that was not taken says when to try again", () => {
  assert.match(changeFailure(error(408)), /아직 모릅니다/);
  assert.match(changeFailure(error(429)), /요청이 많아 받지 않았습니다\. 잠시 뒤 다시/);
  assert.match(saveFailure(error(429, "요청 결과를 확인하지 못했습니다.")), /요청이 많아 받지 않았습니다/);
  setLang("en");
  try { for (const status of [408, 429]) assert.doesNotMatch(changeFailure(error(status)), /[가-힣]/); } finally { setLang("ko"); }
});

/** A farm that answers the question about a repair record, and the record itself, as given. */
const farm = (look: unknown, send: unknown) => {
  const calls: string[] = [], give = (name: string, v: unknown) => async () => { calls.push(name); if (v instanceof Error) throw v; return v as { request_status?: string }; };
  return { calls, look: give("look", look), send: give("send", send) };
};

test("a question about a repair record that is turned down or lost leaves the record unknown", async () => {
  for (const answer of [error(400), error(403), error(404), error(408), error(429), error(503), error(), {}, null]) {
    const f = farm(answer, {});
    assert.deepEqual(await recordRepair(true, f.look, f.send), { kind: "unknown", asked: true });
    assert.deepEqual(f.calls, ["look"], "nothing is sent on a guess");
  }
});

test("a repair record goes out again only when the farm says it does not have it", async () => {
  const there = farm({ request_status: "confirmed" }, {}), missing = farm({ request_status: "unknown" }, {});
  assert.deepEqual([await recordRepair(true, there.look, there.send), there.calls], [{ kind: "recorded" }, ["look"]]);
  assert.deepEqual([await recordRepair(true, missing.look, missing.send), missing.calls], [{ kind: "recorded" }, ["look", "send"]]);
});

test("a repair record that was refused is not recorded, and one without an answer is not known", async () => {
  const send = (e: Error) => { const f = farm({}, e); return recordRepair(false, f.look, f.send); };
  for (const status of [403, 409, 422, 429]) assert.equal((await send(error(status))).kind, "refused");
  for (const status of [undefined, 408, 503]) assert.deepEqual(await send(error(status)), { kind: "unknown", asked: false });
});

test("a farm location that was kept is said to be, though its forecast did not come", async () => {
  const good = { configured: true, available: true }, refusal = () => "공개 데모는 저장하지 않습니다.";
  const both = await savePlace(async () => undefined, async () => good);
  assert.deepEqual(both, { saved: true, weather: good });
  assert.match(placeText(both, refusal), /저장했습니다\. 날씨 준비 알림/);
  const dry = await savePlace(async () => undefined, async (): Promise<typeof good> => { throw error(503); });
  assert.deepEqual(dry, { saved: true, weather: null });
  for (const end of [dry, { saved: true as const, weather: { configured: true, available: false } }]) assert.match(placeText(end, refusal), /위치는 저장했습니다\. 날씨 예보는 받지 못했습니다/);
});

test("a farm location that was turned down says why, and the forecast is not asked for", async () => {
  let asked = 0;
  const save = (e: Error) => savePlace(async () => { throw e; }, async () => { asked++; return null; });
  assert.equal(placeText(await save(error(403)), () => "까닭"), "까닭");
  assert.match(placeText(await save(error()), () => "까닭"), /저장됐는지 모릅니다/);
  assert.match(placeText(await save(error(429)), () => "까닭"), /잠시 뒤 다시/);
  assert.equal(asked, 0);
});
