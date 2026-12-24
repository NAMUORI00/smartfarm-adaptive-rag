import type { CropCycle } from "../../farm-spatial";
import type { Actuator, Alert, Approval, CultivationStrategyThreshold, Metric, OperationCase } from "../../types";
import type { PatrolEvent } from "../../video-api";
import type { BriefItem } from "../ai-brief";
import type { WeatherForecast } from "../assist-api";
import { runningBySchedule } from "../ai-brief.ts";
import { cameraWorkDone, closedAt, dealtWith, workPlace, workText } from "../report-lines.ts";
import type { WorkStop } from "../report-lines";
import type { SinceItem } from "../since-summary";
import { josa, L, place, term } from "../i18n.ts";
import { metricPrecision } from "../sensor-links.ts";
import { deviceShortLabel } from "../stage-cues.ts";
import { shortStamp, stamp } from "../time-format.ts";
import { deviceStateText, placedWhat, sinceLine, urgencyWord, withoutPlace } from "./brief-lines.ts";
import { quietDetail, quietText } from "./camera-quiet.ts";
import type { QuietCamera } from "./camera-quiet";
import { outcomeWord, recordStatus, recordTitle } from "./camera-model.ts";
import { shortPeriod } from "./crop-rows.ts";
import { daysBetween, dayText } from "./day-count.ts";
import { holds } from "./day-marks.ts";
import type { DayMark } from "./day-marks";
import { leftManual, manualDays } from "./device-words.ts";
import { checkId, checksIn, doneText, foundText, sensorName } from "./field-check.ts";
import type { FieldCheck } from "./field-check";
import { byHarvest, harvestState } from "./harvest.ts";
import { incidentName, incidents, incidentState, openIncidents, stoppedBy } from "./incidents.ts";
import type { Incident } from "./incidents";
import { askedValue, changeResult, changeText, draftedByAi } from "./log-words.ts";
import { reading } from "./readings.ts";
import { ALL_READ, unreadList, unreadWord, worstOf } from "./record-state.ts";
import type { ReadState, RecordKind, RecordStates } from "./record-state";

/**
 * One shift as one record: what is still open, what was found at a doubted
 * sensor, what is left with the beds to harvest among it, what was done, what was changed and how it ended, what
 * stands on manual, what the cameras raised and which answers were rechecked.
 * The screen, the copied text and the printed sheet are all made from it, so
 * the three never tell different stories. A part whose records were not
 * received says so, and is never called empty.
 */
export type HandoverSource = {
  farmName?: string | null;
  zones: { id: string; label: string }[];
  beds: { id: string; label: string; zone_id: string }[];
  /** Null until the first readings arrive. */
  snapshot: {
    metrics: Metric[];
    alerts: Alert[];
    actuators: Pick<Actuator, "key" | "target" | "label" | "zoneId" | "mode" | "state" | "effectiveValue" | "reportedValue" | "capability" | "health" | "feedbackAt">[];
  } | null;
  connected: boolean;
  thresholds: CultivationStrategyThreshold[];
  cycles: Pick<CropCycle, "id" | "bed_id" | "tier" | "crop" | "cultivar" | "remaining_count" | "planned_harvest_from" | "planned_harvest_to" | "status" | "harvests">[];
  approvals: Pick<Approval, "id" | "createdAtIso" | "target" | "zoneId" | "device" | "requestedValue" | "status" | "executionStatus" | "origin" | "advisorRunId" | "verification">[];
  cases: OperationCase[];
  patrol: Pick<PatrolEvent, "id" | "check_id" | "title" | "title_en" | "status" | "outcome" | "created_at" | "history" | "zone_id" | "bed_id" | "synthetic">[];
  /** Cameras without a picture, or with one the AI could not read. Null when the list of cameras did not come. */
  quiet?: readonly QuietCamera[] | null;
  /** Today's work, exactly as the "오늘 작업" tab shows it. */
  stops: WorkStop[];
  /** What was ticked today, and the day before: a night shift hands over both sides of midnight. */
  done: readonly DayMark[];
  weather?: WeatherForecast | null;
  /** What people noted at doubted sensors, on this device. */
  checks?: readonly FieldCheck[];
};

