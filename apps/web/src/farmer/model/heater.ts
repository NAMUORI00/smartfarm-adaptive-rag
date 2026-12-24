import * as T from "three";
import type { Build } from "./cues";
import { lampOn } from "./cues";
import { drawFace, drawnCabinet, fromSheet, oneCoat, tone } from "./far";
import type { Face, Sheet } from "./far";
import { boltHead, box, cyl, cylX, cylZ, drawn, fuse, fx, group, join, live, M, part, pipe, plateOf, profile, rbox, route, scatter, sign, turned, v3 } from "./kit";
import { HEATER_X, HOUSE, LARGER, ROOM } from "./places";

/**
 * The warm-air furnace of a film house: a sheet-steel cabinet on a skid, an oil
 * burner bolted to the combustion chamber, return air drawn in low through the
 * sides, a flue at the back, and a film duct on the spigot at the top. The duct
 * is what a worker sees from afar: round and taut while the fan blows, a limp
 * wrinkled sheet on its hooks when it stands.
 */
const TAU = Math.PI * 2;
const OUT = v3(0, 0, 1);
/** Warm air: between the light ground and the dark one, or it would look like fire on the dark. */
/** The cabinet, without the skid: half width, front, back, floor, roof. */
const X = 0.4, F = 0.48, B = -0.48, Y0 = 0.12, Y1 = 1.6;
/** The panels from the floor up, and the roof on them. The gaps between are 6 mm. */
const PANELS: [number, number][] = [[Y0 + 0.004, 0.555], [0.561, 0.975], [0.981, 1.571]], ROOF = 0.03, /** How far a panel's edge is broken. */ CREASE = 0.0014;
/** On the front: the burner's plate, the control box, the name, the fan and limit switch and the hot-surface mark under it. */
const FIRE = { y: 0.768, w: 0.632, h: 0.332 }, CAB = { x: -0.165, y: 1.285, w: 0.35, h: 0.45, door: 0.129 }, NAME = { x: 0.205, y: 1.455, w: 0.3, h: 0.078 }, LIMIT = { x: 0.235, y: 1.2, w: 0.1, h: 0.13 }, RIBS = { x: 0.1, w: 0.44, at: [0.19, 0.255, 0.32, 0.385] };
/** On both sides: how deep a panel is, the opening the return air comes in by with its blades, and the latches over it. */
const DEEP = F * 2 - 0.05, GRILLE = { y: 0.3395, w: 0.76, h: 0.336, n: 10, top: 0.488, step: 0.0335 }, LATCH = { y: 0.535, z: 0.36 };
/** At the back: the flue, the cover the smoke box is swept through, the supply's box. */
const FLUE = { x: -0.17, z: B - 0.15, y: 0.86, r: 0.075, top: 2.1 }, SWEEP = { x: 0.19, y: 0.775, w: 0.24, h: 0.26 }, SUPPLY = { x: 0.24, y: 0.36, w: 0.13, h: 0.16 };
/** The duct: height of its axis, the spigot it sits on, the film blown round. */
const CY = 1.276, SPIGOT = 0.2495, ROUND = 0.262, TIE = 0.024;

/** A turned profile whose corners stay corners: each is broken by `e`, not smoothed over the whole face. */
const edged = (points: [number, number][], seg = 36, e = 0.0012) => turned(points.flatMap(([r, y], i): [number, number][] => {
  const a = points[i - 1], b = points[i + 1];
  if (!a || !b) return [[r, y]];
  const near = (p: [number, number]): [number, number] => { const l = Math.hypot(p[0] - r, p[1] - y), k = Math.min(e / l, 0.45); return [r + (p[0] - r) * k, y + (p[1] - y) * k]; };
  return [near(a), near(b)];
}), seg);
/** A rectangle with round corners, as an outline or, given a path, as a hole in one. */
function rect<P extends T.Path>(p: P, w: number, h: number, r: number, x = 0, y = 0): P {
  const l = x - w / 2, b = y - h / 2;
  p.moveTo(l + r, b); p.lineTo(l + w - r, b); p.absarc(l + w - r, b + r, r, -Math.PI / 2, 0, false); p.lineTo(l + w, b + h - r); p.absarc(l + w - r, b + h - r, r, 0, Math.PI / 2, false);
  p.lineTo(l + r, b + h); p.absarc(l + r, b + h - r, r, Math.PI / 2, Math.PI, false); p.lineTo(l, b + r); p.absarc(l + r, b + r, r, Math.PI, Math.PI * 1.5, false);
  return p;
}
const slab = (w: number, h: number, d: number, r: number, holes: [number, number, number, number, number][] = [], bevel = 0.0015, seg = 5) => {
  const s = rect(new T.Shape(), w, h, r);
  s.holes = holes.map(([hw, hh, hr, x, y]) => rect(new T.Path(), hw, hh, hr, x, y));
  return plateOf(s, d, bevel, seg);
};
/** A sheet-metal screw, small enough that a few edges are all it needs. */
const screw = (r = 0.0028) => join([new T.CylinderGeometry(r * 2, r * 2.1, r * 0.4, 12).translate(0, r * 0.2, 0), new T.CylinderGeometry(r * 1.4, r * 1.6, r, 6).translate(0, r * 0.9, 0)]);
/** Folded sheet: a line with a thickness, run along z. */
const folded = (line: [number, number][], t: number, len: number) => {
  const side = (k: number) => line.map(([x, y], i): [number, number] => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [x - ((b[1] - a[1]) / l) * k, y + ((b[0] - a[0]) / l) * k];
  });
  return profile([...side(-t / 2), ...side(t / 2).reverse()], len);
};

/* ------------------------------------------------------------ pictures */

