import * as T from "three";
import { drawn, join, M, metric, rbox, turned, v3 } from "./kit";

/**
 * A machine as one of many, in the whole house: the same machine at the same
 * size, made of plain shapes, with its small things drawn on instead of built.
 * Each builder switches to these by itself, so the two cannot drift apart.
 */
type P2 = [number, number];

/* ------------------------------------------------------------ plain shapes */

/** As many points of an outline as show: the ones left out lie no more than `by` from the line that takes their place. */
export function plain(points: P2[], by: number): P2[] {
  const a = points[0], b = points[points.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy;
  let far = by, at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i], t = long ? T.MathUtils.clamp(((x - a[0]) * dx + (y - a[1]) * dy) / long, 0, 1) : 0, d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
    if (d > far) { far = d; at = i; }
  }
  return at ? [...plain(points.slice(0, at + 1), by), ...plain(points.slice(at), by).slice(1)] : [a, b];
}
/** Drops the triangles that cover nothing: where a profile meets its axis, every second one. */
export function solid<G extends T.BufferGeometry>(geo: G): G {
  const p = geo.getAttribute("position"), from = geo.index!, kept: number[] = [], same = (a: number, b: number) => Math.abs(p.getX(a) - p.getX(b)) + Math.abs(p.getY(a) - p.getY(b)) + Math.abs(p.getZ(a) - p.getZ(b)) < 1e-6;
  for (let i = 0; i < from.count; i += 3) { const a = from.getX(i), b = from.getX(i + 1), c = from.getX(i + 2); if (!same(a, b) && !same(b, c) && !same(c, a)) kept.push(a, b, c); }
  geo.setIndex(kept);
  return geo;
}
/** A round part with few sides and few steps. A corner is made of two rings, or its shading would run over it and the part look like dough. */
export function rough(points: P2[], seg: number, by = 0.003) {
  const line = plain(points, by), out: P2[] = [];
  line.forEach((q, i) => {
    const p = line[i - 1], n = line[i + 1];
    out.push(q);
    if (p && n && (q[0] - p[0]) * (n[0] - q[0]) + (q[1] - p[1]) * (n[1] - q[1]) < 0.8 * Math.hypot(q[0] - p[0], q[1] - p[1]) * Math.hypot(n[0] - q[0], n[1] - q[1])) out.push(q);
  });
  return solid(turned(out, seg));
}
/**
 * One material for all that is painted, moulded or printed: each part takes the
 * colour of the material it was built with, darker where its corners say so,
 * and what was printed is printed on one card. So a machine is one draw, keeps
 * its nameplate, and cannot come to differ from the one on the bench. `keep`
 * stays as it is, and so do lamps. The material has a picture and coloured
 * corners, like the house itself, and is drawn by the same program.
 */