export type HandoverRow = {
  /** The same from one handover to the next, so "새로" marks only what was not there. */
  id: string;
  /** When it happened. Rows that say how things stand have none. */
  at: string | null;
  /** How pressing it is, in a word, where that matters. */
  mark: string | null;
  text: string;
  detail: string;
  /** The word that closes the line: seen or not, what to do, how it ended, for how long. */
  state: string;
  tone: "danger" | "attention" | "ok" | "plain";
  example?: boolean;
};

export type HandoverSectionId = "alerts" | "checks" | "left" | "done" | "changes" | "manual" | "camera" | "answers";
export type HandoverSection = {
  id: HandoverSectionId;
  title: string;
  rows: HandoverRow[];
  /** The one fact worth reading before the rows are opened. */
  summary: string;
  /** Stands where "none" would while the records behind the part have not come: "받지 못함". Empty once they have. */
  unread: string;
  /** Which of the lists behind it are missing though it has rows from the others. */
  lacks: string;
};

const HOUR = 3600_000;
const between = (at: string | null | undefined, from: number, now: number): at is string => {
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) && t >= from && t <= now;
};
const newestFirst = (a: HandoverRow, b: HandoverRow) => Date.parse(b.at ?? "") - Date.parse(a.at ?? "");
const joined = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ");

const TITLES: Record<HandoverSectionId, [string, string]> = {
  alerts: ["풀리지 않은 경보", "Open alerts"],
  checks: ["현장 점검", "On-site checks"],
  left: ["남은 일", "Still to do"],
  done: ["끝낸 일", "Done"],
  changes: ["설비 변경과 결과", "Equipment changes"],
  manual: ["수동으로 둔 설비", "Equipment on manual"],
  camera: ["카메라 기록", "Camera records"],
  answers: ["값이 바뀌어 다시 확인한 AI 답변", "AI answers rechecked after readings changed"],
};

/** Since when a machine has stood on manual, by the farm's calendar: "30일째", or "오늘부터", "어제부터". */
export function manualText(d: Pick<Actuator, "mode" | "feedbackAt">, now = Date.now()): string {
  const days = manualDays(d, now);
  if (days === null) return L("시작 시각 없음", "Start unknown");
  return days === 0 ? L("오늘부터", "Since today") : days === 1 ? L("어제부터", "Since yesterday") : dayText(days);
}

type Range = { from: number; now: number };

const inZone = (source: Pick<HandoverSource, "zones">, zoneId: string | null | undefined, name: string): string => {
  const zone = zoneId ? place(zoneName(source, zoneId)) : "";
  return zone ? L(`${zone} ${name}`, `${zone}: ${name}`) : name;
};

/** Where an open alert stands. That it was seen carries its time; what still has to happen to it says more than that. */
function standsAt(i: Incident, now: number, handling: ReadState): string {
  // Who has seen it stands in the handling records: without them it cannot be called unseen.
  if (handling !== "ready" && !i.acknowledged) return handling === "failed" ? L("처리 기록 받지 못함", "Handling not received") : L("처리 기록 받는 중", "Loading its handling");
  const waits = i.alerts.some((r) => r.open && !!r.case && r.case.status !== "needs_action" && r.case.status !== "resolved");
  return i.acknowledged && i.acknowledgedAt && !waits ? L(`확인함 ${shortStamp(i.acknowledgedAt, new Date(now))}`, `Seen ${shortStamp(i.acknowledgedAt, new Date(now))}`) : incidentState(i).word;
}

