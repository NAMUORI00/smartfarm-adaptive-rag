import * as T from "three";
import type { Tick } from "./cues";
import { photo, seeded, v3 } from "./kit";
import { RACK } from "./rack";

/** Where one plant stands: the top of its crown, on the gravel. Near plants are placed from the middle of their rack, so that hanging leaves know where the tray ends. `size` 1 is a plant of PLANT_FULL; `seed` makes it that plant every time. */
export type PlantSpot = { x: number; y: number; z: number; size: number; seed: string };
export type Plants = { group: T.Group; update: (look: { /** 0 to 1: how hard the fans blow */ sway: number; /** 0 to 1: how bright the lamps over them are */ lamp?: number }, tick: Tick) => void };
/** A grown wasabi plant, in metres. */
export const PLANT_FULL = { height: 0.24, spread: 0.3 };

const { cos, sin, abs, sign, hypot, sqrt, min, max, PI } = Math, { clamp, lerp, smoothstep, degToRad } = T.MathUtils;

/* ------------------------------------------------------------ the leaf */

/**
 * The photographed leaves: where the stalk joins, and how far the blade reaches
 * from there, read off the picture at even steps from the left lobe round the
 * tip to the right one, in pixels of its 512 square. The mesh is cut to this
 * line, so contact shade and shadows follow the leaf and not its square.
 */
const LEAF = {
  grown: { half: 0, x: 257, y: 364, reach: [101, 141, 163, 186, 199, 216, 218, 228, 243, 249, 253, 267, 280, 282, 290, 300, 311, 317, 330, 342, 351, 341, 326, 310, 306, 296, 285, 277, 277, 264, 252, 247, 242, 228, 219, 217, 204, 189, 180, 158, 116] },
  young: { half: 1, x: 258, y: 380, reach: [84, 128, 152, 178, 192, 212, 219, 228, 241, 249, 254, 267, 282, 287, 297, 315, 324, 333, 350, 361, 371, 362, 348, 329, 318, 308, 291, 282, 277, 262, 250, 245, 239, 225, 214, 208, 194, 177, 164, 137, 98] },
};
/** The lobes end this far round from the tip; the blade is this wide in the picture. */
const LOBE = degToRad(154), BROAD = 494;

/** How one blade is bent, in blade widths. */
type Form = {
  of: keyof typeof LEAF;
  /** Rings of the mesh from the stalk out: how far, and how many corners. */
  rings: [number, number][];
  cup: number; droop: number; ripple: number; wave: number; turn: number; fold: number; lobes: number;
};
/** A blade one unit wide: the stalk joins at the origin, the tip lies toward +z, and the upper face looks up. */
function blade(f: Form): T.BufferGeometry {
  const leaf = LEAF[f.of], reach = (s: number) => { const k = clamp(s, 0, 1) * 40, i = min(39, Math.floor(k)); return (lerp(leaf.reach[i], leaf.reach[i + 1], k - i) * 0.985) / BROAD; };
  const bent = (x: number, z: number, out: T.Vector3) => {
    const r = hypot(x, z), a = Math.atan2(x, z), b = abs(a);
    // Between its main veins the blade swells, and the margin runs in slow waves.
    let y = f.cup * r * r * 1.6 + f.ripple * r * r * 3 * cos(a * 10.6) + f.wave * r * r * 3.4 * sin(a * 3 + f.turn) + f.lobes * r * smoothstep(b, 1.5, 2.7);
    // A young leaf is still folded along its midrib.
    const s = sqrt(x * x + 0.0025) - 0.05;
    y += s * sin(f.fold);
    const X = x - sign(x) * s * (1 - cos(f.fold)), k = f.droop * (z > 0 ? 1 : 0.45), t = k * z;
    // The tip hangs over, along an arc so the leaf keeps its length.
    return out.set(X, (cos(t) - 1) / k + y * cos(t), sin(t) / k + y * sin(t));
  };
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], way: number[] = [], idx: number[] = [];
  const p = v3(0, 0, 0), px = v3(0, 0, 0), pz = v3(0, 0, 0), e = 0.012;
  const corner = (s: number, ring: number) => {
    const a = (s * 2 - 1) * LOBE, r = reach(s) * ring, flatX = sin(a) * r, flatZ = cos(a) * r;
    // Living leaves close the bay round the stalk more than the pressed one in the picture.
    const c = a + sign(a) * smoothstep(abs(a), 1.7, LOBE) * 0.17, x = sin(c) * r, z = cos(c) * r;
    bent(x, z, p); bent(x + e, z, px).sub(p); bent(x, z + e, pz).sub(p);
    pos.push(p.x, p.y, p.z); pz.cross(px).normalize(); nor.push(pz.x, pz.y, pz.z);
    uv.push((leaf.half + (leaf.x + flatX * BROAD) / 512) / 2, 1 - (leaf.y - flatZ * BROAD) / 512);
    way.push(ring, 1);
    return pos.length / 3 - 1;
  };
  let was = [corner(0.5, 0.012)];
  for (const [ring, n] of f.rings) {
    const now = Array.from({ length: n }, (_, i) => corner(i / (n - 1), ring));
    // Rings of different counts are laced together: many corners on the margin, few where nobody counts them.
    for (let i = 0, j = 0; i < was.length - 1 || j < n - 1; ) {
      if (j < n - 1 && (i >= was.length - 1 || (j + 1) / (n - 1) <= (i + 1) / (was.length - 1) + 1e-6)) { idx.push(was[i], now[j], now[j + 1]); j++; }
      else { idx.push(was[i], now[j], was[i + 1]); i++; }
    }
    was = now;
  }
  return shaped(pos, nor, uv, way, idx);
}
/** `way` tells the shader how near the margin a corner is, and how far it follows the sway. */
function shaped(pos: number[], nor: number[], uv: number[], way: number[], idx: number[], col?: number[]): T.BufferGeometry {
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("normal", new T.Float32BufferAttribute(nor, 3)).setAttribute("uv", new T.Float32BufferAttribute(uv, 2)).setAttribute("way", new T.Float32BufferAttribute(way, 2));
  if (col) geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}
