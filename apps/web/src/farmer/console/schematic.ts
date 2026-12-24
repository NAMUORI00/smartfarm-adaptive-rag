import type { FarmLayout } from "../../farm-spatial";
import type { Actuator, Alert, Approval, Metric } from "../../types";
import { sensorAlertPause } from "../control-gate.ts";
import type { DeviceProgress } from "../device-progress";
import { fixed } from "../formats.ts";
import { L } from "../i18n.ts";
import { metricPrecision } from "../sensor-links.ts";
import { deviceIcon, deviceShortLabel } from "../stage-cues.ts";
import { manualDays, modeText } from "./device-words.ts";
import { askedValue, capital, draftedByAi, plainValue, stateWord } from "./log-words.ts";
import type { Reading, ReadingState } from "./readings";
import type { DeviceWords, TagId, TagWords } from "./schematic-geometry";

/**
 * The equipment screen without its drawing: what each machine is doing in the
 * words the rest of the console uses, who changed it last and when, which ones
 * ask for a look, and what the nutrient line's readings say about each other.
 * Everything here is reported or recorded; nothing is estimated.
 */

export const SENSOR = "air_temperature_sensor_reset";
/** The order machines are listed in: what heats, cools, waters and blows, then what opens, then the thermometer. */
export const KINDS = ["root_zone_chiller", "heater", "irrigation_pump", "ventilation_fan", "roof_vent", "side_vent", "shade_curtain", SENSOR];
/** Machines that run and stop. A vent or a curtain is open or drawn; it does not run. */
const RUNS = new Set(["root_zone_chiller", "heater", "irrigation_pump", "ventilation_fan"]);
/** A machine answers a change within seconds, but the log and the machine keep their own clocks; this close, the two are one event. */
const SAME_EVENT_MS = 15 * 60_000;

export type Change = { at: string; by: "hand" | "ai" | null; /** What was asked, when the machine no longer stands there: an irrigation that has ended. */ asked: string | null };

export type DeviceView = {
  key: string;
  target: string;
  zoneId: string;
  name: string;
  icon: ReturnType<typeof deviceIcon>;
  sensor: boolean;
  /** It has reported what it is doing; without that nothing is claimed of it. */
  known: boolean;
  on: boolean;
  /** How far open, drawn or turned up, 0 to 100; null for a machine that only runs or stops. */
  percent: number | null;
  /** What it is doing, in one word or two. Empty while nothing has been received. */
  state: string;
  /** A second fact that belongs to the state: what a doubted sensor sent, or what was asked and what came of it. */
  detail: string | null;
  /** It asks for a look: a fault, no reply, a sensor in doubt, or a request the machine did not follow. */
  check: boolean;
  manual: boolean;
  /** How it is run, with the days when by hand; null for a sensor, which is not run. */
  mode: string | null;
  /** The same in the fewest words, for a column that stands beside the last change. */
  brief: string | null;
  /** When it was last set by hand, for ordering. */
  since: number | null;
  change: Change | null;
  progress: DeviceProgress | null;
};

const ms = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : NaN);
const alertZone = (a: Pick<Alert, "zoneId">) => a.zoneId ?? "zone-a";

/**
 * The last change of one machine. The newest one on record, and for a machine
 * under manual control also the moment it last answered: when no record stands
 * beside that moment, the time is known and who did it is not.
 */
