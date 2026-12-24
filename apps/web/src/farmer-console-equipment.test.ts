import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Actuator, Alert, Approval, Metric } from "./types";
import { reading } from "./farmer/console/readings.ts";
import { arrowsAlong, flapTip, inlineWidth, LINE, schematicGeometry, SHEET, STACK, tagWidth, WIDE } from "./farmer/console/schematic-geometry.ts";
import type { Box, Schematic, SchematicInput, TagId } from "./farmer/console/schematic-geometry.ts";
import { changeOf, chosenZone, deviceView, deviceWords, drainGap, filtered, filterOf, flowing, kindRows, listed, onHold, SENSOR, tagView, tagViews, tally, valueText, waitingViews } from "./farmer/console/schematic.ts";
import { deviceDoes, deviceName } from "./farmer/console/device-words.ts";
import { setLang, term } from "./farmer/i18n.ts";

afterEach(() => setLang("ko"));

const now = Date.parse("2026-10-09T03:00:00Z"), DAY = 86_400_000;
const ago = (ms: number) => new Date(now - ms).toISOString();
const SWITCH = { action: "set_actuator_state", valueType: "boolean", minimum: null, maximum: null, step: null, mcpAction: "" } as const;
const PERCENT = { action: "set_actuator_state", valueType: "percentage", minimum: 0, maximum: 100, step: 1, mcpAction: "" } as const;
const OPENS = /vent|curtain|fan/;

const actuator = (target: string, value: number | boolean | null = null, over: Partial<Actuator> = {}): Actuator => {
  const zoneId = over.zoneId ?? "zone-a", now0 = value ?? (OPENS.test(target) ? 0 : false);
  return {
    key: `${zoneId}:${target}`, target, label: target, state: "", controllable: true, executionScope: "simulator_only",
    capability: OPENS.test(target) ? PERCENT : SWITCH, zoneId, desiredValue: now0, reportedValue: now0, effectiveValue: now0, mode: "scheduled", health: "normal", feedbackAt: ago(2000), ...over,
  } as unknown as Actuator;
};
const metric = (key: string, value: string, unit = "", over: Partial<Metric> = {}) => ({ key, label: key, value, unit, status: "normal", observedAt: ago(2000), zoneId: "zone-a", staleAfterSeconds: 300, quality: "good", ...over }) as unknown as Metric;
const alert = (over: Partial<Alert> = {}) => ({ id: "farm-wasabi-a:zone-a:air_temperature_c:sensor-health", kind: "sensor_health", status: "new", severity: "critical", zoneId: "zone-a", title: "", occurredAt: ago(DAY), ...over }) as unknown as Alert;
const approval = (target: string, requestedValue: string, at: number, over: Partial<Approval> = {}) => ({ id: `${target}-${at}`, target, zoneId: "zone-a", requestedValue, status: "approved", executionStatus: "applied_to_simulator", executedAt: ago(at), createdAtIso: ago(at + 1000), origin: null, advisorRunId: null, ...over }) as unknown as Approval;
const see = (d: Actuator, over: Partial<Parameters<typeof deviceView>[1]> = {}) => deviceView(d, { metrics: [], alerts: [], approvals: [], now, ...over });

const RANGES = [["air_temperature_c", 6, 20], ["relative_humidity_pct", 55, 78], ["supply_ec_ds_m", 1.6, 2.6], ["supply_ph", 5.7, 6.7]].map(([m, lower, upper]) => ({ metric: m as string, lower: lower as number, upper: upper as number }));
const READINGS = [
  metric("air_temperature_c", "18.0", "°C"), metric("relative_humidity_pct", "71.9992", "%"), metric("root_zone_temperature_c", "17.9992", "°C"),
  metric("supply_ec_ds_m", "2.05", "dS/m"), metric("drain_ec_ds_m", "2.26", "dS/m"), metric("supply_ph", "6.2", "pH"), metric("drain_ph", "6.32", "pH"),
  metric("substrate_moisture_pct", "59.0008", "%"), metric("irrigation_flow_l_min", "10.42", "L/min"), metric("irrigation_pressure_bar", "0.1508", "bar"),
  metric("tank_level_pct", "100", "%"), metric("ppfd_umol_m2_s", "1428.74", "µmol/m²/s"), metric("co2_ppm", "1559.55", "ppm"), metric("pump_current_a", "0.0808", "A"),
  metric("solar_w_m2", "1004.16", "W/m²"), metric("outside_wind_speed_m_s", "11.42", "m/s"), metric("rain_detected", "미감지"),
];
const TARGETS = ["root_zone_chiller", "heater", "irrigation_pump", "ventilation_fan", "roof_vent", "side_vent", "shade_curtain", SENSOR];
const tableOf = (over: (m: Metric) => Metric = (m) => m) => new Map(READINGS.map(over).map((m) => [`zone-a:${m.key}`, reading(m, RANGES)]));

