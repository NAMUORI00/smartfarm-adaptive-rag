import type { FarmLayout } from "../../farm-spatial";
import { L, place } from "../i18n.ts";

/**
 * The plan is drawn at the size of its box, never scaled: a 13px label is
 * 13px on every screen, and a larger screen gives the racks room for more
 * words instead of larger ones. Everything here is plain arithmetic so it can
 * be tested without a browser.
 */
export type PlanDetail = "full" | "tiers" | "small";
export type PlanGeometry = {
  w: number;
  h: number;
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  /** From the house to the box at its left and right, where the side vents and the fans stand. */
  side: number;
  house: { x: number; y: number; w: number; h: number };
  rackW: number;
  rackH: number;
  /** Plant rooms stand beside the end wall, or under the house when the box is narrow. */
  rooms: "right" | "below";
  room: { w: number; h: number; tank: boolean };
  detail: PlanDetail;
};

export const TILE = 38;
/** Outside the walls: a row of roof devices above and below, the side vent at the left, the fan at the right. */
const TOP = 57, BOTTOM = 57, SIDE = 72, SIDE_LEAST = 60;
export const ROOM_HEAD = 30, ROOM_ROW = 40, ROOM_TANK = 34;
const ROOM_H = ROOM_HEAD + ROOM_ROW * 3 + 8;
/** Beside the house the plant rooms are as wide as they like, or as narrow as their words allow. */
const ROOM_W = 184, ROOM_W_LEAST = 150, EDGE = 16;
const CELL_MIN = 70, CELL_MAX = 310, ROW_MIN = 115, ROW_MAX = 290;
/** The aisle between racks: enough for a label over a rack and for a person on the drawing. */
const AISLE_X = 14, AISLE_Y = 32;

export function gridOf(layout: Pick<FarmLayout, "beds">) {
  const xs = [...new Set(layout.beds.map((b) => b.position.x))].sort((a, b) => a - b);
  const zs = [...new Set(layout.beds.map((b) => b.position.z))].sort((a, b) => a - b);
  const cell = new Map(layout.beds.map((b) => [b.id, { col: xs.indexOf(b.position.x), row: zs.indexOf(b.position.z) }]));
  return { cols: xs.length, rows: zs.length, cell };
}

export function planGeometry(boxW: number, boxH: number, cols: number, rows: number): PlanGeometry {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  // The machines are worth seeing at once: their rooms stand beside the house as long as a rack keeps its words.
  const beside = (room: number) => (boxW - SIDE * 2 - room - EDGE) / cols;
  const roomW = beside(ROOM_W) >= 96 ? ROOM_W : ROOM_W_LEAST;
  const rooms = beside(roomW) >= 92 ? "right" : "below";
  // A narrow box takes from the sides first, then from the racks.
  const side = Math.round(clamp((boxW - 78 * cols) / 2, SIDE_LEAST, SIDE));
  const freeW = rooms === "right" ? beside(roomW) : (boxW - side * 2) / cols;
  const cellW = Math.floor(clamp(freeW, CELL_MIN, CELL_MAX));
  const under = rooms === "below" ? ROOM_H + 20 : 0;
  const cellH = Math.floor(clamp((boxH - TOP - BOTTOM - under) / rows, ROW_MIN, ROW_MAX));
  const houseW = cellW * cols, houseH = cellH * rows;
  const w = Math.max(boxW, side * 2 + houseW + (rooms === "right" ? roomW + EDGE : 0));
  const h = Math.max(boxH, TOP + houseH + BOTTOM + under);
  // What the box has over is shared left and right, and the drawing keeps to the top half of what is left over in height.
  const used = side * 2 + houseW + (rooms === "right" ? roomW + EDGE : 0);
  const x = side + Math.round(Math.max(0, w - used) / 2);
  const y = TOP + Math.round(Math.max(0, h - (TOP + houseH + BOTTOM + under)) / 2);
  const rackW = cellW - AISLE_X, rackH = cellH - AISLE_Y;
  const roomRoom = houseH / 2 - 10;
  return {
    w, h, cols, rows, cellW, cellH, side,
    house: { x, y, w: houseW, h: houseH },
    rackW, rackH, rooms,
    room: { w: rooms === "right" ? roomW : Math.floor((houseW - 16) / 2), h: rooms === "right" && roomRoom >= ROOM_H + ROOM_TANK ? ROOM_H + ROOM_TANK : ROOM_H, tank: rooms === "right" && roomRoom >= ROOM_H + ROOM_TANK },
    detail: rackW >= 140 && rackH >= 128 ? "full" : rackW >= 70 ? "tiers" : "small",
  };
}

