import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { assetUrl } from "../asset-url";

/**
 * What every 3D model is made of: materials as they are on a farm (galvanised
 * steel, powder coat, elastomer foam, film), parts in real metres, and the step
 * that joins a finished model into a handful of draws. y is up, a thing stands
 * on y = 0, and its front looks toward +z.
 */
export const v3 = (x: number, y: number, z: number) => new T.Vector3(x, y, z);

/** The same numbers for the same text, so a bed looks the same every time it is opened. */
export function seeded(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------ surfaces */

const kept = new Map<string, T.Texture>();
/** A picture drawn once and shared by every model that asks for it; each stage sends it to its own graphics context. */
export function drawn(name: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, rand: () => number) => void, o: { colour?: boolean; repeat?: boolean } = {}): T.Texture {
  let tex = kept.get(name);
  if (!tex) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    if (g) paint(g, seeded(name));
    tex = new T.CanvasTexture(c);
    if (o.colour !== false) tex.colorSpace = T.SRGBColorSpace;
    if (o.repeat !== false) tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 8;
    kept.set(name, tex);
  }
  return tex;
}
const coming = new Map<string, Promise<void>>();
/** A photographed surface could not be had. */
export class NoPhoto extends Error {}
/** The photographed surfaces in public/assets/textures: 200 kB together. A leaf is one picture; the others tile. */
const PHOTOS = { "wasabi-leaf.webp": false, "bed-gravel.webp": true, "greenhouse-floor.jpg": true };
/** Asks for all of them, also those that failed before, and settles once they are in, or fails with NoPhoto. All, because what stands in a view changes while it is open. */
export function photographs() {
  (Object.keys(PHOTOS) as (keyof typeof PHOTOS)[]).forEach(photo);
  return Promise.all(coming.values());
}
/** One of them. It is empty until `photographs` settles. */
export function photo(file: keyof typeof PHOTOS): T.Texture {
  let tex = kept.get(file);
  if (!tex) {
    const made = tex = new T.Texture(), ask = () => new T.ImageLoader().loadAsync(assetUrl(`assets/textures/${file}`));
    const got = ask().catch(() => new Promise((ok) => setTimeout(ok, 600)).then(ask)).then((image) => { made.image = image; made.needsUpdate = true; }, () => { kept.delete(file); coming.delete(file); throw new NoPhoto(file); });
    got.catch(() => {});
    coming.set(file, got);
    tex.colorSpace = T.SRGBColorSpace;
    if (PHOTOS[file]) tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 8;
    kept.set(file, tex);
  }
  return tex;
}

/** Zinc as it looks from two steps away: crystals a centimetre wide, told apart only where one looks for them. One copy covers 40 cm. */
export const zinc = () => drawn("zinc", 256, 256, (g, rand) => {
  g.fillStyle = "#f6f7f8"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 256, y = rand() * 256, r = 4 + rand() * 8, a = rand() * 6, n = 5 + Math.floor(rand() * 3);
    g.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.22)" : "rgba(212,218,222,0.13)";
    // Drawn again past each edge, so one copy runs into the next.
    for (const [dx, dy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) { g.beginPath(); for (let k = 0; k < n; k++) g.lineTo(x + dx + Math.cos(a + (k / n) * Math.PI * 2) * r, y + dy + Math.sin(a + (k / n) * Math.PI * 2) * r * 0.8); g.fill(); }
  }
});
/** Fine grain for castings, rubber and powder coat, as a height map. */
export const grain = () => drawn("grain", 128, 128, (g, rand) => {
  const img = g.createImageData(128, 128);
  for (let k = 0; k < img.data.length; k += 4) { const v = 128 + (rand() + rand() - 1) * 90; img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255; }
  g.putImageData(img, 0, 0);
}, { colour: false });
/** The long scratches of brushed steel, running along u. */
const brushed = () => drawn("brushed", 256, 256, (g, rand) => {
  g.fillStyle = "rgb(150,150,150)"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) { const v = 110 + rand() * 100; g.fillStyle = `rgba(${v},${v},${v},0.35)`; g.fillRect(rand() * 256 - 80, rand() * 256, 60 + rand() * 190, 0.6 + rand() * 0.8); }
}, { colour: false });

