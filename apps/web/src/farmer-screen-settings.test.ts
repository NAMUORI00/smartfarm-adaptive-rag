import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { cameraRecordsText, camerasText, sourceText } from "./farmer/console/settings-words.ts";
import { backOnce } from "./farmer/back-once.ts";
import type { CameraFeedList } from "./video-api.ts";
import { tourSteps } from "./farmer/console/tour-steps.ts";
import { answerWait } from "./farmer/console/chat-wait.ts";
import { fetchAhead } from "./farmer/fetch-ahead.ts";
import { setLang } from "./farmer/i18n.ts";
import { reducedMotion, setStill } from "./farmer/motion.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const inWindow = <T>(reduce: boolean, work: () => T): T => {
  const was = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  Object.defineProperty(globalThis, "matchMedia", { configurable: true, value: () => ({ matches: reduce }) });
  try { return work(); } finally { if (was) Object.defineProperty(globalThis, "matchMedia", was); else delete (globalThis as { matchMedia?: unknown }).matchMedia; }
};

test("less motion asked for by the device or here is enough, and turning it off here never overrules the device", () => {
  assert.equal(inWindow(false, reducedMotion), false);
  assert.equal(inWindow(true, reducedMotion), true);
  setStill(true);
  assert.equal(inWindow(false, reducedMotion), true);
  setStill(false);
  assert.equal(inWindow(false, reducedMotion), false);
  assert.equal(inWindow(true, reducedMotion), true);
});