/** The lines along which a blade is felt for what lies under it: its midrib from the stalk to the tip, then its rings from the inside out. */
function feelers(f: Form, geo: T.BufferGeometry): T.Vector3[][] {
  const p = geo.getAttribute("position"), at = (i: number) => new T.Vector3().fromBufferAttribute(p, i), rib = [at(0)], lines = [rib];
  let first = 1;
  for (const [, n] of f.rings) { rib.push(at(first + Math.floor(n / 2))); lines.push(Array.from({ length: n }, (_, i) => at(first + i))); first += n; }
  return lines;
}
/** Grown leaves from the lowest up, one in between, and the folded one in the middle. */
const FORMS: Form[] = [
  { of: "grown", rings: [[0.4, 8], [0.72, 15], [1, 39]], cup: 0.12, droop: 0.42, ripple: 0.02, wave: 0.026, turn: 0.6, fold: 0.1, lobes: 0.03 },
  { of: "grown", rings: [[0.4, 8], [0.72, 15], [1, 39]], cup: 0.06, droop: 0.6, ripple: 0.022, wave: 0.04, turn: 3.4, fold: 0.14, lobes: 0.06 },
  { of: "young", rings: [[0.4, 8], [0.72, 15], [1, 37]], cup: 0.18, droop: 0.4, ripple: 0.02, wave: 0.03, turn: 1.9, fold: 0.2, lobes: 0.05 },
  { of: "young", rings: [[0.5, 9], [1, 25]], cup: 0.3, droop: 0.4, ripple: 0, wave: 0.03, turn: 5, fold: 0.85, lobes: 0.1 },
];

/* ------------------------------------------------------------ stalk and crown */

