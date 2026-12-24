import { L } from "../i18n.ts";
import { kept } from "../storage.ts";
import type { ConsoleView } from "./route";

/**
 * The console's keys. One key does one thing, and only while nobody is
 * writing and no dialog is open, so a letter typed into a field or a question
 * never moves the screen. Deciding what a key means is a plain function of
 * the press; the workspace listens and acts.
 */
export type ShortcutAction =
  | { do: "find" | "chat" | "refresh" | "wall" | "theme" | "help" | "back" }
  | { do: "section"; view: ConsoleView };

/** What of a key event the decision needs. A KeyboardEvent fits as it is; the last three are read from the event and the page (pressOf). */
export type Press = {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  /** Something nearer has already acted on the key. */
  handled?: boolean;
  /** The keys are going into a field. */
  typing?: boolean;
  /** A dialog stands over the screen and has the keys. */
  dialog?: boolean;
};

/** The screens behind 1 to 8, in the order of the bar. */
export const SECTION_KEYS: readonly ConsoleView[] = ["map", "climate", "equipment", "crops", "camera", "log", "library", "business"];
const LETTERS: Record<string, ShortcutAction> = { a: { do: "chat" }, r: { do: "refresh" }, w: { do: "wall" }, d: { do: "theme" } };
/** With the Korean input on, "A" may arrive as "ㅁ"; the key itself still says which one it was. */
const latin = (p: Press) => (/^[ -~]$/.test(p.key) ? p.key : /^Key([A-Z])$/.exec(p.code ?? "")?.[1].toLowerCase() ?? "");
/** A letter or a figure by itself can be turned off on this device (Settings.tsx). What prints the keys must not promise it then. */
export const singleKeysOff = () => kept.get("farmer.shortcuts") === "off";
/** The keys that call for the search box, wherever they are pressed. */
export const callsFind = (p: Press) => !!(p.ctrlKey || p.metaKey) && !p.altKey && !p.shiftKey && latin(p).toLowerCase() === "k";

export function shortcutFor(p: Press): ShortcutAction | null {
  if (p.handled || p.typing || p.dialog || p.isComposing || p.repeat || p.altKey) return null;
  const letter = latin(p).toLowerCase();
  if (p.ctrlKey || p.metaKey) return callsFind(p) ? { do: "find" } : null;
  if (p.key === "Escape") return { do: "back" };
  if (p.key === "?") return { do: "help" };
  if (p.shiftKey) return null;
  if (/^[1-8]$/.test(p.key)) return { do: "section", view: SECTION_KEYS[Number(p.key) - 1] };
  return LETTERS[letter] ?? null;
}

/** What was typed since the search box was called for, and when the last of it was. */
export type Ahead = { at: number; text: string } | null;
/** A box that has not come by now is not coming. */
const AHEAD_MS = 3000;
/**
 * The search box is a file of its own, so the first time it takes a moment to
 * arrive. What is typed meanwhile is meant for it: "17-4" must not open screen
 * 1 and screen 7. Says what has been typed so far, and whether this key was
 * taken for the box and has no other meaning.
 */
export function typeAhead(was: Ahead, p: Press, now: number): { ahead: Ahead; taken: boolean } {
  const waiting = was && now - was.at <= AHEAD_MS ? was : null;
  if (shortcutFor(p)?.do === "find") return { ahead: { at: now, text: waiting?.text ?? "" }, taken: false };
  if (!waiting || p.dialog || p.typing || p.handled || p.key === "Escape") return { ahead: null, taken: false };
  if (p.ctrlKey || p.metaKey || p.altKey || p.isComposing) return { ahead: waiting, taken: false };
  if (p.key === "Enter") return { ahead: waiting, taken: true };
  if (p.key === "Backspace") return { ahead: { at: now, text: waiting.text.slice(0, -1) }, taken: true };
  const letter = latin(p);
  return letter ? { ahead: { at: now, text: waiting.text + letter }, taken: true } : { ahead: waiting, taken: false };
}
let ahead: Ahead = null;
// Its button calls for the box just as Ctrl K does.
if (typeof document !== "undefined") document.addEventListener("click", (e) => {
  if (e.target instanceof Element && e.target.closest(".con-search")) ahead = { at: e.timeStamp, text: "" };
}, true);
/** Hands the search box, once it is there, what was typed on its way. */
export function takeAhead(): string {
  const text = ahead?.text ?? "";
  ahead = null;
  return text;
}

/** Fields that take letters or figures; a checkbox, a radio button and a slider do not. */
const WRITES = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * A key event with what the page adds to it: whether it was used already,
 * whether someone is writing, in a field or ahead of the search box, and
 * whether a dialog is open. To be asked once for each key, because it also
 * keeps what is typed ahead.
 */
export function pressOf(e: KeyboardEvent): Press {
  const at = e.target instanceof Element ? e.target : null;
  const p: Press = {
    key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, repeat: e.repeat, isComposing: e.isComposing, handled: e.defaultPrevented,
    typing: !!at?.closest(WRITES),
    dialog: [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].some((el) => el.getClientRects().length > 0),
  };
  // Under a dialog the box does not come, and the browser must not take the same keys for its address bar.
  if (p.dialog && callsFind(p)) e.preventDefault();
  const step = typeAhead(ahead, p, e.timeStamp);
  ahead = step.ahead;
  if (!step.taken) return p;
  e.preventDefault();
  return { ...p, typing: true };
}

export type Shortcut = { id: string; keys: string; label: string; group: "screens" | "tools" };

/** The keys of the search box as they are printed on this device: an Apple keyboard has ⌘ where the others have Ctrl. */
export function findKeys(platform = typeof navigator === "undefined" ? "" : navigator.platform): string {
  return /^(Mac|iP)/.test(platform) ? "⌘ K" : "Ctrl K";
}

/** The table the help window prints, in the language in use and with the keys of this device. */
export function shortcutTable(platform?: string): Shortcut[] {
  const names: Record<string, string> = {
    map: L("현황", "Overview"), climate: L("환경", "Climate"), equipment: L("설비", "Equipment"), crops: L("재배", "Crops"),
    camera: L("카메라", "Cameras"), log: L("기록", "Log"), library: L("자료실", "Library"), business: L("경영", "Business"),
  };
  return [
    ...SECTION_KEYS.map((view, i): Shortcut => ({ id: view, keys: String(i + 1), label: names[view], group: "screens" })),
    { id: "find", keys: findKeys(platform), label: L("찾기", "Search"), group: "tools" },
    { id: "chat", keys: "A", label: L("AI 상담", "Ask AI"), group: "tools" },
    { id: "refresh", keys: "R", label: L("새로 받기", "Refresh readings"), group: "tools" },
    { id: "wall", keys: "W", label: L("벽걸이 화면", "Wall screen"), group: "tools" },
    { id: "theme", keys: "D", label: L("밝은 화면, 어두운 화면", "Light or dark"), group: "tools" },
    { id: "help", keys: "?", label: L("단축키 보기", "Keyboard shortcuts"), group: "tools" },
    { id: "back", keys: "Esc", label: L("한 단계 뒤로", "One step back"), group: "tools" },
  ];
}
