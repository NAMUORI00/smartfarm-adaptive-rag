import * as T from "three";
import type { Build, Tick } from "./cues";
import { blurDisc, lampOn, pipeArrows } from "./cues";
import { cut, farZinc, onOneCard, rough, solid } from "./far";
import { box, drawn, fuse, group, join, live, M, metric, part, pipe, plateOf, profile, rbox, route, scatter, sign, turned, v3, zinc } from "./kit";

/**
 * The irrigation set: a nutrient tank, a vertical multistage pump that draws
 * from it, a disc filter, a float flow meter and a header with two solenoid
 * valves, on one galvanised skid. Water goes from left to right, up, back along
 * the header, over the valves and down behind the frame to the beds.
 */
type P2 = [number, number];
const X = v3(1, 0, 0), Y = v3(0, 1, 0), Z = v3(0, 0, 1), BACK = v3(0, 0, -1), LEFT = v3(-1, 0, 0);

/* ------------------------------------------------------------ shapes */

/** Sides to a circle: as many as its size needs to look round. */
const roundness = (r: number) => (r < 0.012 ? 10 : r < 0.024 ? 14 : r < 0.05 ? 20 : 30);
/** The same where a whole house is in the picture. */
const fewSides = (r: number) => (r < 0.012 ? 5 : r < 0.03 ? 7 : r < 0.05 ? 10 : r < 0.1 ? 14 : 24);
/** The shapes the set is made of, finely for the bench or plainly for the house: the dimensions are given once, by whoever asks. */
function shapes(near: boolean) {
  /** Turned, with every corner broken: a lathe leaves no knife edge, and the light finds the rim. */
  const lathe = (points: P2[], b = 0.0014, seg?: number) => {
    const r = Math.max(...points.map(([r]) => r));
    if (!near) return rough(points, Math.min(seg ?? 99, fewSides(r)));
    if (!b) return solid(turned(points, seg ?? roundness(r)));
    const out: P2[] = [];
    points.forEach(([r, y], i) => {
      const p = points[i - 1], n = points[i + 1];
      if (!p || !n) { out.push([r, y]); return; }
      for (const [q, far] of [[p, Math.hypot(p[0] - r, p[1] - y)], [n, Math.hypot(n[0] - r, n[1] - y)]] as const) { const t = Math.min(b, far / 2.2) / far; out.push([r + (q[0] - r) * t, y + (q[1] - y) * t]); }
    });
    return solid(turned(out, seg ?? roundness(r)));
  };
  /** A round piece that stands on something: its underside is never seen, so it has none. */
  const disc = (r: number, h: number, b?: number, seg?: number) => lathe([[r, 0], [r, h], [0, h]], b, seg);
  /** The same with flats on it: hexagons to put a wrench on, and the many-sided nuts of plastic unions. */
  const flats = (points: P2[], n = 6, b = 0.0014) => { const geo = lathe(points, b, near ? n : Math.min(n, 8)).toNonIndexed(); geo.computeVertexNormals(); return geo; };
  /** A nut or a hexagon head, likewise. */
  const nut = (r: number, h: number, n = 6) => flats([[r, 0], [r, h], [0, h]], n);
  return {
    lathe, disc, flats, nut,
    /** A bolt head on its washer, or without one where the thread is thin. From across the house there are none. */
    bolt: (r: number) => (!near ? join([]) : r < 0.0034 ? lathe([[r * 1.8, 0], [r * 1.8, r * 0.5], [r * 1.1, r], [0, r]], 0, 8) : join([lathe([[r * 2.1, 0], [r * 2.1, r * 0.35], [r * 1.4, r * 0.35]], 0, 10), nut(r * 1.65, r * 1.4)])),
    chip: (w: number, h: number, d: number, b?: number) => (near ? cut(w, h, d, b) : box(w, h, d)),
    /** A piece of a ring standing on y = 0, from angle a0 to a1; the front (+z) is at -90 degrees. */
    sector: (r0: number, r1: number, a0: number, a1: number, h: number, seg = 6) => {
      const s = new T.Shape(), k = Math.PI / 180;
      s.absarc(0, 0, r1, a0 * k, a1 * k, false); s.absarc(0, 0, r0, a1 * k, a0 * k, true); s.closePath();
      return plateOf(s, h, near ? 0.0006 : 0, near ? seg : 3).rotateX(-Math.PI / 2).translate(0, h / 2, 0);
    },
  };
}

/** Everything printed, on one sheet: the tank's scale, the dial, the high-voltage plate. Marks only, no figures. */
const marks = () => drawn("pump-marks", 1024, 1024, (g) => {
  g.clearRect(0, 0, 1024, 1024);
  g.fillStyle = "#3d474b";
  for (let i = 0; i <= 40; i++) { const long = i % 10 === 0, half = i % 5 === 0; g.fillRect(20, 14 + i * 24.6, long ? 210 : half ? 140 : 84, long ? 8 : 5); }
  g.fillRect(12, 14, 8, 992);
  g.fillStyle = "#fbfbf8"; g.beginPath(); g.arc(768, 256, 254, 0, Math.PI * 2); g.fill();
  g.translate(768, 256);
  g.fillStyle = "#20282b";
  for (let i = 0; i <= 50; i++) { const big = i % 10 === 0; g.save(); g.rotate(((-135 + i * 5.4) * Math.PI) / 180); g.fillRect(big ? -6 : -2.5, -222, big ? 12 : 5, big ? 58 : 32); g.restore(); }
  g.translate(0, 512);
  const tri = (r: number, color: string) => { g.fillStyle = color; g.beginPath(); for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * Math.PI * 2) / 3; g.lineTo(Math.cos(a) * r, Math.sin(a) * r + 50); } g.closePath(); g.fill(); };
  tri(240, "#23292b"); tri(196, "#dcbf55");
  g.fillStyle = "#23292b"; g.beginPath();
  for (const [x, y] of [[18, -62], [-44, 62], [-6, 62], [-22, 138], [44, 26], [6, 26], [30, -62]]) g.lineTo(x, y);
  g.closePath(); g.fill();
}, { repeat: false });
const SCALE = [0, 0, 0.25, 1] as const, DIAL = [0.5, 0.5, 1, 1] as const, VOLT = [0.5, 0, 1, 0.5] as const;
/** Points a shape at its own corner of the printed sheet. */
function onSheet(geo: T.BufferGeometry, [u0, v0, u1, v1]: readonly [number, number, number, number]) {
  const uv = geo.getAttribute("uv") as T.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return geo;
}

