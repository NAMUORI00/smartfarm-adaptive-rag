import * as T from "three";
import type { Tone } from "../stage-cues";
import { drawn, fx, group, live, M, part, pipe, seeded, turned, v3 } from "./kit";

/**
 * How a model shows what was reported: the lamp on a machine, the line on the
 * floor round one that needs looking at, arrows on a pipe that carries water,
 * and moving air. Nothing here makes up a value; without a report nothing moves.
 */
export type DeviceInput = {
  target: string | null;
  on: boolean;
  percent: number | null;
  tone: "ok" | "attention";
  health?: "ok" | "fault" | "offline" | "suspect";
  /** Pump: how full the tank is reported, 0 to 1, and the flow and pressure in L/min and bar; null without a report. */
  tank?: number | null; flow?: number | null; pressure?: number | null;
  /** settling: a change is being applied (the status light blinks green); differs: the output stays away from the request (amber). */
  progress?: "settling" | "differs" | null;
};
/** One animation step. `still` means reduced motion or stopped readings: nothing moves, every state is drawn statically. */
export type Tick = { dt: number; clock: number; still: boolean; camera: T.Camera; /** Pixels of the page to a metre of the scene. */ px: number };
/** Colours for air and mist that read on both the light and the dark stage. */
export type Palette = { air: T.Color; mist: T.Color };
export type StatusState = "fault" | "attention" | "settling" | "on" | "off";
export type { Tone };

export const STATUS = { ok: new T.Color("#35b36f"), warn: new T.Color("#f0a21c"), danger: new T.Color("#e2453a"), off: new T.Color("#59625f") };
// A fault is amber like everything that asks to be looked at; it blinks harder. Red is kept for urgent alerts, which are said of a zone.
const statusColor = (state: StatusState) => (state === "fault" || state === "attention" ? STATUS.warn : state === "off" ? STATUS.off : STATUS.ok);

/** Blink level for a status light: hard and quick for a fault, slow for attention, a soft pulse while a change is applied, steady otherwise. */
export function blink(state: StatusState | "danger", tick: Tick) {
  if (tick.still) return 1;
  if (state === "fault" || state === "danger") return (tick.clock * 1.8) % 1 < 0.55 ? 1 : 0.12;
  if (state === "attention") return 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(tick.clock * Math.PI * 1.2));
  if (state === "settling") return 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(tick.clock * Math.PI * 2.4));
  return 1;
}

/** An indicator lamp as it is on a control box: a lens in a collar, no halo round it. `r` is the lens. Stands on y = 0 of its place. */
export function lampOn(parent: T.Object3D, at: T.Vector3, up = v3(0, 1, 0), r = 0.018) {
  const g = live(group(parent, at.x, at.y, at.z));
  g.quaternion.setFromUnitVectors(v3(0, 1, 0), up);
  part(g, turned([[0, 0], [r * 1.45, 0], [r * 1.45, r * 0.45], [r * 1.12, r * 0.62], [r * 1.05, r * 0.62]], 28), M.plastic("#24292b"));
  const lens = M.lit("#ffffff", { roughness: 0.18 });
  const cap = live(part(g, turned([[r, r * 0.5], [r, r * 1.05], [r * 0.86, r * 1.5], [r * 0.5, r * 1.8], [0, r * 1.9]], 28), lens));
  cap.castShadow = false;
  return (state: StatusState, tick: Tick) => {
    const c = statusColor(state), k = state === "off" ? 0 : blink(state, tick);
    lens.color.copy(c).multiplyScalar(state === "off" ? 0.7 : 0.45 + 0.25 * k);
    lens.emissive.copy(c);
    lens.emissiveIntensity = k * 1.35;
  };
}

