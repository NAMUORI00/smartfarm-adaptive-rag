import * as T from "three";
import { lampOn } from "./cues";
import type { Build, DevState, Tick } from "./cues";
import { boltHead, box, cylX, cylZ, cyl, drawn, fuse, fx, group, M, part, photo, pipe, plateOf, rbox, route, scatter, sign, v3 } from "./kit";
import { cheek, FILM_TILE, glazing, HAUL, looks, rod, roofDrive, roofVent, section, shadeScreen, sheet, sideVent, SILL, wiresOf } from "./openings";
import type { Looks } from "./openings";
import { SUN } from "./stage";

/**
 * The three openings on the bench: each on a short piece of the building it
 * belongs to, cut out of a house and set on the floor, with its switch box.
 */
const X = v3(1, 0, 0), Y = v3(0, 1, 0), Z = v3(0, 0, 1), back = (v: T.Vector3) => v.clone().negate();

/** A length of square hollow section; where it was cut, black plugs close it. */
function hollow(g: T.Object3D, look: Looks, size: [number, number, number], x: number, y: number, z: number) {
  const [w, h, d] = size, run = size.indexOf(Math.max(...size));
  part(g, rbox(w, h, d, 0.005, 1), look.galv, x, y, z);
  for (const s of [-1, 1]) {
    const plug = size.map((v, i) => (i === run ? 0.006 : v - 0.004)) as [number, number, number], at = [x, y, z];
    at[run] += s * (size[run] / 2 + 0.001);
    part(g, rbox(...plug, 0.002, 1), look.dark, at[0], at[1], at[2]);
  }
}
/** What carries a cut-off truss on the bench: one post on a skid, its top bolted under the chord. `top` is the chord's underside. */
function stand(g: T.Object3D, look: Looks, x: number, z: number, top: number, long: number) {
  hollow(g, look, [0.07, 0.045, long], x, 0.035, z);
  for (const s of [-1, 1]) part(g, cyl(0.026, 0.0135, 20), look.dark, x, 0.0067, z + s * (long / 2 - 0.07));
  part(g, rbox(0.05, top - 0.0695, 0.05, 0.005, 1), look.galv, x, (top + 0.0535) / 2, z);
  for (const [y, s] of [[0.0605, 1], [top - 0.004, -1]]) {
    part(g, rbox(0.07, 0.006, 0.15, 0.002, 1), look.galv, x, y, z);
    scatter(g, boltHead(0.0045), look.steel, [-1, 1].flatMap((a) => [-1, 1].map((b) => ({ at: v3(x + a * 0.024, y + s * 0.003, z + b * 0.058), up: s > 0 ? Y : back(Y) }))));
  }
  for (const s of [-1, 1]) part(g, cheek([[s * 0.025, 0], [s * 0.095, 0], [s * 0.095, 0.012], [s * 0.037, 0.11], [s * 0.025, 0.11]], 0.005), look.galv, x, 0.0635, z);
}
/** A cable clipped along what it runs on. */
const cable = (g: T.Object3D, look: Looks, r: number, bend: number, ...points: [number, number, number][]) => part(g, pipe(route(points.map((p) => v3(...p)), bend), r, 9), look.dark);

/**
 * The switch box, facing +z with its back at `z` and centred on x and y: open,
 * stop and close, the machine's name, and the lamp on top where it is seen from
 * every side. Cables come in from below, at x - 0.05 and x + 0.05.
 */
