import type { CultivationStrategyThreshold, DashboardSnapshot, Metric } from "../../types";
import type { SensorTrendSample } from "../../sensor-trends";
import { fixed } from "../formats.ts";
import { L, term } from "../i18n.ts";
import { metricPrecision, telemetryFieldForMetric } from "../sensor-links.ts";
import { shortStamp, stamp } from "../time-format.ts";
import { csvText, fileStamp } from "./book-csv.ts";
import { history, reading, spacingOf, zoneSlot } from "./readings.ts";
import type { ReadingState } from "./readings";
import { unreadList, unreadWord } from "./record-state.ts";
import type { ReadState, RecordStates } from "./record-state";

/**
 * What the climate screen works out before it draws anything: every reading of
 * the house as one track per zone, the air's dryness and dew point where both
 * sensors can be trusted, which readings to open first, and the same numbers
 * as a table and as a file. No sentence here says a value is good or bad
 * unless the farm registered a range for it.
 */
export const MAX_CHOSEN = 3;
const MIN = 60_000, HOUR = 3_600_000;

export type GroupId = "air" | "root" | "nutrient" | "outside" | "other";
const GROUP_KEYS: [GroupId, string[]][] = [
  ["air", ["air_temperature_c", "relative_humidity_pct", "co2_ppm"]],
  ["root", ["root_zone_temperature_c", "substrate_moisture_pct", "substrate_temperature_c", "ec_ms_cm"]],
  ["nutrient", ["supply_ec_ds_m", "supply_ph", "drain_ec_ds_m", "irrigation_flow_l_min", "irrigation_pressure_bar", "pump_current_a", "drain_ph", "ph", "tank_level_pct"]],
  ["outside", ["ppfd_umol_m2_s", "solar_w_m2", "outside_wind_speed_m_s", "rain_detected"]],
];
export function groupTitle(id: GroupId): string {
  switch (id) {
    case "air": return L("공기", "Air");
    case "root": return L("근권과 배지", "Root zone and substrate");
    case "nutrient": return L("양액", "Nutrient solution");
    case "outside": return L("빛과 바깥", "Light and outside");
    default: return L("그 밖", "Other");
  }
}

/** A reading's name, as the panel and the search give it. Light is named in the words of the farm first, with the unit's own name after it. */
export const readingName = (key: string, label: string): string => (key === "ppfd_umol_m2_s" ? L("광량 (PPFD)", "Light (PPFD)") : term(label));

/** Whether "양액 pH" is only the supply's pH under a second name just now: said, so that nobody looks for a difference between two rows that have none. */
export const samePh = (tracks: readonly { key: string; zones: readonly { text: string }[] }[]): boolean => {
  const [supply, own] = ["supply_ph", "ph"].map((key) => tracks.find((t) => t.key === key)?.zones);
  return !!supply?.length && !!own && own.length === supply.length && own.every((z, i) => !!z.text && z.text === supply[i].text);
};

/** Zone state of a track: a reading's own, or "held" for a value worked out from a sensor in doubt, or "missing". */
export type TrackState = ReadingState | "held" | "missing";
export type ZoneTrack = {
  zoneId: string;
  /** The zone's place in the layout: its colour on every chart. */
  slot: number;
  state: TrackState;
  /** The value now, as printed. For a sensor in doubt, what it sends. */
  text: string;
  value: number | null;
  /** Samples that can be drawn: none while the sensor is in doubt. */
  samples: SensorTrendSample[];
  /** Whether the zone's past hours came: only then is having none of them said as "no record". */
  past: ReadState;
};
export type Track = {
  key: string;
  name: string;
  unit: string;
  digits: number;
  group: GroupId;
  lower: number | null;
  upper: number | null;
  /** Worked out here from room temperature and humidity. */
  derived: boolean;
  /** The farm keeps a record of it, so it can be drawn over time. */
  recorded: boolean;
  zones: ZoneTrack[];
};