type Scene = { manual?: boolean; doubt?: boolean; down?: boolean; silent?: boolean; beds?: number; open?: number; target?: number };
const wordsOf = (o: Scene) => tagViews(o.silent ? new Map() : tableOf((m) => (o.doubt ? { ...m, quality: "bad" } : m)), "zone-a");
function sheet(w: number, h: number, o: Scene = {}, beds = "10~18번 베드"): SchematicInput {
  const devices: Record<string, ReturnType<typeof deviceWords>> = {};
  for (const target of TARGETS) devices[target] = deviceWords(see(actuator(target, OPENS.test(target) ? o.open ?? 100 : true, { mode: o.manual ? "manual" : "scheduled", health: o.down ? "offline" : "normal" }), { metrics: READINGS }));
  return { w, h, beds: o.beds ?? 9, tiers: 4, bedsText: beds, devices, tags: wordsOf(o), target: o.target };
}
const scene = (...at: Parameters<typeof sheet>): Schematic => schematicGeometry(sheet(...at));
const marks = (g: Schematic): [string, Box][] => [
  ...Object.entries(g.plates).map(([k, p]) => [k, p!.hit] as [string, Box]),
  ...Object.entries(g.tags).map(([k, t]) => [k, t!.hit] as [string, Box]),
  ...g.racks.map((r, i) => [`rack ${i + 1}`, r] as [string, Box]),
  ...(g.tank ? [["tank body", g.tank] as [string, Box]] : []),
];
/** What runs into something else, or off the sheet. */
function clashes(g: Schematic): string[] {
  const all = marks(g);
  return [
    ...all.filter(([, b]) => b.x < 0 || b.y < 0 || b.x + b.w > g.w || b.y + b.h > g.h).map(([k]) => `${k} off the sheet`),
    ...all.flatMap(([k, a], i) => all.slice(i + 1).filter(([, b]) => meets(a, b)).map(([n]) => `${k} on ${n}`)),
    ...all.filter(([k, b]) => k !== "root" && k !== "moisture" && !k.startsWith("rack") && meets(b, g.span.words)).map(([k]) => `${k} on the beds' line`),
  ];
}
const meets = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;

/* ------------------------------------------------------------ the drawing */

test("no label runs into another or off the sheet, at any width in either language", () => {
  const found = new Set<string>();
  for (const lang of ["ko", "en"] as const) {
    setLang(lang);
    for (const o of [{}, { manual: true }, { doubt: true, manual: true }, { down: true, manual: true }, { silent: true, down: true, manual: true }]) for (let w = 320; w <= 2600; w += 12) for (const h of w < WIDE ? [408] : [408, 470, 540, 800]) {
      for (const c of clashes(scene(w, h, o, lang === "ko" ? "10~18번 베드" : "Beds 10 to 18"))) found.add(`${lang} ${w} ${Object.keys(o).join("+")}: ${c}`);
    }
  }
  assert.deepEqual([...found].slice(0, 20), []);
});

test("both zones are drawn to one shape: choosing the other one moves nothing, and nothing runs into anything", () => {
  // What can be pressed follows the words that are there; everything else stands where the longest words of either zone leave it.
  const still = (g: Schematic) => JSON.stringify(g, (key, value) => (key === "hit" ? undefined : value));
  for (const lang of ["ko", "en"] as const) for (const [one, other] of [[{ doubt: true, open: 8 }, { manual: true }], [{}, { manual: true, down: true }], [{ silent: true }, { manual: true }]] as [Scene, Scene][]) for (let w = 320; w <= 2600; w += 40) {
    setLang(lang);
    const a = sheet(w, 470, one, lang === "ko" ? "1~9번 베드" : "Beds 1 to 9"), b = sheet(w, 470, other, lang === "ko" ? "10~18번 베드" : "Beds 10 to 18"), at = `${lang} ${w}px ${JSON.stringify([one, other])}`;
    const ga = schematicGeometry({ ...a, others: [b] }), gb = schematicGeometry({ ...b, others: [a] });
    // A zone that has sent nothing has no places to keep; there only the words must stay clear of each other.
    if (!one.silent) assert.equal(still(ga), still(gb), at);
    assert.deepEqual([clashes(ga), clashes(gb)], [[], []], at);
  }
});

