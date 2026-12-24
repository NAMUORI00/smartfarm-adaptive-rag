import type { CultivationStrategyThreshold, DashboardSnapshot, Metric } from "../../types";
import type { SensorTrendSample } from "../../sensor-trends";
import { L } from "../i18n.ts";
import { history, sensorInDoubt } from "./readings.ts";

/**
 * Where a reading is heading: if it goes on as it has for the last two hours,
 * when it leaves the farm's own range. It speaks only of a steady move, and
 * only a few hours ahead: a value that wavers, slows down or turns back, or a
 * range that is further off than the record can tell, gets no forecast.
 */
export type Outlook = { bound: "upper" | "lower"; limit: number; /** Until it gets there. */ hours: number; /** What it moves by in an hour. */ perHour: number };

const HOUR = 3_600_000;
/** The record it is read from, and the least of it that will do. */
const WINDOW = 2 * HOUR, LEAST = 0.9 * HOUR, POINTS = 6;
/** How far ahead a straight line is believed. */
const AHEAD = 4;
/** How closely the points must lie to the line. */
const FIT = 0.85;

/** Least squares over time in hours: the slope, the value at the last point, and how much of the movement the line explains. */
function line(points: readonly SensorTrendSample[]): { slope: number; end: number; fit: number } | null {
  const t1 = Date.parse(points.at(-1)?.time ?? ""), xs = points.map((p) => (Date.parse(p.time) - t1) / HOUR), ys = points.map((p) => p.value);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0), sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0), syy = ys.reduce((s, y) => s + (y - my) ** 2, 0);
  if (!(sxx > 0) || !(syy > 0)) return null;
  const slope = sxy / sxx;
  return { slope, end: my - slope * mx, fit: (sxy * sxy) / (sxx * syy) };
}

export function outlook(samples: readonly SensorTrendSample[], lower: number | null, upper: number | null, digits: number): Outlook | null {
  const last = Date.parse(samples.at(-1)?.time ?? "");
  const recent = samples.filter((p) => Number.isFinite(p.value) && last - Date.parse(p.time) <= WINDOW);
  if (recent.length < POINTS || last - Date.parse(recent[0].time) < LEAST) return null;
  const all = line(recent), late = line(recent.slice(-Math.ceil(recent.length / 2)));
  if (!all || !late || all.fit < FIT) return null;
  // A move the display would hardly show is noise, and one that is dying down is a room settling.
  if (Math.abs(recent.at(-1)!.value - recent[0].value) < 3 * 10 ** -digits) return null;
  if (Math.sign(late.slope) !== Math.sign(all.slope) || Math.abs(late.slope) < Math.abs(all.slope) * 0.6) return null;
  const value = recent.at(-1)!.value, bound = all.slope > 0 ? "upper" : "lower", limit = bound === "upper" ? upper : lower;
  if (limit === null || (upper !== null && value > upper) || (lower !== null && value < lower)) return null;
  const perHour = Math.abs(late.slope) < Math.abs(all.slope) ? late.slope : all.slope, hours = (limit - value) / perHour;
  return hours >= 0 && hours <= AHEAD ? { bound, limit, hours, perHour } : null;
}

/** "약 40분", "약 2시간", "약 2시간 반": as roughly as it is known. */
export function aheadText(hours: number): string {
  if (hours < 0.75) { const min = Math.max(10, Math.round((hours * 60) / 10) * 10); return L(`약 ${min}분`, `about ${min} minutes`); }
  const half = Math.round(hours * 2) / 2, whole = Math.floor(half);
  if (half === whole) return L(`약 ${whole}시간`, `about ${whole} ${whole === 1 ? "hour" : "hours"}`);
  return L(`약 ${whole}시간 반`, `about ${whole} and a half hours`);
}

export type ZoneOutlook = Outlook & { zoneId: string; metric: Pick<Metric, "key" | "label" | "unit" | "value"> };
type Range = Pick<CultivationStrategyThreshold, "metric" | "lower" | "upper">;
/** Every reading of the farm that is on its way out of its range, the nearest first. A doubted sensor is not believed, and an old reading says nothing of now. */
export function outlooks(snapshot: DashboardSnapshot | null, thresholds: readonly Range[], digitsOf: (key: string) => number): ZoneOutlook[] {
  return (snapshot?.metrics ?? []).flatMap((m) => {
    const range = thresholds.find((t) => t.metric === m.key);
    if (!range || !m.zoneId || (m.quality && m.quality !== "good") || sensorInDoubt(m, snapshot?.alerts ?? [])) return [];
    const found = outlook(history(snapshot, m.zoneId, m.key), range.lower ?? null, range.upper ?? null, digitsOf(m.key));
    return found ? [{ ...found, zoneId: m.zoneId, metric: m }] : [];
  }).sort((a, b) => a.hours - b.hours);
}