function switchBox(g: T.Object3D, look: Looks, label: string, x: number, y: number, z: number) {
  const b = group(g, x, y, z), W = 0.23, H = 0.27, lid = 0.0895;
  part(b, rbox(0.12, H + 0.05, 0.004, 0.0015, 1), look.galv, 0, 0, 0.002);
  scatter(b, boltHead(0.0035), look.steel, [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ at: v3(sx * 0.045, sy * (H / 2 + 0.013), 0.004), up: Z }))));
  part(b, rbox(W, H, 0.062, 0.009, 2), look.box, 0, 0, 0.035);
  part(b, box(W - 0.008, H - 0.008, 0.005), look.dark, 0, 0, 0.0675);
  part(b, rbox(W, H, 0.02, 0.008, 2), look.box, 0, 0, 0.0795);
  scatter(b, cylZ(0.0055, 0.003, 14), look.steel, [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ at: v3(sx * (W / 2 - 0.015), sy * (H / 2 - 0.015), lid + 0.001) }))));
  sign(b, [label], W - 0.026, 0.056, 0, 0.066, lid + 0.0012);
  // Buttons in collars; the marks on them are arrows and a square, no words.
  const tri = (s: number) => new T.Shape([new T.Vector2(-0.0075, -0.005 * s), new T.Vector2(0.0075, -0.005 * s), new T.Vector2(0, 0.0075 * s)]);
  for (const [i, s] of [[-1, 1], [0, 0], [1, -1]]) {
    part(b, cylZ(0.0195, 0.007, 28), look.steel, i * 0.054, -0.028, lid + 0.0033);
    part(b, cylZ(0.0155, 0.013, 28), look.dark, i * 0.054, -0.028, lid + 0.006);
    part(b, s ? plateOf(tri(s), 0.001) : box(0.011, 0.011, 0.001), look.box, i * 0.054, -0.028, lid + 0.0128);
  }
  for (const s of [-1, 1]) {
    part(b, cyl(0.011, 0.012, 6), look.dark, s * 0.05, -H / 2 - 0.004, 0.036);
    part(b, cyl(0.009, 0.014, 14), look.dark, s * 0.05, -H / 2 - 0.015, 0.036);
  }
  return lampOn(b, v3(0, H / 2 - 0.001, 0.042), Y, 0.027);
}

/** Moves to what is reported at the pace of a gear motor. The first look, and every look with motion reduced, is already there. */
function travel(set: (k: number) => void) {
  let at: number | null = null;
  return (s: DevState, tick: Tick) => {
    if (tick.still || at === null) { set(s.level); at = tick.still ? null : s.level; return; }
    const step = tick.dt * 0.32;
    at += T.MathUtils.clamp(s.level - at, -step, step);
    set(at);
  };
}

/* ------------------------------------------------------------ roof vent */

