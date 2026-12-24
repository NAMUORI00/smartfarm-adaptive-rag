import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { CAMERA, CAMERA_WAY, cameraY, planGeometry, pressAreas } from "./farmer/console/plan-geometry.ts";
import type { Target } from "./farmer/console/plan-geometry.ts";
import { reportBack } from "./farmer/console/route.ts";
import { cardAt, seenPart } from "./farmer/console/tour-place.ts";
import { tongueOf } from "./farmer/console/tongue.ts";
import { rackSide } from "./farmer/console/schematic-geometry.ts";
import { setLang } from "./farmer/i18n.ts";

const read = (path: string) => readFileSync(new URL(`./farmer/${path}`, import.meta.url), "utf8");
const size = (b: { left: number; top: number; right: number; bottom: number }) => [b.right - b.left, b.bottom - b.top];
const meet = (a: Target["box"], b: Target["box"]) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const box = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h });

/* ------------------------------------------------- the plan's press areas */

test("a small mark on the plan is pressed 40 across, and never through another mark", () => {
  const targets: Target[] = [
    { id: "camera", box: box(300, 200, 24, 24) }, { id: "pin", box: box(328, 202, 20, 20) }, { id: "zone", box: box(240, 180, 48, 21) }, { id: "alone", box: box(20, 20, 24, 24) },
    { id: "bed-1", box: box(180, 90, 120, 90), gives: true }, { id: "bed-2", box: box(300, 226, 120, 90), gives: true },
  ];
  const areas = pressAreas(targets, 40, { w: 600, h: 400 });
  for (const t of targets) {
    const at = areas.get(t.id)!;
    if (t.gives) { assert.deepEqual(at, t.box, t.id); continue; }
    assert.ok(size(at).every((v) => v >= 40), `${t.id} ${size(at)}`);
    for (const o of targets) if (o.id !== t.id && !o.gives) assert.ok(!meet(at, o.box), `${t.id} lies on ${o.id}`);
  }
});

test("a press area takes a bed's edge only when the floor around it runs out", () => {
  const bed: Target = { id: "bed", box: box(0, 30, 200, 100), gives: true };
  assert.equal(meet(pressAreas([{ id: "open", box: box(60, 4, 24, 20) }, bed], 40, { w: 400, h: 400 }).get("open")!, bed.box), true);
  assert.equal(meet(pressAreas([{ id: "open", box: box(60, 200, 24, 20) }, bed], 40, { w: 400, h: 400 }).get("open")!, bed.box), false);
  // It stays on the sheet, whatever it is short of there.
  const corner = pressAreas([{ id: "corner", box: box(0, 0, 20, 20) }], 40, { w: 30, h: 400 }).get("corner")!;
  assert.deepEqual([corner.left, corner.top, ...size(corner)], [0, 0, 30, 40]);
});

test("a camera inside the house hangs in the aisle, clear of the racks on either side", () => {
  for (const [w, h] of [[900, 420], [1040, 480], [1440, 640], [2560, 1000]]) {
    const g = planGeometry(w, h, 6, 3);
    for (const row of [0.8, 1, 1.05, 1.4, 1.9, 2]) {
      const y = cameraY(row, g), line = g.house.y + Math.round(row) * g.cellH;
      assert.ok(y > line - g.cellH / 2 && y < line + g.cellH / 2, `${w}px row ${row}`);
      // The plate and its arrow end above the row below.
      assert.equal(y, line + 10, `${w}px row ${row}`);
    }
    assert.ok(cameraY(-0.1, g) < g.house.y && cameraY(3.1, g) > g.house.y + g.house.h - CAMERA - CAMERA_WAY);
  }
});

test("a press between two racks of the section belongs to the nearer one", () => {
  const rack = (cx: number) => ({ x: cx - 17, y: 0, w: 34, h: 150, cx });
  assert.equal(rackSide([rack(100), rack(146), rack(192)]), 6);
  assert.equal(rackSide([rack(100)]), 0);
});

/* ---------------------------------------------------- where a report goes */

test("a report opened from the log goes back to the log as it was left, any other to the settings", () => {
  assert.deepEqual(reportBack({ from: "log", k: "alert", z: "zone-a", q: "냉각" }), { view: "log", params: { k: "alert", z: "zone-a", q: "냉각" } });
  assert.deepEqual(reportBack({}), { view: "settings", params: {} });
  assert.deepEqual(reportBack({ from: "elsewhere", k: "alert" }), { view: "settings", params: {} });
});

/* -------------------------------------------------------------- the tour */

