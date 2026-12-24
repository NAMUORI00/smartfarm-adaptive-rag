import type { AdvisorTurn, Alert, Evidence, Metric } from "../../types";
import { groupAnswerEvidence } from "../../evidence-library.ts";
import type { EvidenceSourceGroup } from "../../evidence-library";
import { sensorAlertPause } from "../control-gate.ts";
import { fixed } from "../formats.ts";
import { L, term } from "../i18n.ts";
import { isTelemetryPassage, parseReadings, parseTelemetryPassages, statusWord } from "../readable-excerpt.ts";
import { replaying } from "../replaying.ts";
import { metricPrecision } from "../sensor-links.ts";
import { deviceShortLabel } from "../stage-cues.ts";
import { shortStamp, stamp } from "../time-format.ts";
import { readingName } from "./climate-model.ts";
import { stateWord } from "./log-words.ts";
import { sensorInDoubt } from "./readings.ts";

/**
 * What an answer read before it was written, set beside what the farm reads
 * now. A number moved only when it moved at the precision it is printed with,
 * and a sensor in doubt is said to be in doubt on either side, never compared.
 */

/** The farm's readings as the answers name them: the key behind each name, for the name the readings list has for it. */
const READINGS: Record<string, string> = {
  "재배실 온도": "air_temperature_c", "상대 습도": "relative_humidity_pct", "근권 온도": "root_zone_temperature_c",
  "공급 EC": "supply_ec_ds_m", "배액 EC": "drain_ec_ds_m", "공급 pH": "supply_ph", "배액 pH": "drain_ph",
  "배지 수분지수": "substrate_moisture_pct", "관수 유량": "irrigation_flow_l_min", "관수 압력": "irrigation_pressure_bar",
  "양액 탱크": "tank_level_pct", PPFD: "ppfd_umol_m2_s", "CO₂": "co2_ppm",
  "관수 펌프 전류": "pump_current_a", "일사량": "solar_w_m2",
  "배지 EC": "ec_ms_cm", "양액 pH": "ph", "배지 온도": "substrate_temperature_c",
  "외부 풍속": "outside_wind_speed_m_s", "강우 감지": "rain_detected",
};
const nameOf = (label: string) => readingName(READINGS[label] ?? "", label);

export type UsedCell = {
  /** The value the answer had, as printed. */
  then: string;
  value: number | null;
  /** The sensor was already set aside when the answer was written. */
  doubt: boolean;
  /** The server's word for a value outside its range, or for one that came late. */
  flag: string | null;
  /** The farm's reading now; null when readings do not arrive or none matches. */
  now: { text: string; doubt: boolean } | null;
  moved: boolean;
};
export type UsedRow = { label: string; name: string; unit: string; cells: Record<string, UsedCell>; /** Worth a look: a sensor in doubt, a value out of range or late. */ asks: boolean; moved: boolean };
export type UsedReadings = { zones: string[]; rows: UsedRow[]; count: number; moved: number };
export type FarmNow = { metrics: Metric[]; alerts: Pick<Alert, "id" | "kind" | "zoneId" | "status">[]; connected: boolean };

/** A guide (or another document) opens in the reader; the farm's own readings and records are shown in place. */
export const isDocument = (g: EvidenceSourceGroup) => g.passages.some((p) => p.documentId && p.sourceKind !== "private_simulation");
/** The passages that came from the farm's own instruments. */
export function livePassages(turn: Pick<AdvisorTurn, "evidence">): Evidence[] {
  return groupAnswerEvidence(turn.evidence).filter((g) => !isDocument(g) && g.passages.some((p) => p.sourceKind === "private_simulation")).flatMap((g) => g.passages);
}

/** The zones an answer speaks of: its own, or every zone of the farm. */
export function turnZones(turn: Pick<AdvisorTurn, "queryContext">, all: readonly string[]): string[] {
  const c = turn.queryContext;
  return c?.zoneScopeMode === "focused" && c.selectedZoneIds.length ? c.selectedZoneIds : [...all];
}