type Look = T.MeshStandardMaterialParameters;
const std = (color: T.ColorRepresentation, o: Look = {}) => new T.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
/** Materials by what they are. Each call makes a new one: a model keeps the ones it uses and shares them between its own parts. */
export const M = {
  /** Powder-coated sheet: cabinets, frames, guards. */
  paint: (color: T.ColorRepresentation, o: Look = {}) => std(color, { roughness: 0.46, bumpMap: grain(), bumpScale: 0.12, ...o }),
  /** Hot-dip galvanised steel: posts, pipe frames, brackets, ducts. */
  galv: (o: Look = {}) => std("#d4dadc", { roughness: 0.46, metalness: 0.55, map: zinc(), ...o }),
  /** Brushed stainless: tanks, valves, screws, probes. */
  stainless: (o: Look = {}) => std("#d3d7d8", { roughness: 0.34, metalness: 1, roughnessMap: brushed(), ...o }),
  /** Mill-finish aluminium: glazing bars, fan blades, heat sinks. */
  alu: (o: Look = {}) => std("#dfe3e4", { roughness: 0.38, metalness: 0.9, ...o }),
  brass: (o: Look = {}) => std("#b9995a", { roughness: 0.36, metalness: 0.95, ...o }),
  copper: (o: Look = {}) => std("#b87a5a", { roughness: 0.4, metalness: 0.95, ...o }),
  /** Painted iron castings: motors, pump volutes, valve bodies. */
  cast: (color: T.ColorRepresentation, o: Look = {}) => std(color, { roughness: 0.55, metalness: 0.15, bumpMap: grain(), bumpScale: 0.6, ...o }),
  /** Moulded plastic: housings, tanks, trays, caps. */
  plastic: (color: T.ColorRepresentation, o: Look = {}) => std(color, { roughness: 0.52, ...o }),
  /** Rigid grey PVC pipe and fittings. */
  pvc: (o: Look = {}) => std("#8d969a", { roughness: 0.4, ...o }),
  /** Black elastomer foam round a cold pipe. */
  foam: (o: Look = {}) => std("#34383a", { roughness: 0.95, bumpMap: grain(), bumpScale: 0.5, ...o }),
  rubber: (o: Look = {}) => std("#1f2223", { roughness: 0.85, bumpMap: grain(), bumpScale: 0.25, ...o }),
  /** Clear glass: seen by what it reflects. Never casts a shadow. */
  glass: (o: Look = {}) => std("#e6efee", { roughness: 0.05, transparent: true, opacity: 0.14, side: T.DoubleSide, forceSinglePass: true, depthWrite: false, ...o }),
  /** Greenhouse film: milky, slightly glossy. */
  film: (o: Look = {}) => std("#eef2f1", { roughness: 0.28, transparent: true, opacity: 0.4, side: T.DoubleSide, forceSinglePass: true, depthWrite: false, ...o }),
  /** A lamp or a display: dark until `emissiveIntensity` is raised. */
  lit: (color: T.ColorRepresentation, o: Look = {}) => std("#30363a", { roughness: 0.3, emissive: new T.Color(color), emissiveIntensity: 0, ...o }),
};

/* ------------------------------------------------------------ shapes */