test("the tour stands between the bar and the tab bar", () => {
  const view = { top: 52, bottom: 776, width: 390 }, card = { w: 358, h: 225 };
  const long = seenPart({ top: 60, left: 0, right: 390, bottom: 2400 }, view)!;
  assert.deepEqual(long, { top: 60, left: 0, width: 390, height: 716 });
  const inside = cardAt(long, card, view);
  assert.ok(inside.top + card.h <= view.bottom && inside.top >= view.top, JSON.stringify(inside));
  // Under a short thing, over one that stands low, in the middle with nothing to point at.
  assert.equal(cardAt({ top: 100, left: 20, width: 100, height: 40 }, card, view).top, 158);
  assert.equal(cardAt({ top: 700, left: 20, width: 100, height: 40 }, card, view).top, 457);
  assert.equal(cardAt(null, card, view).left, 16);
  assert.equal(seenPart({ top: 780, left: 0, right: 390, bottom: 900 }, view), null);
  // A window too low for the card keeps its top line, and the card its buttons.
  assert.ok(cardAt({ top: 60, left: 0, width: 390, height: 150 }, card, { top: 52, bottom: 210, width: 390 }).top >= 8);
});

/* ------------------------------------------------------- words and voices */

test("a title is said to be in its own language where that is not the screen's", () => {
  const titles: [string, string][] = [
    ["고추냉이 재배 기술 자료", "ko"], ["고추냉이(Wasabia japonica) 재배", "ko"], ["신미성분(血栓溶解)의 작용", "ko"], ["와사비(わさび) 재배와 수확 방법", "ko"],
    ["伊豆の本わさび, 豊かな清流と伝統的な栽培が育む味わい", "ja"], ["Izu Wasavisitor Center（伊豆わさビジターセンター）", "ja"], ["8月17日限定開催！ わさび夏祭り", "ja"],
    ["Chemical composition of extracts from leaves, stems and roots of wasabi", "en"], ["Frontiers", "en"], ["Microarray-based determination", "en"], ["6-(Methylsulfinyl)hexyl isothiocyanate", "en"], ["(Eutrema) genome", "en"],
  ];
  for (const lang of ["ko", "en"] as const) {
    setLang(lang);
    for (const [text, own] of titles) assert.equal(tongueOf(text), own === lang ? undefined : own, `${lang}: ${text}`);
    // An address, a code and a year are read the same way in every language.
    for (const text of ["izu-wasavc.city.izu.shizuoka.jp", "s41597-023-02356-z/tables/3", "10.3389/fpls.2022.1043378/text", "2019", "PDF", "", null, undefined]) assert.equal(tongueOf(text), undefined, `${lang}: ${text}`);
  }
  setLang("ko");
});

