import * as T from "three";
import type { FarmLayout } from "../../farm-spatial";
import type { DeviceSpec } from "../stage-cues";
import { box, cyl, drawn, fuse, fx, live, M, metric, part, photo, pipe, plateOf, profile, route, turned, v3 } from "./kit";
import type { Opening, Pane } from "./openings";
import { CLEAR, dyed, farLooks, METAL, panesOf, roofVent, shadeScreen, sideVent } from "./openings";
import { HOUSE, RACK_AT, ROOM } from "./places";

/**
 * The house round the racks. The beds are what it is drawn for: its steel is as
 * slim as a greenhouse really has it, a sheet shows its milky side only from
 * within, so the walls behind the beds are whole and those in front of them are
 * glass, from wherever one looks. Its floor is y = 0 and the ground outside lies
 * a step lower. Fixed parts are the building and say nothing; what opens or
 * spreads is drawn from its own report.
 *
 * All of it is a handful of draws in two kinds of material, solid and clear,
 * each part dyed by itself: see farLooks.
 */

/** Half the floor of one bed, aisle and all: the beds stand 3.1 m apart along a row, the rows 4.5 m. */
const HALF_X = 1.55, HALF_Z = 2.25;

export type SiteTokens = { floor: T.Color; line: T.Color; fill: T.Color; run: T.Color; ink: T.Color; accent: T.Color; warn: T.Color; danger: T.Color };
export type ZoneLook = "plain" | "chosen" | "attention" | "danger";
export type Side = "back" | "front";

export type Site = {
  group: T.Group;
  paint: (tokens: SiteTokens) => void;
  zones: (looks: Map<string, ZoneLook>) => void;
  /** Roof vent, side vent and shade screen at the opening they report; anything else is left to its own model. */
  open: (zoneId: string, device: DeviceSpec) => void;
  /** Where a zone's opening or screen can be pressed, as it stands now. */
  boxes: { zoneId: string; target: string; box: T.Box3 }[];
  /** Beside the house at either end, level with the zone: its name stands at the one that is further out as it is seen. */
  nameAt: (zoneId: string, eye: T.Vector3) => T.Vector3[];
  zoneAt: (x: number, z: number) => string | null;
  sideOf: (zoneId: string) => Side;
  bounds: T.Box3;
  /** What a camera has to hold: the walls, the ridge over them and the plant room. Closer than the one box around all three. */
  shape: T.Box3[];
};

/* ------------------------------------------------------------ surfaces */

/** Floor paint after a few seasons of boots and trolleys. One copy covers 40 cm. */
const worn = () => drawn("floor-paint", 256, 256, (g, rand) => {
  g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) { const v = 170 + rand() * 60; g.fillStyle = `rgba(${v},${v},${v},${0.12 + rand() * 0.3})`; g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 16, 0.6 + rand() * 1.6); }
});

const PANEL = "#d8dcdc", SEAM = "#aeb4b5", CORE = "#b7ae98", DARK = "#2b3032", FOAM = "#43494b", PVC = "#8d969a", RUBBER = "#1f2223", GREY = "#7b8488";
type Point = [number, number, number];