export type Air = { vpd: number; dew: number; gap: number };
/** Vapour pressure deficit (kPa), dew point and the air's distance from it (°C), by the Magnus formula with 17.27 and 237.3. */
export function airState(temperature: number, humidity: number): Air | null {
  if (!Number.isFinite(temperature) || !(humidity > 0) || humidity > 100) return null;
  const a = (17.27 * temperature) / (temperature + 237.3);
  const g = Math.log(humidity / 100) + a;
  const dew = (237.3 * g) / (17.27 - g);
  return { vpd: 0.6108 * Math.exp(a) * (1 - humidity / 100), dew, gap: temperature - dew };
}

/** A value as every row of this screen prints it, with the precision of its kind. */
export function valueText(m: Pick<Metric, "key" | "value">): string {
  const raw = m.value.replace(/,/g, "").trim();
  const n = raw === "" ? NaN : Number(raw);
  if (Number.isFinite(n)) return fixed(n, metricPrecision(m.key));
  if (m.value === "감지") return L("감지", "Yes");
  if (m.value === "미감지") return L("없음", "No");
  return term(m.value);
}
/** "6~20", "6 to 20": a range as the farm registered it, open where it named one end only. */
export function rangeText(lower: number | null, upper: number | null): string {
  if (lower !== null && upper !== null) return L(`${lower}~${upper}`, `${lower} to ${upper}`);
  return lower !== null ? L(`${lower} 이상`, `${lower} or more`) : L(`${upper} 이하`, `${upper} or less`);
}

const DERIVED: { key: string; field: keyof Air; unit: string; digits: number; name: () => string }[] = [
  { key: "vpd_kpa", field: "vpd", unit: "kPa", digits: 2, name: () => L("공기 건조 정도 (VPD)", "Air dryness (VPD)") },
  { key: "dew_point_c", field: "dew", unit: "°C", digits: 1, name: () => L("이슬점", "Dew point") },
  { key: "dew_gap_c", field: "gap", unit: "°C", digits: 1, name: () => L("재배실 온도와 이슬점 차이", "Room temp minus dew point") },
];

/** Every reading of the house in reading order, each zone's whole record with it. */
export function climateTracks(snapshot: DashboardSnapshot | null, thresholds: CultivationStrategyThreshold[], zoneIds: readonly string[], connected: boolean, trends: ReadState = "ready"): Track[] {
  const metrics = snapshot?.metrics ?? [];
  const of = (key: string, zoneId: string) => metrics.find((m) => m.key === key && m.zoneId === zoneId) ?? metrics.find((m) => m.key === key && !m.zoneId) ?? null;
  const past = (zoneId: string) => (snapshot?.telemetryByZone[zoneId]?.length ? "ready" : trends);
  const track = (key: string, group: GroupId): Track | null => {
    const first = metrics.find((m) => m.key === key);
    if (!first) return null;
    const range = thresholds.find((t) => t.metric === key);
    let recorded = false;
    const zones = zoneIds.map((zoneId, i): ZoneTrack => {
      const m = of(key, zoneId);
      if (!m) return { zoneId, slot: zoneSlot(i), state: "missing", text: "", value: null, samples: [], past: "ready" };
      const r = reading(m, thresholds, snapshot?.alerts ?? [], connected);
      const kept = !!telemetryFieldForMetric(key), all = kept ? history(snapshot, zoneId, key) : [];
      recorded ||= all.length > 1;
      return { zoneId, slot: zoneSlot(i), state: r.state, text: valueText(m), value: Number.isFinite(r.value) ? r.value : null, samples: r.state === "suspect" ? [] : all, past: kept ? past(zoneId) : "ready" };
    });
    return { key, name: readingName(key, first.label), unit: first.unit === "pH" ? "" : first.unit, digits: metricPrecision(key), group, lower: range?.lower ?? null, upper: range?.upper ?? null, derived: false, recorded, zones };
  };
  const out: Track[] = [];
  const known = new Set<string>();
  for (const [group, keys] of GROUP_KEYS) {
    for (const key of keys) { known.add(key); const t = track(key, group); if (t) out.push(t); }
    if (group === "air") out.push(...airTracks(out));
  }
  // A reading this list does not know yet is shown all the same.
  for (const m of metrics) if (!known.has(m.key)) { known.add(m.key); const t = track(m.key, "other"); if (t) out.push(t); }
  return out;
}

