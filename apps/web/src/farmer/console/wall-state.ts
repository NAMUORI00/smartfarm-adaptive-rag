import { farmClock } from "../formats.ts";
import type { CropCycle, FarmLayout } from "../../farm-spatial";
import type { Alert, Metric } from "../../types";
import { alertMetricKey } from "../ai-brief.ts";
import type { BriefAnchor } from "../ai-brief";
import type { LogRow } from "./log-rows";
import { getLang, L } from "../i18n.ts";
import { stamp } from "../time-format.ts";
import { lasted } from "./brief-lines.ts";
import { byHarvest, harvestState } from "./harvest.ts";
import type { HarvestState } from "./harvest";
import { gridOf, labelWidth } from "./plan-geometry.ts";

/**
 * What the wall screen works out before it draws: how large a letter is on
 * this display, whether readings still arrive, what is open and for how long,
 * and how many lines each list may take. The wall never scrolls, so what does
 * not fit is counted, not hidden.
 */

/* ------------------------------------------------------------ the size */
/**
 * One unit is a hundredth of the width on a 16:9 display, so every size below
 * is a share of the wall and the same drawing fills a laptop and a 4K panel.
 * A display on its side is laid out in one column; a small window scrolls.
 */
export type WallShape = { shape: "wide" | "tall" | "small"; u: number };
export function wallShape(w: number, h: number): WallShape {
  const upright = h > w, u = upright ? Math.min(w / 63, h / 96) : Math.min(w / 100, h / 56.25);
  // No letter is under 13px, and below ten pixels a unit leaves no room for one that large.
  if (w < 900 || u < 10) return { shape: "small", u: 13 };
  return { shape: upright ? "tall" : "wide", u };
}

/* ------------------------------------------------------------ the clock */
const LONG_DATE = { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "long" } as const;
const DATE_KO = new Intl.DateTimeFormat("ko-KR", LONG_DATE), DATE_EN = new Intl.DateTimeFormat("en-GB", LONG_DATE);
/** "14:12" and "05", farm time. */
export function clockText(now: number): { time: string; seconds: string } {
  const [h, m, s] = farmClock(now).split(":");
  return { time: `${h}:${m}`, seconds: s };
}
/** "14:12:05" for a reading's own time; with its day when that was not today. */
export function secondStamp(at: string | null, now: number): string {
  const ms = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(ms)) return "-";
  const { time, seconds } = clockText(ms);
  const day = stamp(at).slice(5, 10);
  return `${day === stamp(new Date(now).toISOString()).slice(5, 10) ? "" : `${day} `}${time}:${seconds}`;
}
/** "12월 22일 화요일", "Tuesday 22 December". */
export const dateText = (now: number) => (getLang() === "ko" ? DATE_KO : DATE_EN).format(now);

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** "35초 전", "3분 전", "2시간 전", "3일 전". */
export function ago(ms: number): string {
  if (ms < MINUTE) { const n = Math.max(0, Math.floor(ms / SECOND)); return L(`${n}초 전`, `${n} s ago`); }
  if (ms < HOUR) { const n = Math.floor(ms / MINUTE); return L(`${n}분 전`, `${n} min ago`); }
  if (ms < DAY) { const n = Math.floor(ms / HOUR); return L(`${n}시간 전`, `${n} h ago`); }
  const n = Math.floor(ms / DAY);
  return L(`${n}일 전`, `${n} ${n === 1 ? "day" : "days"} ago`);
}
/**
 * How long something has stood, in the words of the briefing: "11일째", "5시간째".
 * The wall counts by the minute, so it counts from the minute printed beside
 * it: what began at 03:25 has stood two hours when the clock says 05:25.
 */
export const standing = (since: string | null | undefined, now: number): string => lasted(since, now + (Date.parse(since ?? "") % MINUTE || 0)) ?? "";

/* -------------------------------------------------------- the reception */
/**
 * Whether readings still come, judged by when a newer one last reached this
 * screen, so a clock that runs a little ahead or behind does not raise a
 * false alarm; and since when no value has moved, so a still screen can be
 * told from a dead one.
 */
export type Reception = {
  /** The newest reading's own time. */
  observedAt: string | null;
  /** When it reached this screen. */
  seenAt: number;
  values: string;
  /** Since when every value has stood still, as far as this screen has watched. */
  stillSince: number;
};
export const valuesOf = (metrics: Pick<Metric, "zoneId" | "key" | "value">[]) => metrics.map((m) => `${m.zoneId}:${m.key}=${m.value}`).join("|");

