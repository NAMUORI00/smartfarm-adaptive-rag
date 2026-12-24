import * as T from "three";
import { boltHead, box, cyl, cylX, cylZ, drawn, fuse, group, live, M, part, pipe, plateOf, profile, rbox, scatter, turned, v3 } from "./kit";

/**
 * The three things that open and close on the house, made once for both views:
 * a short length of it on the bench, with every screw ("near"), and all of it in
 * the house, where a rail is two pixels wide ("far"). Both are cut from the same
 * numbers. What moves is worked out from the level itself (a rack on its own
 * circle, a film onto its tube, a cloth out of its folds), so nothing comes
 * apart half way.
 */
export type Opening = {
  group: T.Group;
  /** 0 is shut (or drawn back), 1 is fully open (or spread). */
  set: (level: number) => void;
  /** Where it can be pressed, as it stands now, in its own group's space. */
  reach: T.Box3;
  /** Far only: clear sheets that never move, in the group's space. The house draws them with its own walls. */
  panes?: Pane[];
};
type Detail = "near" | "far";

/* ------------------------------------------------------------ shared by the three */

/** Metres of film one copy of its picture covers. */
export const FILM_TILE = 1.6;
/** Greenhouse film: the shading of slack folds that hang from its clamped edge, some slanting to the corners, with a sharper line where a fold turns over. */
const creases = () => drawn("vent-film", 512, 512, (g, rand) => {
  const N = 512, img = g.createImageData(N, N), turn = (Math.PI * 2) / N, sin = (a: number) => Math.sin(a * turn), high = new Float32Array(N * N);
  // Whole numbers of waves to a copy, so copies join; each fold is bent by the others and fades in and out along its length.
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const bend = 13 * sin(y + 90) + 5 * sin(2 * y + x), part = (a: number) => Math.max(0, 0.25 + 0.75 * sin(a)) ** 1.5, fold = (n: number, k: number, wobble: number) => 1 - Math.abs(Math.sin((n * (x + bend * wobble) + k * y) * turn));
    high[y * N + x] = 3 * fold(2, 1, 1) * part(x + 2 * y) + 6 * fold(3, -1, 0.7) * part(2 * x - y + 60) + 3 * fold(5, 1, 1.4) * part(2 * y - x + 200) + 0.7 * fold(13, 2, 1) * part(3 * y + 2 * x);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const at = (dx: number, dy: number) => high[((y + dy + N) % N) * N + ((x + dx + N) % N)], k = (y * N + x) * 4, v = 237 + T.MathUtils.clamp((at(-2, 0) - at(2, 0)) * 26 + (at(0, 2) - at(0, -2)) * 18, -9, 7) + (rand() - 0.5) * 2;
    img.data[k] = v - 1; img.data[k + 1] = v + 1; img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
});
/** Twin-wall polycarbonate: the webs between its two skins, a centimetre apart, run down the slope. One copy is 8 cm. */
const webs = () => drawn("vent-webs", 128, 4, (g) => {
  g.fillStyle = "rgba(255,255,255,0.5)"; g.fillRect(0, 0, 128, 4);
  for (let i = 0; i < 8; i++) { g.fillStyle = "#fff"; g.fillRect(i * 16, 0, 3, 4); g.fillStyle = "rgba(120,140,148,0.75)"; g.fillRect(i * 16 + 3, 0, 1, 4); }
});
/** One set of materials for a model, so its parts and what they are fixed to are drawn together. */
export const looks = () => ({ galv: M.galv(), alu: M.alu(), steel: M.stainless(), cast: M.cast("#7d868a"), box: M.plastic("#d6dad8"), dark: M.rubber({ color: "#2a2f31", roughness: 0.7 }), film: M.film({ map: creases(), opacity: 0.55, roughness: 0.22, forceSinglePass: true }), pane: M.glass({ color: "#d3e0e4", map: webs(), opacity: 0.6, roughness: 0.2, envMapIntensity: 1, forceSinglePass: true }) });
export type Looks = ReturnType<typeof looks>;
const X = v3(1, 0, 0), Y = v3(0, 1, 0), Z = v3(0, 0, 1), back = (v: T.Vector3) => v.clone().negate();

/* ------------------------------------------------------------ in the whole house: two materials for everything */

