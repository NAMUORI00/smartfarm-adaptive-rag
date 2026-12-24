import * as T from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { farmParts } from "../formats";
import { photo } from "./kit";

/**
 * Where the models stand: the light by the hour, the ground, the lens and the
 * drawing itself. Both 3D views, the whole house and the single bed or machine,
 * use this one stage, so a thing looks the same wherever it is seen.
 */

/* ------------------------------------------------------------ light */

// A readable clock-based illustration, not calculated sunrise or farm light telemetry.
export function farmLightingAt(now: Date): number {
  const { hour, minute } = farmParts(now), time = Number(hour) + Number(minute) / 60;
  return Math.max(0, Math.min(1, (time - 6) / 2, (19 - time) / 2));
}

/** What metal and glass reflect: the inside of a film house, bright overhead and along both sides, darker near the ground. */
function surroundings(): T.Scene {
  const scene = new T.Scene(), flat = (level: number, tint = "#ffffff") => new T.MeshBasicMaterial({ color: new T.Color(tint).multiplyScalar(level), side: T.DoubleSide });
  scene.add(new T.Mesh(new T.BoxGeometry(20, 10, 20).translate(0, 4, 0), [flat(1.05, "#eef3f4"), flat(0.8, "#eef3f4"), flat(1.15, "#f4f7f8"), flat(0.62, "#cfccc4"), flat(1.15, "#eef3f4"), flat(0.7, "#e4eaec")]));
  const panel = (w: number, h: number, level: number, x: number, y: number, z: number) => { const o = new T.Mesh(new T.PlaneGeometry(w, h), flat(level)); o.position.set(x, y, z); o.lookAt(0, 0.5, 0); scene.add(o); };
  // Long roof lights with purlins between them, and one bright side: straight reflections that say "sheet steel".
  for (const x of [-6, -2, 2, 6]) panel(2.6, 15, 3.4, x, 8.6, 0);
  panel(9, 4, 4.2, -9, 5, 6);
  panel(5, 3, 1.8, 9, 4, 3);
  // Posts and gutters: a few dark uprights, or polished metal would mirror an empty white room.
  for (const [x, z] of [[-9.4, -3], [-9.4, 1], [9.4, -1], [9.4, 7], [-3, -9.4], [3, -9.4], [-4, 9.4], [5, 9.4]]) panel(0.7, 9, 0.16, x, 3.5, z);
  return scene;
}

/** Where the sun stands from what is shown. */
export const SUN = new T.Vector3(-0.42, 1, 0.52);
/** Sky, sun and reflections, set by the hour in Korea. */
export function buildLight(scene: T.Scene, renderer: T.WebGLRenderer) {
  const maker = new T.PMREMGenerator(renderer), room = surroundings(), sky = maker.fromScene(room, 0.02, 0.1, 60);
  room.traverse((o) => { if (o instanceof T.Mesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: T.Material) => m.dispose()); } });
  maker.dispose();
  scene.environment = sky.texture;
  const sun = new T.DirectionalLight("#fff3df", 2.6), bounce = new T.HemisphereLight("#ffffff", "#a8a596", 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  scene.add(sun, sun.target, bounce);
  const night = new T.Color("#e9eef4"), day = new T.Color("#fff3df");
  return {
    /** The sun follows what is on stage, so its shadows stay crisp. */
    aim(bounds: T.Box3) {
      const c = bounds.getCenter(new T.Vector3()), r = Math.max(0.9, bounds.getSize(new T.Vector3()).length() * 0.6);
      sun.target.position.copy(c);
      sun.position.copy(c).addScaledVector(SUN, r * 3);
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 6 });
      sun.shadow.bias = -0.0002;
      sun.shadow.normalBias = r / 500;
      sun.shadow.camera.updateProjectionMatrix();
    },
    /** Every tier stays legible at night: this lights the drawing, it is not the state of any lamp. */
    at(daylight: number) {
      sun.color.copy(night).lerp(day, daylight);
      sun.intensity = 0.75 + daylight * 1.55;
      bounce.intensity = 0.2 + daylight * 0.05;
      scene.environmentIntensity = 0.38 + daylight * 0.24;
      renderer.toneMappingExposure = 1.02 + (1 - daylight) * 0.06;
    },
    dispose() { sky.dispose(); scene.environment = null; },
  };
}