/** Whether what is missing of a reading's past was read at all: "ready" once any of it is here, or the farm keeps none. */
export const pastOf = (t: Track): ReadState => (t.recorded ? "ready" : t.zones.find((z) => z.past !== "ready")?.past ?? "ready");

/** Dryness and dew point per zone, from samples taken at the same moment; held back while either sensor is in doubt. */
function airTracks(tracks: Track[]): Track[] {
  const air = tracks.find((t) => t.key === "air_temperature_c"), damp = tracks.find((t) => t.key === "relative_humidity_pct");
  if (!air || !damp) return [];
  return DERIVED.map(({ key, field, unit, digits, name }) => ({
    key, name: name(), unit, digits, group: "air" as const, lower: null, upper: null, derived: true, recorded: air.recorded && damp.recorded,
    zones: air.zones.map((a, i): ZoneTrack => {
      const h = damp.zones[i];
      const base = { zoneId: a.zoneId, slot: a.slot, past: a.past === "ready" ? h.past : a.past };
      if (a.state === "missing" || h.state === "missing") return { ...base, state: "missing", text: "", value: null, samples: [] };
      if (a.state === "suspect" || h.state === "suspect") return { ...base, state: "held", text: "", value: null, samples: [] };
      const now = a.value !== null && h.value !== null ? airState(a.value, h.value) : null;
      if (!now) return { ...base, state: "missing", text: "", value: null, samples: [] };
      const humidityAt = new Map(h.samples.map((p) => [p.time, p.value]));
      const samples = a.samples.flatMap((p) => { const rh = humidityAt.get(p.time); const s = rh === undefined ? null : airState(p.value, rh); return s ? [{ time: p.time, value: s[field] }] : []; });
      return { ...base, state: a.state === "stale" || h.state === "stale" ? "stale" : "none", text: fixed(now[field], digits), value: now[field], samples };
    }),
  }));
}

/* ------------------------------------------------------------ the period */

/** Hours offered: only periods the record fills (nine tenths of it is enough), or the record's own length when it is shorter than the shortest. */
export const PERIODS = [3, 6, 10];
export function offeredHours(first: number | null, end: number | null): number[] {
  if (first === null || end === null || end <= first) return [];
  const span = (end - first) / HOUR;
  const full = PERIODS.filter((h) => span >= h * 0.9);
  return full.length ? full : [Math.max(1, Math.ceil(span))];
}

/** The first and last moment on record over all tracks. */
export function recordEnds(tracks: readonly Track[]): { first: number; last: number } | null {
  let first = Infinity, last = -Infinity;
  for (const t of tracks) for (const z of t.zones) if (z.samples.length) {
    first = Math.min(first, Date.parse(z.samples[0].time));
    last = Math.max(last, Date.parse(z.samples[z.samples.length - 1].time));
  }
  return first <= last ? { first, last } : null;
}

/** The right edge of every chart: the minute the last answer came in, so a change made just now already has its place. */
export function axisEnd(generatedAt: string | null | undefined, last: number | null): number | null {
  const answered = generatedAt ? Date.parse(generatedAt) : NaN;
  const end = Math.max(Number.isFinite(answered) ? answered : -Infinity, last ?? -Infinity);
  return Number.isFinite(end) ? Math.ceil(end / MIN) * MIN : null;
}

export function within(samples: readonly SensorTrendSample[], t0: number, t1: number): SensorTrendSample[] {
  return samples.filter((p) => { const t = Date.parse(p.time); return t >= t0 && t <= t1; });
}
export function cut(tracks: readonly Track[], t0: number, t1: number): Track[] {
  return tracks.map((t) => ({ ...t, zones: t.zones.map((z) => ({ ...z, samples: within(z.samples, t0, t1) })) }));
}

