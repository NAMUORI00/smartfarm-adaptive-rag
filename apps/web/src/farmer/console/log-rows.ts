import type { CropCycle } from "../../farm-spatial";
import type { AdvisorTurn, Alert, Approval, OperationCase } from "../../types";
import type { PatrolEvent } from "../../video-api";
import { eventText } from "../camera-feeds.ts";
import { L, place, term } from "../i18n.ts";
import { answerBasis, basisCount, handOf, writtenBy } from "./chat-basis.ts";
import { incidentName, incidents, incidentState, ruleText, severityWord, spanOf } from "./incidents.ts";
import type { Incident } from "./incidents";
import { askedValue, changeResult, changeText, dayHead, dayKey, draftedByAi, lasted } from "./log-words.ts";
import type { Tone } from "./log-words";
import type { RecordKind } from "./record-state";

/** What happened on the farm, whoever did it: alerts, device changes, crop work, AI answers and camera reads in one list. */
export type LogKind = "alert" | "control" | "crop" | "ai" | "camera";
export const LOG_KINDS: LogKind[] = ["alert", "control", "crop", "ai", "camera"];
/** The list each kind is read from. What stands open of the alerts also comes with the readings. */
export const LOG_FROM: Record<LogKind, RecordKind> = { alert: "cases", control: "changes", crop: "crops", ai: "answers", camera: "camera" };

export type LogRow = {
  id: string; at: string; kind: LogKind; where: string; text: string; result: string; tone: Tone; by?: string;
  /** A few quieter words after the text: how long an alert stood, a cultivar, how often a camera saw it again. */
  note?: string;
  /** Only the day is on record (a planting): `at` is that day's start and its hour must not be printed. */
  dateOnly?: boolean;
  /** An alert that has not cleared. */
  open?: boolean;
  /** The AI answered, read or proposed it. */
  ai?: boolean;
  zoneId?: string | null; bedId?: string | null;
  /** The ids of every alert behind this row, so a link to any of them finds it. */
  ids?: string[];
  /** What the record says and the line does not: a word from it finds the line. */
  find?: string;
  /** When it was written down, where that is on record beside when it happened. */
  wrote?: string;
};

const minute = (at: string) => Math.floor(Date.parse(at) / 60_000);
/** Latest first. Lines of one printed minute stand in the order they were written, so a crop does not end before its last harvest. */
export const latestFirst = (a: Pick<LogRow, "at" | "wrote">, b: Pick<LogRow, "at" | "wrote">) => minute(b.at) - minute(a.at) || Date.parse(b.wrote || b.at) - Date.parse(a.wrote || a.at);

/* ---------------------------------------------------------------- crops */
type CropEvent = NonNullable<CropCycle["events"]>[number];
/** One line of a crop's own record. `event` is null for the planting, which is only a date on the cycle. */
export type CropRecord = { id: string; at: string; wrote?: string; dateOnly: boolean; cycle: CropCycle; event: CropEvent | null; what: string; result: string; /** A later entry corrected this one. */ corrected: boolean };

const bedLabel = (bedId: string) => { const n = bedId.match(/^bed-0*(\d+)$/)?.[1]; return n ? `${n}번 베드` : bedId; };
/** "2번 베드 1단", "Bed 2, tier 1". */
export const spotOf = (c: Pick<CropCycle, "bed_id" | "tier">, label = bedLabel(c.bed_id)) => L(`${label} ${c.tier}단`, `${place(label)}, tier ${c.tier}`);

export const plants = (n: number) => L(`${n}포기`, `${n} ${n === 1 ? "plant" : "plants"}`);
const reasonWord = (reason: string | undefined) => ({ discarded: L("폐기", "discarded"), dead: L("고사", "died"), stopped: L("재배 중단", "stopped") } as Record<string, string>)[reason ?? ""] ?? null;

/** What an event changed, in its own units: "0.45 kg, 3포기", "65%", "폐기, 7포기". */
function eventResult(e: CropEvent): string {
  const kind = e.effective_kind ?? e.kind;
  if (kind === "observation") return typeof e.growth_percent === "number" ? `${e.growth_percent}%` : "-";
  const removed = e.removed_count ? plants(e.removed_count) : null;
  if (kind === "closure") return [reasonWord(e.reason), removed].filter(Boolean).join(", ") || L("끝남", "ended");
  return [typeof e.weight_kg === "number" ? `${e.weight_kg} kg` : null, removed].filter(Boolean).join(", ") || "-";
}
function eventWord(e: CropEvent): string {
  const of = { harvest: L("수확", "Harvest"), observation: L("자람 정도", "Growth record"), closure: L("재배 종료", "Cycle ended") } as Record<string, string>;
  const word = of[e.effective_kind ?? e.kind] ?? L("재배 기록", "Crop record");
  return e.kind === "correction" ? L(`${word} 정정`, `${word} corrected`) : word;
}

/**
 * Every line of every crop's record: planting, harvests, growth checks,
 * corrections and the end of a cycle. A correction stands at the time it was
 * written, and the line it corrects stays and says so.
 */
