import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { ModelSteer } from "../ModelNotes";
import type { Tick } from "./cues";
import { photographs } from "./kit";
import { buildCamera, buildLight, buildPainter, buildRenderer, buildSteer, closeStage, farmLightingAt, fitCamera, fitFlight, isDark, isSeen, pixelsPerMetre, readTokens } from "./stage";
import type { Flight } from "./stage";
import { reducedMotion, subscribe } from "../motion";

/** What a view frames, and from where: see fitFlight. */
export type Shot = { boxes: T.Box3 | T.Box3[]; kx: number; ky: number; from: T.Vector3; off?: [number, number] };
type Options<K extends string> = {
  /** How far contact shade reaches, in metres. */
  reach: number;
  /** The lowest and the highest one can look from, as angles from straight above. */
  tilt: [number, number];
  /** Colours of the page the drawing follows. The first is the stage itself. */
  tokens: Record<K | "stage", string>;
  onTheme: (tokens: Record<K | "stage", T.Color>, dark: boolean) => void;
  /** The hour changed the light: 0 at night, 1 by day. */
  onHour?: (daylight: number) => void;
  /** Whether readings are arriving; while they are not, everything stands still and the colour goes. */
  live: () => boolean;
  /** Whether anything in it moves by itself. A view at rest is drawn a few times a second. */
  moves?: () => boolean;
  /** The view as it first stands, and where "reset" goes back to. Null while there is nothing to show. */
  shot: () => Shot | null;
  onTurned: (turned: boolean) => void;
  /** The first picture stands. */
  onReady: () => void;
  /** The drawing stopped after it stood: the graphics card let go of it, or a frame failed. */
  onLost: () => void;
  /** It could not be built, or its first picture not drawn. */
  onFail: (error: unknown) => void;
  /** The mouse rests on the drawing, or left it. */
  point: (ray: T.Raycaster | null) => void;
  /** A plain press: not the end of a drag, a pinch or another button. */
  press: (ray: T.Raycaster) => void;
  /** One frame, before it is drawn. */
  frame: (tick: Tick) => void;
};

/**
 * Opens a 3D view on the page: the stage, the lens, and all that a hand does to
 * them. What stands on it and what it says is up to the caller. Throws where
 * the browser cannot draw.
 */