/** Minutes outside the farm's range (null where the farm registered none), and minutes the record is silent. */
export type Spent = { outside: number | null; missing: number };
/**
 * How the period was spent. Each sample stands until the next one, or for one
 * usual step when the next is missing: a hole in the record is counted as
 * missing, never as time in or out of range. A record that starts late or
 * stops early leaves such a hole at the period's own ends.
 */
export function timeOutside(samples: readonly SensorTrendSample[], lower: number | null, upper: number | null, end: number, start?: number): Spent | null {
  if (!samples.length) return null;
  const at = samples.map((p) => Date.parse(p.time)), step = spacingOf(samples), hole = (ms: number) => ms > step * 2.5;
  const before = at[0] - (start ?? at[0]);
  let outside = 0, missing = hole(before) ? before : 0;
  samples.forEach((p, i) => {
    const last = i === samples.length - 1, until = Math.max(0, (last ? end : at[i + 1]) - at[i]);
    const stands = hole(until) ? step : last ? Math.min(until, step) : until;
    if ((lower !== null && p.value < lower) || (upper !== null && p.value > upper)) outside += stands;
    if (hole(until)) missing += until - stands;
  });
  return { outside: lower === null && upper === null ? null : Math.round(outside / MIN), missing: Math.round(missing / MIN) };
}

/** "10:31~20:20", "12.22 14:08~23:57", "12.22 23:23~12.23 09:04": from one moment to another. A day both share is said once; without it the end would be read as the day it began. */
export function fromTo(from: number, to: number): string {
  const a = new Date(from).toISOString(), b = new Date(to).toISOString();
  const end = stamp(a).slice(0, 10) === stamp(b).slice(0, 10) ? stamp(b).slice(11) : stamp(b).slice(5);
  return L(`${shortStamp(a)}~${end}`, `${shortStamp(a)} to ${end}`);
}
/** From the first value of these tracks to the last, or null without one. */
export function coveredText(tracks: readonly Track[]): string | null {
  const ends = recordEnds(tracks);
  return ends && fromTo(ends.first, ends.last);
}
export function durationText(minutes: number): string {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  if (!h) return L(`${m}분`, `${m} min`);
  return m ? L(`${h}시간 ${m}분`, `${h} h ${m} min`) : L(`${h}시간`, `${h} h`);
}

export function lowHigh(samples: readonly SensorTrendSample[]): { low: number; high: number } | null {
  if (!samples.length) return null;
  const values = samples.map((p) => p.value);
  return { low: Math.min(...values), high: Math.max(...values) };
}

/* ------------------------------------------------------- what to open first */

const DEFAULTS = ["air_temperature_c", "relative_humidity_pct", "root_zone_temperature_c"];

/** How far a reading moved, measured against the narrowest range a chart of it would show; nothing below one printed step. */
export function movement(t: Track): number {
  return Math.max(0, ...t.zones.map((z) => {
    const r = lowHigh(z.samples);
    if (!r || r.high - r.low < 10 ** -t.digits * 0.999) return 0;
    return (r.high - r.low) / Math.max(10 ** -t.digits * 6, Math.abs((r.high + r.low) / 2) * 0.02);
  }));
}

/**
 * The readings worth opening before anyone has chosen: outside the farm's
 * range now, in doubt, outside it during the record, then the ones that moved
 * most; the everyday three fill what is left. Most pressing first.
 */
export function firstChoice(tracks: readonly Track[], end: number): string[] {
  const drawable = tracks.filter((t) => t.recorded && !t.derived);
  const weight = (t: Track): number => {
    if (t.zones.some((z) => z.state === "low" || z.state === "high")) return 3e9;
    if (t.zones.some((z) => z.state === "suspect")) return 2e9;
    const outside = Math.max(0, ...t.zones.map((z) => timeOutside(z.samples, t.lower, t.upper, end)?.outside ?? 0));
    return outside ? 1e9 + outside : movement(t);
  };
  const ranked = drawable.map((t, i) => ({ key: t.key, i, w: weight(t) })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w || a.i - b.i).slice(0, MAX_CHOSEN).map((x) => x.key);
  for (const key of DEFAULTS) if (ranked.length < MAX_CHOSEN && !ranked.includes(key) && drawable.some((t) => t.key === key)) ranked.push(key);
  return ranked;
}

