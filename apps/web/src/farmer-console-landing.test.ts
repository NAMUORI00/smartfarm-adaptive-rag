import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { CropCycle, FarmLayout } from "./farm-spatial";
import type { Actuator, Alert, DashboardSnapshot, Evidence, Metric } from "./types";
import { grown, houseGeometry, PLATE, shelfGeometry, SOIL } from "./farmer/console/landing-house.ts";
import type { House, Pt } from "./farmer/console/landing-house.ts";
import { answerParts, askedFirst, gateScale, questionWords, rootZoneEntry, searched, shorten, sourceParts, tidy, together, viewSays } from "./farmer/console/landing-line.ts";
import { farmNow } from "./farmer/console/landing-now.ts";
import { setLang } from "./farmer/i18n.ts";

afterEach(() => setLang("ko"));

// ---------------------------------------------------------------- this farm now

const now = Date.parse("2026-10-09T03:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const layout = {
  schema_version: "1", id: "l", farm_id: "farm-wasabi-a", revision: 1, name: "고추냉이 고설베드 A동",
  zones: [{ id: "zone-a", label: "1구역" }],
  beds: [1, 2].map((n) => ({ id: `bed-0${n}`, zone_id: "zone-a", label: `${n}번 베드`, tiers: [1, 2, 3, 4].map((tier) => ({ tier })) })),
  actuators: [],
} as unknown as FarmLayout;
const cycle = {
  id: "c", bed_id: "bed-01", tier: 1, crop: "고추냉이", cultivar: "달마", harvest_part: "근경", planted_on: "2026-08-20", initial_count: 24, remaining_count: 24,
  planned_harvest_from: null, planned_harvest_to: null, status: "growing", latest_observation: null, harvests: [],
} as unknown as CropCycle;
const machine = (target: string, value: number | boolean) => ({
  key: `zone-a:${target}`, target, label: target, state: "", controllable: true, executionScope: "simulator_only", capability: null, zoneId: "zone-a",
  desiredValue: value, reportedValue: value, effectiveValue: value, mode: "scheduled", health: "normal", feedbackAt: ago(2000),
}) as unknown as Actuator;
// One broken thermometer sets off two of the farm's rules at the same moment.
const alert = (rule: string, severity: Alert["severity"]) => ({ id: `farm-wasabi-a:zone-a:air_temperature_c:${rule}`, occurrenceId: `o-${rule}`, kind: "sensor_health", status: "new", severity, zoneId: "zone-a", title: "", detail: "", time: "", occurredAt: ago(60_000) }) as unknown as Alert;
const snapshot = (over: Partial<DashboardSnapshot> = {}) => ({
  metrics: [{ key: "air_temperature_c", label: "", value: "18", unit: "°C", status: "normal", zoneId: "zone-a", observedAt: ago(2000) } as unknown as Metric],
  alerts: [alert("quality", "warning"), alert("gap", "critical")], actuators: [machine("heater", true), machine("root_zone_chiller", false)], ...over,
}) as unknown as DashboardSnapshot;
const read = (over: Partial<Parameters<typeof farmNow>[0]> = {}) => farmNow({ snapshot: snapshot(), connected: true, unreached: false, replay: false, layout, cycles: [cycle], cyclesState: "ready", cases: [], approvals: [], now, ...over });

test("the farm's line counts what the dashboard counts: one fault once, planted tiers of all, machines running of all", () => {
  const line = read();
  assert.equal(line.farm, "고추냉이 고설베드 A동");
  assert.deepEqual(line.crops, { planted: 1, tiers: 8 });
  assert.deepEqual(line.machines, { running: 1, total: 2 });
  assert.deepEqual(line.alerts, { count: 1, tone: "danger" }, "two rules on one sensor are one fault, at the higher grade");
  assert.deepEqual([line.line.state, line.line.text, line.line.at], ["ok", "정상 수신", "11:59"]);
  assert.deepEqual(read({ snapshot: snapshot({ alerts: [] }) }).alerts, { count: 0, tone: "none" });
});

test("the farm's line never calls a recording live, and says when it is waiting or cut off", () => {
  assert.deepEqual([read({ replay: true }).line.text, read({ replay: true }).line.state], ["기록 재생", "wait"]);
  const first = read({ snapshot: null, connected: false, cyclesState: "loading", cycles: [] });
  assert.deepEqual([first.line.text, first.line.at, first.crops, first.machines, first.alerts], ["연결 중", null, null, null, null], "nothing that has not arrived is a zero");
  const cut = read({ connected: false });
  assert.deepEqual([cut.line.state, cut.line.text, cut.line.at], ["down", "수신 끊김", "11:59"], "the last figures stay with their time");
  assert.deepEqual(cut.crops, { planted: 1, tiers: 8 });
  assert.equal(read({ snapshot: null, connected: false, unreached: true }).line.text, "수신 끊김");
  assert.equal(read({ cyclesState: "failed" }).crops, null);
  setLang("en");
  assert.equal(read({ connected: false }).line.text, "Disconnected");
});

