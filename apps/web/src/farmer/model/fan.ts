import * as T from "three";
import type { Build, Tick } from "./cues";
import { lampOn } from "./cues";
import { cut, farZinc, onOneCard, rough } from "./far";
import { box, cyl, cylX, cylZ, drawn, fuse, fx, group, join, live, M, metric, part, photo, pipe, plateOf, profile, rbox, route, scatter, sign, turned, v3 } from "./kit";
import { FAN_UP, LARGER } from "./places";

/**
 * A greenhouse wall exhaust fan, 1.1 m square and 0.4 m deep: six pressed
 * stainless blades turned by a belt, a wire guard on the side of the crop (+z)
 * and gravity louvres outdoors (-z). The air goes from +z to -z. It lifts the
 * louvres; when it stops they fall shut, which is how one tells from afar.
 */
const SIZE = 1.1, HALF = SIZE / 2, DEEP = 0.4, THROAT = 0.505, TIP = 0.488;
/** Where the parts stand from the crop side to the outdoors. */
const FRONT = DEEP / 2, INLET = 0.03, IMPELLER = -0.018, BELT = 0.128, WALL = -0.025, HINGE = -0.186;
const SLATS = 7, PITCH = 0.147, CHORD = 0.156;
/** How high the kerb and the sill hold it on the bench. */
const LIFT = 0.227;
/** How far below its own foot the floor lies in the house, in its own metres. */
const HOUSE_FOOT = FAN_UP / LARGER;
/** The hole in the end wall of the house, and the outdoor faces of its sheet, of the frame round the hole and of the rail above, as they lie from the middle of the fan. */
const HOUSE_WALL = { hole: 0.592, sheet: 0.0185, frame: -0.0037, rail: 0.0222, railY: 0.82 };
/** The way bolt heads and lamps on the front point, and the middle of the motor's pulley. */
const FACE = v3(0, 0, 1), SMALL = v3(-0.428, -0.428, BELT);

/** A sheet pressed to shape: `at` gives its middle for u and v from 0 to 1. Both faces and the cut edge are made. */
function pressed(at: (u: number, v: number, out: T.Vector3) => T.Vector3, nu: number, nv: number, thick: number): T.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], p = v3(0, 0, 0), a = v3(0, 0, 0), b = v3(0, 0, 0), n = v3(0, 0, 0), e = 1e-3, row = nu + 1, face = row * (nv + 1);
  const skin: [T.Vector3, T.Vector3][] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    at(Math.min(1, u + e), v, a).sub(at(Math.max(0, u - e), v, p)); at(u, Math.min(1, v + e), b).sub(at(u, Math.max(0, v - e), p));
    n.crossVectors(a, b).normalize().multiplyScalar(thick / 2); at(u, v, p);
    skin.push([p.clone().add(n), p.clone().sub(n)]);
  }
  for (const side of [0, 1]) for (const s of skin) pos.push(...s[side].toArray());
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * row + i; idx.push(k, k + 1, k + row, k + 1, k + row + 1, k + row, face + k, face + k + row, face + k + 1, face + k + 1, face + k + row, face + k + row + 1); }
  // The edge has corners of its own, or its shading would run over onto the faces.
  const rim: number[] = [];
  for (let i = 0; i < nu; i++) rim.push(i); for (let j = 0; j < nv; j++) rim.push(j * row + nu); for (let i = nu; i > 0; i--) rim.push(nv * row + i); for (let j = nv; j > 0; j--) rim.push(j * row);
  const base = pos.length / 3;
  rim.forEach((k) => pos.push(...skin[k][0].toArray(), ...skin[k][1].toArray()));
  rim.forEach((_, i) => { const k = base + i * 2, m = base + ((i + 1) % rim.length) * 2; idx.push(k, k + 1, m, m, k + 1, m + 1); });
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
/** One blade, standing up from the hub. Seen from the crop side the wheel turns clockwise, so the edge toward +x leads and lies nearer to the viewer. */
const blade = (nu: number, nv: number) => pressed((u, v, out) => {
  const c = u * 2 - 1, corner = Math.max(0, (Math.abs(c) - 0.62) / 0.38) ** 2, r = 0.088 + (TIP - 0.088 - corner * (c > 0 ? 0.075 : 0.03)) * v;
  const k = (r - 0.088) / (TIP - 0.088), wide = 0.105 + 0.155 * T.MathUtils.smoothstep(k, 0, 0.55), tilt = T.MathUtils.lerp(0.66, 0.33, k);
  const along = (c * wide) / 2, bead = 0.0045 * Math.exp(-(((c - 0.06) / 0.13) ** 2)) * T.MathUtils.smoothstep(v, 0.1, 0.24) * (1 - T.MathUtils.smoothstep(v, 0.78, 0.92));
  const turn = (along * Math.cos(tilt) + 0.02 * k) / r;
  return out.set(Math.sin(turn) * r, Math.cos(turn) * r, along * Math.sin(tilt) + 0.055 * wide * (1 - c * c) + bead);
}, nu, nv, 0.0022);
/** A square with rounded corners (or sharp ones, r = 0), open in the middle: rims, frames, the shell. */
function frameOf(outer: number, inner: number, r: number): T.Shape {
  const square = <P extends T.Path>(path: P, h: number, r: number): P => { if (!r) { path.moveTo(-h, -h); path.lineTo(h, -h); path.lineTo(h, h); path.lineTo(-h, h); path.closePath(); return path; } path.moveTo(-h + r, -h); path.lineTo(h - r, -h); path.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false); path.lineTo(h, h - r); path.absarc(h - r, h - r, r, 0, Math.PI / 2, false); path.lineTo(-h + r, h); path.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false); path.lineTo(-h, -h + r); path.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5, false); return path; };
  const s = square(new T.Shape(), outer / 2, r); s.holes.push(square(new T.Path(), inner / 2, r && Math.max(0.001, r - (outer - inner) / 2)));
  return s;
}
const disc = (r: number, holes: { x: number; y: number; r: number }[] = []) => { const s = new T.Shape().absarc(0, 0, r, 0, Math.PI * 2, false); holes.forEach((h) => s.holes.push(new T.Path().absarc(h.x, h.y, h.r, 0, Math.PI * 2, true))); return s; };
/** A hexagon head on its washer with nothing made of what no one sees: there are a hundred of them. Stands on y = 0. */
const head = (r: number) => join([new T.CylinderGeometry(r * 2.1, r * 2.1, r * 0.4, 12, 1, true).translate(0, r * 0.2, 0), new T.CircleGeometry(r * 2.1, 12).rotateX(-Math.PI / 2).translate(0, r * 0.4, 0), new T.CylinderGeometry(r * 1.55, r * 1.65, r * 1.15, 6, 1, true).translate(0, r * 0.95, 0), new T.CircleGeometry(r * 1.55, 6, Math.PI / 6).rotateX(-Math.PI / 2).translate(0, r * 1.525, 0)]);
/** Printed plates without words: a bolt of lightning for the switch box (left half), the way the air goes (right half). */
const marks = () => drawn("fan-marks", 256, 128, (g) => {
  g.fillStyle = "#f3f4f2"; g.fillRect(0, 0, 256, 128); g.fillStyle = "#24292b"; g.strokeStyle = "#24292b"; g.lineJoin = "round";
  g.lineWidth = 7; g.beginPath(); g.moveTo(64, 16); g.lineTo(116, 108); g.lineTo(12, 108); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(70, 36); g.lineTo(48, 74); g.lineTo(62, 74); g.lineTo(54, 100); g.lineTo(80, 64); g.lineTo(66, 64); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(144, 50); g.lineTo(196, 50); g.lineTo(196, 28); g.lineTo(240, 64); g.lineTo(196, 100); g.lineTo(196, 78); g.lineTo(144, 78); g.closePath(); g.fill();
}, { repeat: false });
const mark = (w: number, h: number, half: 0 | 1) => { const geo = new T.PlaneGeometry(w, h), uv = geo.getAttribute("uv") as T.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + half) / 2); return geo; };

