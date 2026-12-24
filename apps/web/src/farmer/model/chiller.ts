import * as T from "three";
import { L } from "../i18n";
import type { Build } from "./cues";
import { lampOn, STATUS } from "./cues";
import { drawFace, drawnCabinet, fromSheet, oneCoat, tone } from "./far";
import type { Face, Sheet } from "./far";
import { boltHead, box, cyl, cylZ, drawn, fuse, fx, group, join, live, M, metric, part, photo, pipe, plateOf, profile, rbox, route, scatter, sign, turned, v3 } from "./kit";

/**
 * The root-zone chiller: a packaged air-cooled water chiller of 3 to 5 HP. A
 * sheet-steel cabinet on a welded skid, an L-shaped condenser coil on the right
 * side and the back, two axial fans that throw the heat out at the top, and the
 * cold water leaving and coming back on the left. All heights are from what it
 * stands on: the plinth on the bench, the floor in the house.
 */
const W = 0.95, D = 0.62, X = W / 2, Z = D / 2;
/** The skid, the bottom of the panels, the line between the lower and upper ones, their top, and the fan deck. */
const FOOT = 0.034, RAIL = 0.1, LOW = 0.139, SPLIT = 0.63, HIGH = 1.166, DECK = 0.03;
/** Sheet as it looks folded, and the gap between two panels. */
const SKIN = 0.018, SEAM = 0.0045, POST = 0.032;
const FAN = { x: 0.2175, hole: 0.193, tip: 0.18, guard: 0.203 };
/** Steel pipe DN25 in 13 mm foam. */
const PIPE = 0.0168, FOAM = 0.0295;
/** The two pockets for a pallet truck, going right through the skid. */
const FORKS = [-0.21, 0.21];
/** Where the panels meet, as each side is seen from in front of it: the front's two columns, the electrical compartment on the right, the service panel at the back, the two on the left. */
const EDGE = X - POST, MID = 0.082, DOOR = (MID + EDGE) / 2, STRIP = -0.128, SERVICE = 0.27, INNER = Z - POST, WAIST = 0.86;
/** The controller's height, the main switch under it, the plate with the name, and the rows of louvres: how far below the panel's top, and one from the next. */
const EYE = HIGH - 0.115, SWITCH = EYE - 0.15, PLATE = { x: (MID - EDGE) / 2, y: HIGH - 0.135, w: 0.392, h: 0.086 }, HOODS = { n: 11, from: SPLIT - 0.09, step: 0.034, tall: 0.021, banks: [[-EDGE + 0.142, 0.2], [MID - 0.142, 0.2], [DOOR, 0.27]] } as const;
/** The two water ports: height, and whether it is the cold one. */
const PORTS = [[0.33, true], [0.66, false]] as const, PORT_Z = 0.14;

/** Small parts: an edge broken once is enough for them. */
const slab = (w: number, h: number, d: number, r: number, seg = 1) => rbox(w, h, d, r, seg);

/** Danger, electricity: the triangle every worker knows, 256 wide. */
function danger(g: CanvasRenderingContext2D) {
  g.lineJoin = "round"; g.lineWidth = 20; g.strokeStyle = "#1d2224"; g.fillStyle = "#f2c230";
  g.beginPath(); g.moveTo(128, 40); g.lineTo(228, 212); g.lineTo(28, 212); g.closePath(); g.stroke(); g.fill();
  g.fillStyle = "#1d2224"; g.beginPath(); g.moveTo(140, 82); g.lineTo(100, 150); g.lineTo(125, 150); g.lineTo(112, 198); g.lineTo(156, 130); g.lineTo(131, 130); g.closePath(); g.fill();
}
/** What each port is, on the plate beside it. Which way the water goes, the arrows on its pipe say. 200 wide about its middle. */
const portName = (cold: boolean) => (cold ? L("냉수 출구", "Cold out") : L("환수 입구", "Return in"));
function named(g: CanvasRenderingContext2D, cold: boolean) {
  g.fillStyle = "#24404f"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "700 48px Pretendard, system-ui, sans-serif";
  g.fillText(portName(cold), 0, 3, 210);
}
/** A pressure dial without numbers: ticks over three quarters of a turn, 256 wide. */
function dialFace(g: CanvasRenderingContext2D) {
  g.fillStyle = "#f7f8f6"; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "#20272a"; g.lineCap = "butt";
  for (let i = 0; i <= 40; i++) {
    const a = (0.75 + (i / 40) * 1.5) * Math.PI, long = i % 5 === 0;
    g.lineWidth = long ? 6 : 2.5; g.beginPath(); g.moveTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108); g.lineTo(128 + Math.cos(a) * (long ? 82 : 94), 128 + Math.sin(a) * (long ? 82 : 94)); g.stroke();
  }
}
/** Printed marks and the few coloured plastics on one sheet, so they are drawn together. Cells in 512ths: x, y, w, h. */
const CELL = { dial: [0, 0, 256, 256], bolt: [256, 0, 256, 256], out: [0, 256, 256, 128], back: [256, 256, 256, 128], red: [0, 400, 64, 64], yellow: [80, 400, 64, 64], blue: [160, 400, 64, 64], grey: [240, 400, 64, 64] } as const;
type Cell = keyof typeof CELL;
const DYE = { red: "#c2352b", yellow: "#e9bd2c", blue: "#2a69a8", grey: "#aeb5b6" } as const;
const marks = () => drawn(`chiller-marks:${portName(true)}`, 512, 512, (g) => {
  const at = (x: number, y: number, draw: () => void) => { g.save(); g.translate(x, y); draw(); g.restore(); };
  g.fillStyle = "#fff"; g.fillRect(0, 0, 512, 512);
  dialFace(g);
  at(256, 0, () => danger(g)); at(128, 320, () => named(g, true)); at(384, 320, () => named(g, false));
  for (const [name, colour] of Object.entries(DYE)) { const [x, y, w, h] = CELL[name as keyof typeof DYE]; g.fillStyle = colour; g.fillRect(x - 8, y - 8, w + 16, h + 16); }
}, { repeat: false });
/** A flat shape with one of the prints on it, facing +z. */
function print<G extends T.BufferGeometry>(cell: Cell, geo: G): G {
  const [x, y, cw, ch] = CELL[cell], uv = geo.getAttribute("uv") as T.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * cw) / 512, 1 - (y + (1 - uv.getY(i)) * ch) / 512);
  return geo;
}
/** A shape moulded in one of the sheet's colours. */
function dyed<G extends T.BufferGeometry>(cell: Cell, geo: G): G {
  const [x, y, w, h] = CELL[cell], uv = geo.getAttribute("uv") as T.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + w / 2) / 512, 1 - (y + h / 2) / 512);
  return geo;
}

/** The face of a condenser: aluminium fins 3.7 mm apart, the shade of a tube row every 25 mm, and here and there a few fins pressed flat. Covers 15 cm. */
const FINS = 0.15;
const fins = () => drawn("chiller-fins", 512, 512, (g, rand) => {
  g.fillStyle = "#7b8386"; g.fillRect(0, 0, 512, 512);
  const n = 40, step = 512 / n;
  for (let i = 0; i < n; i++) { const v = 204 + rand() * 40; g.fillStyle = `rgb(${v},${v + 3},${v + 4})`; g.fillRect(i * step + 2.2, 0, step - 5.4, 512); g.fillStyle = "rgba(255,255,255,0.55)"; g.fillRect(i * step + 2.2, 0, 1.6, 512); }
  for (let k = 0; k < 6; k++) { const y = (k + 0.5) * (512 / 6), s = g.createLinearGradient(0, y - 22, 0, y + 22); s.addColorStop(0, "rgba(30,34,36,0)"); s.addColorStop(0.5, "rgba(30,34,36,0.14)"); s.addColorStop(1, "rgba(30,34,36,0)"); g.fillStyle = s; g.fillRect(0, y - 22, 512, 44); }
  for (let k = 0; k < 5; k++) { g.fillStyle = "rgba(214,220,221,0.5)"; g.fillRect(Math.floor(rand() * 36) * step, rand() * 470, step * (2 + Math.floor(rand() * 3)), 10 + rand() * 26); }
});

