import type { CropRow } from "./crop-rows";
import { L } from "../i18n.ts";

/**
 * The sums behind the two drawings of the crop screen: the racks from the
 * side, and the harvest schedule. Both are drawn at the size of their box and
 * never scaled, so a 13px word stays 13px. Plain arithmetic, tested without a
 * browser.
 */
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/* --------------------------------------------------------------- racks */
export type RackSheet = {
  /** Room at the left for the tier names. */
  left: number;
  /** Bed to bed, and one rack between the outer faces of its posts. */
  pitch: number;
  rackW: number;
  /** The bed numbers over the racks, one tier, and the legs under the lowest shelf. */
  headH: number;
  tierH: number;
  legH: number;
  /** The whole drawing of one zone. */
  w: number;
  h: number;
  /** The tallest a plant is drawn: what a tier has left over its two lines of words. */
  plantH: number;
};

export const POST = 4, BEAM = 4, BAG = 9;
export const TIER_NAME = 30;
/** Even the smallest seedling is drawn large enough to be seen as one, and still clear of the words over it; on a wall screen the grown ones stop before they turn into sticks. */
export const PLANT_MIN = 6, PLANT_MAX = 56;
const TIER_MIN = 58, TIER_MAX = 136, WORDS = 41;
/** Below this pitch a rack cannot carry its words, and the screen lists the beds instead: nine beds need a box of 900px. */
export const PITCH_MIN = 92;
export const racksFit = (w: number, beds: number) => (w - TIER_NAME) / Math.max(1, beds) >= PITCH_MIN;

/** One zone's racks in a box `w` wide, with `h` to spend on their height. */
export function rackSheet(w: number, h: number, beds: number, tiers: number): RackSheet {
  // A laptop's screen is wide and low: the racks give up their margins before their words.
  const tight = h < 320;
  const headH = tight ? 20 : 26, legH = tight ? 8 : 14;
  const pitch = Math.max(PITCH_MIN, (w - TIER_NAME) / Math.max(1, beds));
  const tierH = Math.floor(clamp((h - headH - legH - 2) / Math.max(1, tiers), TIER_MIN, TIER_MAX));
  const rackW = Math.floor(pitch - clamp(pitch * 0.075, 8, 18));
  return { left: TIER_NAME, pitch, rackW, headH, tierH, legH, w: Math.max(w, TIER_NAME + pitch * beds), h: headH + tierH * tiers + legH + 2, plantH: clamp(tierH - BEAM - BAG - WORDS, PLANT_MIN, PLANT_MAX) };
}

/** The left face of the nth rack. */
export const rackX = (s: Pick<RackSheet, "left" | "pitch" | "rackW">, i: number) => Math.round(s.left + i * s.pitch + (s.pitch - s.rackW) / 2);

/**
 * The plants of a tier from the side: one stem for every plant that is left,
 * spread evenly along the bags, each as tall as the crop is drawn. Plants with
 * room between them show three leaves; in a full tier the leaves close into
 * one canopy, every other plant a step lower. All stems are one path and all
 * leaves another, so a full tier is two shapes and not fifty.
 */
export function plants(count: number, x0: number, width: number, base: number, height: number): { stems: string; leaves: string; at: number[] } {
  const n = Math.max(0, Math.floor(count));
  if (!n || width <= 0 || height <= 0) return { stems: "", leaves: "", at: [] };
  const at = Array.from({ length: n }, (_, i) => x0 + (i + 0.5) * (width / n));
  // Half a leaf's width, in proportion to the plant. Where the leaves of neighbours would meet, the tier is a canopy.
  const step = width / n, broad = clamp(height * 0.24, 1.8, 8.5), dense = step < Math.max(8.5, broad * 2.2);
  const s = Math.min(dense ? broad : clamp(height * 0.2, 1.8, 7.5), width / 4);
  const reach = clamp(Math.min(height * 0.3, step * 0.5), 2, 12);
  // In a closed canopy every other plant stands a step lower, never so low that a gap shows between them.
  const lower = 1 - Math.min(0.2, (s * 0.7) / height);
  const f = (v: number) => v.toFixed(1);
  let stems = "", leaves = "";
  const leaf = (x: number, share: number, side: number) => {
    const lx = clamp(x + side * reach, x0 + s, x0 + width - s), y = base - height * share + s * 1.55;
    const w = side ? s * 0.95 : s, lean = side * w * 0.3, tip = y - w * 1.55, foot = y - w * 0.25, brow = y - w * 0.85;
    stems += side ? `M${f(x)} ${f(base)}Q${f(x + (lx - x) * 0.35)} ${f(y + (base - y) * 0.3)} ${f(lx)} ${f(y)}` : `M${f(x)} ${f(base)}V${f(y)}`;
    leaves += `M${f(lx)} ${f(foot)}C${f(lx - w * 0.5)} ${f(y + w * 0.35)} ${f(lx - w * 1.25)} ${f(y - w * 0.1)} ${f(lx - w + lean * 0.4)} ${f(brow)}`
      + `Q${f(lx + lean - w * 0.6)} ${f(tip)} ${f(lx + lean)} ${f(tip)}Q${f(lx + lean + w * 0.6)} ${f(tip)} ${f(lx + w + lean * 0.4)} ${f(brow)}`
      + `C${f(lx + w * 1.25)} ${f(y - w * 0.1)} ${f(lx + w * 0.5)} ${f(y + w * 0.35)} ${f(lx)} ${f(foot)}Z`;
  };
  at.forEach((x, i) => {
    if (dense) { leaf(x, i % 2 ? lower : 1, 0); return; }
    leaf(x, 0.66, -1); leaf(x, 0.66, 1); leaf(x, 1, 0);
  });
  return { stems, leaves, at };
}