/** What cannot be changed from the console while an alert stands, and what goes on by itself: the next shift has to know both from the paper alone. */
function heldText(source: HandoverSource, i: Incident, now: number): string {
  const held = source.snapshot && source.connected ? stoppedBy(i, source.snapshot, true, now) : null;
  if (!held || !source.snapshot) return "";
  const n = held.devices.length, runs = runningBySchedule(source.snapshot.actuators, i.zoneId ?? "zone-a", i.metric).map((d) => deviceShortLabel(d.target, d.label));
  const names = L(runs.map((name, at) => (at < runs.length - 1 ? `${name}${josa(name, "과", "와")} ` : `${name}${josa(name, "은", "는")}`)).join(""), runs.map((name) => name.toLowerCase()).join(" and "));
  return joined(
    n > 0 && L(`설비 조작 ${n}대 보류`, `changes to ${n} ${n === 1 ? "device" : "devices"} on hold`),
    runs.length > 0 && L(`${names} 예약대로 가동 중`, `${names} still running on schedule`),
  );
}

/** Alerts of one fault are one row, as on the alarm desk, and how often it was detected stands beside it. */
function alertSection(source: HandoverSource, now: number, handling: ReadState): HandoverSection {
  return section("alerts", openIncidents(incidents(source.snapshot?.alerts ?? [], source.cases)).map((i): HandoverRow => {
    const tone = i.severity === "critical" ? "danger" : i.severity === "warning" ? "attention" : "info";
    // The briefing's own words for it, so one alert has one name on every tab.
    const known = source.stops.find((s) => i.alerts.some((a) => a.alertId === s.item.alertId))?.item;
    const times = i.alerts.filter((a) => a.open).length;
    return {
      id: `alert:${i.key}`, at: null, mark: urgencyWord(tone),
      text: known ? placedWhat(known, (id) => zoneName(source, id)) : inZone(source, i.zoneId, incidentName(i)),
      detail: joined(sinceLine(i.openedAt, now), times > 1 && L(`이상 ${times}가지`, `${times} problems`), heldText(source, i, now)),
      state: standsAt(i, now, handling), tone: i.acknowledged || tone === "info" ? "plain" : tone,
    };
  }));
}

/** What was found at a doubted sensor. A shift in which nobody noted anything has no such part. */
function checkSection(source: HandoverSource, { from, now }: Range): HandoverSection[] {
  const open = new Set(openIncidents(incidents(source.snapshot?.alerts ?? [], source.cases)).map(checkId));
  const rows = checksIn(source.checks ?? [], open, from, now).map((c): HandoverRow => ({
    // A check written on after the last handover is news to the next shift.
    id: `check:${c.id}:${c.at}`, at: c.at, mark: null, text: inZone(source, c.zoneId, sensorName(c.metric)),
    detail: foundText(c, source.snapshot?.metrics.find((m) => m.key === c.metric)?.unit ?? ""),
    state: doneText(c), tone: Object.values(c.parts).includes("bad") ? "attention" : "plain",
  }));
  return rows.length ? [section("checks", rows)] : [];
}

const zoneName = (source: Pick<HandoverSource, "zones">, id: string | null | undefined) => source.zones.find((z) => z.id === id)?.label ?? id ?? "";

/** The lists each part is made from. The alerts themselves come with the readings, and what stands on manual too. */
const MADE_FROM: Record<HandoverSectionId, readonly RecordKind[]> = {
  alerts: [], checks: [], left: ["crops", "camera"], done: ["cases", "crops", "camera"], changes: ["changes"], manual: [], camera: ["camera"], answers: ["answers"],
};

function section(id: HandoverSectionId, rows: HandoverRow[], summary = "", records: RecordStates = ALL_READ): HandoverSection {
  const from = MADE_FROM[id];
  return { id, title: L(...TITLES[id]), rows, summary, unread: unreadWord(worstOf(records, from)), lacks: rows.length ? unreadList(records, from) : "" };
}

/** Work reads as work: where and what to do first, what was found there behind it. An alert has said that in its own row. */
function stopRow(source: Pick<HandoverSource, "zones" | "beds">, prefix: "left" | "done", { id, item }: WorkStop, state: string, at: string | null = null): HandoverRow {
  return {
    id: `${prefix}:${id}`, at, mark: prefix === "left" && item.tone === "danger" ? urgencyWord("danger") : null,
    text: workText(source, item), detail: item.alertId ? "" : withoutPlace(item.what, workPlace(source, item)),
    state, tone: prefix === "done" ? "ok" : item.tone === "danger" ? "danger" : "plain", example: item.example,
  };
}

