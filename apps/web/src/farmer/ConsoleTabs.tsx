import { useState } from "react";
import type { PointerEvent, ReactNode } from "react";
import type { FarmLayout } from "../farm-spatial";
import type { AdvisorTurn, Alert, Approval, CultivationStrategyThreshold, DashboardSnapshot } from "../types";
import type { PatrolEvent } from "../video-api";
import { FarmIcon } from "./FarmIcon";
import { planZones, readoutFlag } from "./FarmPlan";
import type { DeviceProgress } from "./device-progress";
import { L, place, term } from "./i18n";
import { metricPrecision, sparklineSamples } from "./sensor-links";
import { readingValue } from "./SensorReadings";
import { shortStamp, stamp } from "./time-format";
import { shortAlertTitle } from "./todo-engine";
import { authorOf } from "./AnswerCard";

/**
 * The desk's views of the whole house, as tabs over the drawing: what stands
 * now (the plan), how the readings moved, every device in one table, and what
 * happened (alerts, device changes, AI answers, camera reads). Each view uses
 * only what the services recorded.
 */
export type DeskTab = "now" | "trend" | "devices" | "log";

export function DeskTabs({ tab, onTab, attention }: { tab: DeskTab; onTab: (tab: DeskTab) => void; attention: { devices: number; log: number } }) {
  const tabs: [DeskTab, string, ReactNode][] = [
    ["now", L("현황", "Now"), null],
    ["trend", L("추이", "Trends"), null],
    ["devices", L("설비", "Equipment"), attention.devices ? <em className="fm-desk-flag" aria-label={L(`점검 ${attention.devices}대`, `${attention.devices} to check`)}>{attention.devices}</em> : null],
    ["log", L("기록", "Log"), attention.log ? <em className="fm-desk-count">{attention.log}</em> : null],
  ];
  return (
    <div className="fm-desk-tabs" role="tablist" aria-label={L("농장 보기", "Farm views")}>
      {tabs.map(([id, text, mark]) => (
        <button key={id} type="button" role="tab" id={`desk-tab-${id}`} aria-selected={tab === id} aria-controls="desk-body" onClick={() => onTab(id)}>
          {text}{mark}
        </button>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------------- */
/* Trends: one small chart per reading, both zones on the same axis.        */
/* ----------------------------------------------------------------------- */

const TREND_KEYS: [string, string, string][] = [
  ["air_temperature_c", "재배실 온도", "Air temperature"],
  ["relative_humidity_pct", "상대 습도", "Humidity"],
  ["root_zone_temperature_c", "근권 온도", "Root-zone temperature"],
  ["substrate_moisture_pct", "배지 수분지수", "Substrate moisture"],
  ["supply_ec_ds_m", "공급 EC", "Supply EC"],
  ["supply_ph", "공급 pH", "Supply pH"],
  ["co2_ppm", "CO₂", "CO₂"],
  ["ppfd_umol_m2_s", "광량", "Light (PPFD)"],
  ["irrigation_flow_l_min", "관수 유량", "Irrigation flow"],
];

const clock = (iso: string) => stamp(iso).slice(11, 16);

/**
 * The value range a chart shows: the readings and the target range, never
 * narrower than a few printed steps (a flat line does not fill the box with
 * noise), and not below zero for a reading that cannot be negative.
 */
function niceDomain(values: number[], digits: number, extra: number[]): [number, number] {
  let lo = Math.min(...values, ...extra), hi = Math.max(...values, ...extra);
  const mid = (lo + hi) / 2;
  const least = Math.max(10 ** -digits * 6, Math.abs(mid) * 0.02);
  if (hi - lo < least) { lo = mid - least / 2; hi = mid + least / 2; }
  const pad = (hi - lo) * 0.1;
  lo -= pad; hi += pad;
  if (Math.min(...values) >= 0 && lo < 0) lo = 0;
  return [lo, hi];
}

export function TrendBoard({ layout, snapshot, thresholds, zoneLabel }: { layout: FarmLayout; snapshot: DashboardSnapshot | null; thresholds: CultivationStrategyThreshold[]; zoneLabel: (id: string) => string }) {
  // One time under the pointer for every chart, so a moment reads across all readings.
  const [hover, setHover] = useState<number | null>(null);
  const metrics = snapshot?.metrics ?? [];
  const zones = layout.zones.slice(0, 2);
  const byZone = snapshot?.telemetryByZone ?? {};
  const charts = TREND_KEYS.flatMap(([key, ko, en]) => {
    const series = zones.map((z, i) => {
      const m = metrics.find((x) => x.key === key && x.zoneId === z.id) ?? null;
      const flag = m ? readoutFlag(m) : null;
      return { zone: z, slot: i + 1, metric: m, suspect: !!flag?.suspect, flag, samples: sparklineSamples(byZone, z.id, key, metrics, 240) };
    });
    if (!series.some((s) => s.samples.length > 2)) return [];
    const unit = series.find((s) => s.metric)?.metric?.unit ?? "";
    const label = series.find((s) => s.metric)?.metric?.label;
    return [{ key, title: label ? term(label) : L(ko, en), unit, series, threshold: thresholds.find((t) => t.metric === key) ?? null }];
  });
  const allTimes = charts.flatMap((c) => c.series.flatMap((s) => s.samples.map((p) => Date.parse(p.time))));
  if (!charts.length || !allTimes.length) return <p className="fm-board-empty">{L("추이 기록이 아직 없습니다.", "No trend records yet.")}</p>;
  const t0 = Math.min(...allTimes), t1 = Math.max(...allTimes);
  const span = Math.max(1, t1 - t0);
  const hours = Math.round(span / 3600000);
  const step = (() => {
    const first = charts[0].series.find((s) => s.samples.length > 2)!.samples;
    const gaps = first.slice(1).map((p, i) => Date.parse(p.time) - Date.parse(first[i].time)).sort((a, b) => a - b);
    return Math.round((gaps[Math.floor(gaps.length / 2)] ?? 0) / 60000);
  })();
  const xOf = (iso: string) => ((Date.parse(iso) - t0) / span) * 100;
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(t0 + Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * span);
  };
  const nearest = (samples: { time: string; value: number }[], at: number) =>
    samples.reduce<{ time: string; value: number } | null>((best, p) => (!best || Math.abs(Date.parse(p.time) - at) < Math.abs(Date.parse(best.time) - at) ? p : best), null);
  return (
    <section className="fm-board fm-trends" aria-label={L("계측 추이", "Reading trends")}>
      <header className="fm-board-head">
        <p className="fm-board-meta">
          {L(`최근 ${hours}시간`, `Last ${hours} h`)}{step ? L(`, ${step}분 간격`, `, every ${step} min`) : ""}, {clock(new Date(t0).toISOString())}~{clock(new Date(t1).toISOString())}
        </p>
        <ul className="fm-trend-legend" aria-label={L("범례", "Legend")}>
          {zones.map((z, i) => <li key={z.id}><i className={`fm-swatch is-s${i + 1}`} aria-hidden="true" />{place(zoneLabel(z.id))}</li>)}
          <li><i className="fm-swatch is-band" aria-hidden="true" />{L("재배 기준", "Target range")}</li>
        </ul>
      </header>
      <div className="fm-trend-grid">
        {charts.map((c) => {
          const digits = metricPrecision(c.key);
          const drawn = c.series.filter((s) => !s.suspect && s.samples.length > 1);
          const values = drawn.flatMap((s) => s.samples.map((p) => p.value));
          const bounds = [c.threshold?.lower, c.threshold?.upper].filter((v): v is number => typeof v === "number");
          const [lo, hi] = values.length ? niceDomain(values, digits, bounds) : [0, 1];
          const yOf = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100;
          const band = c.threshold && (c.threshold.lower !== null || c.threshold.upper !== null)
            ? { top: yOf(Math.min(hi, c.threshold.upper ?? hi)), bottom: yOf(Math.max(lo, c.threshold.lower ?? lo)) }
            : null;
          const ticks = [hi - (hi - lo) * 0.1, (lo + hi) / 2, lo + (hi - lo) * 0.1];
          const at = hover === null ? null : drawn.map((s) => ({ s, p: nearest(s.samples, hover) }));
          return (
            <figure key={c.key} className="fm-tc">
              <figcaption>
                <span className="fm-tc-title"><strong>{c.title}</strong>{c.unit && <small>{c.unit}</small>}</span>
                <span className="fm-tc-now">
                  {c.series.map((s) => (
                    <span key={s.zone.id} className={s.flag ? `is-${s.flag.tone}` : undefined}>
                      <i className={`fm-swatch is-s${s.slot}`} aria-hidden="true" />
                      {s.metric ? (s.suspect ? L("센서 확인", "Check sensor") : readingValue(s.metric).text) : "-"}
                    </span>
                  ))}
                </span>
              </figcaption>
              <div className="fm-tc-plot" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
                <div className="fm-tc-y" aria-hidden="true">
                  {ticks.map((v, i) => <span key={i} style={{ top: `${yOf(v)}%` }}>{v.toFixed(digits)}</span>)}
                </div>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={L(`${c.title} 추이`, `${c.title} trend`)}>
                  {band && <rect className="fm-tc-band" x="0" width="100" y={Math.max(0, band.top)} height={Math.max(0, Math.min(100, band.bottom) - Math.max(0, band.top))} />}
                  {band && c.threshold?.upper != null && <line className="fm-tc-edge" x1="0" x2="100" y1={band.top} y2={band.top} vectorEffect="non-scaling-stroke" />}
                  {band && c.threshold?.lower != null && <line className="fm-tc-edge" x1="0" x2="100" y1={band.bottom} y2={band.bottom} vectorEffect="non-scaling-stroke" />}
                  {ticks.map((v, i) => <line key={i} className="fm-tc-grid" x1="0" x2="100" y1={yOf(v)} y2={yOf(v)} vectorEffect="non-scaling-stroke" />)}
                  {[...drawn].reverse().map((s) => (
                    <polyline key={s.zone.id} className={`fm-tc-line is-s${s.slot}`} vectorEffect="non-scaling-stroke" points={s.samples.map((p) => `${xOf(p.time).toFixed(2)},${yOf(p.value).toFixed(2)}`).join(" ")} />
                  ))}
                  {hover !== null && <line className="fm-tc-cross" x1={((hover - t0) / span) * 100} x2={((hover - t0) / span) * 100} y1="0" y2="100" vectorEffect="non-scaling-stroke" />}
                </svg>
                {at?.map(({ s, p }) => p && <i key={s.zone.id} className={`fm-tc-dot is-s${s.slot}`} style={{ left: `${xOf(p.time)}%`, top: `${yOf(p.value)}%` }} aria-hidden="true" />)}
                {at && hover !== null && (
                  <div className={`fm-tc-tip ${(hover - t0) / span > 0.6 ? "is-left" : ""}`} style={{ left: `${((hover - t0) / span) * 100}%` }} aria-hidden="true">
                    <time>{clock(new Date(hover).toISOString())}</time>
                    {at.map(({ s, p }) => p && <span key={s.zone.id}><i className={`fm-swatch is-s${s.slot}`} />{place(zoneLabel(s.zone.id))} <b>{p.value.toFixed(digits)}</b></span>)}
                  </div>
                )}
              </div>
              <div className="fm-tc-x" aria-hidden="true"><span>{clock(new Date(t0).toISOString())}</span><span>{clock(new Date(t0 + span / 2).toISOString())}</span><span>{clock(new Date(t1).toISOString())}</span></div>
              {c.series.filter((s) => s.suspect && s.metric).map((s) => (
                <p key={s.zone.id} className="fm-tc-held"><FarmIcon name="warning" />{L(`${place(zoneLabel(s.zone.id))} 수신 ${readingValue(s.metric!).text} 고정. 센서 확인 전까지 그리지 않음`, `${place(zoneLabel(s.zone.id))} stuck at ${readingValue(s.metric!).text}; not drawn until the sensor is checked`)}</p>
              ))}
            </figure>
          );
        })}
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------- */
/* Equipment: every device of the house in one table, by zone.              */
/* ----------------------------------------------------------------------- */

const modeWord = (mode?: string) => ({ scheduled: L("예약", "Scheduled"), manual: L("수동", "Manual"), assisted: L("확인 뒤 실행", "After approval"), off: L("꺼둠", "Off") } as Record<string, string>)[mode ?? ""] ?? "-";
const healthWord = (h?: string) => ({ normal: L("정상", "Normal"), degraded: L("저하", "Degraded"), fault: L("고장", "Fault"), offline: L("응답 없음", "No reply") } as Record<string, string>)[h ?? ""] ?? "-";

/** "1~9번", "10, 11번": the beds a device reaches, as their numbers. */
function bedRange(labels: string[]): string {
  const nums = labels.map((l) => Number.parseInt(l, 10)).filter(Number.isFinite).sort((a, b) => a - b);
  if (!nums.length) return "-";
  const runs: string[] = [];
  let start = nums[0], prev = nums[0];
  for (const n of [...nums.slice(1), Number.NaN]) {
    if (n === prev + 1) { prev = n; continue; }
    runs.push(start === prev ? `${start}` : prev === start + 1 ? `${start}, ${prev}` : `${start}~${prev}`);
    start = prev = n;
  }
  return L(`${runs.join(", ")}번`, runs.join(", "));
}

export function DeviceTable({ layout, snapshot, connected, progress, zoneLabel, onSelectDevice }: { layout: FarmLayout; snapshot: DashboardSnapshot | null; connected: boolean; progress?: Record<string, DeviceProgress>; zoneLabel: (id: string) => string; onSelectDevice: (zoneId: string, key: string) => void }) {
  const zones = planZones({ layout, snapshot, connected, progress });
  const actuator = (key: string) => snapshot?.actuators.find((a) => a.key === key);
  return (
    <section className="fm-board fm-devices" aria-label={L("설비 전체", "All equipment")}>
      <table className="fm-grid-table">
        <thead>
          <tr>
            <th scope="col">{L("설비", "Device")}</th>
            <th scope="col">{L("상태", "State")}</th>
            <th scope="col" className="is-num">{L("출력", "Output")}</th>
            <th scope="col">{L("운전", "Mode")}</th>
            <th scope="col">{L("장치", "Health")}</th>
            <th scope="col">{L("마지막 응답", "Last reply")}</th>
            <th scope="col">{L("닿는 베드", "Beds reached")}</th>
          </tr>
        </thead>
        {zones.map(({ zone, devices }) => (
          <tbody key={zone.id}>
            <tr className="fm-grid-group"><th scope="rowgroup" colSpan={7}>{place(zoneLabel(zone.id))}<small>{L(`설비 ${devices.length}대, 가동 ${devices.filter((d) => d.on).length}대`, `${devices.length} devices, ${devices.filter((d) => d.on).length} running`)}</small></th></tr>
            {devices.map((d) => {
              const a = actuator(d.key);
              const reach = layout.devices.find((x) => x.key === d.key)?.affected_bed_ids ?? [];
              const labels = reach.map((id) => layout.beds.find((b) => b.id === id)?.label ?? "").filter(Boolean);
              const sensor = d.target === "air_temperature_sensor_reset";
              return (
                <tr key={d.key} className={`is-${d.tone}`} tabIndex={0} onClick={() => onSelectDevice(zone.id, d.key)} onKeyDown={(e) => { if (e.key === "Enter") onSelectDevice(zone.id, d.key); }}>
                  <th scope="row"><span className="fm-grid-device"><FarmIcon name={d.icon} />{d.short}</span></th>
                  <td><span className={`fm-state is-${d.tone}`}><i aria-hidden="true" />{d.text}</span></td>
                  <td className="is-num">{sensor ? d.state || "-" : d.state && /%$/.test(d.state) ? d.state : "-"}</td>
                  <td>{sensor ? "-" : modeWord(a?.mode)}</td>
                  <td className={a?.health && a.health !== "normal" ? "is-warn" : undefined}>{healthWord(a?.health)}</td>
                  <td className="is-time">{a?.feedbackAt ? shortStamp(a.feedbackAt) : "-"}</td>
                  <td>{sensor ? L("구역 공용", "Whole zone") : bedRange(labels)}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      <p className="fm-board-note">{L("줄을 누르면 그 설비의 상태와 조절이 열립니다. 조절은 바뀔 내용을 확인한 뒤에만 실행됩니다.", "Select a row to open the device. A change runs only after you review it.")}</p>
    </section>
  );
}

/* ----------------------------------------------------------------------- */
/* Log: alerts, device changes, AI answers and camera reads in one list.    */
/* ----------------------------------------------------------------------- */

type LogKind = "alert" | "control" | "ai" | "camera";
type LogRow = { id: string; at: string; kind: LogKind; where: string; text: string; result: string; tone: "ok" | "attention" | "danger" | "info" | "plain"; by?: string };

const outcomeWord: Record<string, string> = {
  device_applied: "적용 확인", device_pending: "응답 대기", recovery_pending: "회복 확인 중", resolved: "회복 확인", unrecovered: "회복 안 됨", mismatch: "값 다름", unavailable: "확인 불가",
};
const outcomeWordEn: Record<string, string> = {
  device_applied: "Applied", device_pending: "Awaiting reply", recovery_pending: "Watching recovery", resolved: "Recovered", unrecovered: "Not recovered", mismatch: "Differs", unavailable: "Unverified",
};

export function logRows(input: { alerts: Alert[]; approvals: Approval[]; turns: AdvisorTurn[]; patrol: PatrolEvent[] }, zoneLabel: (id?: string | null) => string, placeOf: (t: AdvisorTurn) => string | null, questionLabel: (q: string) => string): LogRow[] {
  const rows: LogRow[] = [];
  for (const a of input.alerts) {
    const at = a.occurredAt ?? null;
    if (!at) continue;
    rows.push({
      id: `alert-${a.occurrenceId || a.id}`, at, kind: "alert", where: a.zoneId ? place(zoneLabel(a.zoneId)) : L("농장 전체", "Whole farm"), text: term(shortAlertTitle(a.title)),
      result: a.status === "resolved" ? L("해소", "Resolved") : a.status === "acknowledged" ? L("확인함", "Acknowledged") : L("미확인", "Open"),
      tone: a.status === "resolved" ? "ok" : a.severity === "critical" ? "danger" : "attention",
    });
  }
  for (const p of input.approvals) {
    if (!p.createdAtIso) continue;
    const outcome = p.verification?.outcome;
    const result = p.status === "rejected" ? L("거절", "Rejected") : p.status === "failed" || p.executionStatus === "failed" ? L("실패", "Failed") : p.status === "waiting" ? L("허용 대기", "Awaiting approval") : outcome ? L(outcomeWord[outcome] ?? outcome, outcomeWordEn[outcome] ?? outcome) : L("실행", "Executed");
    rows.push({
      id: `control-${p.id}`, at: p.createdAtIso, kind: "control", where: p.zoneId ? place(zoneLabel(p.zoneId)) : "-",
      text: `${term(p.device.split("·").pop()!.trim())}: ${term(p.requestedValue)}`, result,
      tone: p.status === "rejected" || p.status === "failed" || outcome === "unrecovered" || outcome === "mismatch" ? "attention" : p.status === "waiting" || outcome === "device_pending" || outcome === "recovery_pending" ? "info" : "ok",
      by: p.origin === "verified_telemetry_rule" || p.advisorRunId ? L("AI 제안", "AI proposal") : L("직접", "Manual"),
    });
  }
  for (const t of input.turns) {
    if (!t.recordedAt || !t.userMessage?.content) continue;
    const review = t.stateReview?.status;
    const sources = t.evidence.length;
    rows.push({
      id: `ai-${t.id}`, at: t.recordedAt, kind: "ai", where: placeOf(t) ?? L("농장 전체", "Whole farm"), text: questionLabel(t.userMessage.content),
      result: t.status === "error" ? L("답 못 함", "No answer") : review === "updated" ? L("바뀐 부분 고침", "Parts revised") : review === "stale" || review === "needs_confirmation" ? L("새 질문 필요", "Ask again") : sources ? L(`답변, 근거 ${sources}건`, `Answered, ${sources} sources`) : L("답변", "Answered"),
      tone: t.status === "error" || review === "stale" || review === "needs_confirmation" ? "attention" : "info", by: authorOf(t).text,
    });
  }
  for (const e of input.patrol) {
    rows.push({
      id: `camera-${e.id}`, at: e.created_at, kind: "camera", where: e.zone_id ? place(zoneLabel(e.zone_id)) : "-", text: e.title,
      result: e.status === "resolved" ? L("확인 완료", "Checked") : e.status === "reviewing" ? L("확인 중", "Reviewing") : L("새로 봄", "New"),
      tone: e.status === "resolved" ? "ok" : "attention", by: L("AI 판독", "AI read"),
    });
  }
  return rows.filter((r) => Number.isFinite(Date.parse(r.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

const kindWord = (k: LogKind | "all") => ({ all: L("전체", "All"), alert: L("경보", "Alerts"), control: L("설비 변경", "Device changes"), ai: L("AI 상담", "AI answers"), camera: L("카메라", "Cameras") })[k];

export function EventLog({ rows }: { rows: LogRow[] }) {
  const [kind, setKind] = useState<LogKind | "all">("all");
  const shown = rows.filter((r) => kind === "all" || r.kind === kind).slice(0, 80);
  const count = (k: LogKind | "all") => (k === "all" ? rows.length : rows.filter((r) => r.kind === k).length);
  return (
    <section className="fm-board fm-log" aria-label={L("운영 기록", "Operations log")}>
      <header className="fm-board-head">
        <div className="fm-seg" role="group" aria-label={L("기록 종류", "Record kind")}>
          {(["all", "alert", "control", "ai", "camera"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{kindWord(k)}<span>{count(k)}</span></button>
          ))}
        </div>
        <p className="fm-board-meta">{L("최근 기록부터", "Newest first")}</p>
      </header>
      <table className="fm-grid-table">
        <thead>
          <tr>
            <th scope="col">{L("시각", "Time")}</th>
            <th scope="col">{L("종류", "Kind")}</th>
            <th scope="col">{L("위치", "Where")}</th>
            <th scope="col">{L("내용", "What")}</th>
            <th scope="col">{L("결과", "Result")}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td className="is-time">{shortStamp(r.at)}</td>
              <td><span className={`fm-kind is-${r.kind}`}>{kindWord(r.kind)}</span></td>
              <td>{r.where}</td>
              <td className="fm-log-text">{r.text}{r.by && <small>{r.by}</small>}</td>
              <td><span className={`fm-state is-${r.tone}`}><i aria-hidden="true" />{r.result}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p className="fm-board-empty">{L("이 종류의 기록이 없습니다.", "No records of this kind.")}</p>}
    </section>
  );
}