// ------------------------------------------------------------ the greenhouse, cut across

const SIZES = [[836, 306, 40, 470, 674, 58], [596, 300, 24, 324, 450, 76], [336, 190, 107, 170, 242, 0], [300, 190, 107, 151, 211, 0]] as const;
const cut = ([w, h, camera, thermometer, command, words]: (typeof SIZES)[number]) => houseGeometry({ w, h, camera, thermometer, command, words });
const inside = (g: House, [x, y]: Pt) => x >= g.left && x <= g.w && y >= 0 && y <= g.ground;

test("the greenhouse keeps to its sheet at every width, and nothing stands in anything else", () => {
  for (const size of SIZES) {
    const g = cut(size), name = `${size[0]}x${size[1]}`;
    assert.equal(g.ground, size[1] - SOIL - 1, name);
    assert.ok(g.right + PLATE <= g.w, `${name}: the fan stands in the wall`);
    assert.ok(g.racks.length >= 2 && g.tierH > 12, `${name}: four tiers can be told apart`);
    for (const r of g.racks) assert.ok(r.x > g.left && r.x + r.w < size[4] && r.y + r.h === g.ground, `${name}: a rack left of the command line, on the ground`);
    for (let i = 1; i < g.racks.length; i += 1) assert.ok(g.racks[i].x > g.racks[i - 1].x + g.racks[i - 1].w, `${name}: an aisle between racks`);
    for (const line of [...g.rising, g.command.bus, ...g.command.branches, ...g.pipe]) for (const p of line) assert.ok(inside(g, p), `${name}: ${p}`);
    assert.ok(g.chiller[1] + PLATE / 2 < g.pump[1] - PLATE / 2, `${name}: the chiller over the pump`);
  }
});

test("the lines leave the drawing where the arrows above stand, and end at the machines", () => {
  for (const size of SIZES) {
    const g = cut(size);
    assert.deepEqual(g.rising.map((l) => l.at(-1)), [[size[2], 0], [size[3], 0]]);
    assert.deepEqual(g.command.bus[0], [size[4], 0]);
    assert.deepEqual(g.command.branches.map((b) => b[1]), [g.fan, g.chiller, g.pump].map(([x, y]) => [x - PLATE / 2, y]));
  }
});

test("the shelf holds its books, and the same width gives the same shelf", () => {
  for (const [w, h, rows] of [[406, 133, 3], [132, 82, 2]]) {
    const at = { x: 0, y: 0, w, h }, shelf = shelfGeometry(at, rows);
    assert.equal(shelf.boards.length, rows + 1);
    assert.ok(shelf.books.length > rows * 5);
    for (const b of shelf.books) assert.ok(b.x > 0 && b.x + b.w < w && b.y > 0 && b.y + b.h <= h);
    assert.deepEqual(shelfGeometry(at, rows), shelf);
  }
  for (let r = 0; r < 9; r += 1) for (let t = 0; t < 4; t += 1) assert.ok(grown(r, t) >= 0.6 && grown(r, t) <= 1);
});

// ------------------------------------------------------------ what the process lines say

const ev = (source: string, score: number | null, excerpt = "") => ({ id: source, source, score, excerpt }) as unknown as Evidence;

test("a record attached to the question is not ranked with what the search found", () => {
  const found = [ev("고추냉이 A동 재배 주기", null), ev("고추냉이 공개 농업 자료 · 섹션 7", 0.0162), ev("고추냉이 재배 기술 자료 · 42쪽", 0.0151)];
  assert.deepEqual(searched(found).map((d) => d.score), [0.0162, 0.0151]);
  assert.equal(searched([ev("a", null)]).length, 1, "with nothing else to show, what there is stays");
});

test("each camera's box says what it saw, not only that it answered", () => {
  const yes = { decision: "answer", alert: true, finding_ko: "잎 황변" } as const, no = { decision: "answer", alert: false, finding_ko: "잎 황변" } as const;
  assert.deepEqual([viewSays(yes, true), viewSays(no, false), viewSays({ decision: "abstain" }, null)], ["있음", "없음", "판단 보류"]);
  // Read from the saved set, which keeps the finding and not the plain yes or no.
  assert.deepEqual([viewSays(yes), viewSays(no), viewSays({ decision: "answer" })], ["있음", "없음", "답함"]);
  setLang("en");
  assert.deepEqual([viewSays(yes, true), viewSays(no, false)], ["Yes", "No"]);
});