export function cropRecords(cycles: readonly CropCycle[]): CropRecord[] {
  const out: CropRecord[] = [];
  for (const cycle of cycles) {
    if (cycle.planted_on) out.push({ id: `crop-${cycle.id}-planted`, at: `${cycle.planted_on.slice(0, 10)}T00:00:00+09:00`, dateOnly: true, cycle, event: null, what: L("정식", "Planted"), result: plants(cycle.initial_count), corrected: false });
    for (const event of cycle.events ?? []) {
      out.push({
        id: `crop-${event.id}`, at: (event.kind === "correction" && event.recorded_at) || event.occurred_at, wrote: event.recorded_at || undefined, dateOnly: false, cycle, event,
        what: eventWord(event), result: eventResult(event), corrected: (cycle.events ?? []).some((e) => e.corrects === event.id),
      });
    }
  }
  return out.filter((r) => Number.isFinite(Date.parse(r.at)));
}

/* ---------------------------------------------------------------- lines */
/** How many times a camera saw the same thing again after its first sighting. */
export const seenAgain = (e: Pick<PatrolEvent, "history">) => (e.history ?? []).filter((h) => /다시 보임/.test(h.label)).length;
/** Where a camera's record stands, in the words of the camera screen: a closed one says how it was closed. */
export function cameraState(e: Pick<PatrolEvent, "status" | "outcome">): { word: string; tone: Tone } {
  if (e.status === "reviewing") return { word: L("현장 확인 중", "Checking on site"), tone: "attention" };
  if (e.status !== "resolved") return { word: L("확인 전", "Not checked"), tone: "attention" };
  const how = { authorized: L("허가된 출입", "Authorized"), false_alarm: L("잘못 본 것", "Not real"), handled: L("조치 완료", "Handled") } as Record<string, string>;
  return { word: how[e.outcome ?? ""] ?? L("닫음", "Closed"), tone: "plain" };
}

function alertRow(i: Incident, zoneLabel: (id?: string | null) => string, now: number): LogRow {
  const n = i.alerts.filter((r) => r.open || !i.open).length, state = incidentState(i);
  return {
    id: `alert-${i.id}`, ids: i.alerts.map((r) => `alert-${r.occurrenceId}`), at: i.openedAt, kind: "alert", open: i.open, zoneId: i.zoneId,
    where: i.zoneId ? place(zoneLabel(i.zoneId)) : L("농장 전체", "Whole farm"), text: incidentName(i),
    note: i.open ? (n > 1 ? L(`이상 ${n}가지`, `${n} problems`) : undefined) : L(`${lasted(spanOf(i, now))} 동안`, `for ${lasted(spanOf(i, now))}`),
    result: state.word, tone: state.tone, find: i.alerts.flatMap((r) => [severityWord(r.severity), ruleText(r.rule)]).join(" "),
  };
}

export function logRows(input: { alerts: Alert[]; approvals: Approval[]; turns: AdvisorTurn[]; patrol: PatrolEvent[]; cases?: OperationCase[]; cycles?: CropCycle[] }, zoneLabel: (id?: string | null) => string, placeOf: (t: AdvisorTurn) => string | null, questionLabel: (q: string) => string, now = Date.now()): LogRow[] {
  const rows: LogRow[] = incidents(input.alerts, input.cases ?? []).map((i) => alertRow(i, zoneLabel, now));
  for (const p of input.approvals) {
    if (!p.createdAtIso) continue;
    const { word, tone } = changeResult(p);
    rows.push({
      id: `control-${p.id}`, at: p.createdAtIso, kind: "control", zoneId: p.zoneId, where: p.zoneId ? place(zoneLabel(p.zoneId)) : "-",
      text: changeText(p.target, askedValue(p), p.device), result: word, tone, by: draftedByAi(p) ? L("AI 제안", "AI proposal") : L("작업자 직접", "By hand"), ai: draftedByAi(p) || undefined,
    });
  }
  for (const r of cropRecords(input.cycles ?? [])) {
    rows.push({
      id: r.id, at: r.at, wrote: r.wrote, kind: "crop", dateOnly: r.dateOnly || undefined, bedId: r.cycle.bed_id, where: spotOf(r.cycle), text: r.what,
      note: r.corrected ? L("뒤에 정정됨", "corrected later") : term(r.cycle.cultivar || r.cycle.crop) || undefined, result: r.result, tone: "plain",
      find: [r.cycle.cultivar, r.cycle.crop].map((name) => term(name)).concat(r.event?.note ?? "").join(" "),
    });
  }
  for (const t of input.turns) {
    if (!t.recordedAt || !t.userMessage?.content) continue;
    const review = t.stateReview?.status, basis = answerBasis(t), sources = basisCount(basis), hand = handOf(t, basis.guides.length);
    const again = review === "stale" || review === "needs_confirmation";
    rows.push({
      id: `ai-${t.id}`, at: t.recordedAt, kind: "ai", bedId: t.queryContext?.bedId ?? null, zoneId: t.queryContext?.zoneScopeMode === "focused" ? t.queryContext.selectedZoneIds?.[0] ?? null : null,
      where: placeOf(t) ?? L("농장 전체", "Whole farm"), text: questionLabel(t.userMessage.content),
      result: t.status === "error" ? L("답 못 함", "No answer") : review === "updated" ? L("바뀐 부분 고침", "Parts revised") : again ? L("새 질문 필요", "Ask again") : sources ? L(`답변, 근거 ${sources}건`, `Answered, ${sources} ${sources === 1 ? "source" : "sources"}`) : L("답변", "Answered"),
      tone: t.status === "error" || again ? "attention" : "info", by: writtenBy(hand), ai: hand !== "server", find: t.userMessage.content,
    });
  }
  for (const e of input.patrol) {
    const again = seenAgain(e), { word, tone } = cameraState(e);
    rows.push({
      id: `camera-${e.id}`, at: e.created_at, kind: "camera", zoneId: e.zone_id, bedId: e.bed_id, where: e.zone_id ? place(zoneLabel(e.zone_id)) : "-", text: L(e.title, e.title_en || e.title),
      note: again ? L(`${again}번 다시 보임`, `seen again ${again} ${again === 1 ? "time" : "times"}`) : undefined,
      result: word, tone, by: L("AI 판독", "AI reading"), ai: true, find: eventText(e),
    });
  }
  return rows.filter((r) => Number.isFinite(Date.parse(r.at))).sort(latestFirst);
}

