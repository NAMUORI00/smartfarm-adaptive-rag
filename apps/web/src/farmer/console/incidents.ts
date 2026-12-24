import type { Actuator, Alert, Metric, OperationCase, OperationCaseAction } from "../../types";
import { controlHold, sensorAlertPause } from "../control-gate.ts";
import { L, term } from "../i18n.ts";
import { relatedDeviceTargets } from "../sensor-links.ts";
import { deviceShortLabel } from "../stage-cues.ts";
import { shortStamp } from "../time-format.ts";
import { shortAlertTitle } from "../todo-engine.ts";
import { daysBetween } from "./day-count.ts";
import { capital, changeText, lasted } from "./log-words.ts";
import type { Tone } from "./log-words";

/**
 * Alerts as incidents. One broken sensor sets off several of the farm's rules
 * within seconds; read one by one they look like several problems. Here the
 * alerts of one zone, one reading and one kind whose open times overlap are
 * one incident: its grade is the highest among them, it began with the
 * earliest, and it is over when the last of them clears.
 *
 * Everything below is read from the farm's own records. Two things that
 * happened one after the other are said in that order and never as cause and
 * effect.
 */

/** Which of the farm's rules raised the alert. */
export type AlertRule = "range" | "gap" | "missing" | "quality" | "high" | "low" | "noflow";

/** One alert, whether it still stands or has cleared. */
export type AlertRecord = {
  occurrenceId: string;
  alertId: string;
  zoneId: string | null;
  metric: string | null;
  kind: Alert["kind"];
  rule: AlertRule | null;
  severity: Alert["severity"];
  /** The backend's sentence, or its title when it sent no sentence. */
  text: string;
  openedAt: string;
  resolvedAt: string | null;
  open: boolean;
  /** Someone marked it as seen. The time is null when only the mark arrived. */
  acknowledged: boolean;
  acknowledgedAt: string | null;
  /** The live alert, when it still stands. */
  alert: Alert | null;
  case: OperationCase | null;
};

export type Incident = {
  /** The leading alert's occurrence. Any member's occurrence finds the incident (see `incidentWith`). */
  id: string;
  key: string;
  zoneId: string | null;
  metric: string | null;
  kind: Alert["kind"];
  severity: Alert["severity"];
  open: boolean;
  openedAt: string;
  resolvedAt: string | null;
  /** Every alert that counts for the grade has been seen. */
  acknowledged: boolean;
  acknowledgedAt: string | null;
  /** The most severe alert, still open ones first: it names the incident. */
  lead: AlertRecord;
  /** Still open first, then most severe, then the most telling. */
  alerts: AlertRecord[];
  /** Changes made while handling it, earliest first. */
  actions: OperationCaseAction[];
};

const RANK = { critical: 3, warning: 2, info: 1 } as const;
/** Of two alerts of one grade, the one that says more about the sensor names the incident. */
const TELLS: (AlertRule | null)[] = ["range", "gap", "missing", "noflow", "high", "low", "quality", null];

/** The reading and the kind of rule written into an alert's id: "farm:zone-b:root_zone_temperature_c:threshold:high". */
export function readAlertId(alertId: string): { metric: string | null; kind: Alert["kind"]; rule: "sensor-health" | "data-quality" | "high" | "low" | "flow" | null } {
  const parts = alertId.toLowerCase().split(":");
  const flow = parts.includes("irrigation-flow");
  const metric = flow ? "irrigation_flow_l_min" : parts.find((p) => Object.hasOwn(METRICS, p)) ?? null;
  const last = parts[parts.length - 1];
  const rule = last === "sensor-health" || last === "data-quality" ? last : flow ? "flow" : parts.includes("threshold") && (last === "high" || last === "low") ? last : null;
  return { metric, rule, kind: rule === "sensor-health" || rule === "data-quality" ? "sensor_health" : /fault|equipment/.test(alertId) ? "equipment_fault" : "crop_risk" };
}

