import "./console/model.css";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as T from "three";
import type { CropCycle, FarmLayout, FarmSelection } from "../farm-spatial";
import { activePlantFraction, cycleAt } from "../farm-spatial";
import { deviceName } from "./console/device-words";
import { FarmIcon } from "./FarmIcon";
import { L, place, term } from "./i18n";
import { airStreaks } from "./model/cues";
import type { DeviceModel, Palette, StreakArea } from "./model/cues";
import { buildDevice } from "./model/device";
import { fx } from "./model/kit";
import { buildPlants } from "./model/plant";
import type { Plants } from "./model/plant";
import { buildRack, RACK, seats } from "./model/rack";
import type { Rack } from "./model/rack";
import { buildGround, disposeTree } from "./model/stage";
import { buildBrackets, corners, openView } from "./model/view";
import type { View } from "./model/view";
import { faultOf, ModelFoot, ModelOpening, ModelWait } from "./ModelNotes";
import type { ModelFault, ModelSteer } from "./ModelNotes";
import { PLANTS_DRAWN } from "./stage-cues";
import type { Cue, DeviceSpec, StageCues } from "./stage-cues";

/**
 * One bed, or one machine, on its own patch of floor. A bed shows what its zone
 * reports where that acts: lamps, air, root zone. A machine moves the
 * way it last reported. Everything is drawn here; nothing large is downloaded.
 */
type Props = {
  layout: FarmLayout;
  /** The bed on the floor and the tier being worked on. */
  selection: FarmSelection | null;
  /** A machine alone instead of a bed. */
  device?: DeviceSpec | null;
  cycles: CropCycle[];
  /** Plant size per crop cycle (growth-display.ts): observation, else days against the harvest date or the guides. */
  plantScales?: Record<string, number>;
  /** What the zone reports, drawn on the bed: tints, lamps, flows and callouts. */
  cues?: StageCues | null;
  /** Move in to the chosen tier; the ones above it make way. */
  tierFocus?: boolean;
  /** False when readings stopped: motion freezes and the model greys out. */
  live?: boolean;
  onSelect: (s: FarmSelection) => void;
  onCue?: (cue: Cue) => void;
  /** Carry on without the model. */
  onFallback: () => void;
  /** What the drawing cannot say by itself: whose sensor it is, where a plant's size comes from. */
  children?: ReactNode;
};

const TOKENS = { stage: "--stage", floor: "--stage-concrete", accent: "--accent" };
const BED_FROM = new T.Vector3(2.5, 1.7, 3.8), DEVICE_FROM = new T.Vector3(2.6, 1.5, 3.6), TIER_FROM = new T.Vector3(1.9, 1.75, 3.3);
/** Air read as too warm or too cold, and roots read as too hot. Air that only moves, and mist, follow the stage (see Palette). */
const FLOW = { warm: new T.Color("#e08a45"), cool: new T.Color("#5f9fd6"), hot: new T.Color("#d9643f") };
// Where each callout points on the bed, from the middle of the chosen tier's gravel.
const CUE_AT: Record<"air" | "root" | "substrate" | "lamp", [number, number, number]> = {
  air: [0.15, 0.2, 0.36],
  root: [-0.6, -0.04, RACK.tray.depth / 2],
  substrate: [0.5, 0, 0.32],
  lamp: [-0.3, 0.23, 0.32],
};
/** About the whole zone: its machines, its air sensor, an alert for its crop, the connection. These stand in the corner and point at nothing on this bed. */
const loose = (cue: Cue) => cue.part === "device" || cue.part === "sensor" || cue.part === "plants";

type Bed = { id: string; plate: string; rack: Rack; plants: { tier: number; crop: Plants }[]; grown: unknown[] };
/** One tier alone: its tray, plants and lamp. */
function tierBox(bed: Bed, tier: number): T.Box3 | null {
  const at = bed.rack.tiers.find((t) => t.tier === tier)?.bed;
  return at ? new T.Box3(new T.Vector3(-RACK.tray.length / 2 - 0.04, at.max.y - 0.11, -RACK.tray.depth / 2 - 0.03), new T.Vector3(RACK.tray.length / 2 + 0.04, at.max.y + 0.27, RACK.tray.depth / 2 + 0.03)) : null;
}
/** Plants stand only where a growing cycle is registered, as many as remain, at the size the record gives. */
function plantBed(bed: Bed, cycles: CropCycle[], scales?: Record<string, number>) {
  bed.plants.forEach(({ crop }) => { bed.rack.group.remove(crop.group); disposeTree(crop.group); });
  bed.plants = bed.rack.tiers.flatMap(({ tier, bed: gravel }) => {
    const cycle = cycleAt(cycles, { bedId: bed.id, tier });
    if (!cycle) return [];
    const set = Math.min(PLANTS_DRAWN, cycle.initial_count), left = Math.ceil(set * activePlantFraction(cycle));
    const crop = buildPlants(seats(set).slice(0, left).map(({ x, z }, i) => ({ x, y: gravel.max.y, z, size: scales?.[cycle.id] ?? 1, seed: `${cycle.id}:${i}` })), "near");
    bed.rack.group.add(crop.group);
    return [{ tier, crop }];
  });
  bed.grown = [cycles, scales];
}