export const buildFan: Build = ({ palette, place, label }) => {
  // On the bench it hangs in a piece of wall of its own. In the house the wall is there, and what a few dozen pixels cannot show is left out.
  const root = new T.Group(), near = place === "bench", lift = near ? LIFT : 0, unit = group(root, 0, lift + HALF, 0), edge = near ? 0.01 : 0, turn = Math.PI / 2;
  const galv = near ? M.galv({ color: "#d9dfe1", metalness: 0.5, roughness: 0.44 }) : farZinc(), dull = near ? M.galv({ color: "#a4acaf", metalness: 0.6, roughness: 0.5 }) : M.plastic("#8f989b"), steel = M.stainless({ color: "#cdd5d9" }), alu = M.alu(), rubber = M.rubber(), motor = M.cast("#5f7686"), shell = M.paint("#dcdedb"), dark = M.plastic("#2b3032"), printed = M.plastic("#ffffff", { map: marks() });
  const bolt = head(0.004), screws = (list: [number, number, number][], up: T.Vector3, parent: T.Object3D = unit) => { if (near) scatter(parent, bolt, steel, list.map(([x, y, z]) => ({ at: v3(x, y, z), up }))); };
  /** Turned about z: as made, or with few sides. */
  const round = (points: [number, number][], seg: number, far: number, by?: number) => (near ? turned(points, seg) : rough(points, far, by)).rotateX(turn);

  /* ------------------------------------------------ the box */
  part(unit, plateOf(frameOf(SIZE, SIZE - 0.006, edge), DEEP - 0.006), galv);
  // Folded rims front and back, with the bead that stiffens each side between them.
  for (const s of [-1, 1]) part(unit, plateOf(frameOf(SIZE - 0.0016, SIZE - 0.076, edge), 0.003, near ? 0.0008 : 0), galv, 0, 0, s * (DEEP / 2 - 0.0015));
  if (near) part(unit, plateOf(frameOf(SIZE - 0.07, SIZE - 0.076, 0.004), 0.016), galv, 0, 0, FRONT - 0.011);
  // The fourth side stands on the sill and stays flat.
  for (let i = 0; i < 3; i++) {
    const wall = group(unit); wall.rotation.z = (i * Math.PI) / 2;
    if (near) for (const z of [0.05, -0.115]) { const rib = part(wall, new T.CapsuleGeometry(0.007, SIZE - 0.22, 4, 10), galv, HALF, 0, z); rib.scale.x = 0.6; }
    screws([0.165, 0.06, -0.075, -0.165].flatMap((z) => [-1, 1].map((s) => [HALF, s * (HALF - 0.022), z] as [number, number, number])), v3(1, 0, 0), wall);
    // The angle it is bolted into the wall with.
    if (near) part(wall, profile([[0, 0], [0.034, 0], [0.034, 0.003], [0.003, 0.003], [0.003, 0.034], [0, 0.034]], i === 1 ? SIZE + 0.068 : SIZE - 0.004).rotateX(Math.PI / 2), galv, HALF, 0, WALL + 0.026);
    screws([-0.44, -0.15, 0.15, 0.44].map((y) => [HALF + 0.003, y, WALL + 0.044]), v3(1, 0, 0), wall);
  }
  // In the house it closes the hole all round.
  if (!near) part(unit, plateOf(frameOf(HOUSE_WALL.hole * 2, SIZE - 0.004, 0), 0.006), galv, 0, 0, 0.03);

  /* ------------------------------------------------ inlet plate and its rolled ring */
  const plate = frameOf(SIZE - 0.007, SIZE - 0.008, edge && 0.004); plate.holes = [new T.Path().absarc(0, 0, THROAT + 0.03, 0, Math.PI * 2, true)];
  if (near) plate.holes.push(new T.Path().absarc(SMALL.x, SMALL.y, 0.062, 0, Math.PI * 2, true));
  part(unit, plateOf(plate, 0.002, 0, near ? 40 : 14), galv, 0, 0, INLET);
  part(unit, round([[THROAT + 0.003, -0.11], [THROAT + 0.003, -0.03], [THROAT + 0.011, -0.012], [THROAT + 0.031, -0.001], [THROAT + 0.031, 0.002], [THROAT + 0.018, 0.0035], [THROAT + 0.008, -0.002], [THROAT + 0.002, -0.014], [THROAT, -0.03], [THROAT, -0.11], [THROAT + 0.003, -0.11]], 80, 28, 0.006), galv, 0, 0, INLET);

  /* ------------------------------------------------ shaft, bearing and what carries them */
  for (const y of [-0.075, 0.075]) {
    part(unit, near ? profile([[0, 0], [0.036, 0], [0.036, 0.003], [0.003, 0.003], [0.003, 0.037], [0.036, 0.037], [0.036, 0.04], [0, 0.04]], SIZE - 0.012).rotateY(Math.PI / 2) : box(SIZE - 0.012, 0.04, 0.036).translate(0, 0.02, -0.018), dull, 0, y - 0.02, -0.125);
    if (near) for (const s of [-1, 1]) part(unit, rbox(0.004, 0.09, 0.06, 0.0015), dull, s * (HALF - 0.0055), y, -0.143);
  }
  part(unit, near ? rbox(0.14, 0.21, 0.006, 0.002) : box(0.14, 0.21, 0.006), dull, 0, 0, -0.1215);
  part(unit, round([[0, 0], [0.052, 0], [0.052, 0.012], [0.036, 0.02], [0.034, 0.045], [0.02, 0.048], [0, 0.048]], 28, 8), motor, 0, 0, -0.1185);
  screws([[-0.05, 0.085, -0.1185], [0.05, 0.085, -0.1185], [-0.05, -0.085, -0.1185], [0.05, -0.085, -0.1185]], FACE);
  if (near) part(unit, cylZ(0.0125, 0.22, 18), steel, 0, 0, 0.01);

  /* ------------------------------------------------ the wheel */
  const wheel = live(group(unit, 0, 0, 0)), one = near ? blade(18, 11) : blade(8, 4), grip = plateOf(new T.Shape([[-0.026, 0.035], [0.026, 0.035], [0.034, 0.125], [0.02, 0.15], [-0.02, 0.15], [-0.034, 0.125]].map(([x, y]) => new T.Vector2(x, y))), 0.005, near ? 0.001 : 0);
  for (let i = 0; i < 6; i++) {
    const arm = group(wheel, 0, 0, IMPELLER); arm.rotation.z = (-i * Math.PI) / 3;
    part(arm, one, steel);
    // The blade is held between the hub and a clamp that follows its tilt.
    const clamp = group(arm, 0, 0, 0.012); clamp.rotation.y = -0.62; part(clamp, grip, dull);
    screws([[-0.012, 0.108, 0.0025], [0.012, 0.108, 0.0025], [0, 0.135, 0.0025]], FACE, clamp);
  }
  part(wheel, round([[0, 0], [0.074, 0], [0.078, 0.005], [0.078, 0.028], [0.074, 0.033], [0.036, 0.035], [0.028, 0.045], [0.028, 0.14], [0, 0.14]], 36, 12), dull, 0, 0, IMPELLER - 0.014);
  // The big pulley: a cast rim with its groove on a web with six holes.
  const PULLEY = 0.15, holes = [0, 1, 2, 3, 4, 5].map((i) => ({ x: Math.cos((i * Math.PI) / 3) * 0.088, y: Math.sin((i * Math.PI) / 3) * 0.088, r: 0.03 }));
  const grooved = (r: number) => (near ? turned([[r - 0.018, -0.011], [r, -0.011], [r + 0.001, -0.009], [r - 0.009, -0.003], [r - 0.009, 0.003], [r + 0.001, 0.009], [r, 0.011], [r - 0.018, 0.011], [r - 0.018, -0.011]], 56) : rough([[r - 0.018, -0.011], [r, -0.011], [r, 0.011], [r - 0.018, 0.011]], r > 0.1 ? 20 : 10)).rotateX(turn);
  part(wheel, plateOf(disc(PULLEY - 0.012, near ? holes : []), 0.007, near ? 0.0012 : 0, near ? 20 : 8), alu, 0, 0, BELT);
  if (!near) for (const h of holes) part(wheel, new T.CircleGeometry(h.r, 8), dark, h.x, h.y, BELT + 0.0045);
  part(wheel, grooved(PULLEY), alu, 0, 0, BELT);
  part(wheel, round([[0, 0], [0.034, 0], [0.034, 0.03], [0.031, 0.033], [0.017, 0.033], [0.017, 0.028], [0, 0.028]], 28, 8, 0.006), alu, 0, 0, BELT - 0.013);
  if (near) scatter(wheel, head(0.005), steel, [{ at: v3(0, 0, BELT + 0.0155), up: FACE }]);

  /* ------------------------------------------------ motor in the corner, belt */
  const drive = group(unit, SMALL.x, SMALL.y, 0);
  if (near) {
    part(drive, plateOf(frameOf(0.176, 0.1, 0.014), 0.004, 0.001), dull, 0, 0, INLET + 0.004);
    part(drive, turned([[0.04, 0], [0.074, 0], [0.076, 0.003], [0.076, 0.009], [0.073, 0.012], [0.05, 0.012]], 36).rotateX(Math.PI / 2), motor, 0, 0, INLET + 0.006);
    screws([0, 1, 2, 3].map((i) => { const a = (i + 0.5) * (Math.PI / 2); return [Math.cos(a) * 0.067, Math.sin(a) * 0.067, INLET + 0.018]; }), FACE, drive);
    for (let i = 0; i < 20; i++) { const fin = part(drive, box(0.0026, 0.012, 0.19), motor), a = ((i + 0.5) * Math.PI) / 10; fin.position.set(-Math.sin(a) * 0.055, Math.cos(a) * 0.055, INLET - 0.045); fin.rotation.z = a; }
  }
  part(drive, near ? cylZ(0.05, 0.22, 32) : cylZ(0.059, 0.2, 10), motor, 0, 0, INLET - 0.05);
  part(drive, round([[0.05, 0], [0.06, 0], [0.061, 0.004], [0.058, 0.012], [0.03, 0.018], [0.018, 0.024], [0, 0.024]], 32, 10), motor, 0, 0, INLET + 0.05);
  part(drive, round([[0, -0.05], [0.05, -0.05], [0.06, -0.042], [0.062, 0], [0.05, 0]], 32, 10), motor, 0, 0, INLET - 0.138);
  part(drive, near ? rbox(0.05, 0.03, 0.05, 0.005) : box(0.052, 0.034, 0.052), motor, 0, 0.068, INLET + 0.032); if (near) part(drive, rbox(0.054, 0.006, 0.054, 0.002), motor, 0, 0.0855, INLET + 0.032);
  part(drive, cylZ(0.0095, 0.07, near ? 14 : 6), steel, 0, 0, INLET + 0.085);
  // The small pulley is as good as round: only on the bench is it seen to turn.
  const pinion = group(drive, 0, 0, 0); if (near) live(pinion);
  part(pinion, grooved(0.046), alu, 0, 0, BELT); part(pinion, near ? plateOf(disc(0.032, [0, 1, 2].map((i) => ({ x: Math.cos((i * Math.PI) / 1.5) * 0.02, y: Math.sin((i * Math.PI) / 1.5) * 0.02, r: 0.005 }))), 0.012, 0.001) : new T.CircleGeometry(0.03, 10), alu, 0, 0, BELT);
  {
    // A V-belt round both pulleys: two arcs and the two straight runs that touch them.
    const R = PULLEY - 0.002, r = 0.044, span = Math.hypot(SMALL.x, SMALL.y), to = Math.atan2(SMALL.y, SMALL.x), lean = Math.acos((R - r) / span), line: T.Vector2[] = [], [m, n] = near ? [40, 12] : [14, 4];
    for (let i = 0; i <= m; i++) { const a = to + lean + ((Math.PI * 2 - lean * 2) * i) / m; line.push(new T.Vector2(Math.cos(a) * R, Math.sin(a) * R)); }
    for (let i = 0; i <= n; i++) { const a = to - lean + (lean * 2 * i) / n; line.push(new T.Vector2(SMALL.x + Math.cos(a) * r, SMALL.y + Math.sin(a) * r)); }
    const inner = line.map((p, i) => { const q = line[(i + 1) % line.length], o = line[(i + line.length - 1) % line.length], t = q.clone().sub(o).normalize(); return new T.Vector2(p.x - t.y * 0.008, p.y + t.x * 0.008); });
    const belt = new T.Shape(line); belt.holes.push(new T.Path(inner));
    part(unit, plateOf(belt, 0.012), rubber, 0, 0, BELT);
  }

  /* ------------------------------------------------ guard: welded wire on the front rim */
  // From across the house a wire is a flat line: half as many rings, each a little wider, look the same.
  const GUARD = FRONT + 0.0035, wire = (r: number, w: number, n: number) => (near ? new T.TorusGeometry(r, w, 4, n) : new T.RingGeometry(r - w, r + w, Math.min(n, 28))), rim = 0.522, step = near ? 0.0447 : 0.0894;
  for (let r = near ? 0.075 : 0.12; r < rim - 0.01; r += step) part(unit, wire(r, 0.0017, Math.round(24 + r * 90)), steel, 0, 0, GUARD + 0.0042);
  part(unit, wire(rim, 0.003, 80), steel, 0, 0, GUARD + 0.0042);
  for (let i = 0; i < 8; i++) {
    // Every other spoke runs on into a corner; the short ones end on the rim's sides.
    const a = (i * Math.PI) / 4, end = i % 2 ? 0.742 : 0.534, bar = part(unit, near ? new T.CylinderGeometry(0.0026, 0.0026, end - 0.05, 6) : new T.PlaneGeometry(0.004, end - 0.05), steel, (Math.cos(a) * (end + 0.05)) / 2, (Math.sin(a) * (end + 0.05)) / 2, GUARD);
    bar.rotation.z = a - Math.PI / 2;
    if (near) for (const s of i % 2 ? [0] : [-1, 1]) {
      const clip = group(unit, Math.cos(a) * (i % 2 ? 0.735 : 0.527) - Math.sin(a) * s * 0.03, Math.sin(a) * (i % 2 ? 0.735 : 0.527) + Math.cos(a) * s * 0.03, GUARD + (i % 2 ? 0.003 : 0.0078)); clip.rotation.z = a;
      part(clip, rbox(0.026, 0.02, 0.0025, 0.001, 1), galv); screws([[0, 0, 0.001]], FACE, clip);
    }
  }
  part(unit, near ? plateOf(disc(0.056), 0.0025, 0.0008, 32) : new T.CircleGeometry(0.056, 12), galv, 0, 0, GUARD - 0.0006);

  /* ------------------------------------------------ louvres outdoors */
  part(unit, plateOf(frameOf(SIZE - 0.008, SIZE - 0.07, near ? 0.008 : 0), 0.024, near ? 0.0015 : 0), galv, 0, 0, -DEEP / 2 - 0.0125);
  // A slat hangs from its rolled top edge; the hem at the bottom is turned out for the wind and lies on the one below.
  const slat = profile(near ? [[0.0035, 0.004], [-0.0035, 0.004], [-0.0035, -0.003], [-0.0012, -0.006], [-0.0012, -0.055], [0.003, -0.066], [-0.0012, -0.077], [-0.0012, -CHORD], [0.014, -CHORD - 0.006], [0.0148, -CHORD - 0.0045], [0.0004, -CHORD + 0.0012], [0.0004, -0.0765], [0.0047, -0.066], [0.0004, -0.0555], [0.0004, -0.006], [0.0035, -0.003]]
    : [[0.0035, 0.004], [-0.0035, 0.004], [-0.0012, -CHORD], [0.014, -CHORD - 0.006], [0.0148, -CHORD - 0.0045], [0.0004, -CHORD + 0.0012]], SIZE - 0.082).rotateY(Math.PI / 2);
  const hinge = (i: number) => HALF - 0.05 - i * PITCH, tilt = slatsOf(unit, slat, alu, near, hinge);
  const rod = live(group(unit));
  if (near) { part(rod, rbox(0.012, PITCH * (SLATS - 1) + 0.03, 0.004, 0.0015), dull, 0.3, hinge((SLATS - 1) / 2), 0); for (let i = 0; i < SLATS; i++) part(rod, cylX(0.003, 0.026, 8), dull, 0.3, hinge(i), 0.002); }

  /* ------------------------------------------------ switch box over the fan: on the crop's side on the bench, on the plant room's side in the house, where whoever tends the machines stands */
  const BW = 0.36, BH = 0.19, BD = 0.12, desk = group(unit, 0, HALF + 0.158, near ? WALL + 0.047 : HOUSE_WALL.frame - 0.0225), face = BD, board = near ? rbox : cut;
  if (!near) desk.rotation.y = Math.PI;
  for (const x of [-0.13, 0.13]) {
    part(desk, near ? rbox(0.03, 0.3, 0.02, 0.003) : box(0.03, 0.235, 0.02), galv, x, near ? 0.004 : 0.0095, -0.0125);
    // Held off the wall's rail by as much as the frame below stands out.
    if (!near) part(desk, box(0.03, 0.03, HOUSE_WALL.rail - HOUSE_WALL.frame), galv, x, HOUSE_WALL.railY - desk.position.y, -0.0225 - (HOUSE_WALL.rail - HOUSE_WALL.frame) / 2);
  }
  part(desk, board(BW, BH, BD - 0.03, 0.01), shell, 0, 0, (BD - 0.03) / 2); part(desk, box(BW - 0.012, BH - 0.012, 0.012), dark, 0, 0, face - 0.03); part(desk, board(BW + 0.006, BH + 0.006, 0.026, 0.009), shell, 0, 0, face - 0.013);
  if (near) for (const x of [-0.12, 0.12]) {
    part(desk, cylX(0.006, 0.04, 12), dull, x, BH / 2 + 0.004, face - 0.022);
    part(desk, cylZ(0.009, 0.005, 18), steel, x, -BH / 2 + 0.017, face + 0.0015); part(desk, box(0.0025, 0.01, 0.002), dark, x, -BH / 2 + 0.017, face + 0.0042);
  }
  const lamp = lampOn(desk, v3(-0.135, 0.004, face - 0.0005), FACE, 0.023);
  sign(desk, [label], 0.186, 0.05, 0, 0.03, face + 0.0012);
  part(desk, mark(0.046, 0.046, 0), printed, 0, -0.034, face + 0.0012);
  // The turn switch for service: a round plate with a bar handle.
  part(desk, cylZ(0.033, 0.008, near ? 32 : 12), dark, 0.135, 0.004, face + 0.003); part(desk, near ? rbox(0.018, 0.06, 0.022, 0.006) : box(0.018, 0.06, 0.022), dark, 0.135, 0.004, face + 0.016);

  /* ------------------------------------------------ cables */
  if (near) {
    const arrow = part(unit, mark(0.094, 0.094, 1), printed, HALF + 0.0012, 0.3, 0.118); arrow.rotation.y = Math.PI / 2;
    const gland = join([cyl(0.013, 0.012, 6).translate(0, -0.006, 0), turned([[0.0085, -0.026], [0.012, -0.024], [0.0125, -0.012], [0, -0.012]], 16)]), low = -BH / 2, Z = desk.position.z + 0.05, by = desk.position.y + low - 0.022, END = -0.78;
    part(desk, gland, dark, -0.1, low, 0.05);
    // To the motor: into the box of the fan through a gland, then down its side to the terminals.
    part(unit, gland, dark, -0.44, HALF, Z).rotation.x = Math.PI;
    part(unit, pipe(route([v3(-0.1, by, Z), v3(-0.1, by - 0.022, Z), v3(-0.36, by - 0.022, Z), v3(-0.44, by, Z), v3(-0.44, HALF + 0.02, Z)], 0.05), 0.0065, 10), rubber);
    part(unit, pipe(route([v3(-0.44, HALF - 0.004, Z), v3(-0.44, HALF - 0.05, Z), v3(-0.525, HALF - 0.05, Z), v3(-0.525, -0.26, Z), v3(SMALL.x, -0.26, Z), v3(SMALL.x, SMALL.y + 0.087, INLET + 0.032)], 0.035), 0.0065, 10), rubber);
    // The supply comes up out of the kerb at the end of the wall.
    part(desk, gland, dark, -BW / 2, 0, 0.05).rotation.z = -Math.PI / 2;
    for (const y of [-0.42, 0.05, 0.4]) part(unit, rbox(0.05, 0.016, 0.027, 0.004, 1), dull, END, y, WALL + 0.032).castShadow = false;
    part(unit, pipe(route([v3(-BW / 2 - 0.02, desk.position.y, Z), v3(-0.3, desk.position.y, Z), v3(-0.36, desk.position.y, WALL + 0.034), v3(END, desk.position.y, WALL + 0.034), v3(END, -HALF - 0.064, WALL + 0.034)], 0.05), 0.0105, 12), dull);
    buildWall(root, { galv, steel, alu, rubber });
  } else {
    // One down into the box of the fan, one out of the sheet beside it.
    const wall = desk.position.z - HOUSE_WALL.sheet, x = BW / 2;
    part(desk, cyl(0.009, 0.07, 6), dark, -0.1, -BH / 2 - 0.032, 0.05);
    part(desk, new T.TubeGeometry(new T.CatmullRomCurve3([v3(x - 0.005, 0, 0.05), v3(x + 0.05, 0, 0.045), v3(x + 0.075, 0, 0.01), v3(x + 0.08, 0, wall - 0.004)]), 6, 0.011, 6), dull);
    onOneCard(root, `fan:${label}`, [galv], shell.color);
    // Behind its guard and its slats the wheel throws no shadow anyone would miss.
    wheel.traverse((o) => { o.castShadow = false; });
  }
  fuse(root);

  /* ------------------------------------------------ what moves */
  const smear = near ? drag() : null, air = near ? draught(unit, 36, 0.8) : draught(unit, 16, 0.6); if (smear) wheel.add(smear.mesh);
  let speed = 0, open = 0;
  wheel.rotation.z = 0.16;
  const settle = (from: number, to: number, rate: number, dt: number, still: boolean) => (still || !dt ? to : from + (to - from) * (1 - Math.exp(-dt * rate)));
  return {
    group: root,
    // In the house it stands on no floor: the line runs close round its foot.
    footprint: near ? { x: -0.09, z: -0.06, w: 1.5, d: 0.55 } : { x: 0, z: 0.34, w: 1.2, d: 0.5, y: -HOUSE_FOOT },
    from: v3(3.4, 1, 3.5),
    update(s, tick) {
      const wanted = s.running && s.level > 0 ? Math.max(0.2, s.level) : 0;
      speed = settle(speed, wanted, 1.6, tick.dt, tick.still);
      // More air lifts the louvres further; they never stand quite level.
      open = settle(open, wanted ? 0.62 + 0.72 * wanted : 0.035, wanted ? 2 : 4, tick.dt, tick.still);
      // Slower than the real wheel: at its true speed six blades would seem to stand or run backward on a screen.
      if (!tick.still) { const turn = tick.dt * speed * 13; wheel.rotation.z = (wheel.rotation.z - turn) % (Math.PI * 2); pinion.rotation.z = (pinion.rotation.z - turn * 3.3) % (Math.PI * 2); }
      const flutter = tick.still ? 0 : Math.sin(tick.clock * 9) * 0.012 * speed, angle = open + flutter;
      tilt(angle);
      rod.position.set(0, -Math.cos(angle) * 0.1 - Math.sin(angle) * 0.004, HINGE - Math.sin(angle) * 0.1 - Math.cos(angle) * 0.004 + 0.012);
      if (smear) smear.look.opacity = speed * 0.8;
      air(wanted, palette.air, tick);
      lamp(s.state, tick);
    },
  };
};