/** How far a stalk bows from its chord, in its own thicknesses. */
const BOW = 9;
/** A stalk from the origin to (0, 1, 0), its radius one unit, bowed toward +z: stretched and turned into each leaf's own by its matrix. */
function stalk(): T.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], way: number[] = [], idx: number[] = [], col: number[] = [], c = new T.Color(), foot = new T.Color("#d3b0b0"), low = new T.Color("#dbe6ae"), top = new T.Color("#c3e08a");
  const at = [0, 0.07, 0.24, 0.45, 0.66, 0.84, 1], SIDES = 4;
  at.forEach((t, i) => {
    const r = t < 0.2 ? lerp(2.1, 1.15, sqrt(t / 0.2)) : lerp(1.15, 0.82, (t - 0.2) / 0.8), b = 4 * BOW * t * (1 - t) * (1.12 - 0.24 * t);
    c.copy(foot).lerp(low, smoothstep(t, 0.02, 0.2)).lerp(top, smoothstep(t, 0.3, 1));
    for (let j = 0; j < SIDES; j++) {
      const a = (j / SIDES) * PI * 2 + PI / 2, x = cos(a), z = sin(a);
      pos.push(x * r * 1.12, t, z * r * 1.12 + b); nor.push(x, 0, z); uv.push(0, 0); way.push(t, t * t); col.push(c.r, c.g, c.b);
      if (i) { const k = i * SIDES + j, n = i * SIDES + ((j + 1) % SIDES); idx.push(k - SIDES, k, n - SIDES, n - SIDES, k, n); }
    }
  });
  return shaped(pos, nor, uv, way, idx, col);
}
/** The top of the rhizome where it stands out of the gravel: knobbly with the scars of leaves that have gone. One unit wide and high. */
function crown(): T.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], way: number[] = [], idx: number[] = [], col: number[] = [], rand = seeded("crown"), SEG = 10;
  const line: [number, number][] = [[0.46, -0.5], [0.54, 0], [0.5, 0.4], [0.42, 0.75], [0.2, 1]], c = new T.Color(), skin = new T.Color("#76804f"), scar = new T.Color("#a49c78");
  line.forEach(([r, y], i) => {
    for (let s = 0; s < SEG; s++) {
      // The scars wind up the crown the way its leaves did.
      const knob = (s * 3 + i * 4) % 5 < 2 ? 1 : 0, a = ((s + (i % 2) * 0.5) / SEG) * PI * 2, R = r * (0.86 + knob * 0.26 + rand() * 0.08);
      pos.push(cos(a) * R, y + (rand() - 0.5) * 0.06, sin(a) * R); uv.push(0, 0); way.push(0, 0);
      c.copy(skin).lerp(scar, knob * 0.75).multiplyScalar(0.6 + knob * 0.2 + i * 0.04); col.push(c.r, c.g, c.b);
      if (i) { const k = i * SEG + s, n = i * SEG + ((s + 1) % SEG); idx.push(k - SEG, k, n - SEG, n - SEG, k, n); }
    }
  });
  pos.push(0, 1.08, 0); uv.push(0, 0); way.push(0, 0); col.push(skin.r, skin.g, skin.b);
  for (let s = 0; s < SEG; s++) idx.push((line.length - 1) * SEG + s, line.length * SEG, (line.length - 1) * SEG + ((s + 1) % SEG));
  const geo = shaped(pos, pos, uv, way, idx, col);
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------ how it looks */

/** Shared by all parts of one lot of plants: the air (its clock, how hard it blows) and the lamps over them. */
type Air = { wind: { value: T.Vector2 }; lamp: { value: number } };
/**
 * Living leaf: the photograph, the relief of its veins, light that comes
 * through from behind, a paler matt underside, and the lamps right above, which reach the young leaves on top before the old ones.
 * Each leaf brings `leaf`: when it moves, how far (m), its age, and how much
 * light gets down to it.
 */