/** The briefing calls for a harvest from three days before its first date. */
const HARVEST_SOON = 3;

/**
 * What is left of today's list. A bed to harvest is a job with its dates
 * beside it, and it is handed over even when somebody put it away from their
 * own list for the day. Example cameras are not this farm's footage: they stay
 * with the camera records. What was ticked before midnight within the period is
 * done, though the new day's list begins empty.
 */
function leftSection(source: HandoverSource, { from, now }: Range, records: RecordStates): HandoverSection {
  const done = source.done.filter((m) => m.at === null || daysBetween(Date.parse(m.at), now) === 0 || between(m.at, from, now));
  // Ticked, cleared and open again, it is still to do: the tick was for the first time.
  const open = source.stops.filter((s) => !done.some((m) => holds(m, s.item)));
  const jobs = open.filter((s) => !s.item.example && s.item.go !== "harvest").map((s) => stopRow(source, "left", s, ""));
  const harvests = harvestRows(source, now, HARVEST_SOON)
    .filter((r) => !done.some((m) => r.id.startsWith(`${m.id}:`)))
    .map((r) => ({ ...r, id: `left:${r.id}`, text: L(`${r.text} 수확`, `Harvest ${r.text}`) }));
  const examples = open.filter((s) => s.item.example).length;
  return section("left", [...jobs, ...harvests], examples ? L(`예시 카메라 ${examples}건은 카메라 기록에`, `${examples} example camera ${examples === 1 ? "item" : "items"} below`) : "", records);
}

function doneSection(source: HandoverSource, { from, now }: Range, records: RecordStates): HandoverSection {
  const seen = cameraWorkDone(source.patrol, from, now), told = new Set(seen.map((e) => `camera-event:${e.id}`));
  // One ticked on both sides of midnight was done once, the last time.
  const marks = [...new Map(source.done.filter((m) => (m.at === null || between(m.at, from, now)) && !told.has(m.id)).map((m) => [m.id, m])).values()];
  const ticked = marks.flatMap((m): HandoverRow[] => {
    const stop = source.stops.find((s) => s.id === m.id), state = L("완료 표시", "Ticked");
    // What has left the briefing since is named as it was when it was ticked.
    return stop ? [stopRow(source, "done", stop, state, m.at)] : m.text ? [{ id: `done:${m.id}`, at: m.at, mark: null, text: m.text, detail: "", state, tone: "ok" }] : [];
  });
  const cameras = seen.map((e): HandoverRow => ({ ...cameraRow(source, e), id: `done:camera-event:${e.id}`, at: closedAt(e) }));
  const bedName = (id: string) => bedWord(source, id);
  const harvested = source.cycles.flatMap((c) => (c.harvests ?? []).filter((h) => between(h.harvested_at, from, now)).map((h): HandoverRow => ({
    id: `harvested:${c.id}:${h.harvested_at}`, at: h.harvested_at, mark: null,
    text: L(`${bedName(c.bed_id)} ${c.tier}단 수확 ${h.weight_kg} kg`, `${bedName(c.bed_id)}, tier ${c.tier}: ${h.weight_kg} kg harvested`), detail: "", state: L("기록함", "Recorded"), tone: "ok",
  })));
  const cleared = incidents(source.snapshot?.alerts ?? [], source.cases).filter((i) => !i.open && between(i.resolvedAt, from, now)).map((i): HandoverRow => ({
    id: `cleared:${i.id}`, at: i.resolvedAt, mark: null, text: inZone(source, i.zoneId, incidentName(i)), detail: "", state: L("경보 해소", "Alert cleared"), tone: "ok",
  }));
  return section("done", [...ticked.filter((r) => !r.at), ...[...ticked.filter((r) => r.at), ...harvested, ...cleared, ...cameras].sort(newestFirst)], "", records);
}