test("everything that can be pressed is at least a fingertip across where the drawing has the room", () => {
  // Whoever asks for more than a pointer's 40 has a hand on the glass, and gets 48.
  for (const lang of ["ko", "en"] as const) for (const [w, h, target] of [[340, 408, 44], [360, 408, 48], [375, 408, 44], [390, 408, 48], [430, 408, 44], [680, 408, 48], [768, 408, 44], [899, 440, 48], [1040, 440, 40], [1440, 440, 40], [1920, 540, 40], [2560, 800, 40]]) {
    setLang(lang);
    const g = scene(w, h, { manual: true, target }), least = target > 40 ? 48 : 40;
    // The rain's short word stands last in a row the narrowest English phone has no more room in.
    const short = [...Object.entries(g.plates), ...Object.entries(g.tags)].filter(([id, m]) => m!.hit.h < least || m!.hit.w < (id === "rain" && w < 390 ? 44 : least));
    assert.deepEqual(short.map(([id, m]) => `${id} ${m!.hit.w}x${m!.hit.h}`), [], `${lang} ${w}px`);
  }
});

test("with no reading at all the sheet is still whole, and the thermometer stands with its own words", () => {
  const numbers = (x: unknown): number[] => (typeof x === "number" ? [x] : x && typeof x === "object" ? Object.values(x).flatMap(numbers) : []);
  for (const w of [320, 390, 700, 1040, 1440]) for (const silent of [true, false]) {
    const g = scene(w, 420, { silent });
    assert.ok(numbers(g).every(Number.isFinite) && !/NaN/.test(g.outer + g.inner), `${w}px`);
    const at = g.plates[SENSOR]!;
    assert.equal(at.text.anchor, silent ? "start" : "middle");
    assert.ok(at.y > g.house.eaves && at.y < g.span.y);
  }
});

test("the sheet is drawn wide, stacked or for a phone by its width, and stacked only while the line's words fit", () => {
  assert.deepEqual([STACK - 1, STACK, WIDE - 1, WIDE].map((w) => scene(w, 420).kind), ["phone", "stack", "stack", "wide"]);
  setLang("en");
  assert.deepEqual([scene(STACK, 420).kind, scene(STACK, 420, { doubt: true, manual: true }).kind], ["stack", "phone"]);
});

test("the wide sheet reaches from edge to edge, and past its widest it stands in the middle", () => {
  for (const lang of ["ko", "en"] as const) for (const [w, margin] of [[1040, 0], [1440, 0], [1920, 0], [SHEET, 0], [3440, (3440 - SHEET) / 2]]) {
    setLang(lang);
    const g = scene(w, 520, { manual: true }), fan = g.plates.ventilation_fan!.hit, words = fan.x + fan.w - 3;
    assert.equal(g.tank!.x, margin + 20, `${lang} ${w}px`);
    // The fan's words end where the tank began, give or take a pixel, so both sides have the same margin.
    assert.ok(words <= w - margin - 18 && words >= w - margin - 40 && g.house.right > w - margin - 130, `${lang} ${w}px: ${w - margin - words}`);
  }
});

test("the racks stand on the ground inside the walls, one for each bed, however many there are", () => {
  for (const w of [390, 700, 1040, 1440, 2560]) for (const beds of [1, 4, 9]) {
    const g = scene(w, 420, { beds }), end = g.racks[beds - 1];
    assert.equal(g.racks.length, beds);
    assert.deepEqual([g.span.from, g.span.to], [g.racks[0].x, end.x + end.w]);
    for (const r of g.racks) {
      assert.ok(r.x > g.house.left && r.x + r.w < g.house.right, `${w}px, ${beds} beds`);
      assert.equal(r.y + r.h, g.house.ground);
      assert.ok(r.w >= 14, `${w}px, ${beds} beds: rack ${r.w}px wide`);
    }
  }
});

test("the roof vent's flap rises as it opens and never leaves the sheet", () => {
  for (const w of [360, 700, 1040, 1440, 1920]) {
    const g = scene(w, 420), tips = [0, 12, 50, 100].map((p) => flapTip(g, p));
    for (let i = 1; i < tips.length; i += 1) assert.ok(tips[i][1] < tips[i - 1][1], `${w}px`);
    assert.ok(tips[3][1] >= 3, `${w}px: ${tips[3][1]}`);
  }
});