/** What the controller shows, without a figure: a snowflake for cooling. */
const flake = () => drawn("chiller-window", 256, 128, (g) => {
  g.fillStyle = "#2c4450"; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = "#f2fbff"; g.lineWidth = 7; g.lineCap = "round"; g.translate(128, 64);
  for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -46); g.moveTo(-13, -40); g.lineTo(0, -27); g.lineTo(13, -40); g.stroke(); }
}, { repeat: false });

/** A pressed-steel axial blade on its hub, turning about +y and throwing upward: the leading edge is the low one. From afar only its upper face is seen. */
function blade(near: boolean): T.BufferGeometry {
  const NR = near ? 9 : 4, NC = near ? 7 : 2, t = 0.0012, r0 = 0.046, r1 = FAN.tip;
  const at = (i: number, j: number, lift: number) => {
    const u = i / NR, v = j / NC - 0.5, r = r0 + (r1 - r0) * u, chord = 0.062 + 0.07 * Math.sin(Math.min(1, u * 1.25) * Math.PI * 0.5) - 0.018 * Math.max(0, u - 0.8) * 5, pitch = 0.72 - 0.3 * u;
    // Swept forward toward the tip, and slightly hollow, as pressed blades are.
    const a = 0.42 * u * u + (v * chord * Math.cos(pitch)) / r, y = -v * chord * Math.sin(pitch) - (0.25 - v * v) * 0.022 + lift;
    return [Math.cos(a) * r, y, -Math.sin(a) * r];
  };
  const skin = (lift: number, up: boolean) => {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= NR; i++) for (let j = 0; j <= NC; j++) pos.push(...at(i, j, lift));
    for (let i = 0; i < NR; i++) for (let j = 0; j < NC; j++) { const a = i * (NC + 1) + j, b = a + NC + 1; idx.push(...(up ? [a, b, a + 1, a + 1, b, b + 1] : [a, a + 1, b, a + 1, b + 1, b])); }
    const g = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  if (!near) return join([skin(t, true)]);
  const rim: number[][] = [];
  for (let i = 0; i <= NR; i++) rim.push([i, 0]);
  for (let j = 1; j <= NC; j++) rim.push([NR, j]);
  for (let i = NR - 1; i >= 0; i--) rim.push([i, NC]);
  const pos: number[] = [];
  for (let k = 1; k < rim.length; k++) { const [a, b] = [rim[k - 1], rim[k]], q = [at(a[0], a[1], t), at(b[0], b[1], t), at(a[0], a[1], -t), at(b[0], b[1], -t)]; pos.push(...q[0], ...q[2], ...q[1], ...q[1], ...q[2], ...q[3]); }
  const edge = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)); edge.computeVertexNormals();
  return join([skin(t, true), skin(-t, false), edge]);
}

/** A round fitting along the pipe: [radius, distance from the cabinet], turned about the pipe's own axis, which runs to -x. */
const fitting = (points: [number, number][], seg = 24) => turned(points, seg).rotateZ(Math.PI / 2);
/** A hexagon to put a wrench on, broken at both ends. */
const hex = (r: number, from: number, len: number) => join([0, 1, 2].map((k) => new T.CylinderGeometry([r * 0.93, r, r][k], [r, r, r * 0.93][k], [0.002, len - 0.004, 0.002][k], 6).translate(0, from + [len - 0.001, len / 2, 0.001][k], 0))).rotateZ(Math.PI / 2);

/* ------------------------------------------------------------ as one of many, in the house */