export const buildRoofVent: Build = ({ label }) => {
  const g = new T.Group(), look = looks(), L = 1.72, D = 1, slope = 0.236, H = 1.27, v = roofVent({ length: L, depth: D, slope, detail: "near" }, look), roof = group(g, 0, H, -0.24), d = roofDrive(D, slope);
  roof.add(v.group);
  const t = Math.tan(slope), F = 1.17, B = 0.62, chordY = -0.66, midZ = (F - B) / 2, frames = [-0.7, 0.7];

  /* Two trusses, cut off below the first web: rafters in one piece over the ridge, posts, webs and the lower chord. */
  const over = (z: number, y: number): [number, number] => [z, y - Math.abs(z) * t];
  for (const x of frames) {
    part(roof, cheek([over(0, -0.0725), over(F, -0.0725), over(F, -0.1543), over(0, -0.1543), over(-B, -0.1543), over(-B, -0.0725)], 0.04, 0.003), look.galv, x);
    for (const [z, y] of [over(F, -0.1134), over(-B, -0.1134)]) part(roof, rbox(0.035, 0.075, 0.006, 0.002, 1), look.dark, x, y, z + Math.sign(z) * 0.001);
    hollow(roof, look, [0.05, 0.05, F + B], x, chordY, midZ);
    for (const [z, y] of [[F - 0.02, -0.15 - F * t], [0, -0.15], [-B + 0.02, -0.15 - B * t]]) part(roof, rbox(0.038, y - chordY - 0.02, 0.04, 0.004, 1), look.galv, x, (y + chordY + 0.02) / 2, z);
    for (const [a, b] of [[[0.03, chordY + 0.03], over(0.56, -0.152)], [over(0.56, -0.152), [F - 0.05, chordY + 0.03]], [[-0.03, chordY + 0.03], over(-B + 0.05, -0.16)]]) rod(roof, look.galv, v3(x, a[1], a[0]), v3(x, b[1], b[0]), 0.0125);
    for (const s of [-1, 1]) {
      part(roof, cheek([[0, -0.084], over(0.17, -0.084), over(0.17, -0.142), [0.04, -0.262], [-0.04, -0.262], over(-0.17, -0.142), over(-0.17, -0.084)], 0.005), look.galv, x + s * 0.0225);
      scatter(roof, boltHead(0.005), look.steel, [over(0.05, -0.113), over(0.135, -0.113), over(-0.05, -0.113), over(-0.135, -0.113), [0, -0.215] as [number, number]].map(([z, y]) => ({ at: v3(x + s * 0.025, y, z), up: s > 0 ? X : back(X) })));
    }
    stand(g, look, x, midZ - 0.24, H + chordY - 0.025, 1.15);
  }
  hollow(g, look, [1.35, 0.04, 0.04], 0, 0.2, midZ - 0.24);

  /* Purlins over the rafters, the glazing that does not open, and its rails. */
  hollow(roof, look, [1.82, 0.042, 0.07], 0, -0.051, 0);
  const front = group(roof), rear = group(roof), down = group(rear);
  front.rotation.x = down.rotation.x = slope;
  rear.rotation.y = Math.PI;
  for (const [side, z] of [[front, D - 0.025], [front, D + 0.165], [down, 0.555]] as const) {
    hollow(side, look, [1.82, 0.04, 0.04], 0, -0.0505, z);
    for (const x of frames) for (const s of [-1, 1]) {
      part(side, rbox(0.004, 0.036, 0.034, 0.001, 1), look.galv, x + s * 0.022, -0.0505, z - 0.037);
      part(side, rbox(0.04, 0.036, 0.004, 0.001, 1), look.galv, x + s * 0.044, -0.0505, z - 0.022);
      scatter(side, boltHead(0.0035), look.steel, [{ at: v3(x + s * 0.05, -0.0505, z - 0.024), up: back(Z) }]);
    }
  }
  glazing(down, look, L - 0.05, 0.05, 0.585, 3);
  part(down, section([[0.033, -0.03], [0.033, 0.013], [0.037, 0.0165], [0.066, 0.0165], [0.066, 0.0125], [0.052, 0.0125], [0.052, -0.03]], L), look.alu);
  part(down, section([[0.545, -0.031], [0.545, -0.0125], [0.58, -0.0125], [0.58, 0.012], [0.584, 0.0155], [0.596, 0.0155], [0.596, -0.016], [0.565, -0.016], [0.565, -0.031]], L), look.alu);
  for (const s of [-1, 1]) part(down, rbox(0.034, 0.029, 0.53, 0.004, 1), look.alu, s * (L / 2 - 0.017), 0, 0.315);
  const apron = group(front, 0, -0.0145, 0);
  glazing(apron, look, L - 0.05, D + 0.018, D + 0.2, 3);
  part(apron, section([[D + 0.15, -0.0165], [D + 0.15, -0.0125], [D + 0.196, -0.0125], [D + 0.196, 0.012], [D + 0.2, 0.0155], [D + 0.212, 0.0155], [D + 0.212, -0.0165]], L), look.alu);
  for (const s of [-1, 1]) part(apron, rbox(0.034, 0.029, 0.18, 0.004, 1), look.alu, s * (L / 2 - 0.017), 0, D + 0.108);

  /* The motor hangs on a plate bolted to one rafter; at the other the shaft turns in a bearing. */
  part(roof, cheek([[d.z - 0.09, d.y + 0.11], [d.z + 0.075, d.y + 0.07], [d.z + 0.075, d.y - 0.1], [d.z - 0.09, d.y - 0.1]], 0.006), look.galv, 0.677);
  scatter(roof, boltHead(0.005), look.steel, [[-0.065, 0.078], [0.05, 0.05], [-0.07, -0.08], [0.055, -0.08]].map(([z, y]) => ({ at: v3(0.674, d.y + y, d.z + z), up: back(X) })));
  const hang = group(roof, -0.677, d.y, d.z), foot = Array.from({ length: 13 }, (_, i): [number, number] => [-Math.cos((i / 12) * Math.PI) * 0.032, -Math.sin((i / 12) * Math.PI) * 0.032]);
  part(hang, cheek([...foot, [0.032, 0.09], [-0.032, 0.105]], 0.005), look.galv);
  part(hang, cylX(0.026, 0.016, 24), look.dark, 0.0105);
  scatter(hang, boltHead(0.004), look.steel, [-0.018, 0.018].map((z) => ({ at: v3(0.0025, 0.072 - z * 0.24, z), up: X })));

  /* Switch box on the right post; both cables come down the plate, along the chord and the post, and in from below. */
  const lamp = switchBox(g, look, label, 0.7, 0.24, midZ - 0.24 + 0.025), mx = L / 2 - 0.24, hy = H + d.y, hz = d.z - 0.24, cy = H + chordY, pz = midZ - 0.24;
  cable(g, look, 0.0045, 0.03, [mx - 0.066, hy + 0.076, hz - 0.02], [mx - 0.09, hy + 0.076, hz - 0.02], [mx - 0.09, hy - 0.125, hz - 0.05], [0.6695, hy - 0.175, hz - 0.09], [0.6695, cy + 0.008, hz - 0.13], [0.6695, cy + 0.008, pz + 0.012], [0.6695, 0.055, pz + 0.012], [0.65, 0.035, pz + 0.061], [0.65, 0.1, pz + 0.061]);
  cable(g, look, 0.0055, 0.03, [mx - 0.056, hy + 0.004, hz - 0.135], [mx - 0.08, hy + 0.004, hz - 0.135], [mx - 0.08, hy - 0.11, hz - 0.14], [0.669, hy - 0.16, hz - 0.15], [0.669, cy - 0.008, hz - 0.19], [0.669, cy - 0.008, pz - 0.004], [0.669, 0.035, pz - 0.004], [0.75, 0.025, pz + 0.061], [0.75, 0.1, pz + 0.061]);

  fuse(g);
  const move = travel(v.set);
  // From the left, where the racks and the motor behind the right truss are both seen.
  return { group: g, footprint: { x: 0, z: 0.03, w: 1.86, d: 1.8 }, from: v3(-3.2, 0.7, 2.9), update(s, tick) { move(s, tick); lamp(s.state, tick); } };
};