/** Lays a surface over a shape at its real size, `tile` metres to a copy, so a texture is as coarse on a post as on a panel. */
export function metric<G extends T.BufferGeometry>(geo: G, tile = 0.4): G {
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal"), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
    const [u, v] = y >= x && y >= z ? [p.getX(i), p.getZ(i)] : x >= z ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
  return geo;
}
export const box = (w: number, h: number, d: number) => metric(new T.BoxGeometry(w, h, d));
/** A box with its edges broken: sheet metal and castings never end in a knife edge. */
export const rbox = (w: number, h: number, d: number, r = 0.008, seg = 2) => metric(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.05, h / 2.05, d / 2.05)));
/** Cylinders standing (cyl), or lying along x or z. */
export const cyl = (r0: number, len: number, seg = 24, r1 = r0, open = false) => metric(new T.CylinderGeometry(r1, r0, len, seg, 1, open));
export const cylX = (r: number, len: number, seg = 24) => metric(new T.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2));
export const cylZ = (r: number, len: number, seg = 24) => metric(new T.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2));
/** A round profile turned about y: [radius, height] from the bottom up. */
export const turned = (points: [number, number][], seg = 32) => metric(new T.LatheGeometry(points.map(([r, y]) => new T.Vector2(r, y)), seg));
/** A flat outline given thickness along z, centred on it; `bevel` breaks its edges. */
export function plateOf(shape: T.Shape, depth: number, bevel = 0, seg = 12) {
  const geo = new T.ExtrudeGeometry(shape, { depth: Math.max(0.0005, depth - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: seg });
  return metric(geo.translate(0, 0, -(depth - bevel * 2) / 2));
}
/** A folded or rolled profile (angle, channel, tube wall) run along z for `len`, centred. */
export const profile = (outline: [number, number][], len: number) => plateOf(new T.Shape(outline.map(([x, y]) => new T.Vector2(x, y))), len);

/** A route through corner points with rounded elbows. */
export function route(points: T.Vector3[], bend = 0.05): T.CurvePath<T.Vector3> {
  const path = new T.CurvePath<T.Vector3>();
  let from = points[0].clone();
  for (let i = 1; i < points.length; i++) {
    const c = points[i];
    if (i === points.length - 1) { path.add(new T.LineCurve3(from, c.clone())); break; }
    const next = points[i + 1], dIn = c.clone().sub(points[i - 1]).normalize(), dOut = next.clone().sub(c).normalize();
    const r = Math.min(bend, c.distanceTo(points[i - 1]) / 2, next.distanceTo(c) / 2), p1 = c.clone().addScaledVector(dIn, -r), p2 = c.clone().addScaledVector(dOut, r);
    if (from.distanceTo(p1) > 1e-4) path.add(new T.LineCurve3(from, p1));
    path.add(new T.QuadraticBezierCurve3(p1, c.clone(), p2));
    from = p2;
  }
  return path;
}
/** Rings along a route, close in the bends and far apart on the straights, so a long pipe costs little and an elbow stays round. */
function rings(path: T.CurvePath<T.Vector3>): number[] {
  const lens = path.getCurveLengths(), total = lens[lens.length - 1], out = [0];
  path.curves.forEach((c, i) => {
    const a = i ? lens[i - 1] : 0, b = lens[i], n = c instanceof T.LineCurve3 ? 1 : 7;
    for (let k = 1; k <= n; k++) out.push((a + ((b - a) * k) / n) / total);
  });
  return out;
}
/** A pipe or cable along a route. */
export function pipe(path: T.CurvePath<T.Vector3>, r: number, seg = 14): T.BufferGeometry {
  const us = rings(path), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], total = path.getLength();
  const p = new T.Vector3(), t = new T.Vector3(), n = new T.Vector3(), b = new T.Vector3(), was = new T.Vector3(), turn = new T.Quaternion();
  us.forEach((u, i) => {
    path.getPointAt(u, p); path.getTangentAt(u, t);
    if (!i) { n.set(0, 1, 0); if (Math.abs(t.y) > 0.9) n.set(1, 0, 0); n.addScaledVector(t, -n.dot(t)).normalize(); }
    else { n.applyQuaternion(turn.setFromUnitVectors(was, t)); n.addScaledVector(t, -n.dot(t)).normalize(); }
    was.copy(t); b.crossVectors(t, n);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), x = n.x * c + b.x * s, y = n.y * c + b.y * s, z = n.z * c + b.z * s;
      pos.push(p.x + x * r, p.y + y * r, p.z + z * r); nor.push(x, y, z); uv.push((u * total) / 0.4, ((j / seg) * Math.PI * 2 * r) / 0.4);
      if (i && j) { const k = i * (seg + 1) + j; idx.push(k - seg - 2, k, k - 1, k - seg - 2, k - seg - 1, k); }
    }
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("normal", new T.Float32BufferAttribute(nor, 3)).setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/* ------------------------------------------------------------ putting together */

export function part(parent: T.Object3D, geo: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0): T.Mesh {
  const o = new T.Mesh(geo, m), clear = m.transparent;
  o.position.set(x, y, z);
  o.castShadow = !clear;
  o.receiveShadow = !clear;
  parent.add(o);
  return o;
}
export function group(parent: T.Object3D | null, x = 0, y = 0, z = 0): T.Group {
  const g = new T.Group();
  g.position.set(x, y, z);
  parent?.add(g);
  return g;
}
/** Marks what is moved, hidden or tinted by itself later on: `fuse` leaves it a thing of its own, joined only within. */
export function live<O extends T.Object3D>(o: O): O { o.userData.live = true; return o; }
/** Marks an effect: it does not count toward the size of the model, and `fuse` leaves it alone. */
export function fx<O extends T.Object3D>(o: O): O { o.userData.fx = true; return o; }

/** Many of one small thing: bolts, clips, fins. Each place is a position, and the direction its +y end points. */
export function scatter(parent: T.Object3D, geo: T.BufferGeometry, m: T.Material, places: { at: T.Vector3; up?: T.Vector3; size?: number }[]): void {
  const q = new T.Quaternion(), y = v3(0, 1, 0);
  for (const { at, up, size } of places) {
    const o = part(parent, geo, m, at.x, at.y, at.z);
    if (up) o.quaternion.copy(q.setFromUnitVectors(y, up));
    if (size) o.scale.setScalar(size);
  }
}
/** A hexagon head on its washer, standing on y = 0. `r` is the thread, 3 to 8 mm. */
export function boltHead(r = 0.005): T.BufferGeometry {
  return join([new T.CylinderGeometry(r * 2.1, r * 2.1, r * 0.35, 16).translate(0, r * 0.17, 0), new T.CylinderGeometry(r * 1.55, r * 1.65, r * 1.15, 6).translate(0, r * 0.9, 0)]);
}
/** Several shapes as one. */
export function join(list: T.BufferGeometry[]): T.BufferGeometry {
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g)), count = flat.reduce((n, g) => n + g.getAttribute("position").count, 0);
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  let at = 0;
  for (const g of flat) {
    pos.set(g.getAttribute("position").array as Float32Array, at * 3);
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    nor.set(g.getAttribute("normal").array as Float32Array, at * 3);
    const t = g.getAttribute("uv");
    if (t) uv.set(t.array as Float32Array, at * 2);
    at += g.getAttribute("position").count;
  }
  return new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(pos, 3)).setAttribute("normal", new T.BufferAttribute(nor, 3)).setAttribute("uv", new T.BufferAttribute(uv, 2));
}

