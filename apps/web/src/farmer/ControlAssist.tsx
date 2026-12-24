import { useEffect, useState } from "react";
import type { ControlDraft, FarmId, Metric, TelemetryPoint } from "../types";
import { previewControl } from "./assist-api";
import type { ControlPreview } from "./assist-api";
import { L, term } from "./i18n";
import { effectOf } from "./console/change-effect";
import type { Stretch } from "./console/change-effect";
import { domain } from "./console/readings";
import { relatedDeviceTargets } from "./sensor-links";
import { readingValue } from "./SensorReadings";
import { shortStamp } from "./time-format";

/**
 * In the review of a change: the direction the server's device definition gives
 * for it, when it has one, and where the values it moves stand now. Those are
 * the live values, so they never differ from the rows beside the review.
 * Read-only; no proposal or command is made.
 */
export function ControlPreviewBox({ farmId, draft, metrics, doubtful, connected = true }: { farmId: FarmId; draft: ControlDraft; /** The zone's readings now. */ metrics: Metric[]; doubtful: (metric: Metric) => boolean; connected?: boolean }) {
  const [preview, setPreview] = useState<ControlPreview | null>(null);
  // Said only when the answer is slow: a line that comes and goes would move the button under the finger.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setPreview(null);
    if (!draft.zoneId) return;
    const ctrl = new AbortController();
    const late = window.setTimeout(() => setSlow(true), 400);
    previewControl(farmId, { target: draft.target, zone_id: draft.zoneId, value: draft.value }, ctrl.signal)
      .then((p) => { if (!ctrl.signal.aborted) setPreview(p); })
      .catch(() => undefined)
      .finally(() => { window.clearTimeout(late); if (!ctrl.signal.aborted) setSlow(false); });
    return () => { window.clearTimeout(late); ctrl.abort(); };
  }, [farmId, draft.target, draft.zoneId, draft.value]);
  const live = metrics.filter((m) => relatedDeviceTargets(m.key).includes(draft.target) || (draft.target === "air_temperature_sensor_reset" && m.key === "air_temperature_c"));
  const sent = (preview?.related_metrics ?? []).filter((v) => !live.some((m) => m.key === v.key));
  const row = (key: string, name: string, value: string, unit: string, doubt: boolean) => (
    <div key={key}>
      <dt>{term(name)}</dt>
      <dd>{doubt ? L("수신", "reads") : connected ? L("지금", "now") : L("마지막", "last")} {value}{unit === "%" || unit === "°C" ? unit : unit === "pH" ? "" : ` ${unit}`}{doubt && <small className="is-attention">{L("센서 확인, 판단에 쓰지 않음", "Check sensor, not used")}</small>}</dd>
    </div>
  );
  return (
    <>
      {(slow || !!preview?.expected_effects.length) && (
        <div>
          <dt>{L("예상 방향", "Expected")}</dt>
          <dd>{slow ? L("확인 중", "Checking") : <>{preview!.expected_effects.map(term).join(", ")}<small>{L("얼마나 바뀔지는 알 수 없습니다.", "How much is not known.")}</small></>}</dd>
        </div>
      )}
      {live.map((m) => row(m.key, m.label, readingValue(m).text, m.unit, doubtful(m)))}
      {sent.map((v) => row(v.key, v.label, typeof v.value === "number" ? String(Number(v.value.toFixed(1))) : v.value, v.unit, !!v.quality && v.quality !== "good"))}
    </>
  );
}

type EffectSeries = { field: keyof TelemetryPoint; label: string; unit: string; digits: number };

/** The recorded series a machine moves first, for the before-and-after picture; named as the readings list names it. */
export function seriesForTarget(target: string): EffectSeries | null {
  const t = (field: keyof TelemetryPoint, ko: string, en: string, unit: string, digits: number): EffectSeries => ({ field, label: L(ko, en), unit, digits });
  switch (target) {
    case "root_zone_chiller": return t("rootZoneTemperature", "근권 온도", "Root-zone temperature", "°C", 1);
    case "heater":
    case "ventilation_fan":
    case "roof_vent":
    case "side_vent":
    case "air_temperature_sensor_reset": return t("temperature", "재배실 온도", "Room temperature", "°C", 1);
    case "irrigation_pump": return t("substrateMoisture", "배지 수분지수", "Substrate moisture index", "%", 0);
    case "shade_curtain": return t("ppfd", "광량 (PPFD)", "Light (PPFD)", "µmol/m²/s", 0);
    default: return null;
  }
}