/* ------------------------------------------------------------ ground */

/** The photograph is a little brown: this takes it back to grey concrete. */
const COOL = new T.Color(1.02, 1.08, 1.2);
/** Metres of floor one copy of the concrete covers. */
const FLOOR_TILE = 2.4;
/** Concrete under what is shown, fading into the page: a place it stands on, not a plate it is served on. Its top is y = 0. */
export function buildGround(scene: T.Scene) {
  const map = photo("greenhouse-floor.jpg"), look = new T.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, transparent: true, depthWrite: true });
  // Full near the middle, gone at the rim: carried by the vertices, so no picture is needed for it.
  const RINGS = 24, SEG = 72, pos = [0, 0, 0], col = [1, 1, 1, 1], idx: number[] = [];
  for (let r = 1; r <= RINGS; r++) for (let s = 0; s < SEG; s++) {
    const k = r / RINGS, a = (s / SEG) * Math.PI * 2, fade = 1 - T.MathUtils.smoothstep(k, 0.46, 1);
    pos.push(Math.cos(a) * k, 0, Math.sin(a) * k); col.push(1, 1, 1, fade);
    const here = 1 + (r - 1) * SEG + s, next = 1 + (r - 1) * SEG + ((s + 1) % SEG);
    if (r === 1) idx.push(0, next, here); else idx.push(here - SEG, next - SEG, here, here, next - SEG, next);
  }
  const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3)).setAttribute("color", new T.Float32BufferAttribute(col, 4)).setAttribute("normal", new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.setIndex(idx);
  look.vertexColors = true;
  const disc = new T.Mesh(geo, look);
  disc.receiveShadow = true;
  // Seen through, yet things stand on it: the contact shade is worked out for it too.
  disc.userData.solid = true;
  disc.userData.fx = true;
  disc.renderOrder = -1;
  scene.add(disc);
  return {
    mesh: disc,
    /** As large as what stands on it needs: x and z are the half sizes of the patch. */
    fit(x: number, z: number, cx = 0, cz = 0) {
      disc.position.set(cx, 0, cz);
      disc.scale.set(x, 1, z);
      const p = geo.getAttribute("position"), uv = geo.getAttribute("uv") as T.BufferAttribute;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) * x) / FLOOR_TILE, (p.getZ(i) * z) / FLOOR_TILE);
      uv.needsUpdate = true;
    },
    /** The photograph carries the grey; the theme's own concrete only lifts or darkens it. */
    setColor(color: T.Color) { look.color.copy(color).multiply(COOL); },
  };
}

/* ------------------------------------------------------------ lens */

/** A long lens: depth is there, and upright posts stay nearly parallel. */
const LENS = 22;
export function buildCamera(): T.PerspectiveCamera { return new T.PerspectiveCamera(LENS, 1.5, 0.1, 200); }
export function fitCamera(camera: T.PerspectiveCamera, w: number, h: number) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
/** How many pixels of the page a metre takes, at the distance looked at. */
export const pixelsPerMetre = (camera: T.PerspectiveCamera, target: T.Vector3, el: HTMLElement) => el.clientHeight / (2 * camera.position.distanceTo(target) * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));

export type Flight = { p: T.Vector3; t: T.Vector3 };
/**
 * Where to stand so that all of the boxes are seen from `dir`; kx and ky leave
 * room around them (1.2 is a fifth more than they need), and `off` moves them
 * from the middle of the view, in parts of its half width and height. Several
 * boxes fit closer than the one around them all, whose empty corners nobody sees.
 */