test("the supply pipe leaves the pump and reaches every rack, and the drain starts under every rack", () => {
  const across = (points: (readonly [number, number])[]) => [...points].sort((a, b) => a[0] - b[0]);
  for (const w of [700, 1040, 1440]) {
    const g = scene(w, 420), pump = g.plates.irrigation_pump!, start = g.pipes.supply[0][0];
    assert.ok(Math.abs(start[0] - pump.x) <= pump.size / 2 && Math.abs(start[1] - pump.y) <= pump.size / 2);
    assert.deepEqual(across(g.pipes.supply.map((p) => p[p.length - 1])), g.racks.map((r) => [r.cx, r.y]));
    assert.deepEqual(g.pipes.suction[0][0][0], g.tank!.x + g.tank!.w);
    assert.deepEqual(across(g.pipes.drain.map((p) => p[0])), g.racks.map((r) => [r.cx, r.y + r.h - g.rack.legs]));
  }
  assert.deepEqual(scene(390, 420).pipes.supply, []);
});

test("what goes in and what comes back never cross", () => {
  const runs = (lines: (readonly (readonly [number, number])[])[]) => lines.flatMap((p) => p.slice(1).map((b, i) => [p[i], b] as const));
  for (const lang of ["ko", "en"] as const) for (let w = STACK; w <= 2000; w += 12) {
    setLang(lang);
    const g = scene(w, 440, { manual: true }), hit = runs(g.pipes.supply).filter(([a, b]) => runs(g.pipes.drain).some(([c, d]) => {
      const box = (p: readonly [number, number], q: readonly [number, number]) => [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1])];
      const [l, r, t, u] = box(a, b), [m, n, v, x] = box(c, d);
      return l <= n + 3 && m <= r + 3 && t <= x + 3 && v <= u + 3;
    }));
    assert.deepEqual(hit, [], `${lang} ${w}px`);
  }
});

test("no words stand on a pipe, not even a third line under a reading in doubt", () => {
  const line = (x: number, y: number, w: number): Box => ({ x, y: y - 11, w, h: 14 });
  const found = new Set<string>();
  for (const lang of ["ko", "en"] as const) {
    setLang(lang);
    for (const o of [{}, { manual: true }, { doubt: true }, { doubt: true, manual: true }, { silent: true, manual: true }, { silent: true, down: true }]) for (let w = STACK; w <= 2000; w += 12) {
      const g = scene(w, 440, o), tags = wordsOf(o), words: [string, Box][] = [];
      if (g.kind === "phone") continue;
      for (const [id, at] of Object.entries(g.tags)) {
        const t = tags[id as TagId]!, wide = at!.inline ? inlineWidth(t) : tagWidth(t), x = at!.anchor === "middle" ? at!.x - wide / 2 : at!.x;
        words.push([id, line(x, at!.y, wide)]);
        if (at!.inline) continue;
        words.push([id, line(x, at!.y + LINE, wide)]);
        if (t.foot && t.foot !== "rule" && !at!.bare) words.push([`${id} foot`, line(x, at!.foot + 10, wide)]);
      }
      for (const [k, p] of Object.entries(g.plates)) {
        if (k === SENSOR) continue;
        const { x, y, anchor } = p!.text, from = anchor === "start" ? x : p!.hit.x + 3, to = anchor === "end" ? x : p!.hit.x + p!.hit.w - 3;
        for (let i = 0; i < (anchor === "middle" && o.manual ? 3 : 2); i += 1) words.push([k, line(from, y + i * LINE, to - from)]);
      }
      const pipes: Box[] = [...g.pipes.supply, ...g.pipes.drain, ...g.pipes.suction].flatMap((p) => p.slice(1).map((b, i): Box => ({ x: Math.min(p[i][0], b[0]) - 3, y: Math.min(p[i][1], b[1]) - 3, w: Math.abs(p[i][0] - b[0]) + 6, h: Math.abs(p[i][1] - b[1]) + 6 })));
      // The broken end is drawn past the pipe's last point.
      const main = g.pipes.drain[0], [ex, ey] = main[main.length - 1], way = ex < main[main.length - 2][0] ? -1 : 1;
      pipes.push({ x: Math.min(ex, ex + 11 * way), y: ey - 7, w: 11, h: 14 });
      for (const [k, b] of words) if (pipes.some((p) => meets(b, p))) found.add(`${lang} ${w} ${Object.keys(o).join("+")}: ${k}`);
    }
  }
  assert.deepEqual([...found].slice(0, 20), []);
});