export function onOneCard(root: T.Object3D, name: string, keep: readonly T.Material[], ground: T.Color): void {
  type Part = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  type Box = [number, number, number, number];
  const parts: Part[] = [], lamps: Part[] = [], W = 512, H = 256, TALL = 92, prints: { from: HTMLCanvasElement; cut: Box; to: Box }[] = [], made = new Map<string, T.BufferGeometry>();
  root.traverse((o) => { if (o instanceof T.Mesh && !o.userData.fx && o.material instanceof T.MeshStandardMaterial && !keep.includes(o.material)) (o.material.emissive.getHex() ? lamps : parts).push(o as Part); });
  // The collar of a lamp never changes: it goes with the rest.
  for (const lens of lamps) for (const o of [...lens.parent!.children]) if (o !== lens) lens.parent!.parent!.attach(o);
  let x = 0, y = 0;
  for (const o of parts) {
    const { geometry: was, material: { map, color, metalness } } = o, key = `${was.uuid}:${o.material.uuid}`;
    let geo = made.get(key);
    if (!geo) {
      const p = was.getAttribute("position"), n = p.count, shade = was.getAttribute("color"), t = was.getAttribute("uv"), uv = new Float32Array(n * 2), col = new Float32Array(n * 3).fill(1);
      if (map) {
        // As much of the picture as the part shows, no larger than it can be seen from here.
        const from = map.image as HTMLCanvasElement, us = Array.from({ length: n }, (_, i) => t.getX(i)), vs = Array.from({ length: n }, (_, i) => t.getY(i)), u = Math.min(...us), v = Math.min(...vs), du = Math.max(...us) - u, dv = Math.max(...vs) - v, w = Math.round((TALL * du * from.width) / (dv * from.height));
        if (x + w > W) { x = 0; y += TALL + 4; }
        prints.push({ from, cut: [u * from.width, (1 - v - dv) * from.height, du * from.width, dv * from.height], to: [x, y, w, TALL] });
        for (let i = 0; i < n; i++) { uv[i * 2] = (x + 0.5 + ((us[i] - u) / du) * (w - 1)) / W; uv[i * 2 + 1] = 1 - (y + 0.5 + (1 - (vs[i] - v) / dv) * (TALL - 1)) / H; }
        x += w + 4;
      } else {
        // The last corner of the card is white. Metal shows its surroundings, which are darker than it is itself: here it has to be that dark.
        for (let i = 0; i < n; i++) { uv[i * 2] = 1 - 12 / W; uv[i * 2 + 1] = 12 / H; const k = (1 - metalness * 0.3) * (shade ? shade.getX(i) : 1); col[i * 3] = color.r * k; col[i * 3 + 1] = color.g * k; col[i * 3 + 2] = color.b * k; }
      }
      geo = new T.BufferGeometry().setAttribute("position", p).setAttribute("normal", was.getAttribute("normal")).setAttribute("uv", new T.BufferAttribute(uv, 2)).setAttribute("color", new T.BufferAttribute(col, 3)).setIndex(was.index);
      made.set(key, geo);
    }
    o.geometry = geo;
  }
  const map = drawn(`card:${name}`, W, H, (g) => {
    g.fillStyle = `#${ground.getHexString()}`; g.fillRect(0, 0, W, H);
    for (const { from, cut, to } of prints) g.drawImage(from, ...cut, ...to);
    g.fillStyle = "#ffffff"; g.fillRect(W - 24, H - 24, 24, 24);
  }, { repeat: false }), card = new T.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.5 });
  // What was printed was see-through, and drawn after the rest.
  for (const o of parts) { o.material = card; o.castShadow = o.receiveShadow = true; o.renderOrder = 0; }
}

/** A plate, bar or block with one flat cut along each edge: enough to catch the light, at a seventh of what a rounded one costs. */
export function cut(w: number, h: number, d: number, b = 0.0015) {
  const half = [w / 2, h / 2, d / 2], cut = Math.min(b, ...half.map((v) => v * 0.9)), pos: number[] = [], u = v3(0, 0, 0), v = v3(0, 0, 0);
  /** The corner with these signs, as it lies on the side across axis `a`. */
  const at = (sign: number[], a: number) => v3(...(sign.map((k, i) => k * (half[i] - (i === a ? 0 : cut))) as [number, number, number]));
  const face = (...c: T.Vector3[]) => {
    const out = u.subVectors(c[1], c[0]).cross(v.subVectors(c[2], c[0])).dot(c[0]) > 0;
    for (let i = 2; i < c.length; i++) for (const q of out ? [c[0], c[i - 1], c[i]] : [c[0], c[i], c[i - 1]]) pos.push(q.x, q.y, q.z);
  };
  const way = (a: number, ka: number, b: number, kb: number, c: number, kc: number) => { const s = [0, 0, 0]; s[a] = ka; s[b] = kb; s[c] = kc; return s; };
  for (let a = 0; a < 3; a++) for (const k of [-1, 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    face(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => at(way(a, k, b, p, c, q), a)));
    for (const j of [-1, 1]) face(at(way(a, k, b, j, c, -1), a), at(way(a, k, b, j, c, 1), a), at(way(a, k, b, j, c, 1), b), at(way(a, k, b, j, c, -1), b));
    for (const j of a ? [] : [-1, 1]) for (const i of [-1, 1]) { const s = way(a, k, b, j, c, i); face(at(s, 0), at(s, 1), at(s, 2)); }
  }
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return metric(geo);
}
/** Zinc in the whole house: matt and pale as it is from across a yard, with coloured corners (all white) for the sake of the shared program. */
export const farZinc = (color = "#ccd2d4") => M.galv({ color, metalness: 0.35, roughness: 0.55, vertexColors: true });