/** Rough width of a label in the console's face: Hangul is nearly square, Latin letters and figures narrower. */
export function labelWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) em += /[ᄀ-ᇿ㄰-㆏가-힯一-鿿]/.test(ch) ? 0.87 : ch === " " ? 0.24 : /[ilI.,:'|]/.test(ch) ? 0.28 : /[mwMW]/.test(ch) ? 0.86 : 0.58;
  return em * size;
}

/** The first wording that fits, longest first; an empty string when none does. */
export function fitting(options: string[], width: number, size: number): string {
  return options.find((t) => t && labelWidth(t, size) <= width) ?? "";
}

/**
 * What the equipment rooms are called, all of them in one form: the longest
 * that every room has space for. Two rooms side by side under names of two
 * kinds ("Zone A equipment room", "Equipment room B") read as two kinds of room.
 */
export function roomNames(rooms: readonly { label: string; /** What is left of the head, in px. */ width: number }[]): { shown: string; /** The same with the word for what it is, for who hears it. */ said: string }[] {
  const forms = rooms.map(({ label }) => {
    const zone = place(label), letter = zone.replace(/^Zone /, "");
    return [L(`${label} 설비실`, `${zone} equipment room`), L("설비실", `Equipment room ${letter}`), L("설비실", `Room ${letter}`)];
  });
  const form = Math.max(0, ...rooms.map((r, i) => { const at = forms[i].findIndex((t) => labelWidth(t, 13) <= r.width); return at < 0 ? 2 : at; }));
  return forms.map((f) => ({ shown: f[form], said: L(f[0], f[Math.min(form, 1)]) }));
}

export type Box = { left: number; top: number; right: number; bottom: number };
/**
 * Where the card about a pointed thing goes: right of it, else left, else
 * under it or over it, and always whole inside the part of the drawing that
 * is on screen.
 */
export function cardPlace(at: Box, card: { w: number; h: number }, view: Box, gap = 10, edge = 8): { left: number; top: number } {
  const within = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const top = within(at.top, view.top + edge, view.bottom - edge - card.h), left = within(at.left, view.left + edge, view.right - edge - card.w);
  if (at.right + gap + card.w <= view.right - edge) return { left: at.right + gap, top };
  if (at.left - gap - card.w >= view.left + edge) return { left: at.left - gap - card.w, top };
  if (at.bottom + gap + card.h <= view.bottom - edge) return { left, top: at.bottom + gap };
  return { left, top: Math.max(view.top + edge, at.top - gap - card.h) };
}

/** The first of the places offered where a square mark covers nothing that is already there; else the one that covers least. */
export function clearSpot<T extends { x: number; y: number }>(offers: readonly T[], taken: readonly Box[], half = 10): T {
  const covered = (o: T) => taken.reduce((sum, b) => sum + Math.max(0, Math.min(o.x + half, b.right) - Math.max(o.x - half, b.left)) * Math.max(0, Math.min(o.y + half, b.bottom) - Math.max(o.y - half, b.top)), 0);
  let best = offers[0], least = Infinity;
  for (const o of offers) { const c = covered(o); if (c < least) { best = o; least = c; } if (!c) break; }
  return best;
}

/** Something that can be pressed, as it is drawn. What is large gives up a little of its edge to a small mark that has no floor left around it. */
export type Target = { id: string; box: Box; gives?: boolean };
/**
 * What is drawn small is pressed larger: each press area grows to `least` each
 * way, a pixel at a time on either side. It takes the bare floor first, then
 * floor another mark has taken as well, and last the edge of what gives way.
 * It never lies on another mark, so a press on any mark opens that mark. They
 * are served in the order given: the one with the least room around it first.
 */
export function pressAreas(targets: readonly Target[], least: number, view: { w: number; h: number }): Map<string, Box> {
  const areas = new Map(targets.map((t) => [t.id, { ...t.box }]));
  const meet = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  for (const { id, gives } of targets) {
    if (gives) continue;
    const b = areas.get(id)!;
    for (const round of ["floor", "shared", "edges"]) {
      const free = (s: Box) => s.left >= 0 && s.top >= 0 && s.right <= view.w && s.bottom <= view.h && targets.every((o) => o.id === id || (o.gives && round === "edges") || !meet(s, round === "floor" ? areas.get(o.id)! : o.box));
      for (let i = 0; i < least; i += 1) {
        if (b.bottom - b.top < least && free({ ...b, top: b.top - 1, bottom: b.top })) b.top -= 1;
        if (b.bottom - b.top < least && free({ ...b, top: b.bottom, bottom: b.bottom + 1 })) b.bottom += 1;
        if (b.right - b.left < least && free({ ...b, left: b.left - 1, right: b.left })) b.left -= 1;
        if (b.right - b.left < least && free({ ...b, left: b.right, right: b.right + 1 })) b.right += 1;
      }
    }
  }
  return areas;
}