/**
 * The recorded values of one series around an allowed change: a line with the
 * moment of the change marked, its highest and lowest value beside it, and the
 * average before against the last value after, with the time it was taken. The
 * record is read only between the machine's changes on either side (`stretch`),
 * so another change's work is never shown as this one's. Only recorded points;
 * nothing is drawn past the last reading, and a flat record is not blown up to
 * look like a move.
 */
export function EffectChart({ points, at, series: s, stretch }: { points: TelemetryPoint[]; at: string; series: EffectSeries; /** The same machine's changes before and after this one, from `stretchOf`. */ stretch?: Stretch }) {
  const t0 = Date.parse(at);
  const effect = effectOf(points.map((p) => ({ t: Date.parse(p.time), v: p[s.field] == null ? NaN : Number(p[s.field]) })), at, stretch);
  const until = stretch?.until && Date.parse(stretch.until) <= t0 + 90 * 60_000 ? stretch.until : null;
  if (!effect) {
    return <p className="con-panel-note">{until ? L(`${s.label}: ${shortStamp(until)}에 다시 바꾸기 전까지 받은 값이 부족해 비교하지 못합니다.`, `${s.label}: too few readings before it was changed again at ${shortStamp(until)} to compare.`) : L(`${s.label}: 변경 앞뒤로 받은 값이 부족해 비교하지 못합니다.`, `${s.label}: too few readings around the change to compare.`)}</p>;
  }
  const series = effect.points;
  const W = 300, H = 64;
  const tMin = series[0].t, tMax = series[series.length - 1].t;
  const values = series.map((p) => p.v), top = Math.max(...values), bottom = Math.min(...values);
  const [lo, hi] = domain(values, s.digits);
  const x = (t: number) => ((t - tMin) / Math.max(1, tMax - tMin)) * W;
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * H;
  const fmt = (v: number) => `${v.toFixed(s.digits)}${s.unit === "%" || s.unit === "°C" ? s.unit : ` ${s.unit}`}`;
  const iso = (t: number) => new Date(t).toISOString();
  const was = effect.before.n > 1 ? L(`변경 전 평균 ${fmt(effect.before.v)}`, `${fmt(effect.before.v)} on average before`) : L(`변경 전 ${fmt(effect.before.v)}`, `${fmt(effect.before.v)} before`);
  const then = L(`변경 뒤 ${fmt(effect.after.v)} (${shortStamp(iso(effect.after.t))})`, `${fmt(effect.after.v)} after (${shortStamp(iso(effect.after.t))})`);
  return (
    <figure className="con-effect">
      <div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={L(`${s.label} ${was}, ${then}, 최고 ${fmt(top)}, 최저 ${fmt(bottom)}`, `${s.label}: ${was}, ${then}, ${fmt(top)} highest, ${fmt(bottom)} lowest`)}>
          <rect x={x(t0)} y={0} width={Math.max(0, W - x(t0))} height={H} className="con-effect-after" />
          <polyline points={series.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} className="con-effect-line" />
          <line x1={x(t0)} x2={x(t0)} y1={0} y2={H} className="con-effect-mark" />
        </svg>
        <p aria-hidden="true"><span>{top.toFixed(s.digits)}</span>{top.toFixed(s.digits) !== bottom.toFixed(s.digits) && <span>{bottom.toFixed(s.digits)}</span>}</p>
        <p aria-hidden="true"><span>{shortStamp(iso(tMin))}</span><span>{shortStamp(iso(tMax))}</span></p>
      </div>
      <figcaption>
        <strong>{s.label}</strong> {was}, {then}
        <small>{L(`세로선이 바꾼 때, ${shortStamp(at)}`, `The upright line is the change, ${shortStamp(at)}`)}{until && L(`. ${shortStamp(until)}에 다시 바꾸기 전까지의 값입니다.`, `. Readings up to its next change, ${shortStamp(until)}.`)}</small>
      </figcaption>
    </figure>
  );
}
