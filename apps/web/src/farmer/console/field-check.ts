import { L } from "../i18n.ts";
import { metricPrecision } from "../sensor-links.ts";
import { kept } from "../storage.ts";
import { firstAlert, metricName } from "./incidents.ts";
import type { Incident } from "./incidents";

/**
 * What a person found when they went to look at a doubted sensor: the reading
 * of a handheld meter, and four places a fault hides. The farm's own alert
 * asks for exactly this before anything else: the sensor, its wiring, its
 * link. It is a note. It stays on this device, goes into the handover, and
 * neither clears an alert nor changes a reading.
 */
export type CheckPart = "body" | "place" | "wiring" | "link";
export type FieldCheck = {
  /** The alert occurrence the incident began with: a new alert starts a new check. */
  id: string;
  zoneId: string | null;
  metric: string | null;
  /** The handheld meter, and what the sensor was sending when it was written down. */
  hand: number | null;
  sensor: number | null;
  parts: Partial<Record<CheckPart, "ok" | "bad">>;
  memo: string;
  /** Last written. */
  at: string;
};

export const CHECK_PARTS: readonly CheckPart[] = ["body", "place", "wiring", "link"];
/** The meter and the four places. */
export const CHECK_ITEMS = CHECK_PARTS.length + 1;

/** Read at render time so a language change takes effect. */
export function partText(part: CheckPart): { name: string; look: string } {
  switch (part) {
    case "body": return { name: L("센서 본체", "Sensor body"), look: L("물기, 먼지, 파손", "Water, dust, damage") };
    case "place": return { name: L("설치 위치", "Position"), look: L("햇빛, 열원, 바람", "Sun, heat, drafts") };
    case "wiring": return { name: L("배선과 단자", "Wiring and terminals"), look: L("빠짐, 녹, 눌림", "Loose, corroded, pinched") };
    case "link": return { name: L("통신", "Link"), look: L("표시등, 연결 장치", "Lamp, gateway") };
  }
}

/* ------------------------------------------------------------ keeping */

const KEEP = 20;
const keyOf = (farmId: string) => `farmer.fieldCheck.${farmId}`;
const listeners = new Set<() => void>();

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
function read(entry: unknown): FieldCheck | null {
  if (!entry || typeof entry !== "object") return null;
  const e = entry as Record<string, unknown>, id = text(e.id), at = text(e.at);
  if (!id || !at || !Number.isFinite(Date.parse(at))) return null;
  const parts = (e.parts && typeof e.parts === "object" ? e.parts : {}) as Record<string, unknown>;
  return {
    id, at, zoneId: text(e.zoneId), metric: text(e.metric), hand: num(e.hand), sensor: num(e.sensor), memo: text(e.memo) ?? "",
    parts: Object.fromEntries(CHECK_PARTS.flatMap((p) => (parts[p] === "ok" || parts[p] === "bad" ? [[p, parts[p]]] : []))),
  };
}

/** The stored text itself: the same until something is written, so a screen can watch it. */
export const checksText = (farmId: string): string => kept.get(keyOf(farmId)) ?? "";
export function parseChecks(stored: string): FieldCheck[] {
  try {
    const list: unknown = JSON.parse(stored || "[]");
    return Array.isArray(list) ? list.flatMap((e) => read(e) ?? []) : [];
  } catch { return []; }
}
export const readChecks = (farmId: string): FieldCheck[] => parseChecks(checksText(farmId));

/** True when it will still be here after the page closes. An empty check is not kept. */
export function saveCheck(farmId: string, check: FieldCheck): boolean {
  const others = readChecks(farmId).filter((c) => c.id !== check.id);
  const list = (isEmpty(check) ? others : [check, ...others]).slice(0, KEEP);
  const stays = kept.set(keyOf(farmId), JSON.stringify(list));
  listeners.forEach((fn) => fn());
  return stays;
}

export function watchChecks(fn: () => void): () => void {
  listeners.add(fn);
  const other = (e: StorageEvent) => { if (!e.key || e.key.startsWith("farmer.fieldCheck.")) fn(); };
  globalThis.addEventListener?.("storage", other as EventListener);
  return () => { listeners.delete(fn); globalThis.removeEventListener?.("storage", other as EventListener); };
}

/* ------------------------------------------------------------ reading */

export const isEmpty = (c: FieldCheck) => c.hand === null && !c.memo.trim() && !Object.keys(c.parts).length;
export const checkId = (i: Pick<Incident, "alerts">) => firstAlert(i).occurrenceId;
export const newCheck = (i: Pick<Incident, "alerts" | "zoneId" | "metric">, now = new Date()): FieldCheck => ({ id: checkId(i), zoneId: i.zoneId, metric: i.metric, hand: null, sensor: null, parts: {}, memo: "", at: now.toISOString() });

