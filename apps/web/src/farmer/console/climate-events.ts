import type { Actuator, Approval } from "../../types";
import type { PatrolEvent } from "../../video-api";
import { getLang, L } from "../i18n.ts";
import { shortStamp } from "../time-format.ts";
import { fileStamp } from "./book-csv.ts";
import { fromTo } from "./climate-model.ts";
import type { Incident } from "./incidents";
import { LOG_FROM } from "./log-rows.ts";
import type { LogKind, LogRow } from "./log-rows";
import { unreadWord } from "./record-state.ts";
import type { RecordStates } from "./record-state";

/**
 * What happened while the lines were drawn: device changes, alerts for as long
 * as they stood open, crop work, what the cameras saw and what was asked. The
 * lanes and the list under them are made from the same happenings, so a mark,
 * its words and the record it opens never disagree. Nothing here says one
 * thing caused another; it only puts them on the same clock.
 */
export type Happening = {
  id: string;
  at: number;
  kind: LogKind;
  /** null: the whole farm. */
  zoneId: string | null;
  where: string;
  text: string;
  result: string;
  tone: LogRow["tone"];
  /** The log record behind it. */
  row: string;
  /** The machine a change was made to ("zone-b:root_zone_chiller"). */
  device?: string;
};

/** The log's words behind a place's name: in English they no longer begin the line, so their capital goes; "CO₂" and "EC" keep theirs. */
const after = (where: string, text: string) => `${where} ${getLang() === "en" && /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text}`;

const sinceText = (at: number) => { const t = shortStamp(new Date(at).toISOString()); return L(`${t}부터`, `since ${t}`); };

/** A change that reached its device, or tried to. Proposals still waiting or turned down changed nothing. */
const carriedOut = (a: Approval) => a.status !== "waiting" && a.status !== "rejected";

