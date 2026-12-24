import * as T from "three";
import type { Tick } from "./cues";
import { box, boundsOf, cyl, cylX, cylZ, drawn, fuse, fx, group, join, live, M, metric, part, photo, pipe, profile, route, seeded, sign, turned, v3 } from "./kit";

/** What is reported for the bed: lamps 0 to 1, wetness of the gravel 0 to 1, whether water is being given. The far rack shows the lamps only: at a tray ten pixels high the rest cannot be told. */
export type BedLook = { lamp: number; wet: number; pump: boolean };
export type RackTier = { tier: number; /** Everything of this tier: tray, gravel, water line, lamp. Hidden as one, from the top down, when a lower tier is looked at closely; what `update` draws for all tiers at once follows it. */ group: T.Group; /** The gravel: plants stand on max.y. */ bed: T.Box3 };
export type Rack = { group: T.Group; tiers: RackTier[]; bounds: T.Box3; update: (look: BedLook, tick: Tick) => void };
/** Measured from the farm's own racks, in metres: length along x, depth along z. Every lamp hangs the same 0.268 above its gravel, so a grown plant fits under it on the top tier too. */
export const RACK = { length: 1.8, depth: 0.9, top: 2.22, foot: 0.14, tiers: 4, surface: [0.586, 0.986, 1.386, 1.786], lamp: [0.854, 1.254, 1.654, 2.054], tray: { length: 1.64, depth: 0.76, rim: 0.018 }, gravel: { length: 1.59, depth: 0.71 } };

/**
 * Where `planted` plants were set out on one tier, in the order they are taken
 * out again: so the first `n` of them are the ones still standing. As many rows
 * as keep a plant about as far from its neighbour along the tray as across it,
 * every other row half a step along, so no seat is left empty at the end.
 */
export function seats(planted: number): { x: number; z: number }[] {
  const { length, depth } = RACK.gravel, rows = Math.max(1, Math.round(Math.sqrt((planted * depth) / length))), out: { x: number; z: number }[] = [];
  const base = Math.floor(planted / rows), more = planted - base * rows, even = more === 0;
  // The rows with one plant more are the outer ones, or every other one, so that the odd plants spread too.
  const long = new Set(Array.from({ length: rows }, (_, r) => r).sort((a, b) => (a % 2) - (b % 2) || a - b).slice(0, more));
  for (let r = 0; r < rows; r++) {
    const n = base + (long.has(r) ? 1 : 0), step = length / n, shift = even && rows > 1 ? (r % 2 ? 0.2 : -0.2) * step : 0;
    for (let c = 0; c < n; c++) out.push({ x: (c + 0.5) * step - length / 2 + shift, z: ((r + 0.5) / rows - 0.5) * depth });
  }
  // Harvest works from one end of the tray to the other.
  return out.sort((a, b) => a.x - b.x || a.z - b.z);
}

/* ------------------------------------------------------------ shapes of a rack */

/** A box with its edges broken for a sixth of the triangles of `rbox`: each side keeps its own normals and the light rolls over the narrow faces between them. */
function slab(w: number, h: number, d: number, r = 0.0016): T.BufferGeometry {
  const half = [w / 2, h / 2, d / 2], pos: number[] = [], nor: number[] = [], idx: number[] = [], e = Math.min(r, ...half.map((v) => v * 0.9));
  const at = (s: number[], axis: number) => (((s[0] + 1) / 2) * 4 + ((s[1] + 1) / 2) * 2 + (s[2] + 1) / 2) * 3 + axis;
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) for (let axis = 0; axis < 3; axis++) [x, y, z].forEach((s, k) => { pos.push(s * (half[k] - (k === axis ? 0 : e))); nor.push(k === axis ? s : 0); });
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), out = new T.Vector3();
  const tri = (i: number, j: number, k: number) => {
    a.fromArray(pos, i * 3); b.fromArray(pos, j * 3).sub(a); c.fromArray(pos, k * 3).sub(a);
    out.fromArray(nor, i * 3).add(a.fromArray(nor, j * 3)).add(a.fromArray(nor, k * 3));
    if (b.cross(c).dot(out) > 0) idx.push(i, j, k); else idx.push(i, k, j);
  };
  const quad = (i: number, j: number, k: number, l: number) => { tri(i, j, k); tri(i, k, l); };
  for (let u = 0; u < 3; u++) {
    const v = (u + 1) % 3, w3 = (u + 2) % 3, sg = (su: number, sv: number, sw: number) => { const s = [0, 0, 0]; s[u] = su; s[v] = sv; s[w3] = sw; return s; };
    for (const s of [-1, 1]) {
      quad(at(sg(s, -1, -1), u), at(sg(s, 1, -1), u), at(sg(s, 1, 1), u), at(sg(s, -1, 1), u));
      for (const q of [-1, 1]) quad(at(sg(s, q, -1), u), at(sg(s, q, -1), v), at(sg(s, q, 1), v), at(sg(s, q, 1), u));
    }
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(at([x, y, z], 0), at([x, y, z], 1), at([x, y, z], 2));
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return metric(geo);
}