export function openView<K extends string>(el: HTMLElement, label: string, o: Options<K>) {
  const renderer = buildRenderer(el, label), canvas = renderer.domElement;
  let still = false;
  const scene = new T.Scene(), camera = buildCamera(), controls = new OrbitControls(camera, canvas), light = buildLight(scene, renderer), painter = buildPainter(renderer, scene, camera, o.reach), steps = buildSteer(camera, controls);
  let closed = false, frame = 0, frames = 0, seen = true, busy = 0, last = performance.now(), before = last, slow = 0, clock = 0, theme = "", minute = -1, flight: Flight | null = null, own = false, byHand = false, round = 0, placed = false, away = 1;
  // What stands still keeps its shadow: it is worked out again only when a view says so.
  renderer.shadowMap.autoUpdate = false;
  // Asked for in the settings of another window or by the device, it holds from that moment, also in a view that is open.
  const settleDown = () => { still = reducedMotion(); controls.enableDamping = !still; canvas.style.transition = still ? "" : "filter 400ms ease"; };
  settleDown();
  const unheard = subscribe(settleDown);
  [controls.minPolarAngle, controls.maxPolarAngle] = o.tilt;
  // The wheel brings closer what is under the pointer.
  controls.zoomToCursor = true;
  const stir = () => { busy = performance.now(); };
  controls.addEventListener("change", stir);
  /** Someone turns it themselves: the camera's own move ends, and the angle they chose is kept from here on. */
  const take = () => { flight = null; stir(); own = byHand = true; o.onTurned(true); };
  /** A button's step round it. Until a hand has moved the view, every step is framed as the first one was, so nothing turns out of the picture. */
  const turn = (angle: number) => {
    const shot = byHand ? null : o.shot();
    if (!shot) { take(); steps.turn(angle); return; }
    round += angle;
    flight = fitFlight(camera, shot.boxes, shot.kx, shot.ky, shot.from.clone().applyAxisAngle(new T.Vector3(0, 1, 0), round), shot.off);
    if (still) settle(flight);
    own = true;
    o.onTurned(true);
    stir();
  };
  const settle = (to: Flight) => { camera.position.copy(to.p); controls.target.copy(to.t); flight = null; };
  /** Frames what is on stage. The first time it is simply there; later it moves. */
  function home(now = false) {
    const shot = o.shot();
    if (!shot) { placed = false; return; }
    own = byHand = false;
    round = 0;
    steps.stop();
    o.onTurned(false);
    flight = fitFlight(camera, shot.boxes, shot.kx, shot.ky, shot.from, shot.off);
    away = flight.p.distanceTo(flight.t);
    controls.minDistance = away * 0.24;
    controls.maxDistance = away * 1.6;
    camera.far = away * 6;
    if (now || !placed || still) settle(flight);
    placed = true;
    stir();
  }

  const ray = new T.Raycaster(), mouse = new T.Vector2();
  const aimAt = (x: number, y: number) => {
    const r = el.getBoundingClientRect();
    mouse.set(((x - r.left) / r.width) * 2 - 1, (-(y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    return ray;
  };
  let aim: { x: number; y: number } | null = null, due = 0, down = { x: 0, y: 0 }, fingers = false;
  const moved = (e: PointerEvent) => Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6;
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" && !e.buttons) { aim = { x: e.clientX, y: e.clientY }; due = 0; return; }
    aim = null;
    o.point(null);
    if (fingers || moved(e)) { steps.stop(); take(); }
  });
  canvas.addEventListener("pointerleave", () => { aim = null; o.point(null); });
  canvas.addEventListener("pointerdown", (e) => { fingers = !e.isPrimary; if (e.isPrimary) down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointerup", (e) => { if (!fingers && !e.button && !moved(e)) o.press(aimAt(e.clientX, e.clientY)); });
  // While it zooms, what was under the pointer slides away: it is asked again once that has come to rest.
  canvas.addEventListener("wheel", (e) => { steps.stop(); take(); o.point(null); aim = { x: e.clientX, y: e.clientY }; due = performance.now() + 220; }, { passive: true });
  canvas.addEventListener("webglcontextlost", () => { if (!closed) o.onLost(); });

  const resize = () => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    fitCamera(camera, w, h);
    painter.setSize(w, h);
    stir();
    if (!own) home(true);
  };
  const watch = new ResizeObserver(resize);

  /** The page's colours and the hour, whenever either changed. */
  function follow() {
    const style = getComputedStyle(el), key = Object.values<string>(o.tokens).map((name) => style.getPropertyValue(name)).join();
    if (key !== theme) { theme = key; const t = readTokens(el, o.tokens); o.onTheme(t, isDark(t.stage)); stir(); }
    const m = Math.floor(Date.now() / 60000);
    if (m !== minute) { minute = m; const daylight = farmLightingAt(new Date()); light.at(daylight); o.onHour?.(daylight); renderer.shadowMap.needsUpdate = true; }
  }
  /** What is close is cut off less near the closer one stands, and only so near as it takes: from afar every bit of depth is needed to tell steel from steel. */
  function reachIn() {
    const near = away * 0.06 * Math.min(1, (camera.position.distanceTo(controls.target) / away) ** 2);
    if (Math.abs(near / camera.near - 1) < 0.02) return;
    camera.near = near;
    camera.updateProjectionMatrix();
  }
  function draw() {
    if (closed) return;
    frame = requestAnimationFrame(draw);
    try { step(); } catch (e) { cancelAnimationFrame(frame); console.error(e); o.onLost(); }
  }
  function step() {
    if (frames++ % 20 === 0) { seen = isSeen(el); follow(); }
    const now = performance.now(), gap = now - before, live = o.live();
    before = now;
    // Frames that keep coming late mean this machine is not up to it: give up the costly parts of the drawing, once a second at most.
    if (frames > 60 && gap < 500) { slow += (gap - slow) * 0.06; if (slow > 38 && seen) slow = painter.ease() ? -20 : -Infinity; }
    // Turning and flying get every frame, slow motion half of them, and a view in which nothing moves a few.
    if (!seen || frames % (flight || now - busy < 700 ? 1 : still || !live || o.moves?.() === false ? 12 : 2)) return;
    const dt = still || !live ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    clock += dt;
    canvas.style.filter = live ? "" : "saturate(0.3) brightness(0.97)";
    if (flight) {
      camera.position.lerp(flight.p, 0.14);
      controls.target.lerp(flight.t, 0.14);
      if (camera.position.distanceTo(flight.p) < 0.004 * flight.p.distanceTo(flight.t)) flight = null;
    }
    if (steps.step(still)) busy = now;
    controls.update();
    reachIn();
    camera.updateMatrixWorld();
    if (aim && now >= due) { o.point(aimAt(aim.x, aim.y)); aim = null; }
    o.frame({ dt, clock, still: !dt, camera, px: pixelsPerMetre(camera, controls.target, el) });
    painter.draw();
  }
  const steer: ModelSteer = { turn, zoom: (times) => { take(); steps.zoom(times); }, home: () => home() };
  return {
    el, scene, camera, light, canvas, steer, home, stir,
    /**
     * Sets things up and starts. What `build` yields between is one piece of work each: the page can take a press or a
     * key in between, and leaving the view half way leaves nothing behind.
     */
    async start(build: Iterable<unknown> = []) {
      // A bed without its leaves would be taken for a bare one: the picture waits for them.
      const photos = photographs();
      photos.catch(() => {});
      try {
        for (const _ of build) { await new Promise((ok) => setTimeout(ok)); if (closed) return; }
        watch.observe(el);
        resize();
        follow();
        o.frame({ dt: 0, clock: 0, still: true, camera, px: pixelsPerMetre(camera, controls.target, el) });
        await Promise.all([painter.warm(() => closed), photos]);
        if (closed) return;
        before = last = performance.now();
        frame = requestAnimationFrame(draw);
        step();
        o.onReady();
      } catch (e) { cancelAnimationFrame(frame); if (!closed) o.onFail(e); }
    },
    /** Where a point of the scene is on the view, in the page's pixels. */
    onScreen(v: T.Vector3) { const q = v.clone().project(camera); return { x: (q.x * 0.5 + 0.5) * el.clientWidth, y: (-q.y * 0.5 + 0.5) * el.clientHeight }; },
    /** Something that casts a shadow moved, or `always` moves. */
    shade(always = false) { renderer.shadowMap.autoUpdate = always; renderer.shadowMap.needsUpdate = true; },
    close() {
      closed = true;
      cancelAnimationFrame(frame);
      watch.disconnect();
      unheard();
      controls.dispose();
      closeStage(scene, renderer, painter, light);
    },
  };
}
export type View = ReturnType<typeof openView>;

export const corners = (b: T.Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new T.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
/** The corners of a box, as brackets: says which one is meant without fencing it in. Two pixels wide on every screen. */
export function buildBrackets(scene: T.Scene) {
  const at: number[] = [];
  for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) for (const axis of [0, 1, 2]) {
    const a = [x, y, z], b = [x, y, z];
    b[axis] += b[axis] ? -1 : 1;
    at.push(...a, ...b);
  }
  const pos = new Float32Array(at.length), geo = new LineSegmentsGeometry().setPositions(pos), lines = new T.Group();
  // A corner behind steel or leaves is a trace of itself: drawn in full it would seem to belong to what stands in front of it.
  const look = new LineMaterial({ linewidth: 2, transparent: true }), hidden = new LineMaterial({ linewidth: 2, transparent: true, opacity: 0.22, depthTest: false });
  hidden.color = look.color;
  for (const m of [hidden, look]) {
    const o = new LineSegments2(geo, m);
    o.renderOrder = 6;
    o.frustumCulled = false;
    o.userData.fx = true;
    lines.add(o);
  }
  let shown = "";
  lines.visible = false;
  scene.add(lines);
  return {
    color: look.color,
    show(box: T.Box3 | null, grow = 0.02) {
      lines.visible = !!box;
      const key = box ? [...box.min.toArray(), ...box.max.toArray(), grow].join() : shown;
      if (!box || key === shown) return;
      shown = key;
      const size = box.getSize(new T.Vector3()).addScalar(grow * 2), arm = Math.min(0.5, Math.max(0.06, Math.min(size.x, size.z) * 0.18));
      for (let i = 0; i < at.length; i += 6) for (const [k, axis] of (["x", "y", "z"] as const).entries()) {
        const from = at[i + k], to = at[i + 3 + k], a = box.min[axis] - grow + from * size[axis];
        pos[i + k] = a;
        pos[i + 3 + k] = to === from ? a : a + Math.sign(to - from) * Math.min(arm, size[axis] * 0.4);
      }
      (geo.getAttribute("instanceStart") as T.InterleavedBufferAttribute).data.needsUpdate = true;
    },
  };
}
