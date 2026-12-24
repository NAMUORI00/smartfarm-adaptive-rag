import type { Alert, CultivationStrategyThreshold, DashboardSnapshot, Metric } from "../../types";
import { bandGauge, sparklineSamples } from "../sensor-links.ts";
import type { BandGauge } from "../sensor-links";
import type { SensorTrendSample } from "../../sensor-trends";
import { L } from "../i18n.ts";
import { shortStamp } from "../time-format.ts";
import { labelWidth } from "./plan-geometry.ts";

/**
 * One reading as every screen of the console shows it: its value, whether the
 * sensor itself is in doubt, where it stands against the farm's own range, and
 * how it moved over the last hour. A reading without a registered range is
 * said to have none; it is never judged.
 */
export type ReadingState = "ok" | "low" | "high" | "suspect" | "stale" | "none";

export type Reading = {
  metric: Metric;
  key: string;
  zoneId: string | null;
  value: number;
  state: ReadingState;
  lower: number | null;
  upper: number | null;
  gauge: BandGauge | null;
};

type Threshold = Pick<CultivationStrategyThreshold, "metric" | "lower" | "upper">;

/** True when the sensor behind a reading is in doubt: its own quality mark, or an open sensor alert for that zone's room temperature. */
export function sensorInDoubt(metric: Pick<Metric, "key" | "zoneId" | "quality">, alerts: Pick<Alert, "kind" | "zoneId" | "status">[] = []): boolean {
  if (metric.quality && metric.quality !== "good" && metric.quality !== "stale") return true;
  return metric.key === "air_temperature_c" && alerts.some((a) => a.kind === "sensor_health" && a.status !== "resolved" && a.zoneId === metric.zoneId);
}

export function reading(metric: Metric, thresholds: Threshold[], alerts: Alert[] = [], connected = true): Reading {
  const range = thresholds.find((t) => t.metric === metric.key);
  const lower = range?.lower ?? null, upper = range?.upper ?? null;
  const value = Number(metric.value);
  const state: ReadingState =
    sensorInDoubt(metric, alerts) ? "suspect"
    : !connected || metric.quality === "stale" ? "stale"
    : lower === null && upper === null ? "none"
    : lower !== null && value < lower ? "low"
    : upper !== null && value > upper ? "high"
    : "ok";
  return { metric, key: metric.key, zoneId: metric.zoneId ?? null, value, state, lower, upper, gauge: state === "suspect" ? null : bandGauge(value, lower, upper) };
}

/** Every reading of the snapshot, by zone and key. */
export function readingTable(snapshot: DashboardSnapshot | null, thresholds: Threshold[], connected = true): Map<string, Reading> {
  const out = new Map<string, Reading>();
  for (const m of snapshot?.metrics ?? []) out.set(`${m.zoneId ?? ""}:${m.key}`, reading(m, thresholds, snapshot?.alerts ?? [], connected));
  return out;
}

export function history(snapshot: DashboardSnapshot | null, zoneId: string, key: string, max = 400): SensorTrendSample[] {
  return sparklineSamples(snapshot?.telemetryByZone ?? {}, zoneId, key, snapshot?.metrics ?? [], max);
}

/**
 * Which rows of a zone's readings stand first: the ones that ask for a look,
 * then the few a farmer always checks, each kind in the order it came.
 */
export function leadRows<T>(rows: readonly T[], { first, asks }: { first: (row: T) => boolean; asks: (row: T) => boolean }): { lead: T[]; rest: T[] } {
  const lead = [...rows.filter(asks), ...rows.filter((row) => first(row) && !asks(row))];
  return { lead, rest: rows.filter((row) => !lead.includes(row)) };
}

/** Since when the record goes and how much of it there is, said from the samples themselves. */
export const recordText = (samples: readonly Pick<SensorTrendSample, "time">[]): string =>
  samples.length > 1 ? L(`${shortStamp(samples[0].time)}부터 ${samples.length}개`, `${samples.length} since ${shortStamp(samples[0].time)}`) : L("없음", "None");

/**
 * How far a reading moved over a period ending at its last sample, or null
 * when the record does not reach back that far. A sensor that was in doubt is
 * believed only from `since` on: a faulty 65.0 that became 18.0 is a repair,
 * not a change of the air.
 */
export function change(all: readonly SensorTrendSample[], ms = 3600_000, since: string | null = null): number | null {
  const samples = since ? all.filter((p) => Date.parse(p.time) >= Date.parse(since)) : all;
  if (samples.length < 2) return null;
  const last = samples[samples.length - 1];
  const target = Date.parse(last.time) - ms;
  if (Date.parse(samples[0].time) > target + ms * 0.25) return null;
  const from = samples.reduce((best, p) => (Math.abs(Date.parse(p.time) - target) < Math.abs(Date.parse(best.time) - target) ? p : best));
  return last.value - from.value;
}