export function buildSite(layout: FarmLayout): Site {
  const root = new T.Group(), { x0, x1, z0, z1, eaves, ridge } = HOUSE;
  const far = farLooks(), steel = far.steel as T.MeshStandardMaterial, clear = far.pane as T.MeshStandardMaterial;
  // Painted and moulded parts wear the metal's own picture on its plain corner, so they are drawn by the same program; so is the concrete, with its photograph.
  const coat = M.plastic("#ffffff", { map: steel.map, vertexColors: true, roughness: 0.55 }), stone = M.plastic("#ffffff", { map: photo("greenhouse-floor.jpg"), vertexColors: true, roughness: 0.92 });

  /** A block between two corners. From across the yard its edges need no breaking. */
  const block = (m: T.Material, a: Point, b: Point, tone: T.ColorRepresentation | number = 1, row: readonly [number, number] = METAL.plain) =>
    part(root, dyed(box(b[0] - a[0], b[1] - a[1], b[2] - a[2]), tone, row), m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  /** Gives cast concrete its shade and leaves the photograph where `metric` laid it. */
  const shaded = (geo: T.BufferGeometry, tone: number) => geo.setAttribute("color", new T.BufferAttribute(new Float32Array(geo.getAttribute("position").count * 3).fill(tone), 3));
  /** Cast concrete, its arrises broken, wearing the floor's picture where it lies, so the pattern runs on from pour to pour. */
  const cast = (xa: number, xb: number, ya: number, yb: number, za: number, zb: number, tone = 1, edge = 0.014) => {
    const w = (xb - xa) / 2 - edge, d = (zb - za) / 2 - edge, geo = plateOf(new T.Shape([[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => new T.Vector2(x, y))), yb - ya, edge);
    return part(root, shaded(metric(geo.rotateX(-Math.PI / 2).translate((xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2), 2.4), tone), stone);
  };
  const X = v3(0, 0, 0), Y = v3(0, 0, 0), Z = v3(0, 0, 0), basis = new T.Matrix4();
  /** A square tube from one point to another: `w` wide, `h` deep. `up` is the side its depth looks to. */
  const tube = (a: T.Vector3, b: T.Vector3, w: number, h = w, tone: T.ColorRepresentation | number = 1, m: T.Material = steel, up?: T.Vector3) => {
    const o = part(root, dyed(box(w, h, a.distanceTo(b)), tone), m);
    Z.copy(b).sub(a).normalize();
    X.copy(up ?? (Math.abs(Z.y) > 0.98 ? v3(0, 0, 1) : v3(0, 1, 0))).cross(Z).normalize();
    o.quaternion.setFromRotationMatrix(basis.makeBasis(X, Y.crossVectors(Z, X), Z));
    o.position.copy(a).add(b).multiplyScalar(0.5);
    return o;
  };
  const rod = (a: T.Vector3, b: T.Vector3, r: number, m: T.Material = steel, seg = 6, tone: T.ColorRepresentation | number = 1) => {
    const o = part(root, dyed(cyl(r, a.distanceTo(b), seg), tone), m);
    o.quaternion.setFromUnitVectors(v3(0, 1, 0), Z.copy(b).sub(a).normalize());
    o.position.copy(a).add(b).multiplyScalar(0.5);
    return o;
  };

  /** The plane the roof sheets lie in. */
  const roof = (z: number) => ridge - ((ridge - eaves) * Math.abs(z)) / z1, slope = Math.atan2(ridge - eaves, z1);
  /** A bay between two trusses is three panes wide. */
  const BAYS = 6, BAY = (x1 - x0) / BAYS, PANE = BAY / 3, frames = Array.from({ length: BAYS + 1 }, (_, i) => x0 + BAY * i), rows = [-4.5, 0, 4.5], drains = [-2.25, 2.25];

  /* ---------- floor: poured in bays, with a trench under each row of racks and a drain down each aisle */
  {
    const pit = 0.18, gully = 0.085, edgeX = 0.35, wide = z1 + edgeX, end = ROOM.x1 + edgeX, cuts = [...rows.map((z) => [z, pit]), ...drains.map((z) => [z, gully])] as [number, number][];
    const pours: [number, number, [number, number][]][] = [
      [x0 - edgeX, -8.95, []], [-8.95, frames[1], cuts], ...[1, 2, 3, 4].map((i) => [frames[i], frames[i + 1], cuts] as [number, number, [number, number][]]),
      [frames[5], 8.95, cuts], [8.95, x1 - 0.09, rows.map((z) => [z, pit])],
      [x1 - 0.09, 11.72, [[-3.55, 0.004], [0, pit], [3.55, 0.004]]], [11.72, end, [[-3.55, 0.004], [0, 0.004], [3.55, 0.004]]],
    ];
    pours.forEach(([a, b, cuts], i) => {
      let from = -wide;
      [...cuts].sort((p, q) => p[0] - q[0]).concat([[wide, 0]]).forEach(([z, half], k) => { cast(a + (i ? 0.004 : 0), b, -0.25, 0, from, z - half, 1 - ((i * 7 + k * 5) % 4) * 0.014); from = z + half; });
    });
    // Sealant in the joints between the bays; then what is seen at the bottom of the trenches.
    for (const x of [...frames.slice(1, 6), -8.95, 8.95]) for (let k = 0, z = -wide + 0.012; k < 6; k++) { const cut = [rows[0], drains[0], rows[1], drains[1], rows[2], wide + pit][k]; block(coat, [x - 0.004, -0.02, z], [x + 0.008, -0.007, cut - pit], "#8b9090"); z = cut + pit; }
    cast(x0 - edgeX + 0.03, end - 0.03, -0.31, -0.245, -wide + 0.03, wide - 0.03, 0.8);
    for (const z of drains) block(steel, [-8.93, -0.03, z - 0.082], [8.93, -0.002, z + 0.082], 0.9, METAL.slots);
    for (const z of rows) {
      const last = z ? x1 - 0.1 : 11.7;
      for (const s of [-1, 1]) block(steel, [-8.94, -0.05, z + s * 0.17 - 0.008], [last, 0.002, z + s * 0.17 + 0.008]);
      // Lids wherever someone walks: between the racks, round their ends, and across the yard to the plant room.
      for (const [a, b] of [[-8.94, -8.72], ...[-6.2, -3.1, 0, 3.1, 6.2].map((x) => [x - 0.62, x + 0.62]), [8.68, 9.24], ...(z ? [] : [[9.86, 11.03]])]) {
        const n = Math.max(1, Math.round((b - a) / 0.6));
        for (let k = 0; k < n; k++) block(steel, [a + ((b - a) * k) / n + 0.004, -0.012, z - 0.158], [a + ((b - a) * (k + 1)) / n - 0.004, -0.001, z + 0.158], 1, METAL.chequer);
      }
    }
    block(steel, [13.7, -0.01, -0.15], [14, 0.004, 0.15], 0.9, METAL.slots);
  }
  // It is stood on, and throws no shadow anyone would see.
  root.children.forEach((o) => { o.castShadow = false; });

  /* ---------- curb and footings */
  const door = { a: -8.3, b: -6.7 }, CURB = 0.24, out = 0.09;
  const curb = (xa: number, xb: number, za: number, zb: number) => cast(xa, xb, 0.001, CURB, za, zb, 0.95);
  curb(x0 - out, x1 + out, z0 - out, z0 + out);
  curb(x0 - out, door.a - 0.1, z1 - out, z1 + out);
  curb(door.b + 0.1, x1 + out, z1 - out, z1 + out);
  for (const x of [x0, x1]) curb(x - out, x + out, z0 + out, z1 - out);
  // The way in: a ramp from the yard up to the floor.
  const ramp = plateOf(new T.Shape([[0, -0.24], [0.95, -0.24], [0.95, -0.21], [0, -0.012]].map(([x, y]) => new T.Vector2(x, y))), 2, 0.01);
  part(root, shaded(metric(ramp.rotateY(-Math.PI / 2).translate((door.a + door.b) / 2, 0, z1 + 0.36), 2.4), 0.95), stone);
  // The kerb that holds the gravel round the house.
  for (const s of [-1, 1]) {
    cast(x0 - 0.35 - 0.58, ROOM.x1 + 0.35 + 0.58, -0.3, -0.175, s * (z1 + 0.89) - 0.04, s * (z1 + 0.89) + 0.04, 0.96, 0.012);
    cast((s < 0 ? x0 - 0.35 : ROOM.x1 + 0.35) + s * 0.54 - 0.04, (s < 0 ? x0 - 0.35 : ROOM.x1 + 0.35) + s * 0.54 + 0.04, -0.3, -0.175, z0 - 0.85, z1 + 0.85, 0.96, 0.012);
  }

  /* ---------- frame: posts on their footings, and what stands in the end walls */
  const TIE = 3.2, under = (z: number) => roof(z) - 0.075, RAIL = 1.8;
  for (const x of frames) for (const s of [-1, 1]) {
    cast(x - 0.13, x + 0.13, 0.001, CURB + 0.018, s * z1 - 0.13, s * z1 + 0.13, 0.92);
    block(steel, [x - 0.09, CURB + 0.018, s * z1 - 0.09], [x + 0.09, CURB + 0.03, s * z1 + 0.09]);
    tube(v3(x, CURB + 0.03, s * z1), v3(x, eaves - 0.12, s * z1), 0.07);
  }
  /** The two openings in the end wall. */
  const VENT = { half: 1.9, sill: 0.3, top: 1.75 }, FAN = { y: 1.5, half: 0.8 }, IN = 3.67;
  for (const s of [-1, 1]) {
    for (const z of [2.55, 6.45]) tube(v3(x0, CURB, s * z), v3(x0, z < 3 ? under(z) : TIE, s * z), 0.05);
    tube(v3(x0, RAIL, s * 2.58), v3(x0, RAIL, s * 6.42), 0.04);
    // The post on the inner side stands clear of the heater's duct, which comes through the wall at 3.2.
    for (const z of [IN, 5.8]) tube(v3(x1, CURB, s * z), v3(x1, under(z), s * z), 0.05);
    for (const y of [CURB + 0.02, 2.6]) tube(v3(x1, y, s * IN), v3(x1, y, s * 5.8), 0.04);
  }
  for (const x of [x0, x1]) tube(v3(x, CURB, 0), v3(x, under(0), 0), 0.05);
  tube(v3(x0, RAIL, z0 - 0.015), v3(x1, RAIL, z0 - 0.015), 0.035, 0.035);
  /** A flat frame standing across x, with the fan's square hole in it. */
  const framed = (w: number, y0: number, y1: number, depth: number, from = -w, to = w) => {
    const shape = new T.Shape([[from, y0], [to, y0], [to, y1], [from, y1]].map(([x, y]) => new T.Vector2(x, y))), h = FAN.half;
    shape.holes.push(new T.Path([[-h, FAN.y - h], [-h, FAN.y + h], [h, FAN.y + h], [h, FAN.y - h]].map(([x, y]) => new T.Vector2(x, y))));
    return plateOf(shape, depth).rotateY(Math.PI / 2);
  };
  for (const s of [-1, 1]) {
    part(root, dyed(framed(1.262, CURB + 0.045, 2.575, 0.05, s > 0 ? -1.262 : -FAN.half - 0.02, s > 0 ? FAN.half + 0.02 : 1.262), PANEL), coat, x1, 0, s * 4.5);
    part(root, dyed(framed(FAN.half + 0.055, FAN.y - FAN.half - 0.055, FAN.y + FAN.half + 0.055, 0.11)), steel, x1, 0, s * 4.5);
  }

  /* ---------- the way in: two leaves hung from a track in front of the wall */
  const DOOR = { z: z1 + 0.1, top: 2.36, mid: (door.a + door.b) / 2 };
  {
    const { z, top, mid } = DOOR;
    for (const x of [door.a - 0.045, door.b + 0.045]) tube(v3(x, 0.002, z1), v3(x, top + 0.09, z1), 0.06);
    tube(v3(-9.3, top + 0.1, z), v3(-5.7, top + 0.1, z), 0.06, 0.075, 1.05);
    block(steel, [door.a - 0.05, 0.001, z - 0.012], [door.b + 0.05, 0.012, z + 0.012]);
    for (const s of [-1, 1]) {
      const a = mid + s * 0.004, inner = a + s * 0.03, outer = mid + s * 0.81;
      for (const x of [inner, outer]) tube(v3(x, 0.03, z), v3(x, top, z), 0.05, 0.036, 1.05);
      for (const y of [0.075, 0.95, top - 0.03]) tube(v3(inner, y, z), v3(outer, y, z), 0.034, 0.06, 1.05);
      block(coat, [Math.min(inner, outer), 0.1, z - 0.009], [Math.max(inner, outer), 0.94, z + 0.009], PANEL);
      block(coat, [inner - 0.011, 0.98, z + 0.03], [inner + 0.011, 1.34, z + 0.05], DARK);
      block(coat, [a - 0.004, 0.04, z - 0.022], [a + 0.004, top - 0.01, z + 0.022], RUBBER);
    }
  }

  /* ---------- plant room: a lean-to of insulated panels, whole at its far corner and cut down toward the eye */
  const lean = (x: number) => 3.14 - (x - x1) * 0.14, LOW = 0.5, SIDE = 2.1;
  /** One panel: two steel skins on a foam core, which shows wherever it is cut. It stands across z ("x" runs along it) or across x. */
  const panel = (along: "x" | "z", at: number, a: number, b: number, ya: number, yb: number, tone: string = PANEL) => {
    const slab = (inset: number, depth: number, off: number, colour: string) => {
      const g = 0.002 + inset, geo = plateOf(new T.Shape([[a + g, 0.006 + inset], [b - g, 0.006 + inset], [b - g, yb - inset], [a + g, ya - inset]].map(([u, y]) => new T.Vector2(u, y))), depth).translate(0, 0, off);
      part(root, dyed(along === "x" ? geo.translate(0, 0, at) : geo.rotateY(-Math.PI / 2).translate(at, 0, 0), colour), coat);
    };
    slab(0, 0.007, 0.0465, tone); slab(0, 0.007, -0.0465, tone); slab(0.007, 0.086, 0, CORE);
    // The joint to the next one, as wide as it looks from outside: a finer one would only flicker.
    for (const s of [-1, 1]) if (along === "x") block(coat, [b - 0.007, 0.006, at + s * 0.0505 - 0.0007], [b + 0.007, yb - 0.004, at + s * 0.0505 + 0.0007], SEAM); else block(coat, [at + s * 0.0505 - 0.0007, 0.006, b - 0.007], [at + s * 0.0505 + 0.0007, yb - 0.004, b + 0.007], SEAM);
  };
  {
    const { x0: a, x1: b } = ROOM, pitch = (z1 - z0) / 12, whole = 2, cutZ = z0 + pitch * whole;
    for (let k = 0; k < 12; k++) {
      const from = z0 + pitch * k, to = from + pitch, up = k < whole;
      panel("z", a, k ? from : from - 0.05, k < 11 ? to : to + 0.05, up ? lean(a) - 0.13 : SIDE, up ? lean(a) - 0.13 : SIDE);
      panel("z", b, k ? from : from - 0.05, k < 11 ? to : to + 0.05, up ? lean(b) - 0.13 : LOW, up ? lean(b) - 0.13 : LOW);
    }
    for (let k = 0, w = (b - a - 0.1) / 3; k < 3; k++) { const from = a + 0.05 + w * k; panel("x", z0, from, from + w, lean(from) - 0.03, lean(from + w) - 0.03); }
    const gate = { a: 12.2, b: 13.4 };
    panel("x", z1, a + 0.05, gate.a, LOW, LOW);
    panel("x", z1, gate.b, b - 0.05, LOW, LOW);
    panel("x", z1, gate.a + 0.055, gate.b - 0.055, LOW, LOW, "#a9b0b0");
    for (const x of [gate.a + 0.027, gate.b - 0.027]) block(steel, [x - 0.025, 0.002, z1 - 0.06], [x + 0.025, LOW, z1 + 0.06]);
    // Flashing at the foot of the walls, where they are washed down.
    for (const [x, s] of [[a, -1], [a, 1], [b, -1], [b, 1]]) block(steel, [x + s * 0.053 - 0.002, 0.001, z0 + 0.06], [x + s * 0.053 + 0.002, 0.09, z1 - 0.06]);
    for (const s of [-1, 1]) block(steel, [a + 0.06, 0.001, z0 + s * 0.053 - 0.002], [b - 0.06, 0.09, z0 + s * 0.053 + 0.002]);
    // The steel of the bay that is left whole: posts, two rafters off the house, purlins, and the first strip of roof.
    tube(v3(x1 + 0.09, lean(x1) - 0.07, z0), v3(x1 + 0.09, lean(x1) - 0.07, -4.6), 0.05, 0.09);
    for (const z of [z0 + 0.11, cutZ + 0.03]) {
      tube(v3(x1 + 0.09, lean(x1 + 0.09) - 0.05, z), v3(b + 0.06, lean(b + 0.06) - 0.05, z), 0.045, 0.08);
      for (const x of [a + 0.1, b - 0.1]) tube(v3(x, 0.002, z), v3(x, lean(x) - 0.09, z), 0.06);
    }
    const lie = v3(0.14, 1, 0).normalize();
    for (const x of [x1 + 0.14, a - 0.3, 11.95, 12.85, 13.75, b + 0.02]) tube(v3(x, lean(x) + 0.017, z0 - 0.04), v3(x, lean(x) + 0.017, cutZ + 0.1), 0.04, 0.045, 1, steel, lie);
    for (const [h, t, tone] of [[0.044, 0.006, PANEL], [0.078, 0.066, CORE], [0.112, 0.006, PANEL]] as const) {
      const c = (x: number) => v3(x, lean(x) + h, z0 + 0.52), inset = tone === CORE ? 0.007 : 0;
      tube(c(x1 + 0.03 + inset), c(b + 0.16 - inset), 1.2 - inset * 2, t, tone, coat, lie);
    }
  }

  /* ---------- mains: flow and return in foam, feed water in PVC, from the plant room to a run under each row of racks */
  {
    // Stepped, so each can leave the run without crossing the one beside it. `z` is its place in the trenches.
    const mains = [{ in: 9.36, off: 11.55, y: 0.3, z: 0.115, r: 0.032, tone: PVC }, { in: 9.47, off: 11.44, y: 0.4455, z: 0, r: 0.047, tone: FOAM }, { in: 9.58, off: 11.33, y: 0.57, z: -0.115, r: 0.047, tone: FOAM }], END = 6.15;
    const run = (points: T.Vector3[], r: number, tone: string, bend = r * 2.2) => part(root, dyed(pipe(route(points, bend), r, 9), tone), coat);
    for (const m of mains) {
      const deep = -0.119 + m.r, sleeve = m.tone === FOAM ? DARK : GREY;
      run([v3(m.off, m.y, m.z), v3(m.off, deep, m.z), v3(-8.8, deep, m.z)], m.r, m.tone);
      run([v3(m.in, m.y, m.z), v3(m.in, deep, m.z)], m.r, m.tone);
      run([v3(m.off, m.y, -END), v3(m.off, m.y, END)], m.r, m.tone);
      for (const s of [-1, 1]) {
        const z = s * (4.5 - m.z);
        run([v3(m.in, m.y, 0), v3(m.in, m.y, z), v3(m.in, deep, z), v3(-8.8, deep, z)], m.r, m.tone);
        rod(v3(m.off, m.y, s * (END - 0.01)), v3(m.off, m.y, s * (END + 0.02)), m.r + 0.006, coat, 10, m.tone);
        // A shut-off where the row leaves the run: body, stem and lever.
        const vz = s * 3.72 + m.z * 0.6;
        rod(v3(m.in, m.y, vz - 0.07), v3(m.in, m.y, vz + 0.07), m.r + 0.014, coat, 10, "#5b656a");
        block(coat, [m.in - 0.012, m.y + m.r, vz - 0.012], [m.in + 0.012, m.y + m.r + 0.045, vz + 0.012], DARK);
        block(coat, [m.in - 0.013, m.y + m.r + 0.04, vz - 0.02], [m.in + 0.013, m.y + m.r + 0.052, vz + 0.15], DARK);
        // Joints in the lagging.
        for (const [x, places] of [[m.in, [0.95, 2.05, 3.15]], [m.off, [1, 2.2, 3.4, 4.6, 5.8]]] as const) for (const p of places) rod(v3(x, m.y, s * p - 0.02), v3(x, m.y, s * p + 0.02), m.r + 0.005, coat, 9, sleeve);
      }
      for (const x of [m.in, m.off]) rod(v3(x, m.y, m.z - m.r * 1.9), v3(x, m.y, m.z + m.r * 1.9), m.r + 0.006, coat, 10, m.tone);
    }
    // Each pump set is fed and gives back under the floor: a branch of the feed main goes down beside it.
    for (const s of [-1, 1]) {
      const [feed] = mains, z = s * 1.4 - 0.2, x = feed.off + 0.17;
      run([v3(feed.off, feed.y, z), v3(x, feed.y, z), v3(x, -0.02, z)], 0.025, PVC, 0.06);
      rod(v3(feed.off, feed.y, z - 0.06), v3(feed.off, feed.y, z + 0.06), feed.r + 0.008, coat, 10, PVC);
      rod(v3(x, 0.001, z), v3(x, 0.008, z), 0.045, coat, 10, DARK);
    }
    // The chillers' two pipes come off the wall side of the machine and meet the run here.
    for (const s of [-1, 1]) {
      const z = s * 5.6 + 0.189, [, cold, warm] = mains;
      for (const [m, y] of [[cold, cold.y], [warm, 0.891]] as const) {
        run(y === m.y ? [v3(11.6, y, z), v3(m.off, y, z)] : [v3(11.6, y, z), v3(m.off, y, z), v3(m.off, m.y, z)], 0.042, FOAM, 0.11);
        rod(v3(11.572, y, z), v3(11.612, y, z), 0.049, coat, 10, DARK);
        rod(v3(m.off, m.y, z - 0.085), v3(m.off, m.y, z + 0.085), m.r + 0.004, coat, 10, FOAM);
      }
    }
    /** What carries the run: an upright with an arm under each pipe, on the floor or on the wall. */
    const carry = (x: number, z: number, to: "in" | "off") => {
      const s = to === "in" ? -1 : 1;
      block(steel, [x - 0.02, to === "in" ? 0.002 : 0.14, z - 0.02], [x + 0.02, 0.64, z + 0.02]);
      for (const m of mains) block(steel, [Math.min(x, m[to] + s * 0.05), m.y - m.r - 0.03, z - 0.018], [Math.max(x, m[to] + s * 0.05), m.y - m.r - 0.001, z + 0.018]);
    };
    for (const s of [-1, 1]) { for (const z of [0.55, 1.75, 2.95, 4.12]) carry(9.645, s * z, "in"); for (const z of [0.6, 1.8, 3, 4.2, 5.4]) carry(11.172, s * z, "off"); }
  }

  /* ---------- over the beds: trusses, purlins, ridge and gutters. Slim, and without a shadow, which would lie on the crop as a net */
  const below = root.children.length;
  {
    // Two rafters, a tie, and in each half one strut under the rafter's middle with a stay from its foot to the ridge: nothing more is needed over fourteen metres.
    const STRUT = 3.6, FOOT = 2.5, PURLINS = [2.13, 4.65], VDEPTH = 0.05;
    for (const x of frames) {
      tube(v3(x, TIE, z0 + 0.03), v3(x, TIE, z1 - 0.03), 0.03, 0.045);
      for (const s of [-1, 1]) {
        tube(v3(x, under(z1 - 0.03), s * (z1 - 0.03)), v3(x, under(0), 0), 0.04, 0.06);
        rod(v3(x, under(STRUT), s * STRUT), v3(x, TIE, s * FOOT), 0.014);
        rod(v3(x, under(0), 0), v3(x, TIE, s * FOOT), 0.014);
      }
    }
    for (const s of [-1, 1]) {
      const lie = v3(0, Math.cos(slope), s * Math.sin(slope));
      for (const z of PURLINS) tube(v3(x0 - 0.05, roof(z) - 0.024, s * z), v3(x1 + 0.05, roof(z) - 0.024, s * z), 0.028, VDEPTH - 0.008, 1, steel, lie);
    }
    tube(v3(x0 - 0.06, ridge - 0.03, 0), v3(x1 + 0.06, ridge - 0.03, 0), 0.04, 0.06);
    const cap = plateOf(new T.Shape([[-0.085, -0.024], [0, -0.004], [0.085, -0.024], [0.085, -0.016], [0, 0.006], [-0.085, -0.016]].map(([x, y]) => new T.Vector2(x, y))), x1 - x0 + 0.16);
    part(root, dyed(cap.rotateY(Math.PI / 2), 1.08), steel, 0, ridge, 0);
    // The gutter is the beam of the eave: what the posts carry and the roof sheets end in.
    const trough: [number, number][] = [[-0.045, 3.3], [-0.045, 3.19], [-0.02, 3.17], [0.07, 3.17], [0.095, 3.2], [0.095, 3.28], [0.108, 3.28], [0.108, 3.288], [0.087, 3.288], [0.087, 3.204], [0.066, 3.178], [-0.016, 3.178], [-0.037, 3.194], [-0.037, 3.3]];
    for (const s of [-1, 1]) {
      const at = (o: number) => s * (z1 + o), edge = (list: [number, number][], len: number) => dyed(profile(list.map(([o, y]) => [-at(o), y]), len).rotateY(Math.PI / 2), 1.06);
      part(root, edge(trough, x1 - x0 + 0.24), steel);
      for (const x of [x0 - 0.12, x1 + 0.12]) part(root, edge(trough.slice(0, 6), 0.008), steel, x, 0, 0);
      for (const x of [x0 + 0.2, x1 - 0.2]) {
        rod(v3(x, 3.17, at(0.03)), v3(x, 3.05, at(0.05)), 0.035, coat, 8, PVC);
        rod(v3(x, 3.06, at(0.05)), v3(x, -0.02, at(0.05)), 0.035, coat, 8, PVC);
        part(root, dyed(turned([[0.06, 0], [0.06, 0.03], [0.036, 0.05]], 10), DARK), coat, x, 0, at(0.05));
        for (const y of [0.9, 2.2]) block(steel, [x - 0.045, y - 0.012, Math.min(at(0.03), at(0.09))], [x + 0.045, y + 0.012, Math.max(at(0.03), at(0.09))]);
      }
    }
  }
  root.children.slice(below).forEach((o) => { o.castShadow = false; });

  /* ---------- openings and screens. The first zone works the back half of the house, the last the front half, as on the plan */
  const cell = new Map(layout.beds.flatMap((b) => { const at = RACK_AT.get(b.id); return at ? [[`${at.x.toFixed(2)}:${at.z.toFixed(2)}`, b.zone_id] as const] : []; }));
  const zoneOf = (x: number, z: number) => cell.get(`${x.toFixed(2)}:${z.toFixed(2)}`) ?? null;
  const first = zoneOf(-7.75, -4.5), sideOf = (zoneId: string): Side => (zoneId === first ? "back" : "front");
  const boxes: Site["boxes"] = [], works = new Map<string, { o: Opening; boxes: { box: T.Box3; off: number }[] }>(), panes: Pane[] = [];
  /** `copies` are the places along the opening's own x where the same thing stands again, moved by the same drive. */
  const fit = (zoneId: string, target: string, o: Opening, at: T.Vector3, turn: number, copies = [0]) => {
    o.group.position.copy(at);
    o.group.rotation.y = turn;
    root.add(o.group);
    o.group.updateMatrixWorld(true);
    o.panes?.forEach((p) => { p.at.forEach((v) => v.applyMatrix4(o.group.matrixWorld)); panes.push(p); });
    const own = copies.map((off) => ({ box: new T.Box3(), off }));
    works.set(`${zoneId}:${target}`, { o, boxes: own });
    boxes.push(...own.map(({ box }) => ({ zoneId, target, box })));
  };
  // The roof vents fill five panes between the fourth truss and the last bar but one.
  const SASH = { from: frames[4], panes: 5, depth: 2.1 }, sideX = x0 - 0.065, starts = frames.slice(0, BAYS).map((x) => x - x0);
  for (const zone of layout.zones) {
    const back = sideOf(zone.id) === "back", s = back ? -1 : 1, long = SASH.panes * PANE;
    fit(zone.id, "roof_vent", roofVent({ length: long - 0.03, depth: SASH.depth, slope, detail: "far" }, far), v3(SASH.from + long / 2, ridge + 0.02, 0.05 * s), back ? Math.PI : 0);
    fit(zone.id, "side_vent", sideVent({ width: VENT.half * 2, height: VENT.top - VENT.sill, detail: "far" }, far), v3(sideX, VENT.sill, 4.5 * s), Math.PI / 2);
    fit(zone.id, "shade_curtain", shadeScreen({ span: BAY - 0.06, depth: z1 - 0.4, detail: "far", bays: starts }, far), v3(x0 + 0.03, TIE - 0.045, (z1 / 2) * s), 0, starts);
  }

  /* ---------- glass and film */
  {
    /** One sheet both ways: glass toward the outside, milky toward the inside. `p` as seen from outside. */
    const wall = (p: Pane["at"], from: number, to: number) => {
      const [a, b, c, d] = p;
      panes.push({ at: [b, a, d, c], u: [to, from], row: CLEAR.wall, a: 0.92 }, { at: [a, b, c, d], u: [from, to], row: CLEAR.glass, a: 0.5 });
    };
    const SILL = CURB + 0.01, HEAD = 3.2, along = (x: number) => (x - x0) / PANE;
    const long = (z: number, xa: number, xb: number, ya: number, yb: number) => { const [l, r] = z < 0 ? [xb, xa] : [xa, xb]; wall([v3(l, ya, z), v3(r, ya, z), v3(r, yb, z), v3(l, yb, z)], along(l), along(r)); };
    long(z0 - 0.05, x0, x1, SILL, HEAD);
    long(z1 + 0.05, x0, door.a - 0.04, SILL, HEAD);
    long(z1 + 0.05, door.b + 0.04, x1, SILL, HEAD);
    long(z1 + 0.05, door.a - 0.04, door.b + 0.04, DOOR.top + 0.14, HEAD);
    // The end walls, from post to post, each stretch in whole panes, up to the roof line.
    const end = (x: number, stretches: [number, number, number, number][]) => stretches.forEach(([za, zb, y, n]) => { const [l, r] = x > 0 ? [zb, za] : [za, zb]; wall([v3(x, y, l), v3(x, y, r), v3(x, roof(r), r), v3(x, roof(l), l)], 0, n); });
    const both = (list: [number, number, number, number][]) => list.flatMap(([a, b, y, n]): [number, number, number, number][] => [[a, b, y, n], [-b, -a, y, n]]);
    end(sideX, both([[0, 2.55, SILL, 2], [2.55, 6.45, VENT.top + 0.05, 4], [6.45, z1, SILL, 1]]));
    end(x1 + 0.03, both([[0, IN, SILL, 3], [IN, 5.8, 2.62, 2], [5.8, z1, SILL, 1]]));
    // The roof, open where the vents lie.
    const lap = z1 + 0.08, tail = SASH.from + SASH.panes * PANE, seen = 0.42;
    for (const s of [-1, 1]) for (const [xa, xb, za, zb] of [[x0 - 0.05, SASH.from, 0.03, SASH.depth + 0.04], [tail, x1 + 0.05, 0.03, SASH.depth + 0.04], [x0 - 0.05, x1 + 0.05, SASH.depth + 0.04, lap]]) {
      const [l, r] = s > 0 ? [xa, xb] : [xb, xa], at: Pane["at"] = [v3(l, roof(zb) + 0.004, s * zb), v3(r, roof(zb) + 0.004, s * zb), v3(r, roof(za) + 0.004, s * za), v3(l, roof(za) + 0.004, s * za)], [a, b, c, d] = at;
      panes.push({ at, u: [along(l), along(r)], row: CLEAR.glass, a: seen }, { at: [b, a, d, c], u: [along(r), along(l)], row: CLEAR.glass, a: seen });
    }
    // The lights of the door.
    for (const s of [-1, 1]) { const x = DOOR.mid + s * 0.42, w = 0.36, [a, b, c, d] = [v3(x - w, 0.98, DOOR.z), v3(x + w, 0.98, DOOR.z), v3(x + w, DOOR.top - 0.06, DOOR.z), v3(x - w, DOOR.top - 0.06, DOOR.z)]; for (const at of [[a, b, c, d], [b, a, d, c]] as Pane["at"][]) panes.push({ at, u: [0.1, 0.9], row: CLEAR.glass, a: 1 }); }
    live(part(root, panesOf(panes), clear)).renderOrder = 1;
  }
  // What moves stays by itself; all the rest becomes one piece for each material.
  fuse(root);

  /* ---------- the yard it stands in: a strip of gravel under the eaves, then packed ground that runs out into the page */
  const YARD = { x0: x0 - 0.35, x1: ROOM.x1 + 0.35, z: z1 + 0.35, y: -0.2 }, gravel = M.plastic("#ffffff", { map: photo("bed-gravel.webp"), vertexColors: true, roughness: 0.95 }), earth = M.plastic("#ffffff", { map: photo("greenhouse-floor.jpg"), vertexColors: true, transparent: true, roughness: 0.96 });
  {
    // Only where it fades does the ground need more than a corner.
    const REACH = 4.6, STEPS = 7, rim = (a: number, b: number) => [...Array.from({ length: STEPS + 1 }, (_, i) => a - REACH + (REACH * i) / STEPS), ...Array.from({ length: STEPS + 1 }, (_, i) => b + (REACH * i) / STEPS)];
    const xs = rim(YARD.x0, YARD.x1), zs = rim(-YARD.z, YARD.z), pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
    zs.forEach((z, j) => xs.forEach((x, i) => {
      const away = Math.hypot(Math.max(0, YARD.x0 - x, x - YARD.x1), Math.max(0, Math.abs(z) - YARD.z));
      pos.push(x, YARD.y - 0.012, z); uv.push(x / 2.4, z / 2.4); col.push(1, 1, 1, 1 - T.MathUtils.smoothstep(away, 0.6, REACH));
      if (i && j) { const k = j * xs.length + i, up = k - xs.length; idx.push(up - 1, k - 1, k, up - 1, k, up); }
    }));
    const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("color", new T.Float32BufferAttribute(col, 4)).setAttribute("uv", new T.Float32BufferAttribute(uv, 2)).setAttribute("normal", new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(idx);
    const ground = fx(part(root, geo, earth));
    ground.receiveShadow = ground.userData.solid = true;
    ground.renderOrder = -1;
    const w = 0.5, ring = new T.Shape([[YARD.x0 - w, -YARD.z - w], [YARD.x1 + w, -YARD.z - w], [YARD.x1 + w, YARD.z + w], [YARD.x0 - w, YARD.z + w]].map(([x, z]) => new T.Vector2(x, z)));
    ring.holes.push(new T.Path([[YARD.x0 + 0.02, -YARD.z + 0.02], [YARD.x0 + 0.02, YARD.z - 0.02], [YARD.x1 - 0.02, YARD.z - 0.02], [YARD.x1 - 0.02, -YARD.z + 0.02]].map(([x, z]) => new T.Vector2(x, z))));
    fx(part(root, shaded(metric(new T.ShapeGeometry(ring).rotateX(-Math.PI / 2).translate(0, YARD.y, 0), 1.7), 1), gravel)).castShadow = false;
  }

  /* ---------- zones: the floor each covers, edged in paint as it is on the plan */
  const LINE = 0.05, INSET = 0.17, flat: number[] = [], spans = new Map<string, { fields: [number, number]; lines: [number, number] }>();
  for (const zone of layout.zones) {
    const next = new Map<string, { to: [number, number]; dir: [number, number] }[]>(), key = ([x, z]: [number, number]) => `${x.toFixed(2)}:${z.toFixed(2)}`, start = flat.length / 3;
    for (const id of zone.bed_ids) {
      const at = RACK_AT.get(id);
      if (!at) continue;
      const own = (i: number, j: number) => zoneOf(at.x + i * HALF_X * 2, at.z + j * HALF_Z * 2) === zone.id, corner = (i: number, j: number): [number, number] => [at.x + i * HALF_X, at.z + j * HALF_Z], pad = (i: number, j: number) => (own(i, j) ? 0 : INSET + LINE);
      // Round each cell with its floor on the left hand; a side shared with the same zone is no edge.
      for (const [i, j, from, to] of [[0, 1, corner(-1, 1), corner(1, 1)], [1, 0, corner(1, 1), corner(1, -1)], [0, -1, corner(1, -1), corner(-1, -1)], [-1, 0, corner(-1, -1), corner(-1, 1)]] as const)
        if (!own(i, j)) next.set(key(from), [...(next.get(key(from)) ?? []), { to, dir: [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])] }]);
      const a = at.x - HALF_X + pad(-1, 0), b = at.x + HALF_X - pad(1, 0), c = at.z - HALF_Z + pad(0, -1), d = at.z + HALF_Z - pad(0, 1), y = 0.003;
      flat.push(a, y, d, b, y, d, b, y, c, a, y, d, b, y, c, a, y, c);
    }
    const edge = flat.length / 3;
    while (next.size) {
      // Follow the outline until it closes, keeping only its corners.
      const [begin] = next.keys(), loop: { at: [number, number]; dir: [number, number] }[] = [];
      let here = begin.split(":").map(Number) as [number, number], dir: [number, number] = [0, 0];
      for (;;) {
        const ways = next.get(key(here));
        if (!ways) break;
        // Two corners of a zone that only touch are two outlines: turn left there.
        const pick = Math.max(0, ways.findIndex((w) => dir[1] * w.dir[0] - dir[0] * w.dir[1] > 0)), [way] = ways.splice(pick, 1);
        if (!ways.length) next.delete(key(here));
        if (way.dir[0] !== dir[0] || way.dir[1] !== dir[1]) loop.push({ at: here, dir: way.dir });
        dir = way.dir;
        here = way.to;
      }
      if (loop.length > 1 && loop[0].dir[0] === dir[0] && loop[0].dir[1] === dir[1]) loop.shift();
      const moved = (i: number, by: number) => { const q = loop[i % loop.length], p = loop[(i + loop.length - 1) % loop.length]; return [q.at[0] + (q.dir[1] + p.dir[1]) * by, 0.004, q.at[1] - (q.dir[0] + p.dir[0]) * by]; };
      loop.forEach((_, i) => { const [a, b, c, d] = [moved(i, INSET), moved(i + 1, INSET), moved(i + 1, INSET + LINE), moved(i, INSET + LINE)]; flat.push(...a, ...b, ...c, ...a, ...c, ...d); });
    }
    spans.set(zone.id, { fields: [start, edge], lines: [edge, flat.length / 3] });
  }
  // Paint is on the floor and in its light: one flat shape for all of it, dyed by what each zone has to say. What is not said is not there.
  const paintGeo = metric(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(flat, 3)).setAttribute("normal", new T.Float32BufferAttribute(flat.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))), dye = new T.Float32BufferAttribute(new Float32Array((flat.length / 3) * 4), 4);
  const marks = fx(part(root, paintGeo.setAttribute("color", dye), M.plastic("#ffffff", { map: worn(), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.9 })));
  marks.receiveShadow = true;
  marks.renderOrder = -0.9;

  const shift = v3(0, 0, 0), set = (work: { o: Opening; boxes: { box: T.Box3; off: number }[] }, level: number) => {
    work.o.set(level);
    work.o.group.updateWorldMatrix(true, false);
    for (const { box, off } of work.boxes) box.copy(work.o.reach).translate(shift.set(off, 0, 0)).applyMatrix4(work.o.group.matrixWorld);
  };
  works.forEach((w) => set(w, 0));

  const shape = [
    new T.Box3(v3(x0 - 0.35, -0.25, z0 - 0.35), v3(x1 + 0.35, eaves, z1 + 0.35)),
    new T.Box3(v3(x0, eaves, -0.3), v3(x1, ridge + 0.3, 0.3)),
    new T.Box3(v3(ROOM.x0 - 0.2, -0.25, z0 - 0.35), v3(ROOM.x1 + 0.35, SIDE, z1 + 0.35)),
    // The gravel round it and the kerb that holds it.
    new T.Box3(v3(x0 - 0.97, -0.3, z0 - 0.97), v3(ROOM.x1 + 0.97, -0.17, z1 + 0.97)),
  ];
  let tokens: SiteTokens | null = null, dark = false, marked = new Map<string, ZoneLook>(), said = "";
  const ink = new T.Color(), pour = ([from, to]: [number, number], a: number) => { for (let i = from; i < to; i++) dye.setXYZW(i, ink.r, ink.g, ink.b, a); };
  const recolour = () => {
    if (!tokens) return;
    for (const [id, { fields, lines }] of spans) {
      const look = marked.get(id) ?? "plain";
      // White floor paint, unless there is something to say. A colour is purer and deeper by day and lifted by night, so a line this thin is read at any hour.
      if (look === "plain") ink.setScalar(dark ? 0.42 : 1); else ink.copy(look === "danger" ? tokens.danger : look === "attention" ? tokens.warn : tokens.accent).offsetHSL(0, dark ? 0 : 0.3, 0).multiplyScalar(dark ? 1.35 : 0.85);
      pour(lines, look === "plain" ? 0.9 : 1);
      // A deep blue over pale warm concrete turns violet: there the tint leans a little to green, so what is seen is the page's own blue.
      // A zone with something to say has a breath of its colour on the floor too: on a small view the line alone is a hair.
      if (look === "danger" || look === "attention") ink.copy(look === "danger" ? tokens.danger : tokens.warn);
      else ink.copy(tokens.accent).offsetHSL(dark ? 0 : -0.035, 0, dark ? 0 : 0.05);
      pour(fields, look === "chosen" ? 0.26 : look === "plain" ? 0 : 0.12);
    }
    dye.needsUpdate = true;
  };
  return {
    group: root,
    paint(next) {
      tokens = next;
      dark = next.fill.getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
      // The floor takes the page's concrete, less its cast. Steel is new zinc by day, a pale matt grey; by night it stays under the beds, which are what is looked at.
      stone.color.copy(next.floor).multiply(new T.Color(1.03, 1.055, 1.09)).multiplyScalar(dark ? 1.5 : 1.12);
      if (dark) stone.color.lerp(new T.Color().setScalar((stone.color.r + stone.color.g + stone.color.b) / 3), 0.4);
      // By night the yard only just parts from the page, or it would shine round the house like a lamp.
      earth.color.copy(stone.color).multiply(new T.Color(0.93, 1, 1.05)).multiplyScalar(dark ? 0.2 : 0.93);
      gravel.color.copy(next.floor).multiply(new T.Color(0.96, 1, 1.1)).multiplyScalar(dark ? 0.8 : 1.35);
      steel.color.set(dark ? "#8b9498" : "#d3dadd");
      coat.color.setScalar(dark ? 0.62 : 1);
      // By day the page is as pale as a sheet: a breath of the green-blue of glass on edge is what parts the far walls from it.
      clear.color.set(dark ? "#7f8a8e" : "#dee7ea");
      recolour();
    },
    zones(next) {
      const now = [...next].join(";");
      if (now === said) return;
      said = now;
      marked = next;
      recolour();
    },
    open(zoneId, device) {
      const work = works.get(`${zoneId}:${device.target}`);
      if (work) set(work, T.MathUtils.clamp((device.percent ?? (device.on ? 100 : 0)) / 100, 0, 1));
    },
    boxes,
    nameAt: (zoneId, eye) => {
      const s = sideOf(zoneId) === "back" ? -1 : 1, along = Math.abs(eye.z) < Math.abs(eye.x) * 0.5, behind = !along && Math.sign(eye.z) !== s;
      // The zone further off is named at its eaves: on the floor its name would lie over the racks in front of it. Seen from an end, both stand at their own long wall.
      const y = behind ? eaves + 0.4 : 0, z = along ? s * (z1 + 0.8) : s * 4.5;
      return [v3(x0 - (behind ? 0.3 : 0.75), y, z), v3(ROOM.x1 + (behind ? 0.3 : 0.75), y, z)];
    },
    zoneAt(x, z) {
      for (const b of layout.beds) { const at = RACK_AT.get(b.id); if (at && Math.abs(at.x - x) <= HALF_X && Math.abs(at.z - z) <= HALF_Z) return b.zone_id; }
      return null;
    },
    sideOf,
    bounds: shape.reduce((all, b) => all.union(b), new T.Box3()),
    shape,
  };
}