type Baseline = Record<string, unknown>;
/** The value and quality the server kept with the answer for one reading. */
function kept(turn: AdvisorTurn, zone: string, key: string | undefined): { value: number | null; quality: string | null } {
  const row = key ? (turn.stateReview as { baseline?: Baseline } | null | undefined)?.baseline?.[`metric:${zone}:${key}`] : null;
  if (!Array.isArray(row)) return { value: null, quality: null };
  return { value: typeof row[0] === "number" ? row[0] : null, quality: typeof row[1] === "string" ? row[1] : null };
}

const RAIN = "rain_detected";
function printed(n: number | null, raw: string, key: string | undefined): string {
  if (n === null) return term(raw);
  if (key === RAIN) return n ? L("감지", "Yes") : L("없음", "No");
  const digits = key ? metricPrecision(key) : Math.min(2, raw.split(".")[1]?.length ?? 0);
  return fixed(n, digits);
}
function numberOf(value: string): number | null {
  const raw = value.replace(/,/g, "").trim();
  if (raw === "감지") return 1;
  if (raw === "미감지") return 0;
  return raw && Number.isFinite(Number(raw)) ? Number(raw) : null;
}

export function usedReadings(turn: AdvisorTurn, now: FarmNow | null = null): UsedReadings | null {
  const passages = livePassages(turn);
  if (!passages.length) return null;
  const parsed = parseTelemetryPassages(passages.map((p) => ({ source: p.source, excerpt: p.excerpt })))
    ?? passages.map((p) => parseReadings(p.excerpt)).find((r) => r && r.rows.some((row) => READINGS[row.label])) ?? null;
  if (!parsed) return null;
  const only = turn.queryContext?.zoneScopeMode === "focused" ? turn.queryContext.selectedZoneIds[0] ?? "" : "";
  const zones = parsed.zones.map((z) => z || only);
  const setAside = L("판단 제외", "set aside");
  let count = 0, movedCount = 0;
  const rows = parsed.rows.map((row): UsedRow => {
    const known = now?.metrics.find((m) => m.label === row.label)?.key ?? READINGS[row.label];
    let unit = "";
    const cells: Record<string, UsedCell> = {};
    for (const [z, cell] of Object.entries(row.cells)) {
      const zone = z || only;
      const m = cell.value.match(/^(-?[\d.,]+)\s*(.*)$/);
      const at = kept(turn, zone, known);
      const value = at.value ?? (m ? numberOf(m[1]) : null);
      unit ||= (m?.[2] ?? "").replace(/^(?:boolean|pH)$/, "");
      const doubt = cell.note === setAside || (at.quality !== null && !["good", "stale"].includes(at.quality));
      const then = printed(value, m?.[1] ?? cell.value, known);
      const metric = now?.connected ? now.metrics.find((x) => x.label === row.label && (x.zoneId ?? "") === zone) : undefined;
      const current = metric ? numberOf(metric.value) : null;
      const reading = metric ? { text: printed(current, metric.value, known), doubt: sensorInDoubt(metric, now!.alerts) } : null;
      const step = known && known !== RAIN ? 10 ** -metricPrecision(known) : 1;
      const moved = !!reading && !doubt && !reading.doubt && value !== null && current !== null && reading.text !== then && Math.abs(current - value) >= step / 2;
      count += 1;
      if (moved) movedCount += 1;
      cells[zone] = { then, value, doubt, flag: doubt || cell.status === "normal" ? null : cell.note ?? statusWord(cell.status), now: reading, moved };
    }
    const list = Object.values(cells);
    return { label: row.label, name: nameOf(row.label), unit, cells, asks: list.some((c) => c.doubt || c.flag || c.now?.doubt), moved: list.some((c) => c.moved) };
  });
  return { zones, rows, count, moved: movedCount };
}

/** The rows shown at once: those worth a look, then those that moved, topped up in the answer's order. The rest folds. */
export function splitRows(rows: readonly UsedRow[], least = 4): { first: UsedRow[]; rest: UsedRow[] } {
  if (rows.length <= least + 1) return { first: [...rows], rest: [] };
  const chosen = new Set([...rows.filter((r) => r.asks), ...rows.filter((r) => r.moved)]);
  for (const r of rows) { if (chosen.size >= least) break; chosen.add(r); }
  const first = [...rows.filter((r) => r.asks), ...rows.filter((r) => r.moved && !r.asks), ...rows.filter((r) => chosen.has(r) && !r.asks && !r.moved)];
  const rest = rows.filter((r) => !chosen.has(r));
  return rest.length === 1 ? { first: [...first, ...rest], rest: [] } : { first, rest };
}