/** Half a camera's plate, and how far its arrow reaches past it. */
export const CAMERA = 12, CAMERA_WAY = 6;
/** How high a camera hangs: outside the walls where the farm says, inside them in the aisle nearest to it, clear of the racks on either side. */
export function cameraY(row: number, { house, cellH, rows }: Pick<PlanGeometry, "house" | "cellH" | "rows">): number {
  if (row <= 0) return Math.round(house.y + row * cellH - 6);
  if (row >= rows) return Math.round(house.y + row * cellH + 10);
  return house.y + Math.round(row) * cellH + 10;
}

export type Spot = { x: number; y: number };
/** Where a person walks: the gaps between racks (x), the aisles between their rows (y), and round the inside of the wall. */
export type Lanes = { gaps: number[]; aisles: number[] };
export function walkLanes({ house, cellW, cellH, cols, rows }: Pick<PlanGeometry, "house" | "cellW" | "cellH" | "cols" | "rows">): Lanes {
  const edge = AISLE_X / 4;
  return {
    gaps: [house.x + edge, ...Array.from({ length: cols - 1 }, (_, i) => house.x + (i + 1) * cellW), house.x + house.w - edge],
    aisles: [house.y + 12.5, ...Array.from({ length: rows - 1 }, (_, i) => house.y + (i + 1) * cellH + 9.5), house.y + house.h - edge],
  };
}
/**
 * The day's walk as one line through its stops. It keeps to the aisles and the
 * gaps, as the person does, so it never runs over a rack or what is written on it.
 */
export function aisleWalk(stops: readonly Spot[], { gaps, aisles }: Lanes): Spot[] {
  const least = (list: number[], cost: (v: number) => number) => list.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  const within = (v: number, list: number[]) => Math.max(list[0], Math.min(list[list.length - 1], v));
  /** Where a stop comes to the nearest aisle or gap. */
  const meet = (p: Spot) => {
    const gap = { x: least(gaps, (v) => Math.abs(v - p.x)), y: within(p.y, aisles) }, aisle = { x: within(p.x, gaps), y: least(aisles, (v) => Math.abs(v - p.y)) };
    const far = (q: Spot) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    return far(gap) < far(aisle) ? { ...gap, along: "gap" } : { ...aisle, along: "aisle" };
  };
  // Of ways that are equally long, the one that turns nearest the next stop.
  const turn = (list: number[], from: number, to: number) => least(list, (v) => Math.abs(v - from) + 1.001 * Math.abs(v - to));
  const line: Spot[] = [];
  const go = (x: number, y: number) => { const last = line[line.length - 1]; if (last?.x !== x || last.y !== y) line.push({ x, y }); };
  stops.forEach((p, i) => {
    if (i) {
      const from = stops[i - 1], a = meet(from), b = meet(p);
      go(a.x, from.y); go(a.x, a.y);
      if (a.along !== b.along) go(a.along === "aisle" ? b.x : a.x, a.along === "aisle" ? a.y : b.y);
      else if (a.along === "aisle" && a.y !== b.y) { const x = turn(gaps, a.x, b.x); go(x, a.y); go(x, b.y); }
      else if (a.along === "gap" && a.x !== b.x) { const y = turn(aisles, a.y, b.y); go(a.x, y); go(b.x, y); }
      go(b.x, b.y); go(b.x, p.y);
    }
    go(p.x, p.y);
  });
  return line;
}

export type SpatialItem = { id: string; x: number; y: number };
/** The nearest item in the pressed direction, so arrow keys walk the plan the way the eye does. */
export function neighbour(items: SpatialItem[], from: SpatialItem, key: string): SpatialItem | null {
  const dir = key === "ArrowLeft" ? [-1, 0] : key === "ArrowRight" ? [1, 0] : key === "ArrowUp" ? [0, -1] : key === "ArrowDown" ? [0, 1] : null;
  if (!dir) return null;
  let best: SpatialItem | null = null, bestCost = Infinity;
  for (const it of items) {
    if (it.id === from.id) continue;
    const dx = it.x - from.x, dy = it.y - from.y;
    const along = dx * dir[0] + dy * dir[1], across = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0]);
    if (along < 6) continue;
    const cost = along + across * 2.4;
    if (cost < bestCost) { best = it; bestCost = cost; }
  }
  return best;
}