/** The chiller's four sides next to each other, and under them a white spot and the dial. */
const SHEET: Sheet = { k: 400, w: 1280, h: 512 }, TOP = HIGH * SHEET.k + 2;
const SIDES = { front: { x: 192, y: TOP }, back: { x: 576, y: TOP }, right: { x: 894, y: TOP }, left: { x: 1146, y: TOP } }, BLANK: [number, number] = [46 / SHEET.w, 1 - 466 / SHEET.h], DIAL: Face = { x: 146, y: 466 };
const ENAMEL = "#dde0dc", FRAME = "#4d5457", WIRE = "#33393b", BLACK = "#1d2122";
const picture = (label: string) => drawn(`chiller-far:${label}`, SHEET.w, SHEET.h, (g) => {
  const gap = "rgba(29,33,34,0.72)";
  g.fillStyle = ENAMEL; g.fillRect(0, 0, SHEET.w, 416);
  g.fillStyle = gap; g.fillRect(0, TOP - LOW * SHEET.k, SHEET.w, 416);
  g.fillStyle = "#fff"; g.fillRect(0, 420, SHEET.w, 92);
  g.save(); g.translate(DIAL.x - 45, DIAL.y - 45); g.scale(90 / 256, 90 / 256); dialFace(g); g.restore();
  const mark = (at: Face, x: number, y: number, size: number, of: number, draw: () => void) => { g.save(); g.translate(at.x + x * SHEET.k, at.y - y * SHEET.k); g.scale((size * SHEET.k) / of, (size * SHEET.k) / of); draw(); g.restore(); };
  type Draw = Parameters<Parameters<typeof drawFace>[7]>;
  const lock = (box: Draw[0], disc: Draw[1], x: number, y: number) => { disc(x, y, 0.0142, "rgba(40,45,46,0.35)"); disc(x, y, 0.012, "#aab0b0"); box(x, y, 0.014, 0.0035, BLACK); };
  const pull = (box: Draw[0], x: number, y: number) => { box(x, y, 0.112, 0.034, WIRE); box(x, y - 0.003, 0.092, 0.02, BLACK); };
  /** The coil behind its guard: fins too fine to see from here, the shade of the tube rows, the guard's wires, and the shadow of the opening's edge. */
  const coil = (box: Draw[0], x0: number, x1: number) => {
    const y0 = LOW + 0.03, y1 = HIGH - 0.03, w = x1 - x0, h = y1 - y0, x = (x0 + x1) / 2, y = (y0 + y1) / 2, rows = Math.round(h / 0.042), cols = Math.max(2, Math.round(w / 0.1));
    box(x, y, w, h + 0.004, "#6d7475"); box(x, y, w - 0.012, h - 0.004, "#bcc2c1");
    for (let k = 0; k * 0.025 < h; k++) box(x, y0 + k * 0.025, w, 0.011, "rgba(32,36,38,0.07)");
    for (const [d, a] of [[0.05, 0.16], [0.032, 0.18], [0.016, 0.22]]) box(x, y1 - d / 2, w, d, `rgba(20,24,26,${a})`);
    for (let i = 0; i <= rows; i++) box(x, y0 + 0.006 + ((h - 0.012) * i) / rows, w - 0.008, 0.004, "rgba(30,34,36,0.92)");
    for (let i = 0; i <= cols; i++) box(x0 + 0.008 + ((w - 0.016) * i) / cols, y, 0.005, h, "rgba(30,34,36,0.95)");
  };
  drawFace(g, SHEET, SIDES.front, -X, X, LOW, HIGH, (box, disc) => {
    for (const x of [-EDGE, MID, EDGE]) box(x, (LOW + HIGH) / 2, SEAM, HIGH - LOW, gap);
    box(0, SPLIT, EDGE * 2, SEAM, gap);
    for (const [x, w] of HOODS.banks) for (let i = 0; i < HOODS.n; i++) {
      const y = HOODS.from - i * HOODS.step;
      box(x, y + HOODS.tall / 2, w, HOODS.tall, "#e8eae5"); box(x, y + 0.004, w, 0.008, "#f3f4f0"); box(x, y - 0.0036, w, 0.0072, "#50575a"); box(x, y - 0.0042, w - 0.006, 0.0044, "#2f3537"); box(x, y - 0.0098, w, 0.0056, "rgba(40,45,46,0.14)");
    }
    for (const [x0, x1] of [[-EDGE, MID], [MID, EDGE]]) for (const x of [x0 + 0.026, x1 - 0.026]) for (const y of [LOW + 0.026, SPLIT - 0.026]) lock(box, disc, x, y);
    for (const x of [-EDGE + 0.026, MID - 0.026]) for (const y of [SPLIT + 0.026, HIGH - 0.026]) lock(box, disc, x, y);
    pull(box, PLATE.x, SPLIT + 0.05);
    box(PLATE.x, PLATE.y, PLATE.w, PLATE.h, FRAME);
    for (const y of [SPLIT + 0.08, HIGH - 0.08]) { box(EDGE - 0.004, y, 0.013, 0.062, WIRE); box(EDGE - 0.021, y, 0.03, 0.05, WIRE); disc(MID + 0.03, y, 0.0155, WIRE); box(MID + 0.03, y, 0.021, 0.0055, "#b9bfbf"); }
    // The controller is dark in the picture: what it shows while it runs is laid over it.
    box(DOOR - 0.028, EYE, 0.128, 0.092, BLACK); box(DOOR - 0.028, EYE + 0.011, 0.1, 0.05, "#1c2b32");
    for (let i = 0; i < 4; i++) box(DOOR - 0.028 + (i - 1.5) * 0.0265, EYE - 0.031, 0.016, 0.0085, DYE.grey);
    box(DOOR + 0.075, SWITCH, 0.062, 0.062, DYE.yellow);
  });
  mark(SIDES.front, DOOR - 0.063 - 0.029, SWITCH + 0.029, 0.058, 256, () => danger(g));
  g.save(); g.translate(SIDES.front.x + PLATE.x * SHEET.k, SIDES.front.y - PLATE.y * SHEET.k); g.fillStyle = "#f4f6f4"; g.textAlign = "center"; g.textBaseline = "middle";
  let size = 17;
  g.font = `700 ${size}px Pretendard, system-ui, sans-serif`;
  size *= Math.min(1, 133 / g.measureText(label).width);
  g.font = `700 ${size}px Pretendard, system-ui, sans-serif`; g.fillText(label, 0, 1); g.restore();
  drawFace(g, SHEET, SIDES.right, -Z, Z, LOW, HIGH, (box) => { coil(box, STRIP, INNER); for (const x of [-INNER, STRIP, INNER]) box(x, (LOW + HIGH) / 2, SEAM, HIGH - LOW, gap); });
  drawFace(g, SHEET, SIDES.back, -X, X, LOW, HIGH, (box) => { coil(box, -EDGE, SERVICE); for (const x of [-EDGE, SERVICE, EDGE]) box(x, (LOW + HIGH) / 2, SEAM, HIGH - LOW, gap); });
  drawFace(g, SHEET, SIDES.left, -Z, Z, LOW, HIGH, (box, disc) => {
    for (const x of [-INNER, INNER]) box(x, (LOW + HIGH) / 2, SEAM, HIGH - LOW, gap);
    box(0, WAIST, INNER * 2, SEAM, gap);
    for (const x of [-INNER + 0.026, INNER - 0.026]) for (const y of [LOW + 0.026, WAIST - 0.026, WAIST + 0.026, HIGH - 0.026]) lock(box, disc, x, y);
    pull(box, 0, HIGH - 0.09);
    for (const [y] of PORTS) box(PORT_Z - 0.115, y, 0.07, 0.035, "#ffffff");
  });
  for (const [y, cold] of PORTS) mark(SIDES.left, PORT_Z - 0.14, y, 0.11, 256, () => named(g, cold));
}, { repeat: false });

/** The guard over a fan: its rings, how it swells over the motor, and, from afar, all of its wire in one picture. */
const hoop = (i: number) => 0.063 + ((FAN.guard - 0.063) * i) / 7, dome = (q: number) => 0.045 - 0.031 * (q / FAN.guard) ** 4;
const guardWire = () => drawn("chiller-guard", 256, 256, (g) => {
  const k = 127 / FAN.guard;
  g.translate(128, 128); g.strokeStyle = "#fff"; g.fillStyle = "rgba(255,255,255,0.2)"; g.lineWidth = 2.4;
  g.beginPath(); g.arc(0, 0, 126, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(0, 0, Math.min(126, hoop(i) * k), 0, Math.PI * 2); g.stroke(); }
  for (let i = 0; i < 8; i++) { const a = ((i + 0.5) * Math.PI) / 4; g.beginPath(); g.moveTo(Math.cos(a) * 20, Math.sin(a) * 20); g.lineTo(Math.cos(a) * 126, Math.sin(a) * 126); g.stroke(); }
}, { repeat: false });
/**
 * Marking tape for both pipes in one strip, the warm one's half above the cold
 * one's: two long arrows round a pipe, turned so that one of them lies whole
 * toward whoever stands in front and a little above. Of three, two would meet
 * there tail to tail. Up the picture is once round the pipe, from its top. Under them a
 * plain stripe, for what is lit but does not travel.
 */
const FACING = 0.175, TAPE = 576;
const tape = () => drawn("chiller-tape", 128, TAPE, (g) => {
  g.fillStyle = "#a6d8ee"; g.fillRect(0, 512, 128, 64);
  [["#a9cfec", FACING], ["#3c93dc", 1 - FACING]].forEach(([colour, at], half) => {
    g.save(); g.beginPath(); g.rect(0, half * 256, 128, 256); g.clip(); g.fillStyle = String(colour);
    for (const k of [-1, -0.5, 0, 0.5, 1]) { g.beginPath(); for (const [x, y] of [[20, -48], [48, -48], [106, 0], [48, 48], [20, 48], [70, 0]]) g.lineTo(x, half * 256 + (1 - Number(at) + k) * 256 + y); g.closePath(); g.fill(); }
    g.restore();
  });
});