/** A small printed plate facing +z: a machine's name, a bed's number. Text is given, never made up. */
export function sign(parent: T.Object3D, lines: string[], w: number, h: number, x: number, y: number, z: number, o: { ground?: string; ink?: string } = {}): T.Mesh {
  const px = 640, tex = drawn(`sign:${lines.join("|")}:${w}x${h}:${o.ground ?? ""}`, px, Math.round((px * h) / w), (g) => {
    const H = Math.round((px * h) / w), pad = H * 0.12, step = (H - pad * 2) / lines.length;
    g.fillStyle = o.ground ?? "#f5f6f4"; g.fillRect(0, 0, px, H);
    g.fillStyle = o.ink ?? "#1f2629"; g.textAlign = "center"; g.textBaseline = "middle";
    lines.forEach((line, i) => {
      let size = step * (i ? 0.62 : 0.8);
      g.font = `700 ${size}px Pretendard, system-ui, sans-serif`;
      const wide = g.measureText(line).width;
      if (wide > px - pad * 2) { size *= (px - pad * 2) / wide; g.font = `700 ${size}px Pretendard, system-ui, sans-serif`; }
      g.fillText(line, px / 2, pad + step * (i + 0.54));
    });
  }, { repeat: false });
  return part(parent, new T.PlaneGeometry(w, h), std("#ffffff", { map: tex, roughness: 0.5 }), x, y, z);
}

/**
 * Joins what stands still into one mesh for each material, so a machine of two
 * hundred parts is drawn in a dozen calls. Anything marked `live` stays on its
 * own and is joined within itself; effects, instances and lines are left alone.
 */
