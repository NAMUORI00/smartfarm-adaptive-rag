import * as T from "three";
import type { Build } from "./cues";
import { lampOn } from "./cues";
import { cut, farZinc, onOneCard, rough } from "./far";
import { boltHead, box, cyl, cylX, cylZ, drawn, fuse, group, join, M, part, pipe, plateOf, rbox, route, scatter, sign, turned, v3 } from "./kit";

/**
 * The air temperature sensor: a probe in a stack of white plates that keep the
 * sun off it and let the air through, hung from an arm at the height of the
 * crop, and wired to a small sealed box on the same post. Nothing on it moves;
 * the lamp on the box is all that tells its state.
 */
const POST = { x: 0.11, r: 0.0213, top: 0.9 }, ARM = POST.top - 0.06, SHIELD = { x: -0.225, r: 0.115, plates: 8, pitch: 0.0265, top: ARM - 0.075 }, BOX = POST.top - 0.325;
const FACE = v3(0, 0, 1), DOWN = v3(0, -1, 0);

/** A thermometer, printed: what the box is for, without a word and without a reading. */
const emblem = () => drawn("sensor-mark", 128, 224, (g) => {
  g.fillStyle = "#f5f6f4"; g.fillRect(0, 0, 128, 224); g.strokeStyle = g.fillStyle = "#24292b"; g.lineWidth = 9; g.lineCap = "round";
  g.beginPath(); g.arc(54, 40, 17, Math.PI, 0); g.lineTo(71, 142); g.arc(54, 168, 31, -0.99, Math.PI + 0.99); g.closePath(); g.stroke();
  g.beginPath(); g.arc(54, 168, 16, 0, Math.PI * 2); g.fill();
  g.lineWidth = 7; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(88, 42 + i * 22); g.lineTo(i % 2 ? 100 : 110, 42 + i * 22); g.stroke(); }
}, { repeat: false });