/* ------------------------------------------------ filters, days, a file */
/** A stretch of the farm's calendar, both days in it, as day keys. An end left open is null. */
export type LogSpan = { from: string | null; to: string | null };
export type LogFilter = { kind: LogKind | null; zoneId: string | null; words: string; days?: LogSpan | null };

const dayAsKey = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) ? day.replaceAll("-", ".") : null);
/** The farm's day so many days before today. Its clock never shifts, so a day is 24 hours. */
const daysAgo = (now: Date, n: number) => dayKey(new Date(now.valueOf() - n * 86_400_000).toISOString());

/**
 * The days an address asks for: "today", "yesterday", "7" or "30" for the last
 * so many, today among them, or two dates with "~" between, either of which may
 * be missing. Null is every day.
 */
export function spanOfDays(asked: string | undefined, now: Date = new Date()): LogSpan | null {
  if (asked === "today") return { from: daysAgo(now, 0), to: daysAgo(now, 0) };
  if (asked === "yesterday") return { from: daysAgo(now, 1), to: daysAgo(now, 1) };
  if (asked === "7" || asked === "30") return { from: daysAgo(now, Number(asked) - 1), to: daysAgo(now, 0) };
  if (!asked?.includes("~")) return null;
  const [from, to] = asked.split("~").map(dayAsKey);
  if (!from && !to) return null;
  // Two dates picked the wrong way round are still the days between them.
  return from && to && from > to ? { from: to, to: from } : { from, to };
}
export const isLogKind = (k: string | undefined): k is LogKind => (LOG_KINDS as string[]).includes(k ?? "");

/** The rows a filter leaves. A row of a bed counts for the bed's zone; a row of the whole farm counts for every zone. */
export function filterRows(rows: readonly LogRow[], f: LogFilter, zoneOfBed: (bedId: string) => string | null, kindWord: (k: LogKind) => string): LogRow[] {
  const words = f.words.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (f.kind && r.kind !== f.kind) return false;
    const zone = r.zoneId ?? (r.bedId ? zoneOfBed(r.bedId) : null);
    if (f.zoneId && zone && zone !== f.zoneId) return false;
    if (f.days) {
      const day = dayKey(r.at);
      if (f.days.to && day > f.days.to) return false;
      // An alert that has not cleared has stood on every day since it began.
      if (f.days.from && day < f.days.from && !r.open) return false;
    }
    if (!words.length) return true;
    const text = [kindWord(r.kind), r.where, r.text, r.note, r.result, r.by, dayKey(r.at), r.find].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export type LogDay = { key: string; text: string; near: string | null; rows: LogRow[] };
/** What stands open first and apart; the rest by the farm's calendar day, latest first. */
export function byDay(rows: readonly LogRow[], now: Date = new Date()): { open: LogRow[]; days: LogDay[] } {
  const open = rows.filter((r) => r.open), days = new Map<string, LogDay>();
  for (const r of rows) {
    if (r.open) continue;
    const key = dayKey(r.at);
    const day = days.get(key) ?? { key, ...dayHead(key, now), rows: [] };
    day.rows.push(r);
    days.set(key, day);
  }
  return { open: [...open].sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger") || Date.parse(a.at) - Date.parse(b.at)), days: [...days.values()] };
}

/** The row an address names, by its own id or by the id of any alert behind it. */
export const rowWith = (rows: readonly LogRow[], id: string | undefined) => (id ? rows.find((r) => r.id === id || r.ids?.includes(id)) ?? null : null);
