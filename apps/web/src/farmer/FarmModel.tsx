import "./console/model.css";
import { useEffect, useRef, useState } from "react";
import * as T from "three";
import type { CropCycle, FarmLayout } from "../farm-spatial";
import { activePlantFraction, cycleAt } from "../farm-spatial";
import type { CultivationStrategyThreshold, DashboardSnapshot } from "../types";
import { PlanCard } from "./console/Plan";
import type { Pointed } from "./console/Plan";
import type { DeviceProgress } from "./device-progress";
import { planZones } from "./FarmPlan";
import { bedNo, L, place } from "./i18n";
import type { DeviceModel, Palette } from "./model/cues";
import { buildDevice } from "./model/device";
import { buildSite } from "./model/house";
import type { ZoneLook } from "./model/house";
import { FAN_UP, FLOOR_Y, HEATER_X, HOUSE, LARGER, RACK_AT, ROOM } from "./model/places";
import { buildPlants } from "./model/plant";
import type { Plants } from "./model/plant";
import { buildRack, RACK, seats } from "./model/rack";
import { disposeTree } from "./model/stage";
import { buildBrackets, corners, openView } from "./model/view";
import type { View } from "./model/view";
import { faultOf, ModelFoot, ModelOpening, ModelWait } from "./ModelNotes";
import type { ModelFault, ModelSteer } from "./ModelNotes";
import { deviceSpec, lampOf, PLANTS_DRAWN } from "./stage-cues";
import type { DeviceSpec } from "./stage-cues";

/**
 * The whole house in 3D, the same things the plan carries: beds with what
 * grows in them, and every registered machine doing what it last reported.
 * Pointing says what a thing is, pressing opens it, dragging turns the house.
 */
type Props = {
  layout: FarmLayout;
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  selectedZone: string | null;
  cycles: CropCycle[];
  plantScales?: Record<string, number>;
  /** The ranges the crop is grown at: how bright its lamps are drawn is read against them. */
  thresholds: CultivationStrategyThreshold[];
  progress?: Record<string, DeviceProgress>;
  onSelectBed: (bedId: string) => void;
  onSelectZone: (zoneId: string) => void;
  onSelectDevice: (zoneId: string, deviceKey?: string) => void;
  /** Carry on with the plan when the model cannot be shown. */
  onFallback: () => void;
};
type Target = { kind: "bed" | "device"; id: string; zoneId: string; box: T.Box3; /** Something thin over the beds gives way to what is under it. */ thin?: boolean };

const TOKENS = { stage: "--stage", floor: "--stage-concrete", fill: "--stage-fill", line: "--stage-line", run: "--stage-run", ink: "--stage-muted", accent: "--accent", warn: "--lamp-warn", danger: "--lamp-danger" };
const LOOK_FROM = new T.Vector3(17, 19, 29);

/** Where a machine stands: its zone's half of the house, or its zone's row in the plant room. */
function standAt(target: string | null, side: -1 | 1): { x: number; y: number; z: number; turn: number; scale: number } | null {
  switch (target) {
    case "ventilation_fan": return { x: HOUSE.x1 + 0.05, y: FLOOR_Y + FAN_UP, z: 4.5 * side, turn: -Math.PI / 2, scale: LARGER };
    case "root_zone_chiller": return { x: 12.75, y: FLOOR_Y, z: 5.6 * side, turn: 0, scale: LARGER };
    case "heater": return { x: HEATER_X, y: FLOOR_Y, z: 3.2 * side, turn: 0, scale: LARGER };
    case "irrigation_pump": return { x: 12.75, y: FLOOR_Y, z: 1.4 * side, turn: 0, scale: LARGER };
    case "air_temperature_sensor_reset": return { x: -4.65 * -side, y: FLOOR_Y, z: 2.25 * side, turn: 0, scale: LARGER };
    default: return null;
  }
}