export function receive(before: Reception | null, observedAt: string | null, values: string, now: number): Reception {
  const at = observedAt ? Date.parse(observedAt) : NaN;
  if (!before?.observedAt) {
    // The first reading may already be old when the screen is opened.
    const seen = Number.isFinite(at) ? Math.min(now, at) : now;
    return { observedAt, seenAt: seen, values, stillSince: seen };
  }
  const newer = Number.isFinite(at) && at > Date.parse(before.observedAt);
  if (!newer && values === before.values) return before;
  return { observedAt: newer ? observedAt : before.observedAt, seenAt: newer ? now : before.seenAt, values, stillSince: values === before.values ? before.stillSince : now };
}

/**
 * Since when a reading's own sensor has been in doubt: its oldest open sensor
 * alert. One that names no reading is about the room temperature, as in
 * readings.ts. Null when the doubt comes from the reading's quality alone.
 */
export function doubtSince(alerts: readonly Pick<Alert, "id" | "kind" | "status" | "zoneId" | "occurredAt">[], key: string, zoneId: string): string | null {
  return alerts.filter((a) => a.kind === "sensor_health" && a.status !== "resolved" && (!a.zoneId || a.zoneId === zoneId) && (alertMetricKey(a.id) ?? "air_temperature_c") === key)
    .map((a) => a.occurredAt).filter((at): at is string => !!at).sort()[0] ?? null;
}

export type ReceptionState = "waiting" | "none" | "ok" | "late" | "lost";
export type Line = { connected: boolean; /** Until the first reply, good or bad. */ connecting: boolean };
export function receptionState(r: Reception | null, line: Line, staleAfterSeconds: number, now: number): ReceptionState {
  // Without a reading the farm is still being reached, could not be reached, or has none to send.
  if (!r?.observedAt) return line.connecting ? "waiting" : line.connected ? "none" : "lost";
  if (!line.connected) return "lost";
  return now - r.seenAt > staleAfterSeconds * SECOND ? "late" : "ok";
}
/** Said only after a minute without a change: two equal readings in a row mean nothing. */
export const stoodStill = (r: Reception | null, now: number) => (r && now - r.stillSince >= MINUTE ? r.stillSince : null);

/* ------------------------------------------------------------ the lists */
/** Events still open, urgent ones first and the oldest of a grade first. */
export const openEvents = (events: readonly LogRow[]) =>
  events.filter((e) => e.kind === "alert" && e.open).sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger") || Date.parse(a.at) - Date.parse(b.at));

const dayOf = (at: string | number) => stamp(new Date(at).toISOString()).slice(0, 10);
/** Device changes made today, latest first. */
export const changesToday = (events: readonly LogRow[], now: number) => events.filter((e) => e.kind === "control" && Number.isFinite(Date.parse(e.at)) && dayOf(e.at) === dayOf(now));

export type HarvestDue = { cycle: CropCycle; state: HarvestState };
/** Crops in their harvest window or past it, most pressing first, and what has been cut today. */
export function harvestToday(cycles: readonly CropCycle[], now: number): { due: HarvestDue[]; kg: number; plants: number; times: number } {
  const due = cycles.filter((c) => c.status === "growing").map((cycle) => ({ cycle, state: harvestState(cycle, now) }))
    .filter((d) => d.state.phase === "past" || d.state.phase === "now").sort((a, b) => byHarvest(a.state, b.state));
  const cut = cycles.flatMap((c) => c.harvests ?? []).filter((h) => Number.isFinite(Date.parse(h.harvested_at)) && dayOf(h.harvested_at) === dayOf(now));
  return { due, kg: Math.round(cut.reduce((n, h) => n + (h.weight_kg || 0), 0) * 1000) / 1000, plants: cut.reduce((n, h) => n + (h.removed_count || 0), 0), times: cut.length };
}

/**
 * How many lines a title takes in a column `width` units wide, broken between
 * its words as the browser breaks it. The rows are given their heights before
 * they are drawn, so the count is made from the same estimate of letters as
 * everything else on the wall.
 */
export function linesOf(text: string, size: number, width: number): number {
  let lines = 1, used = 0;
  for (const word of text.split(" ").filter(Boolean)) {
    const w = labelWidth(word, size), gap = used ? labelWidth(" ", size) : 0;
    if (used && used + gap + w > width) { lines += 1; used = w; } else used += gap + w;
  }
  return lines;
}

/** One list of the side column, in units: its head, its rows, and the line that counts the rest. An idle one has only the line that says there is nothing. */
export type WallList = { rows: number[]; head: number; rest: number; least: number; most: number; idle?: boolean };
const cost = (l: WallList, n: number) => l.head + l.rows.slice(0, n).reduce((a, b) => a + b, 0) + (n > 0 && n < l.rows.length ? l.rest : 0);
/**
 * How many rows each list prints in a column `room` units high. Every list
 * gets its least first; what is left goes round, one row at a time, in the
 * order the lists are read, and only then to the lines that say a list is
 * empty. If even the least does not fit, the last lists give up their rows
 * first and keep only their head, which then says how many.
 */