/** The incidents a person can go and check: a sensor in doubt, still open. */
export const canCheck = (i: Pick<Incident, "open" | "kind">) => i.open && i.kind === "sensor_health";

export const doneCount = (c: FieldCheck | null | undefined) => (c ? Number(c.hand !== null) + Object.keys(c.parts).length : 0);
/** "5개 중 3개 적음" */
export const doneText = (c: FieldCheck | null | undefined) => { const n = doneCount(c); return n ? L(`${CHECK_ITEMS}개 중 ${n}개 적음`, `${n} of ${CHECK_ITEMS} noted`) : L("아직 적지 않음", "Nothing noted yet"); };

const problems = (c: FieldCheck) => CHECK_PARTS.filter((p) => c.parts[p] === "bad").map((p) => partText(p).name).join(", ");
/** The count, and what was found wrong: "5개 중 3개 적음, 이상 있음: 배선과 단자". For where the marks themselves are not in view. */
export const checkLine = (c: FieldCheck | null | undefined) => doneText(c) + (c && problems(c) ? L(`, 이상 있음: ${problems(c)}`, `, problem: ${problems(c)}`) : "");

/** A typed figure, with a comma or a point. Null while it is not a figure a meter could show. */
export function meterValue(typed: string, metric: string | null): number | null {
  const clean = typed.trim().replace(",", ".").replace("−", "-");
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return null;
  const v = Number(clean);
  const temperature = !!metric?.includes("temperature");
  return Number.isFinite(v) && (temperature ? v >= -40 && v <= 80 : Math.abs(v) < 100_000) ? v : null;
}

const written = (v: number, metric: string | null, unit: string) => `${v.toFixed(metricPrecision(metric ?? ""))}${unit ? ` ${unit}` : ""}`;

/** The meter against the sensor: "센서 65.0 °C보다 46.8 °C 낮음". Which of the two is right is not said. */
export function gapText(c: Pick<FieldCheck, "hand" | "sensor" | "metric">, unit: string): string {
  if (c.hand === null || c.sensor === null) return "";
  const gap = Number((c.hand - c.sensor).toFixed(metricPrecision(c.metric ?? ""))), sensor = written(c.sensor, c.metric, unit);
  if (!gap) return L(`센서 ${sensor}와 같음`, `Same as the sensor, ${sensor}`);
  const by = written(Math.abs(gap), c.metric, unit);
  return gap < 0 ? L(`센서 ${sensor}보다 ${by} 낮음`, `${by} below the sensor, ${sensor}`) : L(`센서 ${sensor}보다 ${by} 높음`, `${by} above the sensor, ${sensor}`);
}

/** What was found, in one line for a record: the meter first, then only the places with something wrong. */
export function foundText(c: FieldCheck, unit: string): string {
  const bad = CHECK_PARTS.filter((p) => c.parts[p] === "bad").map((p) => partText(p).name), fine = CHECK_PARTS.filter((p) => c.parts[p] === "ok").map((p) => partText(p).name);
  return [
    c.hand !== null && [L(`휴대용 ${written(c.hand, c.metric, unit)}`, `Handheld ${written(c.hand, c.metric, unit)}`), c.sensor !== null && L(`센서 ${written(c.sensor, c.metric, unit)}`, `sensor ${written(c.sensor, c.metric, unit)}`)].filter(Boolean).join(", "),
    bad.length && L(`이상 있음: ${bad.join(", ")}`, `Problem: ${bad.join(", ")}`),
    fine.length && L(`이상 없음: ${fine.join(", ")}`, `No problem: ${fine.join(", ")}`),
    c.memo.trim() && L(`메모: ${c.memo.trim()}`, `Note: ${c.memo.trim()}`),
  ].filter(Boolean).join(L(". ", ". "));
}

/** The sensor by name: "재배실 온도 센서". */
export const sensorName = (metric: string | null) => { const n = metricName(metric); return n ? L(`${n} 센서`, `${n} sensor`) : L("센서", "Sensor"); };

/** The checks a shift's record carries: those of alerts still open, and those written down within the period. */
export const checksIn = (all: readonly FieldCheck[], open: ReadonlySet<string>, from: number, now: number) =>
  all.filter((c) => open.has(c.id) || (Date.parse(c.at) >= from && Date.parse(c.at) <= now)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