/**
 * The air it moves: a few faint lines, drawn together from the crop's side into
 * the ring and pushed out straight past the louvres. Each is a stroke with its
 * weight at the leading end and thins out behind it, so a still picture tells
 * the way too. Within the box nothing is drawn. `OUT` metres behind it they are
 * gone: in the house the plant room's wall stands there.
 */
function draught(parent: T.Object3D, n: number, OUT: number) {
  const K = 9, IN = 0.8, LONG = 0.46, WAY = IN + DEEP + OUT + LONG, row = (K + 1) * 2, pos = new Float32Array(n * row * 3), col = new Float32Array(n * row * 4), idx: number[] = [];
  for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) { const q = i * row + k * 2; idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
  const geo = new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(pos, 3)).setAttribute("color", new T.BufferAttribute(col, 4)); geo.setIndex(idx);
  const lines = fx(new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true })));
  lines.frustumCulled = false; parent.add(lines);
  // Spread evenly over the ring and over time (by two steps that never fall in with each other), so in a still picture there are as many on their way in as out.
  const phase = Float32Array.from({ length: n }, (_, i) => (i * 0.414214) % 1), p = v3(0, 0, 0), q = v3(0, 0, 0), look = v3(0, 0, 0), turn = new T.Quaternion(), size = v3(1, 1, 1);
  /** Line `i` when it has come `d` metres. */
  const at = (i: number, d: number, out: T.Vector3) => {
    const z = FRONT + IN - d, a = i * 2.39996, r = 0.43 * Math.sqrt((i + 0.5) / n) * (1 + 0.8 * (Math.max(0, z - FRONT) / IN) ** 1.5 + 0.16 * Math.max(0, -FRONT - z));
    return out.set(Math.cos(a) * r, Math.sin(a) * r, z);
  };
  return (level: number, color: T.Color, tick: Tick) => {
    lines.visible = level > 0;
    if (!lines.visible) return;
    tick.camera.getWorldDirection(look).applyQuaternion(parent.getWorldQuaternion(turn).invert());
    // As wide as a pen line however far away it is seen from.
    const wide = T.MathUtils.clamp(2.6 / (tick.px * parent.getWorldScale(size).x), 0.006, 0.05);
    for (let i = 0; i < n; i++) {
      if (!tick.still) phase[i] = (phase[i] + tick.dt * (0.16 + 0.42 * level) * (0.85 + 0.3 * ((i * 0.37) % 1))) % 1;
      for (let k = 0; k <= K; k++) {
        const d = phase[i] * WAY - LONG * (k / K), taper = Math.min(k * 0.45, 1 - (k - 2) / (K - 2), 1), into = T.MathUtils.smoothstep(d, 0, 0.3) * (1 - T.MathUtils.smoothstep(d, IN - 0.04, IN + 0.03)), past = d - IN - DEEP, away = T.MathUtils.smoothstep(past, 0.06, 0.16) * (1 - T.MathUtils.smoothstep(past, 0.3, OUT));
        at(i, d, p); at(i, d + 0.01, q).sub(p).cross(look).normalize().multiplyScalar(wide * 0.5 * taper);
        for (const s of [0, 1]) {
          const j = i * row + k * 2 + s;
          (s ? q.clone().negate() : q).clone().add(p).toArray(pos, j * 3);
          col[j * 4] = color.r; col[j * 4 + 1] = color.g; col[j * 4 + 2] = color.b; col[j * 4 + 3] = (0.15 + 0.85 * taper) * Math.max(into, away) * 0.55 * (i < n * (0.35 + 0.65 * level) ? 1 : 0);
        }
      }
    }
    geo.getAttribute("position").needsUpdate = true; geo.getAttribute("color").needsUpdate = true;
  };
}

