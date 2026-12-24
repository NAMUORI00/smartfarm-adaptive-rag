import { useState } from "react";
import type { CSSProperties } from "react";
import type { FarmLayout } from "../../farm-spatial";
import type { CultivationStrategyThreshold, DashboardSnapshot, Metric } from "../../types";
import { readingText } from "../FarmPlan";
import { fixed } from "../formats";
import { L, place, term } from "../i18n";
import { metricPrecision } from "../sensor-links";
import { readingValue } from "../SensorReadings";
import { shortStamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { metricName } from "./incidents";
import { change, history, nameRoom, reading } from "./readings";
import type { Reading } from "./readings";

/** The readings a greenhouse controller keeps on its first screen, one column each, in this order, with the units they are printed in. */
const UNIT: Record<string, string> = { air_temperature_c: "°C", relative_humidity_pct: "%", root_zone_temperature_c: "°C", substrate_moisture_pct: "%", supply_ec_ds_m: "dS/m", supply_ph: "pH", co2_ppm: "ppm" };
export const READOUT_KEYS = Object.keys(UNIT);

/** What the English heads are cut to: the full name is in the button's title and on the reading's own screen. */
const SHORT: Partial<Record<string, string>> = { air_temperature_c: "Room temp", relative_humidity_pct: "Humidity", root_zone_temperature_c: "Root temp", substrate_moisture_pct: "Moisture" };

/** Readings a phone shows before "all". */
const PHONE_ROWS = 4;

/** The outside conditions the controller reads, said once for the house. */
export function outsideText(metrics: Metric[]): string {
  const first = (key: string) => metrics.find((m) => m.key === key);
  const wind = first("outside_wind_speed_m_s"), rain = first("rain_detected"), sun = first("solar_w_m2");
  return [
    wind && L(`풍속 ${readingText(wind)}`, `wind ${readingText(wind)}`),
    // The rain sensor arrives worded ("감지", "미감지") or as 0 and 1.
    rain && (rain.value === "감지" || Number(rain.value) > 0 ? L("비 옴", "rain") : L("비 없음", "no rain")),
    sun && L(`일사량 ${readingText(sun)}`, `solar ${readingText(sun)}`),
  ].filter(Boolean).join(", ");
}

/** Where a value stands in the farm's own range: a rule with the range marked on it and the value as a tick. */
export function RangeRule({ reading: r }: { reading: Reading }) {
  if (!r.gauge) return null;
  const g = r.gauge;
  return (
    <span className={`con-rule ${g.outside ? "is-outside" : ""}`} aria-hidden="true">
      <i style={{ left: `${g.bandStart}%`, width: `${g.bandEnd - g.bandStart}%` }} />
      <b style={{ left: `${g.needle}%` }} />
    </span>
  );
}

/** "+0.4" over the last hour; nothing when the record is short or the value stood still. */
function moved(delta: number | null, digits: number): string | null {
  if (delta === null || Number(Math.abs(delta).toFixed(digits)) === 0) return null;
  return `${delta > 0 ? "+" : "−"}${fixed(Math.abs(delta), digits)}`;
}

function Value({ r, delta }: { r: Reading; delta: string | null }) {
  const text = readingValue(r.metric).text;
  if (r.state === "suspect") return <><em className="con-readout-doubt">{L("센서 확인", "Check")}<span>{L("", " sensor")}</span></em><span className="con-readout-under">{L(`수신 ${text}`, `reads ${text}`)}</span></>;
  const flag = r.state === "low" ? L("기준보다 낮음", "Below range") : r.state === "high" ? L("기준보다 높음", "Above range") : null;
  return (
    <>
      <span className="con-readout-line">
        {delta && <small title={L("한 시간 전과의 차이", "Change over the last hour")}><span className="con-sr">{L("한 시간 전보다 ", "In an hour ")}</span>{delta}</small>}
        <strong>{text}</strong>
      </span>
      {flag ? <em className="con-readout-under is-flag">{flag}</em> : <RangeRule reading={r} />}
    </>
  );
}

/**
 * What stands in each zone now, as a controller prints it: a row per zone, a
 * column per reading, the value, how it moved in an hour, and where it sits in
 * the farm's own range when there is one. A sensor in doubt says so in place of
 * its value. On a phone the table turns: a row per reading, a column per zone.
 * Before the first values, and when none come, the same table stands without
 * them, so nothing below it moves.
 */
export function Readouts({ layout, snapshot, thresholds, connected, selectedZone, turned = false, failed = false, mendedAt, onZone, onReading }: {
  layout: FarmLayout; snapshot: DashboardSnapshot | null; thresholds: CultivationStrategyThreshold[]; connected: boolean; selectedZone: string | null; turned?: boolean; /** The first connection failed: say so instead of waiting on. */ failed?: boolean;
  /** When a sensor that was in doubt could be believed again, if that was lately. */ mendedAt?: (key: string, zoneId: string) => string | null;
  onZone: (zoneId: string) => void; onReading: (key: string) => void;
}) {
  const [all, setAll] = useState(false);
  const metrics = snapshot?.metrics ?? [];
  const known = snapshot ? READOUT_KEYS.filter((key) => metrics.some((m) => m.key === key)) : READOUT_KEYS;
  // On a phone the first four stand, and any other reading that asks for a look.
  const asks = (key: string) => metrics.some((m) => m.key === key && ["suspect", "low", "high"].includes(reading(m, thresholds, snapshot?.alerts ?? [], connected).state));
  const keys = turned && !all ? known.filter((key, i) => i < PHONE_ROWS || asks(key)) : known;
  const at = latestObservedAt(metrics);
  const outside = outsideText(metrics);
  const said = !snapshot || !known.length
    ? failed || snapshot ? L("받은 측정값 없음", "No readings received") : L("측정값 받는 중", "Receiving readings")
    : connected ? L(`${shortStamp(at)} 기준`, `As of ${shortStamp(at)}`) : L(`수신 끊김, ${shortStamp(at)} 값`, `Disconnected, values from ${shortStamp(at)}`);
  const cell = (key: string, zoneId: string) => {
    if (!snapshot && !failed) return <td key={`${zoneId}:${key}`} />;
    const m = metrics.find((v) => v.key === key && v.zoneId === zoneId);
    if (!m) return <td key={`${zoneId}:${key}`} className="is-none">{L("없음", "None")}</td>;
    const r = reading(m, thresholds, snapshot?.alerts ?? [], connected);
    const tone = r.state === "suspect" || r.state === "low" || r.state === "high" ? "is-attention" : r.state === "stale" ? "is-stale" : "";
    const range = r.lower !== null && r.upper !== null ? L(`, 기준 ${r.lower}~${r.upper}`, `, range ${r.lower} to ${r.upper}`) : "";
    return (
      <td key={`${zoneId}:${key}`} className={`${tone} ${r.state === "suspect" ? "is-suspect" : ""}`} title={`${term(m.label)} ${readingText(m)}${range}`}>
        <Value r={r} delta={moved(change(history(snapshot, zoneId, key), undefined, mendedAt?.(key, zoneId) ?? null), metricPrecision(key))} />
      </td>
    );
  };
  const readingHead = (key: string, scope: "col" | "row") => {
    const m = metrics.find((v) => v.key === key), unit = m?.unit ?? UNIT[key];
    const label = m ? term(m.label) : metricName(key) ?? key, [first, ...rest] = L(label, SHORT[key] ?? label).split(" ");
    return (
      <th scope={scope} key={key} data-key={key}>
        {/* A narrow column breaks after the first word, so every head there is two lines. */}
        <button type="button" onClick={() => onReading(key)} title={L("누르면 변화를 봅니다", `${label}. Press to see how it moved`)}><span>{first}</span>{rest.length > 0 && <> <span>{rest.join(" ")}</span></>}{unit !== "pH" && <> <small>{unit}</small></>}</button>
      </th>
    );
  };
  const zoneHead = (id: string, label: string, scope: "col" | "row") => (
    <th scope={scope} key={id} className={selectedZone === id ? "is-selected" : undefined}>
      <button type="button" className="con-readout-zone" aria-label={L(`${label} 보기`, `View ${place(label)}`)} onClick={() => onZone(id)}>{place(label)}</button>
    </th>
  );
  return (
    <section className={`con-readouts ${!snapshot || connected ? "" : "is-stale"} ${turned ? "is-turned" : ""}`} style={{ "--name": `${Math.ceil(nameRoom(layout.zones.map((z) => place(z.label)), 16, 52, 128))}px` } as CSSProperties} aria-label={L("구역 계측", "Zone readings")} aria-busy={!snapshot && !failed}>
      <table>
        <caption>
          <h2>{L("구역 계측", "Zone readings")}</h2>{" "}
          <span role={snapshot && known.length ? undefined : "status"}>{said}</span>{" "}
          {outside && <span className="con-readouts-out">{L(`바깥: ${outside}`, `Outside: ${outside}`)}</span>}
          {(!turned || connected) && <span className="con-readouts-key"><i aria-hidden="true" />{L("재배 기준", "Farm range")}</span>}
        </caption>
        {turned ? (
          <>
            <thead><tr><td />{layout.zones.map((z) => zoneHead(z.id, z.label, "col"))}</tr></thead>
            <tbody>{keys.map((key) => <tr key={key}>{readingHead(key, "row")}{layout.zones.map((z) => cell(key, z.id))}</tr>)}</tbody>
          </>
        ) : (
          <>
            <thead><tr><td />{keys.map((key) => readingHead(key, "col"))}</tr></thead>
            <tbody>{layout.zones.map((z) => <tr key={z.id} className={selectedZone === z.id ? "is-selected" : undefined}>{zoneHead(z.id, z.label, "row")}{keys.map((key) => cell(key, z.id))}</tr>)}</tbody>
          </>
        )}
      </table>
      {turned && known.length > PHONE_ROWS && (all || keys.length < known.length) && (
        <button type="button" className="con-readouts-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? L("줄이기", "Show fewer") : L(`나머지 ${known.length - keys.length}개 보기`, `${known.length - keys.length} more readings`)}</button>
      )}
    </section>
  );
}