/** The readings alerts are written about, by the names the rest of the console prints. */
const METRICS: Record<string, readonly [string, string]> = {
  air_temperature_c: ["재배실 온도", "Room temperature"], relative_humidity_pct: ["상대 습도", "Relative humidity"],
  root_zone_temperature_c: ["근권 온도", "Root-zone temperature"], substrate_temperature_c: ["배지 온도", "Substrate temperature"],
  substrate_moisture_pct: ["배지 수분지수", "Substrate moisture index"], irrigation_flow_l_min: ["관수 유량", "Irrigation flow"], irrigation_pressure_bar: ["관수 압력", "Irrigation pressure"],
  supply_ec_ds_m: ["공급 EC", "Supply EC"], drain_ec_ds_m: ["배액 EC", "Drain EC"], supply_ph: ["공급 pH", "Supply pH"], drain_ph: ["배액 pH", "Drain pH"],
  tank_level_pct: ["양액 탱크", "Nutrient tank"], pump_current_a: ["관수 펌프 전류", "Irrigation pump current"], ppfd_umol_m2_s: ["광량", "Light"], solar_w_m2: ["일사량", "Solar radiation"],
  co2_ppm: ["CO₂", "CO₂"], outside_wind_speed_m_s: ["바깥 풍속", "Outside wind"], rain_detected: ["강우 감지", "Rain sensor"],
};
export const metricName = (key: string | null | undefined): string | null => (key && METRICS[key] ? L(...METRICS[key]) : null);

function ruleOf(alertId: string, text: string, severity: Alert["severity"]): AlertRule | null {
  switch (readAlertId(alertId).rule) {
    case "sensor-health": return /차이/.test(text) ? "gap" : /허용 범위/.test(text) || severity === "critical" ? "range" : "gap";
    case "data-quality": return /수신되지/.test(text) || (severity === "critical" && !/품질/.test(text)) ? "missing" : "quality";
    case "high": return "high";
    case "low": return "low";
    case "flow": return /유량이 없/.test(text) ? "noflow" : "low";
    default: return null;
  }
}

/** What the rule found, as the end of a name: "나오기 어려운 값", "높음". */
export function ruleText(rule: AlertRule | null): string {
  switch (rule) {
    case "range": return L("나오기 어려운 값", "outside the possible range");
    case "gap": return L("근권 온도와 차이 큼", "far from the root-zone temperature");
    case "missing": return L("값 수신 없음", "no readings");
    case "quality": return L("값의 품질 낮음", "low data quality");
    case "high": return L("높음", "high");
    case "low": return L("낮음", "low");
    case "noflow": return L("없음", "none");
    default: return "";
  }
}

/** "재배실 온도 센서: 나오기 어려운 값", "근권 온도 높음": the thing and what is wrong with it, so two alerts never read the same. */
export function alertName(r: Pick<AlertRecord, "metric" | "kind" | "rule" | "text"> & { alert?: Pick<Alert, "title"> | null }): string {
  const name = metricName(r.metric), rule = ruleText(r.rule);
  if (name && rule) return r.kind === "sensor_health" ? L(`${name} 센서: ${rule}`, `${name} sensor: ${rule}`) : `${name} ${rule}`;
  return term(shortAlertTitle(r.alert?.title ?? r.text)).replace(/recipe/g, L("재배 기준", "recipe"));
}
export const incidentName = (i: Pick<Incident, "lead">) => alertName(i.lead);
/** Several at once in one line: the first by name, the rest by count. */
export const incidentsText = (list: readonly Pick<Incident, "lead">[]): string =>
  !list[0] ? "" : `${incidentName(list[0])}${list.length > 1 ? L(` 외 ${list.length - 1}건`, ` and ${list.length - 1} more`) : ""}`;
/** The alert an incident began with. Its occurrence stays the same while others join and the lead changes. */
export const firstAlert = (i: Pick<Incident, "alerts">) => i.alerts.reduce((first, r) => (at(r.openedAt) < at(first.openedAt) ? r : first));

/** The grades of the briefing, in its own words: the same alert must not read two ways side by side. */
export const severityWord = (s: Alert["severity"]) => (s === "critical" ? L("긴급", "Urgent") : s === "warning" ? L("주의", "Caution") : L("참고", "Note"));

function fromCase(c: OperationCase): AlertRecord {
  const id = readAlertId(c.alertId);
  return {
    occurrenceId: c.occurrenceId || c.id, alertId: c.alertId, zoneId: c.zoneId, metric: id.metric, kind: id.kind, rule: ruleOf(c.alertId, c.title, c.severity), severity: c.severity,
    text: c.title, openedAt: c.openedAt, resolvedAt: c.status === "resolved" ? c.resolvedAt ?? c.lastObservedAt : null, open: c.status !== "resolved",
    acknowledged: !!c.acknowledgedAt, acknowledgedAt: c.acknowledgedAt, alert: null, case: c,
  };
}

/**
 * Live alerts and handling records as one list, matched by occurrence. The
 * live reading is asked every two seconds and the records every five, so an
 * alert that still stands counts as open even while its record says cleared.
 */
