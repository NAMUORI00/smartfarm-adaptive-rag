import { TILE } from "./plan-geometry.ts";

/**
 * Where everything stands on the cross-section of one zone. Like the plan, it
 * is drawn at the size of its box and never scaled, so a 13px label is 13px on
 * every screen. There are three drawings, not one squeezed twice: the nutrient
 * line beside the house, under it, or (on a phone) the house alone with the
 * line written out as a list below. Plain arithmetic, so it is tested without
 * a browser: at any width no label may run into another.
 */
export type Pt = readonly [number, number];
export type Box = { x: number; y: number; w: number; h: number };
export type Anchor = "start" | "middle" | "end";
type Side = "right" | "left" | "under" | "over";

/** What stands beside a machine's plate: its name, what it does, and a mark (수동) that follows the name, or stands under both when the label is centred. */
export type DeviceWords = { name: string; state: string; mark?: string | null };
/** A reading: name over value, and under them the farm's range as a rule, a few words, or nothing. */
export type TagWords = { name: string; value: string; unit?: string; foot?: "rule" | { text: string } | null; /** At least this wide, whatever is written. */ least?: number };
export type TagId = "wind" | "sun" | "rain" | "air" | "humidity" | "co2" | "light" | "root" | "moisture" | "tank" | "current" | "pressure" | "flow" | "supplyEc" | "supplyPh" | "drainEc" | "drainPh";

/** `x`, `y`: the plate's centre. `text`: the baseline of the name; the state is a line under it. */
export type PlateSpot = { x: number; y: number; size: number; /** Where its words stand; none for the thermometer, whose reading speaks for it. */ side?: Side; text: { x: number; y: number; anchor: Anchor }; hit: Box };
/** `y`: the baseline of the name. `foot`: the top of the rule. */
export type TagSpot = { x: number; y: number; anchor: Anchor; /** Name and value on one line. */ inline: boolean; /** No room for the words under the value. */ bare?: boolean; foot: number; hit: Box };
export type Rack = Box & { cx: number };
export type Gap = { x: number; top: number; bottom: number };

export type Schematic = {
  kind: "wide" | "stack" | "phone";
  w: number;
  h: number;
  house: { left: number; right: number; cx: number; ridge: number; eaves: number; ground: number };
  outer: string;
  inner: string;
  /** The ridge vent: hinged at the ridge, `length` long, lying on the slope when shut. */
  vent: { length: number; slope: number };
  curtain: Box;
  sideVent: { x: number; top: number; bottom: number };
  plates: Partial<Record<string, PlateSpot>>;
  tags: Partial<Record<TagId, TagSpot>>;
  racks: Rack[];
  /** Inside a rack: the band its number stands in, the height of a tier, and the legs. */
  rack: { head: number; tier: number; legs: number };
  /** Over the racks, from the first to the last: a dimension line broken by its words, or the words alone where they are as wide as the racks. */
  span: { y: number; from: number; to: number; line: boolean; text: { x: number; y: number; anchor: Anchor }; words: Box };
  tank: Box | null;
  pipes: { supply: Pt[][]; drain: Pt[][]; suction: Pt[][]; chill: Pt[][] };
  /** Where a reading is taken on a pipe, and the short lead from the riser to the words beside it. */
  taps: Pt[]; leads: Pt[][];
  /** Between what goes in and what comes back, in the same column. */
  gaps: { ec: Gap; ph: Gap } | null;
};

export type SchematicInput = {
  w: number;
  /** The height wanted for the wide drawing; the other two take what they need. */ h: number;
  beds: number; tiers: number; bedsText: string;
  devices: Partial<Record<string, DeviceWords>>;
  tags: Partial<Record<TagId, TagWords>>;
  /** What the farm's other zones write in the same places: each is kept as wide as the longest of them, so nothing moves when another zone is chosen. */
  others?: readonly Pick<SchematicInput, "devices" | "tags" | "bedsText">[];
  /** How big a target has to be, where there is room: more for a finger than for a pointer. */ target?: number;
};