/** The range one chart shows: the values and the registered range, never so narrow that a flat line fills the box with noise. */
export function domain(values: number[], digits: number, extra: number[] = []): [number, number] {
  const all = [...values, ...extra].filter(Number.isFinite);
  if (!all.length) return [0, 1];
  let lo = Math.min(...all), hi = Math.max(...all);
  const least = Math.max(10 ** -digits * 6, Math.abs((lo + hi) / 2) * 0.02);
  if (hi - lo < least) { const mid = (lo + hi) / 2; lo = mid - least / 2; hi = mid + least / 2; }
  const pad = (hi - lo) * 0.12;
  const floor = Math.min(...all) >= 0;
  lo -= pad; hi += pad;
  return [floor && lo < 0 ? 0 : lo, hi];
}

/** The usual distance between two samples, in ms (0 when there are fewer than two). A much longer one is a hole in the record. */
export function spacingOf(samples: readonly Pick<SensorTrendSample, "time">[]): number {
  const gaps = samples.slice(1).map((p, i) => Date.parse(p.time) - Date.parse(samples[i].time)).filter((g) => g > 0).sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? 0;
}

/** Round tick values inside a range: 2 to 6 of them on a 1, 2, 5 step. */
export function ticks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) ?? 10 * mag;
  const at = (size: number) => {
    const out: number[] = [];
    for (let v = Math.ceil(lo / size) * size; v <= hi + size * 1e-6; v += size) out.push(Number(v.toFixed(10)));
    return out;
  };
  // One lone tick says nothing about scale: a low chart then takes the next finer step, 2 under 5 and never 1, which would crowd it.
  const marks = at(step);
  return marks.length > 1 ? marks : at(step / (/^5/.test(String(step / mag)) ? 2.5 : 2));
}

/** Whole-hour marks (farm time, UTC+9) inside a period, thinned to at most `max`. */
export function hourTicks(t0: number, t1: number, max = 8): number[] {
  const HOUR = 3600_000, zone = 9 * HOUR;
  const step = [1, 2, 3, 4, 6, 12, 24].find((h) => (t1 - t0) / (h * HOUR) <= max) ?? 24;
  const size = step * HOUR;
  const out: number[] = [];
  for (let t = Math.ceil((t0 + zone) / size) * size - zone; t <= t1; t += size) out.push(t);
  return out;
}

/* ------------------------------------------------------ zones and their names */

/** A zone's own colour and stroke on every chart (charts.css): its place in the layout, the third dashed, three more dotted. */
export const zoneSlot = (index: number): number => (index % 6) + 1;

/**
 * How wide a column headed by zone names must be for the longest of them to
 * stand on two lines, broken at a space where it has one: never under `least`,
 * which holds a short name on one line, nor over `most`, past which a name
 * takes a third line. In the unit `size` is in.
 */
export function nameRoom(names: readonly string[], size: number, least: number, most: number): number {
  const wide = (text: string) => labelWidth(text, size) * 1.06;
  const two = (name: string) => {
    const words = name.trim().split(/\s+/);
    // A name without a space breaks anywhere, a letter to spare on either line.
    if (words.length < 2) return wide(name) / 2 + size;
    return Math.min(...words.slice(1).map((_, i) => Math.max(wide(words.slice(0, i + 1).join(" ")), wide(words.slice(i + 1).join(" ")))));
  };
  return Math.min(most, Math.max(least, ...names.map((n) => (wide(n) <= least ? 0 : two(n)))));
}

/** A label cut to a width with its cut shown; whole when it fits. */
export function shortened(text: string, width: number, size: number): string {
  if (labelWidth(text, size) <= width) return text;
  let end = text.length;
  while (end > 1 && labelWidth(`${text.slice(0, end)}…`, size) > width) end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
}

/** Where labels stand so that none touches the next, for heights in rising order: each at its own, and those too close as one block about the middle of theirs. */
export function spread(heights: readonly number[], gap: number): number[] {
  const blocks: { from: number; count: number }[] = [];
  for (const y of heights) {
    let block = { from: y, count: 1 };
    for (let last = blocks[blocks.length - 1]; last && last.from + last.count * gap > block.from; last = blocks[blocks.length - 1]) {
      const count = last.count + block.count;
      block = { from: (last.from * last.count + (block.from - last.count * gap) * block.count) / count, count };
      blocks.pop();
    }
    blocks.push(block);
  }
  return blocks.flatMap((b) => Array.from({ length: b.count }, (_, i) => b.from + i * gap));
}