export function fuse(root: T.Object3D): void {
  root.updateMatrixWorld(true);
  const rigs: T.Object3D[] = [root];
  const parts = new Map<string, { m: T.Material; cast: boolean; receive: boolean; list: { geo: T.BufferGeometry; at: T.Matrix4 }[] }>(), gone: T.Mesh[] = [];
  const back = new T.Matrix4().copy(root.matrixWorld).invert();
  const walk = (o: T.Object3D) => {
    for (const c of o.children) {
      if (c.userData.live) { rigs.push(c); continue; }
      if (c.userData.fx) continue;
      if (c instanceof T.Mesh && !(c instanceof T.InstancedMesh) && !Array.isArray(c.material)) {
        const m = c.material as T.Material, key = `${m.uuid}:${c.castShadow}:${c.receiveShadow}:${c.renderOrder}`;
        const slot = parts.get(key) ?? { m, cast: c.castShadow, receive: c.receiveShadow, list: [] };
        slot.list.push({ geo: c.geometry, at: new T.Matrix4().multiplyMatrices(back, c.matrixWorld) });
        parts.set(key, slot);
        gone.push(c);
      }
      walk(c);
    }
  };
  // A live mesh has nothing to join with; only what hangs under it is walked.
  walk(root);
  if (gone.length > 1 && !(root instanceof T.Mesh)) {
    for (const { m, cast, receive, list } of parts.values()) {
      const count = list.reduce((n, { geo }) => n + (geo.index ? geo.index.count : geo.getAttribute("position").count), 0), tinted = m instanceof T.MeshStandardMaterial && m.vertexColors;
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), col = tinted ? new Float32Array(count * 3).fill(1) : null;
      const p = new T.Vector3(), n = new T.Vector3(), nm = new T.Matrix3();
      let k = 0;
      for (const { geo, at } of list) {
        const gp = geo.getAttribute("position"), gn = geo.getAttribute("normal"), gu = geo.getAttribute("uv"), gc = geo.getAttribute("color"), index = geo.index, size = index ? index.count : gp.count, mirrored = at.determinant() < 0;
        nm.getNormalMatrix(at);
        for (let i = 0; i < size; i++, k++) {
          // A mirrored part has its corners the other way round, or it would be seen from inside.
          const turn = mirrored ? i - (i % 3) + [0, 2, 1][i % 3] : i, j = index ? index.getX(turn) : turn;
          p.fromBufferAttribute(gp, j).applyMatrix4(at).toArray(pos, k * 3);
          n.fromBufferAttribute(gn, j).applyMatrix3(nm).normalize().toArray(nor, k * 3);
          if (gu) { uv[k * 2] = gu.getX(j); uv[k * 2 + 1] = gu.getY(j); }
          if (col && gc) { col[k * 3] = gc.getX(j); col[k * 3 + 1] = gc.getY(j); col[k * 3 + 2] = gc.getZ(j); }
        }
      }
      const geo = new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(pos, 3)).setAttribute("normal", new T.BufferAttribute(nor, 3)).setAttribute("uv", new T.BufferAttribute(uv, 2));
      if (col) geo.setAttribute("color", new T.BufferAttribute(col, 3));
      const o = new T.Mesh(geo, m);
      o.castShadow = cast; o.receiveShadow = receive;
      root.add(o);
    }
    const shapes = new Set(gone.map((o) => o.geometry));
    for (const o of gone) {
      // Something live may hang under a joined part: it moves up to the root, where it already was in the world.
      for (const c of [...o.children]) if (c.userData.live || c.userData.fx || c.children.length) root.attach(c);
      o.removeFromParent();
    }
    shapes.forEach((g) => g.dispose());
  }
  for (const rig of rigs.slice(1)) fuse(rig);
}

/** The size of a model, effects left out. */
export function boundsOf(root: T.Object3D): T.Box3 {
  const all = new T.Box3(), one = new T.Box3();
  root.updateMatrixWorld(true);
  const walk = (o: T.Object3D) => {
    if (o.userData.fx || !o.visible) return;
    if (o instanceof T.Mesh) {
      if (o instanceof T.InstancedMesh) { o.computeBoundingBox(); one.copy(o.boundingBox!).applyMatrix4(o.matrixWorld); }
      else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); one.copy(o.geometry.boundingBox!).applyMatrix4(o.matrixWorld); }
      all.union(one);
    }
    o.children.forEach(walk);
  };
  walk(root);
  return all;
}