function changeSection(source: HandoverSource, { from, now }: Range, records: RecordStates): HandoverSection {
  const rows = source.approvals.filter((p) => between(p.createdAtIso, from, now)).map((p): HandoverRow => {
    const { word, tone } = changeResult(p);
    return {
      id: `change:${p.id}`, at: p.createdAtIso!, mark: null, text: inZone(source, p.zoneId, changeText(p.target, askedValue(p), p.device)),
      detail: draftedByAi(p) ? L("AI 제안", "AI proposal") : L("작업자 직접 요청", "requested by hand"), state: word, tone: tone === "info" ? "plain" : tone,
    };
  }).sort(newestFirst);
  const asks = rows.filter((r) => r.tone === "attention").length;
  return section("changes", rows, asks ? L(`결과 확인 필요 ${asks}건`, `${asks} to check`) : "", records);
}

function manualSection(source: HandoverSource, now: number): HandoverSection {
  const kept = (source.snapshot?.actuators ?? [])
    .filter(leftManual)
    .map((d) => ({ d, days: manualDays(d, now) }))
    // By the moment, not the day: of two changed on one day the earlier stands first.
    .sort((a, b) => (Date.parse(a.d.feedbackAt ?? "") || Infinity) - (Date.parse(b.d.feedbackAt ?? "") || Infinity));
  const rows = kept.map(({ d }): HandoverRow => ({ id: `manual:${d.key}`, at: null, mark: null, text: inZone(source, d.zoneId, deviceShortLabel(d.target, d.label)), detail: deviceStateText(d), state: manualText(d, now), tone: "plain" }));
  const longest = kept[0]?.days ?? null;
  return section("manual", rows, longest ? longest === 1 ? L("가장 오래된 것 어제부터", "longest since yesterday") : L(`가장 오래된 것 ${dayText(longest)}`, `longest for ${dayText(longest)}`) : "");
}

/** A bed's name. Without the layout its number still names it. */
function bedWord(source: Pick<HandoverSource, "beds">, id: string): string {
  const n = id.match(/^bed-0*(\d+)$/)?.[1];
  return place(source.beds.find((b) => b.id === id)?.label ?? (n ? `${n}번 베드` : id));
}

/** Growing beds inside their registered harvest dates or past them, the latest first. */
export function harvestRows(source: Pick<HandoverSource, "beds" | "cycles">, now: number, soonDays = 0): HandoverRow[] {
  return source.cycles
    .filter((c) => c.status === "growing")
    .map((c) => ({ c, s: harvestState(c, now) }))
    .filter(({ s }) => s.phase === "past" || s.phase === "now" || (s.phase === "before" && s.days <= soonDays))
    .sort((a, b) => byHarvest(a.s, b.s))
    .map(({ c, s }) => {
      const bed = bedWord(source, c.bed_id), crop = term(c.cultivar || c.crop), dates = shortPeriod(c.planned_harvest_from, c.planned_harvest_to, now);
      return {
        id: `harvest:${c.bed_id}:${c.tier}`, at: null, mark: null, text: L(`${bed} ${c.tier}단`, `${bed}, tier ${c.tier}`),
        detail: joined(L(`${crop} ${c.remaining_count}포기`, `${crop}, ${c.remaining_count} ${c.remaining_count === 1 ? "plant" : "plants"}`), L(`예정 ${dates}`, `planned ${dates}`)),
        state: s.phase === "past" ? L(`${s.days}일 지남`, `${s.days} ${s.days === 1 ? "day" : "days"} late`)
          : s.phase === "before" ? L(`${s.days}일 뒤`, `In ${s.days} ${s.days === 1 ? "day" : "days"}`)
          : s.days === 0 ? L("오늘까지", "Ends today") : L(`${s.days}일 남음`, `${s.days} ${s.days === 1 ? "day" : "days"} left`),
        tone: s.phase === "past" ? "attention" : "plain",
      };
    });
}