/** A square post, standing on y = 0, with a row of slots punched in each side: real holes over a dark core, so they keep their depth close up. `cut` names the quarter turns whose slots also show the edge of the sheet. */
function upright(w: number, h: number, cut: number[]): { shell: T.BufferGeometry; core: T.BufferGeometry } {
  const r = 0.003, half = w / 2 - r, face = new T.Shape([new T.Vector2(-half, 0), new T.Vector2(half, 0), new T.Vector2(half, h), new T.Vector2(-half, h)]);
  for (let y = 0.035; y < h - 0.03; y += 0.05) {
    const slot = new T.Path();
    slot.absarc(0, y + 0.0075, 0.0045, 0, Math.PI, false);
    slot.absarc(0, y - 0.0075, 0.0045, Math.PI, Math.PI * 2, false);
    slot.closePath();
    face.holes.push(slot);
  }
  const front = new T.ShapeGeometry(face, 2).translate(0, 0, w / 2), wall: number[] = [], nor: number[] = [], idx: number[] = [];
  // The cut edge of the sheet, two millimetres deep.
  for (const hole of face.holes) {
    const pts = hole.getPoints(2), n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[i + 1], k = wall.length / 3, len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;
      wall.push(a.x, a.y, w / 2, b.x, b.y, w / 2, b.x, b.y, w / 2 - 0.0022, a.x, a.y, w / 2 - 0.0022);
      for (let j = 0; j < 4; j++) nor.push(-(b.y - a.y) / len, (b.x - a.x) / len, 0);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const lips = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(wall, 3)).setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  lips.setIndex(idx);
  const edge = new T.CylinderGeometry(r, r, h, 3, 1, true, 0, Math.PI / 2).translate(half, h / 2, half), side = join([front, edge]);
  return { shell: metric(join([0, 1, 2, 3].flatMap((k) => (cut.includes(k) ? [side, lips] : [side]).map((geo) => geo.clone().rotateY((k * Math.PI) / 2))))), core: box(w - 0.0044, h - 0.004, w - 0.0044).translate(0, h / 2, 0) };
}

/** A section carried round a rounded rectangle: the wall and rolled rim of a moulded tray. Each point is [in or out from the outline, height], from the outside bottom over the rim and down the inside. */
function moulded(section: [number, number][], length: number, depth: number, r: number, seg: number): T.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], turn: [number, number, number, number][] = [];
  for (let q = 0; q < 4; q++) for (let i = 0; i <= seg; i++) { const a = (q + i / seg) * (Math.PI / 2), c = Math.cos(a), s = Math.sin(a); turn.push([(q === 0 || q === 3 ? 1 : -1) * (length / 2 - r), (q < 2 ? 1 : -1) * (depth / 2 - r), c, s]); }
  const flat = section.slice(1).map(([o, y], i) => { const dx = o - section[i][0], dy = y - section[i][1], l = Math.hypot(dx, dy); return { n: new T.Vector2(dy / l, -dx / l), l }; });
  flat.forEach((f, i) => {
    // Neighbouring faces that turn a little share a normal, mostly that of the longer one: flats stay flat and the narrow faces between them turn the light. A sharp fold stays sharp.
    const soft = (m?: { n: T.Vector2; l: number }) => (m && m.n.dot(f.n) > 0.2 ? m.n.clone().multiplyScalar(m.l ** 2).addScaledVector(f.n, f.l ** 2).normalize() : f.n), ends = [soft(flat[i - 1]), soft(flat[i + 1])], k = pos.length / 3;
    turn.forEach(([cx, cz, c, s]) => [section[i], section[i + 1]].forEach(([o, y], e) => { pos.push(cx + (r + o) * c, y, cz + (r + o) * s); nor.push(c * ends[e].x, ends[e].y, s * ends[e].x); }));
    turn.forEach((_, j) => { const a = k + j * 2, b = k + ((j + 1) % turn.length) * 2; idx.push(a, a + 1, b, b, a + 1, b + 1); });
  });
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return metric(geo);
}

/** A small hexagon head on its washer: `boltHead` with the sides nobody sees left out. */
const screw = (r: number) => join([new T.CylinderGeometry(r * 2, r * 2.1, r * 0.35, 10, 1, true).translate(0, r * 0.17, 0), new T.CircleGeometry(r * 2, 10).rotateX(-Math.PI / 2).translate(0, r * 0.35, 0), new T.CylinderGeometry(r * 1.5, r * 1.65, r * 1.1, 6, 1, true).translate(0, r * 0.88, 0), new T.CircleGeometry(r * 1.5, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6 + Math.PI / 3).translate(0, r * 1.43, 0)]);
/** A washed river stone, the half of it that is out of the bed. */
function pebble(): T.BufferGeometry {
  const ico = new T.IcosahedronGeometry(1, 0), p = ico.getAttribute("position"), pos: number[] = [];
  for (let i = 0; i < p.count; i += 3) if (p.getY(i) + p.getY(i + 1) + p.getY(i + 2) > -0.4) for (let k = 0; k < 3; k++) pos.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
  ico.dispose();
  return new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("normal", new T.Float32BufferAttribute(pos, 3));
}

/** Light on the gravel under three bars: brightest below each, gone before the rim. */
const lampPool = (bars: number[]) => drawn("rack-lamp-pool", 128, 64, (g) => {
  const img = g.createImageData(128, 64), { length, depth } = RACK.gravel;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
    const px = Math.abs(((x + 0.5) / 128 - 0.5) * length), pz = ((y + 0.5) / 64 - 0.5) * depth, k = (y * 128 + x) * 4;
    const across = bars.reduce((sum, z) => sum + 1 / (1 + ((pz - z) / 0.13) ** 2), 0) / 1.5, along = 1 - T.MathUtils.smoothstep(px, length * 0.36, length * 0.5), rim = 1 - T.MathUtils.smoothstep(Math.abs(pz), depth * 0.4, depth * 0.5);
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255 * Math.min(1, across) * along * rim; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}, { colour: false, repeat: false });