/** Where nothing tells how big the plants are they are only counted: a short bare stem for each, no leaves. */
export const sprouts = (at: readonly number[], base: number) => at.map((x) => `M${x.toFixed(1)} ${base}v${-PLANT_MIN}`).join("");

/** A grow bag from the side: a long pillow with pressed ends. */
export function bag(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 6);
  return `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + h * 0.45}V${y + h - 1}H${x}V${y + h * 0.45}Q${x} ${y} ${x + r} ${y}Z`;
}

/* ------------------------------------------------------- arrow keys */
/**
 * Where an arrow key leads in the tiers, given as zones of rows of ids in the
 * order they are shown: along a row, up and down the rows, and past a zone's
 * last row into the next zone. The racks run beds across and shelves down; the
 * list on a phone runs the other way, and the same walk serves both.
 */
export function nextCell(zones: readonly (readonly (readonly string[])[])[], from: string, key: string): string | null {
  const rows = zones.flat();
  const r = rows.findIndex((row) => row.includes(from));
  if (r < 0) return null;
  const row = rows[r], c = row.indexOf(from);
  if (key === "ArrowLeft") return row[c - 1] ?? null;
  if (key === "ArrowRight") return row[c + 1] ?? null;
  if (key === "Home") return row[0];
  if (key === "End") return row[row.length - 1];
  const next = key === "ArrowUp" ? rows[r - 1] : key === "ArrowDown" ? rows[r + 1] : undefined;
  return next?.length ? next[Math.min(c, next.length - 1)] : null;
}

/* ------------------------------------------------------------ schedule */
const FARM = 9 * 3_600_000, DAY = 86_400_000;
/** The first moment of a month in farm time, `shift` months from the one `t` falls in. */
export function monthStart(t: number, shift = 0): number {
  const d = new Date(t + FARM);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, 1) - FARM;
}
const midnight = (date: string) => Date.parse(`${date}T00:00:00+09:00`);

export type Axis = { t0: number; t1: number };
/**
 * The schedule's time: from the oldest planting of the last half year (at
 * least two months back) to seven months ahead, further when a harvest is
 * registered later. Crops planted before it are cut at the edge and say their
 * date, so a crop from two years ago does not press this month flat.
 */
export function scheduleAxis(rows: Pick<CropRow, "plantedOn" | "to">[], now = Date.now()): Axis {
  const since = monthStart(now, -6);
  const recent = rows.map((r) => midnight(r.plantedOn)).filter((t) => Number.isFinite(t) && t >= since && t <= now);
  const last = rows.map((r) => (r.to ? midnight(r.to) : NaN)).filter(Number.isFinite);
  return {
    t0: Math.min(monthStart(now, -2), ...recent.map((t) => monthStart(t))),
    t1: Math.min(monthStart(now, 19), Math.max(monthStart(now, 8), ...last.map((t) => monthStart(t, 1)))),
  };
}

export type MonthTick = { t: number; at: number; label: string; year: boolean };
/** Month lines, thinned until each label has `room` px; January is always kept and carries the year. */
export function monthTicks({ t0, t1 }: Axis, width: number, room = 54): MonthTick[] {
  const months: { t: number; m: number; y: number }[] = [];
  for (let t = monthStart(t0); t < t1; t = monthStart(t, 1)) { const d = new Date(t + FARM); months.push({ t, m: d.getUTCMonth(), y: d.getUTCFullYear() }); }
  const each = width / Math.max(1, months.length);
  const step = [1, 2, 3, 6, 12].find((s) => each * s >= room) ?? 12;
  const english = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return months.filter(({ m }) => m % step === 0).map(({ t, m, y }) => ({ t, at: (t - t0) / (t1 - t0), label: m === 0 ? L(`${y}년`, String(y)) : L(`${m + 1}월`, english[m]), year: m === 0 }));
}

export type Bar = {
  /** Planting to today; `cut` when the planting lies before the axis. */
  grown: { from: number; to: number; cut: boolean } | null;
  /** The registered harvest dates, both days included. */
  window: { from: number; to: number } | null;
  /** The days gone by since the last registered day. */
  late: { from: number; to: number } | null;
  /** Harvests on record. */
  records: number[];
};

/** A crop on the schedule, as shares of its width (0 at the left edge, 1 at the right). */
export function scheduleBar(row: Pick<CropRow, "plantedOn" | "from" | "to" | "harvest" | "records">, axis: Axis, now = Date.now()): Bar {
  const share = (t: number) => clamp((t - axis.t0) / (axis.t1 - axis.t0), 0, 1);
  const start = midnight(row.plantedOn), from = row.from ? midnight(row.from) : NaN, end = row.to ? midnight(row.to) + DAY : NaN;
  return {
    grown: Number.isFinite(start) && start < now ? { from: share(start), to: share(now), cut: start < axis.t0 } : null,
    window: Number.isFinite(from) && Number.isFinite(end) && end > axis.t0 && from < axis.t1 ? { from: share(from), to: share(end) } : null,
    late: row.harvest.phase === "past" && Number.isFinite(end) ? { from: share(end), to: share(now) } : null,
    records: row.records.map((r) => Date.parse(r.at)).filter((t) => t >= axis.t0 && t <= axis.t1).map(share),
  };
}