export function alertRecords(alerts: readonly Alert[], cases: readonly OperationCase[]): AlertRecord[] {
  const out = new Map<string, AlertRecord>();
  for (const c of cases) if (Number.isFinite(Date.parse(c.openedAt))) out.set(c.occurrenceId || c.id, fromCase(c));
  for (const a of alerts) {
    const known = out.get(a.occurrenceId || a.id);
    const openedAt = a.occurredAt ?? known?.openedAt;
    if (!openedAt || !Number.isFinite(Date.parse(openedAt))) continue;
    const text = a.detail || a.title, open = a.status !== "resolved";
    out.set(a.occurrenceId || a.id, {
      occurrenceId: a.occurrenceId || a.id, alertId: a.id, zoneId: a.zoneId, metric: readAlertId(a.id).metric, kind: a.kind, rule: ruleOf(a.id, text, a.severity), severity: a.severity,
      text, openedAt, resolvedAt: open ? null : known?.resolvedAt ?? null, open,
      acknowledged: !!known?.acknowledgedAt || a.status === "acknowledged", acknowledgedAt: known?.acknowledgedAt ?? null, alert: a, case: known?.case ?? null,
    });
  }
  // An alert is open once at a time. When it opens again the readings and the records say so one after the other, and for that
  // moment it stands open under both: the earlier is over. Taken for one the later joined, the new one would never be told.
  const newest = new Map<string, AlertRecord>(), key = (r: AlertRecord) => `${r.alertId}|${r.zoneId ?? ""}`;
  for (const r of out.values()) {
    const known = newest.get(key(r));
    if (r.open && (!known || at(r.openedAt) > at(known.openedAt))) newest.set(key(r), r);
  }
  for (const [id, r] of out) {
    const next = newest.get(key(r));
    if (!r.open || !next || next === r || at(r.openedAt) === at(next.openedAt)) continue;
    const seen = r.resolvedAt ?? r.case?.resolvedAt ?? r.case?.lastObservedAt ?? r.openedAt;
    out.set(id, { ...r, open: false, resolvedAt: at(seen) < at(next.openedAt) ? seen : new Date(at(next.openedAt) - 1).toISOString() });
  }
  return [...out.values()];
}

const at = (iso: string | null) => (iso ? Date.parse(iso) : Infinity);
const latest = (list: (string | null)[]) => list.filter((t): t is string => !!t).sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

function incidentOf(key: string, members: AlertRecord[]): Incident {
  const open = members.some((r) => r.open);
  const alerts = [...members].sort((a, b) => Number(b.open) - Number(a.open) || RANK[b.severity] - RANK[a.severity] || TELLS.indexOf(a.rule) - TELLS.indexOf(b.rule) || at(a.openedAt) - at(b.openedAt));
  const lead = alerts[0], counted = open ? alerts.filter((r) => r.open) : alerts;
  const acknowledged = counted.every((r) => r.acknowledged);
  const actions = new Map(members.flatMap((r) => r.case?.actions ?? []).map((a) => [a.proposalId, a]));
  return {
    id: lead.occurrenceId, key, zoneId: lead.zoneId, metric: lead.metric, kind: lead.kind, severity: lead.severity, open,
    openedAt: members.reduce((first, r) => (at(r.openedAt) < at(first) ? r.openedAt : first), members[0].openedAt),
    resolvedAt: open ? null : latest(members.map((r) => r.resolvedAt)),
    acknowledged, acknowledgedAt: acknowledged ? latest(counted.map((r) => r.acknowledgedAt)) : null,
    lead, alerts, actions: [...actions.values()].sort((a, b) => at(a.createdAt) - at(b.createdAt)),
  };
}