/** Device changes, crop work, AI answers and camera readings between two moments, latest first. Alerts are stretches, not moments: see alertSpans. */
export function happenings(input: { events: readonly LogRow[]; approvals: readonly Approval[]; camera: readonly PatrolEvent[]; zoneOfBed: (bedId: string) => string | null }, t0: number, t1: number): Happening[] {
  const inside = (t: number) => t >= t0 && t <= t1;
  const out: Happening[] = [];
  for (const r of input.events) {
    const at = Date.parse(r.at);
    // A planting is on record by its day only; it has no moment to stand at.
    if (!inside(at) || r.dateOnly) continue;
    const base = { id: r.id, row: r.id, at, where: r.where, text: r.text, result: r.result, tone: r.tone, zoneId: r.zoneId ?? (r.bedId ? input.zoneOfBed(r.bedId) : null) };
    if (r.kind === "control") {
      const a = input.approvals.find((x) => `control-${x.id}` === r.id);
      if (a && carriedOut(a)) out.push({ ...base, kind: "control", device: `${a.zoneId ?? ""}:${a.target}` });
    } else if (r.kind === "ai" || r.kind === "crop") out.push({ ...base, kind: r.kind });
  }
  // A camera record keeps every time the AI saw the same thing again; the log keeps only the first.
  for (const e of input.camera) {
    const r = input.events.find((x) => x.id === `camera-${e.id}`);
    if (!r) continue;
    const seen = e.history.length ? e.history : [{ at: e.created_at, label: "" }];
    seen.forEach((h, i) => {
      const at = Date.parse(h.at);
      if (!inside(at)) return;
      const closed = i > 0 && !/판독/.test(h.label);
      out.push({ id: `${r.id}@${i}`, row: r.id, at, kind: "camera", zoneId: e.zone_id ?? null, where: r.where, text: r.text, result: i === 0 ? L("처음 보임", "First seen") : closed ? r.result : L("다시 보임", "Seen again"), tone: closed ? "ok" : "attention" });
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

/* ---------------------------------------------------------------- alerts */

export type AlertSpan = {
  /** The log record behind it. */
  row: string;
  zoneId: string | null;
  where: string;
  text: string;
  /** A few quieter words after the text: how often it was detected, or how long it stood. */
  note: string;
  from: number;
  /** null while it stands open. */
  to: number | null;
  look: "danger" | "warn" | "closed";
  result: string;
  tone: LogRow["tone"];
  /** How often it was detected: one trouble can raise more than one alert. */
  count: number;
};

/** Alerts that stood at any time between two moments, earliest first, in the log's own words. Several alerts of one trouble are one stretch, as they are one line of the log. */
export function alertSpans(incidents: readonly Incident[], events: readonly LogRow[], t0: number, t1: number): AlertSpan[] {
  const spans: AlertSpan[] = [];
  for (const i of incidents) {
    const from = Date.parse(i.openedAt), to = i.open ? null : Date.parse(i.resolvedAt ?? "");
    const r = events.find((x) => x.id === `alert-${i.id}`);
    // A cleared alert whose end is not on record cannot be drawn as a stretch.
    if (!r || !Number.isFinite(from) || (to !== null && !Number.isFinite(to)) || from > t1 || (to !== null && to < t0)) continue;
    spans.push({
      row: r.id, zoneId: i.zoneId, where: r.where, text: r.text, note: r.note ?? "", from, to, look: to !== null ? "closed" : i.severity === "critical" ? "danger" : "warn",
      result: r.result, tone: r.tone, count: i.alerts.filter((x) => x.open || !i.open).length,
    });
  }
  return spans.sort((x, y) => x.from - y.from);
}

/** Puts stretches that overlap on lines of their own, as few as it takes. */
export function stack<T extends { from: number; to: number | null }>(spans: readonly T[]): T[][] {
  const lines: T[][] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const line = lines.find((l) => { const last = l[l.length - 1]; return last.to !== null && last.to < s.from; });
    if (line) line.push(s); else lines.push([s]);
  }
  return lines;
}

/* -------------------------------------------------------------- machines */

/** Switching one of these on switches the other off, without a record of its own. */
const INTERLOCK: Record<string, string> = { root_zone_chiller: "heater", heater: "root_zone_chiller" };
export const SWITCHED = ["root_zone_chiller", "heater", "irrigation_pump"];

/** What a change asked of an on-off machine; null when the record does not say or the machine did not follow. */
export function askedOn(a: Approval): boolean | null {
  const outcome = a.verification?.outcome;
  if (a.executionStatus !== "applied_to_simulator" || outcome === "mismatch" || outcome === "unavailable" || outcome === "device_pending") return null;
  const asked = a.verification?.requestedValue;
  if (typeof asked === "boolean") return asked;
  if (/켜기|시작/.test(a.requestedValue)) return true;
  if (/끄기|멈춤/.test(a.requestedValue)) return false;
  return null;
}

export type Run = { from: number; to: number; on: boolean };

/**
 * The stretches a machine is known to have run or stood still: from one change
 * to the next, and from the last change to now only while the machine is still
 * held by hand in that state. Where a schedule, an interlock or a change that
 * did not take could have moved it, nothing is known and nothing is returned.
 */
export function machineRuns(zoneId: string, target: string, approvals: readonly Approval[], device: Actuator | undefined, now: number): Run[] {
  const at = (a: Approval) => Date.parse(a.executedAt ?? a.createdAtIso ?? "");
  const here = approvals.filter((a) => a.zoneId === zoneId && carriedOut(a) && Number.isFinite(at(a))).sort((a, b) => at(a) - at(b));
  const mine = here.filter((a) => a.target === target);
  const other = here.filter((a) => a.target === INTERLOCK[target] && askedOn(a) !== false);
  const runs: Run[] = [];
  mine.forEach((a, i) => {
    const on = askedOn(a), from = at(a), next = mine[i + 1];
    if (on === null) return;
    let to = next ? at(next) : now;
    const lock = other.find((o) => at(o) > from && at(o) < to);
    if (lock) to = at(lock);
    else if (!next) {
      const shown = device?.effectiveValue ?? device?.reportedValue ?? null;
      const still = shown === null ? null : typeof shown === "number" ? shown > 0 : shown;
      if (device?.mode !== "manual" || still !== on) return;
    }
    const last = runs[runs.length - 1];
    if (last && last.on === on && last.to === from) last.to = to;
    else runs.push({ from, to, on });
  });
  return runs;
}

/* ----------------------------------------------------------------- lanes */

export type LaneBar = { id: string; from: number; to: number; look: "run" | "off" | AlertSpan["look"]; /** What to print on it, longest first: the first that fits is printed. */ words: string[]; title: string; /** Runs on past the edge of the chart. */ before: boolean; after: boolean; /** Set when the bar itself is a record that can be opened. */ row?: string };
export type LaneMark = { id: string; at: number; look: "run" | "ai" | "attention"; text: string; title: string; row: string };
export type EventLane = { id: string; kind: LogKind; /** The one machine the lane is about. */ target?: string; name: string; /** What the lane amounts to, under its name. */ sum: string; bars: LaneBar[]; marks: LaneMark[] };

const count = (n: number) => L(`${n}건`, n === 1 ? "1 event" : `${n} events`);
const markOf = (h: Happening, look: LaneMark["look"]): LaneMark => ({ id: h.id, at: h.at, look, text: h.text, title: `${shortStamp(new Date(h.at).toISOString())} ${h.text}, ${h.where}, ${h.result}`, row: h.row });

/**
 * The rows under the charts: each zone's device changes, with a row of its own
 * for a machine whose running time is known; alerts as bars; crop work when
 * there was any; cameras; and questions to the advisor.
 */
export function eventLanes(input: {
  zones: { id: string; name: string }[]; machineName: (target: string) => string;
  happenings: readonly Happening[]; spans: readonly AlertSpan[]; approvals: readonly Approval[]; actuators: readonly Actuator[]; t0: number; t1: number;
  /** Which of the farm's lists have been read: a lane without its list says so instead of "none". */
  records?: RecordStates;
}): EventLane[] {
  const { t0, t1 } = input;
  const nothing = (kind: LogKind, none: string) => unreadWord(input.records?.[LOG_FROM[kind]] ?? "ready") || none, still = nothing("control", L("변경 없음", "No change"));
  const lanes: EventLane[] = [];
  const clip = (from: number, to: number) => ({ from: Math.max(t0, from), to: Math.min(t1, to), before: from < t0, after: to >= t1 });
  for (const zone of input.zones) {
    const mine = input.happenings.filter((h) => h.kind === "control" && h.zoneId === zone.id);
    const shown = new Set<string>();
    for (const target of SWITCHED) {
      const key = `${zone.id}:${target}`, device = input.actuators.find((a) => a.key === key);
      const runs = machineRuns(zone.id, target, input.approvals, device, t1).filter((r) => r.to >= t0 && r.from <= t1);
      const marks = mine.filter((h) => h.device === key);
      if (!marks.length && !runs.some((r) => r.on)) continue;
      shown.add(key);
      const name = input.machineName(target);
      lanes.push({
        id: key, kind: "control", target, name: L(`${zone.name} ${name}`, `${zone.name} ${name.toLowerCase()}`), sum: marks.length ? L(`변경 ${marks.length}건`, `${marks.length} change${marks.length === 1 ? "" : "s"}`) : still,
        bars: runs.map((r, i) => {
          const c = clip(r.from, r.to), word = r.on ? L("가동", "Running") : L("정지", "Stopped");
          return { id: `${key}-${i}`, ...c, look: r.on ? "run" as const : "off" as const, words: [word], title: `${after(name, word)}, ${c.after ? sinceText(r.from) : fromTo(r.from, r.to)}` };
        }),
        marks: marks.map((h) => markOf(h, h.tone === "attention" ? "attention" : "run")),
      });
    }
    const rest = mine.filter((h) => !shown.has(h.device ?? ""));
    if (rest.length || !shown.size) lanes.push({ id: `${zone.id}:devices`, kind: "control", name: L(`${zone.name} 설비`, `${zone.name} equipment`), sum: rest.length ? L(`변경 ${rest.length}건`, `${rest.length} change${rest.length === 1 ? "" : "s"}`) : still, bars: [], marks: rest.map((h) => markOf(h, h.tone === "attention" ? "attention" : "run")) });
  }
  // Counted as everywhere on the console: one trouble is one alert, however often it was detected.
  const standing = input.spans.filter((s) => s.to === null), open = standing.length, cleared = input.spans.length - open, found = standing.reduce((n, s) => n + s.count, 0);
  const past = L(`풀린 경보 ${cleared}건`, `${cleared} cleared`);
  const lines = stack(input.spans);
  (lines.length ? lines : [[]]).forEach((line, i) => lanes.push({
    id: `alert-${i}`, kind: "alert", name: i ? "" : L("경보", "Alerts"),
    sum: i === 0 ? (open ? L(found > open ? `${open}건, 이상 ${found}가지` : `${open}건`, found > open ? `${open} open, ${found} problems` : `${open} open`) : cleared ? past : nothing("alert", L("없음", "None"))) : i === 1 && open && cleared ? past : "",
    bars: line.map((s) => {
      const c = clip(s.from, s.to ?? t1);
      const what = after(s.where, s.text), [thing] = s.text.split(": ");
      return { id: s.row, ...c, after: s.to === null, look: s.look, words: [...(c.before ? [`${what}, ${sinceText(s.from)}`] : []), what, s.text, after(s.where, thing), thing], title: `${what}, ${s.to === null ? sinceText(s.from) : fromTo(s.from, s.to)}, ${s.result}`, row: s.row };
    }),
    marks: [],
  }));
  const camera = input.happenings.filter((h) => h.kind === "camera"), ai = input.happenings.filter((h) => h.kind === "ai"), crop = input.happenings.filter((h) => h.kind === "crop");
  if (crop.length) lanes.push({ id: "crop", kind: "crop", name: L("재배 작업", "Crop work"), sum: count(crop.length), bars: [], marks: crop.map((h) => markOf(h, "run")) });
  lanes.push({ id: "camera", kind: "camera", name: L("카메라", "Cameras"), sum: camera.length ? count(camera.length) : nothing("camera", L("없음", "None")), bars: [], marks: camera.map((h) => markOf(h, h.tone === "ok" ? "run" : "attention")) });
  lanes.push({ id: "ai", kind: "ai", name: L("AI 상담", "AI advice"), sum: ai.length ? count(ai.length) : nothing("ai", L("없음", "None")), bars: [], marks: ai.map((h) => markOf(h, "ai")) });
  return lanes;
}

/** Marks closer together than a fingertip become one: `x` is where each stands, in pixels. */
export function clusters<T extends { x: number }>(marks: readonly T[], gap: number): T[][] {
  const out: T[][] = [];
  for (const m of [...marks].sort((a, b) => a.x - b.x)) {
    const last = out[out.length - 1];
    if (last && m.x - last[last.length - 1].x < gap) last.push(m); else out.push([m]);
  }
  return out;
}

/** Something that happened, as the table and the file write it. */
export type Note = { at: number; text: string };
/** The notes of one row in the file, where "today" means nothing: each with its day. */
export const noteText = (notes: readonly Note[]) => notes.map((n) => `${fileStamp(n.at)} ${n.text}`).join("; ");

/** What happened from each table row to the next one after it, in the row it began in, latest first as the rows themselves run. */
export function notesFor(rows: readonly { at: number }[], list: readonly Happening[]): Note[][] {
  const notes = rows.map((): Note[] => []);
  if (!rows.length) return notes;
  for (const h of [...list].sort((a, b) => b.at - a.at)) {
    const i = rows.findIndex((r) => r.at <= h.at);
    notes[i < 0 ? rows.length - 1 : i].push({ at: h.at, text: h.kind === "ai" ? `${L("AI 상담", "AI advice")}: ${h.text}` : h.kind === "camera" ? `${after(h.where, h.text)}, ${h.result}` : after(h.where, h.text) });
  }
  return notes;
}