export function fitFlight(camera: T.PerspectiveCamera, boxes: T.Box3 | T.Box3[], kx: number, ky: number, dir: T.Vector3, off: [number, number] = [0, 0]): Flight {
  const all = Array.isArray(boxes) ? boxes : [boxes], pts: T.Vector3[] = [];
  for (const b of all) for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) pts.push(new T.Vector3(x, y, z));
  const back = dir.clone().normalize(), right = new T.Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
  const tanV = Math.tan(T.MathUtils.degToRad(camera.fov / 2)), tanH = tanV * camera.aspect;
  const t = all.reduce((sum, b) => sum.union(b), new T.Box3()).getCenter(new T.Vector3()), q = new T.Vector3();
  let d = 1;
  for (let pass = 0; pass < 6; pass++) {
    d = 0.5;
    for (const c of pts) { q.copy(c).sub(t); const s = q.dot(back); d = Math.max(d, (Math.abs(q.dot(right)) * kx) / tanH + s, (Math.abs(q.dot(up)) * ky) / tanV + s); }
    let l = Infinity, r = -Infinity, b = Infinity, a = -Infinity;
    for (const c of pts) { q.copy(c).sub(t); const away = d - q.dot(back), x = q.dot(right) / away, y = q.dot(up) / away; l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); a = Math.max(a, y); }
    // What is seen is not centred on the boxes' own middle: move the aim, so the room left over is the same on both sides.
    t.addScaledVector(right, ((l + r) / 2) * d).addScaledVector(up, ((a + b) / 2) * d);
  }
  t.addScaledVector(right, -off[0] * tanH * d).addScaledVector(up, -off[1] * tanV * d);
  return { p: t.clone().addScaledVector(back, d), t };
}

/** Turning and zooming by a button, a step at a time: the moves of a drag and the wheel for whoever uses neither. */
export function buildSteer(camera: T.PerspectiveCamera, controls: OrbitControls) {
  const up = new T.Vector3(0, 1, 0), arm = new T.Vector3();
  let spin = 0, goal = 0;
  return {
    /** Round the house or the bed, in radians; more than one press adds up. */
    turn(angle: number) { spin += angle; },
    zoom(times: number) { goal = T.MathUtils.clamp((goal || camera.position.distanceTo(controls.target)) / times, controls.minDistance, controls.maxDistance); },
    stop() { spin = goal = 0; },
    /** One frame of it; true while it moves. */
    step(still: boolean) {
      if (!spin && !goal) return false;
      const part = still || Math.abs(spin) < 0.003 ? spin : spin * 0.18;
      arm.copy(camera.position).sub(controls.target).applyAxisAngle(up, part);
      spin -= part;
      if (goal) {
        const d = arm.length(), next = still || Math.abs(d / goal - 1) < 0.003 ? goal : T.MathUtils.lerp(d, goal, 0.18);
        arm.setLength(next);
        if (next === goal) goal = 0;
      }
      camera.position.copy(controls.target).add(arm);
      return true;
    },
  };
}

/* ------------------------------------------------------------ drawing */

/** The canvas is see-through where nothing stands: the page behind it is the stage. */
export function buildRenderer(el: HTMLElement, label: string): T.WebGLRenderer {
  const renderer = new T.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "high-performance" });
  // Leaves and wire are finer than a plain screen's pixels: there it is drawn half as large again and laid down smaller.
  // A phone has few of them to draw, and no contact shade: there its own seams and gaps are worth two.
  renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio, 1.5), matchMedia("(pointer: coarse)").matches ? 2 : 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.NoToneMapping;
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.setAttribute("aria-label", label);
  // The orbit controls listen for a key on the page and ask the canvas for its page again to stop. By then the canvas has been
  // taken off it, so the answer is settled here; without this every closed view stays in memory with all it drew.
  renderer.domElement.getRootNode = () => document;
  el.appendChild(renderer.domElement);
  return renderer;
}

/**
 * The shade is looked up in a different direction at every pixel of a 5 by 5 tile. The mean over one tile is therefore
 * the shade itself, taken only from pixels on the same face: no grain on sheet metal, and no shade smeared round an edge.
 */
