import "./charts.css";
import { useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import type { SensorTrendSample } from "../../sensor-trends";
import { L } from "../i18n";
import { shortStamp, stamp } from "../time-format";
import { labelWidth } from "./plan-geometry";
import { domain, hourTicks, shortened, spacingOf, spread, ticks } from "./readings";

/**
 * The console's charts. One chart shows one reading on one scale, for every
 * zone at once; charts stacked over each other share the time under the
 * pointer, so a moment reads down the page. Colours and strokes are the
 * zones' own (zoneSlot) on every screen. Text never takes a line's colour: a
 * short stroke beside it says whose it is.
 */
export type ChartSeries = { id: string; label: string; /** The zone's place in the layout, on every chart. */ slot: number; points: readonly SensorTrendSample[] };
export type ChartMark = { id: string; at: string; label: string };

/** The shared left and right margins, so stacked charts and lanes line up. */
export const CHART_LEFT = 56, CHART_RIGHT = 104;
/** Between a line's end and what is written after it. */
export const END_GAP = 12;
/** The right margin that holds these words whole, up to 168; past that a name is cut, a value never. */
export const rightRoom = (words: readonly string[]): number => Math.min(168, Math.max(CHART_RIGHT, END_GAP + 4 + Math.ceil(Math.max(0, ...words.map((w) => labelWidth(w, 13))) * 1.06)));

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

export const clock = (t: number | string) => stamp(typeof t === "number" ? new Date(t).toISOString() : t).slice(11, 16);

/** The sample nearest a moment, or null when none lies within `within` ms of it. */
export function nearest(points: readonly SensorTrendSample[], at: number, within = Infinity): SensorTrendSample | null {
  let best: SensorTrendSample | null = null, gap = Infinity;
  for (const p of points) { const d = Math.abs(Date.parse(p.time) - at); if (d < gap) { best = p; gap = d; } }
  return gap <= within ? best : null;
}

export function LineKey({ slot }: { slot: number }) {
  return <i className={`con-linekey is-z${slot}`} aria-hidden="true" />;
}

export function LineChart({ title, unit, digits, series, lower = null, upper = null, t0, t1, height = 180, cursor, onCursor, hours = true, marks = [], note, compact = false, room = CHART_RIGHT }: {
  title: string; unit: string; digits: number; series: ChartSeries[]; lower?: number | null; upper?: number | null;
  t0: number; t1: number; height?: number; cursor: number | null; onCursor: (t: number | null) => void;
  /** Print the hours under this chart (the last of a stack). */
  hours?: boolean; marks?: ChartMark[]; note?: ReactNode;
  /** Without the end labels and with a narrow left margin, for small places. */
  compact?: boolean;
  /** The right margin, where a longer name than usual ends a line (rightRoom). */
  room?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const left = compact ? 40 : CHART_LEFT, right = compact ? 12 : room, top = 10, bottom = hours ? 24 : 8;
  const w = Math.max(0, width - left - right), h = height - top - bottom;
  const drawn = series.filter((s) => s.points.length > 1);
  const values = drawn.flatMap((s) => s.points.map((p) => p.value));
  const range = [lower, upper].filter((v): v is number => v !== null);
  const [lo, hi] = domain(values, digits, range);
  const X = (t: number) => left + ((t - t0) / Math.max(1, t1 - t0)) * w;
  const Y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * h;
  const path = (points: readonly SensorTrendSample[]) => {
    const gap = spacingOf(points) * 3.5;
    // A level line stands on whole pixels: two zones that read the same stay two colours and do not blend into a third.
    const level = points.every((p) => p.value === points[0].value), at = (v: number) => (level ? Math.round(Y(v)) : Y(v));
    let d = "";
    points.forEach((p, i) => {
      const t = Date.parse(p.time);
      if (t < t0 || t > t1) return;
      const joined = d && i > 0 && t - Date.parse(points[i - 1].time) <= gap;
      d += `${joined ? "L" : "M"}${X(t).toFixed(1)} ${at(p.value).toFixed(1)}`;
    });
    return d;
  };
  // Every moment any series has a sample: the crosshair and the arrow keys stop there.
  const moments = [...new Set(drawn.flatMap((s) => s.points.map((p) => Date.parse(p.time))))].filter((t) => t >= t0 && t <= t1).sort((a, b) => a - b);
  const snap = (t: number) => moments.reduce((best, m) => (Math.abs(m - t) < Math.abs(best - t) ? m : best), moments[0] ?? t);
  // Only the chart the arrow keys move in is read out: the ones that follow it, and a passing pointer, stay silent.
  const [keyed, setKeyed] = useState(false);
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    setKeyed(false);
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onCursor(moments.length ? snap(t0 + Math.max(0, Math.min(1, (x - left) / Math.max(1, w))) * (t1 - t0)) : null);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!moments.length) return;
    const i = cursor === null ? moments.length - 1 : moments.indexOf(snap(cursor));
    const next = e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowRight" ? i + 1 : e.key === "Home" ? 0 : e.key === "End" ? moments.length - 1 : null;
    if (e.key === "Escape") { onCursor(null); return; }
    if (next === null) return;
    e.preventDefault();
    setKeyed(true);
    onCursor(moments[Math.max(0, Math.min(moments.length - 1, next))]);
  };
  const near = (s: ChartSeries, t: number) => nearest(s.points, t, spacingOf(s.points) * 2);
  const at = cursor === null || !drawn.length ? null : cursor;
  const rows = at === null ? [] : drawn.map((s) => ({ s, p: near(s, at) }));
  // End labels stand at their lines and step apart when they would touch.
  const ends = drawn.map((s) => { const p = s.points[s.points.length - 1]; return { s, v: p.value, y: Math.round(Y(p.value)), at: 0 }; }).sort((a, b) => a.y - b.y);
  spread(ends.map((e) => e.y), 17).forEach((at, i) => { ends[i].at = at; });
  const shift = ends.length ? Math.max(0, ends[ends.length - 1].at - (top + h)) - Math.max(0, top - ends[0].at) : 0;
  const yTicks = ticks(lo, hi, Math.max(2, Math.floor(h / 38)));
  const say = (s: ChartSeries, v: number) => `${s.label} ${v.toFixed(digits)}${unit && ` ${unit}`}`;
  const said = drawn.map((s) => say(s, s.points[s.points.length - 1].value)).join(", ");
  const boxRight = at !== null && X(at) > left + w * 0.62;
  return (
    <div className={`con-chart ${compact ? "is-compact" : ""}`} ref={ref} tabIndex={0} role="group" aria-label={L(`${title} 변화. ${said ? `마지막 기록 ${said}` : "기록 없음"}. 왼쪽, 오른쪽 화살표로 시각을 옮깁니다`, `${title} over time. ${said ? `Last on record ${said}` : "No record"}. Move the time with the left and right arrows`)} onKeyDown={onKey} onBlur={() => { setKeyed(false); onCursor(null); }}>
      {width > 0 && (
        <svg width={width} height={height} aria-hidden="true" onPointerMove={onMove} onClick={onMove} onPointerLeave={() => onCursor(null)}>
          {(lower !== null || upper !== null) && (
            <g>
              <rect x={left} width={w} y={Y(upper ?? hi)} height={Math.max(0, Y(lower ?? lo) - Y(upper ?? hi))} className="con-chart-band" />
              {range.map((v) => <line key={v} x1={left} x2={left + w} y1={Y(v)} y2={Y(v)} className="con-chart-bandline" />)}
            </g>
          )}
          {yTicks.map((v) => <g key={v}><line x1={left} x2={left + w} y1={Y(v)} y2={Y(v)} className="con-chart-grid" /><text x={left - 9} y={Y(v) + 4.5} textAnchor="end">{v.toFixed(yTicks.every((n) => Math.abs(n - Math.round(n)) < 1e-9) ? 0 : digits)}</text></g>)}
          {hourTicks(t0, t1, Math.max(3, Math.floor(w / 90))).map((t) => <g key={t}><line x1={X(t)} x2={X(t)} y1={top} y2={top + h} className="con-chart-grid is-hour" />{hours && <text x={Math.min(X(t), width - 18)} y={height - 6} textAnchor="middle">{clock(t)}</text>}</g>)}
          {marks.map((m) => { const t = Date.parse(m.at); return t >= t0 && t <= t1 ? <line key={m.id} x1={X(t)} x2={X(t)} y1={top} y2={top + h} className="con-chart-mark" /> : null; })}
          {/* The first zone is drawn wider and underneath, so two zones that read the same both stay in sight. */}
          {drawn.map((s, i) => <path key={s.id} d={path(s.points)} className={`con-chart-line is-z${s.slot} ${i === 0 && drawn.length > 1 ? "is-under" : ""}`} />)}
          {!compact && ends.map((e) => (
            <g key={e.s.id}>
              <circle cx={X(Math.min(t1, Date.parse(e.s.points[e.s.points.length - 1].time)))} cy={e.y} r={4} className={`con-chart-dot is-z${e.s.slot}`} />
              <text x={left + w + END_GAP} y={e.at - shift + 4.5} className="con-chart-end"><tspan className="con-chart-end-name">{shortened(e.s.label, right - END_GAP - labelWidth(` ${e.v.toFixed(digits)}`, 14) * 1.06 - 4, 13)}</tspan> <tspan className="con-chart-end-value">{e.v.toFixed(digits)}</tspan></text>
            </g>
          ))}
          {at !== null && <line x1={X(at)} x2={X(at)} y1={top} y2={top + h} className="con-chart-cursor" />}
          {rows.map(({ s, p }) => p && <circle key={s.id} cx={X(Date.parse(p.time))} cy={Y(p.value)} r={4} className={`con-chart-dot is-z${s.slot}`} />)}
        </svg>
      )}
      {!drawn.length && <p className="con-chart-none">{note ?? L("이 기간의 기록이 없습니다.", "No record in this period.")}</p>}
      {at !== null && rows.some((x) => x.p) && (
        <div className="con-chart-tip" aria-hidden="true" style={boxRight ? { right: width - X(at) + 10 } : { left: X(at) + 10 }}>
          <time>{shortStamp(new Date(at).toISOString())}</time>
          {rows.map(({ s, p }) => <span key={s.id}><LineKey slot={s.slot} /><b>{p ? p.value.toFixed(digits) : "-"}</b>{s.label}</span>)}
        </div>
      )}
      <span className="con-sr" role="status" aria-live="polite">{at !== null && keyed ? `${title} ${shortStamp(new Date(at).toISOString())}, ${rows.map(({ s, p }) => (p ? say(s, p.value) : `${s.label} ${L("값 없음", "none")}`)).join(", ")}` : ""}</span>
    </div>
  );
}