/* ------------------------------------------------------------ one coat, with the small things drawn on it */

/** Dots of a machine's picture to a metre, and its size in dots. */
export type Sheet = { k: number; w: number; h: number };
/** One side of a machine on its picture, as it is seen from in front of it: where x = 0 and y = 0 of that side lie, in dots. */
export type Face = { x: number; y: number };
/** A plain colour, until `oneCoat` puts it on. */
export const tone = (color: string) => new T.MeshLambertMaterial({ color });
/**
 * Everything that only has a tone gets the machine's one coat and keeps its
 * colour corner by corner, so a whole machine is one draw and one kind of
 * material. `blank` is a white spot on the coat's picture.
 */
export function oneCoat(root: T.Object3D, coat: T.Material, blank: [number, number]) {
  root.traverse((o) => {
    if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshLambertMaterial)) return;
    const geo = (o.geometry as T.BufferGeometry).clone(), n = geo.getAttribute("position").count, col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { o.material.color.toArray(col, i * 3); uv.set(blank, i * 2); }
    o.geometry = geo.setAttribute("color", new T.BufferAttribute(col, 3)).setAttribute("uv", new T.BufferAttribute(uv, 2));
    o.material = coat;
  });
}
/** Lays the picture straight on a shape that looks to +z, so what is drawn at a place of the side is on that place. x and y say where the shape's own middle is. */
export function fromSheet<G extends T.BufferGeometry>(geo: G, s: Sheet, at: Face, x = 0, y = 0): G {
  const p = geo.getAttribute("position"), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (at.x + (p.getX(i) + x) * s.k) / s.w; uv[i * 2 + 1] = 1 - (at.y - (p.getY(i) + y) * s.k) / s.h; }
  geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
  return geo;
}
/** A cabinet with its edges broken and all it carries flat on its four sides drawn on them. Open above and below, where other parts close it. */
export function drawnCabinet(w: number, h: number, d: number, r: number, y0: number, s: Sheet, sides: Record<"right" | "left" | "front" | "back", Face>): T.BufferGeometry {
  const whole = rbox(w, h, d, r, 1).translate(0, h / 2, 0), n = whole.getAttribute("position").count / 6;
  // The box is made a side at a time: right, left, top, bottom, front, back. Each is turned to the front, given its picture and turned back.
  return join(([["right", 0, Math.PI / 2], ["left", 1, -Math.PI / 2], ["front", 4, 0], ["back", 5, Math.PI]] as const).map(([name, i, yaw]) => {
    const side = new T.BufferGeometry();
    for (const key of ["position", "normal"]) side.setAttribute(key, new T.BufferAttribute((whole.getAttribute(key).array as Float32Array).slice(i * n * 3, (i + 1) * n * 3), 3));
    return fromSheet(side.rotateY(-yaw), s, sides[name], 0, y0).rotateY(yaw);
  }));
}
/** Draws one side in metres, y up, and nothing outside it. */
export function drawFace(g: CanvasRenderingContext2D, s: Sheet, at: Face, x0: number, x1: number, y0: number, y1: number, draw: (box: (x: number, y: number, w: number, h: number, fill: string) => void, disc: (x: number, y: number, r: number, fill: string) => void) => void) {
  g.save();
  g.setTransform(s.k, 0, 0, -s.k, at.x, at.y);
  g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
  // Boxes and discs are given by their middle, as parts are.
  draw((x, y, w, h, fill) => { g.fillStyle = fill; g.fillRect(x - w / 2, y - h / 2, w, h); }, (x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); });
  g.restore();
}