function living(air: Air, o: T.MeshStandardMaterialParameters, kind: "near" | "stalk" | "far"): T.MeshStandardMaterial {
  const m = new T.MeshStandardMaterial({ roughness: 0.44, metalness: 0, side: kind === "stalk" ? T.FrontSide : T.DoubleSide, vertexColors: kind !== "near", ...o });
  if (kind === "near") {
    // The fine teeth are cut by the picture, softened by leaving out samples of a pixel: so leaves need no sorting. It is drawn
    // with what is see-through, after the ground (see `add`), and leaves solid what was solid: no edge lets the page shine through.
    m.alphaTest = 0.5; m.alphaToCoverage = m.transparent = m.forceSinglePass = true;
    m.blending = T.CustomBlending; m.blendSrc = T.OneFactor; m.blendDst = T.ZeroFactor; m.blendSrcAlpha = T.OneFactor; m.blendDstAlpha = T.OneMinusSrcAlphaFactor;
  }
  m.onBeforeCompile = (s) => {
    s.uniforms.wind = air.wind; s.uniforms.lamp = air.lamp;
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
      attribute vec4 leaf; attribute vec2 way; uniform vec2 wind;
      varying vec4 vLeaf;`)
      // Only what is drawn sways. The shadow is looked up where the leaf hangs at rest, so the still shadow never crawls over it.
      .replace("#include <project_vertex>", `
      vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
      float gust = 0.2 + 0.6 * sin(wind.x * 0.8 + leaf.x), give = wind.y * leaf.y * way.y;
      mvPosition.xyz += give * vec3(gust + 0.35 * sin(wind.x * 2.7 + leaf.x * 3.0), -0.4 * gust, 0.5 * sin(wind.x * 1.9 + leaf.x * 2.0));
      #ifdef PLANT_NEAR
        mvPosition.y += wind.y * leaf.y * 0.45 * way.x * sin(wind.x * 3.4 + leaf.x * 5.0 + position.x * 3.0 + position.z * 2.0);
      #endif
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;
      vLeaf = leaf;
      #ifdef PLANT_STALK
      vLeaf.w *= mix(0.45, 1.0, way.x);
      #endif`);
    s.fragmentShader = s.fragmentShader.replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>
      uniform float lamp; varying vec4 vLeaf;
      const vec3 THROUGH = vec3(0.62, 0.72, 0.16);
      void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
        RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        reflectedLight.directDiffuse += saturate(-dot(geometryNormal, directLight.direction)) * directLight.color * THROUGH * BRDF_Lambert(material.diffuseColor);
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Leaf`)
      // From afar a plant is a few pixels, less than the blur of its own shadow, which would only turn it dark: its leaves let part of the sun through.
      .replace("#include <shadowmap_pars_fragment>", `#include <shadowmap_pars_fragment>
      #if defined(PLANT_FAR) && defined(USE_SHADOWMAP)
        float thinShadow(sampler2D map, vec2 size, float strength, float bias, float radius, vec4 at) { return mix(0.45, 1.0, getShadow(map, size, strength, bias, radius, at)); }
        #define getShadow thinShadow
      #endif`)
      .replace("#include <map_fragment>", `
      #ifdef USE_MAP
        vec4 photo = texture2D(map, vMapUv);
        // Outside the leaf the picture is black: from afar that would darken every margin. Nor is anything on a leaf paler than its veins.
        photo.rgb = min(photo.rgb / max(photo.a, 0.8), vec3(0.42, 0.5, 0.14));
        #ifdef PLANT_FAR
          photo.rgb *= vec3(1.22, 1.38, 0.95);
        #endif
        diffuseColor *= photo;
      #endif`)
      .replace("#include <alphatest_fragment>", `#include <alphatest_fragment>
      #ifdef PLANT_NEAR
        diffuseColor.a = pow(diffuseColor.a, 0.7);
      #endif
      #ifndef PLANT_STALK
        if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.25, 1.4, 1.2) * (dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) * 0.8 + 0.035), 0.5);
      #endif`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = roughness;
      #ifndef PLANT_STALK
        if (!gl_FrontFacing) roughnessFactor = 0.85;
      #endif`)
      .replace("#include <normal_fragment_maps>", `
      #ifdef PLANT_NEAR
      {
        // Veins lie sunk in the upper face and stand out below; the picture is lighter where they are.
        vec3 up = normal * faceDirection, dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, up), r2 = cross(up, dx);
        float det = dot(dx, r1);
        vec2 at = vMapUv, ax = dFdx(at), ay = dFdy(at);
        vec4 px = texture2D(map, at + ax, 1.0), py = texture2D(map, at + ay, 1.0), p0 = texture2D(map, at, 1.0);
        float h = p0.r / max(p0.a, 0.6), hx = RELIEF * (h - px.r / max(px.a, 0.6)), hy = RELIEF * (h - py.r / max(py.a, 0.6));
        normal = normalize(abs(det) * up - sign(det) * (hx * r1 + hy * r2)) * faceDirection;
      }
      #endif`)
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
      #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
        iblIrradiance += getIBLIrradiance(-geometryNormal) * THROUGH * 0.9;
      #endif
      if (lamp > 0.0) {
        // Three bars over the whole tray are one light from straight above. It is white, a little cool, and no brighter than it is on the gravel.
        IncidentLight bars;
        bars.direction = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        bars.color = vec3(0.95, 1.0, 1.04) * lamp * LAMP * mix(1.0, 0.75, vLeaf.z);
        bars.visible = true;
        // Broad and close, so no hot spots: a sheen a third as strong as the sun's.
        PhysicalMaterial broad = material;
        broad.specularColor *= 0.35;
        RE_Direct(bars, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, broad, reflectedLight);
      }`)
      .replace("#include <aomap_fragment>", `
      reflectedLight.indirectDiffuse *= vLeaf.w;
      reflectedLight.indirectSpecular *= vLeaf.w * vLeaf.w;`);
    const define = `#define PLANT_${kind.toUpperCase()}\n`;
    s.vertexShader = define + s.vertexShader;
    s.fragmentShader = `${define}#define RELIEF 0.008\n#define LAMP ${kind === "far" ? "2.2" : "4.4"}\n${s.fragmentShader}`;
  };
  m.customProgramCacheKey = () => `plant-${kind}`;
  return m;
}

/* ------------------------------------------------------------ how it grows */

/** One leaf of one plant, healthy and at rest. */
type Leaf = { form: number; base: T.Vector3; joint: T.Vector3; floor: number; /** Where the tip points, round and down. */ round: number; dip: number; roll: number; wide: number; /** How strongly the blade is bent, 1 as its form says. */ deep: number; thick: number; bow: number; age: number; phase: number; give: number; light: number; tint: T.Color };

/** How high the tray stands at a place of its gravel: level with it inside, the rolled rim from the wall on, and nothing to come to rest on for a plant that is not in a tray. */
const WALL = { x: RACK.gravel.length / 2 - 0.004, z: RACK.gravel.depth / 2 - 0.004, up: RACK.tray.rim + 0.004 };
const past = (p: T.Vector3) => max(abs(p.x) - WALL.x, abs(p.z) - WALL.z);
/** How much a line of points clears the tray, negative where it goes into it. Where it crosses the rim, the crossing counts. */
function clears(line: T.Vector3[], at: T.Matrix4, floor: number): number {
  let least = Infinity, outWas = 0, highWas = 0;
  line.forEach((v, i) => {
    A.copy(v).applyMatrix4(at);
    const out = past(A), high = A.y - floor;
    least = min(least, high - (out > 0 ? WALL.up : 0.003));
    if (i && out > 0 !== outWas > 0) least = min(least, lerp(highWas, high, outWas / (outWas - out)) - WALL.up);
    outWas = out; highWas = high;
  });
  return least;
}
const A = v3(0, 0, 0);
/** Room over the gravel, up to the covers of the lamps. */
const HEAD = RACK.lamp[0] - RACK.surface[0] - 0.018;

/** The way a leaf lies at a given dip: where its tip points, where its face looks, and its side. */
function lie(l: Leaf, dip: number, tip: T.Vector3, face: T.Vector3, side: T.Vector3) {
  const x = cos(l.round), z = sin(l.round), c = cos(l.roll), s = sin(l.roll);
  tip.set(x * cos(dip), -sin(dip), z * cos(dip));
  face.set(x * sin(dip) * c - z * s, cos(dip) * c, z * sin(dip) * c + x * s);
  side.crossVectors(face, tip);
}
/** A rosette: each new leaf 137.5 degrees round from the last, the oldest outside and lowest, the youngest upright in the middle. */
function grow(p: PlantSpot): Leaf[] {
  const rand = seeded(p.seed), some = (k: number) => (rand() * 2 - 1) * k, g = clamp((p.size - 0.25) / 0.75, 0, 1.15);
  const n = Math.round(clamp(lerp(3.8, 11.8, g ** 0.75) + some(1.6), 3, 13)), first = rand() * PI * 2, lean = rand() * PI * 2, leaning = rand() * 0.012 * p.size, warm = some(0.06), lit = 1 + some(0.07);
  const long = 0.176 * p.size ** 0.95 * (1 + some(0.05)), broad = 0.113 * p.size ** 0.82 * (1 + some(0.05)), out: Leaf[] = [];
  for (let i = 0; i < n; i++) {
    // 1 for the outermost leaf, 0 for the one that has just come. A plant just set out has no old leaves.
    const a = 1 - i / (n - 1), grown = smoothstep(a, -0.12, 0.5), round = first + i * 2.39996 + some(0.22), rise = degToRad(lerp(84, 52, a ** 0.85) + some(5)), l = long * lerp(0.5, 1, grown) * lerp(1, 0.74, smoothstep(a, 0.5, 1)) * (1 + some(0.08));
    const base = v3(p.x + cos(round) * 0.0075 * p.size * (0.3 + a * 0.7), p.y + p.size * (0.014 - 0.005 * a), p.z + sin(round) * 0.0075 * p.size * (0.3 + a * 0.7));
    const joint = v3(cos(round) * cos(rise), sin(rise), sin(round) * cos(rise)).multiplyScalar(l).add(base);
    joint.x += cos(lean) * leaning; joint.z += sin(lean) * leaning;
    const wide = broad * lerp(0.36, 1, grown) * (1 + some(0.1)), fresh = max(1 - grown, 0.75 * max(0, 1 - g) ** 1.5), bright = lerp(1, 1.16, fresh) * lit * (1 + some(0.09));
    out.push({
      form: a < 0.13 ? 3 : g < 0.3 || a < 0.38 ? 2 : rand() < 0.5 ? 0 : 1, base, joint, floor: p.y,
      round: round + some(0.4), dip: degToRad(lerp(-52, 34, smoothstep(a, -0.05, 0.9)) + some(11)), roll: degToRad(some(14)), wide, deep: 0.7 + rand() * 0.9,
      thick: lerp(0.001, 0.0016, grown) * lerp(0.62, 1, min(1, g)), bow: lerp(0.5, 1.15, grown) * min(1, l / 0.11) * (1 + some(0.25)), age: a, phase: p.x * -3 + rand() * 1.6, give: 0.009 * (l / 0.2) * (0.8 + rand() * 0.5),
      light: lerp(1.08, 0.86, a), tint: new T.Color(bright * (1 + warm + some(0.05) - fresh * 0.14), bright * 1.02, bright * (1.2 + some(0.12))),
    });
  }
  return out;
}
/** Leaves that would cut through each other make room, as they do while they grow: the higher one rises, the lower one gives way, and both turn until they lie alike. */
function settle(leaves: Leaf[]) {
  const at = leaves.map(() => ({ mid: v3(0, 0, 0), tip: v3(0, 0, 0), face: v3(0, 0, 0), side: v3(0, 0, 0) })), gap = v3(0, 0, 0), n = v3(0, 0, 0), up = v3(0, 0, 0);
  const order = leaves.map((_, i) => i).sort((a, b) => leaves[a].joint.x - leaves[b].joint.x);
  for (let pass = 0; pass < 24; pass++) {
    leaves.forEach((l, i) => { lie(l, l.dip, at[i].tip, at[i].face, at[i].side); at[i].mid.copy(l.joint).addScaledVector(at[i].tip, l.wide * 0.14); });
    for (let s = 0; s < order.length; s++) for (let t = s + 1; t < order.length; t++) {
      const a = leaves[order[s]], b = leaves[order[t]], A = at[order[s]], B = at[order[t]];
      if (b.joint.x - a.joint.x > 0.14) break;
      if (abs(a.joint.z - b.joint.z) > 0.14 || abs(a.joint.y - b.joint.y) > 0.1) continue;
      gap.subVectors(B.mid, A.mid); n.addVectors(A.face, B.face).normalize();
      const over = gap.dot(n), side = sqrt(max(0, gap.lengthSq() - over * over)), room = (a.wide + b.wide) * 0.58;
      if (side > room) continue;
      const near = min(1, (room - side) / (room * 0.4)), apart = up.subVectors(B.face, A.face).length(), need = near * min(1, (a.wide + b.wide) / 0.14) * (0.022 + apart * min(a.wide, b.wide) * 0.5) - abs(over);
      if (need <= 0) continue;
      const push = (over >= 0 ? 1 : -1) * need * 0.32;
      a.joint.addScaledVector(n, -push); b.joint.addScaledVector(n, push);
      a.dip += 0.05 * up.dot(A.tip); a.roll -= 0.05 * up.dot(A.side); b.dip -= 0.05 * up.dot(B.tip); b.roll += 0.05 * up.dot(B.side);
    }
  }
}

/** The sizes a far plant comes in, and how many different ones there are of each. */
const FAR: { size: number; kinds: number }[] = [{ size: 0.32, kinds: 1 }, { size: 0.62, kinds: 2 }, { size: 1, kinds: 2 }];
/**
 * A whole plant as one small shape, grown by the same rule: six triangles to a
 * leaf, one to its stalk. At ten pixels high a leaf seen on edge is gone, so its
 * blades are broader, a young plant's most, and catch the light more from above:
 * what is told from there is which tier is green.
 */
function farPlant(size: number, kind: number): T.BufferGeometry {
  const leaves = grow({ x: 0, y: 0, z: 0, size, seed: `far${size}${kind}` }).slice(0, 10);
  settle(leaves);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], way: number[] = [], idx: number[] = [], col: number[] = [], high = size * PLANT_FULL.height;
  const h = v3(0, 0, 0), tip = v3(0, 0, 0), face = v3(0, 0, 0), side = v3(0, 0, 0), p = v3(0, 0, 0), n = v3(0, 0, 0), up = v3(0, 1, 0), broad = lerp(1.95, 1.2, min(1, size * 1.1));
  const put = (rim: number, u: number, v: number, c: T.Color, light: number) => { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v); way.push(rim, min(1, (p.y / high) ** 2)); col.push(c.r * light, c.g * light, c.b * light); return pos.length / 3 - 1; };
  for (const l of leaves) {
    h.set(cos(l.round), 0, sin(l.round));
    l.wide *= broad;
    lie(l, l.dip, tip, face, side);
    p.copy(l.joint); n.copy(face).addScaledVector(up, 0.8).normalize();
    const small = l.form === 3, leaf = LEAF[FORMS[l.form].of], half = leaf.half, middle = put(0, (half + leaf.x / 512) / 2, 1 - leaf.y / 512, l.tint, l.light * 0.94), turns = small ? [-120, 0, 120] : [-150, -90, -40, 0, 40, 90, 150];
    turns.forEach((d, i) => {
      const a = degToRad(d), reach = leaf.reach[Math.round(20 + (d / 154) * 20)] / BROAD, x = sin(a) * reach, z = cos(a) * reach, rise = small ? abs(x) * 0.7 : 0.06 - max(0, z) ** 2 * 0.5;
      p.copy(l.joint).addScaledVector(side, x * l.wide).addScaledVector(tip, z * l.wide).addScaledVector(face, rise * l.wide);
      n.copy(face).addScaledVector(up, 0.8).addScaledVector(side, x * 0.5).addScaledVector(tip, z * 0.6).normalize();
      const k = put(1, (half + (leaf.x + x * BROAD) / 512) / 2, 1 - (leaf.y - z * BROAD) / 512, l.tint, l.light);
      if (i) idx.push(middle, k - 1, k);
    });
    // The stalk is one long thin triangle, wide at the crown.
    const w = l.thick * 2.2, u = (0.5 * leaf.x) / 512, v = 1 - (leaf.y - 60) / 512;
    side.crossVectors(h, up); n.copy(h).setY(0.4).normalize();
    p.copy(l.base).addScaledVector(side, w); const a = put(0.4, u, v, l.tint, 0.7);
    p.copy(l.base).addScaledVector(side, -w); put(0.4, u, v, l.tint, 0.7);
    p.copy(l.joint); put(0.4, u, v, l.tint, 1.2);
    idx.push(a, a + 1, a + 2);
  }
  return shaped(pos, nor, uv, way, idx, col);
}