export function changeOf(d: { target?: string | null; zoneId?: string | null } & Partial<Pick<Actuator, "mode" | "feedbackAt" | "effectiveValue" | "reportedValue">>, approvals: readonly Approval[]): Change | null {
  const done = approvals
    .filter((a) => a.target === d.target && a.zoneId === d.zoneId && a.executionStatus === "applied_to_simulator")
    .map((a) => ({ a, at: ms(a.executedAt ?? a.createdAtIso) }))
    .filter((x) => Number.isFinite(x.at))
    .sort((x, y) => y.at - x.at)[0];
  const replied = d.mode === "manual" && d.target !== SENSOR ? ms(d.feedbackAt) : NaN;
  if (Number.isFinite(replied) && (!done || done.at < replied - SAME_EVENT_MS)) return { at: d.feedbackAt!, by: null, asked: null };
  if (!done) return null;
  const asked = askedValue(done.a), now = d.effectiveValue ?? d.reportedValue ?? null, want = plainValue(asked);
  const same = d.target !== SENSOR && (want === null || now === null || (typeof want === "number" && typeof now === "number" ? Math.round(want) === Math.round(now) : Boolean(want) === Boolean(now)));
  return { at: done.a.executedAt ?? done.a.createdAtIso!, by: draftedByAi(done.a) ? "ai" : "hand", asked: same ? null
    // One watering ends by itself: that it ran is what was done, and the pump standing still now contradicts nothing.
    : d.target === "irrigation_pump" && want === true ? L("관수 1회", "one irrigation") : stateWord(d.target, asked) };
}

/** The console's word for a value of this machine: "가동", "25% 가동", "12% 열림". */
export const wordOf = (target: string, value: number | boolean): string => capital(stateWord(target, value));

/** The reported value as a percentage or a switch, or null when the machine has not reported one. */
function reported(d: Actuator): number | boolean | null {
  const raw = d.effectiveValue ?? d.reportedValue ?? null;
  if (raw !== null) return d.capability?.valueType === "percentage" && typeof raw === "boolean" ? (raw ? 100 : 0) : raw;
  return plainValue(d.state);
}

/** True when the zone's thermometer is in doubt, by the same rule the plan draws it with. */
export function thermometerInDoubt(zoneId: string, metrics: readonly Metric[], alerts: readonly Alert[]): boolean {
  return alerts.some((a) => a.kind === "sensor_health" && a.status !== "resolved" && (!a.zoneId || a.zoneId === zoneId))
    || metrics.some((m) => m.key === "air_temperature_c" && m.zoneId === zoneId && !!m.quality && m.quality !== "good");
}

/** What a zone's thermometer says of itself: its reading, or that it is in doubt and what it sent. */
function thermometer(zoneId: string, metrics: readonly Metric[], alerts: readonly Alert[]): Pick<DeviceView, "known" | "state" | "detail" | "check"> {
  const air = metrics.find((m) => m.key === "air_temperature_c" && m.zoneId === zoneId), got = air ? `${valueText(air)} ${air.unit}` : null;
  const doubt = thermometerInDoubt(zoneId, metrics, alerts);
  return { known: !!got, state: doubt ? L("센서 확인", "Check sensor") : got ?? L("보고 없음", "No report"), detail: doubt && got ? L(`수신 ${got}`, `reads ${got}`) : null, check: doubt };
}

export function deviceView(d: Actuator, at: { metrics: readonly Metric[]; alerts: readonly Alert[]; approvals: readonly Approval[]; progress?: DeviceProgress | null; now?: number }): DeviceView {
  const target = d.target ?? d.key, zoneId = d.zoneId ?? "", sensor = target === SENSOR;
  const base = { key: d.key, target, zoneId, name: deviceShortLabel(target, d.label), icon: sensor ? ("temperature" as const) : deviceIcon(target), sensor, change: changeOf(d, at.approvals) };
  if (sensor) return { ...base, ...thermometer(zoneId, at.metrics, at.alerts), on: false, percent: null, manual: false, mode: null, brief: null, since: null, progress: null };
  const value = reported(d), progress = at.progress ?? null;
  const percent = typeof value === "number" ? Math.max(0, Math.min(100, Math.round(value))) : null;
  const down = d.health === "fault" ? L("점검", "Needs service") : d.health === "offline" ? L("응답 없음", "No response") : null;
  const slow = d.health === "degraded" ? L("성능 저하", "Degraded") : null;
  const word = value === null ? L("보고 없음", "No report") : wordOf(target, percent ?? value);
  const want = d.desiredValue;
  const asked = !progress || want === null || want === undefined ? null : typeof want === "number" ? `${Math.round(want)}%` : wordOf(target, want).toLowerCase();
  const manual = d.mode === "manual", days = manualDays(d, at.now), mode = d.mode ? modeText(d, at.now) : L("보고 없음", "Not reported");
  return {
    ...base,
    known: value !== null,
    on: !down && (percent !== null ? percent > 0 : value === true),
    percent,
    state: down ?? word,
    // What was asked is said until the machine stands there; a machine that is only slow says so beside what it does.
    detail: down ? (value === null ? null : L(`보고 ${word}`, `Reports ${word.toLowerCase()}`)) : asked ? L(`요청 ${asked}`, `Asked: ${asked}`) + (progress!.state === "settling" ? L(", 반영 중", ", applying") : "") : slow,
    check: !!down || !!slow || progress?.state === "differs",
    manual,
    mode,
    brief: !manual ? mode : (days ?? 0) > 1 ? L(`수동, ${days}일째`, `Manual, ${days} days`) : L("수동", "Manual"),
    since: manual && Number.isFinite(ms(d.feedbackAt)) ? ms(d.feedbackAt) : null,
    progress,
  };
}