const SMOOTH = `varying vec2 vUv; uniform sampler2D tDiffuse; uniform highp sampler2D tDepth; uniform highp sampler2D tNormal; uniform mat4 cameraProjectionMatrixInverse; uniform float radius;
  vec3 at(ivec2 p, float d) { vec4 v = cameraProjectionMatrixInverse * vec4(vec3((vec2(p) + 0.5) / vec2(textureSize(tDepth, 0)), d) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
  vec3 facing(ivec2 p) { return normalize(texelFetch(tNormal, p, 0).xyz * 2.0 - 1.0); }
  void main() {
    ivec2 here = ivec2(gl_FragCoord.xy), end = textureSize(tDepth, 0) - 1;
    float d = texelFetch(tDepth, here, 0).x;
    if (d >= 1.0) discard;
    vec3 p = at(here, d), n = facing(here);
    float sum = 0.0, all = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      ivec2 q = clamp(here + ivec2(x, y), ivec2(0), end);
      float e = texelFetch(tDepth, q, 0).x;
      if (e >= 1.0) continue;
      float same = exp(-abs(dot(n, at(q, e) - p)) / (radius * 0.12)) * pow(max(0.0, dot(n, facing(q))), 6.0) + 1e-4;
      sum += same * texelFetch(tDiffuse, q, 0).r;
      all += same;
    }
    // A face seen on edge has next to no neighbours of its own to go by; what is left there is noise, so it keeps its light.
    gl_FragColor = vec4(vec3(mix(1.0, sum / all, smoothstep(1.0, 4.0, all))), 1.0);
  }`;
/** Contact shade for what is solid: glass, film and effects neither take it nor give it. */
class ContactPass extends GTAOPass {
  constructor(scene: T.Scene, camera: T.Camera, w: number, h: number, reach: number) {
    super(scene, camera, w, h);
    this.blendIntensity = 0.92;
    this.updateGtaoMaterial({ radius: reach, distanceExponent: 1.4, thickness: reach * 1.6, distanceFallOff: 1, scale: 1.15, samples: 18, screenSpaceRadius: false });
    const own = this as unknown as { normalMaterial: T.Material; pdMaterial: T.ShaderMaterial };
    own.normalMaterial.side = T.DoubleSide;
    own.pdMaterial.fragmentShader = SMOOTH;
    own.pdMaterial.uniforms.radius.value = reach;
  }
  _overrideVisibility() {
    const cache = (this as unknown as { _visibilityCache: T.Object3D[] })._visibilityCache;
    this.scene.traverse((o) => {
      if (!o.visible) return;
      const m = (o as T.Mesh).material as T.Material | undefined;
      if ((o as T.Points).isPoints || (o as T.Line).isLine || (o as T.Sprite).isSprite || (m && !Array.isArray(m) && m.transparent && !o.userData.solid)) { o.visible = false; cache.push(o); }
    });
  }
}
/**
 * The last step: tone, then the screen's own colour space. What is half seen
 * through (the rim of the ground) is worked out at its full colour and laid
 * over the page after, or its edge would glow.
 */
class ScreenPass extends Pass {
  look = new T.ShaderMaterial({
    uniforms: { shot: { value: null }, exposure: { value: 1 } }, depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false,
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    // Colours stay what they were painted; only what is brighter than paper is eased in under white.
    fragmentShader: `uniform sampler2D shot; uniform float exposure; varying vec2 at;
      vec3 tone(vec3 c) {
        float peak = max(c.r, max(c.g, c.b));
        if (peak < 0.72) return c;
        float over = 1.0 - 0.0784 / (peak + 0.28 - 0.72), fade = 1.0 - 1.0 / (0.15 * (peak - over) + 1.0);
        return mix(c * over / peak, vec3(over), fade);
      }
      void main() { vec4 c = texture2D(shot, at); vec3 rgb = tone(c.rgb / max(c.a, 1e-4) * exposure); gl_FragColor = vec4(sRGBTransferOETF(vec4(clamp(rgb, 0.0, 1.0), 1.0)).rgb * c.a, c.a); }`,
  });
  quad = new FullScreenQuad(this.look);
  render(renderer: T.WebGLRenderer, _write: T.WebGLRenderTarget, read: T.WebGLRenderTarget) {
    this.look.uniforms.shot.value = read.texture;
    this.look.uniforms.exposure.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(this.renderToScreen ? null : _write);
    this.quad.render(renderer);
  }
  dispose() { this.look.dispose(); this.quad.dispose(); }
}
/**
 * Draws the stage. Where the graphics card keeps up, corners and contacts are
 * shaded; where it does not, that goes first and the fine pixels next, so
 * turning the model stays smooth on a plain laptop. `reach` is how far the
 * shade reaches, in metres.
 */
