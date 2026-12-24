/**
 * The bottom layer of Figure 1, worked out in screen pixels: a greenhouse cut
 * across, with its raised beds in four tiers, the camera on the ceiling rail,
 * the thermometer, the fan, and the water line from the pump through the
 * chiller to the racks; and beside it the shelf the growing guides stand on.
 * It is drawn as the equipment screen draws a zone and carries no value or
 * state. The lines that leave it start exactly where the arrows above are.
 * Plain arithmetic, tested without a browser.
 */
export type Pt = readonly [number, number];
export type Rect = { x: number; y: number; w: number; h: number };

/** A machine's plate, as on the equipment screen; the hatched soil under the ground line. */
export const PLATE = 38, SOIL = 9;
const HALF = PLATE / 2;
/** Outside the right wall: the fan and the duct it blows through. */
const FAN = PLATE + 6;
/** Between the eaves and the plates: the rail and the hanger. */
const HANG = 14;
const WATER = 10;

export type House = {
  w: number; h: number; ground: number; eaves: number;
  /** Outer faces of the walls. */ left: number; right: number;
  outer: string; inner: string;
  rail: { x1: number; x2: number; y: number };
  /** Centres of the plates. */
  camera: Pt; thermometer: Pt; fan: Pt; chiller: Pt; pump: Pt;
  /** What the camera has in view. */ view: Pt[];
  racks: Rect[]; tierH: number;
  /** Straight up from the camera and the thermometer, out through the roof. */ rising: Pt[][];
  /** Down through the roof and off to each machine it moves. */ command: { bus: Pt[]; branches: Pt[][] };
  pipe: Pt[][];
};

const round = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * `camera`, `thermometer` and `command` are where the arrows above stand;
 * `words` is the room kept beside the plates for a name and what it stands for.
 */
export function houseGeometry(input: { w: number; h: number; camera: number; thermometer: number; command: number; words: number; /** Clear sky over the ridge. */ sky?: number }): House {
  const { w, h, sky = 8 } = input, ground = h - SOIL - 1, left = 1, right = w - FAN;
  const half = (right - left) / 2, rise = clamp(half * 0.13, 22, 50), eaves = Math.round(rise + sky);
  const cx = (left + right) / 2, slope = rise / half, drop = 4 / Math.cos(Math.atan(slope));
  const ridge = eaves - rise, foot = ridge + drop + (half - 4) * slope;
  const row = eaves + HANG + HALF;
  // The racks start under whatever is taller, the plates or the words beside them.
  const header = eaves + HANG + Math.max(PLATE, input.words) + 8, top = header + WATER;
  const from = left + 16, to = input.command - 20, n = Math.max(2, Math.round((to - from) / (w > 600 ? 94 : 72)));
  const pitch = (to - from) / n, aisle = clamp(pitch * 0.17, 9, 18);
  const racks = Array.from({ length: n }, (_, i) => ({ x: Math.round(from + i * pitch), y: top, w: Math.round(pitch - aisle), h: ground - top }));
  // The machines stand between the command line and the right wall, the fan in the wall itself.
  const machineX = Math.round((input.command + right) / 2 + 5), pumpY = ground - HALF - 1;
  const fan: Pt = [w - HALF - 1, row], pump: Pt = [machineX, pumpY], chiller: Pt = [machineX, Math.round((row + pumpY) / 2 + 4)];
  const mid = (r: Rect) => Math.round(r.x + r.w / 2);
  return {
    w, h, ground, eaves, left, right,
    outer: `M${left} ${ground}V${eaves}L${round(cx)} ${round(ridge)}L${right} ${eaves}V${ground}`,
    inner: `M${left + 4} ${ground}V${round(foot)}L${round(cx)} ${round(ridge + drop)}L${right - 4} ${round(foot)}V${ground}`,
    rail: { x1: left + 10, x2: right - 10, y: eaves + 7 },
    camera: [input.camera, row], thermometer: [input.thermometer, row], fan, chiller, pump,
    view: [[input.camera - 8, row + HALF], [input.camera + 8, row + HALF], [Math.min(input.camera + Math.round(pitch * 1.6), to), ground], [left + 5, ground]],
    racks, tierH: (ground - top - LEGS) / TIERS,
    rising: [input.camera, input.thermometer].map((x) => [[x, row - HALF], [x, 0]]),
    command: {
      bus: [[input.command, 0], [input.command, pumpY]],
      branches: [[[input.command, row], [fan[0] - HALF, row]], [[input.command, chiller[1]], [machineX - HALF, chiller[1]]], [[input.command, pumpY], [machineX - HALF, pumpY]]],
    },
    pipe: [
      [[machineX, pumpY - HALF], [machineX, chiller[1] + HALF]],
      [[machineX, chiller[1] - HALF], [machineX, header], [mid(racks[0]), header], [mid(racks[0]), top]],
      ...racks.slice(1).map((r): Pt[] => [[mid(r), header], [mid(r), top]]),
    ],
  };
}

export const TIERS = 4, LEGS = 9;
/** How tall the plants of a tier are drawn, as a share of the room over its bag: beds are planted at different times. */
export const grown = (rack: number, tier: number) => 0.6 + 0.4 * (((rack * 7 + tier * 5) % 8) / 7);

export type Shelf = { boards: Rect[]; frame: Rect; books: (Rect & { tone: 0 | 1 | 2; lean: boolean })[] };

/**
 * The shelf of growing guides, `rows` boards high: spines of different widths
 * and heights, a gap here and there with one book leaning into it. The same
 * width always gives the same shelf.
 */
export function shelfGeometry(at: Rect, rows: number): Shelf {
  const BOARD = 3, POST = 3, clear = (at.h - BOARD * (rows + 1)) / rows;
  const boards = Array.from({ length: rows + 1 }, (_, i) => ({ x: at.x, y: round(at.y + i * (clear + BOARD)), w: at.w, h: BOARD }));
  const books: Shelf["books"] = [];
  let seed = 7;
  const next = (n: number) => { seed = (seed * 137 + 59) % 1021; return seed % n; };
  for (let r = 0; r < rows; r += 1) {
    const base = at.y + (r + 1) * (clear + BOARD), end = at.x + at.w - POST - 2;
    let x = at.x + POST + 2, run = 6 + next(7);
    while (x < end) {
      const w = 5 + next(6), h = round(clear * (0.62 + next(30) / 100));
      if (run <= 0) {
        // The book at the end of a row leans on it, and the shelf is empty for a hand's width.
        const lean = Math.round(h * 0.26) + w;
        if (x + lean + 10 < end) books.push({ x: x + 1, y: round(base - h), w, h, tone: 0, lean: true });
        x += lean + 8 + next(12);
        run = 7 + next(8);
        continue;
      }
      if (x + w > end) break;
      books.push({ x, y: round(base - h), w, h, tone: (next(5) === 0 ? 2 : next(3) === 0 ? 1 : 0) as 0 | 1 | 2, lean: false });
      x += w;
      run -= 1;
    }
  }
  return { boards, frame: at, books };
}