export const WIDE = 880, STACK = 656;
/** The widest sheet the drawing fills; on a wider one it stands in the middle. */
export const SHEET = 2560;
export const LINE = 17, RULE = 72;
/** The vent stands this far open at 100%. */
export const VENT_TRAVEL = 40;
const HEAD = 20, LEGS = 34, TIER_MIN = 25;
/** What a pointer has to hit, and a finger. Whoever asks for more than a pointer's has a hand on the glass. */
const POINTER = 40, FINGER = 48;
const leastOf = ({ target = POINTER }: Pick<SchematicInput, "target">): number => (target > POINTER ? Math.max(FINGER, target) : POINTER);
/** From one row of air readings to the next, when they need two; more under words that stand a line lower than a rule. */
const airStep = (tags: readonly (TagWords | undefined)[]) => (tags.some((t) => t?.foot && t.foot !== "rule") ? 66 : 54);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/* ------------------------------------------------------------------ words */
/** How wide a label runs in the console's face, by kinds of letter: close enough that words set side by side keep the gap they were given. */
function ems(text: string): number {
  let w = 0;
  for (const c of text) w += /[ᄀ-ᇿ㄰-㆏가-힯一-鿿]/.test(c) ? 0.864 : /\d/.test(c) ? 0.63 : c === " " ? 0.245 : /[.,:']/.test(c) ? 0.27 : /[ijlI|]/.test(c) ? 0.25 : /[ftr/]/.test(c) ? 0.36 : /[mMw]/.test(c) ? 0.85 : /[W%]/.test(c) ? 0.93 : /[°²₂]/.test(c) ? 0.43 : /[A-Z~+−]/.test(c) ? 0.68 : 0.575;
  return w;
}
const BOLD = 1.045;
const plain = (t: string) => ems(t) * 13;
const heavy = (t: string) => ems(t) * 13 * BOLD;
/** Values are bold and a size up. */
const strong = (t: string) => ems(t) * 14 * BOLD;
const valueWidth = (t: TagWords) => strong(t.value) + (t.unit ? 4 + plain(t.unit) : 0);
export const tagWidth = (t: TagWords) => Math.ceil(Math.max(plain(t.name), valueWidth(t), t.foot === "rule" ? RULE : t.foot ? plain(t.foot.text) : 0, t.least ?? 0));
export const inlineWidth = (t: TagWords) => Math.ceil(plain(t.name) + 7 + valueWidth(t));
const nameWidth = (d: DeviceWords) => plain(d.name) + (d.mark ? 5 + heavy(d.mark) : 0);
const besideWidth = (d: DeviceWords) => Math.ceil(Math.max(nameWidth(d), strong(d.state)));
const underWidth = (d: DeviceWords) => Math.ceil(Math.max(plain(d.name), strong(d.state), d.mark ? heavy(d.mark) : 0));
const longest = <T,>(list: readonly T[], width: (t: T) => number): T => list.reduce((a, b) => (width(b) > width(a) ? b : a));
/** The sheet with the longest words any zone has for each place on it. */
function roomiest(input: SchematicInput): SchematicInput {
  const zones = [input, ...(input.others ?? [])], devices: SchematicInput["devices"] = {}, tags: SchematicInput["tags"] = {};
  for (const id of Object.keys(input.devices)) {
    const said = zones.flatMap((z) => z.devices[id] ?? []), marks = said.flatMap((d) => d.mark ?? []);
    devices[id] = { name: longest(said.map((d) => d.name), plain), state: longest(said.map((d) => d.state), strong), mark: marks.length ? longest(marks, heavy) : null };
  }
  for (const id of Object.keys(input.tags) as TagId[]) {
    const said = zones.flatMap((z) => z.tags[id] ?? []), words = said.flatMap((t) => (t.foot && t.foot !== "rule" ? [t.foot.text] : [])), rule = said.some((t) => t.foot === "rule");
    const { value, unit } = longest(said, valueWidth);
    tags[id] = { name: longest(said.map((t) => t.name), plain), value, unit, foot: words.length ? { text: longest(words, plain) } : rule ? "rule" : null, least: rule ? RULE : 0 };
  }
  return { ...input, devices, tags, bedsText: longest(zones.map((z) => z.bedsText), heavy) };
}
/** The same reading without the words under its value, for a row too narrow to carry them. */
const bare = <T extends TagWords | undefined>(t: T): T => (t?.foot && t.foot !== "rule" ? { ...t, foot: null } : t);

/* ------------------------------------------------------------------ marks */
function plateAt(d: DeviceWords, x: number, y: number, side: Side, size = TILE): PlateSpot {
  const half = size / 2;
  if (side === "under") {
    const w = Math.max(size, underWidth(d)) + 6, lines = d.mark ? 3 : 2;
    return { x, y, size, side, text: { x, y: y + half + 16, anchor: "middle" }, hit: { x: x - w / 2, y: y - half - 2, w, h: size + 2 + 16 + LINE * (lines - 1) + 5 } };
  }
  if (side === "over") {
    const w = Math.max(size, besideWidth(d));
    return { x, y, size, side, text: { x: x - half, y: y - half - 8 - LINE, anchor: "start" }, hit: { x: x - half - 3, y: y - half - 8 - LINE - 12, w: w + 6, h: size + 8 + LINE + 14 } };
  }
  const w = size + 8 + besideWidth(d) + 6;
  return side === "right"
    ? { x, y, size, side, text: { x: x + half + 8, y: y - 4, anchor: "start" }, hit: { x: x - half - 3, y: y - half - 2, w, h: size + 4 } }
    : { x, y, size, side, text: { x: x - half - 8, y: y - 4, anchor: "end" }, hit: { x: x + half + 3 - w, y: y - half - 2, w, h: size + 4 } };
}

/** `below`: how far under the name the rule starts; more when a pipe runs between the value and its rule. */
function tagAt(t: TagWords, x: number, y: number, anchor: Anchor = "start", below = 25): TagSpot {
  const w = tagWidth(t), left = anchor === "start" ? x : anchor === "middle" ? x - w / 2 : x - w;
  return { x, y, anchor, inline: false, foot: y + below, hit: { x: left - 3, y: y - 13, w: w + 6, h: 13 + (t.foot ? below + 14 : LINE + 6) } };
}
function inlineAt(t: TagWords, x: number, y: number): TagSpot {
  return { x, y, anchor: "start", inline: true, foot: y, hit: { x: x - 3, y: y - 16, w: inlineWidth(t) + 6, h: 24 } };
}

/** Left edges for a row of things: as even as the space allows, never further apart than `most`. */
function spread(widths: number[], left: number, right: number, most: number): number[] {
  const total = widths.reduce((a, b) => a + b, 0), n = widths.length;
  const gap = n > 1 ? clamp((right - left - total) / (n - 1), 0, most) : 0;
  let x = (left + right - total - gap * (n - 1)) / 2;
  return widths.map((w) => { const at = x; x += w + gap; return Math.round(at); });
}

/**
 * Sets the air's readings: one row while `least` stays between them, else two
 * that share their columns. The thermometer's plate stands before the first,
 * and what comes under it lines up with its words, not with the plate. Without
 * a reading the plate stands under the rest with its own words. Returns the
 * height taken beyond the first row.
 */
function airOf({ devices, tags }: SchematicInput, wanted: readonly TagId[], o: { left: number; right: number; y: number; size: number; least: number; most: number }, plates: Schematic["plates"], spots: Schematic["tags"]): number {
  const { size } = o, sensor = devices.air_temperature_sensor_reset, ids = wanted.filter((id) => tags[id]), widths = ids.map((id) => tagWidth(tags[id]!));
  const lead = sensor && tags.air ? size + 10 : 0;
  const one = lead + widths.reduce((a, w) => a + w, 0) + o.least * (ids.length - 1) <= o.right - o.left, per = one ? Math.max(1, ids.length) : 2;
  const columns = Array.from({ length: Math.min(per, ids.length) }, (_, k) => (k ? 0 : lead) + Math.max(...widths.filter((_, i) => i % per === k)));
  const xs = spread(columns, o.left, o.right, o.most), step = airStep(ids.slice(0, per).map((id) => tags[id]));
  let rows = Math.ceil(ids.length / per);
  ids.forEach((id, i) => { spots[id] = tagAt(tags[id]!, xs[i % per] + (i % per ? 0 : lead), o.y + Math.floor(i / per) * step); });
  if (lead) {
    const x = spots.air!.x - lead + size / 2, y = spots.air!.y + 10;
    plates.air_temperature_sensor_reset = { x, y, size, text: { x, y, anchor: "middle" }, hit: { x: x - size / 2 - 2, y: y - size / 2 - 2, w: size + 4, h: size + 4 } };
  } else if (sensor) {
    plates.air_temperature_sensor_reset = plateAt(sensor, Math.round((o.left + o.right - size - 8 - besideWidth(sensor)) / 2 + size / 2), o.y + rows * step + 10, "right", size);
    rows += 1;
  }
  return (Math.max(1, rows) - 1) * step;
}

/* ------------------------------------------------------------------ house */
type House = Pick<Schematic, "house" | "outer" | "inner" | "vent" | "curtain" | "sideVent" | "plates" | "tags" | "racks" | "rack" | "span"> & { supplyY: number; drainY: number; chill: Pt[][]; /** The words over the racks stay between the walls. */ fits: boolean };

/** The glass drawn double: walls and roof as one line, and a second 4px inside it. */
function shell(left: number, right: number, ridge: number, eaves: number, ground: number): { outer: string; inner: string } {
  const cx = (left + right) / 2, half = (right - left) / 2, tan = (eaves - ridge) / half, drop = 4 / Math.cos(Math.atan(tan));
  const top = ridge + drop, foot = top + (half - 4) * tan;
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    outer: `M${left} ${ground}V${eaves}L${r(cx)} ${ridge}L${right} ${eaves}V${ground}`,
    inner: `M${left + 4} ${ground}V${r(foot)}L${r(cx)} ${r(top)}L${right - 4} ${r(foot)}V${ground}`,
  };
}