export const buildSensor: Build = ({ label, place }) => {
  // `near`: alone on the bench. In the whole house it is a few dozen pixels tall, and small fittings are left out.
  const root = new T.Group(), near = place === "bench", galv = near ? M.galv({ color: "#d9dfe1", metalness: 0.55 }) : farZinc(), white = M.plastic("#e6e8e5", { roughness: 0.42, vertexColors: true }), steel = M.stainless(), shell = M.plastic("#d3d7d6", { roughness: 0.48 }), dark = M.plastic("#343a3d"), rubber = M.rubber({ color: "#4a5154" }), printed = M.plastic("#ffffff", { map: emblem() });
  const bolt = boltHead(0.004), board = near ? rbox : cut;
  /** Turned: as made, or with few sides. */
  const round = (points: [number, number][], seg: number, far = 12) => (near ? turned(points, seg) : rough(points, far));
  // The zinc runs round a tube at its real size.
  const tube = (r: number, len: number) => { const geo = new T.CylinderGeometry(r, r, len, near ? 32 : 10), uv = geo.getAttribute("uv") as T.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * Math.PI * 2 * r) / 0.4, (uv.getY(i) * len) / 0.4); return geo; };

  /* ------------------------------------------------ foot and post */
  part(root, near ? rbox(0.32, 0.01, 0.32, 0.003) : box(0.32, 0.01, 0.32), galv, POST.x, 0.005, 0);
  if (near) scatter(root, boltHead(0.0065), steel, [-1, 1].flatMap((x) => [-1, 1].map((z) => ({ at: v3(POST.x + x * 0.125, 0.01, z * 0.125) }))));
  part(root, tube(POST.r, POST.top - 0.01), galv, POST.x, (POST.top + 0.01) / 2, 0);
  if (near) part(root, turned([[POST.r + 0.004, 0], [POST.r + 0.003, 0.004], [POST.r, 0.008]], 32), galv, POST.x, 0.01, 0);
  for (let i = 0; i < 4; i++) {
    const rib = group(root, POST.x, 0.01, 0); rib.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
    part(rib, plateOf(new T.Shape([[POST.r - 0.002, 0], [0.095, 0], [0.095, 0.012], [POST.r + 0.012, 0.095], [POST.r - 0.002, 0.095]].map(([x, y]) => new T.Vector2(x, y))), 0.006, near ? 0.001 : 0), galv);
  }
  part(root, round([[POST.r + 0.0018, -0.012], [POST.r + 0.0022, -0.011], [POST.r + 0.0022, 0.001], [POST.r - 0.001, 0.004], [0, 0.005]], 32, 10), dark, POST.x, POST.top, 0);

  /* ------------------------------------------------ arm, clamped across the post */
  const AR = 0.0135, az = POST.r + AR + 0.004, from = SHIELD.x - 0.05, to = POST.x + 0.075;
  part(root, tube(AR, to - from).rotateZ(Math.PI / 2), galv, (from + to) / 2, ARM, az);
  for (const x of [from, to]) part(root, cylX(AR + 0.002, 0.014, near ? 24 : 8), dark, x, ARM, az);
  part(root, near ? rbox(0.07, 0.07, 0.004, 0.0015) : box(0.07, 0.07, 0.004), galv, POST.x, ARM, POST.r + 0.002);
  // Two U-bolts: one round the post, one round the arm.
  const uBolt = (r: number, leg: number) => { const path = new T.CurvePath<T.Vector3>(), k = 0.5523 * r; path.add(new T.LineCurve3(v3(-r, 0, leg), v3(-r, 0, 0))); path.add(new T.CubicBezierCurve3(v3(-r, 0, 0), v3(-r, 0, -k), v3(-k, 0, -r), v3(0, 0, -r))); path.add(new T.CubicBezierCurve3(v3(0, 0, -r), v3(k, 0, -r), v3(r, 0, -k), v3(r, 0, 0))); path.add(new T.LineCurve3(v3(r, 0, 0), v3(r, 0, leg))); return pipe(path, 0.003, 8); };
  const clampPost = (y: number, leg: number) => { if (!near) return; part(root, uBolt(POST.r + 0.0032, leg), steel, POST.x, y, 0); scatter(root, bolt, steel, [-1, 1].map((s) => ({ at: v3(POST.x + s * (POST.r + 0.0032), y, leg - 0.006), up: FACE }))); };
  for (const y of [ARM - 0.026, ARM + 0.026]) clampPost(y, POST.r + 0.012);
  if (near) part(root, uBolt(AR + 0.0032, 0.022), steel, POST.x, ARM, az).rotation.set(0, Math.PI, Math.PI / 2);

  /* ------------------------------------------------ the shield */
  const S = group(root, SHIELD.x, SHIELD.top, az), R = SHIELD.r, last = -SHIELD.plates * SHIELD.pitch, base = last - 0.052;
  const leaf = round([[R - 0.0012, -0.0165], [R + 0.0006, -0.016], [R, -0.0135], [R * 0.79, 0], [R * 0.72, 0.0014], [0.044, 0.0014], [0.044, -0.0012], [R * 0.72, -0.0012], [R * 0.78, -0.0026], [R - 0.0024, -0.0155], [R - 0.0012, -0.0165]], 48);
  // Little light gets in between the plates: the shade there is part of their colour, so the stack reads from afar and on a plain laptop too.
  const at = leaf.getAttribute("position"), shade = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) shade.fill(T.MathUtils.lerp(0.3, 1, T.MathUtils.smoothstep(Math.hypot(at.getX(i), at.getZ(i)) / R, 0.68, 0.96)), i * 3, i * 3 + 3);
  leaf.setAttribute("color", new T.BufferAttribute(shade, 3));
  for (let i = 1; i <= SHIELD.plates; i++) part(S, leaf, white, 0, -i * SHIELD.pitch, 0);
  // The lid is closed and domed, so rain and drip run off it.
  part(S, round([[0, -0.004], [R * 0.76, -0.004], [R - 0.0024, -0.0175], [R - 0.0012, -0.0185], [R + 0.0006, -0.018], [R, -0.0155], [R * 0.8, 0.001], [R * 0.45, 0.0105], [0.026, 0.0135], [0.024, 0.02], [0.02, 0.022], [0, 0.022]], 56), white);
  part(S, round([[0, -0.006], [R * 0.74, -0.006], [R * 0.76, -0.004], [R * 0.76, 0.003], [R * 0.74, 0.005], [0.03, 0.005], [0.028, 0.008], [0, 0.008]], 48), white, 0, base, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.5, x = Math.cos(a) * 0.062, z = Math.sin(a) * 0.062;
    if (near) part(S, cyl(0.0026, -base + 0.012, 10), steel, x, base / 2 - 0.004, z); part(S, cyl(0.0058, -base - 0.008, near ? 12 : 4), white, x, (base - 0.002) / 2, z);
    if (near) scatter(S, bolt, steel, [{ at: v3(x, base - 0.006, z), up: DOWN }]);
  }
  // The probe: a steel sheath held in a gland in the bottom plate, its sintered tip in the middle of the stack.
  part(S, cyl(0.0062, 0.13, near ? 18 : 5), steel, 0, base + 0.07, 0); part(S, round([[0.0062, 0], [0.0088, 0.002], [0.0088, 0.036], [0.006, 0.043], [0, 0.045]], 20, 6), dark, 0, base + 0.13, 0);
  const gland = !near ? cyl(0.0115, 0.026, 6).translate(0, -0.013, 0) : join([cyl(0.0135, 0.012, 6).translate(0, -0.006, 0), turned([[0.0085, -0.028], [0.0122, -0.026], [0.013, -0.012], [0, -0.012]], 18)]);
  part(S, gland, dark, 0, base - 0.006, 0); if (near) part(S, cyl(0.0125, 0.007, 6), dark, 0, base + 0.0115, 0);
  // Hung from the arm on a stud, under a saddle.
  part(S, cyl(0.005, ARM - AR - SHIELD.top - 0.016, near ? 14 : 5), steel, 0, (ARM - AR - SHIELD.top + 0.02) / 2, 0); part(S, cyl(0.0095, 0.007, 6), steel, 0, 0.0255, 0);
  const H = ARM - SHIELD.top;
  part(S, near ? turned([[AR - 0.001, -0.018], [AR + 0.003, -0.018], [AR + 0.003, 0.018], [AR - 0.001, 0.018]], 28).rotateZ(Math.PI / 2) : cylX(AR + 0.003, 0.036, 8), steel, 0, H, 0); if (near) part(S, rbox(0.036, 0.006, 0.026, 0.002), steel, 0, H - AR - 0.0035, 0); if (near) part(S, cyl(0.0095, 0.007, 6), steel, 0, H - AR - 0.01, 0);

  /* ------------------------------------------------ transmitter box on the post */
  const BW = 0.215, BH = 0.25, BD = 0.095, B = group(root, POST.x, BOX, POST.r + 0.006), low = -BH / 2;
  for (const y of [-0.07, 0.07]) { part(B, near ? rbox(0.13, 0.028, 0.005, 0.0015) : box(0.13, 0.028, 0.005), galv, 0, y, -0.0032); clampPost(BOX + y, POST.r + 0.0055); }
  const body = board(BW, BH, 0.06, 0.012, 3), lid = board(BW + 0.003, BH + 0.003, 0.032, 0.011, 3), front = BD;
  part(B, body, shell, 0, 0, 0.03); part(B, box(BW - 0.012, BH - 0.012, 0.01), dark, 0, 0, 0.0595); part(B, lid, shell, 0, 0, front - 0.016);
  if (near) for (const x of [-1, 1]) for (const y of [-1, 1]) { const sx = x * (BW / 2 - 0.017), sy = y * (BH / 2 - 0.017); part(B, cylZ(0.0082, 0.003, 20), dark, sx, sy, front - 0.0008); part(B, cylZ(0.0058, 0.0032, 16), steel, sx, sy, front); part(B, box(0.0085, 0.0014, 0.001), dark, sx, sy, front + 0.0015); }
  const lamp = lampOn(B, v3(0.046, 0.05, front - 0.0005), FACE, 0.02);
  part(B, new T.PlaneGeometry(0.05, 0.0875), printed, -0.046, 0.045, front + 0.001);
  sign(B, [label], 0.17, 0.047, 0, -0.05, front + 0.001);
  // Under the box: the probe's cable, the line out, and a capped socket for the instrument it is checked against.
  for (const x of [-0.06, 0]) part(B, gland, dark, x, low, 0.032);
  if (near) part(B, turned([[0, -0.024], [0.0095, -0.024], [0.0105, -0.022], [0.0105, -0.006], [0.0085, -0.006], [0.0085, 0]], 20), steel, 0.058, low, 0.032);

  /* ------------------------------------------------ cables */
  const bz = B.position.z + 0.032, by = B.position.y + low - 0.026, sy = SHIELD.top + base - 0.032, dip = by - 0.085, CR = 0.0052;
  // It hangs lower than both ends, so water drips off before it reaches the box.
  part(root, pipe(route([v3(SHIELD.x, sy, az), v3(SHIELD.x, dip, az), v3(POST.x - 0.06, dip, bz), v3(POST.x - 0.06, by, bz)], 0.115), CR, near ? 12 : 5), rubber);
  const cz = POST.r + CR + 0.001;
  if (near) {
    part(root, pipe(route([v3(POST.x, by, bz), v3(POST.x, by - 0.05, bz), v3(POST.x, by - 0.09, cz), v3(POST.x, 0.14, cz), v3(POST.x, 0.105, cz + 0.05), v3(POST.x, 0.012, cz + 0.05)], 0.04), CR, 12), rubber);
    part(root, turned([[0.013, 0], [0.013, 0.003], [0.009, 0.009], [CR, 0.01]], 20), dark, POST.x, 0.0095, cz + 0.05);
    for (const y of [0.3, 0.17]) { const tie = part(root, turned([[POST.r + 0.0006, -0.0024], [POST.r + 0.0018, -0.0024], [POST.r + 0.0018, 0.0024], [POST.r + 0.0006, 0.0024]], 28), dark, POST.x, y, 0.0055); tie.scale.z = 1.27; part(root, rbox(0.007, 0.006, 0.005, 0.001), dark, POST.x + 0.0075, y, POST.r + 0.0105); }
  } else {
    part(root, box(0.01, by - 0.01, 0.01), rubber, POST.x, by / 2 + 0.005, cz);
    onOneCard(root, `sensor:${label}`, [galv], shell.color);
  }
  fuse(root);
  return { group: root, footprint: { x: POST.x, z: 0, w: 0.32, d: 0.32 }, from: v3(1.8, 0.7, 3.9), update: (s, tick) => lamp(s.state, tick) };
};