/** What the zone reports, drawn on the chosen tier: the air over it and the warmth of its roots. */
function buildCues(view: View) {
  const group = fx(new T.Group()), sheet = new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const root = fx(new T.Mesh(new T.PlaneGeometry(RACK.gravel.length, RACK.gravel.depth).rotateX(-Math.PI / 2), sheet)), air = airStreaks(group, 34, 0.007), steam = airStreaks(group, 16, 0.009);
  root.position.y = 0.008;
  group.add(root);
  group.visible = false;
  view.scene.add(group);
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z), long = RACK.gravel.length, wide = RACK.gravel.depth / 2;
  const along = (y: number, high: number, length: number): StreakArea => ({ origin: v(-long / 2 - 0.12, y, 0), dir: v(1, 0, 0), a: v(0, high, 0), b: v(0, 0, wide), travel: long + 0.24, length });
  const over = (y: number, dir: 1 | -1, travel: number, length: number): StreakArea => ({ origin: v(0, y, 0), dir: v(0, dir, 0), a: v(long / 2, 0, 0), b: v(0, 0, wide), travel, length });
  return {
    group,
    update(c: StageCues, palette: Palette, tick: Parameters<DeviceModel["update"]>[1]) {
      const { heater, fan } = c.airflow, humid = c.cues.some((q) => q.id === "humid_high");
      root.visible = c.root === "hot" || c.root === "cold";
      sheet.color.copy(c.root === "hot" ? FLOW.hot : FLOW.cool);
      sheet.opacity = 0.26;
      // Only air that was read as warm or cold is coloured. A heater or a fan at work moves air, between the leaves and the lamps.
      const color = c.air === "hot" ? FLOW.warm : c.air === "cold" ? FLOW.cool : humid ? palette.mist : palette.air;
      if (fan > 0 || heater) air(true, along(0.232, 0.02, 0.2), 0.3 + fan * 0.7, 0.25 + fan * 0.7, color, tick);
      else if (c.air === "cold") air(true, over(0.26, -1, 0.24, 0.07), 0.8, 0.5, color, tick);
      else air(c.air === "hot" || humid, over(0.02, 1, 0.25, humid ? 0.03 : 0.08), 0.8, humid ? 0.3 : 0.6, color, tick);
      steam(c.root === "hot", over(0.01, 1, 0.13, 0.05), 1, 0.5, FLOW.hot, tick);
    },
  };
}