/**
 * Puts a reading on the charts or takes it off. A fourth takes the place of
 * the least pressing one while the choice is still the screen's own, and of
 * the one chosen longest ago after that.
 */
export function toggleKey(current: readonly string[], key: string, automatic: boolean): { keys: string[]; dropped: string | null } {
  if (current.includes(key)) return { keys: current.filter((k) => k !== key), dropped: null };
  if (current.length < MAX_CHOSEN) return { keys: [...current, key], dropped: null };
  const dropped = automatic ? current[current.length - 1] : current[0];
  return { keys: [...current.filter((k) => k !== dropped), key], dropped };
}

/* --------------------------------------------------------------- address */

export type ClimateView = "chart" | "table";
/** "-" in the address: every chart was taken off on purpose. */
const NONE = "-";
export type ClimateAddress = { keys: string[] | null; hours: number | null; zone: string | null; view: ClimateView };

export function readAddress(params: Record<string, string>, known: readonly string[], zoneIds: readonly string[], offered: readonly number[]): ClimateAddress {
  const raw = params.m ?? "";
  const listed = [...new Set(raw.split(",").map((k) => k.trim()))].filter((k) => known.includes(k)).slice(0, MAX_CHOSEN);
  const hours = Number(params.h);
  return {
    keys: raw === NONE ? [] : listed.length ? listed : null,
    hours: offered.includes(hours) ? hours : offered.length ? offered[offered.length - 1] : null,
    zone: params.z && zoneIds.includes(params.z) ? params.z : null,
    view: params.v === "table" ? "table" : "chart",
  };
}
/** Only what differs from the first view is written down, so the plain address stays plain. */
export function writeAddress(a: ClimateAddress, offered: readonly number[]): Record<string, string> {
  return {
    m: a.keys === null ? "" : a.keys.length ? a.keys.join(",") : NONE,
    h: a.hours !== null && a.hours !== offered[offered.length - 1] ? String(a.hours) : "",
    z: a.zone ?? "",
    v: a.view === "table" ? "table" : "",
  };
}

/* --------------------------------------------------------- table and file */

export type CellState = "in" | "low" | "high" | "doubt" | "held" | "none";
export type Cell = { text: string; state: CellState };
export type TableRow = { at: number; cells: Cell[] };
export type Column = { track: Track; zone: ZoneTrack };

export function columnsOf(tracks: readonly Track[]): Column[] {
  return tracks.flatMap((track) => track.zones.map((zone) => ({ track, zone })));
}

/** One row per moment on record, latest first. Zones sampled within the same minute share a row. */
export function tableRows(tracks: readonly Track[]): TableRow[] {
  const columns = columnsOf(tracks);
  const all = columns.flatMap(({ zone }, c) => zone.samples.map((p) => ({ c, t: Date.parse(p.time), v: p.value }))).sort((a, b) => a.t - b.t);
  const rows: { at: number; from: number; values: Map<number, number> }[] = [];
  for (const s of all) {
    const row = rows[rows.length - 1];
    if (row && s.t - row.from < MIN && !row.values.has(s.c)) { row.values.set(s.c, s.v); row.at = s.t; }
    else rows.push({ at: s.t, from: s.t, values: new Map([[s.c, s.v]]) });
  }
  return rows.reverse().map(({ at, values }) => ({
    at,
    cells: columns.map(({ track, zone }, c): Cell => {
      if (zone.state === "suspect") return { text: L("센서 확인", "Check sensor"), state: "doubt" };
      if (zone.state === "held") return { text: L("계산 보류", "On hold"), state: "held" };
      const v = values.get(c);
      if (v === undefined) return { text: "", state: "none" };
      return { text: v.toFixed(track.digits), state: track.lower !== null && v < track.lower ? "low" : track.upper !== null && v > track.upper ? "high" : "in" };
    }),
  }));
}