function cameraRow(source: HandoverSource, e: HandoverSource["patrol"][number]): HandoverRow {
  const where = e.bed_id && source.beds.some((b) => b.id === e.bed_id) ? bedWord(source, e.bed_id) : e.zone_id ? place(zoneName(source, e.zone_id)) : "";
  const title = recordTitle(e);
  return {
    id: `camera:${e.id}`, at: e.created_at, mark: null, text: where ? L(`${where} ${title}`, `${where}: ${title}`) : title, detail: "",
    state: e.status === "resolved" ? outcomeWord(e.outcome) : recordStatus(e.status), tone: e.status === "resolved" ? "ok" : "plain", example: !!e.synthetic,
  };
}

/** Records still waiting for a person, whenever they were raised, and the ones closed in the period without work. What was dealt with stands with the work done. */
function cameraSection(source: HandoverSource, { from, now }: Range, records: RecordStates): HandoverSection {
  const kept = source.patrol.filter((e) => e.status !== "resolved" || (!dealtWith(e) && between(closedAt(e), from, now)));
  // A camera that sends nothing leaves no record, and "none" would hide it.
  const quiet = source.quiet === null ? [{ id: "camera:unknown", at: null, mark: null, text: L("카메라 상태", "Camera status"), detail: "", state: unreadWord("failed"), tone: "attention" } satisfies HandoverRow]
    : source.quiet?.length ? [{ id: `camera:quiet:${source.quiet.map((c) => c.id).sort().join("+")}`, at: null, mark: null, text: quietText(source.quiet), detail: quietDetail(source.quiet, now), state: L("확인 필요", "To check"), tone: "attention", example: source.quiet.every((c) => c.example) } satisfies HandoverRow] : [];
  const rows: HandoverRow[] = [...quiet, ...kept.map((e) => cameraRow(source, e)).sort(newestFirst)];
  const examples = rows.filter((r) => r.example).length;
  return section("camera", rows, !examples ? "" : examples === rows.length ? L("모두 예시 카메라", "all from example cameras") : L(`예시 카메라 ${examples}건`, `${examples} from example cameras`), records);
}

const sinceRows = (since: readonly SinceItem[], kind: SinceItem["kind"], prefix: string): HandoverRow[] =>
  since.filter((s) => s.kind === kind).map((s) => ({ id: `${prefix}:${s.at}:${s.text}`, at: s.at, mark: null, text: s.text, detail: "", state: "", tone: "plain" }));

/**
 * The record in its fixed order. Without `source` it is made from what the
 * briefing already holds, and says only the parts that can be known from it.
 * `records` says which of the farm's lists have come.
 */
export function handoverSections(source: HandoverSource | null, since: readonly SinceItem[], brief: readonly BriefItem[], range: Range, records: RecordStates = ALL_READ): HandoverSection[] {
  const answers = section("answers", sinceRows(since, "recheck", "answer"), "", records);
  if (source) {
    return [
      ...(source.snapshot ? [alertSection(source, range.now, records.cases)] : []), ...checkSection(source, range),
      leftSection(source, range, records), doneSection(source, range, records), changeSection(source, range, records),
      ...(source.snapshot ? [manualSection(source, range.now)] : []),
      cameraSection(source, range, records), answers,
    ];
  }
  const row = (i: BriefItem, id: string, state: string): HandoverRow => ({ id: `${id}:${i.id}`, at: null, mark: i.tone === "danger" ? urgencyWord(i.tone) : null, text: i.what, detail: i.alertId ? sinceLine(i.since, range.now) ?? "" : "", state, tone: i.tone === "danger" && !i.acknowledgedAt ? "danger" : "plain" });
  const items = brief.filter((i) => !i.example);
  return [
    section("alerts", items.filter((i) => i.alertId).map((i) => row(i, "alert", i.acknowledgedAt ? L(`확인함 ${shortStamp(i.acknowledgedAt, new Date(range.now))}`, `Seen ${shortStamp(i.acknowledgedAt, new Date(range.now))}`) : L("미확인", "Not seen")))),
    section("left", items.filter((i) => !i.alertId && (i.tone !== "info" || i.go === "harvest")).map((i) => row(i, "left", i.todo)), "", records),
    section("changes", sinceRows(since, "control", "change"), "", records),
    section("camera", sinceRows(since, "camera", "camera"), "", records),
    answers,
  ];
}