/** How steep the roof must be for the curtain's plate and words to stand under it. */
function riseFor(shade: DeviceWords | undefined, half: number, least: number, size: number): number {
  if (!shade) return least;
  const reach = (size + 8 + besideWidth(shade)) / 2 + 6;
  return Math.max(least, Math.ceil((size + 16) / Math.max(0.35, 1 - reach / half)));
}

function house(o: { left: number; right: number; ridge: number; ground: number | null; side: "left" | "under"; riser: number; input: SchematicInput }): House {
  const { left, right, ridge, input } = o, { devices, tags } = input;
  const cx = (left + right) / 2, half = (right - left) / 2;
  const plates: House["plates"] = {}, spots: House["tags"] = {};
  const rise = riseFor(devices.shade_curtain, half, clamp(Math.round(half * 0.17), 64, 96), TILE), eaves = ridge + rise;

  /* The air: one row of readings under the curtain, two where the house is too narrow for one. */
  const extra = airOf(input, ["air", "humidity", "co2", "light"], { left: left + 18, right: right - 18, y: eaves + 34, size: TILE, least: 16, most: 64 }, plates, spots);

  /* The racks, with the chiller at one side and the heater at the other. */
  // A finger needs a little more between the air's row and the racks than the words do.
  const spanY = eaves + (leastOf(input) > POINTER ? 96 : 92) + extra, supplyY = spanY + 17, top = supplyY + 10;
  const ground = Math.max(o.ground ?? 0, top + HEAD + LEGS + TIER_MIN * input.tiers);
  const chiller = devices.root_zone_chiller, heater = devices.heater;
  const wide = (d: DeviceWords | undefined) => (d ? Math.max(TILE, underWidth(d)) + 8 : 0);
  const from = left + 14 + (chiller ? wide(chiller) + 12 : 4), to = right - 14 - (heater ? wide(heater) + 12 : 4) - o.riser;
  const n = Math.max(1, input.beds), pitch = Math.min(160, (to - from) / n);
  const rackW = Math.round(pitch - clamp(pitch * 0.24, 5, 28)), x0 = (from + to - pitch * n) / 2;
  const racks: Rack[] = Array.from({ length: input.beds }, (_, i) => { const mid = Math.round(x0 + pitch * (i + 0.5)); return { x: mid - Math.round(rackW / 2), y: top, w: rackW, h: ground - top, cx: mid }; });
  const first = racks[0], last = racks[racks.length - 1];
  const side = top + HEAD + 2 + TILE / 2;
  if (chiller) plates.root_zone_chiller = plateAt(chiller, left + 14 + wide(chiller) / 2, side, "under");
  if (heater) plates.heater = plateAt(heater, right - 14 - wide(heater) / 2, side, "under");

  /* Over the racks, a dimension line that says which beds these are and how their roots stand. */
  const words = [Math.ceil(heavy(input.bedsText)), ...(["root", "moisture"] as const).map((id) => (tags[id] ? inlineWidth(tags[id]!) : 0))];
  const wordsW = words[0] + words.slice(1).reduce((a, w) => a + (w ? w + 20 : 0), 0);
  const a = first ? first.x : from, b = last ? last.x + last.w : to;
  let x = Math.round(clamp((a + b - wordsW) / 2, left + 12, right - 12 - wordsW));
  const span: House["span"] = spanOf(a, b, spanY, { x: x - 6, y: spanY - 16, w: wordsW + 12, h: 24 }, !tags.root && !tags.moisture);
  x += words[0];
  (["root", "moisture"] as const).forEach((id, i) => { if (!tags[id]) return; x += 20; spots[id] = inlineAt(tags[id]!, x, spanY); x += words[i + 1]; });

  /* Openings and what moves them. */
  const slope = (Math.atan(rise / half) * 180) / Math.PI, ventLength = flapLength(Math.min(84, half * 0.36), slope, ridge);
  if (devices.roof_vent) plates.roof_vent = plateAt(devices.roof_vent, Math.round(cx + ventLength + 20 + TILE / 2), Math.max(TILE / 2 + 5, ridge - 15), "right");
  if (devices.shade_curtain) {
    const w = TILE + 8 + besideWidth(devices.shade_curtain);
    plates.shade_curtain = plateAt(devices.shade_curtain, Math.round(cx - w / 2 + TILE / 2), eaves - 7 - TILE / 2, "right");
  }
  const vent = { x: left, top: eaves + 14, bottom: supplyY - 16 };
  if (devices.side_vent) plates.side_vent = plateAt(devices.side_vent, left - (o.side === "left" ? 12 + TILE / 2 : beyond(devices.side_vent)), eaves + 14 + TILE / 2 + 4, o.side);
  if (devices.ventilation_fan) plates.ventilation_fan = plateAt(devices.ventilation_fan, right + beyond(devices.ventilation_fan), eaves + 14 + TILE / 2 + 4, "under");

  const box = { left, right, cx, ridge, eaves, ground };
  return {
    house: box, ...shell(left, right, ridge, eaves, ground),
    vent: { length: ventLength, slope },
    curtain: { x: left + 6, y: eaves + 3, w: right - left - 12, h: 8 },
    sideVent: vent, plates, tags: spots, racks,
    rack: { head: HEAD, tier: (ground - top - HEAD - LEGS) / input.tiers, legs: LEGS },
    span, supplyY, drainY: ground - 13, fits: wordsW <= right - left - 24,
    chill: chiller && first ? [[[plates.root_zone_chiller!.x + TILE / 2, side], [first.x, side]]] : [],
  };
}

