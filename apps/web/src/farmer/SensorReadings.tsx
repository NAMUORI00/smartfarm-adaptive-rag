import type { DerivedIndicator, Metric } from "../types";
import { fixed } from "./formats";
import { L, term } from "./i18n";
import { derivedIndicatorRows, metricPrecision } from "./sensor-links";

/** Every reading of a kind uses the same number of decimals, so they line up (18.0 beside 16.1, never 18 beside 16.12). */
export function readingValue(metric: Metric): { number: number | null; text: string } {
  const raw = metric.value.replace(/,/g, "").trim();
  const numeric = raw && Number.isFinite(Number(raw)) ? Number(raw) : null;
  const digits = metricPrecision(metric.key);
  // The rain sensor answers in a word, and the layer below keeps it in Korean.
  const word = raw === "감지" ? L("감지", "Yes") : raw === "미감지" ? L("미감지", "No") : metric.value;
  return { number: numeric, text: numeric === null ? word : fixed(numeric, digits) };
}

/** What several sensors say together. None of these has a range of its own, so none is called normal. */
export function BalancePanel({ indicator, zoneMetrics, connected = true }: { indicator: DerivedIndicator | undefined; zoneMetrics: Metric[]; connected?: boolean }) {
  if (!indicator) return null;
  const rows = derivedIndicatorRows(indicator, zoneMetrics);
  const held = rows.filter((r) => r.held).length;
  return (
    <details className={`con-fold con-balance ${connected ? "" : "is-stale"}`}>
      <summary><span>{L("환경 균형", "Environment balance")}</span><small>{!connected ? L("마지막 값으로 계산", "From the last values") : held ? L(`계산값 ${rows.length}개, 보류 ${held}개`, `${rows.length} values, ${held} on hold`) : L(`계산값 ${rows.length}개`, `${rows.length} values`)}</small></summary>
      <dl>
        {rows.map((r) => (
          <div key={r.key}>
            <dt>{term(r.label)}</dt>
            <dd>{!r.held && <b>{r.value}</b>}{r.statusLabel && <small className={r.held || r.status !== "normal" ? "is-attention" : undefined}>{r.statusLabel}</small>}</dd>
          </div>
        ))}
      </dl>
      <p className="con-panel-note">{L("관련 센서를 함께 계산한 참고값이며 등록한 기준은 없습니다. 하루 광량은 지금 빛이 오늘 6시부터 이어졌다고 보고 최대 12시간까지 셈했습니다. 근권 고온 노출은 근권 온도가 18 °C를 넘은 만큼에 시간을 곱한 값입니다.", "Reference values worked out from related sensors; none has a registered range. The daily light assumes the present light since 06:00 today, up to 12 hours. Root-zone heat exposure is the degrees above 18 °C times minutes.")}</p>
    </details>
  );
}