/* ------------------------------------------------------ the zone table */

export type ZoneTable = { columns: { key: string; label: string; unit: string; range: string }[]; rows: { zone: string; cells: { text: string; note: string }[] }[] };

/** Each zone's readings as they stand, with the farm's range under them. A doubted sensor's value is not written down as a value. */
export function zoneTable(source: Pick<HandoverSource, "zones" | "snapshot" | "thresholds" | "connected">, keys: readonly string[]): ZoneTable {
  const metrics = source.snapshot?.metrics ?? [], alerts = (source.snapshot?.alerts ?? []) as Alert[];
  const columns = keys.flatMap((key) => {
    const m = metrics.find((x) => x.key === key);
    if (!m) return [];
    const t = source.thresholds.find((x) => x.metric === key);
    return [{ key, label: term(m.label), unit: m.unit, range: t && t.lower !== null && t.upper !== null ? L(`${t.lower}~${t.upper}`, `${t.lower} to ${t.upper}`) : "" }];
  });
  const rows = source.zones.map((z) => ({
    zone: place(z.label),
    cells: columns.map(({ key }) => {
      const m = metrics.find((x) => x.key === key && x.zoneId === z.id);
      if (!m) return { text: "-", note: "" };
      const r = reading(m, source.thresholds, alerts, source.connected);
      if (r.state === "suspect") return { text: L("센서 확인", "Check sensor"), note: "" };
      const text = Number.isFinite(r.value) ? r.value.toFixed(metricPrecision(key)) : "-";
      return { text, note: r.state === "low" ? L("낮음", "low") : r.state === "high" ? L("높음", "high") : "" };
    }),
  }));
  return { columns, rows };
}

/* ------------------------------------------------------- copy and paper */

/** "12.22 02:05~14:05" */
export function periodText({ from, now }: Range): string {
  const a = stamp(new Date(from).toISOString()), b = stamp(new Date(now).toISOString());
  return `${a}${L("~", " to ")}${a.slice(0, 10) === b.slice(0, 10) ? b.slice(11) : b.slice(5)}`;
}

/** What has to be said of the record when the farm's readings are missing or old. Empty while they arrive. */
export function readingsNote(source: Pick<HandoverSource, "snapshot" | "connected"> | null, observedAt: string | null, now = Date.now()): string {
  if (!source) return "";
  if (!source.snapshot) return L("농장 값을 받지 못해 경보와 수동 설비는 빠져 있습니다.", "No farm data was received, so alerts and devices on manual are not in this record.");
  const at = shortStamp(observedAt, new Date(now));
  return source.connected ? "" : L(`수신 끊김, ${at} 값`, `Disconnected, values from ${at}`);
}

/** The record as plain text, for a message or a logbook. */
export function handoverText(sections: readonly HandoverSection[], head: { farmName?: string | null; range: Range; memo?: string; /** What the record was made without. */ missing?: string; note?: string }): string {
  const lines = [joined(L("교대 인수인계", "Shift handover"), head.farmName && term(head.farmName)), periodText(head.range), ...[head.missing, head.note].filter((l): l is string => !!l), ""];
  for (const s of sections) {
    lines.push(`${s.title}: ${joined(countText(s.id, s.rows.length, s.unread), s.lacks)}`);
    for (const r of s.rows) {
      const front = joined(r.at && shortStamp(r.at, new Date(head.range.now)), r.mark);
      lines.push(`- ${front ? `${front}, ` : ""}${r.text}${r.example ? L(" (예시)", " (example)") : ""}${r.detail ? `, ${r.detail}` : ""}${r.state ? `: ${r.state}` : ""}`);
    }
  }
  if (head.memo?.trim()) lines.push("", L("메모", "Note"), head.memo.trim());
  return lines.join("\n");
}