test("still arrows point the way the water goes", () => {
  assert.deepEqual(arrowsAlong([[0, 100], [0, 0], [180, 0]]).map((a) => a.angle), [-90, 0, 0]);
  assert.deepEqual(arrowsAlong([[0, 0], [10, 0]]), []);
});

/* ------------------------------------------------- what a machine is doing */

test("machines are worded the same way in every place: runs or stopped, open, extended", () => {
  const word = (t: string, v: number | boolean) => see(actuator(t, v)).state;
  assert.deepEqual([word("heater", true), word("root_zone_chiller", false), word("ventilation_fan", 25), word("ventilation_fan", 0), word("roof_vent", 12), word("side_vent", 0), word("shade_curtain", 92)], ["가동", "정지", "25% 가동", "정지", "12% 열림", "0% 열림", "92% 펼침"]);
  setLang("en");
  assert.deepEqual([word("heater", true), word("ventilation_fan", 25), word("roof_vent", 12), word("shade_curtain", 92)], ["Running", "Running at 25%", "12% open", "92% extended"]);
});

test("a fault or no reply takes the place of the state and asks for a look; a slow machine keeps its state", () => {
  const down = see(actuator("heater", true, { health: "fault" })), silent = see(actuator("ventilation_fan", 40, { health: "offline" })), slow = see(actuator("shade_curtain", 40, { health: "degraded" }));
  assert.deepEqual([down.state, down.detail, down.on, down.check], ["점검", "보고 가동", false, true]);
  assert.deepEqual([silent.state, silent.detail, silent.on, silent.check], ["응답 없음", "보고 40% 가동", false, true]);
  assert.deepEqual([slow.state, slow.detail, slow.on, slow.check], ["40% 펼침", "성능 저하", true, true]);
});

test("a machine that has reported nothing says so and is not said to be stopped", () => {
  const v = see(actuator("heater", null, { effectiveValue: null, reportedValue: null, mode: undefined }));
  assert.deepEqual([v.state, v.known, v.on, v.mode], ["보고 없음", false, false, "보고 없음"]);
});

test("how it is run is said in few words beside the last change, the days only when it was neither today nor yesterday", () => {
  const brief = (over: Partial<Actuator>) => see(actuator("ventilation_fan", 100, over)).brief;
  assert.deepEqual([brief({ mode: "manual", feedbackAt: ago(30 * DAY) }), brief({ mode: "manual", feedbackAt: ago(2 * DAY) }), brief({ mode: "manual", feedbackAt: ago(DAY) }), brief({ mode: "manual", feedbackAt: ago(60_000) }), brief({ mode: "scheduled" }), brief({ mode: undefined })], ["수동, 30일째", "수동, 2일째", "수동", "수동", "예약", "보고 없음"]);
  assert.equal(see(actuator(SENSOR, true, { mode: "manual" }), { metrics: READINGS }).brief, null);
  setLang("en");
  assert.deepEqual([brief({ mode: "manual", feedbackAt: ago(30 * DAY) }), brief({ mode: "manual", feedbackAt: ago(DAY) })], ["Manual, 30 days", "Manual"]);
});

test("a change on its way is said beside the state until the machine stands there", () => {
  const settling = see(actuator("roof_vent", 12, { desiredValue: 60 }), { progress: { state: "settling" } as never });
  assert.deepEqual([settling.state, settling.detail, settling.check], ["12% 열림", "요청 60%, 반영 중", false]);
  const differs = see(actuator("roof_vent", 12, { desiredValue: 60 }), { progress: { state: "differs" } as never });
  assert.deepEqual([differs.detail, differs.check], ["요청 60%", true]);
  const heater = see(actuator("heater", false, { desiredValue: true }), { progress: { state: "settling" } as never });
  assert.deepEqual([heater.state, heater.detail], ["정지", "요청 가동, 반영 중"]);
  setLang("en");
  assert.equal(see(actuator("heater", false, { desiredValue: true }), { progress: { state: "settling" } as never }).detail, "Asked: running, applying");
});

test("a thermometer in doubt says so instead of its value, and is never counted as left on manual", () => {
  const hot = [metric("air_temperature_c", "64.9992", "°C", { quality: "bad" })];
  const v = see(actuator(SENSOR, true, { mode: "manual" }), { metrics: hot });
  assert.deepEqual([v.state, v.detail, v.check, v.manual, v.mode], ["센서 확인", "수신 65.0 °C", true, false, null]);
  assert.equal(see(actuator(SENSOR), { metrics: READINGS }).state, "18.0 °C");
  assert.equal(see(actuator(SENSOR), { metrics: READINGS, alerts: [alert()] }).state, "센서 확인");
  assert.equal(see(actuator(SENSOR), { metrics: READINGS, alerts: [alert({ status: "resolved" })] }).check, false);
});