/** Alerts of the same zone, reading and kind whose open times overlap, as one incident each; latest first. */
export function groupIncidents(records: readonly AlertRecord[]): Incident[] {
  const byKey = new Map<string, AlertRecord[]>();
  for (const r of records) {
    // An alert whose reading is not known is only ever grouped with itself.
    const key = `${r.zoneId ?? ""}|${r.metric ?? r.alertId}|${r.kind}`;
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  const out: Incident[] = [];
  for (const [key, list] of byKey) {
    let group: AlertRecord[] = [], end = -Infinity;
    for (const r of [...list].sort((a, b) => at(a.openedAt) - at(b.openedAt))) {
      if (group.length && at(r.openedAt) > end) { out.push(incidentOf(key, group)); group = []; end = -Infinity; }
      group.push(r);
      end = Math.max(end, r.open ? Infinity : at(r.resolvedAt ?? r.openedAt));
    }
    if (group.length) out.push(incidentOf(key, group));
  }
  return out.sort((a, b) => at(b.openedAt) - at(a.openedAt));
}

export const incidents = (alerts: readonly Alert[], cases: readonly OperationCase[]) => groupIncidents(alertRecords(alerts, cases));

/** Open incidents, most severe first, the oldest of a grade before the newer ones. */
export const openIncidents = (all: readonly Incident[]) => all.filter((i) => i.open).sort((a, b) => RANK[b.severity] - RANK[a.severity] || at(a.openedAt) - at(b.openedAt));

/** The incident an occurrence belongs to, whichever of its alerts was named. */
export const incidentWith = (all: readonly Incident[], occurrenceId: string) => all.find((i) => i.alerts.some((r) => r.occurrenceId === occurrenceId)) ?? null;

/** "1건, 이상 2가지": alerts of one fault count once, and how many things are wrong with it is said beside it. */
export function countText(list: readonly Incident[]): string {
  const alerts = list.reduce((n, i) => n + i.alerts.filter((r) => r.open || !i.open).length, 0);
  return alerts > list.length ? L(`${list.length}건, 이상 ${alerts}가지`, `${list.length} ${list.length === 1 ? "alert" : "alerts"}, ${alerts} problems`) : L(`${list.length}건`, `${list.length}`);
}

/** Every other incident of the same sensor, whatever kind of alert it was, latest first. */
export const sameSensor = (of: Incident, all: readonly Incident[]) => (of.metric ? all.filter((i) => i.id !== of.id && i.zoneId === of.zoneId && i.metric === of.metric) : []);

/** Where an incident stands, in a word or two. An open one keeps its grade's colour whatever has been done about it: seen is not solved. */
export function incidentState(i: Incident): { word: string; tone: Tone } {
  if (!i.open) return { word: L("해소", "Cleared"), tone: "ok" };
  const tone: Tone = i.severity === "critical" ? "danger" : i.severity === "warning" ? "attention" : "info";
  const stands = (status: OperationCase["status"]) => i.alerts.some((r) => r.open && r.case?.status === status);
  if (stands("handoff")) return { word: L("현장 점검 필요", "Check on site"), tone };
  if (stands("awaiting_approval")) return { word: L("허용 대기", "Awaiting approval"), tone };
  if (stands("monitoring")) return { word: L("회복 지켜보는 중", "Watching recovery"), tone };
  return { word: i.acknowledged ? L("확인함", "Seen") : L("미확인", "Not seen"), tone };
}

/** How long an open incident has stood, in its largest unit: "11일째", "5시간째". */
export function ageText(i: Pick<Incident, "openedAt" | "resolvedAt">, now = Date.now()): string {
  const ms = spanOf(i, now), from = Date.parse(i.openedAt), days = ms >= 86_400_000 ? daysBetween(from, from + ms) : 0, hours = Math.floor(ms / 3_600_000), minutes = Math.floor(ms / 60_000);
  return days ? L(`${days}일째`, `${days} ${days === 1 ? "day" : "days"}`) : hours ? L(`${hours}시간째`, `${hours} h`) : minutes ? L(`${minutes}분째`, `${minutes} min`) : L("방금", "just now");
}

/** "12.11 01:06부터, 11일째" while it stands; "12.05 02:38부터 5일 22시간" once it is over. */
export function sinceText(i: Pick<Incident, "openedAt" | "resolvedAt" | "open">, now = Date.now()): string {
  const from = shortStamp(i.openedAt, new Date(now));
  if (!i.open) return L(`${from}부터 ${lasted(spanOf(i, now))}`, `${from}, for ${lasted(spanOf(i, now))}`);
  return spanOf(i, now) < 60_000 ? L(`${from}, ${ageText(i, now)}`, `${from}, ${ageText(i, now)}`) : L(`${from}부터, ${ageText(i, now)}`, `Since ${from}, ${ageText(i, now)}`);
}

/** How long an incident stood, or has stood so far. */
export const spanOf = (i: Pick<Incident, "openedAt" | "resolvedAt">, now = Date.now()) => Math.max(0, (i.resolvedAt ? Date.parse(i.resolvedAt) : now) - Date.parse(i.openedAt));

const ran = (a: OperationCaseAction) => (a.executedAt && a.status === "approved" ? a.executedAt : null);
/** The last change that ran while an incident was being handled. */
export const lastAction = (i: Pick<Incident, "actions">) => i.actions.filter(ran).sort((a, b) => at(ran(b)) - at(ran(a)))[0] ?? null;

/** The same alert before this one: when it cleared, how soon it came back, and what had been done by then. */
export type Recurrence = { previous: Incident; gapMs: number; action: OperationCaseAction | null };
export function recurrence(of: Incident, all: readonly Incident[]): Recurrence | null {
  const previous = all.filter((i) => i.key === of.key && i.id !== of.id && i.resolvedAt && at(i.resolvedAt) <= at(of.openedAt)).sort((a, b) => at(b.resolvedAt) - at(a.resolvedAt))[0];
  if (!previous) return null;
  // Both ends of the gap are read from the handling records, so they come off the same clock.
  const opened = Math.min(...of.alerts.map((r) => at(r.case?.openedAt ?? r.openedAt)));
  return { previous, gapMs: Math.max(0, opened - at(previous.resolvedAt)), action: lastAction(previous) };
}
/** "12.11 21:45 온도 센서 재보정 뒤 풀렸다가 4분 만에 다시 열림": the order of what happened, not a cause. The change says when it ran: another may have been made since. */
export function recurrenceText(r: Recurrence, now = Date.now()): string {
  const gap = lasted(r.gapMs), when = r.action && shortStamp(r.action.executedAt ?? r.action.createdAt, new Date(now));
  return r.action
    ? L(`${when} ${changeText(r.action.target, r.action.requestedValue)} 뒤 풀렸다가 ${gap} 만에 다시 열림`, `Cleared after ${changeText(r.action.target, r.action.requestedValue).toLowerCase()} at ${when}, open again ${gap} later`)
    : L(`풀린 뒤 ${gap} 만에 다시 열림`, `Open again ${gap} after it cleared`);
}

/** What the farm's own rules hold back while an incident stands. */
export type Stopped = { devices: string[]; /** Every machine of the zone, not only the ones this reading moves. */ whole: boolean; vpd: boolean };

export function stoppedBy(
  i: Incident,
  farm: { metrics: readonly Metric[]; actuators: readonly Pick<Actuator, "key" | "target" | "label" | "zoneId">[] },
  connected = true,
  now = Date.now(),
): Stopped | null {
  if (!i.open || i.kind !== "sensor_health") return null;
  // An alert without a zone counts for the first zone, as the server counts it.
  const zone = i.zoneId ?? "zone-a";
  const machines = farm.actuators.filter((d) => d.zoneId === zone && d.target !== "air_temperature_sensor_reset");
  const whole = sensorAlertPause(i.alerts.filter((r) => r.open).map((r) => ({ id: r.alertId, kind: r.kind, status: "new" as const })));
  const zoneMetrics = farm.metrics.filter((m) => m.zoneId === zone);
  const held = whole ? machines : machines.filter((d) => relatedDeviceTargets(i.metric ?? "").includes(d.target as never) && controlHold(d.target, zoneMetrics, [], connected, now)?.metric?.key === i.metric);
  const vpd = i.metric === "air_temperature_c" || i.metric === "relative_humidity_pct";
  return held.length || vpd ? { devices: held.map((d) => deviceShortLabel(d.target, d.label)), whole, vpd } : null;
}
export function stoppedText(s: Stopped): string {
  const n = s.devices.length, names = s.devices.map((d) => d.toLowerCase());
  return capital([
    n && (s.whole || n > 3 ? L(`설비 조작 ${n}대`, `changes to ${n} devices`) : L(`${s.devices.join(", ")} 조작`, `changes to ${[names.slice(0, -1).join(", "), names[n - 1]].filter(Boolean).join(" and ")}`)),
    s.vpd && L("VPD 계산", "VPD"),
  ].filter(Boolean).join(", "));
}

/** Detection to recovery. A step without a record says so; it is not filled in from the steps around it. */
export type IncidentStep = { id: "opened" | "seen" | "acted" | "cleared"; label: string; done: boolean; at: string | null; text: string | null };
export function incidentSteps(i: Incident): IncidentStep[] {
  const action = lastAction(i), waiting = i.actions.find((a) => a.status === "pending_approval") ?? null;
  const missing = i.open ? L("아직 없음", "Not yet") : L("기록 없음", "No record");
  const watching = i.alerts.some((r) => r.case?.status === "monitoring"), handoff = i.alerts.some((r) => r.case?.status === "handoff");
  return [
    { id: "opened", label: L("감지", "Detected"), done: true, at: i.openedAt, text: null },
    { id: "seen", label: L("확인", "Seen"), done: i.acknowledged, at: i.acknowledgedAt, text: i.acknowledged ? null : missing },
    { id: "acted", label: L("처리", "Handled"), done: !!action, at: action?.executedAt ?? null, text: action ? changeText(action.target, action.requestedValue) : waiting ? L("허용 대기", "Awaiting approval") : missing },
    { id: "cleared", label: L("해소", "Cleared"), done: !i.open, at: i.resolvedAt, text: i.open ? (handoff ? L("현장 점검 필요", "On-site check") : watching ? L("지켜보는 중", "Watching") : missing) : null },
  ];
}