/**
 * The note after a key was pressed. It is kept at every stroke, so what stands
 * there is what is shown, unless another window wrote on it a moment ago: then
 * that stays, and what was typed here goes after it.
 */
export function noteTyped(shown: string, typed: string, kept: string): string {
  if (kept === shown) return typed;
  return typed.startsWith(shown) ? kept + typed.slice(shown.length) : [kept, typed].filter(Boolean).join("\n");
}

/** Printed lines a text takes, counting a Hangul letter as one place and a Latin one as a little over half. */
export function printedLines(text: string, places: number): number {
  return text.split("\n").reduce((sum, line) => {
    const width = [...line].reduce((n, ch) => n + (/[ㄱ-힝]/.test(ch) ? 1 : 0.56), 0);
    return sum + Math.max(1, Math.ceil(width / places));
  }, 0);
}

/** The note as the sheet prints it. Many short lines run on with a stroke for each break, so a list of twenty still leaves the page to the records. */
export function noteOnPaper(memo: string, places: number, most: number): string {
  const text = memo.trim();
  return printedLines(text, places) > most ? text.replace(/\s*\n\s*/g, " / ") : text;
}

/**
 * How many lines of each part one sheet can hold. The longest part gives way
 * first and none falls below its own least, so a long camera list never pushes
 * an open alert off the page. A shortened part spends one more line on saying
 * how many rows were left out, so the first cut takes two rows or none.
 * `heads` is what a part's name takes beside its rows.
 */
export function fitLines(lines: readonly number[], budget: number, heads: readonly number[] = [], leasts: readonly number[] = []): number[] {
  const shown = [...lines];
  const cost = () => shown.reduce((sum, n, i) => sum + Math.max(1, heads[i] ?? 1, n + (n < lines[i] ? 1 : 0)), 0);
  while (cost() > budget) {
    const less = shown.map((n, i) => n - (n === lines[i] ? 2 : 1));
    let at = -1;
    shown.forEach((n, i) => { if (less[i] >= (leasts[i] ?? 1) && (at < 0 || n > shown[at])) at = i; });
    if (at < 0) break;
    shown[at] = less[at];
  }
  return shown;
}

/** How many rows go into so many lines, when some run over one. A part always keeps its first. */
export function rowsWithin(sizes: readonly number[], lines: number): number {
  let used = 0;
  const cut = sizes.findIndex((n) => (used += n) > lines);
  return cut < 0 ? sizes.length : Math.max(1, cut);
}

/* -------------------------------------------------- the last handover */

export type HandoverMemo = { at: string; ids: string[] };

/** What was handed over last on this device. Lists saved before the rows had ids keep only their time. */
export function readHandover(raw: string | null): HandoverMemo | null {
  try {
    const saved = JSON.parse(raw ?? "null") as { at?: unknown; ids?: unknown } | null;
    if (!saved || typeof saved.at !== "string" || !Number.isFinite(Date.parse(saved.at))) return null;
    return { at: saved.at, ids: Array.isArray(saved.ids) ? saved.ids.filter((id): id is string => typeof id === "string") : [] };
  } catch { return null; }
}

/** Rows that were not in the last handover; none are marked when that list is unknown. */
export function newRows(sections: readonly HandoverSection[], previous: HandoverMemo | null): Set<string> {
  if (!previous?.ids.length) return new Set();
  return new Set(sections.flatMap((s) => s.rows.map((r) => r.id)).filter((id) => !previous.ids.includes(id)));
}

export const hoursRange = (hours: number, now = Date.now()): Range => ({ from: now - hours * HOUR, now });

/** What stands beside a part's name: how many, in the counter that fits, or none, once that is known. */
export function countText(id: HandoverSectionId, count: number, unread = ""): string {
  if (!count) return unread || L("없음", "none");
  return L(`${count}${id === "manual" ? "대" : "건"}`, `${count}`);
}