/* ----------------------------------------------------- the last change */

test("the last change is the newest one that was carried out, with who asked for it", () => {
  const log = [approval("side_vent", "15%", 11 * DAY), approval("side_vent", "40%", 20 * DAY), approval("side_vent", "80%", DAY, { executionStatus: "failed" } as never), approval("side_vent", "5%", DAY, { zoneId: "zone-b" })];
  assert.deepEqual(changeOf(actuator("side_vent", 15), log), { at: ago(11 * DAY), by: "hand", asked: null });
  assert.equal(changeOf(actuator("side_vent", 15), [approval("side_vent", "15%", DAY, { advisorRunId: "run-1" })])?.by, "ai");
  assert.equal(changeOf(actuator("heater", true), log), null);
});

test("a machine under manual control with a later reply and no record shows the time and leaves out who", () => {
  const d = actuator("heater", false, { mode: "manual", feedbackAt: ago(3600_000) });
  assert.deepEqual(changeOf(d, []), { at: ago(3600_000), by: null, asked: null });
  assert.deepEqual(changeOf(d, [approval("heater", "false", 5 * DAY)]), { at: ago(3600_000), by: null, asked: null });
  assert.equal(changeOf(d, [approval("heater", "false", 3605_000)])?.by, "hand");
  assert.equal(changeOf({ ...d, mode: "scheduled" }, []), null);
});

test("what was asked is named only when the machine no longer stands there", () => {
  assert.equal(changeOf(actuator("irrigation_pump", false), [approval("irrigation_pump", "true", DAY)])?.asked, "관수 1회");
  assert.equal(changeOf(actuator("irrigation_pump", true), [approval("irrigation_pump", "true", DAY)])?.asked, null);
  assert.equal(changeOf(actuator(SENSOR, true), [approval(SENSOR, "true", DAY)])?.asked, "재보정");
});

/* --------------------------------------------- counting, filtering, order */

const farm = () => [
  see(actuator("shade_curtain", 10, { mode: "manual", feedbackAt: ago(10 * DAY) })), see(actuator("root_zone_chiller", true, { mode: "manual", feedbackAt: ago(3600_000) })),
  see(actuator("ventilation_fan", 100, { mode: "manual", feedbackAt: ago(30 * DAY) })), see(actuator("heater", false)), see(actuator("roof_vent", 12)),
  see(actuator("irrigation_pump", false, { zoneId: "zone-b", health: "fault" })), see(actuator("heater", true, { zoneId: "zone-b" })),
  see(actuator(SENSOR, true, { mode: "manual" }), { metrics: READINGS }),
];

test("an open vent is not counted as running", () => {
  assert.deepEqual(tally(farm()), { total: 7, known: 7, silent: 0, running: 3, manual: 3, check: 1 });
});

test("machines left on manual are listed longest first, and those to check in the fixed order", () => {
  const left = filtered(farm(), "manual");
  assert.deepEqual(left.map((v) => [v.target, Math.floor((now - v.since!) / DAY)]), [["ventilation_fan", 30], ["shade_curtain", 10], ["root_zone_chiller", 0]]);
  assert.match(left[0].mode!, /수동.*30일/);
  assert.deepEqual(filtered(farm(), "check").map((v) => v.key), ["zone-b:irrigation_pump"]);
  assert.deepEqual([filterOf("manual"), filterOf("check"), filterOf("other"), filterOf(undefined)], ["manual", "check", "all", "all"]);
});

test("a kind that asks for a look moves to the top of the table and a missing machine leaves its cell empty", () => {
  const rows = kindRows(farm(), ["zone-a", "zone-b"]);
  assert.deepEqual(rows.map((r) => r.target), ["irrigation_pump", "root_zone_chiller", "heater", "ventilation_fan", "roof_vent", "shade_curtain", SENSOR]);
  assert.deepEqual(rows[0].cells.map((c) => c?.key ?? null), [null, "zone-b:irrigation_pump"]);
  assert.deepEqual(rows.find((r) => r.target === "heater")!.cells.map((c) => c!.state), ["정지", "가동"]);
  assert.deepEqual(listed(farm()).map((v) => v.target).slice(0, 3), ["irrigation_pump", "root_zone_chiller", "heater"]);
});