export function shareRows(room: number, lists: readonly WallList[]): number[] {
  const n = lists.map((l) => (l.idle ? 0 : Math.min(l.least, l.most, l.rows.length)));
  const total = () => lists.reduce((sum, l, i) => sum + cost(l, n[i]), 0);
  for (let i = lists.length - 1; i >= 0 && total() > room; i -= 1) while (n[i] > 0 && total() > room) n[i] -= 1;
  for (const idle of [false, true]) {
    for (let grew = true; grew; ) {
      grew = false;
      for (const [i, l] of lists.entries()) {
        if (!!l.idle !== idle || n[i] >= Math.min(l.most, l.rows.length)) continue;
        n[i] += 1;
        if (total() > room) n[i] -= 1; else grew = true;
      }
    }
  }
  return n;
}

/* ------------------------------------------------------------- the plan */
/**
 * The house from above, drawn for a reader three metres away: a bed's number
 * and harvest tag beside its four tiers, or over them where the cells are
 * taller than wide (a display on its side, a phone), four thick bars for the
 * tiers, and no machines, whose states stand in the table above. The walls
 * keep to the page's own margin, `edge` units from the side; below them there
 * is room for a camera that hangs outside.
 */
export type WallPlanGeometry = {
  w: number; h: number; cols: number; rows: number;
  house: { x: number; y: number; w: number; h: number };
  cellW: number; cellH: number;
  /** Over each row of racks: zone plates, pins, a sensor in doubt. */
  aisle: number;
  rackW: number; rackH: number;
  /** The bed's number and its harvest tag: a column of `numW` beside the tiers, as wide as the longest tag asks, or a head of `headH` over them. */
  stacked: boolean; numW: number; headH: number;
  tierH: number;
};
export function wallPlanGeometry(w: number, h: number, u: number, cols: number, rows: number, headLines: 1 | 2 = 1, tagW = 0, edge = 1.8): WallPlanGeometry {
  const side = Math.round(u * edge), top = Math.round(u * 1.2), foot = Math.round(u * 1.6);
  const house = { x: side, y: top, w: w - side * 2, h: h - top - foot };
  const cellW = house.w / Math.max(1, cols), cellH = house.h / Math.max(1, rows);
  const aisle = Math.min(u * 2.7, cellH * 0.36);
  const rackW = cellW - Math.min(u * 0.8, cellW * 0.12), rackH = Math.max(0, cellH - aisle - u * 0.5);
  const stacked = rackH > rackW * 0.8, headH = stacked ? Math.min(u * (headLines === 2 ? 4.4 : 2.7), rackH * 0.5) : 0;
  return { w, h, cols, rows, house, cellW, cellH, aisle, rackW, rackH, stacked, headH, numW: stacked ? 0 : Math.min(Math.max(u * 5.5, tagW), rackW * 0.54), tierH: (rackH - headH) / 4 };
}

export type WallSpot = { x: number; y: number };
/**
 * Where a numbered place stands on the wall plan. A bed has its own corner and
 * a doubtful thermometer its plate; a camera stands where it hangs; anything
 * else is said at its zone's name.
 */
export function wallSpot(anchor: BriefAnchor, spots: ReadonlyMap<string, WallSpot>): WallSpot | null {
  const own = anchor.kind === "bed" ? spots.get(`bed:${anchor.bedId}`)
    : anchor.kind === "device" ? spots.get(`device:${anchor.deviceKey}`)
    : anchor.kind === "camera" ? spots.get(`camera:${anchor.cameraId}`) ?? (anchor.bedId ? spots.get(`bed:${anchor.bedId}`) : undefined)
    : undefined;
  return own ?? spots.get(`zone:${anchor.zoneId}`) ?? null;
}
/** Marks that would lie on one another stand side by side: to the right, and where none may pass `right` on to the left. */
export function apart<T extends WallSpot>(marks: T[], size: number, right = Infinity): T[] {
  const out: T[] = [], most = right - size / 2;
  for (const m of marks) {
    // Touching is not covering: without the hair's breadth, a rounded sum would leave the width of a mark empty.
    const covers = (x: number) => out.some((q) => Math.abs(q.x - x) < size - 0.01 && Math.abs(q.y - m.y) < size - 0.01), from = Math.min(m.x, most);
    let x = from;
    while (covers(x)) x += size;
    if (x > most) for (x = from; covers(x); ) x -= size;
    out.push({ ...m, x });
  }
  return out;
}

/** The first cell of each zone, read from the top left: where its name plate hangs. */
export function zoneCorners(layout: Pick<FarmLayout, "beds" | "zones">): Map<string, { col: number; row: number }> {
  const { cell } = gridOf(layout);
  return new Map(layout.zones.flatMap((z) => {
    const first = layout.beds.filter((b) => b.zone_id === z.id).map((b) => cell.get(b.id)!).sort((a, b) => a.row - b.row || a.col - b.col)[0];
    return first ? [[z.id, first] as const] : [];
  }));
}