/** As long a flap as is wanted, unless wide open it would leave the top of the sheet. */
const flapLength = (want: number, slope: number, ridge: number) => { const up = Math.sin(((VENT_TRAVEL - slope) * Math.PI) / 180); return Math.floor(up > 0 ? Math.min(want, (ridge - 4) / up) : want); };

/** The beds' own words begin the row of words, or stand in the middle of the gap when nothing follows them. */
const spanOf = (from: number, to: number, y: number, words: Box, alone: boolean): Schematic["span"] => ({ y: y - 4, from, to, line: words.x - from >= 8 && to - words.x - words.w >= 8, text: alone ? { x: words.x + words.w / 2, y, anchor: "middle" } : { x: words.x + 6, y, anchor: "start" }, words });

/** Half the gap between two racks: a press there belongs to the nearer one. */
export const rackSide = (racks: readonly Rack[]): number => (racks.length > 1 ? Math.max(0, (racks[1].cx - racks[0].cx - racks[0].w) / 2) : 0);

/** From a wall to the middle of a machine outside it: its plate and the words under that stand clear of the wall. */
const beyond = (d: DeviceWords) => Math.ceil(Math.max(12 + TILE / 2, underWidth(d) / 2 + 8));
/** What it takes there up to the sheet's margin. */
const outRoom = (d: DeviceWords | undefined, margin: number) => (d ? beyond(d) + Math.ceil(Math.max(TILE, underWidth(d)) / 2) : 0) + margin;