test("before the first report every registered machine is named and nothing is claimed of it", () => {
  const layout = { devices: [{ key: "zone-a:heater", label: "난방기", zone_id: "zone-a", affected_bed_ids: [] }, { key: `zone-a:${SENSOR}`, label: "", zone_id: "zone-a", affected_bed_ids: [] }] } as never, views = waitingViews(layout);
  assert.deepEqual(views.map((v) => [v.name, v.state, v.check]), [["난방", "", false], ["온도 센서", "", false]]);
  assert.deepEqual(tally(views), { total: 1, known: 0, silent: 1, running: 0, manual: 0, check: 0 });
  // Readings without machine reports: the thermometer speaks for itself, the machines still say nothing.
  const got = (alerts: Alert[]) => waitingViews(layout, "보고 없음", { metrics: READINGS, alerts, approvals: [] }).map((v) => [v.state, v.detail, v.check]);
  assert.deepEqual(got([]), [["보고 없음", null, false], ["18.0 °C", null, false]]);
  assert.deepEqual(got([alert()]), [["보고 없음", null, false], ["센서 확인", "수신 18.0 °C", true]]);
  // A report that leaves out a machine does not take it off the farm: it stays in its place, named, without a state.
  assert.deepEqual(waitingViews(layout, "보고 없음", { metrics: READINGS, alerts: [], approvals: [] }, [{ key: `zone-a:${SENSOR}` }]).map((v) => [v.name, v.state]), [["난방", "보고 없음"]]);
  // The log still knows who changed a machine last, though the machine itself is silent.
  assert.deepEqual(waitingViews(layout, "보고 없음", { metrics: [], alerts: [], approvals: [approval("heater", "true", DAY)] }).map((v) => v.change), [{ at: ago(DAY), by: "hand", asked: null }, null]);
});

/* --------------------------------------------------------- holds and zones */

test("an open thermometer alert holds its own zone, and one without a zone holds zone A", () => {
  assert.deepEqual([onHold("zone-a", [alert()]), onHold("zone-b", [alert()]), onHold("zone-a", [alert({ zoneId: null } as never)])], [true, false, true]);
  assert.deepEqual([onHold("zone-a", [alert({ status: "resolved" })]), onHold("zone-a", [alert({ id: "farm-wasabi-a:zone-a:supply_ph:sensor-health" })]), onHold("zone-a", [alert({ kind: "crop_risk" } as never)])], [false, false, false]);
});

test("the open machine's zone is shown first, then the one asked for, then where a filter found something, then one that needs a hand", () => {
  const zones = ["zone-a", "zone-b"], views = farm();
  assert.equal(chosenZone(zones, { device: "zone-b:heater", asked: "zone-a", alerts: [], views }), "zone-b");
  assert.equal(chosenZone(zones, { device: null, asked: "zone-a", alerts: [], views }), "zone-a");
  assert.equal(chosenZone(zones, { device: null, asked: "nowhere", alerts: [], views }), "zone-b");
  const manual = [see(actuator("roof_vent", 30, { mode: "manual", zoneId: "zone-b" }))], held = [alert()];
  assert.equal(chosenZone(zones, { device: null, alerts: held, views }), "zone-a");
  assert.equal(chosenZone(zones, { device: null, found: manual, alerts: held, views }), "zone-b");
  assert.equal(chosenZone(zones, { device: null, asked: "zone-a", found: manual, alerts: held, views }), "zone-a");
  assert.equal(chosenZone(zones, { device: null, found: [], alerts: held, views }), "zone-a");
  assert.equal(chosenZone(zones, { device: null, alerts: [], views: [] }), "zone-a");
  assert.equal(chosenZone([], { device: null, alerts: [], views: [] }), null);
});

/* ------------------------------------------------------ the nutrient line */

test("water is drawn moving only while the pump runs and a meter that can be trusted reads a flow", () => {
  const flow = (value: string, quality = "good") => ({ value, quality }) as Metric, on = { on: true }, off = { on: false };
  assert.deepEqual([flowing(flow("3.4"), on, true), flowing(flow("3.4"), off, true), flowing(flow("0.0008"), on, true), flowing(flow("3.4", "suspect"), on, true), flowing(undefined, on, true), flowing(flow("3.4"), undefined, true), flowing(flow("3.4"), on, false)], [true, false, false, false, false, false, false]);
});