/**
 * Machines on the farm's register that no report speaks of: named, and saying
 * nothing more. A thermometer is known by its readings, so once those arrive it
 * speaks for itself.
 */
export function waitingViews(layout: Pick<FarmLayout, "devices">, state = "", at?: { metrics: readonly Metric[]; alerts: readonly Alert[]; approvals: readonly Approval[] }, reported: readonly Pick<Actuator, "key">[] = []): DeviceView[] {
  return layout.devices.filter((d) => !reported.some((r) => r.key === d.key)).map((d) => {
    const target = d.key.slice(d.key.indexOf(":") + 1), sensor = target === SENSOR, zoneId = d.zone_id ?? "";
    const says = sensor && at ? thermometer(zoneId, at.metrics, at.alerts) : { known: false, state, detail: null, check: false };
    return { key: d.key, target, zoneId, name: deviceShortLabel(target, d.label), icon: sensor ? ("temperature" as const) : deviceIcon(target), sensor, on: false, percent: null, manual: false, mode: null, brief: null, since: null, change: at ? changeOf({ target, zoneId }, at.approvals) : null, progress: null, ...says };
  });
}

const kindRank = (target: string) => { const i = KINDS.indexOf(target); return i < 0 ? KINDS.length : i; };

export type Tally = { total: number; /** Machines that have said what they are doing, and those that have not. */ known: number; silent: number; running: number; manual: number; check: number };
export function tally(views: readonly DeviceView[]): Tally {
  const machines = views.filter((v) => !v.sensor), known = machines.filter((v) => v.known).length;
  return { total: machines.length, known, silent: machines.length - known, running: views.filter((v) => RUNS.has(v.target) && v.on).length, manual: views.filter((v) => v.manual).length, check: views.filter((v) => v.check).length };
}

export type Filter = "all" | "manual" | "check";
export const filterOf = (raw: string | undefined): Filter => (raw === "manual" || raw === "check" ? raw : "all");

/** The machines a filter keeps, from both zones: those left on manual longest first, or those to check in listing order. */
export function filtered(views: readonly DeviceView[], filter: Filter): DeviceView[] {
  if (filter === "manual") return views.filter((v) => v.manual).sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || kindRank(a.target) - kindRank(b.target));
  return listed(filter === "check" ? views.filter((v) => v.check) : views);
}

/** One zone's machines as they are listed: what asks for a look on top, the rest in the fixed order. */
export function listed(views: readonly DeviceView[]): DeviceView[] {
  return [...views].sort((a, b) => Number(b.check) - Number(a.check) || kindRank(a.target) - kindRank(b.target));
}