/** Where the emitters keep the gravel wet while water is given: a dark patch as wide as a hand under each. */
const soaked = (at: { x: number; z: number }[]) => drawn("rack-soaked", 512, 256, (g) => {
  const { length, depth } = RACK.gravel, r = (0.05 / length) * 512;
  g.fillStyle = "#fff"; g.fillRect(0, 0, 512, 256);
  g.globalCompositeOperation = "multiply";
  for (const { x, z } of at) {
    const cx = (x / length + 0.5) * 512, cy = (z / depth + 0.5) * 256, fade = g.createRadialGradient(cx, cy, r * 0.35, cx, cy, r);
    fade.addColorStop(0, "#7d7f80"); fade.addColorStop(0.6, "#a4a6a7"); fade.addColorStop(1, "#fff");
    g.fillStyle = fade; g.fillRect(cx - r, cy - r * 1.13, r * 2, r * 2.26);
  }
}, { colour: false, repeat: false });
/** Arrows for the pipes that carry water, as on marking tape, pointing along u. */
const arrows = () => drawn("rack-arrows", 128, 64, (g) => {
  g.fillStyle = "#fff";
  g.beginPath(); g.moveTo(38, 6); g.lineTo(70, 6); g.lineTo(94, 32); g.lineTo(70, 58); g.lineTo(38, 58); g.lineTo(62, 32); g.closePath(); g.fill();
});
/** A sleeve of arrows round a pipe, `pitch` metres from one to the next and `around` side by side. */
function sleeve(path: T.CurvePath<T.Vector3>, r: number, pitch: number, around: number): T.BufferGeometry {
  const R = r * 1.012 + 0.0006, geo = pipe(path, R, 16), uv = geo.getAttribute("uv") as T.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 0.4) / pitch, (uv.getY(i) * 0.4 * around) / (Math.PI * 2 * R));
  return geo;
}

/**
 * The far rack is one draw with one material: this picture carries its gravel in
 * the upper half, and below it plain white for all that is painted (left) and
 * for the lamps (right). `glow` is the same sheet as it gives light: the lamps
 * whole, the gravel by what falls on it, the frame not at all.
 */
const FRAME_UV = 0.25, LAMP_UV = 0.75;
const farSheet = (glow: boolean) => drawn(glow ? "rack-far-glow" : "rack-far", 256, 256, (g, rand) => {
  g.fillStyle = glow ? "#000" : "#fff"; g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#fff"; g.fillRect(128, 128, 128, 128);
  g.fillStyle = glow ? "#56544c" : "#7e7a72"; g.fillRect(0, 0, 256, 124);
  if (!glow) for (let i = 0; i < 6200; i++) { g.fillStyle = `#${STONES[Math.floor(rand() * STONES.length)].clone().multiplyScalar(0.78 + rand() * 0.5).getHexString()}`; g.beginPath(); g.ellipse(rand() * 256, rand() * 123, 0.8 + rand() * 1.1, 0.7 + rand() * 0.7, rand() * 3, 0, Math.PI * 2); g.fill(); }
});

/**
 * Gravel that never repeats. The photograph is only a hand and a half wide and
 * would show as rows along a tray of 1.6 m, so it is laid in patches seven
 * centimetres across, each turned and shifted its own way; where patches meet,
 * the lighter stone lies on top, so no edge is seen.
 */