/** For what is drawn once and then stands still. */
const REST = { dt: 0, clock: 0, still: true, camera: new T.PerspectiveCamera(), px: 1 };
/** A zone's racks are the same rack: one is built, and drawn once for each bed. Its lamps are the zone's. */
function standRacks(list: FarmLayout["beds"]): { group: T.Group; boxes: Map<string, T.Box3>; light: (lamp: number) => void } {
  const one = buildRack({ label: "", detail: "far" }), group = new T.Group(), boxes = new Map<string, T.Box3>(), m = new T.Matrix4();
  one.group.updateMatrixWorld(true);
  const at = list.map((b) => { const p = RACK_AT.get(b.id)!; const v = new T.Vector3(p.x, FLOOR_Y, p.z); boxes.set(b.id, one.bounds.clone().translate(v)); return v; });
  one.group.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const many = new T.InstancedMesh(o.geometry, o.material, at.length);
    at.forEach((v, i) => many.setMatrixAt(i, m.makeTranslation(v).multiply(o.matrixWorld)));
    many.castShadow = o.castShadow;
    many.receiveShadow = o.receiveShadow;
    many.frustumCulled = false;
    group.add(many);
  });
  return { group, boxes, light: (lamp) => one.update({ lamp, wet: 0.5, pump: false }, REST) };
}
/** Plants on a zone's beds, as many as remain, at the size the record gives. */
function plantAll(list: FarmLayout["beds"], cycles: CropCycle[], scales?: Record<string, number>): Plants {
  return buildPlants(list.flatMap((bed) => RACK.surface.flatMap((y, i) => {
    const cycle = cycleAt(cycles, { bedId: bed.id, tier: i + 1 }), at = RACK_AT.get(bed.id)!;
    if (!cycle) return [];
    const set = Math.min(PLANTS_DRAWN, cycle.initial_count);
    return seats(set).slice(0, Math.ceil(set * activePlantFraction(cycle))).map(({ x, z }, k) => ({ x: at.x + x, y: FLOOR_Y + y, z: at.z + z, size: scales?.[cycle.id] ?? 1, seed: `${cycle.id}:${k}` }));
  })), "far");
}

