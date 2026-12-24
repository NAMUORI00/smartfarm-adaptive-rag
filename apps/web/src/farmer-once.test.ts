import test from "node:test";
import assert from "node:assert/strict";
import { once } from "./farmer/once.ts";

test("a screen's file is asked for once, and everyone who wants it waits for the same arrival", async () => {
  let asked = 0, arrive: (v: string) => void = () => {};
  const load = once(() => { asked += 1; return new Promise<string>((ok) => { arrive = ok; }); });
  const first = load(), second = load();
  assert.equal(asked, 1);
  assert.equal(first, second);
  arrive("here");
  assert.deepEqual(await Promise.all([first, second, load()]), ["here", "here", "here"]);
  assert.equal(asked, 1);
});

test("a file that did not come may be asked for again", async () => {
  let asked = 0;
  const load = once(async () => { asked += 1; if (asked === 1) throw new Error("Failed to fetch dynamically imported module"); return "here"; });
  await assert.rejects(load(), /Failed to fetch/);
  assert.equal(await load(), "here");
  assert.equal(asked, 2);
});