export function FarmBench(props: Props) {
  const { layout, selection, device, cycles, cues } = props;
  const host = useRef<HTMLDivElement>(null), current = useRef(props), chips = useRef(new Map<string, HTMLButtonElement>()), tag = useRef<HTMLParagraphElement>(null);
  current.current = props;
  const [fault, setFault] = useState<ModelFault | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [turned, setTurned] = useState(false);
  const [ready, setReady] = useState(false);
  const [steer, setSteer] = useState<ModelSteer | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const bed = selection && layout.beds.find((b) => b.id === selection.bedId);
  const label = device ? L(`${deviceName(device.target, device.label)} 3D 모형`, `3D model of the ${deviceName(device.target, device.label).toLowerCase()}`) : bed ? L(`${bed.label} 3D 모형. 단은 오른쪽 패널에서도 고를 수 있습니다`, `3D model of ${place(bed.label)}. Tiers can also be chosen in the panel on the right`) : L("3D 모형", "3D model");
  useEffect(() => { host.current?.querySelector("canvas")?.setAttribute("aria-label", label); }, [label, attempt]);

  useEffect(() => {
    const el = host.current!, palette: Palette = { air: new T.Color("#7f949c"), mist: new T.Color("#93b2c6") };
    let view: View, stand: Bed | null = null, machine: { key: string; model: DeviceModel } | null = null, stood = "", framed = "", hovered: number | null = null, said = "", settled = 0, stirring = true;
    const focusOn = () => { const p = current.current; return p.tierFocus && !p.device && p.selection && stand ? p.selection.tier : null; };
    const thing = () => machine?.model.bounds ?? stand?.rack.bounds ?? null;
    function tierUnder(ray: T.Raycaster): number | null {
      const p = current.current, focus = focusOn(), hit = new T.Vector3();
      if (!stand || p.device || !p.selection) return null;
      let best: number | null = null, near = Infinity;
      for (const { tier } of stand.rack.tiers) {
        // A tier that made way for the close-up lets the press through.
        if (focus && tier > focus) continue;
        const box = tierBox(stand, tier);
        if (!box || !ray.ray.intersectBox(box, hit)) continue;
        const d = hit.distanceTo(ray.ray.origin);
        if (d < near) { near = d; best = tier; }
      }
      return best;
    }
    const hover = (tier: number | null) => {
      if (tier === hovered) return;
      hovered = tier;
      view.canvas.style.cursor = tier ? "pointer" : "";
      view.stir();
      setOver(tier);
    };
    try {
      view = openView(el, label, {
        reach: 0.14, tilt: [0.23, Math.PI * 0.485], tokens: TOKENS,
        onTheme(t, dark) {
          ground.setColor(t.floor);
          brackets.color.copy(t.accent);
          palette.air.set(dark ? "#c9d4d0" : "#7f949c");
          palette.mist.set(dark ? "#cfe1f0" : "#8fb0c6");
        },
        live: () => current.current.live !== false,
        moves: () => stirring,
        shot() {
          const all = thing(), focus = focusOn(), only = focus && stand ? tierBox(stand, focus) : null, wide = el.clientWidth > 600;
          // On a narrow view the buttons lie over its foot: what is shown stands above them.
          const off: [number, number] = wide ? [0, 0] : [0, 0.13];
          if (!all) return null;
          if (only) return { boxes: only, kx: 1.16, ky: 1.3, from: TIER_FROM, off };
          // Room at the sides of a bed for what is said about it.
          return machine ? { boxes: all, kx: wide ? 1.22 : 1.12, ky: wide ? 1.2 : 1.36, from: machine.model.from ?? DEVICE_FROM, off } : { boxes: all, kx: wide ? 1.45 : 1.1, ky: wide ? 1.1 : 1.5, from: BED_FROM, off: wide ? off : [0, 0.08] };
        },
        onTurned: setTurned, onReady: () => setReady(true), onLost: () => setFault("lost"), onFail: (e) => setFault(faultOf(e)),
        point: (ray) => hover(ray ? tierUnder(ray) : null),
        press(ray) { const tier = tierUnder(ray), s = current.current.selection; if (tier && s) current.current.onSelect({ bedId: s.bedId, tier }); },
        frame,
      });
    } catch { setFault("draw"); return; }
    setFault(null);
    setReady(false);
    const ground = buildGround(view.scene), brackets = buildBrackets(view.scene), shownCues = buildCues(view);

    function standMachine(p: Props) {
      const label = p.device && [place(layout.zones.find((z) => p.device!.key.startsWith(`${z.id}:`))?.label), deviceName(p.device.target, p.device.label)].filter(Boolean).join(" "), key = p.device ? `${p.device.key}:${label}` : "";
      if ((machine?.key ?? "") === key) return;
      if (machine) { view.scene.remove(machine.model.group); disposeTree(machine.model.group); machine = null; }
      if (!p.device) return;
      machine = { key, model: buildDevice(p.device.target, { palette, place: "bench", label: label! }) };
      view.scene.add(machine.model.group);
    }
    function standBed(p: Props) {
      const id = p.device ? null : p.selection?.bedId ?? null, def = layout.beds.find((b) => b.id === id), plate = def && place(def.label);
      // Another bed, or the same one with its plate in the other language.
      if (stand?.id !== id || stand?.plate !== plate) {
        if (stand) { view.scene.remove(stand.rack.group); disposeTree(stand.rack.group); stand = null; }
        if (!def || !plate) return;
        stand = { id: def.id, plate, rack: buildRack({ label: plate, detail: "near" }), plants: [], grown: [] };
        view.scene.add(stand.rack.group);
      }
      if (stand && (stand.grown[0] !== p.cycles || stand.grown[1] !== p.plantScales)) { plantBed(stand, p.cycles, p.plantScales); stood = ""; }
    }

    /** Callouts stand beside the bed, level with the part they name, and never cover each other. */
    function placeChips(p: Props) {
      const s = p.selection, list = s && stand && !p.device ? p.cues?.cues ?? [] : [], at = stand?.rack.tiers.find((t) => t.tier === s?.tier)?.bed.max.y ?? 0;
      const box = list.length && stand && s ? (p.tierFocus ? tierBox(stand, s.tier) : null) ?? stand.rack.bounds : null;
      const xs = box ? corners(box).map((c) => view.onScreen(c).x) : [0], left = Math.min(...xs), right = Math.max(...xs);
      const spots = list.filter((cue) => !loose(cue)).map((cue) => { const p = view.onScreen(new T.Vector3(...CUE_AT[cue.part as keyof typeof CUE_AT]).add(new T.Vector3(0, at, 0))); return { cue, at: p, right: p.x > (left + right) / 2, y: 0 }; });
      const low = el.clientHeight - (el.clientWidth > 600 ? 28 : 84);
      const corner = list.filter(loose);
      for (const side of [true, false]) {
        let above = -Infinity;
        spots.filter((c) => c.right === side).sort((a, b) => a.at.y - b.at.y).forEach((c) => { c.y = above = Math.max(c.at.y, above + 46); });
      }
      // In the corner they stand under each other, or side by side where the view is narrow and tall room is scarce.
      let across = 12, row = 0;
      corner.forEach((cue, i) => {
        const node = chips.current.get(cue.id);
        if (!node) return;
        node.hidden = false;
        node.dataset.side = "corner";
        const w = node.offsetWidth;
        if (i && (el.clientWidth > 600 || across + w > el.clientWidth - 12)) { row++; across = 12; }
        node.style.left = `${across}px`;
        node.style.top = `${12 + row * 42}px`;
        across += w + 8;
      });
      chips.current.forEach((node, id) => {
        const spot = spots.find((c) => c.cue.id === id);
        if (corner.some((c) => c.id === id)) return;
        node.hidden = !spot;
        if (!spot) return;
        const width = node.offsetWidth || 180;
        // Beside what is framed, but always whole on the stage and never on the part it points at.
        const x = spot.right ? Math.min(el.clientWidth - 12 - width, Math.max(right, spot.at.x) + 28) : Math.max(12 + width, Math.min(left, spot.at.x) - 28);
        node.dataset.side = spot.right ? "right" : "left";
        node.style.left = `${x}px`;
        const y = Math.max(spot.right ? 28 : 36 + (corner.length ? row + 1 : 0) * 42, Math.min(low, spot.y)), lead = spot.right ? x - spot.at.x : spot.at.x - x;
        node.style.top = `${y}px`;
        // A line only where it ends on what is meant: not out of the view, not above or below it.
        const meets = spot.at.x > 0 && spot.at.x < el.clientWidth && Math.abs(spot.at.y - y) < 14 && lead > 0;
        node.style.setProperty("--lead", `${meets ? lead : 0}px`);
      });
      const under = tag.current && stand && hovered ? tierBox(stand, hovered) : null;
      if (tag.current && under) {
        const pts = corners(under).map(view.onScreen), ys = pts.map((q) => q.y);
        tag.current.style.left = `${Math.min(Math.max(...pts.map((q) => q.x)) + 10, el.clientWidth - tag.current.offsetWidth - 12)}px`;
        tag.current.style.top = `${(Math.min(...ys) + Math.max(...ys)) / 2}px`;
      }
    }

    function frame(tick: Parameters<DeviceModel["update"]>[1]) {
      const p = current.current;
      standMachine(p);
      standBed(p);
      const focus = focusOn(), all = thing(), what = `${machine?.key ?? stand?.id ?? ""}:${focus ?? ""}`, shot = machine ? what : stand ? `bed:${focus ?? ""}` : "";
      ground.mesh.visible = !!all;
      if (all && what !== stood) {
        stood = what;
        const size = all.getSize(new T.Vector3()), mid = all.getCenter(new T.Vector3());
        ground.fit(size.x / 2 + size.y * 0.7 + 0.6, size.z / 2 + size.y * 0.7 + 0.6, mid.x, mid.z);
        view.light.aim(all);
        for (const { tier, group } of [...stand?.rack.tiers ?? [], ...(stand?.plants ?? []).map((t) => ({ tier: t.tier, group: t.crop.group }))]) group.visible = !focus || tier <= focus;
        view.shade(!!machine);
      }
      // Every bed stands in the same place, so the next one is seen from the angle one chose; another tier or machine is moved to.
      if (shot !== framed) { framed = shot; view.home(); }
      const s = p.selection, c = stand && s ? p.cues ?? null : null;
      if (machine) {
        // A machine that stands still, some seconds after its last report changed, is a picture: its shadow and the drawing can rest.
        const d = p.device!, report = `${d.on}:${d.percent}:${d.health}:${d.reported}:${d.progress}:${d.tank}:${d.flow}:${d.pressure}`, now = performance.now();
        if (report !== said) { said = report; settled = now + 12000; }
        const moves = d.health === "fault" || !!d.progress || now < settled || (d.on && d.health !== "offline" && (d.percent === null || d.target === "ventilation_fan"));
        if (moves !== stirring) { stirring = moves; view.shade(moves); }
        machine.model.update(d, tick);
      } else stirring = true;
      shownCues.group.visible = !!c;
      if (stand && s) {
        // Lamps and light are drawn as bright as the light reading; without one they are dark.
        const lamp = c?.lamp ?? 0;
        stand.rack.update({ lamp, wet: c?.moisture == null ? 0.55 : Math.max(0, Math.min(1, c.moisture / 100)), pump: !!c?.airflow.pump }, tick);
        stand.plants.forEach(({ crop }) => crop.update({ sway: c?.airflow.fan ?? 0, lamp }, tick));
        const at = stand.rack.tiers.find((t) => t.tier === s.tier);
        if (c && at) { shownCues.group.position.y = at.bed.max.y; shownCues.update(c, palette, tick); }
      }
      // The chosen tier, or the one under the pointer. In close-up the tier fills the stage and needs no mark of its own.
      // Just outside the posts, so the near corners stand clear of the steel.
      brackets.show(stand && s && (!focus || (hovered !== null && hovered !== focus)) ? tierBox(stand, hovered ?? s.tier) : null, 0.05);
      placeChips(p);
    }
    setSteer(view.steer);
    /** What stands on the floor, before the view frames it. */
    function* raise() { standMachine(current.current); standBed(current.current); yield; }
    void view.start(raise());
    return () => { view.close(); setSteer(null); };
  }, [layout, attempt]);

  const cycle = over && selection ? cycleAt(cycles, { bedId: selection.bedId, tier: over }) : null;
  // A bed says this in its cues; a machine has none, so it is said here.
  const stale = !device ? null : props.live === false ? L("수신 끊김 (마지막 수신값)", "Disconnected (last received values)") : device.reported === false ? L("보고 없음, 실제와 다를 수 있음", "No report, may differ from the real one")
    : device.target === "irrigation_pump" && device.tank == null ? L("탱크 수위 보고 없음", "No report of the tank level") : null;
  return (
    <div className="con-model" data-live={props.live !== false} data-ready={ready || !!fault} data-device={device?.target ?? undefined}>
      <div className="con-model-view" ref={host} tabIndex={-1}>
        {!fault && !device && selection && (cues?.cues ?? []).map((cue) => (
          <button key={cue.id} type="button" className={`con-cue is-${cue.tone}`} title={cue.note} onClick={() => props.onCue?.(cue)}
            ref={(node) => { if (node) chips.current.set(cue.id, node); else chips.current.delete(cue.id); }}>
            <FarmIcon name={cue.icon} />{cue.label}
          </button>
        ))}
        {!fault && stale && <p className="con-cue is-attention is-said" data-side="corner"><FarmIcon name="warning" />{stale}</p>}
        {over !== null && !device && <p ref={tag} className="con-tier-tag" aria-hidden="true"><b>{L(`${over}단`, `Tier ${over}`)}</b> {cycle ? <>{term(cycle.cultivar)}{L(` ${cycle.remaining_count}포기`, `, ${cycle.remaining_count} plants`)}</> : L("빈 단", "empty")}</p>}
        {!ready && !fault && <ModelOpening />}
        {fault && <ModelWait fault={fault} onRetry={() => setAttempt((n) => n + 1)} onLeave={props.onFallback} leave={L("3D 없이 계속", "Continue without 3D")} />}
      </div>
      {!fault && <ModelFoot turned={turned} steer={steer}>{props.children}</ModelFoot>}
    </div>
  );
}