/* ------------------------------------------------------------ the lot */

export function buildPlants(spots: PlantSpot[], detail: "near" | "far"): Plants {
  const group = new T.Group(), air: Air = { wind: { value: new T.Vector2(0, 0) }, lamp: { value: 0 } }, map = photo("wasabi-leaf.webp");
  const add = (geo: T.BufferGeometry, m: T.Material, n: number, own: (i: number) => [number, number, number, number], tint?: (i: number) => T.Color) => {
    const o = new T.InstancedMesh(geo, m, n), leaf = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { leaf.set(own(i), i * 4); if (tint) o.setColorAt(i, tint(i)); }
    geo.setAttribute("leaf", new T.InstancedBufferAttribute(leaf, 4));
    o.castShadow = o.receiveShadow = true;
    if (m.transparent) { o.userData.solid = true; o.renderOrder = -0.5; }
    group.add(o);
    return o;
  };
  if (detail === "near" && spots.length) {
    const leaves = spots.flatMap(grow), skin = living(air, { map }, "near"), stem = living(air, { roughness: 0.42 }, "stalk"), m = new T.Matrix4();
    settle(leaves);
    // The odd leaf that would grow into the lamps stays under them.
    for (const l of leaves) l.joint.y = min(l.joint.y, l.floor + HEAD - l.wide * (0.72 * max(0, -sin(l.dip)) + 0.3 * l.deep));
    const byForm = FORMS.map((_, f) => leaves.filter((l) => l.form === f)), of = (l: Leaf): [number, number, number, number] => [l.phase, l.give, l.age, l.light];
    const blades = byForm.map((list, f) => (list.length ? add(blade(FORMS[f]), skin, list.length, (i) => of(list[i]), (i) => list[i].tint) : null));
    const stalks = add(stalk(), stem, leaves.length, (i) => of(leaves[i]), (i) => leaves[i].tint);
    const crowns = add(crown(), stem, spots.length, () => [0, 0, 1, 1.7]), q = new T.Quaternion(), up = v3(0, 1, 0);
    spots.forEach((p, i) => { const w = 0.022 * p.size, turn = seeded(p.seed)() * 7; crowns.setMatrixAt(i, m.compose(v3(p.x, p.y, p.z), q.setFromAxisAngle(up, turn), v3(w, w * 0.72, w))); });
    const nth = new Map<Leaf, number>();
    byForm.forEach((list) => list.forEach((l, i) => nth.set(l, i)));
    const feel = FORMS.map((f, i) => (blades[i] ? feelers(f, blades[i]!.geometry) : []));
    const h = v3(0, 0, 0), chord = v3(0, 0, 0), joint = v3(0, 0, 0), bow = v3(0, 0, 0), side = v3(0, 0, 0), tip = v3(0, 0, 0), face = v3(0, 0, 0);
    {
      leaves.forEach((l, i) => {
        chord.subVectors(l.joint, l.base);
        const len = chord.length(), flat = hypot(chord.x, chord.z);
        h.set(chord.x / flat, 0, chord.z / flat);
        // A stalk that leads out over the rim lies on it at the lowest.
        const edge = min((WALL.x - l.base.x * sign(h.x)) / max(abs(h.x), 1e-6), (WALL.z - l.base.z * sign(h.z)) / max(abs(h.z), 1e-6)), rim = edge > 0.01 && edge < len ? Math.atan2(WALL.up + 0.004 - l.base.y + l.floor, edge) : 0;
        const rise = max(0.12, rim, Math.atan2(chord.y, flat));
        chord.copy(h).multiplyScalar(cos(rise)).setY(sin(rise)); bow.copy(h).multiplyScalar(-sin(rise)).setY(cos(rise));
        joint.copy(l.base).addScaledVector(chord, len);
        side.crossVectors(chord, bow);
        m.makeBasis(side.multiplyScalar(l.thick), chord.multiplyScalar(len), bow.multiplyScalar(l.thick * l.bow)).setPosition(l.base);
        stalks.setMatrixAt(i, m);
        // A hanging tip comes to rest on the gravel or on the rim of the tray, it does not go into it: the blade is lifted until all of it lies clear.
        const own = feel[l.form], inside = past(l.base) < 0;
        let dip = min(l.dip, Math.asin(clamp((joint.y - l.floor - 0.012) / (l.wide * 0.66), -1, 1)));
        for (let pass = 0; pass < 24; pass++, dip -= 0.07) {
          lie(l, dip, tip, face, side);
          m.makeBasis(side.multiplyScalar(l.wide), face.multiplyScalar(l.wide * l.deep), tip.multiplyScalar(l.wide)).setPosition(joint);
          if (!inside || own.every((line) => clears(line, m, l.floor) >= 0)) break;
        }
        blades[l.form]!.setMatrixAt(nth.get(l)!, m);
      });
    }
  }
  if (detail === "far" && spots.length) {
    const skin = living(air, { map, roughness: 0.62 }, "far"), own = spots.map((p) => { const rand = seeded(p.seed), size = p.size < 0.46 ? 0 : p.size < 0.8 ? 1 : 2; return { p, kind: `${size}:${Math.floor(rand() * FAR[size].kinds)}`, turn: rand() * PI * 2, lean: v3(rand() - 0.5, 4, rand() - 0.5).normalize(), phase: p.x * -3 + rand(), tint: new T.Color(0.94 + rand() * 0.12, 0.92 + rand() * 0.16, 0.9 + rand() * 0.2) }; });
    const lots = FAR.flatMap(({ size, kinds }, s) => Array.from({ length: kinds }, (_, k) => { const list = own.filter((o) => o.kind === `${s}:${k}`); return list.length ? { size, list, mesh: add(farPlant(size, k), skin, list.length, (i) => [list[i].phase, 0.009 * list[i].p.size, 0.6, 1], (i) => list[i].tint) } : null; }));
    const m = new T.Matrix4(), q = new T.Quaternion(), turn = new T.Quaternion(), up = v3(0, 1, 0), at = v3(0, 0, 0), scale = v3(0, 0, 0);
    for (const lot of lots) lot?.list.forEach(({ p, turn: a, lean }, i) => { const k = p.size / lot.size; lot.mesh.setMatrixAt(i, m.compose(at.set(p.x, p.y, p.z), q.setFromUnitVectors(up, lean).multiply(turn.setFromAxisAngle(up, a)), scale.setScalar(k))); });
  }
  return {
    group,
    update: ({ sway, lamp = 0 }, tick) => {
      air.lamp.value = clamp(lamp, 0, 1);
      const wind = air.wind.value;
      if (tick.still) { wind.y = 0; return; }
      wind.y += (clamp(sway, 0, 1) - wind.y) * min(1, tick.dt * 2);
      wind.x = (wind.x + tick.dt * (0.7 + 0.8 * wind.y)) % (PI * 200);
    },
  };
}