/* ------------------------------------------------ machines and trends the answer read */
const MACHINES: Record<string, string> = { "근권 냉각기": "root_zone_chiller", 난방기: "heater", "관수 펌프": "irrigation_pump", 환기팬: "ventilation_fan", 천창: "roof_vent", 측창: "side_vent", "차광 커튼": "shade_curtain" };
function machineWord(target: string, state: string): string {
  const percent = state.match(/^(\d+(?:\.\d+)?)\s*%/)?.[1];
  if (percent) return stateWord(target, Number(percent));
  return /^(?:on|running|true)$/i.test(state) ? stateWord(target, true) : /^(?:off|stopped|false)$/i.test(state) ? stateWord(target, false) : term(state);
}
const ZONES: Record<string, string> = { "1": "zone-a", "2": "zone-b" };

/** The machines' states the answer read ("1구역 근권 냉각기: off (…); …"), one row a machine. Null when it read none. */
export function usedMachines(turn: Pick<AdvisorTurn, "evidence">): { zones: string[]; rows: { name: string; cells: Record<string, string> }[] } | null {
  const rows = new Map<string, { name: string; cells: Record<string, string> }>();
  const zones: string[] = [];
  for (const p of livePassages(turn)) {
    for (const item of p.excerpt.split(/;\s*/)) {
      const m = item.trim().match(/^(\d+)\s?구역\s+(.+?):\s*(.+?)\s*\([^)]*조정[^)]*\)/);
      const target = m ? MACHINES[m[2]] : undefined;
      if (!m || !target) continue;
      const zone = ZONES[m[1]] ?? `zone-${m[1]}`;
      if (!zones.includes(zone)) zones.push(zone);
      const row = rows.get(target) ?? { name: deviceShortLabel(target, m[2]), cells: {} };
      row.cells[zone] = machineWord(target, m[3]);
      rows.set(target, row);
    }
  }
  return rows.size ? { zones, rows: [...rows.values()] } : null;
}

export type UsedTrend = { zone: string; name: string; unit: string; samples: number; minutes: number; low: string; high: string; last: string };
/** A stretch of one reading the answer read ("… 7개 관측. 최솟값 …"), without the record's raw lines. */
export function usedTrends(turn: Pick<AdvisorTurn, "evidence">): UsedTrend[] {
  const out: UsedTrend[] = [];
  for (const p of livePassages(turn)) {
    const m = p.excerpt.match(/^(?:(\d+)구역\s*)?(?:\((zone-[a-z0-9-]+)\),\s*)?(\S+?)부터\s+(\S+?)까지\s+(\d+)개 관측\.\s*최솟값\s+(-?[\d.]+)\s*(\S*?),\s*최댓값\s+(-?[\d.]+).*?최근값\s+(-?[\d.]+)/s);
    if (!m) continue;
    const label = p.source.replace(/^\d+구역\s+/, "").replace(/\s*최근 추세$/, "").trim();
    const key = READINGS[label];
    const say = (raw: string) => printed(Number(raw), raw, key);
    out.push({ zone: m[2] ?? ZONES[m[1]] ?? "", name: nameOf(label), unit: m[7], samples: Number(m[5]), minutes: Math.round((Date.parse(m[4]) - Date.parse(m[3])) / 60000), low: say(m[6]), high: say(m[8]), last: say(m[9]) });
  }
  return out;
}

/** Live passages none of the tables above can show, such as an alert's record. */
export function otherLive(turn: AdvisorTurn): Evidence[] {
  return livePassages(turn).filter((p) => {
    if (isTelemetryPassage(p.excerpt)) return false;
    if (parseReadings(p.excerpt)?.rows.some((r) => READINGS[r.label])) return false;
    return !usedMachines({ evidence: [p] }) && !usedTrends({ evidence: [p] }).length;
  });
}