export function FarmModel(props: Props) {
  const { layout, snapshot, connected, selectedZone, cycles, progress } = props;
  const host = useRef<HTMLDivElement>(null);
  const names = useRef(new Map<string, HTMLElement>());
  const [fault, setFault] = useState<ModelFault | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const [turned, setTurned] = useState(false);
  const [ready, setReady] = useState(false);
  const [steer, setSteer] = useState<ModelSteer | null>(null);
  const zones = planZones({ layout, snapshot, connected, progress });
  const doubt = (zoneId: string | null | undefined) => zones.find((z) => z.zone.id === zoneId)?.devices.some((d) => d.target === "air_temperature_sensor_reset" && d.tone === "attention") ?? false;
  const devices = (snapshot?.actuators ?? []).filter((a) => a.zoneId).map((a) => ({ zoneId: a.zoneId!, spec: deviceSpec(a, doubt(a.zoneId), progress?.[a.key]?.state, snapshot!.metrics) }));
  const looks = new Map<string, ZoneLook>(zones.map((z) => [z.zone.id, selectedZone === z.zone.id ? "chosen" : z.mark ? (z.mark.tone === "danger" ? "danger" : "attention") : "plain"]));
  // As in the view of one bed: as bright as the zone's light reading, dark without one.
  const lamps = new Map(zones.map((z) => [z.zone.id, lampOf(snapshot?.metrics ?? [], props.thresholds, z.zone.id) ?? 0]));
  const now = useRef({ props, devices, looks, lamps });
  now.current = { props, devices, looks, lamps };
  const label = L("농장 3D 모형. 같은 내용을 배치도에서 키보드로도 고를 수 있습니다", "3D model of the farm. The plan carries the same things and can be used with the keyboard");
  useEffect(() => { host.current?.querySelector("canvas")?.setAttribute("aria-label", label); }, [label, attempt]);

  useEffect(() => {
    const el = host.current!, palette: Palette = { air: new T.Color("#7f949c"), mist: new T.Color("#93b2c6") };
    if (layout.beds.some((b) => !RACK_AT.has(b.id))) { setFault("fit"); return; }
    let view: View, grown: unknown[] = [], pointedId = "";
    try {
      view = openView(el, label, {
        reach: 0.24, tilt: [0.2, Math.PI * 0.46], tokens: TOKENS,
        onTheme(t, dark) {
          site.paint(t);
          brackets.color.copy(t.accent);
          palette.air.set(dark ? "#c9d4d0" : "#7f949c");
          palette.mist.set(dark ? "#cfe1f0" : "#8fb0c6");
        },
        live: () => now.current.props.connected,
        shot: () => ({ boxes: site.shape, kx: 1.08, ky: 1.06, from: LOOK_FROM }),
        onTurned: setTurned, onReady: () => setReady(true), onLost: () => setFault("lost"), onFail: (e) => setFault(faultOf(e)),
        point: (ray) => point(ray && find(ray)),
        press(ray) {
          const t = find(ray), p = now.current.props, hit = new T.Vector3();
          if (t?.kind === "bed") p.onSelectBed(t.id);
          else if (t) p.onSelectDevice(t.zoneId, t.id);
          else if (ray.ray.intersectPlane(floor, hit)) { const zone = site.zoneAt(hit.x, hit.z); if (zone) p.onSelectZone(zone); }
        },
        frame,
      });
    } catch { setFault("draw"); return; }
    setFault(null);
    setReady(false);
    let site!: ReturnType<typeof buildSite>, beds: Target[] = [];
    const rows: { id: string; beds: FarmLayout["beds"]; racks: ReturnType<typeof standRacks>; crop: Plants | null; lamp: number }[] = [], boxes = new Map<string, T.Box3>();
    const brackets = buildBrackets(view.scene), floor = new T.Plane(new T.Vector3(0, 1, 0), -FLOOR_Y);
    /** The house, what stands in it and what grows in it, a piece at a time. */
    function* raise() {
      site = buildSite(layout);
      view.scene.add(site.group);
      view.light.aim(site.bounds);
      yield;
      for (const zone of layout.zones) {
        const own = layout.beds.filter((b) => b.zone_id === zone.id);
        if (!own.length) continue;
        const racks = standRacks(own);
        view.scene.add(racks.group);
        racks.boxes.forEach((box, id) => boxes.set(id, box));
        rows.push({ id: zone.id, beds: own, racks, crop: null, lamp: -1 });
        yield;
      }
      beds = layout.beds.flatMap((b) => (boxes.has(b.id) ? [{ kind: "bed" as const, id: b.id, zoneId: b.zone_id, box: boxes.get(b.id)! }] : []));
      for (const { zoneId, spec } of now.current.devices) if (standMachine(zoneId, spec)) yield;
      plant(now.current.props);
      yield;
    }
    function plant(p: Props) {
      if (grown[0] === p.cycles && grown[1] === p.plantScales) return;
      grown = [p.cycles, p.plantScales];
      for (const row of rows) {
        if (row.crop) { view.scene.remove(row.crop.group); disposeTree(row.crop.group); }
        row.crop = plantAll(row.beds, p.cycles, p.plantScales);
        row.lamp = -1;
        view.scene.add(row.crop.group);
      }
      view.shade();
    }
    function light() {
      for (const row of rows) {
        const lamp = now.current.lamps.get(row.id) ?? 0;
        if (lamp === row.lamp) continue;
        row.lamp = lamp;
        row.racks.light(lamp);
        row.crop?.update({ sway: 0, lamp }, REST);
      }
    }

    /* Machines, each from its own report. */
    const machines = new Map<string, { model: DeviceModel; box: T.Box3; zoneId: string }>(), reported = new Map<string, string>();
    function standMachine(zoneId: string, spec: DeviceSpec): boolean {
      const at = standAt(spec.target, site.sideOf(zoneId) === "back" ? -1 : 1);
      if (!at || machines.has(spec.key)) return false;
      const model = buildDevice(spec.target, { palette, place: "house", label: place(layout.zones.find((z) => z.id === zoneId)?.label) }), stand = new T.Group();
      stand.position.set(at.x, at.y, at.z);
      stand.rotation.y = at.turn;
      stand.scale.setScalar(at.scale);
      stand.add(model.group);
      view.scene.add(stand);
      stand.updateMatrixWorld(true);
      machines.set(spec.key, { model, zoneId, box: model.bounds.clone().applyMatrix4(stand.matrixWorld) });
      return true;
    }

    /** Where a device is: its machine, or the opening of the house it moves. */
    function boxOf(key: string): T.Box3 | null {
      const own = site.boxes.filter((b) => `${b.zoneId}:${b.target}` === key);
      return machines.get(key)?.box ?? (own.length ? own.reduce((all, b) => all.union(b.box), new T.Box3()) : null);
    }

    /* Pointing. */
    function find(ray: T.Raycaster): Target | null {
      const hit = new T.Vector3(), targets: Target[] = [
        ...beds,
        ...[...machines].map(([id, m]) => ({ kind: "device" as const, id, zoneId: m.zoneId, box: m.box })),
        ...site.boxes.flatMap((b) => { const d = now.current.devices.find((v) => v.zoneId === b.zoneId && v.spec.target === b.target); return d ? [{ kind: "device" as const, id: d.spec.key, zoneId: b.zoneId, box: b.box, thin: b.target !== "side_vent" }] : []; }),
      ];
      let best: Target | null = null, near = Infinity;
      for (const t of targets) {
        if (!ray.ray.intersectBox(t.box, hit)) continue;
        const d = hit.distanceTo(ray.ray.origin) + (t.thin ? 1000 : 0);
        if (d < near) { near = d; best = t; }
      }
      // A shade screen hangs in one length per bay: pointing at one means the whole screen.
      const same = best ? targets.filter((t) => t.kind === best!.kind && t.id === best!.id) : [];
      return best && same.length > 1 ? { ...best, box: same.reduce((all, t) => all.union(t.box), new T.Box3()) } : best;
    }
    function point(t: Target | null) {
      const id = t ? `${t.kind}:${t.id}` : "";
      if (id === pointedId) return;
      pointedId = id;
      view.canvas.style.cursor = t ? "pointer" : "";
      brackets.show(t?.box ?? null, 0.06);
      view.stir();
      if (!t) { setPointed(null); return; }
      const pts = corners(t.box).map(view.onScreen), xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      setPointed({ kind: t.kind, id: t.id, box: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) } });
    }

    function frame(tick: Parameters<DeviceModel["update"]>[1]) {
      const { props: p, devices: reports, looks: marks } = now.current;
      plant(p);
      light();
      site.zones(marks);
      for (const { zoneId, spec } of reports) {
        standMachine(zoneId, spec);
        machines.get(spec.key)?.model.update(spec, tick);
        const said = `${spec.on}:${spec.percent}`;
        if (reported.get(spec.key) !== said) { reported.set(spec.key, said); site.open(zoneId, spec); view.shade(); }
      }
      // Names stand on the page over the drawing, so they are read, pressed and translated like any other button.
      const tags: { x0: number; x1: number; y0: number; y1: number }[] = [], put = (node: HTMLElement, x: number, y: number) => { node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; };
      const meets = (a: { x0: number; x1: number; y0: number; y1: number }) => tags.find((t) => a.x0 < t.x1 && a.x1 > t.x0 && a.y0 < t.y1 && a.y1 > t.y0);
      const wide = el.clientWidth, high = el.clientHeight, over = (box: T.Box3, y: number) => view.onScreen(new T.Vector3((box.min.x + box.max.x) / 2, y, (box.min.z + box.max.z) / 2));
      // A zone's name stands outside the house, at the end where its beds are unless the other is much further out, and never leaves the view: it carries the alerts.
      const middle = view.onScreen(site.bounds.getCenter(new T.Vector3())).x;
      for (const zone of layout.zones) {
        const node = names.current.get(zone.id);
        if (!node) continue;
        const w = node.offsetWidth, h = node.offsetHeight, [beds, plant] = site.nameAt(zone.id, tick.camera.position).map(view.onScreen), at = Math.abs(plant.x - middle) > Math.abs(beds.x - middle) * 2.6 ? plant : beds;
        const x = Math.max(8, Math.min(wide - w - 8, at.x - (at.x < middle ? w : 0)));
        let y = Math.max(8, Math.min(high - h - 8, at.y - h / 2));
        const other = meets({ x0: x, x1: x + w, y0: y, y1: y + h });
        if (other) y = other.y1 + 4 + h > high ? other.y0 - 4 - h : other.y1 + 4;
        put(node, x, y);
        tags.push({ x0: x, x1: x + w, y0: y, y1: y + h });
      }
      // What asks for a look is named over the thing itself, below any name that is there already.
      for (const { spec } of reports) {
        const node = names.current.get(spec.key), box = boxOf(spec.key);
        if (!node || !box) continue;
        const w = node.offsetWidth, h = node.offsetHeight, at = over(box, box.max.y + 0.15), x = at.x - w / 2;
        let y = at.y - h;
        for (let other = meets({ x0: x, x1: x + w, y0: y, y1: y + h }), n = 0; other && n < 4; other = meets({ x0: x, x1: x + w, y0: y, y1: y + h }), n++) y = other.y1 + 4;
        put(node, x, y);
        tags.push({ x0: x, x1: x + w, y0: y, y1: y + h });
      }
      // A bed's number stands over its rack; where a name is in the way, on its front; where a nearer number is too, it waits for the view to turn.
      // Behind the wall of the plant room there is no rack to be seen, so there is no number either.
      const eye = tick.camera.position, walled = (b: T.Box3) => { const x = (b.min.x + b.max.x) / 2, k = (ROOM.x0 - x) / (eye.x - x); return eye.x > ROOM.x0 && b.max.y + (eye.y - b.max.y) * k < 2; };
      const near = [...boxes].map(([id, box]) => ({ id, box, far: box.distanceToPoint(tick.camera.position) })).sort((a, b) => a.far - b.far);
      for (const { id, box } of near) {
        const node = names.current.get(id);
        if (!node) continue;
        const w = node.offsetWidth, h = node.offsetHeight, spots = [box.max.y + 0.15, (box.min.y + box.max.y) / 2].map((y) => { const at = over(box, y); return { x0: at.x - w / 2, x1: at.x + w / 2, y0: at.y - h, y1: at.y }; });
        const free = walled(box) ? undefined : spots.find((s) => !meets(s));
        node.style.visibility = free ? "" : "hidden";
        if (free) { put(node, free.x0, free.y0); tags.push(free); }
      }
    }
    setSteer(view.steer);
    void view.start(raise());
    return () => { view.close(); setSteer(null); };
  }, [layout, attempt]);

  // What asks for a look, and what never said how it is: that one is drawn at rest, which nobody reported.
  const silent = new Set(devices.filter((d) => !d.spec.reported).map((d) => d.spec.key));
  const asks = zones.flatMap((z) => z.devices.map((d) => ({ zone: z.zone, device: d, id: `${z.zone.id}:${d.target ?? d.key}` })).filter(({ device, id }) => device.tone === "attention" || silent.has(id)));
  const hold = (id: string) => (node: HTMLElement | null) => { if (node) names.current.set(id, node); else names.current.delete(id); };
  return (
    <div className="con-model" data-live={connected} data-ready={ready || !!fault}>
      <div className="con-model-view" ref={host} tabIndex={-1}>
        {/* The number a worker calls a bed by. Pressing goes through to the rack below; the plan carries the same beds for the keyboard. */}
        {!fault && layout.beds.map((b) => <span key={b.id} ref={hold(b.id)} className="con-model-no" aria-hidden="true">{bedNo(b.label)}</span>)}
        {!fault && zones.map((z) => (
          <button key={z.zone.id} ref={hold(z.zone.id)} type="button" className={`con-model-zone is-${z.mark?.tone ?? "ok"}`} aria-pressed={selectedZone === z.zone.id} onClick={() => props.onSelectZone(z.zone.id)}>
            <b>{place(z.zone.label)}</b>{z.mark && <em>{z.mark.count ? L(`경보 ${z.mark.count}`, z.mark.count === 1 ? "1 alert" : `${z.mark.count} alerts`) : L("값 확인", "Check values")}</em>}
          </button>
        ))}
        {!fault && asks.map(({ zone, device, id }) => (
          <button key={id} ref={hold(id)} type="button" className={`con-model-ask ${device.tone === "attention" ? "" : "is-silent"}`} onClick={() => props.onSelectDevice(zone.id, device.key)}>
            {device.target === "air_temperature_sensor_reset" ? L(`센서 확인 ${device.state}`, `Check sensor ${device.state}`) : `${device.short}: ${device.text}`}
          </button>
        ))}
        {pointed && <PlanCard at={pointed} layout={layout} snapshot={snapshot} connected={connected} cycles={cycles} zones={zones} cameras={[]} />}
        {!ready && !fault && <ModelOpening />}
        {fault && <ModelWait fault={fault} onRetry={() => setAttempt((n) => n + 1)} onLeave={props.onFallback} leave={L("배치도로 보기", "Use the plan")} />}
      </div>
      {!fault && <ModelFoot turned={turned} steer={steer}>{!connected && <b>{L("수신 끊김 (마지막 수신값)", "Disconnected (last received values)")} </b>}{L("설비는 실제보다 크게 그렸습니다", "Equipment is drawn larger than life")}</ModelFoot>}
    </div>
  );
}