/** The branches of a main. The rack at its end is left out: there the main itself turns, so the corner is a bend and not two loose ends. */
const drops = (racks: Rack[], y: number, end: Rack | undefined): Pt[][] => racks.filter((r) => r !== end).map((r) => [[r.cx, y], [r.cx, r.y]]);
const outlets = (racks: Rack[], legs: number, y: number, ends: (Rack | undefined)[]): Pt[][] => racks.filter((r) => !ends.includes(r)).map((r) => [[r.cx, r.y + r.h - legs], [r.cx, y]]);
const foot = (r: Rack, legs: number): Pt => [r.cx, r.y + r.h - legs];

/** The tank's level is said on top of it, and over the main where the two would meet. */
const overTank = (t: TagWords, tank: Box, main = Infinity) => (t.foot && t.foot !== "rule" ? tagAt(t, tank.x, Math.min(tank.y - 43, main - 42)) : tagAt(t, tank.x, tank.y - 26));

/** The weather, in the sky at the left: `most` apart, closer where the roof vent's plate comes near, and without the last when even that is too much. */
function outside(input: SchematicInput, spots: Schematic["tags"], x: number, y: number, most: number, right = Infinity): void {
  const { tags } = input, ids = (["wind", "sun", "rain"] as const).filter((id) => tags[id]);
  let widths = ids.map((id) => tagWidth(tags[id]!));
  const room = (of = widths) => right - x - of.reduce((a, b) => a + b, 0);
  while (ids.length > 1 && room() < 6 * (ids.length - 1)) { ids.pop(); widths.pop(); }
  // A short word stands in the width a press needs, where the row has it.
  const pressed = widths.map((v) => Math.max(v, leastOf(input) - 6));
  if (room(pressed) >= 6 * (ids.length - 1)) widths = pressed;
  const gap = Math.min(most, room() / Math.max(1, ids.length - 1));
  ids.forEach((id, i) => { spots[id] = tagAt(tags[id]!, Math.round(x), y); x += widths[i] + gap; });
}

/* --------------------------------------------------------- the three drawings */
const PH_NAME = 27, FOOT_OVER_PIPE = PH_NAME + 9;
/** What comes back is written over its pipe with no room under it, so words under a value lift the pair by a line. */
const liftOf = (tags: SchematicInput["tags"]) => ([tags.drainEc, tags.drainPh].some((t) => t?.foot && t.foot !== "rule") ? LINE + 1 : 0);

/** The line beside the house. Null when its words do not fit this width. */
function wide(input: SchematicInput): Schematic | null {
  const { devices, tags } = input;
  const cw = Math.min(input.w, SHEET), ox = Math.round((input.w - cw) / 2), h0 = Math.max(input.h, 408);
  /* The line takes a third of the sheet, or what its words need: tank, riser and the words beside it, then a column for EC and one for pH. */
  const line = (["current", "pressure", "flow"] as const).filter((id) => tags[id]), pump = devices.irrigation_pump;
  const beside = Math.max(0, ...line.map((id) => 13 + inlineWidth(tags[id]!)), pump ? TILE / 2 + 8 + besideWidth(pump) : 0);
  const col = (a: TagId, b: TagId) => Math.max(tags[a] ? tagWidth(tags[a]!) : 0, tags[b] ? tagWidth(tags[b]!) : 0, RULE);
  const ecW = col("supplyEc", "drainEc"), phW = col("supplyPh", "drainPh");
  const third = clamp(Math.round(cw * 0.345), 412, 760), roomy = clamp((third - 412) / 110, 0, 1);
  const tankW = Math.round(46 + 18 * roomy), rise = 20 + tankW + Math.round(16 + 18 * roomy) + TILE / 2;
  const block = Math.max(third, rise + beside + 12 + ecW + 14 + phW + 12);
  const p = house({ left: ox + block, right: ox + cw - Math.max(74, outRoom(devices.ventilation_fan, 20)), ridge: 40 + Math.round(clamp((h0 - 448) * 0.12, 0, 14)), ground: h0 - 22, side: "left", riser: 0, input });
  const { ground } = p.house, S = p.supplyY, D = p.drainY;
  const tank: Box = { x: ox + 20, y: Math.max(S + 6, ground - 210), w: tankW, h: 0 };
  tank.h = ground - tank.y;
  if (!p.fits) return null;
  const riser = ox + rise, pumpY = ground - TILE / 2, pumpTop = ground - TILE;
  if (pump) p.plates.irrigation_pump = plateAt(pump, riser, pumpY, "right");
  if (tags.tank) p.tags.tank = overTank(tags.tank, tank, S);
  outside(input, p.tags, ox + 20, 30, 26);

  /* Up the riser: what the pump draws, the pressure it makes, and what gets through. */
  const low = pumpTop - 18, high = S + 28, step = line.length > 1 ? Math.min(40, (low - high) / (line.length - 1)) : 0;
  line.forEach((id, i) => { p.tags[id] = inlineAt(tags[id]!, riser + 13, Math.round(low - i * step)); });

  /* Along the top: what goes in. Under it, along the ground, what comes back, in the same columns. */
  const from = riser + beside + 12, to = ox + block - 12, free = to - from - ecW - phW, lift = liftOf(tags);
  const ecX = Math.round(from + free * 0.3 + ecW / 2), phX = Math.round(to - free * 0.2 - phW / 2);
  const at = (id: TagId, x: number, y: number, below?: number) => { if (tags[id]) p.tags[id] = tagAt(tags[id]!, x, y, "middle", below); };
  at("supplyEc", ecX, S - PH_NAME, FOOT_OVER_PIPE); at("supplyPh", phX, S - PH_NAME, FOOT_OVER_PIPE);
  at("drainEc", ecX, D - PH_NAME - lift); at("drainPh", phX, D - PH_NAME - lift);
  const last = p.racks[p.racks.length - 1], lastX = last?.cx ?? p.house.right - 20;
  const gap = (x: number): Gap => ({ x, top: S + 28, bottom: D - PH_NAME - 17 - lift });
  const tap = (id: TagId, x: number, y: number): Pt[] => (tags[id] ? [[x, y]] : []);
  return {
    kind: "wide", w: input.w, h: ground + 22, ...pick(p), tank,
    pipes: {
      suction: [[[tank.x + tank.w, pumpY], [riser - TILE / 2, pumpY]]],
      supply: [[[riser, pumpTop], [riser, S], [lastX, S], ...(last ? [[lastX, last.y] as Pt] : [])], ...drops(p.racks, S, last)],
      drain: [[...(last ? [foot(last, p.rack.legs)] : []), [lastX, D], [Math.round(Math.max(ecX - ecW / 2 - 8, from + 4)), D]], ...outlets(p.racks, p.rack.legs, D, [last])],
      chill: p.chill,
    },
    taps: [...tap("supplyEc", ecX, S), ...tap("supplyPh", phX, S), ...tap("drainEc", ecX, D), ...tap("drainPh", phX, D)],
    leads: line.map((id) => { const y = p.tags[id]!.y - 5; return [[riser + 4, y], [riser + 9, y]]; }),
    gaps: { ec: gap(ecX), ph: gap(phX) },
  };
}