/** A reading's last hours as a bare line, for a table cell. */
export function Spark({ points, width = 96, height = 26, lower = null, upper = null, digits = 1 }: { points: readonly SensorTrendSample[]; width?: number; height?: number; lower?: number | null; upper?: number | null; digits?: number }) {
  if (points.length < 3) return <span className="con-spark is-none" style={{ width, height }} aria-hidden="true" />;
  const [lo, hi] = domain(points.map((p) => p.value), digits, [lower, upper].filter((v): v is number => v !== null));
  const t0 = Date.parse(points[0].time), t1 = Date.parse(points[points.length - 1].time);
  const X = (p: SensorTrendSample) => 1 + ((Date.parse(p.time) - t0) / Math.max(1, t1 - t0)) * (width - 6), Y = (v: number) => 3 + (1 - (v - lo) / (hi - lo)) * (height - 6);
  const last = points[points.length - 1];
  return (
    <svg className="con-spark" width={width} height={height} aria-hidden="true">
      {lower !== null && upper !== null && <rect x={0} width={width} y={Y(upper)} height={Math.max(0, Y(lower) - Y(upper))} className="con-chart-band" />}
      <path d={points.map((p, i) => `${i ? "L" : "M"}${X(p).toFixed(1)} ${Y(p.value).toFixed(1)}`).join("")} className={"con-chart-line is-spark"} />
      <circle cx={X(last)} cy={Y(last.value)} r={2.5} className={"con-chart-dot is-spark"} />
    </svg>
  );
}