/** What is said when the past hours behind the charts did not come, or are not all here; null while nothing is amiss. The readings of now arrive on their own and stay in the list. */
export function pastWords(state: ReadState, drawn: boolean): { title: string; note: string; again: boolean } | null {
  if (state === "failed") {
    return drawn ? { title: L("지난 측정값을 받지 못함", "Past readings not received"), note: L("그래프와 표에 빈 곳이 있을 수 있습니다.", "The charts and the table may have gaps."), again: true }
      : { title: L("지난 측정값을 받지 못했습니다", "The past readings did not arrive"), note: L("받으면 여기에 그래프가 나옵니다.", "The charts appear here once they do."), again: true };
  }
  if (drawn) return null;
  return state === "loading" ? { title: L("지난 측정값 받는 중", "Receiving the past readings"), note: "", again: false }
    : { title: L("지난 기록이 아직 없습니다", "No past record yet"), note: L("기록이 쌓이면 여기에 그래프가 나옵니다.", "Charts appear here as the record grows."), again: false };
}

/** What the file of these charts is made without: the zones whose past hours did not come, and the lists its records column is read from. */
export function csvMissing(tracks: readonly Track[], records: RecordStates, zoneLabel: (id: string) => string): string {
  const gaps = (["failed", "loading"] as const).flatMap((state) => {
    const zones = [...new Set(tracks.flatMap((t) => t.zones.filter((z) => z.past === state).map((z) => zoneLabel(z.zoneId))))];
    return zones.length ? [L(`${zones.join(", ")} 지난 측정값 ${unreadWord(state)}`, `past readings of ${zones.join(", ")} ${unreadWord(state).toLowerCase()}`)] : [];
  });
  return [...gaps, unreadList(records, ["changes", "crops", "camera", "answers"])].filter(Boolean).join(", ");
}

/** The table on the screen as a file: farm time and the printed values. */
export function climateCsv(tracks: readonly Track[], rows: readonly TableRow[], zoneLabel: (id: string) => string, notes: readonly string[] | null = null): string {
  const head = [L("시각 (한국 시간)", "Time (Korea)"), ...columnsOf(tracks).map(({ track, zone }) => `${zoneLabel(zone.zoneId)} ${track.name}${track.unit ? ` (${track.unit})` : ""}`), ...(notes ? [L("기록", "Records")] : [])];
  const body = rows.map((r, i) => [fileStamp(r.at), ...r.cells.map((c) => c.text), ...(notes ? [notes[i] ?? ""] : [])]);
  return csvText([head, ...body]);
}
/** "환경_2026-12-22_0205-1155.csv": from the first value in the file to the last. */
export function csvName(first: number, last: number): string {
  const [a, b] = [first, last].map(fileStamp), clock = (s: string) => s.slice(11).replace(":", "");
  const day = (s: string) => s.slice(0, 10);
  return `${L("환경", "climate")}_${day(a)}_${clock(a)}-${day(a) === day(b) ? "" : `${day(b)}_`}${clock(b)}.csv`;
}

/* ---------------------------------------------------------------- layout */

/** Heights in the charts' column: one chart's head with its spacing, one lane, what the hours add under the last chart, and the head of the event list. */
const CHART_HEAD = 52, HOURS = 16, LIST_HEAD = 53;
export const LANE = 40;
/** The lowest plot whose scale still carries three figures (charts.tsx gives one to every 38 pixels). */
const LOWEST = 132;
/**
 * Height of each plot. The chosen charts, the lanes and the head of the list
 * under them stand in one view when there is room; without it the list only
 * shows its edge, and a plot too low to read is worse than a scroll.
 */
export function plotHeight(pane: number, charts: number, lanes: number): number {
  const each = (rest: number) => Math.floor((pane - lanes * LANE - HOURS - rest) / Math.max(1, charts)) - CHART_HEAD;
  const all = each(LIST_HEAD);
  return Math.max(LOWEST, Math.min(300, all >= LOWEST ? all : each(20)));
}

/** One zone of every track, or all of them. */
export function onlyZone(tracks: readonly Track[], zoneId: string | null): Track[] {
  return zoneId === null ? [...tracks] : tracks.map((t) => ({ ...t, zones: t.zones.filter((z) => z.zoneId === zoneId) }));
}