/** The line under the house: what comes back runs along the top of it, what goes in along the foot, so no two pipes cross. Null when its words do not fit this width. */
function stack(input: SchematicInput): Schematic | null {
  const { w, devices, tags } = input;
  const p = house({ left: Math.max(74, outRoom(devices.side_vent, 16)), right: w - Math.max(74, outRoom(devices.ventilation_fan, 16)), ridge: 40, ground: null, side: "under", riser: 24, input });
  outside(input, p.tags, 16, 24, 18);
  const tank: Box = { x: 16, y: 0, w: 46, h: 128 };
  const pumpX = tank.x + tank.w + 16 + TILE / 2;
  const x0 = pumpX - TILE / 2;
  const first = p.racks[0], last = p.racks[p.racks.length - 1];
  const R = (last ? last.x + last.w : p.house.right - 100) + 14;
  const ids = ["pressure", "flow", "supplyEc", "supplyPh"] as const;
  const back = { pressure: null, flow: null, supplyEc: "drainEc", supplyPh: "drainPh" } as const;
  const from = x0 + Math.max(TILE, devices.irrigation_pump ? besideWidth(devices.irrigation_pump) : 0) + 10;
  const measure = (of: (t: TagWords | undefined) => TagWords | undefined) => ids.map((id) => { const t = of(tags[id]), b = back[id] ? of(tags[back[id]!]) : undefined; return Math.max(t ? tagWidth(t) : 0, b ? tagWidth(b) : 0, back[id] ? RULE : 0); });
  const full = measure((t) => t), tight = full.reduce((a, b) => a + b, 0) + 8 * (ids.length - 1) > R - 6 - from, widths = tight ? measure(bare) : full;
  if (widths.reduce((a, b) => a + b, 0) + 6 * (ids.length - 1) > R - 6 - from || !p.fits) return null;
  const lift = tight ? 0 : liftOf(tags), { ground } = p.house, D = p.drainY, D2 = ground + 60 + lift, S2 = D2 + 116;
  tank.y = S2 + TILE / 2 - tank.h;
  if (tags.tank) p.tags.tank = overTank(tags.tank, tank);
  if (devices.irrigation_pump) p.plates.irrigation_pump = plateAt(devices.irrigation_pump, pumpX, S2, "over");
  if (tags.current) p.tags.current = inlineAt(tags.current, x0, S2 - TILE / 2 - 8 - LINE - 22);
  const set = (t: TagWords, x: number, y: number, below?: number): TagSpot => (tight ? { ...tagAt(bare(t), x, y, "middle", below), bare: true } : tagAt(t, x, y, "middle", below));
  const xs = spread(widths, from, R - 6, 60).map((x, i) => Math.round(x + widths[i] / 2));
  ids.forEach((id, i) => {
    if (tags[id]) p.tags[id] = set(tags[id]!, xs[i], S2 - PH_NAME, FOOT_OVER_PIPE);
    const b = back[id];
    if (b && tags[b]) p.tags[b] = set(tags[b]!, xs[i], D2 - PH_NAME - lift);
  });
  const X0 = (first ? first.cx : from), lastX = last?.cx ?? R;
  const gap = (x: number): Gap => ({ x, top: D2 + 10, bottom: S2 - PH_NAME - 17 });
  return {
    kind: "stack", w, h: S2 + 34, ...pick(p), tank,
    pipes: {
      suction: [[[tank.x + tank.w, S2], [x0, S2]]],
      supply: [[[pumpX + TILE / 2, S2], [R, S2], [R, p.supplyY], ...(first ? [[first.cx, p.supplyY] as Pt, [first.cx, first.y] as Pt] : [])], ...drops(p.racks, p.supplyY, first)],
      drain: [[...(last ? [foot(last, p.rack.legs)] : []), [lastX, D], [X0, D], [X0, D2], [Math.min(R - 16, Math.round(xs[3] + widths[3] / 2 + 8)), D2]], ...outlets(p.racks, p.rack.legs, D, [last])],
      chill: p.chill,
    },
    taps: ids.flatMap((id, i): Pt[] => [...(tags[id] ? [[xs[i], S2] as Pt] : []), ...(back[id] && tags[back[id]!] ? [[xs[i], D2] as Pt] : [])]),
    leads: [],
    gaps: { ec: gap(xs[2]), ph: gap(xs[3]) },
  };
}