test("what the sighted read from a neighbour is in a button's own name", () => {
  const plan = read("console/Plan.tsx");
  // Two zones each have a fan: the zone comes first in the name, as it does in the equipment view.
  assert.match(plan, /const deviceLabel = [^\n]*`\$\{place\(zone\.label\)\} \$\{d\.short\}/);
  assert.equal(plan.match(/press\("device",/g)?.length, plan.match(/press\("device",[^\n]*deviceLabel\(zone, /g)?.length);
  assert.match(plan, /onHold\([^\n]*L\("조작 보류", "On hold"\)/);
  for (const name of ["console/camera-closing.tsx", "console/camera-records.tsx"]) assert.match(read(name), /aria-label=\{`\$\{(o\.)?label\}: \$\{recordTitle\(event\)\}`\}/, name);
  const log = read("console/EventBook.tsx");
  assert.match(log, /<p className="con-sr" role="status">\{told\}<\/p>/);
  assert.match(log, /setTold\(kept\.length \?/);
});

test("only what a screen holds is its main part, and the bars stand outside it", () => {
  const app = read("FarmerWorkspace.tsx"), root = app.indexOf("className={`farmer-workspace"), main = app.indexOf("<main");
  assert.equal(app.match(/<main[\s>]/g)?.length, 1);
  assert.ok(root > 0 && main > app.indexOf("<TopBar") && app.indexOf("<TabBar") > app.indexOf("</main>"), `${root} ${main}`);
  assert.ok(!/<main[^>]*aria-label/.test(app));
  // On a phone the chat covers all of it and takes its place.
  assert.match(app, /<ChatPanel[^>]*?whole=\{narrow\}/);
  assert.match(read("ChatPanel.tsx"), /role=\{props\.whole \? "main" : undefined\}/);
});

test("the settings have a drawing of their own", () => {
  const icons = read("FarmIcon.tsx"), of = (name: string) => icons.match(new RegExp(`^\\s*${name}: (.*)$`, "m"))?.[1];
  assert.ok(of("settings") && of("controls"));
  assert.notEqual(of("settings"), of("controls"));
});

/* --------------------------------------------------------------- colours */

const theme = read("console/theme.css");
const tokens = (css: string) => new Map([...css.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const block = (start: string) => { const at = theme.indexOf(start); assert.ok(at >= 0, start); return tokens(theme.slice(at, theme.indexOf("}", at))); };
const light = block("\n.farmer-workspace {"), dark = new Map([...light, ...block('.farmer-workspace[data-theme="dark"] {')]);
const sets: [string, Map<string, string>][] = [["light", light], ["dark", dark], ["light, firmer", new Map([...light, ...block(".farmer-workspace.high-contrast {")])], ["dark, firmer", new Map([...dark, ...block('.farmer-workspace.high-contrast[data-theme="dark"] {')])]];
const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("a field's edge stands 3:1 on every surface a field lies on, and a button's words 4.5:1 when it is off", () => {
  for (const [name, t] of sets) {
    for (const on of ["--paper", "--paper-2"]) assert.ok(contrast(t.get("--field-line")!, t.get(on)!) >= 3, `${name}: field on ${on} ${contrast(t.get("--field-line")!, t.get(on)!).toFixed(2)}`);
    assert.ok(contrast(t.get("--muted")!, t.get("--paper-3")!) >= 4.5, `${name}: off ${contrast(t.get("--muted")!, t.get("--paper-3")!).toFixed(2)}`);
  }
  const base = read("farmer.css");
  assert.match(base, /button:where\(:disabled\) \{[^}]*color: var\(--muted\)/);
  assert.match(base, /\.fm-primary:disabled \{[^}]*color: var\(--muted\)/);
  assert.match(base, /:is\(input, select, textarea\) \{ --line-strong: var\(--field-line\); \}/);
});

test("a contrast theme of the system's keeps the chosen, the lamps and the drawings apart", () => {
  const forced = theme.slice(theme.indexOf("@media (forced-colors: active)")), [first, second] = forced.split("@media (forced-colors: active) and");
  const hues = ["--lamp-ok", "--lamp-danger", "--on-lamp-warn", "--on-lamp-danger", "--zone-1", "--zone-2", "--zone-3"];
  for (const h of hues) { assert.equal(tokens(first).get(h), light.get(h), h); assert.equal(tokens(second).get(h), dark.get(h), h); }
  // Each kind of mark named there is one the screens still draw.
  const css = readdirSync(new URL("./farmer/console/", import.meta.url)).filter((f) => f.endsWith(".css") && f !== "theme.css").map((f) => read(`console/${f}`)).join("\n");
  const marks = [...new Set(forced.match(/\.con-[\w-]+/g))];
  assert.ok(marks.length > 20);
  assert.deepEqual(marks.filter((m) => !css.includes(m)), []);
  const kit = read("console/kit.css"), own = kit.slice(kit.indexOf("@media (forced-colors: active)"));
  for (const say of ['[aria-pressed="true"]', '[aria-selected="true"]', "[aria-current]", "background: Highlight", "color: HighlightText", ".fm-primary { border: 1px solid ButtonText; }"]) assert.ok(own.includes(say), say);
});

/* ------------------------------------------------- the frame and the chat */

test("a focus ring on the dark bar's chosen, light part is drawn in the light surface's blue", () => {
  const shell = read("console/shell.css");
  assert.match(shell, /\[aria-current="page"\][^{]*:focus-visible[^{]*\{[^}]*outline-color: var\(--accent\)/);
  assert.match(read("console/panel.css"), /\.con-tiers button\[aria-pressed="true"\]:focus-visible \{[^}]*var\(--accent\)/);
  // The settings button is lit while the settings are open, as the other parts are.
  assert.match(shell, /\.con-set\[aria-pressed="true"\][^{]*\{[^}]*background: var\(--paper\)/);
  assert.ok(contrast(light.get("--accent")!, light.get("--paper")!) >= 3 && contrast(dark.get("--accent")!, dark.get("--paper")!) >= 3);
});

test("the bar is fitted again when its words grow, not only when the window does", () => {
  const shell = read("console/Shell.tsx"), fit = shell.slice(shell.indexOf("function useFit"));
  assert.ok((fit.slice(0, fit.indexOf("\n}\n")).match(/\.observe\(/g)?.length ?? 0) >= 2);
});

test("in a low window the whole chat scrolls, its question box with it", () => {
  const chat = read("console/chat.css"), low = chat.slice(chat.indexOf("@media (max-height: 559px)"));
  assert.match(low, /\.con-chat \{[^}]*overflow: auto/);
  assert.match(low, /\.con-chat-body \{[^}]*overflow: visible/);
});