export type KindRow = { id: string; target: string; name: string; icon: DeviceView["icon"]; check: boolean; cells: (DeviceView | null)[] };
/** The zones side by side: a row per kind of machine, a cell per zone, a kind that asks for a look on top. */
export function kindRows(views: readonly DeviceView[], zoneIds: readonly string[]): KindRow[] {
  const rows = new Map<string, KindRow>();
  const seen = new Map<string, number>();
  for (const v of views) {
    const col = zoneIds.indexOf(v.zoneId);
    if (col < 0) continue;
    // A zone with two of a kind gets a second row of that kind.
    const n = seen.get(`${v.zoneId}:${v.target}`) ?? 0;
    seen.set(`${v.zoneId}:${v.target}`, n + 1);
    const id = `${v.target}#${n}`;
    const row = rows.get(id) ?? { id, target: v.target, name: v.name, icon: v.icon, check: false, cells: zoneIds.map(() => null) };
    row.cells[col] = v;
    row.check ||= v.check;
    rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => Number(b.check) - Number(a.check) || kindRank(a.target) - kindRank(b.target));
}

/** The server holds every change in a zone while its room thermometer has an open alert; an alert without a zone counts for zone A, as the server counts it. */
export function onHold(zoneId: string, alerts: readonly Alert[]): boolean {
  return sensorAlertPause(alerts.filter((a) => alertZone(a) === zoneId));
}

/** The zone the drawing shows: the open machine's, then the one the address names, then the first a filter found, then one that asks for something, then the first. */
export function chosenZone(zoneIds: readonly string[], at: { device?: string | null; asked?: string; found?: readonly DeviceView[]; alerts: readonly Alert[]; views: readonly DeviceView[] }): string | null {
  const of = at.device ? at.views.find((v) => v.key === at.device)?.zoneId ?? at.device.slice(0, at.device.indexOf(":")) : undefined;
  return [of, at.asked, at.found?.[0]?.zoneId].find((id) => !!id && zoneIds.includes(id))
    ?? zoneIds.find((id) => onHold(id, at.alerts) || at.views.some((v) => v.zoneId === id && v.check))
    ?? zoneIds[0] ?? null;
}

/* ------------------------------------------------------- the nutrient line */

/** Pressure and pump current move in hundredths here; at one decimal 0.0808 A would print as 0.1. */
const digitsOf = (key: string) => (/pressure_bar|current_a/.test(key) ? 2 : metricPrecision(key));
/** A reading as it is printed on the drawing, without its unit. */
export function valueText(m: Pick<Metric, "key" | "value">): string {
  const n = Number(m.value.replace(/,/g, "").trim());
  if (!m.value.trim() || !Number.isFinite(n)) return m.value;
  return fixed(n, digitsOf(m.key));
}
/** The rain sensor reports a yes or no; it reaches the page as a word or as a number. */
export const raining = (m: Pick<Metric, "value">): boolean => m.value === "감지" || Number(m.value) > 0;

const usable = (m: Pick<Metric, "quality"> | undefined): boolean => !!m && (!m.quality || m.quality === "good");

/** The least flow that is drawn as flowing: anything under it is printed as 0.0. */
export const LEAST_FLOW = 0.05;
/** Whether water is drawn moving in the supply line: only while the pump reports running and a flow meter that can be trusted reads a flow. A stopped pump still sends 0.0008. */
export function flowing(flow: Pick<Metric, "value" | "quality"> | undefined, pump: Pick<DeviceView, "on"> | undefined, connected: boolean): boolean {
  return connected && !!pump?.on && usable(flow) && Number(flow!.value) >= LEAST_FLOW;
}

/** What the drain reads over the supply, signed; "hold" when either sensor is in doubt, null when one is missing. */
export function drainGap(supply: Metric | undefined, drain: Metric | undefined): { text: string } | "hold" | null {
  if (!supply || !drain) return null;
  if (!usable(supply) || !usable(drain)) return "hold";
  const digits = digitsOf(supply.key), gap = Number(drain.value) - Number(supply.value);
  if (!Number.isFinite(gap)) return null;
  const text = Math.abs(gap).toFixed(digits);
  return { text: Number(text) === 0 ? text : `${gap > 0 ? "+" : "−"}${text}` };
}

/* --------------------------------------------------- words on the drawing */