/** What is printed on the machine, without a word: a thermostat scale, a limit scale, the high-voltage triangle, the hot-surface triangle. */
const prints = () => drawn("heater-prints", 512, 512, (g) => {
  g.fillStyle = "#eceeec"; g.fillRect(0, 0, 512, 512);
  const scale = (x: number, y: number, r: number, n: number) => {
    g.save(); g.translate(x, y); g.strokeStyle = "#2b3235"; g.lineCap = "butt";
    for (let i = 0; i <= n; i++) { const a = Math.PI * (0.75 + (1.5 * i) / n), long = i % 5 === 0; g.lineWidth = long ? 5 : 2.5; g.beginPath(); g.moveTo(Math.cos(a) * r, Math.sin(a) * r); g.lineTo(Math.cos(a) * r * (long ? 0.8 : 0.88), Math.sin(a) * r * (long ? 0.8 : 0.88)); g.stroke(); }
    g.restore();
  };
  scale(128, 128, 116, 30); scale(384, 128, 108, 20);
  for (const x of [128, 384]) {
    g.fillStyle = "#e3b52b"; g.fillRect(x - 128, 256, 256, 256);
    g.strokeStyle = g.fillStyle = "#1d2224"; g.lineJoin = "round"; g.lineWidth = 16;
    g.beginPath(); g.moveTo(x, 284); g.lineTo(x + 108, 474); g.lineTo(x - 108, 474); g.closePath(); g.stroke();
  }
  g.beginPath(); g.moveTo(138, 326); g.lineTo(100, 398); g.lineTo(126, 398); g.lineTo(114, 456); g.lineTo(156, 380); g.lineTo(130, 380); g.closePath(); g.fill();
  g.lineWidth = 11; g.lineCap = "round";
  for (const x of [354, 384, 414]) { g.beginPath(); g.moveTo(x, 440); g.bezierCurveTo(x - 20, 415, x + 20, 400, x, 370); g.stroke(); }
}, { repeat: false });
/** One of those four, on its own piece of plate: column and row from the top left. */
function print(col: number, row: number, w: number, round = false): T.BufferGeometry {
  const geo = round ? new T.CircleGeometry(w / 2, 40) : new T.PlaneGeometry(w, w), uv = geo.getAttribute("uv") as T.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + uv.getX(i)) / 2, (1 - row + uv.getY(i)) / 2);
  return geo;
}
/** The fire as the sight glass shows it: brightest low in the middle, tongues above. */
const flame = () => drawn("heater-flame", 128, 128, (g, rand) => {
  g.fillStyle = "#5a1c08"; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 46; i++) {
    const k = i / 46, x = 64 + (rand() - 0.5) * 84 * (1 - k * 0.6), h = (92 - k * 40) * (0.6 + rand() * 0.5), w = 15 - k * 6, glow = g.createLinearGradient(0, 122, 0, 122 - h);
    glow.addColorStop(0, `rgba(255,${150 + k * 95},${60 + k * 120},0.5)`); glow.addColorStop(1, "rgba(240,96,24,0)");
    g.fillStyle = glow; g.beginPath(); g.moveTo(x - w, 124); g.quadraticCurveTo(x - w * 0.7, 122 - h * 0.6, x + (rand() - 0.5) * 12, 122 - h); g.quadraticCurveTo(x + w * 0.7, 122 - h * 0.6, x + w, 124); g.fill();
  }
}, { repeat: false });
/** Ten centimetres of duct film laid flat: a hole low on each side, and the two creases it was folded along on the roll. */
const film = () => drawn("heater-film", 128, 1024, (g) => {
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 128, 1024);
  for (const v of [0.25, 0.75]) { g.fillStyle = "rgba(150,164,168,0.35)"; g.fillRect(0, v * 1024 - 1, 128, 2); }
  for (const v of [0.347, 0.653]) { g.fillStyle = "#c9d1d3"; g.beginPath(); g.ellipse(64, v * 1024, 11, 6, 0, 0, TAU); g.fill(); g.fillStyle = "#4d575b"; g.beginPath(); g.ellipse(64, v * 1024, 7.5, 4, 0, 0, TAU); g.fill(); }
});
/** Fine creases of thin film, as heights. */
const crinkle = () => drawn("heater-crinkle", 512, 512, (g, rand) => {
  g.fillStyle = "#808080"; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 240; i++) {
    const x = rand() * 512, y = rand() * 512, a = (rand() - 0.5) * 1.5, l = 30 + rand() * 130, up = rand() > 0.5;
    for (const [ox, oy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) for (const [w, k] of [[14, 0.04], [8, 0.06], [3, 0.08]]) {
      g.strokeStyle = up ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${k})`; g.lineWidth = w;
      g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + Math.cos(a) * l * 0.5 + 8, y + oy + Math.sin(a) * l * 0.5 - 8, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke();
    }
  }
}, { colour: false });

/* ------------------------------------------------------------ the duct */

/** Film on a spigot, x from the start of the film. `hooks` hold its top; it is tied off at `end`. */
type Duct = { taut: T.BufferGeometry; limp: T.BufferGeometry; /** Where the cord sits, blown up and limp. */ tie: { at: T.Vector3; lean: number }[] };
const CLAMP = 0.03, NECK = 0.012, /** Where the spigot ends inside the film. */ RIM = 0.1;
/**
 * Two shapes of one sheet, so blowing up is a move from one to the other: the
 * tube under pressure, and the same film hanging from its hooks with folds
 * running down from each of them.
 */
function duct(end: number, hooks: number[], near: boolean): Duct {
  const N = near ? 76 : 40, DOME = near ? 18 : 9, TAIL = near ? 6 : 3, shoulder = Math.min(0.19, end * 0.45), from = end - shoulder, tail = 0.085, last = hooks[hooks.length - 1];
  const rows: { s: number; dome: number; tail: number }[] = [], span = (a: number, b: number, n: number) => { for (let i = 0; i < n; i++) rows.push({ s: a + ((b - a) * i) / n, dome: 0, tail: 0 }); };
  if (near) { span(0, CLAMP - 0.01, 4); span(CLAMP - 0.01, CLAMP + 0.01, 2); span(CLAMP + 0.01, 0.055, 4); span(0.055, Math.min(0.2, from), 11); }
  else { span(0, 0.055, 2); span(0.055, Math.min(0.2, from), 6); }
  if (from > 0.2) span(0.2, from, Math.ceil((from - 0.2) / (near ? 0.019 : 0.07)));
  for (let i = 0; i < DOME; i++) rows.push({ s: from + shoulder * Math.sin((i / DOME) * (Math.PI / 2)), dome: i / DOME, tail: 0 });
  for (let i = 0; i <= TAIL; i++) rows.push({ s: end + (tail * i) / TAIL, dome: 1, tail: i / TAIL });
  const taut: number[] = [], slack: number[] = [], uv: number[] = [], idx: number[] = [], soft = T.MathUtils.smoothstep;
  const tie = [{ at: v3(end + NECK, CY, 0), lean: 0 }, { at: v3(0, 0, 0), lean: 0 }], high = CY + ROUND + 0.004, low = CY + SPIGOT;
  let px = 0, py = 0, was = 0;
  rows.forEach(({ s, dome, tail: t }, i) => {
    // Limp: the top dips between hooks; past the last one the whole end falls, the knot lowest.
    const lean = 1.05 * soft(s, last - 0.02, end + 0.03), next = hooks.find((h) => h > s), prev = [...hooks].reverse().find((h) => h <= s) ?? RIM;
    const limp = soft(s, RIM, RIM + 0.26), tall = T.MathUtils.lerp(SPIGOT * 2, 0.61 + 0.02 * Math.sin(s * 9), limp);
    if (s <= last) {
      const f = next ? Math.max(0, (s - prev) / (next - prev)) : 0;
      px = s; py = (prev === RIM ? T.MathUtils.lerp(low, high, f) : high) - (next ? Math.min(0.075, (next - prev) * 0.17) * 4 * f * (1 - f) : 0) - tall / 2;
    } else { px += (s - was) * Math.cos(lean); py -= (s - was) * Math.sin(lean); }
    was = s;
    if (t && !tie[1].lean) tie[1] = { at: v3(px + Math.cos(lean) * (end + NECK - s), py - Math.sin(lean) * (end + NECK - s), 0), lean };
    const tilt = t ? lean : lean * (0.3 + 0.7 * dome ** 3), close = Math.cos((dome * Math.PI) / 2), full = T.MathUtils.lerp(TIE / 0.3, 1, close ** 0.8), flare = Math.max(0, (t - 0.3) / 0.7);
    for (let j = 0; j <= N; j++) {
      const a = (j / N) * TAU, c = Math.cos(a), n = Math.sin(a), past = Math.max(0, s - CLAMP - 0.009), hem = Math.max(0, CLAMP - 0.009 - s) / CLAMP;
      const gather = Math.cos(19 * a + 0.9 * Math.sin(3 * a)), pleat = Math.cos(13 * a + 0.8 * Math.sin(2 * a) + dome * 0.6);
      const neck = (TIE + 0.03 * flare ** 0.8) * (1 + (0.06 + 0.3 * flare) * pleat);
      let r = SPIGOT + 0.0022 + 0.007 * hem * (1 + 0.8 * gather) + (ROUND - SPIGOT - 0.0022) * (1 - Math.exp(-past / 0.035)) + 0.0042 * Math.exp(-past / 0.05) * Math.min(1, past / 0.012) * gather;
      r += Math.min(1, past / 0.15) * (0.0016 * Math.sin(s * 21 + 2 * a) + 0.0011 * Math.sin(s * 47 - 3 * a + 1));
      const top = a > Math.PI ? a - TAU : a;
      for (const h of hooks) r += 0.009 * Math.exp(-(((s - h) / 0.035) ** 2) - (top / 0.14) ** 2);
      // On the spigot the film keeps its fit whether it is blown up or not.
      const fit = (r - SPIGOT) * (1 - limp);
      if (dome) r = t ? neck : TIE + (r - TIE) * close ** 0.86 + 0.013 * Math.sin(dome * Math.PI) * pleat;
      taut.push(s, CY + r * c - 0.02 * flare ** 2, r * n);
      // Limp: a pear hung by its stalk, as far round as the full tube, less what the folds take up.
      const down = (1 - c) / 2, wide = T.MathUtils.lerp(SPIGOT, 0.125 + 0.02 * Math.sin(s * 13 + 1), limp), pear = T.MathUtils.lerp(1, 0.32 + 0.95 * down ** 1.15, limp);
      let fold = 0.005 * Math.sin(s * 34 + 3 * a + 1.3) + 0.004 * Math.sin(s * 57 - 5 * a) + 0.007 * Math.sin((down * tall * TAU) / 0.14 + 4 * Math.sin(s * 8) + (n > 0 ? 0.9 : 0)) * Math.abs(n);
      for (const h of hooks) { const dx = s - h, dy = down * tall + 0.015, way = Math.atan2(dx, dy), far = Math.hypot(dx, dy); fold += 0.018 * Math.cos(way * 11 + (n > 0 ? 0.8 : 0)) * Math.exp(-((way / 0.85) ** 2) - far / 0.5) * soft(far, 0.03, 0.2); }
      // The short piece in the house has no fine creases to show that it hangs empty: its folds are deeper.
      fold = fold * (near ? 1 : 2) * limp * Math.min(1, close * 1.6) + 0.012 * Math.sin(dome * Math.PI) * pleat;
      const up = t ? neck * c : (tall / 2 + fit) * full * c + fold * c * 0.4, over = t ? neck * n : (wide + fit) * full * pear * n + fold * n;
      slack.push(px + Math.sin(tilt) * up, py + Math.cos(tilt) * up, over);
      uv.push(s, j / N);
      if (i && j) { const q = i * (N + 1) + j; idx.push(q - N - 2, q - N - 1, q - 1, q - 1, q - N - 1, q); }
    }
  });
  const shape = (pos: number[]) => {
    const g = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setIndex(idx);
    g.computeVertexNormals();
    // The sheet meets itself at the top: both sides of that line take the same direction, or it shows as a cut.
    const n = g.getAttribute("normal"), p = v3(0, 0, 0), q = v3(0, 0, 0);
    rows.forEach((_, i) => { const u = i * (N + 1), w = u + N; p.fromBufferAttribute(n, u).add(q.fromBufferAttribute(n, w)).normalize(); n.setXYZ(u, p.x, p.y, p.z); n.setXYZ(w, p.x, p.y, p.z); });
    return g;
  };
  const [full, limp] = [taut, slack].map((pos) => shape(pos).setAttribute("uv", new T.Float32BufferAttribute(uv, 2)));
  return { taut: full, limp, tie };
}

/* ------------------------------------------------------------ as one of many, in the house */

/** The furnace's sides next to each other (both flanks are the same), then the door of its control box, the duct's film rolled out, and a white spot. */
const SHEET: Sheet = { k: 340, w: 1024, h: 512 }, BASE = PANELS[2][1] * SHEET.k + 2;
const SIDES = { front: { x: 138, y: BASE }, back: { x: 414, y: BASE }, right: { x: 718, y: BASE }, left: { x: 718, y: BASE } }, FRONT_DOOR: Face = { x: 950, y: 79 }, BLANK: [number, number] = [950 / SHEET.w, 1 - 470 / SHEET.h];
/** The film's place: `k` dots to a metre along the duct, all the way round in `h`. */
/** In the house: how long the duct is, and how far along it goes through the plant room's wall and the end wall of the house. */
const WALLS = [ROOM.x0, HOUSE.x1].map((x) => (HEATER_X - x) / LARGER - X - 0.055), LONG = WALLS[1] + 0.52;
const FILM = { x: 892, y: 166, k: 116 / (LONG + 0.1), w: 116, h: 256 };
const ENAMEL = "#e2e1d9", GREY = "#c5cac9", BLACK = "#25292b";
const picture = (label: string) => drawn(`heater-far:${label}`, SHEET.w, SHEET.h, (g) => {
  g.fillStyle = ENAMEL; g.fillRect(0, 0, SHEET.w, SHEET.h);
  const gap = "rgba(29,33,35,0.8)", pin = "rgba(70,76,76,0.55)", low = PANELS[0][0] - 0.01, high = PANELS[2][1], drawnFrom = prints().image as HTMLCanvasElement;
  /** One of the four prints, `w` metres wide about a place. */
  const stamp = (at: Face, x: number, y: number, w: number, col: number, row: number, round = false) => {
    g.save(); g.beginPath();
    if (round) g.arc(at.x + x * SHEET.k, at.y - y * SHEET.k, (w / 2) * SHEET.k, 0, TAU); else g.rect(at.x + (x - w / 2) * SHEET.k, at.y - (y + w / 2) * SHEET.k, w * SHEET.k, w * SHEET.k);
    g.clip(); g.drawImage(drawnFrom, col * 256, row * 256, 256, 256, at.x + (x - w / 2) * SHEET.k, at.y - (y + w / 2) * SHEET.k, w * SHEET.k, w * SHEET.k); g.restore();
  };
  const seams = (box: (x: number, y: number, w: number, h: number, fill: string) => void, w: number) => { box(0, low + 0.004, w, 0.008, gap); for (const y of [0.558, 0.978]) box(0, y, w, 0.0062, gap); };
  drawFace(g, SHEET, SIDES.front, -X, X, low, high, (box, disc) => {
    seams(box, X * 2);
    for (const x of [-0.375, 0.375]) for (const [a, b] of PANELS) for (const y of [a + 0.026, b - 0.026]) disc(x, y, 0.0055, pin);
    for (const y of RIBS.at) { box(RIBS.x, y, RIBS.w, 0.021, "#ecebe4"); box(RIBS.x, y - 0.0085, RIBS.w, 0.007, "#c2c1b9"); }
    box(NAME.x, NAME.y, NAME.w + 0.016, NAME.h + 0.014, "#a9afaf"); box(NAME.x, NAME.y, NAME.w, NAME.h, "#f5f6f4");
    box(LIMIT.x, LIMIT.y, LIMIT.w + 0.004, LIMIT.h + 0.004, GREY);
  });
  stamp(SIDES.front, LIMIT.x, LIMIT.y + 0.015, 0.068, 1, 0, true); stamp(SIDES.front, LIMIT.x, 1.065, 0.055, 1, 1);
  g.fillStyle = "#1f2629"; g.textAlign = "center"; g.textBaseline = "middle";
  // As large as `sign` sets it on the bench.
  let size = 16;
  g.font = `700 ${size}px Pretendard, system-ui, sans-serif`;
  size *= Math.min(1, 96 / g.measureText(label).width);
  g.font = `700 ${size}px Pretendard, system-ui, sans-serif`; g.fillText(label, SIDES.front.x + NAME.x * SHEET.k, SIDES.front.y - NAME.y * SHEET.k + 1);
  drawFace(g, SHEET, SIDES.right, B, F, low, high, (box, disc) => {
    seams(box, F * 2);
    for (const z of [-1, 1]) box(z * (DEEP / 2 + 0.0025), (low + high) / 2, 0.005, high - low, gap);
    // Blades that shed drips: the lit face of each, and the dark it leaves under it.
    box(0, GRILLE.y, GRILLE.w + 0.008, GRILLE.h + 0.008, "#a5a59e"); box(0, GRILLE.y, GRILLE.w, GRILLE.h, "#8f9391");
    for (let i = 0; i < GRILLE.n; i++) { const y = GRILLE.top - i * GRILLE.step; box(0, y, GRILLE.w, 0.027, "#efeee7"); box(0, y + 0.0095, GRILLE.w, 0.008, "#f9f8f2"); }
    for (const z of [-1, 1]) { disc(z * LATCH.z, LATCH.y, 0.013, BLACK); for (const y of [0.585, 0.952, 1.005, 1.545]) disc(z * 0.425, y, 0.0055, pin); }
    // The middle sheet is broken along its diagonals: four faces that take the light a little differently.
    const w = DEEP / 2 - 0.035, h = 0.173, at = [[-w, -h], [w, -h], [w, h], [-w, h]];
    at.forEach(([x, y], i) => { const [u, v] = at[(i + 1) % 4]; g.fillStyle = ["rgba(40,44,44,0.07)", "rgba(40,44,44,0.03)", "rgba(255,255,255,0.22)", "rgba(40,44,44,0.03)"][i]; g.beginPath(); g.moveTo(0, FIRE.y); g.lineTo(x, FIRE.y + y); g.lineTo(u, FIRE.y + v); g.closePath(); g.fill(); });
  });
  drawFace(g, SHEET, SIDES.back, -X, X, low, high, (box, disc) => { seams(box, X * 2); for (const x of [-0.375, 0.375]) for (const [a, b] of PANELS) for (const y of [a + 0.026, b - 0.026]) disc(x, y, 0.0055, pin); });
  g.fillStyle = GREY; g.fillRect(886, 0, 138, 160);
  drawFace(g, SHEET, FRONT_DOOR, -CAB.w / 2, CAB.w / 2, -CAB.h / 2, CAB.h / 2, (box, disc) => {
    disc(0, 0.022, 0.066, BLACK); disc(0, 0.022, 0.057, "#eceeec");
    box(0.078, -0.135, 0.07, 0.07, BLACK); disc(-0.02, -0.135, 0.018, BLACK);
    for (const y of [-0.15, 0.15]) { disc(0.153, y, 0.011, "#8f9696"); box(0.153, y, 0.013, 0.003, "#1d2123"); }
  });
  stamp(FRONT_DOOR, 0, 0.022, 0.114, 0, 0, true); stamp(FRONT_DOOR, -0.115, -0.135, 0.055, 0, 1);
  // The film: the spigot shows through where it starts, then the holes, low on each side, only where the duct is among the crop.
  g.fillStyle = "#e0e6e7"; g.fillRect(FILM.x - 6, FILM.y - 5, FILM.w + 12, FILM.h + 10);
  const along = (a: number, b: number, fill: string) => { g.fillStyle = fill; g.fillRect(FILM.x + a * FILM.k - (a ? 0 : 6), FILM.y - 5, (b - a) * FILM.k + (a ? 0 : 6), FILM.h + 10); };
  along(0, RIM, "#c9d0d1"); along(CLAMP - 0.007, CLAMP + 0.007, "#9aa1a2"); along(RIM - 0.006, RIM, "#b4bbbd");
  for (let s = WALLS[1] + 0.12; s < LONG - 0.1; s += 0.12) for (const v of [0.347, 0.653]) { g.fillStyle = "#59646a"; g.beginPath(); g.ellipse(FILM.x + s * FILM.k, FILM.y + v * FILM.h, 1, 2, 0, 0, TAU); g.fill(); }
  g.fillStyle = "#fff"; g.fillRect(886, 430, 138, 82);
}, { repeat: false });

/* ------------------------------------------------------------ the furnace */

export const buildHeater: Build = ({ place, label }) => {
  // On the bench it is built part by part. In the house it is one of many: the same furnace with fewer corners, what lies flat on it drawn, all in one coat.
  const root = new T.Group(), near = place === "bench", run = near ? 1.13 : LONG;
  // On the bench cabinet and duct together stand in the middle, so the cabinet is off to the left by half the duct. In the house the cabinet stands where it stands, and the duct leaves on the side the crop is.
  const cx = near ? -(0.055 + run + 0.085) / 2 : 0, c = group(root, cx, 0, 0), wall = cx + X, arm = group(root, 0, 0, 0);
  if (!near) arm.rotation.y = Math.PI;
  // What is printed: on the bench the scales and the warning signs; in the house the whole cabinet and the film, on the one coat that everything else wears too.
  const printed = new T.MeshStandardMaterial({ map: near ? prints() : picture(label), vertexColors: !near, roughness: 0.5 });
  const { enamel, iron, grey, hot, alloy, galv, steel, brass, copper, black, shade, yellow, rope } = near
    ? {
      enamel: M.paint(ENAMEL), iron: M.paint("#4d565a"), grey: M.paint(GREY), hot: M.cast("#626a6d", { roughness: 0.62, bumpScale: 0.22 }), alloy: M.cast("#b3b9ba", { metalness: 0.5, roughness: 0.45, bumpScale: 0.18 }),
      galv: M.galv(), steel: M.stainless({ color: "#e2e6e7", metalness: 0.72, envMapIntensity: 1.3 }), brass: M.brass(), copper: M.copper(), black: M.plastic(BLACK), shade: M.plastic("#1d2123", { roughness: 0.95 }), yellow: M.plastic("#dfae22"), rope: M.plastic("#d8d3c4", { roughness: 0.95 }),
    }
    // Metal from afar is the grey, or the yellow, that it shows on average.
    : { enamel: tone(ENAMEL), iron: tone("#4d565a"), grey: tone(GREY), hot: tone("#5f676a"), alloy: tone("#a6adae"), galv: tone("#969da0"), steel: tone("#b2b8ba"), brass: tone("#94804f"), copper: tone("#9a6a50"), black: tone(BLACK), shade: tone("#1d2123"), yellow: tone("#dfae22"), rope: tone("#d8d3c4") };
  /** Corners round a turned part, out of the number the bench gives it. */
  const round = (n: number) => (near ? n : Math.max(8, Math.round(n * 0.4)));
  /** A plate with round corners, its edges broken only where that can be seen. */
  const plate = (w: number, h: number, d: number, r: number, bevel = 0.0015) => (near ? slab(w, h, d, r, [], bevel) : slab(w, h, d, r, [], 0, 2));
  /** Heads of screws and bolts: nobody sees one from across the house. */
  const heads: typeof scatter = (...list) => { if (near) scatter(...list); };
  const face = (list: [number, number][], z: number, r = 0.0028, on: T.Object3D = c) => heads(on, r < 0.0052 ? screw(r) : boltHead(r), steel, list.map(([x, y]) => ({ at: v3(x, y, z), up: OUT })));

  /* The skid: folded channel with two fork openings, on four levelling feet. */
  if (near) for (const s of [1, -1]) {
    const front = part(c, slab(X * 2 - 0.012, 0.078, 0.005, 0.003, [[0.17, 0.044, 0.012, -0.2, 0], [0.17, 0.044, 0.012, 0.2, 0]]), iron, 0, 0.079, s * (F - 0.006));
    front.rotation.y = s > 0 ? 0 : Math.PI;
    part(c, folded([[-0.045, 0.036], [0, 0.036], [0, -0.036], [-0.045, -0.036]], 0.004, F * 2 - 0.018), iron, s * (X - 0.008), 0.079, 0).scale.x = s;
    for (const z of [F - 0.05, B + 0.05]) {
      part(c, edged([[0, 0], [0.034, 0], [0.034, 0.008], [0.022, 0.016], [0, 0.016]], 28), black, s * (X - 0.045), 0, z);
      part(c, cyl(0.008, 0.04, 14), steel, s * (X - 0.045), 0.034, z);
      part(c, new T.CylinderGeometry(0.0135, 0.0135, 0.01, 6), steel, s * (X - 0.045), 0.035, z);
    }
  } else {
    part(c, box(X * 2 - 0.012, 0.078, F * 2 - 0.012), iron, 0, 0.079, 0);
    for (const x of [-0.2, 0.2]) part(c, box(0.17, 0.044, F * 2 - 0.009), shade, x, 0.079, 0);
    for (const x of [-1, 1]) for (const z of [F - 0.05, B + 0.05]) part(c, turned([[0, 0], [0.034, 0], [0.034, 0.009], [0.014, 0.017], [0.012, 0.042]], 8), black, x * (X - 0.045), 0, z);
  }

  /* The cabinet: panels on a dark core, so every gap between them is a real gap. */
  if (near) {
    part(c, box(0.7, 0.45, F * 2 - 0.03), shade, 0, Y0 + 0.225, 0);
    part(c, box(X * 2 - 0.02, 1.03, F * 2 - 0.02), shade, 0, 1.065, 0);
    // The gaps are filled to just under the skin: any deeper, and the sun leaks in past the shadow and shows as dots along them.
    for (const [i, [, y]] of PANELS.entries()) if (i < 2) part(c, box(X * 2 - 0.001, 0.0066, F * 2 - 0.001), shade, 0, y + 0.003, 0);
    for (const z of [-1, 1]) part(c, box(X * 2 - 0.001, 1.44, 0.006), shade, 0, 0.848, z * (DEEP / 2 + 0.0025));
    PANELS.forEach(([a, b]) => { for (const s of [1, -1]) part(c, rbox(X * 2, b - a, 0.02, CREASE, 1), enamel, 0, (a + b) / 2, s * (F - 0.01)); });
    part(c, rbox(X * 2 + 0.018, ROOF, F * 2 + 0.018, 0.007, 3), enamel, 0, Y1 - 0.0135, 0);
    face([-0.375, 0.375].flatMap((x) => [0.15, 0.53, 0.585, 0.952, 1.005, 1.545].map((y): [number, number] => [x, y])), F);
    // Pressed ribs stiffen the one large plain sheet at the front.
    for (const y of RIBS.at) { const rib = part(c, new T.CapsuleGeometry(0.011, RIBS.w, 5, 14).rotateZ(Math.PI / 2), enamel, RIBS.x, y, F - 0.0006); rib.scale.z = 0.42; }
    for (const s of [1, -1]) {
      const side = group(c);
      side.scale.x = s;
      // Low: the return air. The frame lifts out on two latches; its blades shed drips.
      part(side, slab(DEEP, 0.431, 0.018, 0.003, [[GRILLE.w, GRILLE.h, 0.01, 0, 0]], CREASE).rotateY(Math.PI / 2), enamel, X - 0.009, GRILLE.y, 0);
      for (let i = 0; i < GRILLE.n; i++) part(side, folded([[-0.032, 0.0135], [-0.027, 0.0135], [-0.004, -0.009], [-0.004, -0.0145]], 0.0016, 0.764), enamel, X - 0.003, GRILLE.top - i * GRILLE.step, 0);
      part(side, box(0.01, 0.34, 0.012), enamel, X - 0.028, 0.34, 0);
      for (const z of [-LATCH.z, LATCH.z]) {
        const latch = group(side, X, LATCH.y, z);
        part(latch, edged([[0, 0], [0.013, 0], [0.013, 0.003], [0, 0.005]], 24).rotateZ(-Math.PI / 2), black);
        part(latch, rbox(0.009, 0.006, 0.022, 0.002, 1), black, 0.006, 0, 0).rotation.x = 0.5;
      }
      // Middle: broken along its diagonals, as large plain sheets are, so it does not drum.
      part(side, rbox(0.02, 0.414, DEEP, CREASE, 1), enamel, X - 0.01, FIRE.y, 0);
      const w = DEEP / 2 - 0.035, h = 0.173, x = X + 0.0004, peak: [number, number, number] = [X + 0.0065, FIRE.y, 0], at: [number, number, number][] = [[x, FIRE.y - h, w], [x, FIRE.y - h, -w], [x, FIRE.y + h, -w], [x, FIRE.y + h, w]], sheet = new T.BufferGeometry();
      sheet.setAttribute("position", new T.Float32BufferAttribute(at.flatMap((p, i) => [...p, ...at[(i + 1) % 4], ...peak]), 3));
      sheet.computeVertexNormals();
      part(side, join([sheet]), enamel);
      part(side, rbox(0.02, 0.59, DEEP, CREASE, 1), enamel, X - 0.01, 1.276, 0);
      heads(side, screw(), steel, [-0.425, 0.425].flatMap((z) => [0.585, 0.952, 1.005, 1.545].map((y) => ({ at: v3(X, y, z), up: v3(1, 0, 0) }))));
    }
  } else {
    // Seams, ribs, blades and latches are drawn. It runs from inside the skid to inside the roof, so no sun gets through between them.
    const sill = Y0 - 0.003;
    part(c, drawnCabinet(X * 2, PANELS[2][1] + 0.004 - sill, F * 2, 0.004, sill, SHEET, SIDES), printed, 0, sill, 0);
    part(c, rbox(X * 2 + 0.018, ROOF, F * 2 + 0.018, 0.006, 1), enamel, 0, Y1 - 0.0135, 0);
  }
  // The outlet not in use is closed with a round plate.
  part(c, edged([[0.27, 0], [0.27, 0.003], [0.235, 0.003], [0.225, 0.01], [0, 0.01]], round(56)).rotateZ(Math.PI / 2), enamel, -X, CY, 0);
  heads(c, screw(), steel, Array.from({ length: 8 }, (_, i) => ({ at: v3(-X - 0.003, CY + Math.cos(((i + 0.5) / 8) * TAU) * 0.253, Math.sin(((i + 0.5) / 8) * TAU) * 0.253), up: v3(-1, 0, 0) })));

  /* The combustion chamber's front: a heavy plate on rope seal, with the burner and the sight glass. */
  const fire = group(c, 0, FIRE.y, F);
  part(fire, plate(FIRE.w + 0.012, FIRE.h + 0.012, 0.006, 0.03), rope, 0, 0, 0.002);
  part(fire, plate(FIRE.w, FIRE.h, 0.012, 0.026, 0.0025), hot, 0, 0, 0.011);
  face([-0.285, 0, 0.285].flatMap((x) => [-0.138, 0.138].map((y): [number, number] => [x, y])), 0.017, 0.0055, fire);
  const eye = group(fire, 0.205, 0.045, 0.017), disc = new T.CircleGeometry(0.0465, round(36));
  part(eye, (near ? edged([[0.07, 0], [0.07, 0.01], [0.062, 0.016], [0.05, 0.018], [0.046, 0.016], [0.046, 0.002]], 48) : turned([[0.07, 0], [0.068, 0.012], [0.05, 0.018], [0.046, 0.003]], 18)).rotateX(Math.PI / 2), alloy);
  // Near by, the fire lights the glass from behind; from afar its picture comes and goes over dark glass.
  const glow = near ? M.lit("#ffffff", { emissiveMap: flame(), roughness: 0.6 }) : new T.MeshBasicMaterial({ map: flame(), transparent: true, depthWrite: false });
  if (near) { part(eye, disc, glow, 0, 0, 0.003).castShadow = false; part(eye, disc, M.glass({ opacity: 0.1 }), 0, 0, 0.0125); }
  else { part(eye, disc, tone("#4d5150"), 0, 0, 0.004); fx(part(eye, disc.clone(), glow, 0, 0, 0.0055)); }
  face([0.4, 1.4, 2.4, 3.4, 4.4, 5.4].map((k): [number, number] => [Math.cos((k / 6) * TAU) * 0.058, Math.sin((k / 6) * TAU) * 0.058]), 0.0165, 0.0026, eye);

  /* The burner: flange, blast tube, cast fan case, and the cover over ignition and controls. */
  const gun = group(fire, -0.07, -0.012, 0.017);
  part(gun, plate(0.2, 0.2, 0.012, 0.022), alloy, 0, 0, 0.006);
  face([[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]], 0.012, 0.005, gun);
  part(gun, cylZ(0.062, 0.05, round(36)), steel, 0, 0, 0.03);
  part(gun, plate(0.236, 0.27, 0.022, 0.03, 0.003), alloy, 0, -0.012, 0.062);
  const cover = new T.Shape();
  cover.moveTo(0.077, -0.14); cover.lineTo(0.2, -0.14); cover.quadraticCurveTo(0.272, -0.14, 0.28, -0.07); cover.lineTo(0.288, 0.01); cover.quadraticCurveTo(0.29, 0.05, 0.262, 0.07); cover.lineTo(0.22, 0.1); cover.quadraticCurveTo(0.2, 0.115, 0.17, 0.115); cover.lineTo(0.077, 0.115);
  part(gun, (near ? plateOf(cover, 0.222, 0.012, 14) : plateOf(cover, 0.222, 0, 3)).rotateY(-Math.PI / 2), iron);
  part(gun, box(0.2236, 0.003, 0.2), shade, 0, -0.088, 0.1795);
  // Combustion air comes in through slots on the right; the motor's end looks out on the left with the oil pump under it.
  part(gun, cylX(0.05, 0.012, round(40)), black, 0.114, -0.045, 0.18);
  if (near) for (let i = 0; i < 7; i++) { const y = (i - 3) * 0.0125; part(gun, box(0.004, 0.0045, Math.sqrt(0.046 ** 2 - y * y) * 2), iron, 0.121, -0.045 + y, 0.18); }
  part(gun, (near ? edged([[0.052, 0], [0.052, 0.03], [0.04, 0.042], [0, 0.042]], 36) : turned([[0.052, 0], [0.052, 0.03], [0.04, 0.042], [0, 0.042]], 14)).rotateZ(Math.PI / 2), alloy, -0.11, 0.0, 0.17);
  part(gun, near ? rbox(0.05, 0.052, 0.056, 0.006, 1) : box(0.05, 0.052, 0.056), alloy, -0.133, -0.088, 0.17);
  if (near) {
    part(gun, edged([[0.021, 0], [0.021, 0.004], [0.017, 0.007], [0, 0.007]], 28).rotateX(Math.PI / 2), black, 0.055, 0.03, 0.2865);
    part(gun, turned([[0.0115, 0], [0.0115, 0.009], [0.0095, 0.0115], [0, 0.012]], 24).rotateX(Math.PI / 2), grey, 0.055, 0.03, 0.292);
    for (const x of [-0.085, 0.085]) part(gun, cylZ(0.009, 0.012, 20), black, x, -0.062, 0.2835);
  } else part(gun, cylZ(0.019, 0.01, 8), black, 0.055, 0.03, 0.289);

  /* Oil: a copper line up from the floor, a shut-off with a yellow lever, a filter, and two hoses to the pump. */
  const ox = -0.265, oy = 0.505, oz = F + 0.055, rise = -0.352;
  const pump = v3(-0.07 - 0.133, FIRE.y - 0.012 - 0.114, F + 0.017 + 0.17);
  if (near) {
    part(c, slab(0.075, 0.12, 0.004, 0.006), galv, ox, oy - 0.034, F + 0.002);
    face([[ox - 0.025, oy + 0.013], [ox + 0.025, oy + 0.013]], F + 0.004, 0.003);
    part(c, rbox(0.022, 0.024, 0.056, 0.003, 1), galv, ox, oy - 0.017, F + 0.03);
    part(c, edged([[0, 0], [0.018, 0], [0.026, 0.008], [0.026, 0.055], [0.03, 0.057], [0.03, 0.075], [0.014, 0.08], [0, 0.08]], 32), alloy, ox, oy - 0.088, oz);
    part(c, rbox(0.084, 0.032, 0.046, 0.005, 1), alloy, ox, oy, oz);
    part(c, new T.CylinderGeometry(0.014, 0.014, 0.03, 6).rotateZ(Math.PI / 2), brass, ox - 0.053, oy, oz);
    part(c, pipe(route([v3(ox - 0.066, oy, oz), v3(rise, oy, oz), v3(rise, 0.39, oz)], 0.02), 0.008, 14), copper);
    for (const y of [0.402, 0.332]) part(c, new T.CylinderGeometry(0.0155, 0.0155, 0.022, 6), brass, rise, y, oz);
    part(c, rbox(0.032, 0.05, 0.032, 0.007, 1), brass, rise, 0.367, oz);
    part(c, cylZ(0.0065, 0.024, 14), brass, rise, 0.367, oz + 0.024);
    // Open: the lever lies along the pipe.
    part(c, folded([[0, 0.012], [0, -0.014], [0.009, -0.024], [0.009, -0.088]], 0.003, 0.015).rotateY(-Math.PI / 2), yellow, rise, 0.367, oz + 0.034);
    part(c, new T.CylinderGeometry(0.0075, 0.0075, 0.006, 6).rotateX(Math.PI / 2), steel, rise, 0.367, oz + 0.0385);
    part(c, pipe(route([v3(rise, 0.335, oz), v3(rise, 0, oz)]), 0.008, 14), copper);
    part(c, edged([[0.026, 0], [0.026, 0.003], [0.009, 0.004]], 24), galv, rise, 0, oz);
    part(c, rbox(0.03, 0.03, 0.004, 0.0015, 1), galv, rise, 0.2, F + 0.002);
    part(c, cylZ(0.004, 0.045, 12), galv, rise, 0.2, F + 0.024);
    part(c, edged([[0.0082, 0], [0.0115, 0], [0.0115, 0.016], [0.0082, 0.016]], 20, 0.0005), galv, rise, 0.192, oz);
  } else {
    part(c, box(0.022, 0.024, 0.056), galv, ox, oy - 0.017, F + 0.03);
    part(c, turned([[0, 0], [0.024, 0.004], [0.028, 0.06], [0.028, 0.08]], 8), alloy, ox, oy - 0.088, oz);
    part(c, box(0.084, 0.032, 0.046), alloy, ox, oy, oz);
    part(c, pipe(route([v3(ox - 0.04, oy, oz), v3(rise, oy, oz), v3(rise, 0, oz)], 0.02), 0.008, 5), copper);
    part(c, box(0.032, 0.086, 0.032), brass, rise, 0.367, oz);
    part(c, box(0.016, 0.088, 0.005), yellow, rise, 0.33, oz + 0.036);
  }
  // Two hoses let the burner swing out; from afar they are one.
  for (const [k, y, dx] of near ? [[1, oy + 0.004, -0.012], [-1, oy - 0.004, 0.012]] : [[0, oy, 0]]) {
    const z = oz + k * 0.012, turnX = ox + 0.125 + k * 0.012, dip = 0.45 - k * 0.012;
    if (near) { part(c, cylX(0.0085, 0.016, 14), brass, ox + 0.049, y, z); part(c, cyl(0.0085, 0.016, 14), brass, pump.x + dx, pump.y - 0.004, pump.z); }
    part(c, pipe(route([v3(ox + 0.05, y, z), v3(turnX, y - 0.006, z + 0.01), v3(turnX - 0.01, dip, pump.z), v3(pump.x + dx, dip + 0.02, pump.z), v3(pump.x + dx, pump.y - 0.005, pump.z)], 0.08), near ? 0.0068 : 0.009, near ? 10 : 4), black);
  }

  /* Control box: door on hinges, one lamp, the thermostat, a selector, the isolator. */
  const cab = group(c, CAB.x, CAB.y, F), door = CAB.door;
  if (near) {
    part(cab, rbox(CAB.w, CAB.h, 0.11, 0.008), grey, 0, 0, 0.055);
    part(cab, box(CAB.w - 0.014, CAB.h - 0.014, 0.004), shade, 0, 0, 0.1115);
    part(cab, rbox(CAB.w, CAB.h, 0.016, 0.006), grey, 0, 0, 0.121);
    for (const y of [-0.15, 0.15]) { part(cab, cyl(0.0065, 0.05, 14), steel, -0.178, y, 0.114); part(cab, cylZ(0.011, 0.004, 24), steel, 0.153, y, door + 0.001); part(cab, box(0.014, 0.003, 0.002), shade, 0.153, y, door + 0.0036).rotation.z = 0.7; }
    part(cab, edged([[0.066, 0], [0.066, 0.005], [0.06, 0.008], [0.056, 0.006], [0.056, 0]], 48).rotateX(Math.PI / 2), black, 0, 0.022, door);
    part(cab, print(0, 0, 0.114, true), printed, 0, 0.022, door + 0.003);
    part(cab, edged([[0.031, 0], [0.029, 0.02], [0.026, 0.023], [0, 0.023]], 32).rotateX(Math.PI / 2), black, 0, 0.022, door + 0.002);
    part(cab, rbox(0.07, 0.07, 0.008, 0.004, 1), black, 0.078, -0.135, door + 0.004);
    part(cab, edged([[0.025, 0], [0.025, 0.01], [0.022, 0.013], [0, 0.013]], 32).rotateX(Math.PI / 2), iron, 0.078, -0.135, door + 0.008);
    part(cab, rbox(0.017, 0.056, 0.018, 0.005, 1), iron, 0.078, -0.135, door + 0.028);
    part(cab, edged([[0.018, 0], [0.018, 0.005], [0.015, 0.008], [0, 0.008]], 28).rotateX(Math.PI / 2), black, -0.02, -0.135, door);
    part(cab, rbox(0.008, 0.028, 0.014, 0.003, 1), black, -0.02, -0.135, door + 0.013).rotation.z = 0.7;
    part(cab, print(0, 1, 0.055), printed, -0.115, -0.135, door + 0.0008);
  } else {
    part(cab, rbox(CAB.w, CAB.h, door, 0.006, 1), grey, 0, 0, door / 2);
    part(cab, box(CAB.w + 0.0015, CAB.h + 0.0015, 0.003), shade, 0, 0, 0.1115);
    part(cab, fromSheet(new T.PlaneGeometry(CAB.w - 0.014, CAB.h - 0.014), SHEET, FRONT_DOOR), printed, 0, 0, door + 0.0008);
    part(cab, cylZ(0.03, 0.022, 14), black, 0, 0.022, door + 0.011);
    part(cab, box(0.017, 0.056, 0.03), iron, 0.078, -0.135, door + 0.015);
    part(cab, box(0.009, 0.03, 0.018), black, -0.02, -0.135, door + 0.009).rotation.z = 0.7;
  }
  const nib = part(cab, near ? rbox(0.004, 0.024, 0.003, 0.001, 1) : box(0.005, 0.024, 0.003), grey, 0.012, 0.034, door + (near ? 0.0255 : 0.0235));
  nib.rotation.z = -0.75;
  const lamp = lampOn(cab, v3(0, 0.155, door), OUT, 0.024);
  // Only the lens lights up: its collar is part of the machine.
  if (!near) { const collar = cab.children[cab.children.length - 1].children[0] as T.Mesh; collar.material = black; cab.attach(collar); }

  /* On the plenum: the name plate, and the fan and limit switch with its probe inside. */
  const conduit = (points: T.Vector3[], bend: number) => { part(c, pipe(route(points, bend), 0.0085, near ? 12 : 5), black); };
  if (near) {
    part(c, slab(NAME.w + 0.016, NAME.h + 0.014, 0.003, 0.004), steel, NAME.x, NAME.y, F + 0.0012);
    sign(c, [label], NAME.w, NAME.h, NAME.x, NAME.y, F + 0.0034);
    face([-0.152, 0.152].map((x): [number, number] => [NAME.x + x, NAME.y]), F + 0.0024, 0.0016);
    part(c, rbox(LIMIT.w, LIMIT.h, 0.05, 0.008), grey, LIMIT.x, LIMIT.y, F + 0.025);
    part(c, print(1, 0, 0.068, true), printed, LIMIT.x, LIMIT.y + 0.015, F + 0.0508);
    face([[LIMIT.x, LIMIT.y - 0.052]], F + 0.05, 0.0024);
    part(c, print(1, 1, 0.055), printed, LIMIT.x, 1.065, F + 0.0008);
    const gland = (x: number, y: number, z: number, turn?: "x") => { const g = join([new T.CylinderGeometry(0.014, 0.014, 0.01, 6).translate(0, 0.005, 0), new T.CylinderGeometry(0.0105, 0.0125, 0.012, 18).translate(0, 0.016, 0)]); part(c, turn ? g.rotateZ(-Math.PI / 2) : g.rotateX(Math.PI), grey, x, y, z); };
    gland(0.01, 1.175, F + 0.05, "x"); gland(-0.24, 1.06, F + 0.05); gland(-0.12, 1.06, F + 0.05);
    conduit([v3(0.03, 1.175, F + 0.05), v3(0.115, 1.175, F + 0.05), v3(0.19, 1.175, F + 0.03)], 0.03);
    conduit([v3(-0.24, 1.04, F + 0.05), v3(-0.24, 1.005, F + 0.05), v3(-0.24, 1.005, F - 0.004)], 0.03);
    part(c, edged([[0.0085, 0], [0.017, 0], [0.017, 0.004], [0.0085, 0.006]], 24).rotateX(Math.PI / 2), black, -0.24, 1.005, F);
    part(c, cyl(0.013, 0.012, 18), black, -0.12, 0.876, F + 0.15);
  } else {
    part(c, rbox(LIMIT.w, LIMIT.h, 0.05, 0.006, 1), grey, LIMIT.x, LIMIT.y, F + 0.025);
    part(c, fromSheet(new T.PlaneGeometry(LIMIT.w - 0.014, LIMIT.h - 0.014), SHEET, SIDES.front, LIMIT.x, LIMIT.y), printed, LIMIT.x, LIMIT.y, F + 0.0508);
  }
  part(c, cylZ(0.009, 0.014, round(20)), black, LIMIT.x, LIMIT.y + 0.015, F + 0.056);
  conduit([v3(-0.12, near ? 1.04 : 1.06, F + 0.05), v3(-0.12, 0.985, F + 0.05), v3(-0.12, 0.955, F + 0.15), v3(-0.12, 0.862, F + 0.15)], 0.04);

  /* The back: flue with a clean-out and a rain cap, and the supply coming up from the floor into its box. */
  const { x: flueX, z: flueZ, y: flueY, r: R, top: pipeTop } = FLUE;
  part(c, near ? edged([[0.078, 0], [0.112, 0], [0.112, 0.004], [0.078, 0.006]], 40).rotateX(-Math.PI / 2) : cylZ(0.112, 0.008, 16), steel, flueX, flueY, B);
  part(c, cylZ(R, 0.15, round(40)), steel, flueX, flueY, B - 0.075);
  part(c, edged(near ? [[0, 0.68], [0.082, 0.68], [0.082, 0.715], [R, 0.716], [R, pipeTop], [R - 0.0015, pipeTop], [R - 0.0015, pipeTop - 0.08]] : [[0, 0.68], [0.082, 0.68], [0.082, 0.715], [R, 0.716], [R, pipeTop]], near ? 44 : 20), steel, flueX, 0, flueZ);
  if (!near) part(c, new T.CircleGeometry(R - 0.004, 14).rotateX(-Math.PI / 2), shade, flueX, pipeTop - 0.008, flueZ);
  /** On the pipe's skin, `a` round it from straight back; `out` from the skin. */
  const onPipe = (geo: T.BufferGeometry, m: T.Material, a: number, y: number, out: number) => { part(c, geo, m, flueX - Math.sin(a) * (R + out), y, flueZ - Math.cos(a) * (R + out)).rotation.y = a; };
  // It is rolled from sheet and locked along one line, which each length turns a little further; the lengths are pushed into each other, and a clamp holds the upper joint.
  for (const [a, b, turn] of [[0.72, 0.99, -0.3], [1.022, 1.606, -0.52], [1.644, pipeTop, -0.2]]) {
    onPipe(box(0.01, b - a, 0.004), steel, turn, (a + b) / 2, 0.001);
    // The fold's own shadow line, too fine for the sun's shadow to draw.
    onPipe(box(0.003, b - a, 0.002), iron, turn + 0.085, (a + b) / 2, 0.0002);
  }
  if (near) part(c, edged([[R, 0], [R + 0.0045, 0.002], [R + 0.0045, 0.03], [R, 0.032]], 44), steel, flueX, 0.99, flueZ);
  part(c, edged([[R, 0], [R + 0.004, 0], [R + 0.004, 0.038], [R, 0.038]], near ? 44 : 20), galv, flueX, 1.606, flueZ);
  for (const s of near ? [-1, 1] : [0]) onPipe(box(near ? 0.003 : 0.02, 0.038, 0.024), galv, 0.62 + s * 0.09, 1.625, 0.014);
  if (near) { const a = 0.62, bolt = group(c, flueX - Math.sin(a) * (R + 0.017), 1.625, flueZ - Math.cos(a) * (R + 0.017)); bolt.rotation.y = a; part(bolt, cylX(0.003, 0.04, 10), steel); for (const s of [-1, 1]) part(bolt, new T.CylinderGeometry(0.0058, 0.0058, 0.005, 6).rotateZ(Math.PI / 2), steel, s * 0.0125, 0, 0); }
  part(c, edged([[R + 0.001, 0], [R + 0.004, 0], [R + 0.004, 0.024], [R + 0.001, 0.024]], round(44)), galv, flueX, 1.43, flueZ);
  for (const x of near ? [-0.05, 0.05] : [0]) part(c, box(near ? 0.003 : 0.1, 0.024, 0.1), galv, flueX + x, 1.442, B - 0.049);
  part(c, plate(0.15, 0.05, 0.004, 0.005), galv, flueX, 1.442, B - 0.002);
  for (const x of [-0.064, 0.064]) heads(c, screw(0.0032), steel, [{ at: v3(flueX + x, 1.442, B - 0.004), up: v3(0, 0, -1) }]);
  part(c, near ? edged([[0, 0.066], [0.03, 0.058], [0.132, 0.004], [0.134, 0], [0.131, 0], [0.03, 0.054], [0, 0.06]], 44) : edged([[0, 0.066], [0.134, 0.002], [0.131, 0], [0, 0.056]], 20), steel, flueX, pipeTop + 0.07, flueZ);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.4, o = part(c, box(0.018, 0.16, 0.0025), steel, flueX + Math.sin(a) * (R + 0.0015), pipeTop + 0.015, flueZ + Math.cos(a) * (R + 0.0015)); o.rotation.y = a; }
  // The smoke box is swept through this cover, held by two wing nuts.
  const sweep = group(c, SWEEP.x, SWEEP.y, B);
  part(sweep, plate(SWEEP.w + 0.012, SWEEP.h + 0.012, 0.005, 0.024), rope, 0, 0, -0.0015);
  part(sweep, plate(SWEEP.w, SWEEP.h, 0.01, 0.02, 0.002), hot, 0, 0, -0.008);
  for (const y of [-0.095, 0.095]) { part(sweep, cylZ(0.0085, 0.022, round(14)), steel, 0, y, -0.022); if (near) for (const k of [-1, 1]) part(sweep, rbox(0.022, 0.012, 0.004, 0.0018, 1), steel, k * 0.016, y + k * 0.004, -0.024).rotation.z = 0.35; }
  part(sweep, near ? pipe(route([v3(-0.05, 0, -0.01), v3(-0.05, 0, -0.045), v3(0.05, 0, -0.045), v3(0.05, 0, -0.01)], 0.016), 0.005, 10) : box(0.105, 0.01, 0.035).translate(0, 0, -0.03), steel);
  const { x: boxX, y: boxY, w: boxW, h: boxH } = SUPPLY;
  part(c, rbox(boxW, boxH, 0.07, 0.007, near ? 2 : 1), grey, boxX, boxY, B - 0.035);
  heads(c, screw(0.0024), steel, [-0.05, 0.05].flatMap((x) => [-0.065, 0.065].map((y) => ({ at: v3(boxX + x, boxY + y, B - 0.07), up: v3(0, 0, -1) }))));
  part(c, cyl(0.0135, 0.285, round(18)), galv, boxX, 0.1425, B - 0.035);
  if (near) { part(c, cyl(0.0185, 0.02, 18), galv, boxX, 0.272, B - 0.035); part(c, edged([[0.014, 0], [0.032, 0], [0.032, 0.004], [0.014, 0.006]], 24), galv, boxX, 0, B - 0.035); }
  for (const [a, b] of PANELS) heads(c, screw(), steel, [-0.375, 0.375].flatMap((x) => [a + 0.028, b - 0.028].map((y) => ({ at: v3(x, y, B), up: v3(0, 0, -1) }))));

  /* The spigot, the film on it, and the rail it hangs from. */
  const start = wall + 0.055, hooks = near ? [0.27, 0.6, 0.93] : [0.17, WALLS[0], WALLS[1], LONG - 0.2], railY = Y1 + 0.062, onX = (geo: T.BufferGeometry) => geo.rotateZ(-Math.PI / 2);
  part(arm, onX(near ? edged([[0.286, 0], [0.286, 0.003], [0.253, 0.003], [SPIGOT, 0.007], [SPIGOT, 0.034], [SPIGOT + 0.004, 0.038], [SPIGOT, 0.042], [SPIGOT, 0.15], [SPIGOT - 0.0015, 0.15], [SPIGOT - 0.0015, 0]], 56) : edged([[0.286, 0], [0.286, 0.004], [SPIGOT, 0.005], [SPIGOT, 0.08]], 26)), galv, wall, CY, 0);
  heads(arm, screw(0.0032), steel, Array.from({ length: 12 }, (_, i) => ({ at: v3(wall + 0.003, CY + Math.cos(((i + 0.5) / 12) * TAU) * 0.2705, Math.sin(((i + 0.5) / 12) * TAU) * 0.2705), up: v3(1, 0, 0) })));
  const worm = group(arm, start + CLAMP, CY + Math.cos(0.75) * 0.259, Math.sin(0.75) * 0.259);
  worm.rotation.x = 0.75;
  if (near) {
    // Through the film the spigot is seen to open into the dark of the cabinet.
    part(arm, new T.CircleGeometry(SPIGOT - 0.001, 40).rotateY(Math.PI / 2), shade, wall + 0.0015, CY, 0);
    part(arm, onX(edged([[0.2525, -0.007], [0.2545, -0.007], [0.2545, 0.007], [0.2525, 0.007]], 56, 0.0005)), steel, start + CLAMP, CY, 0);
    part(worm, rbox(0.017, 0.01, 0.026, 0.002, 1), steel); part(worm, cylZ(0.0045, 0.05, 14), steel, 0, 0.003, 0.004); part(worm, new T.CylinderGeometry(0.0065, 0.0065, 0.007, 6).rotateX(Math.PI / 2), steel, 0, 0.003, 0.031);
  } else part(worm, box(0.017, 0.012, 0.04), steel);
  const railFrom = wall - 0.33, railTo = start + (near ? 1.02 : 0.27);
  part(arm, cylX(0.0136, railTo - railFrom, round(20)), galv, (railFrom + railTo) / 2, railY, 0);
  for (const x of [railFrom, railTo]) part(arm, cylX(0.0158, 0.022, round(20)), black, x, railY, 0);
  for (const x of [wall - 0.28, wall - 0.07]) {
    if (near) {
      part(arm, rbox(0.04, 0.005, 0.11, 0.002, 1), galv, x, Y1 + 0.004, 0);
      part(arm, rbox(0.03, 0.044, 0.02, 0.002, 1), galv, x, Y1 + 0.027, 0);
      part(arm, onX(edged([[0.0136, -0.013], [0.0168, -0.013], [0.0168, 0.013], [0.0136, 0.013]], 16, 0.0005)), galv, x, railY, 0);
      heads(arm, boltHead(0.0035), steel, [-0.04, 0.04].map((z) => ({ at: v3(x, Y1 + 0.0065, z) })));
    } else { part(arm, box(0.04, 0.006, 0.11), galv, x, Y1 + 0.004, 0); part(arm, box(0.03, 0.062, 0.034), galv, x, Y1 + 0.036, 0); }
  }
  // In the house the walls carry it: a plate with a collar where it goes through each.
  for (const w of near ? [] : WALLS) for (const [off, wide, deep] of [[0, 0.68, 0.03], [0.03, 0.58, 0.05], [-0.03, 0.58, 0.05]]) part(arm, box(deep, wide, wide), grey, start + w + off, CY, 0);
  for (const h of near ? hooks : hooks.slice(0, 1)) {
    const x = start + h, top = CY + ROUND + 0.006;
    if (near) part(arm, onX(edged([[0.0138, -0.009], [0.0158, -0.009], [0.0158, 0.009], [0.0138, 0.009]], 16, 0.0005)), black, x, railY, 0);
    part(arm, near ? cyl(0.0022, railY - 0.0136 - top, 10) : box(0.005, railY - 0.0136 - top, 0.005), steel, x, (railY - 0.0136 + top) / 2, 0);
    part(arm, near ? rbox(0.05, 0.022, 0.009, 0.003, 1) : box(0.05, 0.022, 0.009), black, x, top + 0.004, 0);
  }

  /* The film, and the cord that ties it off. `hang` takes both from blown up, 0, to limp, 1. */
  const { taut, limp, tie } = duct(run, hooks, near), knot = onX(turned(near ? [-1, 0, 1].flatMap((k): [number, number][] => [[TIE - 0.001, k * 0.0068 - 0.0034], [TIE + 0.0048, k * 0.0068 - 0.0024], [TIE + 0.0062, k * 0.0068], [TIE + 0.0048, k * 0.0068 + 0.0024], [TIE - 0.001, k * 0.0068 + 0.0034]]) : [[TIE - 0.001, -0.0102], [TIE + 0.0062, -0.006], [TIE + 0.0062, 0.006], [TIE - 0.001, 0.0102]], round(20)));
  let hang: (slack: number) => void;
  if (near) {
    taut.morphAttributes.position = [limp.getAttribute("position")];
    taut.morphAttributes.normal = [limp.getAttribute("normal")];
    const sheet = M.film({ color: "#dde4e7", opacity: 0.72, roughness: 0.21, map: film(), bumpMap: crinkle(), bumpScale: 0.4 });
    sheet.map!.repeat.set(10, 1); sheet.bumpMap!.repeat.set(2, 3);
    const bag = live(part(arm, taut, sheet, start, 0, 0)), cord = live(part(arm, knot, black));
    bag.castShadow = true;
    bag.morphTargetInfluences = [0];
    const upright = new T.Quaternion(), leaning = new T.Quaternion().setFromAxisAngle(OUT, -tie[1].lean);
    hang = (slack) => {
      bag.morphTargetInfluences![0] = slack;
      sheet.bumpScale = 0.4 + 1.2 * slack;
      cord.position.lerpVectors(tie[0].at, tie[1].at, slack).x += start;
      cord.quaternion.slerpQuaternions(upright, leaning, slack);
    };
  } else {
    // One mesh in the machine's own coat, so the shape is moved here and not by a kind of material of its own; only while it fills or falls.
    const [full, loose] = [taut, limp].map((sheet, i) => join([sheet, knot.clone().rotateZ(-tie[i].lean).translate(tie[i].at.x, tie[i].at.y, 0)]));
    const uv = full.getAttribute("uv") as T.BufferAttribute, films = taut.index!.count, col = new Float32Array(uv.count * 3).fill(1), dark = new T.Color(BLACK);
    for (let i = 0; i < uv.count; i++) {
      if (i < films) uv.setXY(i, (FILM.x + uv.getX(i) * FILM.k) / SHEET.w, 1 - (FILM.y + uv.getY(i) * FILM.h) / SHEET.h);
      else { uv.setXY(i, ...BLANK); dark.toArray(col, i * 3); }
    }
    full.setAttribute("color", new T.BufferAttribute(col, 3));
    const moves = ["position", "normal"].map((name) => { const at = full.getAttribute(name) as T.BufferAttribute; return { at, from: at.array.slice(), to: loose.getAttribute(name).array }; });
    const bag = live(part(arm, full, printed, start, 0, 0));
    bag.frustumCulled = false;
    let shown = 0;
    hang = (slack) => {
      if (Math.abs(slack - shown) < 0.002) return;
      shown = slack;
      for (const { at, from, to } of moves) { for (let i = 0; i < from.length; i++) at.array[i] = from[i] + (to[i] - from[i]) * slack; at.needsUpdate = true; }
    };
  }

  if (!near) oneCoat(root, printed, BLANK);
  fuse(root);

  /* What the report moves: the film, the fire, the lamp and the warm air leaving the holes. */
  let blown = 0, met = false;
  return {
    group: root,
    footprint: { x: cx, z: (F + 0.31 + (B - 0.24)) / 2, w: X * 2 + 0.1, d: F + 0.31 - (B - 0.24) },
    // The duct crosses half a room: pressing it is not pressing the heater.
    body: near ? undefined : new T.Box3(v3(-X, 0, B - 0.24), v3(X, 1.75, F + 0.31)),
    from: v3(1.75, 1.05, 3.9),
    update: (s, tick) => {
      // Less heat is less air, but the fan keeps the duct up: only the last of its roundness goes.
      const want = s.running ? 0.76 + 0.24 * s.level : 0;
      blown = tick.still || !met ? want : want + (blown - want) * Math.exp(-tick.dt * 1.5);
      met = !tick.still;
      // On the bench it trembles a little in its own wind.
      const flutter = near && s.running && !tick.still ? 0.012 * Math.sin(tick.clock * 7) * Math.sin(tick.clock * 2.3) : 0;
      hang(1 - blown + flutter);
      const fierce = s.running ? (0.6 + 0.7 * s.level) * (tick.still ? 1 : 0.92 + 0.08 * Math.sin(tick.clock * 11) * Math.sin(tick.clock * 6.1)) : 0;
      if (glow instanceof T.MeshStandardMaterial) glow.emissiveIntensity = fierce; else glow.opacity = Math.min(0.9, fierce * 0.8);
      lamp(s.state, tick);
    },
  };
};