function strewn(m: T.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <bumpmap_pars_fragment>", `#include <bumpmap_pars_fragment>
      vec3 patchAt(vec2 at, vec2 id, vec2 gx, vec2 gy) {
        vec2 h = fract(sin(vec2(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)))) * 4758.5453);
        float a = h.x * 6.2832, c = cos(a), s = sin(a);
        mat2 turn = mat2(c, s, -s, c);
        return textureGrad(map, turn * at + h.yx * 7.0, turn * gx, turn * gy).rgb;
      }
      vec3 gravelAt(vec2 at, vec2 gx, vec2 gy) {
        vec2 k = mat2(1.0, 0.0, -0.57735, 1.1547) * at * 6.4, id = floor(k), f = fract(k);
        float up = step(1.0, f.x + f.y);
        vec3 w = up > 0.5 ? vec3(f.x + f.y - 1.0, 1.0 - f.y, 1.0 - f.x) : vec3(1.0 - f.x - f.y, f.y, f.x);
        vec3 a = patchAt(at, id + up, gx, gy), b = patchAt(at, id + vec2(up, 1.0 - up), gx, gy), c = patchAt(at, id + vec2(1.0 - up, up), gx, gy);
        w = pow(w, vec3(6.0)) * (vec3(a.g, b.g, c.g) + 0.04);
        return (a * w.x + b * w.y + c * w.z) / (w.x + w.y + w.z);
      }`)
      .replace("#include <map_fragment>", `vec2 gx = dFdx(vMapUv), gy = dFdy(vMapUv);
      vec3 stones = gravelAt(vMapUv, gx, gy);
      diffuseColor.rgb *= stones;`)
      .replace("#include <normal_fragment_maps>", `normal = perturbNormalArb(-vViewPosition, normal, bumpScale * (vec2(gravelAt(vMapUv + gx, gx, gy).r, gravelAt(vMapUv + gy, gx, gy).r) - stones.r), faceDirection);`);
  };
  m.customProgramCacheKey = () => "gravel";
  return m;
}

/** How a layer changes what is under it without touching how solid the picture is there. */
const over = (src: T.BlendingSrcFactor, dst: T.BlendingDstFactor): T.MeshBasicMaterialParameters => ({ transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: src, blendDst: dst, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor });

/* ------------------------------------------------------------ the rack */

const STEEL = new T.Color("#dde1e0"), TRAY = new T.Color("#f1f3f1"), PE = new T.Color("#1e2224"), PVC = new T.Color("#8d969a"), DARK = new T.Color("#32393c"), CORE = new T.Color("#1b1f21"), BOX = new T.Color("#c9cecf"), OPAL = new T.Color("#c3c8c9"), ALU = new T.Color("#dfe3e4"), ZINC = new T.Color("#bfc5c7");
const STONES = ["#7d8285", "#5d656b", "#a59f93", "#bcb7ab", "#8f8272", "#cbc8bf", "#4d555b", "#a98f73", "#8a8f90"].map((c) => new T.Color(c));
/** What the photograph is multiplied by: dry, it is taken back from brown to grey; wet, stones are darker and their colour deeper. */
const DRY = new T.Color(0.97, 1, 1.06), WET = new T.Color(0.4, 0.385, 0.38), DAMP = DRY.clone().lerp(WET, 0.5), WATER = "#79c4ff";
/** Neutral white, 4000 K. */
const LIGHT = "#fffaf3";
/** Posts from the middle; the tray's body below the gravel, and its rim above it. */
const X = RACK.length / 2 - 0.02, Z = RACK.depth / 2 - 0.02, BODY = 0.072, RIM = RACK.tray.rim;
/** LED bars and drip lines, across the tray. */
const BARS = [-0.29, 0, 0.29], LINES = [-0.118, 0.118], DROPS = 3;
/** How far the drip line runs above the gravel, on its stakes; where it starts and ends; and its emitters, eight to a line. */
const LINE_UP = 0.055, HEAD = RACK.tray.length / 2 - 0.055, TAIL = -RACK.gravel.length / 2 + 0.05;
const EMITTERS = LINES.flatMap((z) => Array.from({ length: 8 }, (_, n) => ({ x: HEAD - 0.095 - (n * (HEAD - TAIL - 0.17)) / 7, z })));

/**
 * What lies over all tiers at once, each a single draw: the lamps' light on the
 * gravel and, while water is given, the arrows on its pipes, the drops and the
 * wet patches. All of it runs from the lowest tier up, so when the upper ones
 * make way the rest is simply drawn less far. At rest a pipe is a plain pipe.
 */
function flowing(root: T.Group, sleeves: T.BufferGeometry[]) {
  const { length, depth } = RACK.gravel, sheets = join(RACK.surface.map((y) => new T.PlaneGeometry(length, depth).rotateX(-Math.PI / 2).translate(0, y + 0.0075, 0))), tape = arrows().clone(), m = new T.Matrix4();
  const lay = <O extends T.Mesh>(o: O, order: number) => { o.renderOrder = order; root.add(fx(o)); return o; };
  tape.needsUpdate = true;
  const pool = new T.MeshBasicMaterial({ map: lampPool(BARS), color: "#000000", ...over(T.DstColorFactor, T.OneFactor) }), shine = lay(new T.Mesh(sheets, pool), 2);
  shine.position.y = 0.0012;
  const soak = lay(new T.Mesh(sheets, new T.MeshBasicMaterial({ map: soaked(EMITTERS), ...over(T.ZeroFactor, T.SrcColorFactor) })), 1);
  // The riser comes first, it is always there; then the two lines of each tier.
  const flow = lay(new T.Mesh(join(sleeves), new T.MeshBasicMaterial({ map: tape, color: WATER, transparent: true, depthWrite: false, opacity: 0.95 })), 2), reach = sleeves.map((geo) => geo.index!.count);
  const each = EMITTERS.length * DROPS, drops = lay(new T.InstancedMesh(new T.OctahedronGeometry(1, 0).scale(0.003, 0.0052, 0.003), new T.MeshBasicMaterial({ color: WATER, transparent: true, opacity: 0.95, depthWrite: false }), each * RACK.surface.length), 3);
  drops.frustumCulled = false;
  return (lamp: number, pump: boolean, tiers: number, tick: Tick) => {
    sheets.setDrawRange(0, tiers * 6);
    shine.visible = lamp > 0;
    pool.color.setScalar(lamp * 1.5);
    soak.visible = flow.visible = drops.visible = pump;
    if (!pump) return;
    flow.geometry.setDrawRange(0, reach.slice(0, 1 + tiers * LINES.length).reduce((sum, n) => sum + n, 0));
    if (!tick.still) tape.offset.x = (tape.offset.x - tick.dt * 2) % 1;
    drops.count = tiers * each;
    for (let i = 0; i < drops.count; i++) {
      const tier = Math.floor(i / each), n = Math.floor((i % each) / DROPS), { x, z } = EMITTERS[n], from = RACK.surface[tier] + LINE_UP - 0.022, to = RACK.surface[tier] + 0.003;
      // A drop gathers at the emitter, lets go and falls faster and faster.
      const t = (n * 0.37 + tier * 0.21 + (i % DROPS) / DROPS + (tick.still ? 0 : tick.clock * 0.9)) % 1, grown = Math.min(1, t / 0.35), fall = Math.max(0, (t - 0.35) / 0.65);
      drops.setMatrixAt(i, m.makeScale(grown, grown * (1 + fall * 0.5), grown).setPosition(x, from + (to - from) * fall * fall, z));
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}

export function buildRack(o: { /** The bed's name on its number plate, as the screen writes it. */ label: string; detail: "near" | "far" }): Rack {
  const near = o.detail === "near", root = new T.Group(), rand = seeded(o.label);
  /*
   * Near, three materials carry all of it that is not gravel: painted or moulded, bare metal, and the lamp covers, the last two
   * one program. The colour of a part sits in its corners. Far, a single one does it all.
   */
  const paint = near ? M.paint("#ffffff", { vertexColors: true, roughness: 0.5 }) : new T.MeshStandardMaterial({ map: farSheet(false), emissiveMap: farSheet(true), emissive: LIGHT, emissiveIntensity: 0, vertexColors: true, roughness: 0.6 });
  const metal = near ? M.alu({ color: "#ffffff", vertexColors: true }) : paint, opal = near ? M.lit(LIGHT, { color: "#ffffff", roughness: 0.42, vertexColors: true }) : paint;
  const stones = near ? photo("bed-gravel.webp") : null, gravel = stones ? strewn(new T.MeshStandardMaterial({ map: stones, bumpMap: stones, bumpScale: 2.2, vertexColors: true, roughness: 0.92 })) : paint, loose = near ? new T.MeshStandardMaterial({ roughness: 0.82 }) : null;
  paint.name = "frame"; if (near) { opal.name = "lamp"; gravel.name = "gravel"; }
  const dye = (geo: T.BufferGeometry, hue: T.Color, u = FRAME_UV) => {
    const n = geo.getAttribute("position").count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) hue.toArray(c, i * 3);
    if (!near) geo.setAttribute("uv", new T.BufferAttribute(new Float32Array(n * 2).map((_, i) => (i % 2 ? 0.25 : u)), 2));
    return geo.setAttribute("color", new T.BufferAttribute(c, 3));
  };
  const add = (to: T.Object3D, geo: T.BufferGeometry, hue: T.Color, x = 0, y = 0, z = 0, m: T.Material = paint) => {
    const o = part(to, dye(geo, hue), m, x, y, z);
    // Bare metal is lamp channels, clips and bolts: under a film roof light comes from all over, and their thin shadows would only rake the gravel into rows.
    if (near && m === metal) o.castShadow = false;
    return o;
  };
  const bar = (w: number, h: number, d: number, r?: number) => (near ? slab(w, h, d, r) : box(w, h, d)), round = near ? 14 : 5;
  /** A pipe through these points; from afar its elbows are plain corners. */
  const line = (points: T.Vector3[], r: number, bend = 0.05, seg = round) => (near ? pipe(route(points, bend), r, seg) : join(points.slice(1).map((p, i) => pipe(route([points[i], p]), r, seg))));
  /** A bolt head whose shank points at -`dir`. */
  const bolt = (to: T.Object3D, at: T.Vector3, dir: T.Vector3, r = 0.004) => { add(to, screw(r), ZINC, at.x, at.y, at.z, metal).quaternion.setFromUnitVectors(v3(0, 1, 0), dir); };

  /* ---- posts, end frames, base and top: what stays when a tier is lifted out of view */
  const top = RACK.top - 0.008, base = 0.215, crown = RACK.top - 0.036, inner = Z - 0.02;
  for (const x of [-X, X]) for (const z of [-Z, Z]) {
    if (near) { const post = upright(0.04, top - RACK.foot, [z > 0 ? 0 : 2, x > 0 ? 1 : 3]); add(root, post.shell, STEEL, x, RACK.foot, z); add(root, post.core, CORE, x, RACK.foot + 0.002, z); } else add(root, box(0.04, top - RACK.foot, 0.04), STEEL, x, (top + RACK.foot) / 2, z);
    add(root, bar(0.0405, 0.012, 0.0405, 0.003), DARK, x, RACK.top - 0.006, z);
    // Levelling foot: a swivel pad on a threaded stem, locked under the post's foot plate.
    if (near) add(root, slab(0.05, 0.005, 0.05), STEEL, x, RACK.foot - 0.0025, z);
    add(root, near ? turned([[0, 0], [0.041, 0], [0.044, 0.003], [0.044, 0.01], [0.039, 0.016], [0.02, 0.022], [0.017, 0.034], [0, 0.036]], 20) : cyl(0.044, 0.018, 6, 0.034).translate(0, 0.009, 0), DARK, x, 0, z);
    add(root, near ? cyl(0.009, 0.105, 12) : cyl(0.012, 0.13, 4, 0.012, true), ZINC, x, near ? 0.085 : 0.078, z, metal);
    if (near) for (const y of [0.044, 0.126]) add(root, new T.CylinderGeometry(0.0165, 0.0165, 0.012, 6), ZINC, x, y, z, metal);
  }
  for (const s of [-1, 1]) {
    // Rungs: at the base, at every lamp (the bars are clipped to them) and at the top.
    for (const y of [base, ...RACK.lamp.map((l) => l + 0.018), crown]) {
      add(root, bar(0.02, y === base || y === crown ? 0.03 : 0.02, inner * 2, 0.002), STEEL, s * X, y, 0);
      if (near) for (const z of [-1, 1]) add(root, slab(0.024, 0.004, 0.006, 0.0018), STEEL, s * X, y - (y === base || y === crown ? 0.016 : 0.011), z * (inner - 0.003));
    }
    const a = v3(s * X, base + 0.02, -inner), b = v3(s * X, RACK.lamp[0] + 0.006, inner), brace = add(root, bar(0.004, a.distanceTo(b) - 0.01, 0.028, 0.0012), STEEL);
    brace.position.copy(a).add(b).multiplyScalar(0.5);
    brace.quaternion.setFromUnitVectors(v3(0, 1, 0), b.sub(a).normalize());
  }
  /** A long beam from post to post, hooked into the slots at each end with a pin that locks it. */
  const beam = (to: T.Object3D, y: number, s: number, h: number, low = 0.024) => {
    add(to, bar((X - 0.02) * 2 - 0.004, h, 0.025, 0.003), STEEL, 0, y, s * (Z - 0.002));
    if (!near) return;
    for (const e of [-1, 1]) {
      add(to, slab(0.034, h + low * 2, 0.003, 0.0012), STEEL, e * (X - 0.002), y, s * (Z + 0.0218));
      add(to, slab(0.003, h + low * 2, 0.036, 0.0012), STEEL, e * (X - 0.0218), y, s * (Z - 0.001));
      bolt(to, v3(e * X, y + h / 2 + low * 0.45, s * (Z + 0.0234)), v3(0, 0, s), 0.003);
      bolt(to, v3(e * X, y - h / 2 - low * 0.45, s * (Z + 0.0234)), v3(0, 0, s), 0.003);
    }
  };
  for (const s of [-1, 1]) { beam(root, base, s, 0.04, 0.02); beam(root, crown, s, 0.036, 0.0); }
  const cross = near ? [-0.66, -0.22, 0.22, 0.66] : [-0.4, 0.4];
  // The top frame's own cross bars, from which the highest lamps hang.
  for (const x of [-0.22, 0.22]) add(root, bar(0.025, 0.02, (Z - 0.0145) * 2), STEEL, x, crown + 0.006, 0);

  /* ---- water: a riser out of the floor with a branch for each tier, and the drain back into it */
  const rx = X + 0.03, rz = 0.15, riser = route([v3(rx, 0, rz), v3(rx, RACK.surface[3] + LINE_UP + 0.05, rz)]);
  add(root, pipe(riser, 0.0125, round), PVC);
  const dx = -X - 0.034, dz = 0.2, low = 0.078, drain = [v3(dx, RACK.surface[3] - 0.052 + 0.03, dz), v3(dx, low, dz), v3(0.76, low - 0.006, dz), v3(0.76, 0, dz)];
  add(root, line(drain, 0.016), PVC);
  if (near) {
    add(root, cyl(0.0155, 0.02, 16), PVC, rx, RACK.surface[3] + LINE_UP + 0.045, rz);
    for (const [x, z, r] of [[rx, rz, 0.0125], [0.76, dz, 0.016]] as const) add(root, turned([[r, 0.012], [r + 0.004, 0.012], [r + 0.018, 0.003], [r + 0.019, 0]].reverse() as [number, number][], 20), PVC, x, 0, z);
    add(root, cyl(0.0195, 0.014, 18), PVC, dx, RACK.surface[3] - 0.02, dz);
    // Saddles under the return pipe, and clips that hold the riser and the drain to the rungs.
    for (const x of [-0.42, 0.3]) { add(root, slab(0.05, 0.008, 0.09, 0.002), PVC, x, 0.004, dz); add(root, slab(0.022, 0.052, 0.03, 0.003), PVC, x, 0.032, dz); add(root, cylX(0.0195, 0.022, 18), PVC, x, low - 0.003, dz); }
    const clip = (x: number, y: number, z: number, r: number, s: number) => { add(root, cyl(r + 0.0025, 0.016, 18), DARK, x, y, z); add(root, slab(Math.abs(x) - X - 0.008, 0.016, r * 1.5, 0.002), DARK, s * (X + 0.01 + (Math.abs(x) - X - 0.01) / 2), y, z); };
    for (const y of [base, ...RACK.lamp.slice(0, 3).map((l) => l + 0.018)]) { clip(rx, y, rz, 0.0125, 1); clip(dx, y, dz, 0.016, -1); }
    for (const [y, r, at, z] of [...RACK.surface.map((s) => [s + LINE_UP, 0.0125, rx, rz] as const), ...RACK.surface.map((s) => [s - 0.052, 0.016, dx, dz] as const)]) {
      add(root, cyl(r + 0.0035, 0.05, 18), PVC, at, y, z);
      for (const e of [-1, 1]) add(root, cyl(r + 0.0052, 0.006, 18), PVC, at, y + e * 0.022, z);
    }
  }

  /* ---- power: a conduit from the floor with a joint box beside each driver */
  const cx = X + 0.021, cz = -0.262;
  add(root, line([v3(cx, 0, cz), v3(cx, RACK.lamp[3] + 0.03, cz)], 0.009), BOX);
  if (near) add(root, turned([[0.024, 0], [0.024, 0.004], [0.012, 0.01], [0.009, 0.01]], 18), BOX, cx, 0, cz);

  /* ---- tiers */
  const stone = near ? pebble() : null;
  const sleeves = near ? [sleeve(riser, 0.0125, 0.085, 3)] : [];
  const tiers = RACK.surface.map((y, i): RackTier => {
    const g = near ? live(group(root)) : group(root), lamp = RACK.lamp[i], { length: TL, depth: TD } = RACK.tray, { length: GL, depth: GD } = RACK.gravel;

    /* Beams, and the cross bars that hang on them and carry the tray. */
    for (const s of [-1, 1]) beam(g, y - 0.043, s, 0.034);
    for (const x of cross) {
      add(g, bar(0.025, 0.02, (Z - 0.02) * 2), STEEL, x, y - BODY - 0.0105, 0);
      if (near) for (const s of [-1, 1]) { add(g, slab(0.03, 0.072, 0.003, 0.0012), STEEL, x, y - 0.0585, s * (Z - 0.0165)); add(g, slab(0.03, 0.003, 0.02, 0.0012), STEEL, x, y - 0.0242, s * (Z - 0.0075)); }
    }

    /* The tray: one moulding with drafted walls and a rolled rim, full of gravel. */
    const wall = (TL - GL) / 2, shape: [number, number][] = near
      ? [[-0.05, -BODY], [-0.042, -BODY], [-0.0385, -BODY + 0.0012], [-0.036, -BODY + 0.004], [-wall + 0.003, 0], [-wall + 0.004, 0.0035], [-0.0035, 0.0045], [-0.0032, -0.0075], [-0.001, -0.0085], [0, -0.0072], [0, 0.0135], [-0.0012, 0.0166], [-0.0045, RIM], [-wall + 0.0042, RIM], [-wall + 0.0012, 0.0168], [-wall, 0.0138], [-wall - 0.002, -0.014]]
      : [[-0.04, -BODY], [-wall + 0.003, 0], [0, -0.007], [0, RIM], [-wall, RIM], [-wall, -0.004]];
    add(g, moulded(shape.map(([a, h]) => [a, h + y]), TL, TD, 0.05, near ? 6 : 1), TRAY);
    add(g, new T.PlaneGeometry(TL - 0.1, TD - 0.1).rotateX(Math.PI / 2), TRAY, 0, y - BODY, 0);

    /* Gravel: the photograph at its real size on a bed that is not quite level, with loose stones on it. */
    const sheet = new T.PlaneGeometry(GL + 0.002, GD + 0.002, near ? 34 : 1, near ? 15 : 1).rotateX(-Math.PI / 2), p = sheet.getAttribute("position"), uv = sheet.getAttribute("uv"), shade = new Float32Array(p.count * 3), ou = rand() * 60, ov = rand() * 60, rc = 0.024;
    for (let k = 0; k < p.count; k++) {
      let x = p.getX(k), z = p.getZ(k);
      if (!near) {
        // Turned about from tier to tier, so four trays above each other are not four times the same picture.
        uv.setXY(k, 0.5 + ((i % 2 ? -x : x) / GL) * 0.96, 0.76 + ((i > 1 ? -z : z) / GD) * 0.45);
        DAMP.toArray(shade, k * 3);
        continue;
      }
      const ex = Math.abs(x) - (GL / 2 - rc), ez = Math.abs(z) - (GD / 2 - rc), far = Math.hypot(ex, ez);
      if (ex > 0 && ez > 0 && far > rc) { x = Math.sign(x) * (GL / 2 - rc + (ex / far) * rc); z = Math.sign(z) * (GD / 2 - rc + (ez / far) * rc); }
      p.setXYZ(k, x, (rand() - 0.5) * 0.0028, z);
      uv.setXY(k, x / 0.45 + ou, z / 0.45 + ov);
      // Washed and raked unevenly: light and dark patches a hand wide, and dimmer against the wall.
      const v = 0.98 + 0.09 * Math.sin(x * 7.1 + i * 2 + z * 3) * Math.cos(z * 9.3 - i + x * 2.2) - 0.16 * Math.max(0, 1 - Math.min(GL / 2 - Math.abs(x), GD / 2 - Math.abs(z)) / 0.03);
      shade.fill(v, k * 3, k * 3 + 3);
    }
    sheet.setAttribute("color", new T.BufferAttribute(shade, 3));
    sheet.computeVertexNormals();
    part(g, sheet, gravel, 0, y, 0).castShadow = !near;
    if (stone && loose) {
      const spots: { x: number; z: number; r: number }[] = [];
      for (const [len, across, turn] of [[GL, GD, 0], [GD, GL, 1]] as const) for (const s of [-1, 1]) for (let u = -len / 2 + 0.014; u < len / 2 - 0.012; u += 0.011 + rand() * 0.007) { const v = s * (across / 2 - 0.004 - rand() * 0.016), r = 0.005 + rand() * 0.0035; spots.push(turn ? { x: v, z: u, r } : { x: u, z: v, r }); }
      for (let n = 0; n < 270; n++) spots.push({ x: (rand() - 0.5) * (GL - 0.05), z: (rand() - 0.5) * (GD - 0.05), r: 0.0045 + rand() * 0.0045 });
      const many = new T.InstancedMesh(stone, loose, spots.length), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), tone = new T.Color();
      spots.forEach(({ x, z, r }, n) => {
        m.compose(v3(x, y + r * 0.12, z), q.setFromEuler(e.set((rand() - 0.5) * 0.7, rand() * 6.28, (rand() - 0.5) * 0.7)), v3(r * (1 + rand() * 0.5), r * (0.62 + rand() * 0.3), r * (0.75 + rand() * 0.3)));
        many.setMatrixAt(n, m);
        many.setColorAt(n, tone.copy(STONES[Math.floor(rand() * STONES.length)]).multiplyScalar(0.8 + rand() * 0.35));
      });
      many.receiveShadow = true;
      g.add(many);
    }

    /* Drain: a spigot through the end wall, into the tee on the drain pipe. */
    add(g, line([v3(-TL / 2 + 0.034, y - 0.052, dz), v3(dx + 0.012, y - 0.052, dz)], 0.0125), PVC);
    if (near) {
      add(g, cylX(0.021, 0.006, 20), DARK, -TL / 2 + 0.03, y - 0.05, dz);
      add(g, new T.CylinderGeometry(0.019, 0.019, 0.011, 6).rotateZ(Math.PI / 2), PVC, -TL / 2 + 0.022, y - 0.052, dz);
      add(g, cylX(0.016, 0.014, 16), PVC, dx + 0.022, y - 0.052, dz);
    }

    /* Water in: tee, ball valve, a hose to the head of the tray and two drip lines on stakes. */
    const wy = y + LINE_UP, hx = HEAD, hz = -0.02, end = TAIL;
    add(g, line([v3(rx, wy, near ? rz - 0.092 : rz), v3(rx, wy, hz), v3(hx, wy, hz)], 0.008, 0.03), PE);
    add(g, line([v3(hx, wy, LINES[0]), v3(hx, wy, LINES[1])], 0.008), PE);
    const lines = LINES.map((z) => route([v3(hx, wy, z), v3(end, wy, z)]));
    lines.forEach((path, l) => {
      const z = LINES[l];
      add(g, pipe(path, 0.008, near ? 12 : 4), PE);
      if (!near) return;
      add(g, cylX(0.0105, 0.022, 12), PE, end + 0.004, wy, z);
      add(g, join([cylX(0.011, 0.03, 14), cylZ(0.0108, 0.022, 14)]), PE, hx, wy, z);
      for (const x of [0.52, 0, -0.52]) { add(g, cyl(0.0024, LINE_UP + 0.012, 6), PE, x, y + (LINE_UP - 0.012) / 2, z + 0.0115); add(g, slab(0.014, 0.012, 0.0265, 0.003), PE, x, wy, z + 0.0015); }
      sleeves.push(sleeve(path, 0.008, 0.07, 2));
    });
    if (near) {
      add(g, cylZ(0.0128, 0.02, 16), PVC, rx, wy, rz - 0.022);
      for (const z of [rz - 0.034, rz - 0.078]) add(g, new T.CylinderGeometry(0.0165, 0.0165, 0.013, 8).rotateX(Math.PI / 2), PVC, rx, wy, z);
      add(g, cylZ(0.0135, 0.04, 18), PVC, rx, wy, rz - 0.056);
      add(g, cylZ(0.0105, 0.016, 14), PE, rx, wy, rz - 0.092);
      add(g, cylX(0.006, 0.014, 12), PVC, rx + 0.019, wy, rz - 0.056);
      add(g, slab(0.0045, 0.012, 0.052, 0.002), DARK, rx + 0.0275, wy, rz - 0.07);
      add(g, cylZ(0.0108, 0.024, 14), PE, hx, wy, hz);
      // Emitters pushed into the line from below, and the drops that fall from them.
      for (const { x, z } of EMITTERS) { add(g, cyl(0.0072, 0.009, 10), DARK, x, wy - 0.0105, z); add(g, cyl(0.0022, 0.006, 6), DARK, x, wy - 0.018, z); }
    }

    /* Light: three bars, an aluminium channel over an opal cover, each clipped to the rungs of both end frames. */
    const led = 1.55, fins: [number, number][] = [[-0.02, 0], [-0.02, 0.0125], [-0.0185, 0.014], [-0.0125, 0.014], [-0.0115, 0.0095], [-0.0065, 0.0095], [-0.0055, 0.014], [0.0055, 0.014], [0.0065, 0.0095], [0.0115, 0.0095], [0.0125, 0.014], [0.0185, 0.014], [0.02, 0.0125], [0.02, 0]];
    for (const z of BARS) {
      const body = add(g, near ? profile(fins.map(([a, b]): [number, number] => [a, b]).reverse(), led) : box(0.04, 0.014, led), ALU, 0, lamp + (near ? 0.008 : 0.015), z, metal);
      body.rotation.y = Math.PI / 2;
      const cover = near ? new T.CylinderGeometry(1, 1, led - 0.004, 10, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2).scale(1, 0.0205, 0.0188) : box(led, 0.02, 0.036);
      part(g, dye(cover, OPAL, LAMP_UV), opal, 0, near ? lamp + 0.0078 : lamp - 0.002, z).castShadow = !near;
      if (!near) continue;
      for (const s of [-1, 1]) {
        add(g, slab(0.007, 0.031, 0.043, 0.003), BOX, s * (led / 2 + 0.002), lamp + 0.0065, z);
        // The clip: a strap from the channel over the rung.
        add(g, slab(0.166, 0.0028, 0.022, 0.001), ZINC, s * 0.8195, lamp + 0.0296, z, metal);
        add(g, slab(0.0028, 0.02, 0.022, 0.001), ZINC, s * 0.9012, lamp + 0.0205, z, metal);
        add(g, slab(0.016, 0.0075, 0.022, 0.001), ZINC, s * 0.747, lamp + 0.025, z, metal);
        bolt(g, v3(s * 0.747, lamp + 0.031, z), v3(0, 1, 0), 0.0028);
      }
      // The highest ones span under open sky: rods from the top frame hold them at the middle too.
      if (i === 3) for (const x of [-0.22, 0.22]) {
        add(g, cyl(0.003, crown - lamp - 0.024, 8), ZINC, x, (crown + lamp + 0.02) / 2, z, metal);
        add(g, slab(0.02, 0.0025, 0.046, 0.001), ZINC, x, lamp + 0.0236, z, metal);
        for (const s of [-1, 1]) add(g, slab(0.02, 0.018, 0.0022, 0.0008), ZINC, x, lamp + 0.0158, z + s * 0.0215, metal);
      }
    }

    /* The driver hangs on the lamp rung at the service end, wired to the bars on one side and to the conduit on the other. */
    const ly = lamp + 0.018, bx = X + 0.0275;
    add(g, bar(0.033, 0.044, 0.15, 0.004), BOX, bx, ly, -0.142);
    if (near) {
      for (const z of [-0.205, -0.079]) add(g, slab(0.0345, 0.0455, 0.003, 0.001), DARK, bx, ly, z);
      for (const z of [-0.061, -0.223]) add(g, new T.CylinderGeometry(0.0062, 0.0062, 0.013, 8).rotateX(Math.PI / 2), DARK, bx, ly - 0.004, z);
      add(g, pipe(route([v3(X - 0.0145, lamp + 0.016, BARS[0] - 0.004), v3(X - 0.0145, lamp + 0.016, BARS[2] + 0.004)]), 0.0032, 7), DARK);
      for (const z of BARS) add(g, pipe(route([v3(led / 2 + 0.004, lamp + 0.012, z), v3(X - 0.0145, lamp + 0.016, z)]), 0.0032, 7), DARK);
      add(g, pipe(route([v3(X - 0.0145, lamp + 0.016, -0.046), v3(X - 0.0145, lamp + 0.036, -0.046), v3(bx, lamp + 0.036, -0.046), v3(bx, ly - 0.004, -0.046), v3(bx, ly - 0.004, -0.058)], 0.01), 0.0032, 7), DARK);
      add(root, slab(0.026, 0.034, 0.03, 0.003), BOX, cx + 0.001, ly - 0.004, cz);
      add(g, pipe(route([v3(bx, ly - 0.004, -0.226), v3(bx, ly - 0.004, cz + 0.012)]), 0.0032, 7), DARK);
    }
    return { tier: i + 1, group: g, bed: new T.Box3(v3(-GL / 2, y - 0.05, -GD / 2), v3(GL / 2, y, GD / 2)) };
  });

  /* ---- the number plate, screwed to the top beam where the aisle reads it */
  if (near) {
    add(root, slab(0.34, 0.1, 0.003, 0.001), ALU, -0.62, RACK.top - 0.053, Z + 0.0125, metal);
    sign(root, [o.label], 0.288, 0.092, -0.62, RACK.top - 0.053, Z + 0.0146);
    for (const s of [-1, 1]) bolt(root, v3(-0.62 + s * 0.157, crown, Z + 0.014), v3(0, 0, 1), 0.0032);
  } else add(root, box(0.34, 0.1, 0.003), TRAY, -0.62, RACK.top - 0.053, Z + 0.0125);

  fuse(root);
  // Seen from afar the tiers are joined into the rest; what is left of them holds nothing.
  if (!near) tiers.forEach((t) => t.group.removeFromParent());
  const water = near ? flowing(root, sleeves) : null, glossy = 0.3;
  return {
    group: root, tiers, bounds: boundsOf(root),
    update(look, tick) {
      const lamp = T.MathUtils.clamp(look.lamp, 0, 1), wet = T.MathUtils.clamp(look.wet, 0, 1);
      opal.emissiveIntensity = lamp * 2.6;
      if (!water) return;
      gravel.color.lerpColors(DRY, WET, wet);
      gravel.roughness = T.MathUtils.lerp(0.92, glossy + 0.12, wet);
      if (loose) { loose.color.copy(gravel.color); loose.roughness = T.MathUtils.lerp(0.82, glossy, wet); }
      water(lamp, look.pump, tiers.filter((t) => t.group.visible).length, tick);
    },
  };
}