test("every movement of the console's styles answers to the one switch, not to the device alone", () => {
  const folder = new URL("./farmer/", import.meta.url);
  const files = [...readdirSync(folder), ...readdirSync(new URL("console/", folder)).map((f) => `console/${f}`)].filter((f) => f.endsWith(".css"));
  assert.ok(files.length > 10);
  for (const file of files) assert.doesNotMatch(read(`./farmer/${file}`).replace(/\/\*[\s\S]*?\*\//g, ""), /prefers-reduced-motion/, file);
  assert.match(read("./farmer/farmer.css"), /\[data-still\] \*[^{]*\{[^}]*animation: none !important; transition: none !important/);
});

test("a screen's file is fetched ahead once, never on a spared line, and again after it failed", async () => {
  let calls = 0;
  const near = fetchAhead(async () => { calls += 1; }, () => false);
  near(); near(); near();
  assert.equal(calls, 1);
  fetchAhead(async () => { calls += 1; }, () => true)();
  assert.equal(calls, 1);
  let tries = 0;
  const broken = fetchAhead(() => { tries += 1; return Promise.reject(new Error("offline")); }, () => false);
  broken();
  await new Promise((r) => setTimeout(r, 0));
  broken();
  assert.equal(tries, 2);
});

test("on a phone the tour says nothing of places, numbers or keys that are not there", () => {
  const said = (listed: boolean, keyboard: boolean) => tourSteps({ listed, keyboard }).map((s) => s.text).join(" ");
  setLang("ko");
  assert.doesNotMatch(said(true, false), /실제로 있는 자리|배치도의 번호|단축키/);
  assert.match(said(false, true), /실제로 있는 자리[\s\S]*배치도의 번호/);
  setLang("en");
  assert.doesNotMatch(said(true, false), /where they really are|numbers match/);
  setLang("ko");
  assert.deepEqual(tourSteps({ listed: true, keyboard: true }).map((s) => s.id), tourSteps({ listed: false, keyboard: true }).map((s) => s.id));
});

test("only the answer a question waits for is news, not the one that stood at another place", () => {
  const w = answerWait("old-a");
  w.ask("왜 65도인가요?", "old-a");
  w.move("old-b");
  assert.equal(w.look("old-b"), "same");
  assert.equal(w.end("old-b", true), "왜 65도인가요?", "no answer came: the question comes back");
  assert.equal(w.look("old-a"), "other");
  w.ask("다시", "old-a");
  assert.equal(w.look("new"), "awaited");
  assert.equal(w.end("new", false), null);
  assert.equal(w.look("old-b"), "other");
});

test("the settings say in words where the values come from", () => {
  setLang("ko");
  const of = (inputMode: "live" | "replay" | "demo" | "mixed" | "unavailable", dataOrigin: "telemetry_service" | "fixture_fallback" = "telemetry_service") => sourceText({ inputMode, dataOrigin });
  const all = [of("live"), of("replay"), of("demo"), of("mixed"), of("unavailable"), of("live", "fixture_fallback"), sourceText(null)];
  assert.equal(new Set(all).size, all.length);
  for (const text of all) assert.doesNotMatch(text, /[a-z_]{3,}/);
});

test("what is read out for a button begins with what is written on it", () => {
  const shell = read("./farmer/console/Shell.tsx"), figure = read("./farmer/ArchitectureFigure.tsx");
  assert.match(shell, /aria-label=\{`\$\{L\("찾기", "Search"\)\} \$\{findKeys\(\)\}`\}/);
  assert.match(shell, /aria-label=\{`\$\{L\("경보", "Alerts"\)\} \$\{alarm\.count\}, \$\{alarm\.title\}`\}/);
  assert.doesNotMatch(figure.match(/<button[^>]*con-land-study[\s\S]*?onClick=\{\(\) => showStudy\(st\.no\)\}[^>]*>/)?.[0] ?? "", /aria-label/);
});

test("a record closed in the camera screen is sent before the page goes away", () => {
  const closing = read("./farmer/console/camera-closing.tsx"), api = read("./video-api.ts");
  assert.match(closing, /addEventListener\("pagehide", leave\)/);
  assert.match(closing, /visibilityState === "hidden"\) leave\(\)/);
  assert.match(closing, /patrolRequest\(farmId, suffix, body, undefined, true\)/);
  assert.match(api, /signal, keepalive, method/);
});

test("the settings never call cameras or records received when the last asking brought none", () => {
  setLang("ko");
  const camera = (id: string, state = "clear") => ({ id, state, latest: { recorded_at: "2026-12-23T12:40:00Z" } });
  const list = (cameras: unknown[], more = {}) => ({ enabled: true, receiving: true, segment_seconds: 10, cameras, ...more }) as unknown as CameraFeedList;
  const two = list([camera("a"), camera("b")]);
  assert.equal(camerasText({ list: two, error: "" }, "등록."), "카메라 2대에서 받는 중입니다.");
  assert.match(camerasText({ list: two, error: "Failed to fetch" }, "등록."), /^새 영상을 받지 못했습니다\. 2026\.12\.23 \d\d:40까지의 녹화입니다\.$/);
  assert.equal(camerasText({ list: list([camera("a"), camera("b", "no_signal")]), error: "" }, "등록."), "카메라 2대 중 1대에서 받는 중입니다.");
  assert.match(camerasText({ list: list([camera("a")], { receiving: false }), error: "" }, "등록."), /받지 않고/);
  assert.match(camerasText({ list: null, error: "" }, "등록."), /불러오는 중/);
  assert.match(camerasText({ list: null, error: "Failed to fetch" }, "등록."), /답이 오지 않습니다/);
  // No camera service here is an answer, not a missing one.
  assert.equal(camerasText({ list: null, error: "x (404)" }, "등록."), "등록.");
  const events = [1, 2, 3, 4];
  assert.equal(cameraRecordsText({ events, read: "ready", old: false, off: false }), "카메라 기록 4건을 받았습니다.");
  assert.match(cameraRecordsText({ events, read: "ready", old: true, off: false }), /^새 카메라 기록을 받지 못했습니다\..*4건/);
  assert.match(cameraRecordsText({ events: [], read: "failed", old: true, off: false }), /받지 못했습니다/);
  assert.equal(cameraRecordsText({ events: [], read: "ready", old: false, off: true }), "");
});

test("a button that goes back takes one step however often it is pressed, and works again after it", () => {
  const was = { window: globalThis.window, history: globalThis.history };
  let steps = 0;
  const page = Object.assign(new EventTarget(), { setTimeout: () => 1, clearTimeout: () => undefined });
  Object.assign(globalThis, { window: page, history: { back: () => { steps += 1; } } });
  try {
    backOnce(); backOnce();
    assert.equal(steps, 1);
    page.dispatchEvent(new Event("popstate"));
    backOnce();
    assert.equal(steps, 2);
    page.dispatchEvent(new Event("popstate"));
  } finally { Object.assign(globalThis, was); }
});

test("what plays or turns stops when less motion is asked for while it is on the screen", () => {
  for (const file of ["CameraView.tsx", "console/camera-screen.tsx", "FeedMedia.tsx", "FlowLanes.tsx"]) assert.match(read(`./farmer/${file}`), /useStopWhenStill\(\(\) => /, file);
  for (const name of ["FarmModel", "FarmBench"]) assert.match(read("./farmer/FarmerWorkspace.tsx"), new RegExp(`<${name}\\s+(//[^\\n]*\\s+)?key=\\{String\\(still\\)\\}`), name);
});

test("in a narrow window the note of a saved file is placed by the head, not by its button", () => {
  const narrow = read("./farmer/console/kit.css").match(/@media \(max-width: 899px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(narrow, /\.con-head \{ position: relative;/);
  assert.match(narrow, /\.con-save \{ position: static; \}/);
  assert.match(narrow, /\.con-save-note \{ right: 16px; left: 16px;/);
});