/** A line on the floor round a machine that needs looking at. Out of sight while all is well. */
export function floorRing(parent: T.Object3D, { x, y = 0, z, w, d }: Built["footprint"]) {
  const look = new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }), r = 0.1, X = w / 2 + 0.16, Z = d / 2 + 0.16, t = 0.022;
  const outline = (X: number, Z: number, r: number, path: T.Path) => {
    path.moveTo(-X + r, -Z); path.lineTo(X - r, -Z); path.absarc(X - r, -Z + r, r, -Math.PI / 2, 0, false); path.lineTo(X, Z - r); path.absarc(X - r, Z - r, r, 0, Math.PI / 2, false);
    path.lineTo(-X + r, Z); path.absarc(-X + r, Z - r, r, Math.PI / 2, Math.PI, false); path.lineTo(-X, -Z + r); path.absarc(-X + r, -Z + r, r, Math.PI, Math.PI * 1.5, false);
    return path;
  };
  const shape = outline(X, Z, r, new T.Shape()) as T.Shape;
  shape.holes.push(outline(X - t, Z - t, r - t, new T.Path()));
  const o = fx(new T.Mesh(new T.ShapeGeometry(shape, 10).rotateX(-Math.PI / 2), look));
  o.position.set(x, y + 0.004, z);
  o.visible = false;
  parent.add(o);
  return (state: StatusState, tick: Tick) => {
    o.visible = state === "fault" || state === "attention";
    if (!o.visible) return;
    look.color.copy(statusColor(state));
    look.opacity = 0.35 + 0.6 * blink(state, tick);
  };
}

/* ------------------------------------------------------------ what moves */

/** Chevrons as they are on pipe-marking tape, pointing along u. */
const chevrons = () => drawn("chevrons", 128, 64, (g) => {
  g.clearRect(0, 0, 128, 64);
  g.fillStyle = "#fff";
  g.beginPath(); g.moveTo(38, 6); g.lineTo(70, 6); g.lineTo(94, 32); g.lineTo(70, 58); g.lineTo(38, 58); g.lineTo(62, 32); g.closePath(); g.fill();
});
/**
 * Marking arrows on a pipe, in the direction the water goes, for as long as it
 * flows. `r` is the pipe's own radius.
 */
export function pipeArrows(parent: T.Object3D, path: T.CurvePath<T.Vector3>, r: number, color: T.ColorRepresentation, o: { pitch?: number; around?: number } = {}) {
  const pitch = o.pitch ?? Math.max(0.09, r * 3.4), around = o.around ?? 3, geo = pipe(path, r * 1.012 + 0.0006, 20), uv = geo.getAttribute("uv") as T.BufferAttribute, lap = (Math.PI * 2 * r * 1.012 + 0.0006 * 2 * Math.PI) / 0.4;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 0.4) / pitch, (uv.getY(i) / lap) * around);
  const map = chevrons().clone();
  map.needsUpdate = true;
  const look = new T.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, opacity: 0.25 });
  const band = fx(new T.Mesh(geo, look));
  band.renderOrder = 2;
  parent.add(band);
  return (running: boolean, speed: number, tick: Tick) => {
    look.opacity = running ? 0.95 : 0;
    if (running && !tick.still) map.offset.x = (map.offset.x - (tick.dt * speed) / pitch) % 1;
  };
}