test("a source is its name and the place in it, in the screen's language", () => {
  assert.deepEqual(sourceParts("고추냉이 재배 기술 자료 · 42쪽"), { title: "고추냉이 재배 기술 자료", at: "42쪽" });
  assert.deepEqual(sourceParts("고추냉이 공개 농업 자료 · 섹션 7"), { title: "고추냉이 공개 농업 자료", at: "섹션 7" });
  assert.deepEqual(sourceParts("근권·관수 대응 SOP"), { title: "근권, 관수 대응 SOP", at: null });
  setLang("en");
  assert.equal(sourceParts("고추냉이 재배 기술 자료 · 42쪽").at, "p. 42");
});

test("an answer's box holds what was read on site and the quoted sentence nearest to the question", () => {
  const question = "고추냉이의 온도와 습도는 어떻게 관리하나요?", docs = [ev("고추냉이 공개 농업 자료 · 섹션 7", 0.0162)];
  assert.ok(questionWords(question).includes("온도") && questionWords(question).includes("습도"));
  const content = "- 현재 운영 관측: 근권 온도 18 °C (기준 범위), 관수 유량 0 L/min (기준 범위)\n- 재배실 온도 센서가 의심되어 판단에서 뺐습니다.\n- 2022년에 뿌리줄기 3톤이 생산되었다. 이 책은 온도, 습도, 빛 관리를 쉽게 담았다. (고추냉이 공개 농업 자료 · 섹션 7)";
  const parts = answerParts(content, question, docs);
  assert.deepEqual(parts.map((p) => p.cite), [null, 0]);
  // The list of readings calls every value in range, with or without a range set: it is not repeated here.
  assert.match(parts[0].text, /^재배실 온도 센서가 의심되어/);
  assert.doesNotMatch(parts.map((p) => p.text).join(" "), /기준 범위/);
  assert.match(parts[1].text, /^… 이 책은 온도/, "what was left out before it is marked");
  assert.deepEqual(answerParts("", question, docs), []);
});

test("long text is cut at a comma or a space outside brackets and says so", () => {
  assert.equal(shorten("짧은 글", 20), "짧은 글");
  const cutAt = shorten("근권 온도 18 °C (기준 범위), 재배실 온도 65 °C (센서 품질 의심, 판단에서 제외), 관수 유량 0", 40);
  assert.match(cutAt, / …$/);
  assert.equal((cutAt.match(/\(/g) ?? []).length, (cutAt.match(/\)/g) ?? []).length, "no bracket is left open");
  assert.equal(tidy("온도 · 습도 · 빛. **"), "온도, 습도, 빛. **");
  assert.equal(tidy("나타났다.* 이번"), "나타났다. 이번");
  // A figure and its unit stay on one line; other spaces stay as they are.
  assert.equal(together("근권 온도 18 °C, 관수 0 L/min (3 회)"), "근권 온도 18\u00a0°C, 관수 0\u00a0L/min (3 회)");
});

test("the readings the question names come first", () => {
  assert.deepEqual(askedFirst([{ name: "관수 유량" }, { name: "상대 습도" }, { name: "근권 온도" }], "온도와 습도는 어떻게 관리하나요?").map((r) => r.name), ["상대 습도", "근권 온도", "관수 유량"]);
});

test("the confidence and the bar are told apart on the scale, however close to one they are", () => {
  for (const [confidence, bar] of [[0.99, 0.9997], [0.42, 0.8], [0.9999, 0.995], [0.05, 0.9997]]) {
    const s = gateScale(confidence, bar);
    assert.ok(s.at(confidence) > 0 && s.at(bar) > 0 && s.at(bar) <= 1, `${confidence} against ${bar}`);
    assert.ok(Math.abs(s.at(confidence) - s.at(bar)) > 0.05);
    assert.equal(s.at(1), 1);
    assert.ok(s.marks.length >= 4 && s.marks.length <= 6 && s.marks.at(-1) === 1 && s.marks[0] === s.from);
  }
});

test("a new root-zone temperature is a number from -10 to 60, and a refusal says why", () => {
  assert.deepEqual(rootZoneEntry("22"), { value: 22, why: null });
  assert.deepEqual(rootZoneEntry(" 21,5 "), { value: 21.5, why: null });
  assert.deepEqual(rootZoneEntry("-10"), { value: -10, why: null });
  assert.equal(rootZoneEntry("").why, "새 온도를 적어 주세요.");
  assert.equal(rootZoneEntry("abc").why, "숫자로 적어 주세요.");
  for (const out of ["-10.1", "60.5", "999"]) assert.equal(rootZoneEntry(out).why, "-10~60 사이로 적어 주세요.");
  setLang("en");
  assert.equal(rootZoneEntry("99").why, "Enter a value from -10 to 60.");
});
