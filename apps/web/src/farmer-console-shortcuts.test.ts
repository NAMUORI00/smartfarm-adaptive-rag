import assert from "node:assert/strict";
import { test } from "node:test";
import { callsFind, findKeys, SECTION_KEYS, shortcutFor, shortcutTable, typeAhead } from "./farmer/console/shortcuts.ts";
import type { Ahead, Press } from "./farmer/console/shortcuts.ts";
import { setLang } from "./farmer/i18n.ts";

const press = (key: string, more: Partial<Press> = {}) => shortcutFor({ key, ...more });

test("the number keys open the screens in the order of the bar", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => press(String(n))), SECTION_KEYS.map((view) => ({ do: "section", view })));
  assert.equal(press("9"), null);
  assert.equal(press("0"), null);
});

test("single letters open the tools, with or without caps lock", () => {
  assert.deepEqual(["a", "r", "w", "d"].map((k) => press(k)?.do), ["chat", "refresh", "wall", "theme"]);
  assert.equal(press("A")?.do, "chat");
  assert.equal(press("x"), null);
});

test("a letter typed with the Korean input on still counts by its key", () => {
  assert.equal(press("ㅁ", { code: "KeyA" })?.do, "chat");
  assert.equal(press("ㄱ", { code: "KeyR" })?.do, "refresh");
  assert.equal(press("ㅏ", { code: "KeyK", ctrlKey: true })?.do, "find");
  // A Latin letter is taken as printed, wherever its key sits.
  assert.equal(press("q", { code: "KeyA" }), null);
});

test("search opens with Ctrl K and with the Mac command key", () => {
  assert.equal(press("k", { ctrlKey: true })?.do, "find");
  assert.equal(press("k", { metaKey: true })?.do, "find");
  assert.equal(press("K", { ctrlKey: true, shiftKey: true }), null);
  assert.equal(press("k"), null);
});

test("keys the browser needs are left to it", () => {
  for (const key of ["a", "r", "w", "d", "1", "2"]) {
    assert.equal(press(key, { ctrlKey: true }), null);
    assert.equal(press(key, { metaKey: true }), null);
    assert.equal(press(key, { altKey: true }), null);
  }
  assert.equal(press("D", { shiftKey: true }), null);
});

test("nothing happens while someone is writing, a dialog is open, or the key was used already", () => {
  for (const key of ["1", "a", "d", "?", "Escape"]) {
    assert.equal(press(key, { typing: true }), null);
    assert.equal(press(key, { dialog: true }), null);
    assert.equal(press(key, { handled: true }), null);
    assert.equal(press(key, { isComposing: true }), null);
  }
  assert.equal(press("k", { ctrlKey: true, typing: true }), null);
  assert.equal(press("k", { ctrlKey: true, dialog: true }), null);
  // The box does not come, but the keys are known for its own, so the browser does not get them either.
  assert.ok(callsFind({ key: "k", ctrlKey: true, dialog: true }));
  for (const other of [{ key: "k" }, { key: "l", ctrlKey: true }, { key: "K", ctrlKey: true, shiftKey: true }, { key: "k", ctrlKey: true, altKey: true }]) assert.ok(!callsFind(other));
});

test("the search keys are printed as the keyboard at hand has them", () => {
  for (const apple of ["MacIntel", "iPad", "iPhone"]) assert.equal(findKeys(apple), "⌘ K");
  for (const other of ["Win32", "Linux x86_64", "Linux armv8l", ""]) assert.equal(findKeys(other), "Ctrl K");
  assert.equal(shortcutTable("MacIntel").find((s) => s.id === "find")?.keys, "⌘ K");
});

test("what is typed before the search box has arrived is kept for it and moves nothing", () => {
  const type = (keys: (string | Partial<Press>)[], every = 40) => {
    let ahead: Ahead = null, now = 1000;
    const taken = keys.map((k) => { const p = typeof k === "string" ? { key: k } : { key: "", ...k }; const step = typeAhead(ahead, p, now); ahead = step.ahead; now += every; return step.taken; });
    return { text: (ahead as Ahead)?.text ?? null, taken };
  };
  const find = { key: "k", ctrlKey: true };
  assert.deepEqual(type([find, "1", "7", "-", "4"]), { text: "17-4", taken: [false, true, true, true, true] });
  assert.equal(type([find, "A", " ", "r", "Backspace", "?"]).text, "A ?");
  // Enter would press whatever has the focus; the box shows what was typed and waits for it.
  assert.deepEqual(type([find, "7", "Enter"]), { text: "7", taken: [false, true, true] });
  // Jamo cannot be put together outside a field: the keys are kept, and the box reads them as Korean.
  assert.equal(type([find, { key: "ㅎ", code: "KeyG" }, { key: "ㅗ", code: "KeyH" }]).text, "gh");
  // Asked for twice, it still opens with what was typed.
  assert.equal(type([find, "1", find, "7"]).text, "17");
});

test("keys act again once the search box is there, is given up, or has not come", () => {
  const waiting: Ahead = { at: 1000, text: "17" };
  for (const p of [{ key: "4", dialog: true }, { key: "4", typing: true }, { key: "Escape" }]) assert.deepEqual(typeAhead(waiting, p, 1100), { ahead: null, taken: false });
  assert.deepEqual(typeAhead(waiting, { key: "4" }, 9000), { ahead: null, taken: false });
  assert.deepEqual(typeAhead(null, { key: "4" }, 1100), { ahead: null, taken: false });
  // The browser's own keys stay the browser's.
  assert.deepEqual(typeAhead(waiting, { key: "r", ctrlKey: true }, 1100), { ahead: waiting, taken: false });
  assert.deepEqual(typeAhead(waiting, { key: "Tab" }, 1100), { ahead: waiting, taken: false });
});

test("a key held down acts once", () => {
  assert.equal(press("d", { repeat: true }), null);
  assert.equal(press("r", { repeat: true }), null);
});

test("Escape goes one step back and a question mark shows the keys", () => {
  assert.equal(press("Escape")?.do, "back");
  assert.equal(press("?", { shiftKey: true })?.do, "help");
});

test("every key in the table does what the table says, in both languages", () => {
  for (const lang of ["ko", "en"] as const) {
    setLang(lang);
    const table = shortcutTable("Win32");
    assert.equal(new Set(table.map((s) => s.keys)).size, table.length);
    for (const s of table) {
      const action = s.keys === "Ctrl K" ? press("k", { ctrlKey: true }) : press(s.keys === "Esc" ? "Escape" : s.keys);
      assert.ok(action, `${s.keys} does something`);
      assert.equal(action.do === "section" ? action.view : action.do, s.id);
      assert.ok(s.label);
    }
  }
  setLang("ko");
});