export function buildPainter(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, reach: number, level = matchMedia("(pointer: coarse)").matches ? 1 : 2) {
  let composer: EffectComposer | null = null, w = 1, h = 1;
  const open = () => {
    const ratio = renderer.getPixelRatio(), target = new T.WebGLRenderTarget(w * ratio, h * ratio, { samples: 4, type: T.HalfFloatType });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera, null, new T.Color(0x000000), 0));
    if (level > 1) {
      composer.addPass(new ContactPass(scene, camera, w, h, reach));
    }
    composer.addPass(new ScreenPass());
    composer.setSize(w, h);
  };
  /**
   * Has the graphics card put its programs together all at once and aside, before the first picture. Left to the first
   * picture they are made one after another while the whole page stands still.
   */
  const warm = async (closed: () => boolean) => {
    if (!composer) open();
    renderer.debug.checkShaderErrors = false;
    // Programs differ by what they draw into, so they are asked for as the painter will use them.
    renderer.setRenderTarget(composer!.readBuffer);
    renderer.compile(scene, camera);
    renderer.setRenderTarget(null);
    // Handed over now: what waits in the browser's own queue is not begun.
    renderer.getContext().flush();
    const made = () => (renderer.info.programs ?? []).every((p) => (p as unknown as { isReady: () => boolean }).isReady());
    for (let n = 0; n < 500 && !closed() && !made(); n++) await new Promise((ok) => setTimeout(ok, 16));
  };
  const close = () => { composer?.passes.forEach((p) => p.dispose()); composer?.dispose(); composer = null; };
  return {
    warm,
    setSize(width: number, height: number) { w = width; h = height; renderer.setSize(w, h); composer?.setSize(w, h); },
    draw() {
      if (!composer) open();
      composer!.render();
    },
    /** This machine cannot keep up: the contact shade goes first, the fine pixels next. False when nothing is left to give up. */
    ease() {
      if (!level) return false;
      level -= 1;
      close();
      if (!level) { renderer.setPixelRatio(1); renderer.setSize(w, h); }
      return true;
    },
    dispose: close,
  };
}

/** The colours the page gives its stage, so the model stands on the same ground as the plan, light or dark. */
export function readTokens<K extends string>(el: HTMLElement, names: Record<K, string>): Record<K, T.Color> {
  const style = getComputedStyle(el);
  return Object.fromEntries(Object.entries<string>(names).map(([key, name]) => {
    const color = new T.Color();
    try { color.set(style.getPropertyValue(name).trim() || "#888"); } catch { /* not a plain colour: keep the default */ }
    return [key, color];
  })) as Record<K, T.Color>;
}
/** Whether the page is the dark one, told by its stage. */
export const isDark = (stage: T.Color) => stage.getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;

/** Nothing is drawn while the view is covered or folded away. */
export const isSeen = (el: HTMLElement) => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.offsetParent !== null);

/** Closes a stage: gives back the graphics card's memory and the drawing context, of which a browser allows only a few. */
export function closeStage(scene: T.Scene, renderer: T.WebGLRenderer, painter: { dispose: () => void }, light: { dispose: () => void }) {
  painter.dispose();
  light.dispose();
  disposeTree(scene);
  renderer.dispose();
  renderer.forceContextLoss();
  renderer.domElement.remove();
}

/** Frees what a stage has on the graphics card. Shared pictures keep their data and are sent again next time. */
export function disposeTree(root: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>(), textures = new Set<T.Texture>();
  root.traverse((o) => {
    if (o instanceof T.InstancedMesh) o.dispose();
    if (o instanceof T.Mesh || o instanceof T.LineSegments || o instanceof T.Points || o instanceof T.Sprite) {
      geometries.add(o.geometry);
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => materials.add(m));
    }
  });
  materials.forEach((m) => Object.values(m).forEach((v) => { if (v instanceof T.Texture) textures.add(v); }));
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}