export const buildChiller: Build = ({ palette, place, label }) => {
  // Alone on the bench it is built part by part. In the house it is one of many: the same shapes with fewer corners, what lies flat on it drawn, all in one coat.
  const root = new T.Group(), near = place === "bench", base = near ? 0.1 : 0;
  const all = group(root, near ? 0.24 : 0, 0, near ? -0.05 : 0), unit = group(all, 0, base, 0);
  // What is printed: on the bench the marks and the coloured plastics; in the house the whole cabinet, on the one coat that everything else wears too.
  const printed = near ? M.plastic("#ffffff", { map: marks(), roughness: 0.42 }) : new T.MeshStandardMaterial({ map: picture(label), vertexColors: true, roughness: 0.5 });
  const { body, frame, dark, wire, steel, galv, brass, foam, rubber, rotor } = near
    ? { body: M.paint(ENAMEL), frame: M.paint(FRAME), dark: M.plastic(BLACK, { roughness: 0.7 }), wire: M.paint(WIRE, { roughness: 0.4 }), steel: M.stainless(), galv: M.galv(), brass: M.brass({ color: "#b09968" }), foam: M.foam(), rubber: M.rubber(), rotor: M.paint("#c3cacc", { roughness: 0.42, metalness: 0.2 }) }
    // Metal from afar is the grey, or the yellow, that it shows on average.
    : { body: tone(ENAMEL), frame: tone(FRAME), dark: tone(BLACK), wire: tone(WIRE), steel: tone("#a4aaab"), galv: tone("#969da0"), brass: tone("#94804f"), foam: tone("#34383a"), rubber: tone("#1f2223"), rotor: tone("#8d9699") };
  const red = tone(DYE.red), blue = tone(DYE.blue);

  /** Corners round a turned part, out of the number the bench gives it. */
  const round = (n: number) => (near ? n : Math.max(8, Math.round(n * 0.4)));
  /** One side of the cabinet as it is seen from in front of it: x to the right, y up, z = 0 its outer skin. */
  const side = (yaw: number, out: number) => { const g = group(unit, Math.sin(yaw) * out, 0, Math.cos(yaw) * out); g.rotation.y = yaw; return g; };
  const front = side(0, Z), right = side(Math.PI / 2, X), rear = side(Math.PI, Z), left = side(-Math.PI / 2, X), out = v3(0, 0, 1), screw = new T.CylinderGeometry(0.0046, 0.0052, 0.0034, 6).translate(0, 0.0017, 0);

  /* ---- what it stands on */
  if (near) part(all, metric(slab(W + 0.2, base, D + 0.2, 0.012, 3), 1.4), new T.MeshStandardMaterial({ map: photo("greenhouse-floor.jpg"), color: "#ccd4da", roughness: 0.92 }), 0, base / 2, 0);
  const foot = near ? turned([[0, 0], [0.034, 0], [0.036, 0.003], [0.031, 0.011], [0.031, 0.015], [0.036, 0.021], [0.034, 0.025], [0, 0.025]], 24) : cyl(0.034, FOOT, 10).translate(0, FOOT / 2, 0);
  for (const x of [-1, 1]) for (const z of [-1, 1]) { part(unit, foot, rubber, x * (X - 0.06), 0, z * (Z - 0.05)); if (near) part(unit, slab(0.078, 0.009, 0.078, 0.002), galv, x * (X - 0.06), 0.0295, z * (Z - 0.05)); }

  /* ---- skid: channel all round, two pockets for a pallet truck going right through */
  const yr = FOOT + RAIL / 2;
  if (near) {
    const rail = (w: number, slots: number[]) => {
      const s = new T.Shape(); s.moveTo(-w / 2, -RAIL / 2); s.lineTo(w / 2, -RAIL / 2); s.lineTo(w / 2, RAIL / 2); s.lineTo(-w / 2, RAIL / 2);
      for (const x of slots) { const p = new T.Path(), a = 0.085, b = 0.026, r = 0.006; p.moveTo(x - a + r, -b); p.absarc(x - a + r, b - r, r, Math.PI, Math.PI / 2, true); p.absarc(x + a - r, b - r, r, Math.PI / 2, 0, true); p.absarc(x + a - r, -b + r, r, 0, -Math.PI / 2, true); p.absarc(x - a + r, -b + r, r, -Math.PI / 2, -Math.PI, true); s.holes.push(p); }
      return plateOf(s, 0.006, 0.0014, 3);
    };
    for (const g of [front, rear]) part(g, rail(W, FORKS), frame, 0, yr, -0.003);
    for (const g of [left, right]) part(g, rail(D - 0.012, []), frame, 0, yr, -0.003);
    for (const x of FORKS) for (const [w, h, dx, dy] of [[0.18, 0.004, 0, 0.0285], [0.18, 0.004, 0, -0.0285], [0.004, 0.053, 0.0875, 0], [0.004, 0.053, -0.0875, 0]]) part(unit, box(w, h, D - 0.013), frame, x + dx, yr + dy, 0);
  } else {
    part(unit, slab(W, RAIL, D, 0.004), frame, 0, yr, 0);
    for (const x of FORKS) part(unit, box(0.17, 0.052, D + 0.003), dark, x, yr, 0);
  }
  if (near) part(unit, box(W - 0.014, 0.006, D - 0.014), dark, 0, FOOT + RAIL - 0.001, 0);

  /* ---- cabinet: panels and a door on the front, the coil on the right and round the back, the water ports on the left */
  const door = group(front, 0, 0, 0.004), lamp = lampOn(door, v3(DOOR + 0.092, EYE + 0.008, 0.002), out, 0.021);
  let glass: T.MeshStandardMaterial | null = null;
  if (near) {
    const coil = M.alu({ color: "#ffffff", metalness: 0.25, roughness: 0.45, envMapIntensity: 1.5, map: fins() });
    /** A panel between its seams. */
    const panel = (g: T.Object3D, x0: number, x1: number, y0: number, y1: number) => part(g, slab(x1 - x0 - SEAM, y1 - y0 - SEAM, SKIN, 0.0035), body, (x0 + x1) / 2, (y0 + y1) / 2, -SKIN / 2);
    /** A quarter-turn fastener: a slotted steel button in its cup. */
    const turnLock = (g: T.Object3D, x: number, y: number) => { part(g, turned([[0, 0], [0.0125, 0], [0.0125, 0.0015], [0.0105, 0.003], [0, 0.003]], 20).rotateX(Math.PI / 2), steel, x, y, 0); part(g, box(0.014, 0.0022, 0.0008), dark, x, y, 0.0031); };
    /** A flush pull: a black cup let into the sheet. */
    const pull = (g: T.Object3D, x: number, y: number) => { part(g, slab(0.112, 0.034, 0.008, 0.004), wire, x, y, -0.001); part(g, slab(0.092, 0.02, 0.003, 0.0014), dark, x, y - 0.003, 0.0025); };

    // A dark inside that shows in the seams, posts at the corners.
    part(unit, box(X + 0.4, 0.84, Z + 0.245), dark, (0.4 - X) / 2 + 0.007, LOW + 0.42, (Z - 0.245) / 2 - 0.007);
    for (const [w, h, x, z] of [[W - 0.05, 0.2, 0, Z - 0.022], [0.003, 0.2, 0.022 - X, 0], [W - 0.05, 0.04, 0, 0.022 - Z], [0.003, 0.04, X - 0.022, 0]]) part(unit, box(w, h, w < 0.01 ? D - 0.05 : 0.003), dark, x, HIGH + 0.003 - h / 2, z);
    for (const x of [-1, 1]) for (const z of [-1, 1]) part(unit, slab(POST, HIGH - LOW, POST, 0.006), body, x * (X - POST / 2), (LOW + HIGH) / 2, z * (Z - POST / 2));

    /** Pressed louvres: hoods over slits, from the top row down. */
    const louvres = (g: T.Object3D, x: number, w: number) => {
      const hood = plateOf(new T.Shape([[0, HOODS.tall], [0, 0], [0.0085, 0], [0.0095, 0.002], [0.0082, 0.009], [0.004, 0.0165]].map(([a, b]) => new T.Vector2(a, b))), w, 0.0022, 2).rotateY(-Math.PI / 2), slit = box(w - 0.006, 0.0052, 0.004);
      for (let i = 0; i < HOODS.n; i++) { const y = HOODS.from - i * HOODS.step; part(g, hood, body, x, y, 0); part(g, slit, dark, x, y - 0.0042, -0.0014); }
    };

    // Front: louvred panels below, a plain one and the electrical door above.
    panel(front, -EDGE, MID, LOW, SPLIT); panel(front, MID, EDGE, LOW, SPLIT); panel(front, -EDGE, MID, SPLIT, HIGH);
    for (const [x, w] of HOODS.banks) louvres(front, x, w);
    for (const [x0, x1] of [[-EDGE, MID], [MID, EDGE]]) for (const x of [x0 + 0.026, x1 - 0.026]) for (const y of [LOW + 0.026, SPLIT - 0.026]) turnLock(front, x, y);
    for (const x of [-EDGE + 0.026, MID - 0.026]) for (const y of [SPLIT + 0.026, HIGH - 0.026]) turnLock(front, x, y);
    // The name plate: engraved, on a backing with a screw at each end.
    part(front, slab(PLATE.w, PLATE.h, 0.004, 0.0015), frame, PLATE.x, PLATE.y, 0.002);
    sign(front, [label], 0.35, 0.07, PLATE.x, PLATE.y, 0.0045, { ground: FRAME, ink: "#f4f6f4" });
    scatter(front, screw, steel, [-0.186, 0.186].map((x) => ({ at: v3(PLATE.x + x, PLATE.y, 0.004), up: out })));

    part(front, box(EDGE - MID - 0.012, HIGH - SPLIT - 0.012, 0.012), rubber, DOOR, (SPLIT + HIGH) / 2, -0.0085);
    part(door, slab(EDGE - MID - SEAM, HIGH - SPLIT - SEAM, SKIN, 0.005, 3), body, DOOR, (SPLIT + HIGH) / 2, -SKIN / 2 + 0.002);
    for (const y of [SPLIT + 0.08, HIGH - 0.08]) {
      // Hinges on the right, latches on the left.
      part(door, cyl(0.0065, 0.062, 14), wire, EDGE - 0.004, y - 0.0005, 0.006); part(door, slab(0.03, 0.05, 0.004, 0.0015), wire, EDGE - 0.021, y, 0.003);
      scatter(door, screw, steel, [-0.014, 0.014].map((k) => ({ at: v3(EDGE - 0.024, y + k, 0.004), up: out })));
      part(door, turned([[0, 0], [0.0155, 0], [0.0155, 0.004], [0.0135, 0.007], [0, 0.007]], 24).rotateX(Math.PI / 2), wire, MID + 0.03, y, 0.001); part(door, slab(0.021, 0.0055, 0.008, 0.002), steel, MID + 0.03, y, 0.01);
    }
    // Controller: a dark window in a bezel, with its keys under it.
    part(door, slab(0.128, 0.092, 0.014, 0.005, 3), dark, DOOR - 0.028, EYE, 0.007);
    glass = M.lit("#d3eefc", { color: "#10171a", roughness: 0.12, emissiveMap: flake() });
    live(part(door, new T.PlaneGeometry(0.1, 0.05), glass, DOOR - 0.028, EYE + 0.011, 0.0146)).castShadow = false;
    for (let i = 0; i < 4; i++) part(door, dyed("grey", slab(0.016, 0.0085, 0.004, 0.0018)), printed, DOOR - 0.028 + (i - 1.5) * 0.0265, EYE - 0.031, 0.0148);
    // The main switch, red on yellow so that it is found in a hurry.
    part(door, dyed("yellow", slab(0.062, 0.062, 0.006, 0.003)), printed, DOOR + 0.075, SWITCH, 0.004);
    part(door, dyed("red", turned([[0, 0], [0.021, 0], [0.021, 0.009], [0.0185, 0.012], [0, 0.012]], 28).rotateX(Math.PI / 2)), printed, DOOR + 0.075, SWITCH, 0.007); part(door, dyed("red", slab(0.013, 0.043, 0.017, 0.004)), printed, DOOR + 0.075, SWITCH, 0.024);
    part(door, print("bolt", new T.PlaneGeometry(0.058, 0.058)), printed, DOOR - 0.063, SWITCH, 0.0025);

    // Right side: the electrical compartment in front, then the coil behind its guard; the coil goes on round the back.
    /** The coil in its opening: fins 4 cm in, tube sheets at the ends, a welded wire guard over it. */
    const condenser = (g: T.Object3D, x0: number, x1: number) => {
      const y0 = LOW + 0.03, y1 = HIGH - 0.03, w = x1 - x0, h = y1 - y0, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
      for (const y of [LOW, HIGH - 0.03]) panel(g, x0, x1, y, y + 0.03);
      part(g, metric(new T.BoxGeometry(w + 0.02, h + 0.02, 0.02), FINS), coil, xm, ym, -0.042);
      for (const x of [x0 + 0.004, x1 - 0.004]) part(g, box(0.014, h, 0.012), galv, x, ym, -0.027);
      const across = new T.CylinderGeometry(0.0017, 0.0017, w - 0.012, 5).rotateZ(Math.PI / 2), upright = new T.CylinderGeometry(0.0021, 0.0021, h - 0.006, 6), rows = Math.round(h / 0.042), cols = Math.max(2, Math.round(w / 0.1));
      for (let i = 0; i <= rows; i++) part(g, across, wire, xm, y0 + 0.006 + ((h - 0.012) * i) / rows, -0.006);
      for (let i = 0; i <= cols; i++) part(g, upright, wire, x0 + 0.008 + ((w - 0.016) * i) / cols, ym, -0.0092);
      // Clips that hold the guard to the sheet.
      for (const x of [x0 + w * 0.2, x1 - w * 0.2]) for (const [y, d] of [[y0, 1], [y1, -1]]) { part(g, box(0.018, 0.026, 0.0024), galv, x, y - d * 0.003, 0.001); part(g, screw, steel, x, y - d * 0.009, 0.0018).rotation.x = Math.PI / 2; }
    };
    panel(right, -INNER, STRIP, LOW, HIGH);
    condenser(right, STRIP, INNER);
    for (const y of [LOW + 0.03, SPLIT, HIGH - 0.03]) scatter(right, screw, steel, [{ at: v3(-INNER + 0.016, y, 0), up: out }, { at: v3(STRIP - 0.016, y, 0), up: out }]);
    panel(rear, SERVICE, EDGE, LOW, HIGH);
    condenser(rear, -EDGE, SERVICE);
    for (const y of [LOW + 0.03, SPLIT, HIGH - 0.03]) scatter(rear, screw, steel, [SERVICE + 0.016, EDGE - 0.016].map((x) => ({ at: v3(x, y, 0), up: out })));

    // Left side: two panels, the lower one with the water ports.
    panel(left, -INNER, INNER, LOW, WAIST); panel(left, -INNER, INNER, WAIST, HIGH);
    for (const x of [-INNER + 0.026, INNER - 0.026]) for (const y of [LOW + 0.026, WAIST - 0.026, WAIST + 0.026, HIGH - 0.026]) turnLock(left, x, y);
    pull(left, 0, HIGH - 0.09); pull(front, PLATE.x, SPLIT + 0.05);
  } else {
    // It reaches down to the skid, or the sun would show through between them; the seam there is drawn.
    const sill = FOOT + RAIL - 0.001;
    part(unit, drawnCabinet(W, HIGH - sill, D, 0.006, sill, SHEET, SIDES), printed, 0, sill, 0);
    /** What stands out from the front: a block with its own piece of the picture on it. */
    const raised = (w: number, h: number, d: number, x: number, y: number) => part(front, fromSheet(new T.BoxGeometry(w, h, d), SHEET, SIDES.front, x, y), printed, x, y, d / 2);
    raised(PLATE.w, PLATE.h, 0.004, PLATE.x, PLATE.y); raised(0.128, 0.092, 0.018, DOOR - 0.028, EYE); raised(0.062, 0.062, 0.011, DOOR + 0.075, SWITCH);
    part(front, cylZ(0.021, 0.012, 12), red, DOOR + 0.075, SWITCH, 0.017); part(front, box(0.013, 0.043, 0.014), red, DOOR + 0.075, SWITCH, 0.0295);
    // The lamp's collar never changes, so it is part of the front; only the lens is drawn by itself.
    const collar = door.children[0].children[0] as T.Mesh;
    collar.material = dark;
    door.attach(collar);
  }
  // Power comes up out of the ground in conduit and goes in through a gland under the electrical compartment.
  const gx = -INNER + 0.077, gland = turned([[0, 0], [0.0175, 0], [0.0175, 0.008], [0.0135, 0.01], [0.0135, 0.018], [0.0155, 0.02], [0.0155, 0.03], [0.012, 0.034]], round(18));
  part(right, gland.clone().rotateX(Math.PI / 2), dark, gx, SPLIT + 0.05, 0);
  part(right, pipe(route([v3(gx, SPLIT + 0.05, 0.02), v3(gx, SPLIT + 0.05, 0.05), v3(gx, 0.02, 0.05)], 0.03), 0.0105, near ? 12 : 6), wire);
  part(right, gland, galv, gx, 0, 0.05);
  if (near) for (const y of [LOW + 0.06, LOW + 0.32]) {
    // A stand-off and a strap keep it off the sheet.
    part(right, box(0.05, 0.018, 0.0024), galv, gx, y, 0.0012); part(right, box(0.012, 0.012, 0.04), galv, gx, y, 0.02);
    part(right, turned([[0.0105, -0.008], [0.0124, -0.008], [0.0124, 0.008], [0.0105, 0.008]], 18), galv, gx, y, 0.05);
    scatter(right, screw, steel, [-0.018, 0.018].map((x) => ({ at: v3(gx + x, y, 0.002), up: out })));
  }
  // The drain cock of the tank, low down, with its hose tail.
  const drain = group(unit, -X, LOW + 0.075, -0.17);
  part(drain, fitting(near ? [[0.02, 0], [0.02, 0.004], [0.0085, 0.005], [0.0085, 0.016], [0.013, 0.018], [0.013, 0.042], [0.0085, 0.044], [0.0085, 0.052], [0.0075, 0.054], [0.0095, 0.058], [0.0072, 0.064], [0.0092, 0.068], [0.007, 0.076], [0.005, 0.076], [0.005, 0.05]] : [[0.02, 0], [0.0085, 0.006], [0.013, 0.02], [0.013, 0.042], [0.0085, 0.052], [0.008, 0.076]], round(20)), brass);
  part(drain, cyl(0.005, 0.014, round(10)), brass, -0.03, 0.018, 0);
  if (near) part(drain, dyed("blue", slab(0.05, 0.004, 0.012, 0.0015)), printed, -0.048, 0.0255, 0); else part(drain, box(0.05, 0.004, 0.012), blue, -0.048, 0.0255, 0);

  /* ---- top: the fan deck, two bell mouths with their fans, a wire guard on each */
  const w2 = X + 0.004, d2 = Z + 0.004, r = 0.012, top = HIGH + SEAM + DECK;
  // From afar a corner is cut once instead of rounded.
  const deck = new T.Shape(near ? undefined : [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, z]) => (x * z > 0 ? [0, r] : [r, 0]).map((k) => new T.Vector2(x * (w2 - k), z * (d2 - r + k)))));
  if (near) { deck.moveTo(-w2 + r, -d2); deck.absarc(w2 - r, -d2 + r, r, -Math.PI / 2, 0, false); deck.absarc(w2 - r, d2 - r, r, 0, Math.PI / 2, false); deck.absarc(-w2 + r, d2 - r, r, Math.PI / 2, Math.PI, false); deck.absarc(-w2 + r, -d2 + r, r, Math.PI, Math.PI * 1.5, false); }
  const ring = (x: number, n: number) => Array.from({ length: n }, (_, i) => new T.Vector2(x + Math.cos((i / n) * Math.PI * 2) * FAN.hole, -Math.sin((i / n) * Math.PI * 2) * FAN.hole));
  for (const x of [-FAN.x, FAN.x]) deck.holes.push(near ? new T.Path().absarc(x, 0, FAN.hole, 0, Math.PI * 2, true) : new T.Path(ring(x, 24)));
  // On the bench it lies on a seam; from afar it closes the cabinet, or the sun would show through the gap.
  if (near) part(unit, plateOf(deck, DECK, 0.003, 48).rotateX(-Math.PI / 2), body, 0, top - DECK / 2, 0); else part(unit, plateOf(deck, DECK + SEAM).rotateX(-Math.PI / 2), body, 0, top - (DECK + SEAM) / 2, 0);
  const bell = turned(near ? [[0.209, 0], [0.209, 0.006], [0.205, 0.0105], [0.199, 0.0115], [0.194, 0.009], [0.1905, 0.003], [0.189, -0.01], [0.189, -0.2]] : [[0.209, 0], [0.206, 0.01], [0.194, 0.009], [0.189, -0.012]], near ? 64 : 24);
  const vane = blade(near), hub = turned(near ? [[0, -0.03], [0.044, -0.03], [0.05, -0.024], [0.05, 0.03], [0.047, 0.036], [0, 0.036]] : [[0.05, -0.03], [0.05, 0.03], [0, 0.036]], round(32));
  const fans = [-FAN.x, FAN.x].map((x) => {
    const g = group(unit, x, top, 0);
    part(g, bell, body);
    part(g, turned(near ? [[0, 0.042], [0.048, 0.042], [0.048, 0.049], [0.045, 0.052], [0, 0.052]] : [[0.048, 0.042], [0.047, 0.05], [0, 0.052]], round(32)), wire);
    const spin = live(group(g, 0, -0.012, 0));
    part(spin, hub, rotor);
    for (let i = 0; i < 5; i++) part(spin, vane, rotor).rotation.y = (i * Math.PI * 2) / 5;
    spin.rotation.y = x;
    return spin;
  });
  if (near) {
    scatter(front, screw, steel, [-0.42, -0.14, 0.14, 0.42].map((x) => ({ at: v3(x, top - DECK / 2, 0.004), up: out })));
    for (const g of [right, left]) scatter(g, screw, steel, [-0.25, 0, 0.25].map((x) => ({ at: v3(x, top - DECK / 2, 0.004), up: out })));
    const spoke = pipe(route([0.04, 0.1, 0.15, 0.18, FAN.guard].map((q) => v3(q, dome(q) - 0.0032, 0)), 0.03), 0.0021, 6);
    for (const x of [-FAN.x, FAN.x]) {
      const g = group(unit, x, top, 0);
      for (let i = 0; i < 8; i++) part(g, new T.TorusGeometry(hoop(i), 0.0013, 4, 54).rotateX(Math.PI / 2), wire, 0, dome(hoop(i)), 0);
      for (let i = 0; i < 8; i++) part(g, spoke, wire).rotation.y = ((i + 0.5) * Math.PI) / 4;
      scatter(g, screw, steel, [0, 1, 2, 3].map((i) => ({ at: v3(Math.cos(i * Math.PI / 2) * 0.034, 0.052, Math.sin(i * Math.PI / 2) * 0.034) })));
      // Four bent tabs hold the guard down on the deck, outside the ring.
      for (let i = 0; i < 4; i++) {
        const a = group(g); a.rotation.y = ((i + 0.5) * Math.PI) / 2;
        part(a, box(0.02, 0.0024, 0.016), galv, FAN.guard + 0.004, 0.0132, 0); part(a, box(0.0024, 0.0144, 0.016), galv, FAN.guard + 0.0128, 0.0072, 0); part(a, box(0.022, 0.0024, 0.016), galv, FAN.guard + 0.025, 0.0012, 0);
        part(a, screw, steel, FAN.guard + 0.027, 0.0022, 0);
      }
    }
  } else {
    // The dark under the blades, and the guards with their wire drawn: real wire this thin would only flicker from here.
    const net = turned([FAN.guard, 0.17, 0.12, 0.044].map((q): [number, number] => [q, dome(q)]), 24), p = net.getAttribute("position"), uv = net.getAttribute("uv") as T.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (p.getX(i) / FAN.guard) * 0.495, 0.5 + (p.getZ(i) / FAN.guard) * 0.495);
    const netting = new T.MeshBasicMaterial({ color: "#23292b", map: guardWire(), transparent: true, depthWrite: false });
    for (const x of [-FAN.x, FAN.x]) { part(unit, turned([[0.19, -0.01], [0.17, -0.12], [0, -0.12]], 16), tone("#343a3c"), x, top, 0); part(unit, net, netting, x, top, 0).renderOrder = 1; }
    // What turns down in its own well throws no shadow anyone sees.
    for (const spin of fans) spin.traverse((o) => { o.castShadow = false; });
  }
  const haze = new T.MeshBasicMaterial({ color: palette.air, transparent: true, opacity: 0, depthWrite: false });
  unit.add(fx(new T.Mesh(join([-FAN.x, FAN.x].map((x) => new T.RingGeometry(0.056, FAN.tip, near ? 48 : 24).rotateX(-Math.PI / 2).translate(x, top + 0.012, 0))), haze)));

  /* ---- water: cold out below, back in above */
  const run = near ? 0.42 : 0, reach = near ? 0.52 : 0.38, lines: { way: T.CurvePath<T.Vector3>; cold: boolean }[] = [], needle = live(group(null));
  for (const [y, cold] of PORTS) {
    const g = group(unit, -X, y, PORT_Z);
    let s = 0.084;
    if (near) {
      // A plate round the port, an arrow beside it.
      part(g, fitting([[0.018, 0], [0.047, 0], [0.047, 0.002], [0.044, 0.004], [0.026, 0.004], [0.024, 0.01], [0.0168, 0.01]], 36), steel);
      scatter(g, screw, steel, [0, 1, 2, 3].map((i) => { const a = ((i + 0.5) * Math.PI) / 2; return { at: v3(-0.0035, Math.sin(a) * 0.037, Math.cos(a) * 0.037), up: v3(-1, 0, 0) }; }));
      part(left, print(cold ? "out" : "back", new T.PlaneGeometry(0.11, 0.055)), printed, PORT_Z - 0.14, y, 0.0012);
      // Union: two hexagons and the ring that pulls them together.
      part(g, hex(0.026, 0.03, 0.014), brass); part(g, hex(0.032, 0.044, 0.02), brass); part(g, fitting([[PIPE, 0.064], [0.0245, 0.064], [0.0245, 0.074], [PIPE, 0.076]]), brass);
      // A twin-ball rubber joint keeps the compressor's shake out of the pipe.
      part(g, hex(0.029, s, 0.02), galv); part(g, hex(0.029, s + 0.116, 0.02), galv);
      part(g, fitting(Array.from({ length: 17 }, (_, i): [number, number] => [0.024 + 0.0135 * Math.abs(Math.sin((i / 16) * Math.PI * 2)) ** 0.8, s + 0.02 + (i / 16) * 0.096])), rubber);
      part(g, fitting([[0.0245, s + 0.0645], [0.0275, s + 0.0645], [0.0275, s + 0.0715], [0.0245, s + 0.0715]]), galv);
      s += 0.142;
    } else {
      part(g, fitting([[0.047, 0], [0.045, 0.004], [0.025, 0.005], [0.022, 0.012], [PIPE, 0.013]], 12), steel);
      part(g, fitting([[PIPE, 0.03], [0.026, 0.032], [0.031, 0.045], [0.031, 0.063], [0.0245, 0.066], [0.0245, 0.074], [PIPE, 0.076]], 8), brass);
    }
    if (cold) {
      // A tee with the pressure gauge standing on it.
      part(g, fitting(near ? [[PIPE, s], [0.024, s], [0.024, s + 0.012], [0.0215, s + 0.013], [0.0215, s + 0.041], [0.024, s + 0.042], [0.024, s + 0.054], [PIPE, s + 0.054]] : [[PIPE, s], [0.0235, s + 0.001], [0.0235, s + 0.053], [PIPE, s + 0.054]], round(24)), galv);
      const t = group(g, -(s + 0.027), 0, 0), dial = group(t, 0, 0.122, 0.004);
      part(t, turned(near ? [[0.0175, 0], [0.0175, 0.028], [0.0205, 0.029], [0.0205, 0.04], [0.007, 0.041], [0.007, 0.05], [0.012, 0.05], [0.012, 0.062], [0.007, 0.063], [0.007, 0.082]] : [[0.0175, 0], [0.02, 0.03], [0.02, 0.04], [0.009, 0.042], [0.009, 0.084]], round(20)), brass);
      part(dial, turned(near ? [[0, -0.03], [0.036, -0.03], [0.0385, -0.027], [0.0385, 0.002], [0.0415, 0.003], [0.0415, 0.009], [0.0385, 0.0105], [0.0365, 0.0075], [0.0365, 0.003]] : [[0, -0.03], [0.038, -0.028], [0.041, 0.006], [0.037, 0.009], [0.0365, 0.003]], near ? 40 : 16).rotateX(Math.PI / 2), steel);
      if (near) { part(dial, print("dial", new T.CircleGeometry(0.037, 40)), printed, 0, 0, 0.0035); dial.add(needle); needle.position.z = 0.0052; }
      // Drawn 90 dots wide, the dial is laid on as large as the glass.
      else part(dial, fromSheet(new T.CircleGeometry(0.037, 16), { ...SHEET, k: 45 / 0.037 }, DIAL), printed, 0, 0, 0.0035);
      s += 0.06;
    } else {
      // A Y-strainer, its basket leaning the way the water goes: toward the machine.
      const leg = group(g, -(s + 0.062), 0, 0); leg.rotation.z = -Math.PI * 0.75;
      if (near) {
        part(g, hex(0.0265, s, 0.014), brass); part(g, hex(0.0265, s + 0.086, 0.014), brass);
        part(g, fitting([[0.0205, s + 0.013], [0.0235, s + 0.02], [0.0235, s + 0.08], [0.0205, s + 0.087]]), brass);
        part(leg, turned([[0.019, 0.004], [0.019, 0.052], [0.023, 0.053], [0.023, 0.062], [0, 0.062]], 24), brass); part(leg, new T.CylinderGeometry(0.0205, 0.0215, 0.011, 6), brass, 0, 0.0675, 0); part(leg, new T.CylinderGeometry(0.0075, 0.0075, 0.008, 6), brass, 0, 0.077, 0);
      } else {
        part(g, fitting([[PIPE, s], [0.0265, s + 0.001], [0.0265, s + 0.013], [0.0235, s + 0.02], [0.0235, s + 0.08], [0.0265, s + 0.087], [0.0265, s + 0.1]], 8), brass);
        part(leg, turned([[0.019, 0.004], [0.019, 0.05], [0.0225, 0.053], [0.021, 0.073], [0, 0.076]], 8), brass);
      }
      s += 0.106;
    }
    // Ball valve, open: the lever lies along the pipe.
    const stem = group(g, -(s + 0.036), 0, 0); stem.rotation.x = -Math.PI / 2;
    if (near) {
      part(g, hex(0.0265, s, 0.015), brass); part(g, hex(0.0265, s + 0.057, 0.015), brass);
      part(g, fitting([[0.0205, s + 0.014], [0.0255, s + 0.022], [0.028, s + 0.036], [0.0255, s + 0.05], [0.0205, s + 0.058]]), brass);
      part(stem, cylZ(0.0115, 0.02, 20), brass, 0, 0, 0.034); part(stem, cylZ(0.0055, 0.018, 14), steel, 0, 0, 0.05); part(stem, new T.CylinderGeometry(0.0085, 0.0085, 0.005, 6).rotateX(Math.PI / 2), steel, 0, 0, 0.0565);
      part(stem, slab(0.052, 0.018, 0.003, 0.001), steel, -0.018, 0, 0.0515); part(stem, dyed("blue", slab(0.092, 0.021, 0.0085, 0.004, 3)), printed, -0.088, 0, 0.0515);
    } else {
      part(g, fitting([[0.0265, s], [0.0265, s + 0.014], [0.0215, s + 0.017], [0.028, s + 0.036], [0.0215, s + 0.055], [0.0265, s + 0.058], [0.0265, s + 0.071], [PIPE, s + 0.072]], 8), brass);
      part(stem, cylZ(0.0105, 0.032, 8), brass, 0, 0, 0.04); part(stem, box(0.05, 0.018, 0.004), steel, -0.018, 0, 0.0515); part(stem, box(0.092, 0.021, 0.0085), blue, -0.088, 0, 0.0515);
    }
    s += 0.08;
    part(g, fitting([[PIPE, 0], [PIPE, s + 0.03]], round(20)), steel);
    // Foam from here on, glued round the bend and taped at the joints, to a clean cut that shows the pipe in it.
    const way = [v3(-s, 0, 0), v3(-reach, 0, 0), ...(near ? [v3(-reach, 0, run)] : [])], joint: [number, number][] = [[FOAM, -0.018], [FOAM + 0.0011, -0.018], [FOAM + 0.0011, 0.018], [FOAM, 0.018]];
    part(g, pipe(route(way, 0.085), FOAM, near ? 24 : 12), foam);
    const end = group(g); end.position.copy(way[way.length - 1]);
    if (near) {
      part(g, fitting([[PIPE, s - 0.001], [FOAM + 0.0011, s - 0.001], [FOAM + 0.0011, s + 0.032], [FOAM, s + 0.032]], 28), foam);
      part(g, fitting(joint, 28), foam, 0.1 - reach, 0, 0); part(g, turned(joint, 28).rotateX(Math.PI / 2), foam, -reach, 0, 0.1);
      end.rotation.x = Math.PI / 2;
      part(end, turned([[FOAM, -0.001], [FOAM - 0.0008, 0], [PIPE, 0]], 32), foam);
      part(end, turned([[PIPE, 0], [PIPE, 0.016], [PIPE - 0.0024, 0.016], [PIPE - 0.0024, -0.09]], 28), steel); part(end, new T.CircleGeometry(PIPE - 0.002, 24).rotateX(-Math.PI / 2), dark, 0, -0.05, 0);
    } else {
      // The house's own branch takes over here, in a sleeve that covers the cut.
      end.rotation.z = Math.PI / 2;
      part(g, fitting([[PIPE, s], [FOAM, s]], 12), foam); part(end, turned([[FOAM, 0], [PIPE, 0], [PIPE, 0.016], [0, 0.016]], 12), steel);
    }
    lines.push({ way: route((cold ? way : way.reverse()).map((p) => p.clone().add(g.position)), 0.085), cold });
  }
  if (near) { part(needle, slab(0.0024, 0.036, 0.0012, 0.0005), dark, 0, 0.011, 0); part(needle, cylZ(0.0045, 0.003, 16), dark); }

  // Which way the water goes, on both pipes in one draw. As many arrows as go into a run without cutting one off at its end.
  const blues = tape().clone(), arrows = new T.MeshBasicMaterial({ map: blues, transparent: true, depthWrite: false }), pitch = near ? 0.18 : 0.12;
  blues.needsUpdate = true;
  const band = fx(new T.Mesh(join(lines.map(({ way, cold }) => {
    const r = FOAM + 0.002, geo = pipe(way, r, near ? 20 : 14), uv = geo.getAttribute("uv") as T.BufferAttribute, len = way.getLength(), n = Math.max(1, Math.round(len / pitch));
    // `pipe` lays 40 cm to a copy, along and round.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((uv.getX(i) * 0.4) / len) * n, 1 - ((cold ? 2 : 1) - (uv.getY(i) * 0.4) / (Math.PI * 2 * r)) * (256 / TAPE));
    return geo;
  }).concat(near ? [] : [0, 1, 2].map((i) => {
    // The snowflake in the controller's window, lit by the same water.
    const ray = new T.PlaneGeometry(0.0042, 0.037).rotateZ((i * Math.PI) / 3).translate(DOOR - 0.028, EYE + 0.011, Z + 0.0195), uv = ray.getAttribute("uv") as T.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, 0, 1 - 544 / TAPE);
    return ray;
  }))), arrows));
  band.renderOrder = 2;
  unit.add(band);

  if (near) {
    /* ---- strut stand under the run: a post bolted to the floor, a clamp round the foam at each pipe */
    const h = base + 0.66 + 0.09, px = -X - reach - FOAM - 0.0225, stand = group(all, px, 0, PORT_Z + run * 0.56), lip = 0.0205, t = 0.0026;
    part(stand, profile([[lip, lip], [-lip, lip], [-lip, -lip], [lip, -lip], [lip, -lip + 0.0095], [lip - 0.007, -lip + 0.0095], [lip - 0.007, -lip + 0.0095 - t], [lip - t, -lip + 0.0095 - t], [lip - t, -lip + t], [-lip + t, -lip + t], [-lip + t, lip - t], [lip - t, lip - t], [lip - t, lip - 0.0095 + t], [lip - 0.007, lip - 0.0095 + t], [lip - 0.007, lip - 0.0095], [lip, lip - 0.0095]], h - 0.008).rotateX(-Math.PI / 2), galv, 0, 0.008 + (h - 0.008) / 2, 0);
    part(stand, slab(0.045, 0.006, 0.045, 0.002), dark, 0, h + 0.002, 0);
    part(stand, slab(0.15, 0.008, 0.12, 0.0015), galv, 0, 0.004, 0);
    scatter(stand, boltHead(0.006), steel, [-1, 1].flatMap((x) => [-1, 1].map((z) => ({ at: v3(x * 0.056, 0.008, z * 0.043) }))));
    for (const [y] of PORTS) {
      const g = group(stand, FOAM + 0.0225, base + y, 0), R = FOAM + 0.0005;
      part(g, turned([[R, -0.016], [R + 0.0026, -0.016], [R + 0.0026, 0.016], [R, 0.016]], 36).rotateX(Math.PI / 2), galv);
      for (const s of [-1, 1]) part(g, box(0.022, 0.0026, 0.032), galv, R + 0.011, s * 0.0062, 0);
      part(g, cyl(0.0035, 0.03, 10), steel, R + 0.014, 0, 0); part(g, screw, steel, R + 0.014, 0.0076, 0);
    }
  }
  if (!near) oneCoat(root, printed, BLANK);
  fuse(root);

  let speed = 0;
  return {
    group: root,
    footprint: near ? { x: -0.035, z: -0.05, w: 1.7, d: D + 0.2 } : { x: -0.12, z: 0, w: W + 0.24, d: D },
    from: near ? v3(2.45, 1.6, 3.6) : undefined,
    update(s, tick) {
      const want = s.running ? 7 + 9 * s.level : 0;
      // Heavy blades: they take a moment to come up to speed, and run down slowly.
      if (tick.still) speed = want; else { speed += (want - speed) * Math.min(1, tick.dt * (s.running ? 2.2 : 0.9)); fans.forEach((f, i) => { f.rotation.y += tick.dt * speed * (i ? 1 : 0.96); }); }
      haze.opacity = s.running ? 0.12 + 0.2 * s.level : 0;
      // The arrows travel with the water; while it stands, they stand too, and faint.
      arrows.opacity = s.running ? 0.95 : 0.22;
      if (s.running && !tick.still) blues.offset.x = (blues.offset.x - (tick.dt * (0.1 + 0.16 * s.level)) / pitch) % 1;
      // The needle only tells whether the pump pushes: on its stop, or up in the middle of the dial.
      needle.rotation.z = s.running ? -0.1 : Math.PI * 0.75;
      glass?.emissive.set(s.fault ? STATUS.warn : "#d3eefc");
      if (glass) glass.emissiveIntensity = s.spec.on ? 0.95 : 0;
      lamp(s.state, tick);
    },
  };
};