/** Which reading stands at each mark of the drawing. */
export const TAG_KEY: Record<TagId, string> = {
  wind: "outside_wind_speed_m_s", sun: "solar_w_m2", rain: "rain_detected",
  air: "air_temperature_c", humidity: "relative_humidity_pct", co2: "co2_ppm", light: "ppfd_umol_m2_s",
  root: "root_zone_temperature_c", moisture: "substrate_moisture_pct",
  tank: "tank_level_pct", current: "pump_current_a", pressure: "irrigation_pressure_bar", flow: "irrigation_flow_l_min",
  supplyEc: "supply_ec_ds_m", supplyPh: "supply_ph", drainEc: "drain_ec_ds_m", drainPh: "drain_ph",
};
const tagName = (id: TagId): string => ({
  wind: L("바깥 풍속", "Wind"), sun: L("일사량", "Solar"), rain: L("비", "Rain"),
  air: L("재배실 온도", "Room temp"), humidity: L("상대 습도", "Humidity"), co2: "CO₂", light: L("광량", "Light"),
  root: L("근권 온도", "Root zone"), moisture: L("배지 수분지수", "Moisture"),
  tank: L("양액 탱크", "Tank"), current: L("펌프 전류", "Current"), pressure: L("압력", "Pressure"), flow: L("유량", "Flow"),
  supplyEc: L("공급 EC", "Supply EC"), supplyPh: L("공급 pH", "Supply pH"), drainEc: L("배액 EC", "Drain EC"), drainPh: L("배액 pH", "Drain pH"),
})[id];

export type TagView = TagWords & { id: TagId; key: string; state: ReadingState; /** The whole of it in one line, for a screen reader. */ said: string };

/** One reading in the words of the drawing. A sensor in doubt says so where its value would stand. */
export function tagView(id: TagId, r: Reading): TagView {
  const name = tagName(id), unit = r.metric.unit === "pH" ? "" : r.metric.unit;
  const value = id === "rain" ? (raining(r.metric) ? L("옴", "Yes") : L("없음", "None")) : valueText(r.metric);
  const got = unit ? `${value} ${unit}` : value, base = { id, key: r.key, name, state: r.state };
  if (r.state === "suspect") return { ...base, value: L("센서 확인", "Check sensor"), foot: { text: L(`수신 ${got}`, `reads ${got}`) }, said: L(`${name}: 센서 확인, 수신 ${got}`, `${name}: check sensor, reads ${got}`) };
  const flag = r.state === "low" ? L("기준보다 낮음", "Below range") : r.state === "high" ? L("기준보다 높음", "Above range") : null;
  const range = r.lower !== null && r.upper !== null ? L(`, 기준 ${r.lower}~${r.upper}`, `, range ${r.lower} to ${r.upper}`) : "";
  return { ...base, value, unit: unit || undefined, foot: flag ? { text: flag } : r.gauge ? "rule" : null, said: `${name}: ${got}${range}${flag ? `, ${flag}` : ""}` };
}

/** Every reading the drawing has a place for, in one zone. */
export function tagViews(table: ReadonlyMap<string, Reading>, zoneId: string): Partial<Record<TagId, TagView>> {
  const out: Partial<Record<TagId, TagView>> = {};
  for (const id of Object.keys(TAG_KEY) as TagId[]) {
    // The weather is the farm's: one zone's copy of it will do.
    const r = table.get(`${zoneId}:${TAG_KEY[id]}`) ?? (id === "wind" || id === "sun" || id === "rain" ? [...table.values()].find((x) => x.key === TAG_KEY[id]) : undefined);
    if (r) out[id] = tagView(id, r);
  }
  return out;
}

/** What is written beside a plate. The fan's plate is narrow and turning, so in English its figure stands alone. */
export function deviceWords(v: DeviceView): DeviceWords {
  const state = v.target === "ventilation_fan" && v.on && v.percent !== null ? L(v.state, `${v.percent}%`) : v.state;
  return { name: v.name, state, mark: v.manual ? L("수동", "Manual") : null };
}
/** What one zone writes beside its plates, by machine. */
export function wordsOf(views: readonly DeviceView[]): Partial<Record<string, DeviceWords>> {
  const words: Partial<Record<string, DeviceWords>> = {};
  for (const v of views) words[v.target] ??= deviceWords(v);
  return words;
}