/* ------------------------------------------------------------ side vent */

export const buildSideVent: Build = ({ label }) => {
  const g = new T.Group(), look = looks(), W = 1.6, H = 1.3, v = sideVent({ width: W, height: H, detail: "near" }, look), wall = group(g);
  // Seen from outdoors, where the film, its motor and the straps are.
  wall.rotation.y = Math.PI;
  v.group.position.y = SILL;
  wall.add(v.group);
  const concrete = M.plastic("#c9d1da", { map: photo("greenhouse-floor.jpg"), roughness: 0.95 }), motorX = -(W / 2 + 0.21), eave = 1.8, endX = 1.04, r = 0.0243;

  /* Curb and base rail; posts that bend over into the roof, cut a hand's width past the eave. */
  part(wall, rbox(2.08, 0.24, 0.16, 0.012, 2), concrete, 0.09, 0.12, 0);
  hollow(wall, look, [W + 0.012, 0.05, 0.05], 0, 0.265, 0);
  const bend = (x: number) => [v3(x, 0.22, 0), v3(x, 1.93, 0), v3(x, 2.07, 0.3)];
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + r), path = route(bend(x), 0.13);
    part(wall, pipe(path, r, 20), look.galv);
    const cap = part(wall, cyl(r - 0.002, 0.006, 20), look.dark, x, 2.07, 0.3);
    cap.quaternion.setFromUnitVectors(Y, path.getTangentAt(1));
    part(wall, rbox(0.11, 0.006, 0.11, 0.002, 1), look.galv, x, 0.243, 0.005);
    scatter(wall, boltHead(0.0045), look.steel, [-1, 1].flatMap((a) => [-1, 1].map((b) => ({ at: v3(x + a * 0.04, 0.246, 0.005 + b * 0.04) }))));
    // The head rail is held to the post by a strap round it.
    part(wall, cyl(r + 0.0015, 0.022, 20), look.steel, x, SILL + H + 0.03, 0);
  }
  rod(wall, look.galv, v3(motorX - 0.04, eave, 0.0415), v3(endX + 0.05, eave, 0.0415), 0.017, 18);
  for (const s of [-1, 1]) part(wall, rbox(0.05, 0.03, 0.05, 0.004, 1), look.steel, s * (W / 2 + r), eave, 0.022);

  /* The pole of the motor stands on the ground and is tied back to the eave. */
  rod(wall, look.galv, v3(motorX, eave, 0.0415), v3(motorX, eave, -0.185), 0.0135);
  for (const z of [0.0415, -0.185]) part(wall, rbox(0.046, 0.044, 0.046, 0.006, 1), look.steel, motorX, eave, z);
  part(wall, rbox(0.12, 0.006, 0.12, 0.002, 1), look.galv, motorX, 0.003, -0.185);
  part(wall, cyl(0.022, 0.05, 20), look.galv, motorX, 0.03, -0.185);
  scatter(wall, boltHead(0.0045), look.steel, [-1, 1].flatMap((a) => [-1, 1].map((b) => ({ at: v3(motorX + a * 0.044, 0.006, -0.185 + b * 0.044) }))));

  /* Film that stays: from the head rail over the eave, as far as the bends go. */
  const path = route(bend(0), 0.13), len = path.getLength(), from = SILL + H + 0.03 - 0.22, p0 = v3(0, 0, 0), way = v3(0, 0, 0), fixed = sheet(wall, look.film, 24, 16);
  fixed.lay((i, j, p, t) => {
    const s = (from + ((len - from) * j) / 16) / len, x = (i / 24 - 0.5) * (W + 0.14), ripple = j ? 0.0022 * Math.sin(x * 17 + j) + 0.0016 * Math.sin(x * 41 - j * 0.6) : 0;
    t.set(x / FILM_TILE + 0.4, (s * len) / FILM_TILE);
    path.getPointAt(Math.min(1, s), p0); path.getTangentAt(Math.min(1, s), way);
    p.set(x, p0.y + way.z * (r + 0.007 + ripple), p0.z - way.y * (r + (j ? 0.0135 : 0.0085) + ripple));
  });

  /* An upright beside the opening carries the switch box; the motor's cable goes along the eave to it. */
  part(wall, rbox(0.05, eave - 0.24 + 0.02, 0.05, 0.005, 1), look.galv, endX, (eave + 0.26) / 2, -0.001);
  part(wall, rbox(0.044, 0.006, 0.044, 0.002, 1), look.dark, endX, eave + 0.021, -0.001);
  const boxY = 1.02, lamp = switchBox(g, look, label, -endX, boxY, 0.026);
  cable(wall, look, 0.0042, 0.03, [motorX - 0.02, SILL + H + 0.215, -0.185], [motorX - 0.02, eave + 0.028, -0.16], [motorX - 0.02, eave + 0.021, 0.0415], [endX - 0.034, eave + 0.021, 0.0415], [endX - 0.034, eave - 0.05, 0.01], [endX - 0.034, boxY - 0.2, 0.004], [endX - 0.05, boxY - 0.22, -0.061], [endX - 0.05, boxY - 0.14, -0.061]);

  fuse(g);
  const move = travel(v.set);
  return { group: g, footprint: { x: 0.06, z: 0.05, w: 2.42, d: 0.5 }, from: v3(2.6, 1.1, 3.4), update(s, tick) { move(s, tick); lamp(s.state, tick); } };
};