/** The slats, each turning about its own hinge: one shape drawn seven times on the bench; in the house one shape of seven, whose corners are moved, so it needs no way of drawing that nothing else there has. */
function slatsOf(parent: T.Object3D, one: T.BufferGeometry, m: T.Material, near: boolean, hinge: (i: number) => number): (angle: number) => void {
  if (near) {
    const all = live(new T.InstancedMesh(one, m, SLATS)), spot = new T.Object3D();
    all.castShadow = all.receiveShadow = true; all.frustumCulled = false; parent.add(all);
    return (angle) => {
      for (let i = 0; i < SLATS; i++) { spot.position.set(0, hinge(i), HINGE); spot.rotation.x = angle; spot.updateMatrix(); all.setMatrixAt(i, spot.matrix); }
      all.instanceMatrix.needsUpdate = true;
    };
  }
  const all = live(part(parent, join(Array.from({ length: SLATS }, () => one)), m)), n = one.getAttribute("position").count, was = [one.getAttribute("position"), one.getAttribute("normal")], now = [all.geometry.getAttribute("position"), all.geometry.getAttribute("normal")] as T.BufferAttribute[];
  let shown = NaN;
  all.frustumCulled = false;
  return (angle) => {
    if (Math.abs(angle - shown) < 1e-4) return;
    shown = angle;
    const c = Math.cos(angle), s = Math.sin(angle);
    now.forEach((to, k) => {
      const from = was[k];
      for (let i = 0; i < SLATS; i++) for (let j = 0; j < n; j++) { const y = from.getY(j), z = from.getZ(j); to.setXYZ(i * n + j, from.getX(j), y * c - z * s + (k ? 0 : hinge(i)), y * s + z * c + (k ? 0 : HINGE)); }
      to.needsUpdate = true;
    });
  };
}