/** Top of the skid, height of the pump's ports above the floor, radius of the pipes. */
const DECK = 0.1, PORT = DECK + 0.075, R = 0.021;
/** The dial's last mark and the meter's top, in bar and L/min. */
const BAR = 5, LITRES = 10;
/** One step toward a share of full scale; all of it at once where nothing moves. */
const near01 = (from: number, to: number, tick: Tick) => { const goal = Math.max(0, Math.min(1, to)); return tick.still || !tick.dt ? goal : from + (goal - from) * Math.min(1, tick.dt * 3.5); };
const TANK = { x: -0.45, z: 0.02, r: 0.21 }, PUMP = { x: 0.115, z: 0.02 };
/** First riser, filter line, second riser, header, and where the two valves stand on it. */
const RISE = 0.335, FILTER = 0.56, METER = 0.615, HEAD = { y: 0.84, z: -0.16 }, VALVES = [0.48, 0.22], DROP = -0.291;
/** The front of the strut frame behind, 41 mm channel. */
const STRUT = { d: 0.041, front: -0.2195, back: -0.2605 }, RAILS = [0.36, 0.84, 1.0];

export const buildPump: Build = ({ label, place }) => {
  // `near`: alone on the bench. In the whole house the same set is a few centimetres wide on the screen and is made plainly.
  const root = new T.Group(), near = place === "bench", { lathe, disc, flats, nut, bolt, chip, sector } = shapes(near);
  // Metal a little less mirror-like than the kit has it: thin posts and rods would show only the dark end of the house.
  const galv = near ? M.galv() : farZinc("#adb3b5"), steel = near ? M.stainless({ color: "#e6eaeb", metalness: 0.72 }) : galv, blue = M.cast("#5d7387", { bumpScale: 0.22 }), pvc = M.pvc({ color: "#7f898e" }), black = M.plastic("#24292b", { roughness: 0.6 }), brass = M.brass({ color: "#b39a66" });
  const paint = M.paint("#dfe2e0"), shell = M.film({ color: "#f4f6f3", roughness: 0.42, opacity: 0.6, ...(near ? {} : { map: zinc(), vertexColors: true, side: T.FrontSide }) }), water = M.plastic("#5b97b0", { roughness: 0.25 }), clear = near ? M.glass({ color: "#dcebf0", opacity: 0.26 }) : shell;
  const print = new T.MeshStandardMaterial({ map: marks(), transparent: true, depthWrite: false, roughness: 0.55 });

  /** A shape built up from y = 0, stood at `at` and pointed along `dir`. */
  const put = (geo: T.BufferGeometry, m: T.Material, at: T.Vector3, dir = Y, to: T.Object3D = root) => { const o = part(to, geo, m, at.x, at.y, at.z); o.quaternion.setFromUnitVectors(Y, dir); return o; };
  /** A place with its own up and forward, for what is not round. */
  const frame = (at: T.Vector3, up: T.Vector3, ahead: T.Vector3) => { const g = group(root, at.x, at.y, at.z); g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(up.clone().cross(ahead), up, ahead)); return g; };
  const off = (at: T.Vector3, dir: T.Vector3, by: number) => at.clone().addScaledVector(dir, by);

  /* pipework */
  const collar = (at: T.Vector3, dir: T.Vector3, r: number) => { if (near) put(turned([[r * 1.2, -0.0135], [r * 1.3, -0.013], [r * 1.29, -0.0008], [r, 0]], 14), pvc, at, dir); };
  const elbow = (at: T.Vector3, a: T.Vector3, b: T.Vector3, r = R) => {
    const reach = r * 2.15;
    part(root, near ? pipe(route([off(at, a, reach), at, off(at, b, reach)], r * 1.5), r * 1.2, 16) : new T.TubeGeometry(new T.QuadraticBezierCurve3(off(at, a, reach), at, off(at, b, reach)), 4, r * 1.24, 7), pvc);
    collar(off(at, a, reach), a, r); collar(off(at, b, reach), b, r);
  };
  const tee = (at: T.Vector3, run: T.Vector3, branch: T.Vector3, r = R) => {
    put(disc(r * 1.2, r * 4), pvc, off(at, run, -r * 2), run);
    put(disc(r * 1.2, r * 2.1), pvc, at, branch);
    collar(off(at, run, r * 2.05), run, r); collar(off(at, run, -r * 2.05), run.clone().negate(), r); collar(off(at, branch, r * 2.15), branch, r);
  };
  /** The straight runs of a route. Its bends are inside the elbows, where from afar no one misses them. */
  const straights = (path: T.CurvePath<T.Vector3>) => path.curves.flatMap((c) => (c instanceof T.LineCurve3 ? [route([c.v1, c.v2])] : []));
  const tube = (r: number, ...points: T.Vector3[]) => { const path = route(points, r * 1.5); for (const run of near ? [path] : straights(path)) part(root, pipe(run, r, near ? 16 : 8), pvc); return path; };
  /** A union: the grooved nut between two collars that lets the part next to it be taken out. */
  const union = (at: T.Vector3, dir: T.Vector3, r = R, m: T.Material = pvc) => put(flats([[r * 1.36, 0], [r * 1.36, 0.005], [r * 1.62, 0.006], [r * 1.62, 0.026], [r * 1.36, 0.027], [r * 1.36, 0.032], [r, 0.032]], 14), m, at, dir);
  const flange = (at: T.Vector3, dir: T.Vector3) => {
    if (near) put(disc(0.056, 0.003), black, at, dir);
    put(lathe([[0, 0], [0.0575, 0], [0.0575, 0.017], [0.033, 0.017], [0.031, 0.032], [0, 0.032]]), pvc, off(at, dir, 0.003), dir);
  };
  /** A quarter-turn valve. Its lever lies along the pipe: open. */
  const ballValve = (at: T.Vector3, dir: T.Vector3, stem: T.Vector3, lever: T.Vector3) => {
    for (const [k, way] of [[-0.02, dir.clone().negate()], [0.02, dir]] as const) put(nut(0.0275, 0.023), brass, off(at, dir, k), way);
    put(lathe([[0.02, -0.0225], [0.0278, -0.021], [0.031, -0.013], [0.032, 0], [0.031, 0.013], [0.0278, 0.021], [0.02, 0.0225]]), brass, at, dir);
    const g = frame(at, stem, lever);
    part(g, disc(0.0105, 0.043), brass); part(g, nut(0.009, 0.006), steel, 0, 0.0465, 0);
    const s = new T.Shape([[-0.011, -0.012], [0.011, -0.012], [0.011, 0.018], [0.0075, 0.034], [0.0075, 0.112], [-0.0075, 0.112], [-0.0075, 0.034], [-0.011, 0.018]].map(([x, y]) => new T.Vector2(x, y)));
    if (near) part(g, plateOf(s, 0.0035, 0.0006).rotateX(Math.PI / 2), steel, 0, 0.0447, 0); else part(g, box(0.018, 0.0035, 0.06), steel, 0, 0.0447, 0.018);
    part(g, chip(0.019, 0.0085, 0.076, 0.004), black, 0, 0.0447, 0.078);
  };
  /** A pipe held on the channel behind it: a strap over the pipe and a saddle under it, with ears for its bolts where the pipe runs across the channel. */
  const clamp = (at: T.Vector3, run: T.Vector3, toFrame: T.Vector3, r: number, gap: number, across = true) => {
    const g = frame(at, run, toFrame), w = 0.022;
    if (near) part(g, lathe([[r, -w / 2], [r + 0.0032, -w / 2], [r + 0.0032, w / 2], [r, w / 2]], 0.0008), steel);
    part(g, chip(r * 1.5, w, gap - r * 0.7, 0.002), galv, 0, 0, r * 0.7 + (gap - r * 0.7) / 2);
    if (near && across) for (const s of [-1, 1]) { part(g, chip(0.018, w, 0.004, 0.001), steel, s * (r + 0.011), 0, gap - 0.003); put(bolt(0.003), steel, v3(s * (r + 0.012), 0, gap - 0.005), BACK, g); }
  };

  /* skid */
  for (const z of [0.262, -0.242]) part(root, chip(1.34, 0.065, 0.04, 0.004), galv, 0, 0.0645, z);
  for (const x of [-0.645, -0.2, 0.25, 0.645]) part(root, chip(0.05, 0.063, 0.464, 0.003), galv, x, 0.0645, 0.01);
  for (const x of [-0.6715, 0.6715]) for (const z of [0.262, -0.242]) part(root, chip(0.004, 0.058, 0.033, 0.0015), black, x, 0.0645, z);
  part(root, chip(1.334, 0.003, 0.538, 0.0014), galv, 0, 0.0985, 0.01);
  scatter(root, bolt(0.0035), steel, [-0.655, -0.22, 0.24, 0.655].flatMap((x) => [0.262].map((z) => ({ at: v3(x, DECK, z) }))));
  for (const x of [-0.6, 0.6]) for (const z of [0.262, -0.242]) {
    put(lathe([[0, 0], [0.03, 0], [0.031, 0.008], [0.026, 0.012], [0, 0.012]]), black, v3(x, 0, z));
    put(disc(0.0065, 0.024), steel, v3(x, 0.01, z)); if (near) put(nut(0.012, 0.008), steel, v3(x, 0.0235, z));
  }

  /* strut frame behind: channel open to the front, slotted at the back */
  const w = 0.0205, t = 0.0025, d = STRUT.d, lip = 0.0095, turn = 0.008;
  const channel = (len: number) => profile(!near ? [[-w, 0], [w, 0], [w, d], [w - lip, d], [w - lip, t], [lip - w, t], [lip - w, d], [-w, d]] : [[-w, 0], [w, 0], [w, d], [w - lip, d], [w - lip, d - turn], [w - lip + t, d - turn], [w - lip + t, d - t], [w - t, d - t], [w - t, t], [t - w, t], [t - w, d - t], [lip - t - w, d - t], [lip - t - w, d - turn], [lip - w, d - turn], [lip - w, d], [-w, d]], len);
  const slot = new T.Shape(); slot.absarc(0, 0.007, 0.0065, 0, Math.PI, false); slot.absarc(0, -0.007, 0.0065, Math.PI, Math.PI * 2, false); slot.closePath();
  const strut = (len: number, at: T.Vector3, run: T.Vector3) => {
    const g = frame(at, Z, run);
    part(g, channel(len), galv);
    if (!near) return;
    const hole = metric(new T.ShapeGeometry(slot, 2).rotateX(Math.PI / 2));
    for (let k = -len / 2 + 0.035; k < len / 2 - 0.02; k += 0.05) part(g, hole, black, 0, -0.0005, k);
  };
  for (const x of [-0.62, 0.62]) {
    strut(0.94, v3(x, DECK + 0.476, STRUT.back), Y);
    part(root, chip(0.044, 0.007, 0.044, 0.002), black, x, 1.0495, STRUT.back + d / 2);
    part(root, chip(0.092, 0.006, 0.054, 0.001), galv, x, DECK + 0.003, -0.2345);
    for (const s of [-1, 1]) { part(root, chip(0.005, 0.066, 0.036, 0.0015), galv, x + s * 0.0235, DECK + 0.036, -0.24); put(bolt(0.0045), steel, v3(x + s * 0.036, DECK + 0.006, -0.226)); put(bolt(0.004), steel, v3(x + s * 0.026, DECK + 0.045, -0.24), s > 0 ? X : LEFT); }
  }
  for (const y of RAILS) {
    strut(1.198, v3(0, y, STRUT.back), X);
    for (const s of [-1, 1]) { part(root, chip(0.092, 0.036, 0.005, 0.0007), galv, s * 0.594, y, STRUT.front + 0.0026); scatter(root, bolt(0.0045), steel, [0.62, 0.568].map((x) => ({ at: v3(s * x, y, STRUT.front + 0.005), up: Z }))); }
  }

  /* tank: natural HDPE, so the solution shows through the wall */
  const tank = group(root, TANK.x, DECK, TANK.z), H = 0.56, r = TANK.r, FULL = 0.5;
  const wall: P2[] = [[0.188, 0.004], [0.202, 0.008], [r, 0.02]];
  for (const y of [0.13, 0.43]) wall.push([r, y - 0.01], [r - 0.005, y - 0.003], [r - 0.005, y + 0.003], [r, y + 0.01]);
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * 1.38; wall.push([r - 0.055 * (1 - Math.cos(a)), H - 0.054 + 0.054 * Math.sin(a)]); }
  wall.push([0.092, H + 0.006], [0.09, H + 0.02]);
  part(tank, lathe(wall, 0, 48), shell).castShadow = near;
  // Its floor is a sheet of its own: one see-through piece would draw the floor over the wall in shards.
  if (near) part(tank, lathe([[0, 0.004], [0.188, 0.004]], 0, 48), paint).castShadow = false;
  // From across the house a wall this milky lets nothing be told behind the empty part: its far side is seen, not what stands there.
  if (!near) part(tank, lathe([[r - 0.004, 0.02] as P2, ...wall.slice(-9)].map(([q, y]): P2 => [q - 0.003, y]).reverse(), 0, 48), paint);
  // Lit as if through the wall: the shell outside would leave it all in shade.
  const sea = live(part(tank, lathe([[0, 0.006], [0.186, 0.006], [0.2, 0.013], [0.2025, 0.03], [0.2025, FULL], [0.2025, FULL], [0.17, FULL], [0.13, FULL], [0.08, FULL], [0, FULL]], 0, 40), water));
  sea.receiveShadow = !near;
  // Screw lid with grips round the rim and a breather in the middle.
  part(tank, lathe([[near ? 0.09 : 0, H + 0.008], [0.1, H + 0.008], [0.1, H + 0.034], [0.094, H + 0.04], [0.06, H + 0.04], [0.056, H + 0.036], [0, H + 0.036]], 0.002), black);
  const grip = box(0.007, 0.023, 0.005);
  if (near) for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; part(tank, grip, black, Math.sin(a) * 0.1, H + 0.021, Math.cos(a) * 0.1).rotation.y = a; }
  part(tank, lathe([[0.012, 0], [0.012, 0.012], [0.02, 0.014], [0.02, 0.022], [0.012, 0.026], [0, 0.026]]), black, 0, H + 0.034, 0);
  if (near) part(tank, onSheet(new T.CylinderGeometry(r + 0.0012, r + 0.0012, FULL, 6, 1, true, 0.5, 0.17), SCALE), print, 0, FULL / 2, 0).renderOrder = 1;
  else for (let i = 0; i <= 4; i++) { const mark = group(tank, 0, (FULL * (i + 1)) / 5 - 0.004, 0); mark.rotation.y = 0.585; part(mark, box(i % 2 ? 0.022 : 0.034, 0.005, 0.003), black, 0, 0, r); }
  // One band holds it to the frame.
  part(tank, near ? lathe([[r, -0.012], [r + 0.0022, -0.012], [r + 0.0022, 0.012], [r, 0.012]], 0.0006, 48) : new T.CylinderGeometry(r + 0.003, r + 0.003, 0.024, 24, 1, true), steel, 0, RAILS[0] - DECK, 0);
  part(root, chip(0.09, 0.03, 0.032, 0.003), galv, TANK.x, RAILS[0], STRUT.front + 0.0155);
  // Drain cock at the foot, to the front.
  const cock = v3(TANK.x - 0.07, DECK + 0.045, TANK.z + 0.196);
  put(disc(0.021, 0.012), black, cock, Z); put(disc(0.011, 0.034), pvc, off(cock, Z, 0.008), Z); put(disc(0.0155, 0.02), pvc, off(cock, Z, 0.02), Z);
  put(disc(0.005, 0.024), black, off(cock, Z, 0.03)); part(root, chip(0.034, 0.007, 0.01, 0.003), black, cock.x, cock.y + 0.026, cock.z + 0.03);

  /* suction: tank, valve, pump */
  const out = v3(TANK.x + r - 0.004, PORT, TANK.z), suck = v3(PUMP.x - 0.125, PORT, PUMP.z);
  put(disc(0.041, 0.007), black, out, X); put(flats([[0, 0], [0.037, 0], [0.037, 0.012], [0.03, 0.013], [0.03, 0.024], [0, 0.024]], 8), pvc, off(out, X, 0.007), X);
  const drawnIn = tube(R, off(out, X, 0.02), off(suck, LEFT, 0.01));
  ballValve(v3(-0.112, PORT, PUMP.z), X, Y, LEFT);
  flange(suck, LEFT);

  /* pump */
  const pump = group(root, PUMP.x, DECK, PUMP.z), bolts45 = [45, 135, 225, 315].map((a) => (a * Math.PI) / 180);
  part(pump, near ? rbox(0.196, 0.017, 0.196, 0.007) : box(0.196, 0.017, 0.196), blue, 0, 0.0085, 0);
  scatter(pump, bolt(0.006), steel, [-1, 1].flatMap((x) => [-1, 1].map((z) => ({ at: v3(x * 0.078, 0.017, z * 0.078) }))));
  part(pump, lathe([[0.078, 0.015], [0.068, 0.028], [0.062, 0.045], [0.062, 0.104], [0.08, 0.108], [0.08, 0.124], [0, 0.124]], 0.003), blue);
  for (const dir of [X, LEFT]) {
    put(lathe([[0, 0], [0.038, 0], [0.034, 0.09], [0.034, 0.107], [0.0575, 0.109], [0.0575, 0.1245], [0, 0.1245]], 0.002), blue, v3(0, 0.075, 0), dir, pump);
    for (const a of bolts45) {
      const at = v3(dir.x * 0.108, 0.075 + Math.sin(a) * 0.045, Math.cos(a) * 0.045);
      put(bolt(0.0045), steel, at, dir.clone().negate(), pump); put(bolt(0.0045), steel, v3(dir.x * 0.145, at.y, at.z), dir, pump);
    }
  }
  // The sleeve round the stages, and the four rods that hold them between foot and head.
  part(pump, lathe([[0.0565, 0.124], [0.0565, 0.13], [0.0545, 0.134], [0.0545, 0.33], [0.0565, 0.334], [0.0565, 0.34]], 0.0008, 36), steel);
  for (const a of bolts45) {
    const x = Math.cos(a) * 0.0705, z = Math.sin(a) * 0.0705;
    put(disc(0.0052, 0.268), steel, v3(x, 0.108, z), Y, pump);
    if (near) for (const [y, h] of [[0.124, 0.007], [0.366, 0.008]]) put(nut(0.0098, h), steel, v3(x, y, z), Y, pump);
  }
  part(pump, lathe([[0, 0.34], [0.081, 0.34], [0.081, 0.366], [0.066, 0.37], [0.064, 0.386], [0, 0.386]], 0.0025), blue);
  if (near) put(nut(0.008, 0.009), brass, v3(0.045, 0.353, 0.066), v3(0.56, 0, 0.83).normalize(), pump);
  // Motor stool: two webs, and between them the coupling behind its slotted guard.
  part(pump, lathe([[0.05, 0.386], [0.0685, 0.386], [0.0685, 0.396], [0.05, 0.396]], 0.0015), blue);
  for (const a of [0, 180]) part(pump, sector(0.054, 0.0675, a - 36, a + 36, 0.082, 6), blue, 0, 0.394, 0);
  part(pump, lathe([[0, 0.474], [0.0685, 0.474], [0.08, 0.48], [0.08, 0.49], [0, 0.49]], 0.0018), blue);
  for (const a of [90, 270]) {
    if (!near) { part(pump, sector(0.0632, 0.0648, a - 55, a + 55, 0.078), steel, 0, 0.396, 0); continue; }
    for (const y of [0.396, 0.467]) part(pump, sector(0.0632, 0.0648, a - 55, a + 55, 0.007, 4), steel, 0, y, 0);
    for (let k = -5; k <= 5; k++) part(pump, sector(0.0632, 0.0648, a + k * 10.6 - 2.2, a + k * 10.6 + 2.2, 0.066, 1), steel, 0, 0.402, 0);
  }
  const coupling = live(group(pump, 0, 0.396, 0));
  if (near) {
    part(coupling, disc(0.009, 0.078), steel);
    for (const s of [-1, 1]) part(coupling, sector(0.008, 0.029, s * 90 - 86, s * 90 + 86, 0.056, 8), steel, 0, 0.011, 0);
    for (const s of [-1, 1]) for (const y of [0.022, 0.056]) for (const e of [-1, 1]) put(bolt(0.0036), black, v3(s * 0.019, y, e * 0.0215), v3(0, 0, e), coupling);
  }
  // Motor: a ribbed housing, the terminal box on its front, the cowl with the fan on top.
  scatter(pump, bolt(0.004), steel, bolts45.map((a) => ({ at: v3(Math.cos(a) * 0.0725, 0.49, Math.sin(a) * 0.0725) })));
  const ribs = new T.Shape(), N = near ? 26 : 13, k = 26 / N, at = (a: number, r: number) => ribs.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; at(a - 0.056 * k, 0.056); at(a - 0.024 * k, 0.0695); at(a + 0.024 * k, 0.0695); at(a + 0.056 * k, 0.056); }
  ribs.closePath();
  part(pump, plateOf(ribs, 0.132, near ? 0.0008 : 0).rotateX(-Math.PI / 2), blue, 0, 0.564, 0);
  part(pump, disc(0.0645, 0.014, 0.003), blue, 0, 0.489, 0); part(pump, disc(0.0645, 0.02, 0.003), blue, 0, 0.627, 0);
  part(pump, lathe([[0.0725, 0.634], [0.0755, 0.634], [0.0755, 0.683], [0.071, 0.694], [0.058, 0.7], [0.056, 0.698], [0.068, 0.691], [0.0725, 0.681], [0.0725, 0.634]], 0.0008), blue);
  if (!near) part(pump, disc(0.058, 0.002), black, 0, 0.6955, 0);
  else for (const q of [0.0445, 0.032, 0.0195]) part(pump, metric(new T.TorusGeometry(q, 0.0014, 5, 28).rotateX(Math.PI / 2)), blue, 0, 0.6965, 0);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; part(pump, box(0.05, 0.0022, 0.003), blue, Math.cos(a) * 0.034, 0.6965, -Math.sin(a) * 0.034).rotation.y = a; }
  part(pump, disc(0.011, 0.004), blue, 0, 0.695, 0);
  const plate = group(pump, 0, 0.572, 0); plate.rotation.y = 0.98;
  part(plate, chip(0.046, 0.03, 0.0016, 0.0005), steel, 0, 0, 0.0702); for (const x of [-0.019, 0.019]) put(bolt(0.0014), black, v3(x, 0, 0.071), Z, plate);
  const fan = live(group(pump, 0, 0.664, 0));
  if (near) part(fan, disc(0.015, 0.02), steel);
  if (near) for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2, o = part(fan, chip(0.044, 0.018, 0.0028, 0.001), steel, Math.cos(a) * 0.034, 0.01, -Math.sin(a) * 0.034); o.rotation.y = a; }
  const lid = group(pump, 0, 0, 0); lid.rotation.x = -Math.PI / 2;
  const blur = near ? blurDisc(lid, 0.014, 0.056, "#c9d3d8", 0, 0, 0.6885) : null;
  const terminals = group(pump, 0, 0.566, 0.084);
  part(terminals, chip(0.082, 0.078, 0.044, 0.005), blue); part(terminals, chip(0.074, 0.07, 0.006, 0.001), black, 0, 0, 0.0225); part(terminals, chip(0.086, 0.082, 0.011, 0.004), blue, 0, 0, 0.0295);
  scatter(terminals, bolt(0.0026), steel, [-1, 1].flatMap((x) => [-1, 1].map((y) => ({ at: v3(x * 0.035, y * 0.033, 0.035), up: Z }))));

  /* delivery: up through check valve and stop valve, across the filter, up through the flow meter, back to the header */
  const push = v3(PUMP.x + 0.125, PORT, PUMP.z), z0 = PUMP.z;
  flange(push, X);
  const turn1 = v3(RISE, PORT, z0), turn2 = v3(RISE, FILTER, z0), turn3 = v3(METER, FILTER, z0), turn4 = v3(METER, HEAD.y, z0), turn5 = v3(METER, HEAD.y, HEAD.z);
  const upTo = tube(R, off(push, X, 0.02), turn1, turn2, turn3, v3(METER, FILTER + 0.05, z0));
  elbow(turn1, LEFT, Y); elbow(turn2, v3(0, -1, 0), X); elbow(turn3, LEFT, Y);
  for (const [y, way] of [[0.244, v3(0, -1, 0)], [0.272, Y]] as const) put(nut(0.0275, 0.018), steel, v3(RISE, y, z0), way);
  put(lathe([[0.02, -0.001], [0.0278, 0], [0.034, 0.01], [0.034, 0.026], [0.0278, 0.036], [0.02, 0.037]], 0.0012), steel, v3(RISE, 0.24, z0));
  ballValve(v3(RISE, 0.347, z0), Y, Z, v3(0, -1, 0));

  const dial = v3(RISE, 0.445, z0);
  put(disc(R * 1.32, 0.04), pvc, off(dial, Y, -0.02)); put(nut(0.012, 0.014), brass, off(dial, Z, 0.022), Z); put(disc(0.0065, 0.03), brass, off(dial, Z, 0.03), Z);
  const gauge = group(root, dial.x, dial.y, dial.z + 0.056);
  put(lathe([[0, 0], [0.034, 0], [0.036, 0.003], [0.036, 0.024], [0.0385, 0.025], [0.0385, 0.03], [0.034, 0.03], [0.033, 0.026], [0, 0.026]], 0.0008, 30), steel, v3(0, 0, 0), Z, gauge);
  part(gauge, onSheet(new T.CircleGeometry(0.0335, near ? 36 : 14), DIAL), print, 0, 0, 0.0268).renderOrder = 1;
  const needle = live(group(gauge, 0, 0, 0.0282));
  part(needle, near ? join([box(0.0026, 0.034, 0.0008).translate(0, 0.011, 0).toNonIndexed(), disc(0.0045, 0.0016).rotateX(Math.PI / 2)]) : new T.PlaneGeometry(0.005, 0.034).translate(0, 0.011, 0), black);

  // Disc filter: black head in the line, light bowl held under it by a clamp band.
  const midX = (RISE + METER) / 2, sieve = group(root, midX, FILTER, z0);
  put(disc(0.0285, 0.15), black, v3(-0.075, 0, 0), X, sieve);
  union(v3(midX - 0.0935, FILTER, z0), X, R, black); union(v3(midX + 0.0935, FILTER, z0), LEFT, R, black);
  part(sieve, lathe([[0.05, -0.046], [0.064, -0.046], [0.064, -0.036], [0.056, -0.034], [0.053, 0.004], [0.045, 0.022], [0.02, 0.032], [0, 0.033]], 0.002), black);
  if (near) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; part(sieve, chip(0.008, 0.044, 0.005, 0.002), black, Math.sin(a) * 0.0555, -0.016, Math.cos(a) * 0.0555).rotation.y = a; }
  part(sieve, nut(0.012, 0.012), black, 0, 0.031, 0);
  part(sieve, lathe([[0, -0.262], [0.014, -0.262], [0.014, -0.246], [0.036, -0.24], [0.048, -0.226], [0.0555, -0.066], [0.064, -0.064], [0.064, -0.053], [0.05, -0.053]], 0.002), paint);
  if (near) for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, rib = part(sieve, chip(0.008, 0.15, 0.005), paint, Math.sin(a) * 0.0512, -0.146, Math.cos(a) * 0.0512); rib.rotation.set(-0.047, a, 0, "YXZ"); }
  part(sieve, lathe([[0.0635, -0.063], [0.0675, -0.063], [0.0675, -0.037], [0.0635, -0.037]], 0.001), steel);
  part(sieve, chip(0.018, 0.024, 0.018, 0.002), steel, 0.02, -0.05, 0.07); put(bolt(0.0035), steel, v3(0.029, -0.05, 0.072), X, sieve);

  // Flow meter: the float rides up its clear tube with the flow.
  const m0 = FILTER + 0.047, m1 = HEAD.y - 0.047, glass = group(root, METER, m0, z0), len = m1 - m0;
  union(v3(METER, m0, z0), Y, R, black); union(v3(METER, m1, z0), v3(0, -1, 0), R, black);
  part(glass, lathe([[0.0235, 0.03], [0.0295, len - 0.03]], 0, 28), clear); part(glass, sector(0.0208, 0.0226, 48, 204, len - 0.056, 5), paint, 0, 0.028, 0); if (near) part(glass, disc(0.002, len - 0.05), steel, 0, 0.025, 0);
  if (near) part(glass, onSheet(new T.CylinderGeometry(0.0301, 0.0246, len - 0.074, 5, 1, true, 0.25, 0.75), SCALE), print, 0, len / 2, 0).renderOrder = 1;
  const bob = live(part(glass, lathe([[0, 0], [0.008, 0], [0.0195, 0.013], [0.0195, 0.021], [0.01, 0.023], [0.01, 0.03], [0, 0.03]], 0.0008), black));
  const FLOOR = 0.03, TOP = len - 0.072;

  // A stand under the far elbow carries filter and meter.
  part(root, chip(0.074, 0.006, 0.074, 0.001), galv, METER, DECK + 0.003, z0); scatter(root, bolt(0.004), steel, [-1, 1].map((s) => ({ at: v3(METER + s * 0.025, DECK + 0.006, z0 + s * 0.025) })));
  put(disc(0.0135, 0.29), galv, v3(METER, DECK + 0.004, z0)); put(nut(0.019, 0.016), galv, v3(METER, 0.386, z0)); put(disc(0.0085, 0.126), steel, v3(METER, 0.395, z0));
  put(lathe([[0, 0], [0.012, 0], [0.026, 0.012], [0.029, 0.026], [0.0265, 0.026], [0, 0.02]]), galv, v3(METER, 0.513, z0));

  // Header and the two valves standing on it.
  const over = (x: number) => [v3(x, HEAD.y, HEAD.z), v3(x, 1.05, HEAD.z), v3(x, 1.05, DROP), v3(x, 0, DROP)];
  const far = tube(R, v3(METER, HEAD.y - 0.05, z0), turn4, turn5, ...over(VALVES[1]));
  const nearer = tube(R, off(over(VALVES[0])[0], Y, 0.01), ...over(VALVES[0]).slice(1));
  tube(R, v3(VALVES[1], HEAD.y, HEAD.z), v3(0.125, HEAD.y, HEAD.z)); put(lathe([[0, 0], [R * 1.3, 0], [R * 1.3, 0.03], [R * 1.1, 0.036], [0, 0.036]], 0.003), pvc, v3(0.145, HEAD.y, HEAD.z), LEFT);
  elbow(turn4, v3(0, -1, 0), BACK); elbow(turn5, Z, LEFT);
  for (const x of [0.554, 0.35]) clamp(v3(x, HEAD.y, HEAD.z), X, BACK, R, HEAD.z - STRUT.front, false);
  for (const x of VALVES) {
    const [foot, bend, back] = over(x);
    tee(foot, X, Y); elbow(bend, v3(0, -1, 0), BACK); elbow(back, Z, v3(0, -1, 0));
    union(v3(x, 0.886, HEAD.z), Y);
    for (const y of [RAILS[0], RAILS[1]]) clamp(v3(x, y, DROP), Y, Z, R, STRUT.back - DROP);
    put(lathe([[R, 0], [0.034, 0], [0.034, 0.005], [0.027, 0.012], [R, 0.012]]), black, v3(x, 0, DROP));
    const g = group(root, x, 0.961, HEAD.z);
    part(g, flats([[0, -0.044], [0.027, -0.044], [0.027, -0.028], [0, -0.028]], 8), black); part(g, flats([[0, 0.028], [0.027, 0.028], [0.027, 0.044], [0, 0.044]], 8), black);
    part(g, lathe([[0.02, -0.03], [0.024, -0.03], [0.03, -0.014], [0.03, 0.014], [0.024, 0.03], [0.02, 0.03]], 0.002), black);
    put(lathe([[0, 0], [0.034, 0], [0.037, 0.016], [0.037, 0.024], [0, 0.024]], 0.002, 24), black, v3(0, 0, 0.002), Z, g);
    put(lathe([[0, 0], [0.037, 0], [0.037, 0.007], [0.029, 0.01], [0.021, 0.018], [0, 0.02]], 0.002), paint, v3(0, 0, 0.0272), Z, g);
    if (near) for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3, u = v3(Math.sin(a), Math.cos(a), 0);
      put(bolt(0.0026), steel, v3(u.x * 0.0322, u.y * 0.0322, 0.034), Z, g);
      part(g, chip(0.0035, 0.018, 0.012), paint, Math.sin(a + 0.52) * 0.026, Math.cos(a + 0.52) * 0.026, 0.038).rotation.z = -a - 0.52;
    }
    // The coil on its stem, and the plug its cable comes from.
    put(disc(0.015, 0.032), black, v3(0, 0, 0.045), Z, g); if (near) put(nut(0.0075, 0.005), steel, v3(0, 0, 0.077), Z, g);
    part(g, chip(0.022, 0.022, 0.024, 0.003), black, 0.022, 0, 0.061);
  }

  /* raw water comes up from the floor behind and into the shoulder of the tank */
  const fill = 0.0135, inX = TANK.x - 0.1, inZ = TANK.z - 0.1;
  tube(fill, v3(inX, 0, DROP), v3(inX, 0.7, DROP), v3(inX, 0.7, inZ), v3(inX, DECK + H - 0.012, inZ));
  elbow(v3(inX, 0.7, DROP), v3(0, -1, 0), Z, fill); elbow(v3(inX, 0.7, inZ), BACK, v3(0, -1, 0), fill);
  put(disc(0.024, 0.012), black, v3(inX, DECK + H - 0.01, inZ)); put(lathe([[fill, 0], [0.026, 0], [0.026, 0.005], [0.02, 0.012], [fill, 0.012]]), black, v3(inX, 0, DROP));
  clamp(v3(inX, RAILS[0], DROP), Y, Z, fill, STRUT.back - DROP);

  /* control box */
  const cab = group(root, -0.44, 0.905, STRUT.front + 0.004 + 0.06);
  const board = near ? rbox : cut;
  part(cab, board(0.28, 0.28, 0.118, 0.007), paint); part(cab, board(0.264, 0.264, 0.008, 0.002), black, 0, 0, 0.0605); part(cab, board(0.276, 0.276, 0.014, 0.005), paint, 0, 0, 0.0715);
  if (near) for (const y of [RAILS[1], RAILS[2]]) for (const x of [-0.1, 0.1]) part(cab, chip(0.03, 0.03, 0.006, 0.001), galv, x, y - 0.905, -0.0605);
  if (near) for (const y of [-0.09, 0.09]) { part(cab, disc(0.005, 0.034), black, -0.1395, y - 0.017, 0.066); put(disc(0.0105, 0.003), steel, v3(0.12, y, 0.0785), Z, cab); part(cab, box(0.012, 0.0024, 0.0014), black, 0.12, y, 0.082); }
  sign(cab, [label], 0.216, 0.054, -0.014, 0.086, 0.0794);
  const lamp = lampOn(cab, v3(-0.058, 0.006, 0.0785), Z, 0.024);
  put(disc(0.025, 0.004), black, v3(0.034, 0.006, 0.0785), Z, cab); put(lathe([[0, 0], [0.018, 0], [0.0165, 0.012], [0, 0.012]]), black, v3(0.034, 0.006, 0.082), Z, cab); part(cab, chip(0.009, 0.036, 0.014, 0.003), black, 0.034, 0.006, 0.098); if (near) part(cab, box(0.0018, 0.012, 0.001), paint, 0.034, 0.015, 0.1052);
  part(cab, onSheet(new T.PlaneGeometry(0.056, 0.056), VOLT), print, -0.012, -0.082, 0.0794).renderOrder = 1;

  /* cables: along the rails, then hanging free to what they feed */
  const gland = (at: T.Vector3, dir: T.Vector3, r: number) => { put(flats([[0, 0], [r * 1.9, 0], [r * 1.9, 0.007], [0, 0.007]]), black, at, dir); put(lathe([[0, 0], [r * 1.6, 0], [r * 1.5, 0.012], [r * 1.05, 0.017], [0, 0.017]]), black, off(at, dir, 0.006), dir); };
  // Each bow in two halves: a pipe has so many rings to a curve, and a long bow would show its corners.
  const mid = (a: T.Vector3, b: T.Vector3) => a.clone().lerp(b, 0.5);
  const lead = (r: number, ...bows: [T.Vector3, T.Vector3, T.Vector3, T.Vector3][]) => { const path = new T.CurvePath<T.Vector3>(); for (const [a, b, c, d] of bows) { const ab = mid(a, b), bc = mid(b, c), cd = mid(c, d), e = mid(ab, bc), f = mid(bc, cd), m = mid(e, f); path.add(new T.CubicBezierCurve3(a, ab, e, m)); path.add(new T.CubicBezierCurve3(m, f, cd, d)); } part(root, pipe(path, r, r < 0.004 ? 5 : 8), black); };
  const side = -0.3, cz = STRUT.front + 0.0065, tb = v3(PUMP.x - 0.041, DECK + 0.562, PUMP.z + 0.084);
  if (near) {
    gland(v3(side, 0.835, -0.17), X, 0.006); gland(tb, LEFT, 0.006);
    lead(0.006, [v3(side + 0.015, 0.835, -0.17), v3(side + 0.05, 0.835, -0.17), v3(side + 0.04, 0.84, cz), v3(side + 0.09, 0.84, cz)], [v3(side + 0.09, 0.84, cz), v3(-0.16, 0.84, cz), v3(-0.14, 0.84, cz), v3(-0.11, 0.84, cz)],
      [v3(-0.11, 0.84, cz), v3(-0.02, 0.84, cz), v3(-0.02, 0.72, -0.15), v3(-0.025, 0.66, -0.06)], [v3(-0.025, 0.66, -0.06), v3(-0.032, 0.585, 0.06), v3(-0.02, 0.662, tb.z), v3(tb.x - 0.018, tb.y, tb.z)]);
    VALVES.forEach((x, i) => {
      const y = 0.992 + i * 0.014, coil = v3(x + 0.032, 0.961, HEAD.z + 0.061);
      gland(v3(side, y - 0.012 + i * 0.014, -0.17), X, 0.0032);
      lead(0.0032, [v3(side + 0.015, y - 0.012 + i * 0.014, -0.17), v3(side + 0.05, y, -0.17), v3(side + 0.04, y, cz - 0.003), v3(side + 0.09, y, cz - 0.003)], [v3(side + 0.09, y, cz - 0.003), v3(side + 0.2, y, cz - 0.003), v3(x - 0.05, y, cz - 0.003), v3(x + 0.03, y, cz - 0.003)],
        [v3(x + 0.03, y, cz - 0.003), v3(x + 0.085, y, cz - 0.003), v3(x + 0.085, 0.961, coil.z), v3(coil.x, coil.y, coil.z)]);
    });
    for (const [x, y] of [[-0.21, 0.84], [-0.12, 0.84], [-0.2, 1], [-0.05, 1], [0.09, 1], [0.3, 1]]) part(root, chip(0.005, y === 1 ? 0.034 : 0.018, 0.016), black, x, y, STRUT.front + 0.006);
  } else part(root, new T.TubeGeometry(new T.CatmullRomCurve3([v3(side, 0.835, -0.17), v3(-0.16, 0.84, cz), v3(-0.05, 0.8, -0.18), v3(-0.025, 0.66, -0.06), v3(-0.02, 0.625, 0.07), tb]), 14, 0.0075, 4), black);

  // Two arrows round the pipe, one to the front and one to the back: seen between two, a row of them reads the wrong way.
  const marked = (path: T.CurvePath<T.Vector3>, pitch: number, turn = 0) => {
    const g = group(root), flow = pipeArrows(g, path, R, "#b4e0f8", { pitch, around: 2 });
    (g.children[0] as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>).material.map!.offset.y = turn;
    return flow;
  };
  /** All of them in one, on the straight runs only, and a little further apart: a machine this small shows few. */
  const markedPlainly = (paths: T.CurvePath<T.Vector3>[]) => {
    const g = group(root), pitch = 0.13, over = R * 1.02, flow = pipeArrows(g, straights(paths[0])[0], R, "#b4e0f8", { pitch, around: 2 }), band = g.children[0] as T.Mesh;
    band.geometry.dispose();
    band.geometry = join(paths.flatMap((path) => straights(path).map((run) => {
      const geo = pipe(run, over, 8), uv = geo.getAttribute("uv") as T.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 0.4) / pitch, (uv.getY(i) * 0.4 * 2) / (Math.PI * 2 * over));
      return geo;
    })));
    return flow;
  };
  // Past its bends the header's run has come round by a quarter.
  const flows = near ? [marked(drawnIn, 0.06), marked(upTo, 0.095), marked(far, 0.095, 0.5), marked(nearer, 0.095)] : [markedPlainly([drawnIn, upTo, far, nearer])];
  // The clear parts have the zinc's picture only to be drawn by the same program: they take one point of it.
  if (!near) root.traverse((o) => { if (o instanceof T.Mesh && o.material === shell) o.geometry.deleteAttribute("uv"); });
  if (!near) { onOneCard(root, `pump:${label}`, [galv, shell], paint.color); needle.traverse((o) => { o.castShadow = false; }); bob.castShadow = false; }
  fuse(root);

  /* what moves */
  const face = sea.geometry.getAttribute("position") as T.BufferAttribute, top: number[] = [];
  if (near) for (let i = 0; i < face.count; i++) if (face.getY(i) > FULL - 0.001) top.push(i);
  let press = 0, rise = 0, wave = 0;
  return {
    group: root, footprint: { x: 0, z: -0.02, w: 1.34, d: 0.6 },
    update(s, tick) {
      // As full as the zone reports it. Without a report the wall is all that is seen.
      const full = s.spec.tank ?? null;
      sea.visible = full !== null;
      sea.scale.y = Math.max(0.03, full ?? 0);
      const speed = s.running ? 0.35 + 0.65 * s.level : 0;
      fan.rotation.y -= tick.dt * 15 * speed; coupling.rotation.y -= tick.dt * 9 * speed;
      if (blur) blur.opacity = s.running ? 0.32 : 0;
      // The dial and the float show what the zone reports, not what a running pump ought to give. Neither has figures: the panel beside it says them.
      const flow = s.spec.flow ?? 0, goes = s.running && flow > 0.05;
      press = near01(press, (s.spec.pressure ?? 0) / BAR, tick); rise = near01(rise, flow / LITRES, tick);
      needle.rotation.z = (0.75 - press * 1.5) * Math.PI;
      bob.position.y = FLOOR + (TOP - FLOOR) * rise;
      for (const mark of flows) mark(goes, 0.34 * speed, tick);
      lamp(s.state, tick);
      // The surface trembles while the pump draws from it, and lies flat when it does not.
      const high = tick.still || !s.running ? 0 : 0.0012;
      if (!near || (!high && !wave)) return;
      wave = high;
      for (const i of top) { const x = face.getX(i), z = face.getZ(i); face.setY(i, FULL + (high / sea.scale.y) * (Math.sin(x * 30 + tick.clock * 6) + Math.sin(z * 38 - tick.clock * 4.7))); }
      face.needsUpdate = true;
    },
  };
};