/* ------------------------------------------------------------ shade screen */

/** A patch of shade with a soft rim. */
const soft = () => drawn("shade-patch", 128, 128, (g) => { g.fillStyle = "rgba(255,255,255,0.32)"; for (let i = 0; i < 9; i++) g.fillRect(i * 0.8, i * 0.8, 128 - i * 1.6, 128 - i * 1.6); }, { repeat: false });
export const buildShade: Build = ({ label }) => {
  const g = new T.Group(), look = looks(), span = 1.7, D = 1, H = 1.16, v = shadeScreen({ span, depth: D, detail: "near" }, look), top = group(g, -span / 2, H, 0), long = 1.2;
  top.add(v.group);
  const chords = [-0.045, span + 0.03], low = HAUL.chord, high = 0.33;

  /* Two short lengths of lattice girder on their posts, tied along the top. */
  for (const x of chords) {
    for (const y of [low, high]) hollow(top, look, [0.05, 0.05, long], x, y, 0);
    const knots = [-0.55, -0.275, 0, 0.275, 0.55].map((z, i) => v3(x, i % 2 ? high - 0.022 : low + 0.022, z));
    for (let i = 1; i < knots.length; i++) rod(top, look.galv, knots[i - 1], knots[i], 0.0115);
    stand(g, look, x - span / 2, 0, H + low - 0.025, 0.95);
  }
  hollow(top, look, [span + 0.024, 0.04, 0.04], (chords[0] + chords[1]) / 2, high, -0.46);

  /* What holds the clamp bar, the wires' ends, the bearings and the motor to the chords. */
  for (const z of [-0.4, 0.13, 0.4]) {
    part(top, rbox(0.07, 0.004, 0.03, 0.001, 1), look.galv, -0.03, low - 0.027, z);
    part(top, rbox(0.004, 0.05, 0.03, 0.001, 1), look.galv, -0.0195, low - 0.05, z);
    scatter(top, boltHead(0.0035), look.steel, [{ at: v3(-0.045, low - 0.029, z), up: back(Y) }]);
  }
  for (const x of chords) for (const z of wiresOf(D)) {
    part(top, rbox(0.004, 0.044, 0.024, 0.001, 1), look.galv, x, low - 0.046, z);
    scatter(top, boltHead(0.0025), look.steel, [{ at: v3(x + Math.sign(x) * 0.002, 0.003, z), up: x > 0 ? X : back(X) }]);
  }
  for (const z of [-0.45, 0.2]) {
    part(top, plateOf(new T.Shape([[-0.071, -0.09], [-0.03, -0.09], [0.024, -0.02], [0.03, 0], [0.024, 0.018], [0, 0.029], [-0.024, 0.018], [-0.071, -0.03]].map(([a, b]) => new T.Vector2(a, b))), 0.006, 0.001), look.galv, span + 0.128, HAUL.y, z);
    part(top, cylZ(0.024, 0.018, 24), look.dark, span + 0.128, HAUL.y, z);
    part(top, rbox(0.005, 0.045, 0.05, 0.0015, 1), look.galv, span + 0.058, low, z);
    scatter(top, boltHead(0.004), look.steel, [-1, 1].map((s) => ({ at: v3(span + 0.0605, low, z + s * 0.016), up: X })));
  }
  part(top, rbox(0.008, 0.16, 0.17, 0.002, 1), look.galv, span + 0.059, 0.1, D * 0.31 + 0.13);
  scatter(top, boltHead(0.0045), look.steel, [-1, 1].flatMap((a) => [-1, 1].map((b) => ({ at: v3(span + 0.063, 0.1 + a * 0.066, D * 0.31 + 0.13 + b * 0.07), up: X }))));

  // The shade it throws, where the stage's sun puts it: thinner than a shadow of steel, for light comes through; the gathered part lets less by.
  const patch = new T.MeshBasicMaterial({ color: "#0d1012", map: soft(), transparent: true, opacity: 0.2, depthWrite: false }), shades = [0.0035, 0.0045].map((y) => { const o = fx(part(g, new T.PlaneGeometry(1, D + 0.02).rotateX(-Math.PI / 2), patch, 0, y, (-SUN.z / SUN.y) * H)); o.renderOrder = 1; return o; });
  const spread = (k: number) => { v.set(k); [v.reach.max.x - 0.08, 0.11 * (1 - k)].forEach((w, i) => { shades[i].scale.x = Math.max(0.001, w); shades[i].position.x = -span / 2 - (SUN.x / SUN.y) * H + w / 2; }); };

  const postX = chords[1] - span / 2, boxY = 0.7, lamp = switchBox(g, look, label, postX, boxY, 0.026), mz = D * 0.31 + 0.13, mx = span / 2 + 0.128;
  cable(g, look, 0.0055, 0.03, [mx + 0.135, H + HAUL.y + 0.004, mz - 0.056], [mx + 0.135, H + HAUL.y + 0.004, mz - 0.085], [mx + 0.03, H + 0.02, mz - 0.1], [postX + 0.03, H + 0.026, 0.15], [postX + 0.032, H + 0.0, 0.012], [postX + 0.032, boxY - 0.19, 0.012], [postX + 0.05, boxY - 0.21, 0.062], [postX + 0.05, boxY - 0.14, 0.062]);
  cable(g, look, 0.0045, 0.03, [mx + 0.02, H + HAUL.y + 0.076, mz - 0.054], [mx + 0.02, H + HAUL.y + 0.076, mz - 0.075], [mx + 0.055, H + 0.05, mz - 0.09], [postX + 0.031, H + 0.03, 0.12], [postX + 0.03, H + 0.0, 0.0], [postX + 0.03, boxY - 0.19, 0.0], [postX - 0.05, boxY - 0.215, 0.062], [postX - 0.05, boxY - 0.14, 0.062]);

  fuse(g);
  const move = travel(spread);
  return { group: g, footprint: { x: 0.03, z: 0, w: 2, d: 1.25 }, from: v3(2.4, 1.5, 3.7), update(s, tick) { move(s, tick); lamp(s.state, tick); } };
};