/** What the eye keeps of a turning blade: a trail behind each, thinning out up to the next. */
function drag() {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], N = 14, R = 5;
  for (let b = 0; b < 6; b++) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= R; j++) {
      const k = i / N, r = 0.17 + (TIP - 0.004 - 0.17) * (j / R), a = Math.PI / 2 - (b * Math.PI) / 3 + 0.02 + k * 1.027;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, IMPELLER + 0.006); col.push(1, 1, 1, 0.22 + 0.78 * (1 - k) ** 1.6);
      if (i && j) { const q = base + i * (R + 1) + j; idx.push(q - R - 2, q - R - 1, q, q - R - 2, q, q - 1); }
    }
  }
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("color", new T.Float32BufferAttribute(col, 4)); geo.setIndex(idx);
  const look = new T.MeshBasicMaterial({ color: "#a3adb1", vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
  return { mesh: fx(new T.Mesh(geo, look)), look };
}

/** The piece of end wall it hangs in: kerb, galvanised frame, twin-wall sheet under aluminium bars. It is cut off beside the right post, so the louvres outdoors are seen past it. */
function buildWall(root: T.Object3D, m: { galv: T.Material; steel: T.Material; alu: T.Material; rubber: T.Material }) {
  const LEFT = -0.8, RIGHT = 0.607, TOP = LIFT + SIZE + 0.3, KERB = LIFT - 0.067, POST = HALF + 0.03, concrete = M.plastic(new T.Color(1, 1.045, 1.12), { map: photo("greenhouse-floor.jpg"), roughness: 0.92 });
  const flutes = drawn("fan-twinwall", 512, 8, (g) => { g.fillStyle = "#ffffff"; g.fillRect(0, 0, 512, 8); for (let i = 0; i < 36; i++) { g.fillStyle = "rgba(120,140,146,0.55)"; g.fillRect((i * 512) / 36, 0, 2, 8); g.fillStyle = "rgba(170,188,192,0.4)"; g.fillRect((i * 512) / 36 + 2, 0, 4, 8); } });
  const sheet = M.film({ color: "#e3ecec", map: flutes, opacity: 0.4, roughness: 0.18 }), long = RIGHT - LEFT, mid = (RIGHT + LEFT) / 2, foot = KERB + 0.067;
  part(root, metric(rbox(long + 0.09, KERB, 0.19, 0.012), 1.6), concrete, mid, KERB / 2, WALL);
  part(root, rbox(long, 0.006, 0.12, 0.002), m.galv, mid, KERB + 0.003, WALL);
  scatter(root, head(0.006), m.steel, [-0.7, -0.25, 0.25, 0.56].flatMap((x) => [-1, 1].map((s) => ({ at: v3(x, KERB + 0.006, WALL + s * 0.044) }))));
  part(root, rbox(long, 0.06, 0.05, 0.004), m.galv, mid, KERB + 0.037, WALL);
  for (const x of [-POST, POST]) part(root, rbox(0.05, TOP - foot, 0.05, 0.005), m.galv, x, (TOP + foot) / 2, WALL);
  part(root, rbox(0.04, TOP - foot, 0.04, 0.004), m.galv, LEFT + 0.02, (TOP + foot) / 2, WALL);
  part(root, rbox(POST * 2 - 0.05, 0.045, 0.045, 0.004), m.galv, 0, LIFT + SIZE + 0.0255, WALL);
  part(root, rbox(long, 0.05, 0.05, 0.004), m.galv, mid, TOP + 0.025, WALL);
  // Sheets on the outdoor side, clamped under bars with a rubber strip.
  const Z = WALL - 0.031, low = KERB + 0.02, H = TOP + 0.03 - low, over = LIFT + SIZE + 0.012;
  part(root, box(-POST - LEFT - 0.01, H, 0.01), sheet, (LEFT - POST) / 2, low + H / 2, Z);
  part(root, box(POST * 2 - 0.012, TOP + 0.03 - over, 0.01), sheet, 0, (TOP + 0.03 + over) / 2, Z);
  for (const x of [LEFT + 0.018, -POST, POST]) { part(root, rbox(0.042, H, 0.007, 0.003), m.alu, x, low + H / 2, Z - 0.0115); part(root, box(0.032, H, 0.004), m.rubber, x, low + H / 2, Z + 0.0068); scatter(root, head(0.003), m.steel, [0.08, 0.5, 0.95, 1.38].map((y) => ({ at: v3(x, low + y, Z - 0.0145), up: v3(0, 0, -1) }))); }
}