/** Rows of the metal's picture, as [middle, half height] of v: chequer plate, a slotted cover, and plain sheet. */
export const METAL = { chequer: [0.75, 0.25], slots: [0.375, 0], plain: [0.125, 0] } as const;
/** Chequer plate has lozenges in turn, 3 cm apart; a drain cover has bars 2 cm apart across the channel. One copy covers 40 cm. */
const metals = () => drawn("house-metal", 256, 512, (g) => {
  g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 512);
  g.fillStyle = "#c4c9cb"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 14; i++) for (let j = 0; j < 14; j++) {
    g.save(); g.translate((i + 0.5) * 18.29, (j + 0.5) * 18.29); g.rotate((i + j) % 2 ? Math.PI / 4 : -Math.PI / 4);
    g.fillStyle = "#8f979a"; g.beginPath(); g.ellipse(0.8, 1, 8, 2.9, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f3f6f6"; g.beginPath(); g.ellipse(0, 0, 7.6, 2.3, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  g.fillStyle = "#1a1e20"; g.fillRect(0, 256, 256, 128);
  g.fillStyle = "#d5dadb"; for (let i = 0; i < 20; i++) g.fillRect(i * 12.8, 256, 6.2, 128);
});
/** Rows of the clear sheets' picture: glass, twin-wall sheet, film. Each runs on along u, four panes to a copy, and is the same all the way up. */
export const CLEAR = { glass: 5 / 6, wall: 3 / 6, film: 1 / 6 }, PANES = 4;
/** Glass is hardly there but where its edge meets the bar and catches the light; twin-wall sheet is milky with fine webs; film is milky with soft folds. The bars are drawn, so they stay thin and quiet at any distance. */
const clears = () => drawn("house-clear", 1024, 96, (g, rand) => {
  g.clearRect(0, 0, 1024, 96);
  for (let i = 0; i < PANES; i++) {
    const x = i * 256;
    g.fillStyle = `rgba(250,253,253,${0.07 + rand() * 0.07})`; g.fillRect(x, 0, 256, 32);
    for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(255,255,255,${0.2 * (1 - k / 14) ** 2})`; g.fillRect(x + 3 + k, 0, 1, 32); g.fillRect(x + 252 - k, 0, 1, 32); }
    g.fillStyle = `rgba(226,235,238,${0.64 + rand() * 0.06})`; g.fillRect(x, 32, 256, 32);
    for (let k = 0; k < 64; k++) { g.fillStyle = "rgba(168,186,192,0.35)"; g.fillRect(x + k * 4, 32, 1, 32); }
  }
  for (let x = 0; x < 1024; x++) { const a = (x / 1024) * Math.PI * 2, v = 238 + 9 * Math.sin(a * 5 + 1.3 * Math.sin(a * 2)) + 6 * Math.sin(a * 13 + 2); g.fillStyle = `rgba(${v - 8},${v},${v + 3},0.72)`; g.fillRect(x, 64, 1, 32); }
  g.fillStyle = "rgb(150,159,164)"; for (let i = 0; i <= PANES; i++) g.fillRect(i * 256 - 4, 0, 8, 64);
});
/** The two materials the house and its openings share. Neither has a trait the other's kind lacks, so each is one program and nearly all of the house one draw of it. */
export const farLooks = (): Looks => {
  const steel = M.alu({ map: metals(), vertexColors: true, metalness: 0.3, roughness: 0.55 }), clear = M.glass({ map: clears(), vertexColors: true, color: "#ffffff", side: T.FrontSide, opacity: 1, roughness: 0.35, envMapIntensity: 1 });
  return { galv: steel, alu: steel, steel, cast: steel, box: steel, dark: steel, film: clear, pane: clear };
};
/** Gives a shape a colour of its own (a number is a shade of the material's) and a row of the metal's picture, laid flat over it. */
export function dyed<G extends T.BufferGeometry>(geo: G, tone: T.ColorRepresentation | number = 1, row: readonly [number, number] = METAL.plain): G {
  const c = typeof tone === "number" ? new T.Color().setScalar(tone) : new T.Color(tone), p = geo.getAttribute("position"), n = p.count, col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { c.toArray(col, i * 3); uv[i * 2] = row === METAL.plain ? 0.5 : p.getX(i) / 0.4; uv[i * 2 + 1] = row[0] + (p.getZ(i) / 0.2) * row[1]; }
  geo.setAttribute("color", new T.BufferAttribute(col, 3)).setAttribute("uv", new T.BufferAttribute(uv, 2));
  return geo;
}
/** A flat clear sheet: its corners as seen from the side it shows on (foot left, foot right, head right, head left), the panes counted from u0 to u1, its row, how much of it there is, and its shade. From behind it is not there. */
export type Pane = { at: [T.Vector3, T.Vector3, T.Vector3, T.Vector3]; u: [number, number]; row: number; a: number; tone?: number };
/** Clear sheets as one shape. Light comes through them, so they are lit from above whichever way they face. */
export function panesOf(list: Pane[]): T.BufferGeometry {
  const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  list.forEach(({ at, u, row, a, tone = 1 }, k) => {
    at.forEach((p, i) => { pos.push(p.x, p.y, p.z); col.push(tone, tone, tone, a); uv.push(u[i === 1 || i === 2 ? 1 : 0] / PANES, row); });
    idx.push(...[0, 1, 2, 0, 2, 3].map((i) => k * 4 + i));
  });
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("color", new T.Float32BufferAttribute(col, 4)).setAttribute("uv", new T.Float32BufferAttribute(uv, 2)).setAttribute("normal", new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(idx);
  return geo;
}
/** A solid part of an opening in the house. Too slim there to throw a shadow worth its cost. */
function bar(parent: T.Object3D, look: Looks, w: number, h: number, d: number, x: number, y: number, z: number, tone = 1): T.Mesh {
  const o = part(parent, dyed(box(w, h, d), tone), look.steel, x, y, z);
  o.castShadow = false;
  return o;
}
/** Shades of the house's metal for what is not metal: a cast motor, a moulded box, straps and rubber. */
const CAST = 0.6, BOX = 1.12, BLACK = 0.14;

/** An extruded or folded section run along x for `len`; its outline is given as [z, y]. */
export const section = (outline: [number, number][], len: number) => profile(outline.map(([z, y]) => [-z, y]), len).rotateY(Math.PI / 2);
/** A plate standing across x, its outline given as [z, y]. */
export const cheek = (outline: [number, number][], thick: number, bevel = 0.0008) => plateOf(new T.Shape(outline.map(([z, y]) => new T.Vector2(-z, y))), thick, bevel).rotateY(Math.PI / 2);
/** Two half circles and the straight sides between them: links, bearing plates, straps' ends. */
function link(z0: number, r0: number, z1: number, r1: number, n = 8): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + (i / n) * Math.PI; out.push([z0 + Math.cos(a) * r0, Math.sin(a) * r0]); }
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI; out.push([z1 + Math.cos(a) * r1, Math.sin(a) * r1]); }
  return out;
}
/** The middles of `n` equal lengths that make up `len`, centred on 0. */
const evenly = (n: number, len: number) => Array.from({ length: n }, (_, i) => ((i + 0.5) / n - 0.5) * len);
/** A round bar or tube between two points. */
export function rod(parent: T.Object3D, m: T.Material, a: T.Vector3, b: T.Vector3, r: number, seg = 14) {
  const dir = b.clone().sub(a), o = part(parent, cyl(r, dir.length(), seg), m);
  o.position.copy(a).addScaledVector(dir, 0.5);
  o.quaternion.setFromUnitVectors(Y, dir.normalize());
  return o;
}
/** A grid laid again each time it moves: film, cloth, a hanging cable. `lay` gives each point its place, and its place on the material's picture if that is not simply how far along it is. Of several cloths in one, each is `piece` columns wide. */
export function sheet(parent: T.Object3D, m: T.Material, nu: number, nv: number, piece = nu + 1) {
  const count = (nu + 1) * (nv + 1), pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), idx: number[] = [], geo = new T.BufferGeometry(), p = new T.Vector3(), t = new T.Vector2();
  for (let i = 1; i <= nu; i++) if (i % piece) for (let j = 1; j <= nv; j++) { const k = i * (nv + 1) + j; idx.push(k - nv - 2, k, k - 1, k - nv - 2, k - nv - 1, k); }
  geo.setAttribute("position", new T.BufferAttribute(pos, 3)).setAttribute("uv", new T.BufferAttribute(uv, 2)).setIndex(idx);
  const mesh = live(part(parent, geo, m));
  return {
    mesh,
    lay(at: (i: number, j: number, p: T.Vector3, t: T.Vector2) => void) {
      for (let i = 0, k = 0; i <= nu; i++) for (let j = 0; j <= nv; j++, k++) { at(i, j, p, t.set(i / nu, j / nv)); p.toArray(pos, k * 3); t.toArray(uv, k * 2); }
      geo.getAttribute("position").needsUpdate = geo.getAttribute("uv").needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
    },
  };
}
/** A cylinder with ribs along it, lying along z: the cast body of a motor. */
function ribbed(r0: number, r1: number, n: number, len: number) {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) for (const [t, r] of [[0, r0], [0.52, r0], [0.62, r1], [0.9, r1]]) { const a = ((i + t) / n) * Math.PI * 2; out.push([Math.cos(a) * r, Math.sin(a) * r]); }
  return profile(out, len);
}
/** A worm-gear motor on its shaft: the shaft runs along x through the origin, the motor lies toward -z under it, and the limit switches sit in the box on top. */
function gearMotor(g: T.Object3D, look: Looks, near: boolean) {
  if (!near) {
    bar(g, look, 0.11, 0.17, 0.14, 0, -0.018, 0, CAST);
    bar(g, look, 0.09, 0.09, 0.2, 0, -0.05, -0.16, CAST);
    bar(g, look, 0.09, 0.08, 0.11, 0, 0.1, 0, BOX);
    return;
  }
  part(g, rbox(0.094, 0.15, 0.13, 0.014, 2), look.cast, 0, -0.018, 0);
  part(g, cylX(0.043, 0.11, 28), look.cast);
  part(g, cylX(0.03, 0.117, 24), look.steel);
  scatter(g, boltHead(0.0032), look.steel, [-1, 1].flatMap((s) => [0, 1, 2, 3].map((i) => ({ at: v3(s * 0.055, Math.sin(i * 1.571 + 0.785) * 0.036, Math.cos(i * 1.571 + 0.785) * 0.036), up: s > 0 ? X : back(X) }))));
  // Motor: flange, ribbed body, fan cowl with its slots, terminal box with a gland.
  part(g, rbox(0.1, 0.1, 0.014, 0.012, 1), look.cast, 0, -0.05, -0.072);
  part(g, ribbed(0.0405, 0.047, 24, 0.13), look.cast, 0, -0.05, -0.144);
  part(g, turned([[0, 0], [0.05, 0], [0.05, 0.034], [0.044, 0.042], [0.018, 0.042], [0.018, 0.0405], [0, 0.0405]], 28).rotateX(-Math.PI / 2), look.dark, 0, -0.05, -0.208);
  part(g, rbox(0.066, 0.034, 0.074, 0.006, 1), look.cast, 0, 0.004, -0.135);
  part(g, cylX(0.0085, 0.024, 12), look.dark, -0.044, 0.004, -0.135);
  // Limit switches: a pale moulded box with its lid, four screws and a gland.
  part(g, rbox(0.088, 0.05, 0.108, 0.006, 1), look.box, 0, 0.08, 0.002);
  part(g, box(0.084, 0.004, 0.104), look.dark, 0, 0.1065, 0.002);
  part(g, rbox(0.09, 0.026, 0.11, 0.007, 2), look.box, 0, 0.1215, 0.002);
  scatter(g, cyl(0.004, 0.003, 10), look.steel, [-1, 1].flatMap((x) => [-1, 1].map((z) => ({ at: v3(x * 0.035, 0.1355, 0.002 + z * 0.045) }))));
  part(g, cylX(0.0085, 0.024, 12), look.dark, -0.054, 0.076, -0.02);
}

/* ------------------------------------------------------------ roof vent */

/** How far the sash turns, and the teeth: module 4, ten to the pinion, so one turn of the shaft is 126 mm of rack. */
const OPEN = 0.95, PINION = 0.02, TEETH = 10;
/** The drive under a roof vent, seen along the ridge: the rack is part of a circle about the hinge, `r` its pitch line; the shaft lies just inside it, `lag` radians below the shut sash. A deep vent is pushed part way down, or its racks would hang into the crop when it is shut. */
export function roofDrive(depth: number, slope: number) {
  const r = Math.min(depth, 1.35) - 0.075, lag = 0.185 / r, a = slope + lag;
  return { r, lag, a, y: -(r - PINION) * Math.sin(a), z: (r - PINION) * Math.cos(a) };
}
/** Panes and the bars between them, down a slope: x is centred, z runs from `z0` to `z1`. The two sheets are 10 mm apart. */
export function glazing(g: T.Object3D, look: Looks, length: number, z0: number, z1: number, bays: number) {
  const w = length / bays, len = z1 - z0, mid = (z0 + z1) / 2, tile = 0.08;
  // A bar in one piece: the cap over the sheets, the web between them, the foot under them.
  const bar: [number, number][] = [[-0.02, 0.0105], [-0.016, 0.0145], [0.016, 0.0145], [0.02, 0.0105], [0.02, 0.0085], [0.005, 0.0085], [0.005, -0.0085], [0.015, -0.0085], [0.015, -0.0125], [-0.015, -0.0125], [-0.015, -0.0085], [-0.005, -0.0085], [-0.005, 0.0085], [-0.02, 0.0085]];
  for (let i = 1; i < bays; i++) part(g, profile(bar, len), look.alu, -length / 2 + i * w, 0, mid);
  for (let i = 0; i < bays; i++) for (const y of [0.005, -0.005]) {
    const geo = new T.PlaneGeometry(w - 0.012, len).rotateX(-Math.PI / 2), uv = geo.getAttribute("uv") as T.BufferAttribute;
    // The webs are drawn on the upper skin alone: on both, one grating over the other would show rings.
    for (let k = 0; k < uv.count; k++) uv.setX(k, y > 0 ? (uv.getX(k) * (w - 0.012)) / tile : 0.08);
    part(g, geo, look.pane, -length / 2 + (i + 0.5) * w, y, mid);
  }
}
/** The rack: part of a circle about the hinge, [z, y], its teeth on the inner side, from `a0` to `a1` below the sash. */
function rackOutline(r: number, a0: number, a1: number, near: boolean): [number, number][] {
  const out: [number, number][] = [], at = (q: number, a: number) => { out.push([q * Math.cos(a), -q * Math.sin(a)]); }, step = (Math.PI * 2 * PINION) / TEETH / r, n = Math.round((a1 - a0) / step), far = 8;
  if (near) for (let i = 0; i < n; i++) for (const [t, q] of [[0, 0.0045], [0.24, 0.0045], [0.38, -0.0035], [0.62, -0.0035], [0.76, 0.0045]]) at(r + q, a0 + (i + t) * step);
  else for (let i = 0; i <= far; i++) at(r - 0.008, a0 + ((a1 - a0) * i) / far);
  for (let i = near ? 48 : far; i >= 0; i--) at(r + 0.0145, a0 + ((near ? n * step : a1 - a0) * i) / (near ? 48 : far));
  return out;
}
/** The pinion, tooth 0 toward +z. */
function pinionOutline(): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < TEETH; i++) for (const [t, q] of [[-0.12, 0.0033], [0.12, 0.0033], [0.28, -0.0047], [0.72, -0.0047]]) { const a = ((i + t) / TEETH) * Math.PI * 2; out.push([(PINION + q) * Math.cos(a), -(PINION + q) * Math.sin(a)]); }
  return out;
}

/** A roof vent. Its hinge runs along x through the origin, centred; shut, the sash lies down the roof toward +z, falling `slope` radians. */
export function roofVent(o: { length: number; depth: number; slope: number; detail: Detail }, look = o.detail === "near" ? looks() : farLooks()): Opening {
  const near = o.detail === "near", { length: L, depth: D, slope } = o, g = new T.Group(), sash = live(group(g)), d = roofDrive(D, slope), first = -0.012;
  const bays = Math.max(2, Math.round(L / (near ? 0.58 : 1.08))), racks = evenly(2 * Math.max(1, Math.round(L / 3.2)), L), motorX = near ? L / 2 - 0.24 : 0;
  const shaft = live(group(g, 0, d.y, d.z)), last = OPEN + d.lag + 0.035 / d.r, x0 = -L / 2 + 0.02, x1 = near ? motorX - 0.05 : L / 2 - 0.02;
  let shine: ((k: number) => void) | null = null;

  if (near) {
    /* Ridge: a socket along the whole vent, and the bead of the sash that turns in it. */
    const socket: [number, number][] = [];
    for (const [r, from, to] of [[0.0155, 1.15, 5.65], [0.0112, 5.65, 1.15]]) for (let i = 0; i <= 14; i++) { const a = from + ((to - from) * i) / 14; socket.push([Math.cos(a) * r, Math.sin(a) * r]); }
    part(g, section(socket, L), look.alu);
    part(g, section([[-0.012, -0.0135], [-0.006, -0.0135], [-0.004, -0.0265], [0.03, -0.0265], [0.03, -0.03], [-0.034, -0.03], [-0.034, -0.0265], [-0.012, -0.0265]], L), look.alu);
    scatter(g, boltHead(0.0035), look.steel, evenly(Math.round(L / 0.3), L).map((x) => ({ at: v3(x, -0.0265, 0.02) })));
    part(sash, cylX(0.0098, L - 0.004, 20), look.alu);

    /* Sash: head rail on the bead, side rails, glazing, and a foot rail with a drip edge over the sill. */
    part(sash, section([[0.006, -0.0045], [0.02, -0.0045], [0.02, -0.0145], [0.06, -0.0145], [0.06, 0.0125], [0.056, 0.0165], [0.024, 0.0165], [0.02, 0.0125], [0.02, 0.0045], [0.006, 0.0045]], L), look.alu);
    part(sash, section([[D - 0.05, -0.0145], [D - 0.05, 0.0125], [D - 0.046, 0.0165], [D - 0.006, 0.0165], [D + 0.004, 0.011], [D + 0.013, -0.034], [D + 0.0105, -0.035], [D + 0.001, -0.0145]], L), look.alu);
    for (const s of [-1, 1]) part(sash, rbox(0.034, 0.031, D - 0.112, 0.004, 1), look.alu, s * (L / 2 - 0.017), 0.001, D / 2 + 0.005);
    glazing(sash, look, L - 0.05, 0.058, D - 0.048, bays);
    part(sash, rbox(L - 0.02, 0.014, 0.016, 0.005, 1), look.dark, 0, -0.0215, D - 0.024);
    // Corners are screwed through the side rails.
    scatter(sash, boltHead(0.0028), look.steel, [-1, 1].flatMap((s) => [0.034, 0.05, D - 0.038, D - 0.018].map((z) => ({ at: v3(s * (L / 2 - 0.017), 0.0165, z) }))));

    /* Drive: a rack held in a clevis on the foot rail, over a pinion on the shaft. */
    part(shaft, cylX(0.0135, x1 - x0, 20), look.galv, (x0 + x1) / 2);
    for (const x of racks) {
      part(sash, section(rackOutline(d.r, first, last, true), 0.016), look.galv, x);
      part(sash, rbox(0.075, 0.044, 0.004, 0.0015, 1), look.galv, x, -0.012, D - 0.0525);
      for (const s of [-1, 1]) part(sash, cheek([[d.r - 0.012, 0.008], [D - 0.054, 0.008], [D - 0.054, -0.032], [d.r + 0.004, -0.032], [d.r - 0.012, -0.018]], 0.004), look.galv, x + s * 0.0105);
      scatter(sash, boltHead(0.004), look.steel, [-1, 1].flatMap((s) => [{ at: v3(x + s * 0.0125, -0.01, d.r + 0.005), up: s > 0 ? X : back(X) }, { at: v3(x + s * 0.027, -0.012, D - 0.0545), up: back(Z) }]));
      // A bolt through its last tooth keeps the rack from running out of the pinion.
      scatter(sash, boltHead(0.0035), look.steel, [-1, 1].map((s) => ({ at: v3(x + s * 0.008, -(d.r + 0.008) * Math.sin(last - 0.012), (d.r + 0.008) * Math.cos(last - 0.012)), up: s > 0 ? X : back(X) })));
      part(shaft, section(pinionOutline(), 0.018), look.steel, x);
      for (const s of [-1, 1]) part(shaft, cylX(0.021, 0.02, 20), look.steel, x + s * 0.0255);
      scatter(shaft, boltHead(0.003), look.steel, [-1, 1].map((s) => ({ at: v3(x + s * 0.0255, 0.0205, 0) })));
      // The carrier rides on the shaft; its roller behind the rack keeps the teeth together.
      const carrier = group(g, x, d.y, d.z);
      carrier.rotation.x = d.a;
      for (const s of [-1, 1]) part(carrier, cheek(link(0, 0.031, 0.047, 0.02), 0.004, 0.001), look.galv, s * 0.0125);
      part(carrier, cylX(0.0115, 0.02, 18), look.dark, 0, 0, 0.0467);
      scatter(carrier, boltHead(0.004), look.steel, [-1, 1].map((s) => ({ at: v3(s * 0.0145, 0, 0.0467), up: s > 0 ? X : back(X) })));
    }
    part(shaft, cylX(0.0195, 0.07, 22), look.steel, motorX - 0.1);
    scatter(shaft, boltHead(0.0035), look.steel, [-0.12, -0.08].flatMap((x) => [1, -1].map((s) => ({ at: v3(motorX + x, s * 0.019, 0), up: s > 0 ? Y : back(Y) }))));
  } else {
    /* The same sash, rails only; its panes and the bars between them are one clear sheet, shown from above and from below. */
    bar(sash, look, L, 0.031, 0.045, 0, 0.001, 0.0325, 0.86);
    bar(sash, look, L, 0.045, 0.05, 0, -0.008, D - 0.02, 0.86);
    for (const s of [-1, 1]) bar(sash, look, 0.034, 0.031, D - 0.1, s * (L / 2 - 0.017), 0.001, D / 2, 0.86);
    const u: [number, number] = [0, bays], [a, b, c, e] = ([[-1, D - 0.045], [1, D - 0.045], [1, 0.055], [-1, 0.055]] as const).map(([k, z]) => v3(k * (L / 2 - 0.03), 0.004, z));
    const both = (row: number, y: number): Pane[] => { const lift = (v: T.Vector3) => v.clone().setY(y); return [{ at: [lift(a), lift(b), lift(c), lift(e)], u, row, a: 0.5 }, { at: [lift(b), lift(a), lift(e), lift(c)], u: [bays, 0], row, a: 0.5 }]; };
    const pane = live(part(sash, panesOf([...both(CLEAR.glass, 0.006), ...both(CLEAR.wall, 0.002)]), look.pane));
    pane.renderOrder = 2;
    // Lying in the roof it is as clear as the rest of it, for beds are under it; raised, it catches the sky.
    const tint = pane.geometry.getAttribute("color");
    shine = (k) => { for (let i = 8; i < 16; i++) tint.setW(i, 0.05 + 0.6 * k); tint.needsUpdate = true; };
    for (const x of racks) { const o = part(sash, dyed(section(rackOutline(d.r, first, last, false), 0.02), 0.9), look.galv, x); o.castShadow = false; bar(g, look, 0.05, 0.08, 0.08, x, d.y, d.z, CAST); }
    // A round shaft looks the same however it is turned: here it stands still, hung from two slim rafters that frame the opening.
    bar(g, look, L, 0.027, 0.027, 0, d.y, d.z);
    const frame = group(g);
    frame.rotation.x = slope;
    for (const s of [-1, 1]) { bar(frame, look, 0.035, 0.05, D, s * (L / 2 - 0.02), -0.075, D / 2); bar(frame, look, 0.03, 0.1, 0.04, s * (L / 2 - 0.02), -0.14, (d.r - PINION) * Math.cos(d.lag)); }
  }
  gearMotor(group(g, motorX, d.y, d.z), look, near);

  // A gap of the pinion faces a tooth of the rack, at every level.
  const tooth = ((d.lag - first) * d.r) / ((Math.PI * 2 * PINION) / TEETH) - 0.5, home = d.a + ((0.5 - (tooth - Math.floor(tooth))) * Math.PI * 2) / TEETH;
  const reach = new T.Box3();
  let was = -1;
  const set = (k: number) => {
    if (k === was) return;
    was = k;
    const a = slope - k * OPEN, y = -Math.sin(a) * D, z = Math.cos(a) * D;
    sash.rotation.x = a;
    shaft.rotation.x = home - (k * OPEN * d.r) / PINION;
    shine?.(k);
    reach.min.set(-L / 2, Math.min(0, y) - 0.06, -0.03);
    reach.max.set(L / 2, Math.max(0, y) + 0.06, z + 0.06);
  };
  set(0);
  if (!near) fuse(g);
  return { group: g, set, reach };
}

/* ------------------------------------------------------------ side vent */

/** The sill's height over the ground outside: the guide pole of the motor stands that much lower. */
export const SILL = 0.3;
/** Insect screen: dark threads 1.5 mm apart; from a few steps away only the grey of it is seen. One copy is 24 mm. */
const threads = () => drawn("vent-threads", 128, 128, (g, rand) => {
  g.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 16; i++) for (const flat of [true, false]) { g.fillStyle = `rgba(255,255,255,${0.62 + rand() * 0.25})`; if (flat) g.fillRect(0, i * 8, 128, 2); else g.fillRect(i * 8, 0, 2, 128); }
});
/** A roll-up side. The wall is the plane z = 0, outdoors is -z; the sill is y = 0 and the opening is centred on x. The film winds up from the sill onto a tube. */
export function sideVent(o: { width: number; height: number; detail: Detail }, look = o.detail === "near" ? looks() : farLooks()): Opening {
  const near = o.detail === "near", { width: W, height: H } = o, g = new T.Group(), wide = W + 0.12, front = -0.041, endX = -(W / 2 + 0.21), railY = H + 0.03, strapZ = front - 0.062;
  const turnsOf = (y: number) => Math.sqrt(0.0168 ** 2 + (0.00072 * y) / Math.PI), axis = front - turnsOf(H), poleZ = -0.185, poleTop = H + 0.26, x0 = endX + 0.03, x1 = wide / 2 + 0.03;
  const roll = live(group(g)), ride = near ? live(group(g, endX, 0, 0)) : group(roll, endX, 0, 0), reach = new T.Box3();
  /** Where the tube is and how thick it has grown, and what is pressed there: what is left of the film, never less than a hand's height of it. */
  const at = (k: number) => {
    const full = turnsOf(H), low = turnsOf(0) + 0.005, y = low + (H - full - 0.004 - low) * k, r = turnsOf(y - low);
    roll.position.set(0, y, axis);
    reach.min.set(-wide / 2, Math.min(y - r, H - 0.4), -0.12);
    reach.max.set(wide / 2, H + 0.06, 0.05);
    return { y, r, low };
  };
  let was = -1;

  if (!near) {
    /* From across the yard: a flat film that is drawn up, the roll and its motor in one, a pole, the rail and the straps. */
    const film = live(part(g, panesOf([1, -1].map((s) => ({ at: [v3((-s * wide) / 2, -1, 0), v3((s * wide) / 2, -1, 0), v3((s * wide) / 2, 0, 0), v3((-s * wide) / 2, 0, 0)], u: [0, W], row: CLEAR.film, a: 1 }) as Pane)), look.film, 0, railY, front));
    film.renderOrder = -0.4;
    bar(roll, look, x1 - x0, 0.03, 0.03, (x0 + x1) / 2, 0, 0);
    bar(roll, look, wide, 0.05, 0.05, 0, 0, 0, BOX);
    bar(ride, look, 0.07, 0.13, 0.094, 0, 0.008, -0.012, CAST);
    bar(ride, look, 0.07, 0.1, 0.07, 0, 0.123, -0.012, BOX);
    bar(ride, look, 0.046, 0.1, 0.12, 0, 0, -0.11);
    bar(g, look, wide + 0.06, 0.034, 0.014, 0, railY, -0.032);
    bar(g, look, 0.032, poleTop + SILL, 0.032, endX, (poleTop - SILL) / 2, poleZ);
    for (const x of evenly(4, W)) bar(g, look, 0.014, H + 0.1, 0.004, x, H / 2, strapZ, BLACK);
    const set = (k: number) => { if (k === was) return; was = k; film.scale.y = railY - at(k).y; };
    set(0);
    fuse(g);
    // The insect screen in the opening is a grey veil from here, whichever side it is seen from.
    const veil = [1, -1].map((s): Pane => ({ at: [v3((-s * W) / 2, 0, 0.028), v3((s * W) / 2, 0, 0.028), v3((s * W) / 2, H, 0.028), v3((-s * W) / 2, H, 0.028)], u: [0, 1], row: CLEAR.film, a: 0.62, tone: 0.3 }));
    return { group: g, set, reach, panes: veil };
  }

  const wound = M.plastic("#eef1ef", { map: creases(), roughness: 0.32 }), net = M.plastic("#3b4346", { map: threads(), transparent: true, opacity: 0.95, side: T.DoubleSide, forceSinglePass: true, depthWrite: false, roughness: 0.9 });
  /* Insect screen on the inside of the posts, held along its top and foot. */
  const mesh = new T.PlaneGeometry(W + 0.05, H + 0.02), uv = mesh.getAttribute("uv") as T.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * W) / 0.024, (uv.getY(i) * H) / 0.024);
  part(g, mesh, net, 0, H / 2, 0.028);
  for (const y of [0.004, H - 0.004]) part(g, rbox(W + 0.05, 0.026, 0.006, 0.002, 1), look.alu, 0, y, 0.032);

  /* Head rail: an open channel in which a zigzag spring wire holds the film. */
  part(g, section([[-0.025, -0.017], [-0.025, 0.017], [-0.039, 0.017], [-0.039, 0.009], [-0.037, 0.009], [-0.037, 0.015], [-0.027, 0.015], [-0.027, -0.015], [-0.037, -0.015], [-0.037, -0.009], [-0.039, -0.009], [-0.039, -0.017]], wide + 0.06), look.alu, 0, railY);
  const wire = new T.CurvePath<T.Vector3>(), n = Math.round(wide / 0.022), zig = (i: number) => v3(-wide / 2 + (i * wide) / n, railY + (i % 2 ? 0.0125 : -0.0125), -0.0355);
  for (let i = 0; i < n; i++) wire.add(new T.LineCurve3(zig(i), zig(i + 1)));
  part(g, pipe(wire, 0.0013, 5), look.steel);

  /* Straps outside the roll keep the film on the wall in the wind. */
  for (const x of evenly(Math.max(2, Math.round(W / 0.6)), W)) {
    part(g, box(0.012, H + 0.1, 0.0012), look.dark, x, H / 2, strapZ);
    // From a tongue screwed on top of the head rail down to an angle on the base rail.
    for (const y of [H + 0.049, -0.048]) part(g, rbox(0.026, 0.004, -0.0255 - strapZ + 0.01, 0.0015, 1), look.galv, x, y, (strapZ - 0.0355) / 2);
    part(g, rbox(0.026, 0.036, 0.004, 0.0015, 1), look.galv, x, -0.032, -0.0275);
    scatter(g, boltHead(0.003), look.steel, [{ at: v3(x, H + 0.051, -0.033) }, { at: v3(x, -0.028, -0.0295), up: back(Z) }]);
    // The buckle the strap is drawn tight with.
    part(g, rbox(0.022, 0.03, 0.007, 0.002, 1), look.steel, x, 0.14, strapZ);
  }

  /* Film and the tube it winds onto, loosely: a little fatter here and there. */
  const nu = 56, nv = 34, film = sheet(g, look.film, nu, nv), coat = live(part(roll, new T.CylinderGeometry(1, 1, wide, 28, 40, true).rotateZ(Math.PI / 2), wound));
  const p = coat.geometry.getAttribute("position"), fat = (x: number) => 1 + 0.022 * Math.sin(x * 11 + 1) + 0.018 * Math.sin(x * 27) + 0.012 * Math.sin(x * 61 + 2);
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), p.getY(i) * fat(p.getX(i)), p.getZ(i) * fat(p.getX(i) + p.getY(i) * 0.03));
  coat.geometry.computeVertexNormals();
  part(roll, cylX(0.0145, x1 - x0, 20), look.galv, (x0 + x1) / 2);
  part(roll, cylX(0.0152, 0.006, 20), look.box, x1);
  // Clips press the film's foot onto the tube; the first turns cover them.
  for (const x of evenly(4, wide)) part(roll, cylX(0.0192, 0.045, 20), look.box, x);
  part(roll, cylX(0.0205, 0.06, 22), look.galv, endX + 0.075);
  scatter(roll, boltHead(0.0035), look.galv, [0.06, 0.09].map((x) => ({ at: v3(endX + x, 0.02, 0) })));

  /* The motor at the end of the tube climbs a pole beside the opening and winds itself up with the film. */
  part(g, cyl(0.0159, poleTop + SILL, 20), look.galv, endX, (poleTop - SILL) / 2, poleZ);
  part(g, turned([[0, 0], [0.0185, 0], [0.0185, 0.018], [0.014, 0.024], [0, 0.024]], 20), look.dark, endX, poleTop - 0.012, poleZ);
  part(ride, rbox(0.066, 0.13, 0.094, 0.013, 2), look.cast, 0, 0.008, -0.012);
  part(ride, cylX(0.034, 0.078, 26), look.cast);
  part(ride, box(0.002, 0.11, 0.074), look.dark, -0.033, 0.008, -0.012);
  part(ride, rbox(0.012, 0.114, 0.078, 0.005, 2), look.cast, -0.0395, 0.008, -0.012);
  scatter(ride, boltHead(0.003), look.steel, [-1, 1].flatMap((y) => [-1, 1].map((z) => ({ at: v3(-0.0455, 0.008 + y * 0.047, -0.012 + z * 0.029), up: back(X) }))));
  // The motor stands on the gear case, under a rain cap.
  part(ride, turned([[0, 0], [0.04, 0], [0.04, 0.012], [0.0335, 0.014], [0.0335, 0.078], [0.0365, 0.08], [0.0365, 0.096], [0.03, 0.103], [0, 0.104]], 28), look.box, 0, 0.073, -0.012);
  part(ride, turned([[0.0342, 0], [0.0342, 0.008]], 28), look.dark, 0, 0.142, -0.012);
  // Two cheeks and four nylon rollers hold it to the pole.
  for (const s of [-1, 1]) part(ride, cheek([[-0.056, 0.05], [-0.056, -0.05], [-0.15, -0.066], [-0.158, -0.058], [-0.158, 0.058], [-0.15, 0.066]], 0.004), look.galv, s * 0.021);
  part(ride, rbox(0.046, 0.096, 0.005, 0.0015, 1), look.galv, 0, 0, -0.0605);
  for (const y of [-0.042, 0.042]) for (const s of [-1, 1]) part(ride, cylX(0.0125, 0.034, 18), look.dark, 0, y, poleZ - axis + s * 0.0286);
  // Its cord comes in through a gland on the outer side.
  part(ride, cylX(0.0088, 0.024, 14), look.dark, -0.056, -0.012, -0.012);
  part(ride, cylX(0.0115, 0.008, 6), look.dark, -0.049, -0.012, -0.012);

  const cord = sheet(g, look.dark, 64, 8), out = new T.Vector3(), way = new T.Vector3(), side = new T.Vector3(), up = new T.Vector3();
  const set = (k: number) => {
    if (k === was) return;
    was = k;
    const { y, r, low } = at(k), top = H + 0.012;
    film.lay((i, j, p, t) => {
      const x = (i / nu - 0.5) * wide, v = j / nv;
      t.set(x / FILM_TILE, 0);
      // The first strip lies in the rail; below it the film hangs free, taut again where it meets the roll.
      if (!j) { p.set(x, railY, -0.033); t.y = railY / FILM_TILE; return; }
      const h = top + (y - top) * ((v - 1 / nv) / (1 - 1 / nv)), free = Math.min(1, (top - h) / 0.09) * Math.min(1, Math.max(0, h - y) / 0.07);
      // Its folds stay where they are while the foot of it winds up.
      t.y = h / FILM_TILE;
      // Broad waves, slanting pulls from the ends, and the small gathers under the spring wire.
      p.set(x, h, front + ((axis + r - front) * (top - h)) / (top - y) + free * (0.005 * Math.sin(x * 8.3 + 1.6 * Math.sin(h * 2.6)) + 0.003 * Math.sin(x * 21 + h * 5) + 0.0032 * Math.sin((x * 0.7 + h) * 13) + 0.0014 * Math.sin(x * 47 - h * 9) + 0.0022 * Math.exp((h - top) / 0.16) * Math.sin(x * 62)));
    });
    roll.rotation.x = (y - low) / ((r + 0.0168) / 2);
    coat.scale.set(1, r, r);
    ride.position.set(endX, y, axis);
    // The cord keeps its length: from the top of the pole straight down, round a loop that hangs half as low as the motor has climbed, and up beside it, well clear of the first leg, into its gland.
    const foot = y - 0.2 - (y - low) / 2, z = axis - 0.012, hang = new T.CatmullRomCurve3([v3(endX - 0.02, poleTop - 0.05, poleZ), v3(endX - 0.034, poleTop - 0.14, poleZ - 0.006), v3(endX - 0.034, foot + 0.13, poleZ - 0.02), v3(endX - 0.056, foot + 0.035, poleZ - 0.005), v3(endX - 0.115, foot, poleZ + 0.05), v3(endX - 0.175, foot + 0.045, z - 0.035), v3(endX - 0.186, y - 0.078, z - 0.004), v3(endX - 0.128, y - 0.016, z), v3(endX - 0.066, y - 0.012, z)], false, "centripetal");
    cord.lay((i, j, p) => {
      hang.getPoint(i / 64, out); hang.getTangent(i / 64, way); side.crossVectors(way, Math.abs(way.z) > 0.9 ? X : Z).normalize(); up.crossVectors(side, way);
      const a = (j / 8) * Math.PI * 2;
      p.copy(out).addScaledVector(side, Math.cos(a) * 0.0042).addScaledVector(up, Math.sin(a) * 0.0042);
    });
  };
  set(0);
  return { group: g, set, reach };
}

/* ------------------------------------------------------------ shade screen */

/** The wires that carry the cloth, across its depth. */
export const wiresOf = (depth: number) => { const n = Math.max(3, Math.round(depth / 0.3) + 1); return Array.from({ length: n }, (_, i) => (i / (n - 1) - 0.5) * (depth - 0.08)); };
/** Where the pull cables run and the shaft lies over the cloth: above the truss's lower chord, which is over y = 0.035. */
export const HAUL = { y: 0.128, drum: 0.029, chord: 0.06 };
/** Woven screen: strips of aluminised film and clear film side by side, tied by fine yarns, with a hem along both edges. One copy is 64 mm of travel and the whole depth. */
const weave = () => drawn("shade-weave", 128, 512, (g, rand) => {
  g.clearRect(0, 0, 128, 512);
  for (let i = 0; i < 8; i++) {
    const v = 118 + rand() * 62;
    g.fillStyle = `rgba(${v},${v + 2},${v + 4},0.94)`; g.fillRect(i * 16, 0, 9, 512);
    g.fillStyle = "rgba(205,214,217,0.28)"; g.fillRect(i * 16 + 9, 0, 7, 512);
  }
  g.fillStyle = "rgba(228,232,233,0.5)"; for (let y = 0; y < 512; y += 8) g.fillRect(0, y, 128, 1);
  g.fillStyle = "rgba(240,243,243,0.95)"; for (const y of [0, 503]) g.fillRect(0, y, 128, 9);
});
/** What the gathered cloth takes of its span: a folded screen is a bundle a hand or two wide. */
const PACK = 0.055;
/**
 * A flat shade screen under the trusses, spreading from x = 0 toward +x over
 * `span`, centred on z over `depth`. The cloth is in the plane y = 0. In a house
 * every bay has a cloth of its own, parked against its truss, and one drive
 * draws them all: `bays` are the places along x where they start.
 */
export function shadeScreen(o: { span: number; depth: number; detail: Detail; bays?: number[] }, look = o.detail === "near" ? looks() : farLooks()): Opening {
  const near = o.detail === "near", { span, depth: D, bays = [0] } = o, g = new T.Group(), reach = new T.Box3(), packed = span * PACK + 0.03;
  const lead = live(group(g)), held = (x: number, deep: number) => { reach.min.set(-0.05, -deep, -D / 2); reach.max.set(Math.max(x, 0.25) + 0.08, 0.06, D / 2); };
  let was = -1;

  if (!near) {
    /* From across the yard: a leading profile for each cloth, one shaft at the end of the last bay, and cloths whose folds draw out as they spread. */
    const end = bays[bays.length - 1] + span, FOLDS = 6, HANG = 0.09, cols = FOLDS * 2 + 2, nu = bays.length * cols - 1, hung = sheet(g, look.film, nu, 1, cols);
    for (const x of bays) bar(lead, look, 0.026, 0.028, D, x, -0.016, 0);
    bar(g, look, 0.03, 0.03, D, end - 0.03, HAUL.y, 0);
    const motor = group(g, end - 0.03, HAUL.y, 0);
    motor.rotation.y = Math.PI / 2;
    gearMotor(motor, look, false);
    const tint = new Float32Array((nu + 1) * 2 * 4);
    for (let i = 0; i <= nu; i++) for (let j = 0; j < 2; j++) tint.set([0.3, 0.32, 0.34, 0.7], (i * 2 + j) * 4);
    hung.mesh.geometry.setAttribute("color", new T.BufferAttribute(tint, 4));
    hung.mesh.renderOrder = 0.5;
    const set = (k: number) => {
      if (k === was) return;
      was = k;
      const x = packed + (span - 0.05 - packed) * k, w = packed * (1 - 0.75 * k) - 0.02;
      hung.lay((i, j, p, t) => {
        const c = i % cols, from = bays[Math.floor(i / cols)];
        t.set(0.5, CLEAR.film);
        p.set(from + (c === cols - 1 ? x : (w * c) / (cols - 2)), c % 2 && c < cols - 1 ? -HANG * (1 - 0.5 * k) : -0.012, (j - 0.5) * D);
      });
      lead.position.x = x;
      held(x, 0.12);
    };
    set(0);
    fuse(g);
    return { group: g, set, reach };
  }

  const cloth = M.film({ color: "#ffffff", map: weave(), opacity: 1, metalness: 0.55, roughness: 0.38, forceSinglePass: true });
  /* Polyester wires carry the cloth; steel cables run over them from the drums to the pulleys and back. */
  const wires = wiresOf(D), cables = [-0.31, 0.31].map((k) => k * D), shaftX = span + 0.128;
  for (const z of wires) part(g, new T.CylinderGeometry(0.0014, 0.0014, span + 0.08, 6, 1, true).rotateZ(Math.PI / 2), look.dark, span / 2 - 0.0075, 0.003, z);
  for (const z of cables) for (const s of [-1, 1]) part(g, new T.CylinderGeometry(0.0016, 0.0016, shaftX + 0.045, 6, 1, true).rotateZ(Math.PI / 2), look.steel, (shaftX - 0.045) / 2, HAUL.y + s * (HAUL.drum + 0.0012), z);

  /* Shaft with a drum for each cable, and the gear motor that turns it. */
  const shaft = live(group(g, shaftX, HAUL.y, 0)), long = D + 0.06;
  part(shaft, cylZ(0.0135, long, 20), look.galv);
  for (const z of cables) {
    // Grooved for the cable, with a rim at both ends.
    const grooves = Array.from({ length: 9 }, (_, i) => [HAUL.drum - (i % 2 ? 0.002 : 0), -0.02 + i * 0.005] as [number, number]);
    part(shaft, turned([[0.0135, -0.03], [0.036, -0.03], [0.036, -0.026], [HAUL.drum, -0.024], ...grooves, [HAUL.drum, 0.024], [0.036, 0.026], [0.036, 0.03], [0.0135, 0.03]], 28).rotateX(Math.PI / 2), look.cast, 0, 0, z);
    part(shaft, cylZ(0.021, 0.02, 18), look.steel, 0, 0, z + 0.04);
    scatter(shaft, boltHead(0.003), look.steel, [{ at: v3(0, 0.0205, z + 0.04) }]);
    // The cable turns back over a pulley on the chord at the parked end.
    const px = -0.045, pulley = turned([[0.006, -0.009], [0.034, -0.009], [0.034, -0.0065], [HAUL.drum, -0.002], [HAUL.drum, 0.002], [0.034, 0.0065], [0.034, 0.009], [0.006, 0.009]], 28).rotateX(Math.PI / 2);
    part(g, pulley, look.box, px, HAUL.y, z);
    part(g, cylZ(0.0065, 0.034, 14), look.steel, px, HAUL.y, z);
    part(g, new T.TorusGeometry(HAUL.drum + 0.0012, 0.0016, 6, 16, Math.PI).rotateZ(Math.PI / 2), look.steel, px, HAUL.y, z);
    for (const s of [-1, 1]) part(g, rbox(0.03, 0.062, 0.003, 0.001, 1), look.galv, px, HAUL.y - 0.013, z + s * 0.013);
  }
  const motor = group(g, shaftX, HAUL.y, D * 0.31 + 0.13);
  motor.rotation.y = -Math.PI / 2;
  gearMotor(motor, look, true);

  /* The other edge of the cloth is clamped at x = 0. */
  part(g, rbox(0.016, 0.036, D, 0.003, 1), look.alu, -0.009, -0.014);

  /* Leading profile under the wires, with an arm up to each cable. */
  part(lead, section([[-0.02, -0.007], [-0.017, -0.004], [-0.006, -0.004], [-0.006, -0.009], [0.006, -0.009], [0.006, -0.004], [0.017, -0.004], [0.02, -0.007], [0.02, -0.018], [0.0175, -0.02], [0.0175, -0.024], [0.02, -0.026], [0.02, -0.041], [0.017, -0.044], [-0.017, -0.044], [-0.02, -0.041], [-0.02, -0.026], [-0.0175, -0.024], [-0.0175, -0.02], [-0.02, -0.018]], D).rotateY(Math.PI / 2), look.alu);
  for (const s of [-1, 1]) part(lead, rbox(0.044, 0.044, 0.012, 0.004, 1), look.dark, 0, -0.024, s * (D / 2 + 0.004));
  for (const z of cables) {
    const top = HAUL.y - HAUL.drum - 0.0012;
    part(lead, rbox(0.026, top + 0.018, 0.004, 0.0015, 1), look.galv, 0, (top + 0.006) / 2, z + 0.0045);
    part(lead, rbox(0.026, 0.004, 0.034, 0.0015, 1), look.galv, 0, -0.0025, z + 0.018);
    part(lead, rbox(0.03, 0.02, 0.013, 0.003, 1), look.steel, 0, top, z - 0.002);
    scatter(lead, boltHead(0.003), look.steel, [{ at: v3(-0.007, top + 0.0095, z - 0.002) }, { at: v3(0.007, top + 0.0095, z - 0.002) }, { at: v3(0, -0.001, z + 0.024) }]);
  }

  /*
   * The cloth keeps its length. It hangs from the wires in folds of `fold`; each
   * point leans by the angle of its fold, steep in the pack and nearly flat past
   * `edge`, and the edge is found that puts the last point on the profile.
   */
  const S = (span - 0.04) * 1.008, folds = 2 * Math.round(S / 0.125 / 2), fold = S / folds, per = 12, nu = folds * per, nv = 12, ds = S / nu, blend = 0.32, sharp = 7;
  const xs = new Float32Array(nu + 1), ys = new Float32Array(nu + 1), wave = Array.from({ length: nu }, (_, i) => Math.tanh(sharp * Math.sin(((i + 0.5) / per) * Math.PI)) / Math.tanh(sharp));
  // As steep as brings the whole cloth, folded, down to the width of its bundle.
  let steep = 1.5;
  const lean = (s: number, edge: number) => 0.045 + (steep - 0.045) * (1 - T.MathUtils.smoothstep(s, edge - blend, edge)), run = (edge: number) => { let x = 0; for (let i = 0; i < nu; i++) x += Math.cos(lean((i + 0.5) * ds, edge) * wave[i]) * ds; return x; };
  while (steep < 1.56 && run(S + blend) > packed) steep += 0.005;
  const shut = run(S + blend), hung = sheet(g, cloth, nu, nv);
  hung.mesh.receiveShadow = true;
  // Hooks at the top of every second fold slide along the wires.
  const hooks = new T.InstancedMesh(box(0.004, 0.014, 0.003), look.box, (folds / 2) * wires.length), spot = new T.Matrix4();
  g.add(hooks);
  const set = (k: number) => {
    if (k === was) return;
    was = k;
    const goal = shut + (span - 0.04 - shut) * k;
    let a = -blend, b = S + blend;
    for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (run(m) > goal) a = m; else b = m; }
    xs[0] = ys[0] = 0;
    for (let i = 0; i < nu; i++) { const t = lean((i + 0.5) * ds, b) * wave[i]; xs[i + 1] = xs[i] + Math.cos(t) * ds; ys[i + 1] = ys[i] - Math.sin(t) * ds; }
    // A fold half drawn out is longer on one side: its two tops go back up to the wire.
    for (let f = 0; f < folds; f += 2) { const i0 = f * per, i1 = i0 + 2 * per, y0 = ys[i0], y1 = ys[i1]; for (let i = i0; i < i1; i++) ys[i] -= y0 + ((y1 - y0) * (i - i0)) / (2 * per); if (f === folds - 2) ys[i1] = 0; }
    hung.lay((i, j, p, t) => {
      t.x = (i * ds) / 0.064;
      const z = (j / nv - 0.5) * (D - 0.02), deep = -ys[i] / fold, n = Math.floor(i / per / 2);
      p.set(xs[i] + deep * fold * 0.05 * Math.sin(z * 6 + n * 2.1), -0.012 + ys[i] * (0.93 + 0.07 * Math.sin(z * 4.3 + n * 1.7)), z);
    });
    lead.position.x = xs[nu] + 0.0205;
    shaft.rotation.z = -((goal - shut) / HAUL.drum);
    for (let f = 0, n = 0; f < folds; f += 2) for (const z of wires) hooks.setMatrixAt(n++, spot.makeTranslation(xs[f * per], -0.0035, z));
    hooks.instanceMatrix.needsUpdate = true;
    hooks.computeBoundingBox();
    hooks.computeBoundingSphere();
    held(xs[nu], fold);
  };
  set(0);
  return { group: g, set, reach };
}