/** The house alone, everything inside its walls and no pipes: the line is a list under it. */
function phone(input: SchematicInput): Schematic {
  const { w, devices, tags } = input, size = 36;
  const left = 12, right = w - 12, cx = w / 2, half = (right - left) / 2, ridge = 48;
  const rise = riseFor(devices.shade_curtain, half, 62, size), eaves = ridge + rise;
  const plates: Schematic["plates"] = {}, spots: Schematic["tags"] = {};
  const slope = (Math.atan(rise / half) * 180) / Math.PI, ventLength = flapLength(half * 0.3, slope, ridge);
  if (devices.roof_vent) {
    const d = devices.roof_vent, tw = size + 8 + besideWidth(d);
    plates.roof_vent = plateAt(d, Math.round(Math.min(cx + ventLength + 16, w - 10 - tw) + size / 2), 24, "right", size);
  }
  outside(input, spots, 16, 18, 18, plates.roof_vent ? plates.roof_vent.hit.x - 4 : w - 12);
  if (devices.shade_curtain) {
    const tw = size + 8 + besideWidth(devices.shade_curtain);
    plates.shade_curtain = plateAt(devices.shade_curtain, Math.round(cx - tw / 2 + size / 2), eaves - 6 - size / 2, "right", size);
  }
  /* Side by side at the walls: the vent, the light between them, the fan. Where both are too wordy for one row the fan goes under. */
  const rowA = eaves + 22 + size / 2, across = (d: DeviceWords | undefined) => (d ? size + 8 + besideWidth(d) + 9 : 0);
  const spare = right - left - across(devices.side_vent) - across(devices.ventilation_fan), edge = clamp(spare / 2, 5, 12), rowF = spare < 6 ? rowA + size + 12 : rowA;
  if (devices.side_vent) plates.side_vent = plateAt(devices.side_vent, left + edge + size / 2, rowA, "right", size);
  if (devices.ventilation_fan) plates.ventilation_fan = plateAt(devices.ventilation_fan, right - edge - size / 2, rowF, "left", size);
  const a = plates.side_vent ? plates.side_vent.hit.x + plates.side_vent.hit.w : left + 10, b = plates.ventilation_fan && rowF === rowA ? plates.ventilation_fan.hit.x : right - 10;
  if (tags.light && b - a >= tagWidth(tags.light) + 12) spots.light = tagAt(tags.light, (a + b) / 2, rowA - 4, "middle");
  const rowB = rowF + size / 2 + 32;
  // One row, or two when a word runs long: in English with every sensor in doubt, or a very narrow phone.
  const extra = airOf(input, ["air", "humidity", "co2"], { left: left + 10, right: right - 10, y: rowB, size, least: 8, most: 34 }, plates, spots);
  const spanY = rowB + 64 + extra, top = spanY + 12, tier = 17, legs = 24;
  const ground = top + Math.max(HEAD + tier * input.tiers + legs, size + 16 + LINE * 2 + 22);
  const chiller = devices.root_zone_chiller, heater = devices.heater;
  const cell = (d: DeviceWords | undefined) => (d ? Math.max(size, underWidth(d)) + 6 : 0);
  const from = left + 10 + cell(chiller) + 8, to = right - 10 - cell(heater) - 8, n = Math.max(1, input.beds), pitch = Math.min(60, (to - from) / n);
  const rackW = Math.round(pitch - clamp(pitch * 0.22, 4, 12)), x0 = (from + to - pitch * n) / 2;
  const racks: Rack[] = Array.from({ length: input.beds }, (_, i) => { const mid = Math.round(x0 + pitch * (i + 0.5)); return { x: mid - Math.round(rackW / 2), y: top, w: rackW, h: ground - top, cx: mid }; });
  const side = top + 4 + size / 2;
  if (chiller) plates.root_zone_chiller = plateAt(chiller, left + 10 + cell(chiller) / 2, side, "under", size);
  if (heater) plates.heater = plateAt(heater, right - 10 - cell(heater) / 2, side, "under", size);
  const wordsW = Math.ceil(heavy(input.bedsText)), sx = Math.round(cx - wordsW / 2);
  const first = racks[0], last = racks[racks.length - 1];
  return {
    kind: "phone", w, h: ground + 20,
    house: { left, right, cx, ridge, eaves, ground }, ...shell(left, right, ridge, eaves, ground),
    vent: { length: ventLength, slope },
    curtain: { x: left + 6, y: eaves + 3, w: right - left - 12, h: 8 },
    sideVent: { x: left, top: eaves + 14, bottom: rowA + size / 2 + 14 },
    plates, tags: spots, racks, rack: { head: HEAD, tier: (ground - top - HEAD - legs) / input.tiers, legs },
    span: spanOf(first?.x ?? from, last ? last.x + last.w : to, spanY, { x: sx - 6, y: spanY - 14, w: wordsW + 12, h: 18 }, true),
    tank: null,
    pipes: { supply: [], drain: [], suction: [], chill: chiller && first ? [[[plates.root_zone_chiller!.x + size / 2, side], [first.x, side]]] : [] },
    taps: [], leads: [], gaps: null,
  };
}