/** True for the line that lists the readings one by one, when the table under the answer holds every one of them. */
export function toldByTable(body: string, used: UsedReadings | null): boolean {
  const line = body.trim().match(/^현재 운영 관측:\s*(.+)$/)?.[1];
  if (!line || !used) return false;
  let left = line;
  for (const row of used.rows) left = left.replace(new RegExp(`${row.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+-?[\\d.,]+\\s*\\S*\\s*\\([^)]*\\)`, "g"), "");
  return /^[\s,.]*$/.test(left);
}

/* ------------------------------------------------ the answer's own time */
const TIME = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s?(?:Z|UTC|[+-]\d{2}:?\d{2}))?/g;
/** A clock time alone, as an answer copies it from what it read ("at 11:42:58"). */
const CLOCK = /(?<![\d:.T-])(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?![\d:])/g;
const DAY_ALONE = /(?<![\d.-])\d{4}-\d{2}-\d{2}(?![\dT-])/g;
const MINUTE = 60_000, DAY = 86_400_000;
/** A time as the server writes it; without a zone it is UTC, as the server keeps it. */
function instant(text: string): number {
  const t = text.trim().replace(/\s?UTC$/, "Z").replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T");
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(t) ? t : `${t}Z`);
}

/** The moments the answer's readings were taken, as its evidence states them. */
export function readingInstants(turn: AdvisorTurn): number[] {
  const texts = [
    ...livePassages(turn).filter((p) => isTelemetryPassage(p.excerpt)).map((p) => p.excerpt),
    ...(turn.stateReview?.mode === "selective" ? turn.stateReview.units.filter((u) => u.id === "evidence").map((u) => u.text) : []),
  ];
  return texts.flatMap((t) => t.match(TIME)?.slice(0, 1) ?? []).map(instant).filter(Number.isFinite);
}

/** The one time the answer stands on: its readings', or its own where the farm is replayed at another time. */
export function basisAt(turn: AdvisorTurn): string | null {
  const read = readingInstants(turn);
  if (!read.length || (turn.recordedAt && replaying())) return turn.recordedAt ?? null;
  return new Date(Math.max(...read)).toISOString();
}

/** How far the farm's clock stands from the times inside this answer's texts: nothing at all unless it is replayed. */
function clockMoved(turn: AdvisorTurn): number {
  const read = readingInstants(turn), basis = basisAt(turn);
  return basis && read.length ? Date.parse(basis) - Math.max(...read) : 0;
}

/**
 * Times inside the text in farm time. The moment of the readings reads as the
 * answer's one basis time; a clock time without a day is known by being one of
 * the times in what the answer read, and is left alone otherwise.
 */
export function plainTimes(text: string, turn: AdvisorTurn): string {
  const read = readingInstants(turn), basis = basisAt(turn), moved = clockMoved(turn);
  const say = (at: number) => {
    if (basis && read.some((r) => Math.abs(r - at) <= 3 * MINUTE)) return shortStamp(basis);
    const then = new Date(at + moved).toISOString();
    return basis && Math.abs(Date.parse(basis) - Date.parse(then)) < DAY ? shortStamp(then) : stamp(then);
  };
  const named = new Map(livePassages(turn).flatMap((p) => p.excerpt.match(TIME) ?? []).map(instant).filter(Number.isFinite).map((at) => [new Date(at).toISOString().slice(11, 19), at]));
  return text
    .replace(TIME, (raw) => { const at = instant(raw); return Number.isFinite(at) ? say(at) + (raw.match(/\s$/)?.[0] ?? "") : raw; })
    .replace(CLOCK, (raw) => (named.has(raw) ? say(named.get(raw)!) : raw));
}

/** A record of the farm's own, such as the crop's planting: its days are on the farm's clock too, unlike a date in a guide. */
export function ownRecord(text: string, turn: AdvisorTurn): string {
  const days = Math.round(clockMoved(turn) / DAY);
  return plainTimes(text, turn).replace(DAY_ALONE, (day) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10));
}

/** Zones whose room-temperature sensor alert holds every machine back until it clears. */
export function heldZones(alerts: FarmNow["alerts"], zones: readonly string[]): string[] {
  return zones.filter((z) => sensorAlertPause(alerts.filter((a) => a.zoneId === z)));
}