test("the drain's difference is signed, and waits while either sensor is in doubt", () => {
  const ec = (key: string, value: string, quality = "good") => metric(key, value, "dS/m", { quality } as never);
  assert.deepEqual(drainGap(ec("supply_ec_ds_m", "2.05"), ec("drain_ec_ds_m", "2.26")), { text: "+0.21" });
  assert.deepEqual(drainGap(ec("supply_ec_ds_m", "2.30"), ec("drain_ec_ds_m", "2.26")), { text: "−0.04" });
  assert.deepEqual(drainGap(ec("supply_ec_ds_m", "2.260"), ec("drain_ec_ds_m", "2.261")), { text: "0.00" });
  assert.equal(drainGap(ec("supply_ec_ds_m", "2.05"), ec("drain_ec_ds_m", "9.9", "bad")), "hold");
  assert.equal(drainGap(ec("supply_ec_ds_m", "2.05"), undefined), null);
});

test("small pressures and currents keep two decimals", () => {
  assert.deepEqual([valueText(metric("pump_current_a", "0.0808")), valueText(metric("irrigation_pressure_bar", "0.1508")), valueText(metric("co2_ppm", "1559.55")), valueText(metric("rain_detected", "미감지"))], ["0.08", "0.15", "1,560", "미감지"]);
});

test("a reading is judged only where the farm keeps a range, and one in doubt is not judged at all", () => {
  const seen = (id: TagId, m: Metric) => tagView(id, reading(m, RANGES));
  assert.deepEqual(seen("supplyEc", metric("supply_ec_ds_m", "2.84", "dS/m")).foot, { text: "기준보다 높음" });
  assert.equal(seen("supplyEc", metric("supply_ec_ds_m", "2.05", "dS/m")).foot, "rule");
  assert.equal(seen("drainEc", metric("drain_ec_ds_m", "9.99", "dS/m")).foot, null);
  const doubt = seen("air", metric("air_temperature_c", "64.9992", "°C", { quality: "bad" } as never));
  assert.deepEqual([doubt.value, doubt.unit, doubt.foot], ["센서 확인", undefined, { text: "수신 65.0 °C" }]);
  assert.deepEqual([seen("rain", metric("rain_detected", "감지")).value, seen("rain", metric("rain_detected", "미감지")).value, seen("rain", metric("rain_detected", "1")).value], ["옴", "없음", "옴"]);
});

test("the weather is the farm's, so a zone without its own copy still shows it", () => {
  const table = new Map([["zone-b:solar_w_m2", reading(metric("solar_w_m2", "204", "W/m²", { zoneId: "zone-b" }), [])], ["zone-b:co2_ppm", reading(metric("co2_ppm", "560", "ppm", { zoneId: "zone-b" }), [])]]);
  assert.deepEqual(Object.keys(tagViews(table, "zone-a")), ["sun"]);
});

test("a machine has the name of the tables wherever it stands by itself, and one line says what it does", () => {
  const sent: Record<string, string> = { root_zone_chiller: "근권 냉각기", heater: "난방기", irrigation_pump: "관수 펌프", ventilation_fan: "환기팬", roof_vent: "천창", side_vent: "측창", shade_curtain: "차광 커튼", [SENSOR]: "공기 온도 센서" };
  assert.deepEqual(TARGETS.map((t) => deviceName(t, sent[t])), ["냉각기", "난방", "펌프", "환기팬", "천창", "측창", "차광", "재배실 온도 센서"]);
  // The table's own row, and the title of what it opens.
  for (const t of TARGETS.filter((t) => t !== SENSOR)) assert.equal(see(actuator(t, null, { label: sent[t] })).name, deviceName(t, sent[t]), t);
  for (const t of TARGETS) assert.match(deviceDoes(t) ?? "", /[가-힣]/, t);
  assert.equal(deviceDoes("somewhat_new"), null);
  // The same sensor and the same wind, whichever way they are named by the farm.
  assert.deepEqual([term("공기 온도 센서"), term("외부 풍속"), term("근권 온도")], ["재배실 온도 센서", "바깥 풍속", "근권 온도"]);
  setLang("en");
  assert.deepEqual([deviceName(SENSOR, "공기 온도 센서"), term("공기 온도 센서"), term("외부 풍속"), term("바깥 풍속")], ["Room temperature sensor", "Room temperature sensor", "Outside wind speed", "Outside wind speed"]);
  for (const t of TARGETS) assert.doesNotMatch(`${deviceName(t, sent[t])} ${deviceDoes(t)}`, /[가-힣]/, t);
});
