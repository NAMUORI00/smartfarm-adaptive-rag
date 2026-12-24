import test from "node:test";
import assert from "node:assert/strict";
import { kept } from "./farmer/storage.ts";

const use = (store: unknown) => Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true, writable: true });

test("a browser that refuses to keep anything holds the value until the page closes", () => {
  use({ getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } });
  assert.equal(kept.get("a"), null);
  assert.equal(kept.set("a", "1"), false, "it says the value will not last");
  assert.equal(kept.get("a"), "1");
  assert.ok(kept.keys().includes("a"));
  kept.remove("a");
  assert.equal(kept.get("a"), null);
});

test("a full disk keeps the newest value in memory over the older one on disk", () => {
  const disk: Record<string, string> = { b: "old" };
  let full = true;
  use(Object.defineProperties(disk, {
    getItem: { value: (k: string) => disk[k] ?? null, enumerable: false },
    setItem: { value: (k: string, v: string) => { if (full) throw new Error("quota"); disk[k] = v; }, enumerable: false },
    removeItem: { value: (k: string) => { delete disk[k]; }, enumerable: false },
  }));
  assert.equal(kept.set("b", "new"), false);
  assert.equal(kept.get("b"), "new");
  full = false;
  assert.equal(kept.set("b", "newer"), true);
  assert.equal(disk.b, "newer");
  assert.deepEqual(kept.keys(), ["b"]);
  kept.remove("b");
  assert.equal(kept.get("b"), null);
});