const pick = (p: House): Omit<House, "supplyY" | "drainY" | "chill" | "fits"> => {
  const { house, outer, inner, vent, curtain, sideVent, plates, tags, racks, rack, span } = p;
  return { house, outer, inner, vent, curtain, sideVent, plates, tags, racks, rack, span };
};

export function schematicGeometry(input: SchematicInput): Schematic {
  // Beside the house the line has the space for a pointer only: under a finger it goes below, however wide the sheet.
  const all = roomiest(input), least = leastOf(input), g = (input.w >= WIDE && least === POINTER ? wide(all) : null) ?? (input.w >= STACK ? stack(all) : null) ?? phone(all);
  fit(g, input);
  grow(g, least);
  return g;
}

/** The room is the longest words'; what can be pressed reaches only as far as the words that stand there now. */
function fit(g: Schematic, { devices, tags }: SchematicInput): void {
  for (const [id, p] of Object.entries(g.plates)) if (p!.side) p!.hit = plateAt(devices[id]!, p!.x, p!.y, p!.side, p!.size).hit;
  for (const [id, t] of Object.entries(g.tags) as [TagId, TagSpot][]) t.hit = (t.inline ? inlineAt(tags[id]!, t.x, t.y) : tagAt(t.bare ? bare(tags[id]!) : tags[id]!, t.x, t.y, t.anchor, t.foot - t.y)).hit;
}

/** A line of small words is too little to aim at: every target grows to `least` each way, a pixel at a time, for as long as nothing else stands there. */
function grow(g: Schematic, least: number): void {
  const own = [...Object.entries(g.plates), ...Object.entries(g.tags)].map(([id, m]) => ({ id, box: m!.hit }));
  const on = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
  const free = (id: string, s: Box) => s.x >= 0 && s.y >= 0 && s.x + s.w <= g.w && s.y + s.h <= g.h && !g.racks.some((r) => on(s, r)) && !(g.tank && on(s, g.tank))
    && (id === "root" || id === "moisture" || !on(s, g.span.words)) && own.every((o) => o.id === id || !on(s, o.box));
  for (let i = 0; i < least; i += 1) for (const { id, box: b } of own) {
    if (b.h < least && free(id, { ...b, y: b.y - 1, h: 1 })) { b.y -= 1; b.h += 1; }
    if (b.h < least && free(id, { ...b, y: b.y + b.h, h: 1 })) b.h += 1;
    if (b.w < least && free(id, { ...b, x: b.x - 1, w: 1 })) { b.x -= 1; b.w += 1; }
    if (b.w < least && free(id, { ...b, x: b.x + b.w, w: 1 })) b.w += 1;
  }
}

/* ------------------------------------------------------------------ pipes */
export const pipePath = (points: readonly Pt[]): string => points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");

/** Still arrowheads along a pipe, for a reader who asked for no motion: one in the middle of each straight run, more on a long one. */
export function arrowsAlong(points: readonly Pt[], every = 90): { x: number; y: number; angle: number }[] {
  const out: { x: number; y: number; angle: number }[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i], length = Math.hypot(bx - ax, by - ay);
    if (length < 24) continue;
    const n = Math.max(1, Math.round(length / every)), angle = Math.round((Math.atan2(by - ay, bx - ax) * 180) / Math.PI);
    for (let k = 0; k < n; k += 1) { const t = (k + 0.5) / n; out.push({ x: Math.round(ax + (bx - ax) * t), y: Math.round(ay + (by - ay) * t), angle }); }
  }
  return out;
}

/** The far end of the vent's flap at this much open, from the hinge at the ridge; it rises as the vent opens. */
export function flapTip(g: Pick<Schematic, "house" | "vent">, percent: number): Pt {
  const a = ((g.vent.slope - (VENT_TRAVEL * clamp(percent, 0, 100)) / 100) * Math.PI) / 180;
  return [g.house.cx + Math.cos(a) * g.vent.length, g.house.ridge + Math.sin(a) * g.vent.length];
}