export type StreakArea = { origin: T.Vector3; dir: T.Vector3; a: T.Vector3; b: T.Vector3; travel: number; length: number };
/** Thin ribbons that stream through an opening: air from a fan, a vent or a heater outlet. */
export function airStreaks(parent: T.Object3D, n: number, width: number) {
  const geo = new T.BufferGeometry(), pos = new Float32Array(n * 12), col = new Float32Array(n * 16), idx: number[] = [];
  // Tail, two shoulders and head: a sliver, faint at both ends.
  for (let i = 0; i < n; i++) { const k = i * 4; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  geo.setIndex(idx);
  geo.setAttribute("position", new T.BufferAttribute(pos, 3));
  geo.setAttribute("color", new T.BufferAttribute(col, 4));
  const ribbons = fx(new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true })));
  ribbons.frustumCulled = false;
  ribbons.visible = false;
  parent.add(ribbons);
  const rand = seeded(`streak${n}`), ra = new Float32Array(n), rb = new Float32Array(n), phase = new Float32Array(n);
  for (let i = 0; i < n; i++) { ra[i] = rand(); rb[i] = rand(); phase[i] = rand(); }
  const view = v3(0, 0, 0), side = v3(0, 0, 0), base = v3(0, 0, 0), head = v3(0, 0, 0), pt = v3(0, 0, 0), q = new T.Quaternion();
  return (active: boolean, area: StreakArea, density: number, speed: number, color: T.Color, tick: Tick) => {
    ribbons.visible = active && density > 0;
    if (!ribbons.visible) return;
    tick.camera.getWorldDirection(view);
    parent.getWorldQuaternion(q);
    view.applyQuaternion(q.invert());
    // Never thinner than two pixels of the page: thinner than that it is a scratch on the glass, not air.
    side.crossVectors(area.dir, view).normalize().multiplyScalar(Math.max(width, 2.2 / tick.px) / 2);
    const shown = Math.max(1, Math.round(n * Math.min(1, density)));
    for (let i = 0; i < n; i++) {
      if (!tick.still) phase[i] = (phase[i] + tick.dt * speed * (0.75 + 0.5 * ra[i])) % 1;
      const u = phase[i];
      let sa = ra[i] * 2 - 1, sb = rb[i] * 2 - 1;
      base.copy(area.origin).addScaledVector(area.a, sa).addScaledVector(area.b, sb);
      head.copy(base).addScaledVector(area.dir, u * area.travel);
      const alpha = i < shown ? Math.sin(Math.PI * u) * 0.5 : 0;
      let k = i * 4;
      for (const [back, s, fade] of [[1, 0, 0], [0.35, 1, 1], [0.35, -1, 1], [0, 0, 0]] as const) {
        pt.copy(head).addScaledVector(area.dir, -area.length * back);
        pos[k * 3] = pt.x + side.x * s; pos[k * 3 + 1] = pt.y + side.y * s; pos[k * 3 + 2] = pt.z + side.z * s;
        col[k * 4] = color.r; col[k * 4 + 1] = color.g; col[k * 4 + 2] = color.b; col[k * 4 + 3] = alpha * fade;
        k++;
      }
    }
    geo.getAttribute("position").needsUpdate = true;
    geo.getAttribute("color").needsUpdate = true;
  };
}
/** A faint disc over spinning blades, so a running fan still reads as running with motion reduced. Faces +z. */
export function blurDisc(parent: T.Object3D, r0: number, r1: number, color: T.ColorRepresentation, x: number, y: number, z: number) {
  const look = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide, forceSinglePass: true }), o = fx(new T.Mesh(new T.RingGeometry(r0, r1, 56), look));
  o.position.set(x, y, z);
  parent.add(o);
  return look;
}

/* ------------------------------------------------------------ a machine */

export type DevState = { spec: DeviceInput; running: boolean; /** 0 to 1: how far open, spread or turned up. */ level: number; fault: boolean; state: StatusState };
/** Where a model is shown: alone on the bench with a piece of what it is fixed to, or in the house, which has those pieces itself. */
export type Place = "bench" | "house";
/** What a machine's own file returns. y = 0 is the floor, the front looks to +z, and sizes are real metres. */
export type Built = {
  group: T.Group;
  /** The floor it takes, for the line round it. */
  footprint: { x: number; z: number; w: number; d: number; /** Where that floor is, when the machine hangs above it. */ y?: number };
  /** What to press, when that is less than all of it. */
  body?: T.Box3;
  /** Each frame: turns, opens, lights. Reads only `s`; no report, no movement. */
  update: (s: DevState, tick: Tick) => void;
  /** The best side to look from on the bench, if not the usual front left. */
  from?: T.Vector3;
};
export type Build = (o: { palette: Palette; place: Place; /** The machine's name for its plate, already in the screen's language. */ label: string }) => Built;
export type DeviceModel = { group: T.Group; bounds: T.Box3; from: T.Vector3 | null; update: (spec: DeviceInput, tick: Tick) => void };
