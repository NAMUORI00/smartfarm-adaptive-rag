import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactElement, ReactNode } from "react";
import type { CropCycle, FarmLayout, FarmSelection } from "../../farm-spatial";
import type { Actuator, DashboardSnapshot, Metric } from "../../types";
import type { BriefAnchor } from "../ai-brief";
import type { DeviceProgress } from "../device-progress";
import { iconPath } from "../FarmIcon";
import type { IconName } from "../FarmIcon";
import { bedCrop, bedText, bedTiers, cropName, manualIn, planZones, readingText, readoutFlag, zoneOutline } from "../FarmPlan";
import type { PlanCamera, PlanDevice, PlanPin } from "../FarmPlan";
import { bedNo, L, place, term } from "../i18n";
import { deviceLevel } from "../stage-cues";
import { harvestState } from "./harvest";
import { aisleWalk, CAMERA, CAMERA_WAY, cameraY, cardPlace, clearSpot, fitting, gridOf, labelWidth, neighbour, planGeometry, pressAreas, ROOM_HEAD, ROOM_ROW, roomNames, TILE, walkLanes } from "./plan-geometry";
import type { Box, PlanGeometry, SpatialItem, Target } from "./plan-geometry";
import { onHold } from "./schematic";

/**
 * The house from above, drawn at the size of its box. Grey is normal; colour
 * is kept for a planted tier, a thing to look at and a thing to act on. A
 * running machine is a filled plate, a stopped one an outline, and every
 * symbol carries its name and state in words, so the drawing reads without a
 * key. One tab stop enters the drawing and the arrow keys walk it.
 */
export type PlanLayers = { crops: boolean; devices: boolean; cameras: boolean; route: boolean };

export type HousePlanProps = {
  layout: FarmLayout;
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  selection: FarmSelection | null;
  selectedZone: string | null;
  selectedDevice: string | null;
  cycles?: CropCycle[];
  /** False until the crop records were read: a bed is called empty only after that. */
  cropsRead?: boolean;
  plantScales?: Record<string, number>;
  progress?: Record<string, DeviceProgress>;
  cameras?: PlanCamera[];
  pins?: PlanPin[];
  layers: PlanLayers;
  activePin?: string | null;
  onPin?: (id: string) => void;
  onPinHover?: (id: string | null) => void;
  onSelectBed: (bedId: string) => void;
  onSelectZone: (zoneId: string) => void;
  onSelectDevice: (zoneId: string, deviceKey?: string) => void;
  /** The zone's machines left on manual, listed. */
  onSelectManual?: (zoneId: string) => void;
  onSelectCamera?: (id: string) => void;
};

type Kind = "bed" | "device" | "camera" | "zone" | "pin";
export type Pointed = { kind: "bed" | "device" | "camera"; id: string; box: Box };

const rowsTopDown = [4, 3, 2, 1];
const MOTION: Record<string, string> = { ventilation_fan: "is-spin", root_zone_chiller: "is-chill", heater: "is-heat", irrigation_pump: "is-drop" };

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox((now) => (now && now.w === el.clientWidth && now.h === el.clientHeight ? now : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, box] as const;
}

export function HousePlan(props: HousePlanProps) {
  const [ref, box] = useBox<HTMLDivElement>();
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const [entry, setEntry] = useState<string | null>(null);
  const { layout, snapshot, connected, progress, layers } = props;
  const grid = useMemo(() => gridOf(layout), [layout]);
  const zones = planZones({ layout, snapshot, connected, progress });
  if (!box?.w) return <div ref={ref} className="con-plan" />;
  const g = planGeometry(box.w, box.h, grid.cols, grid.rows);
  return (
    <div ref={ref} className={`con-plan ${connected ? "" : "is-stale"}`}>
      <Drawing {...props} g={g} grid={grid} zones={zones} pointed={pointed} setPointed={setPointed} entry={entry} setEntry={setEntry} root={ref} />
      {pointed && <PlanCard at={pointed} layout={layout} snapshot={snapshot} connected={connected} cycles={props.cycles} cropsRead={props.cropsRead} zones={zones} cameras={layers.cameras ? props.cameras ?? [] : []} />}
    </div>
  );
}

type DrawingProps = HousePlanProps & {
  g: PlanGeometry; grid: ReturnType<typeof gridOf>; zones: ReturnType<typeof planZones>;
  pointed: Pointed | null; setPointed: (p: Pointed | null | ((now: Pointed | null) => Pointed | null)) => void;
  entry: string | null; setEntry: (id: string) => void; root: { current: HTMLDivElement | null };
};

/** The smallest press area for a mouse; a narrow screen has the list of beds in place of this drawing. */
const LEAST = 40;
const boxAt = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h });
/** The press area of one mark. It is worked out only when every mark has its place, so this reads it from the map the finished drawing leaves behind. */
function Area({ of, id }: { of: ReadonlyMap<string, Box>; id: string }) {
  const b = of.get(id);
  return b ? <rect x={b.left} y={b.top} width={b.right - b.left} height={b.bottom - b.top} className="con-plan-hit" /> : null;
}

function Drawing({ g, grid, zones, layout, snapshot, connected, selection, selectedZone, selectedDevice, cycles, cropsRead, plantScales, cameras = [], pins = [], layers, activePin, onPin, onPinHover, onSelectBed, onSelectZone, onSelectDevice, onSelectManual, onSelectCamera, pointed, setPointed, entry, setEntry, root }: DrawingProps) {
  const { house, cellW, cellH, rackW, rackH } = g;
  const items: SpatialItem[] = [];
  const targets: Target[] = [], areas = new Map<string, Box>();
  const col = (c: number) => house.x + c * cellW, row = (r: number) => house.y + r * cellH;
  const rackAt = (id: string) => { const c = grid.cell.get(id)!; return { x: Math.round(col(c.col) + (cellW - rackW) / 2), y: Math.round(row(c.row) + 25) }; };
  const actuator = (key: string) => snapshot?.actuators.find((a) => a.key === key) ?? null;
  const manualOf = (zoneId: string) => {
    const count = onSelectManual ? manualIn(snapshot, zoneId) : 0, text = count ? L(`수동 ${count}대`, `${count} manual`) : "";
    return { count, text, width: count ? Math.ceil(labelWidth(text, 13)) + 20 : 0 };
  };
  const roomWords = roomNames(zones.map((z) => ({ label: z.zone.label, width: g.room.w - 10 - (manualOf(z.zone.id).width || 10) }))), names = new Map(zones.map((z, i) => [z.zone.id, roomWords[i]]));
  const percent = (d: PlanDevice) => deviceLevel(actuator(d.key) ?? ({} as Actuator)).percent ?? 0;
  const served = new Set((pointed?.kind === "device" ? pointed.id : selectedDevice) ? layout.devices.find((d) => d.key === (pointed?.kind === "device" ? pointed.id : selectedDevice))?.affected_bed_ids ?? [] : []);
  const watered = new Set(connected ? zones.flatMap((z) => z.devices.filter((d) => d.target === "irrigation_pump" && d.on).flatMap((d) => layout.devices.find((x) => x.key === d.key)?.affected_bed_ids ?? [])) : []);
  const zoneAt = new Map(layout.beds.map((b) => { const c = grid.cell.get(b.id)!; return [`${c.col}:${c.row}`, b.zone_id] as const; }));
  const topZone = zoneAt.get("0:0");
  // Where a numbered mark may stand for each thing, best place first, and what it must not cover.
  const at = new Map<string, { x: number; y: number }[]>();
  const taken: Box[] = [];

  /** Shared behaviour of everything that can be pressed on the drawing. `box`: what of it is seen. */
  const press = (kind: Kind, id: string, x: number, y: number, box: Box, label: string, fn: () => void) => {
    const key = `${kind}:${id}`;
    items.push({ id: key, x, y });
    targets.push({ id: key, box, gives: kind === "bed" });
    const inspect = (el: SVGGElement) => {
      if (kind === "zone" || kind === "pin" || !root.current) return;
      const r = el.getBoundingClientRect(), b = root.current.getBoundingClientRect();
      setPointed({ kind, id, box: { left: r.left - b.left + root.current.scrollLeft, top: r.top - b.top + root.current.scrollTop, right: r.right - b.left + root.current.scrollLeft, bottom: r.bottom - b.top + root.current.scrollTop } });
    };
    const leave = () => setPointed((now) => (now && now.kind === kind && now.id === id ? null : now));
    return {
      role: "button" as const,
      tabIndex: 0,
      "data-item": key,
      "aria-label": label,
      onClick: fn,
      onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); return; }
        // The card goes first; pressed again, Escape leaves the place as it does elsewhere.
        if (e.key === "Escape") { if (pointed) { e.stopPropagation(); leave(); } return; }
        const next = neighbour(items, { id: key, x, y }, e.key);
        if (next) { e.preventDefault(); root.current?.querySelector<SVGGElement>(`[data-item="${CSS.escape(next.id)}"]`)?.focus(); }
      },
      onMouseEnter: (e: { currentTarget: SVGGElement }) => { inspect(e.currentTarget); if (kind === "pin") onPinHover?.(id); },
      onMouseLeave: () => { leave(); if (kind === "pin") onPinHover?.(null); },
      // The keyboard opens the card; after a press of the mouse the pointer alone does.
      onFocus: (e: { currentTarget: SVGGElement }) => { setEntry(key); if (e.currentTarget.matches(":focus-visible")) inspect(e.currentTarget); },
      onBlur: leave,
    };
  };

  const icon = (name: IconName, x: number, y: number, size: number, className = "con-plan-icon", motion?: string, style?: { animationDuration: string }): ReactElement => (
    <g transform={`translate(${x - size / 2} ${y - size / 2})`} aria-hidden="true">
      <g className={motion} style={style}><path d={iconPath(name)} transform={`scale(${size / 24})`} className={className} /></g>
    </g>
  );
  const motionOf = (d: PlanDevice) => (connected && d.on && d.tone === "on" ? MOTION[d.target ?? ""] : undefined);
  const spin = (d: PlanDevice) => (d.target === "ventilation_fan" ? { animationDuration: `${Math.max(0.7, 3.2 - percent(d) / 40)}s` } : undefined);
  /** The same words for a screen reader, with the zone, for each zone has the same machines; a state from before the line dropped is said to be the last one. */
  const deviceLabel = (zone: FarmLayout["zones"][number], d: PlanDevice, more = "") => `${place(zone.label)} ${d.short}: ${!connected && d.state ? L("마지막 상태 ", "last state ") : ""}${d.text}${more}`;
  const deviceClass = (d: PlanDevice) => `con-pd is-${d.tone} ${d.progress ? `is-${d.progress.state}` : ""} ${selectedDevice === d.key ? "is-selected" : ""} fm-pd fm-pd-${d.target ?? "other"} ${d.on ? "is-on" : ""}`;
  const mark = (d: PlanDevice, x: number, y: number) => d.progress?.state === "differs"
    ? <g className="con-pd-diff" aria-hidden="true"><rect x={x - 9} y={y - 9} width={18} height={18} /><text x={x} y={y + 5} textAnchor="middle">≠</text></g>
    : d.tone === "attention" ? <rect x={x - 5} y={y - 5} width={10} height={10} className="con-pd-lamp" aria-hidden="true" /> : null;

  /** A device on the wall: its plate, its opening as a bar along the foot of the plate, its name and state beside it. */
  const wallDevice = (zone: FarmLayout["zones"][number], d: PlanDevice, x: number, y: number, side: "right" | "left" | "below") => {
    const level = d.state && (d.target === "roof_vent" || d.target === "side_vent" || d.target === "shade_curtain" || d.target === "ventilation_fan") ? percent(d) : null;
    // Under the plate there is room for one word a line: "No response" takes two.
    const lines = side === "below" && labelWidth(d.state, 14) > g.side - 8 ? d.state.split(" ") : [d.state];
    y -= (lines.length - 1) * 14;
    at.set(d.key, [{ x: x + TILE / 2, y: y - TILE / 2 }, { x: x - TILE / 2, y: y - TILE / 2 }]);
    const tx = side === "right" ? x + TILE / 2 + 8 : side === "left" ? x - TILE / 2 - 8 : x;
    const anchor = side === "right" ? "start" : side === "left" ? "end" : "middle";
    const ty = side === "below" ? y + TILE / 2 + 16 : y - 4;
    const box = side === "below" ? boxAt(x - TILE / 2 - 8, y - TILE / 2, TILE + 16, TILE + 38) : boxAt(side === "left" ? x - TILE / 2 - 76 : x - TILE / 2, y - TILE / 2, TILE + 76, TILE);
    return (
      <g key={d.key} className={deviceClass(d)} {...press("device", d.key, x, y, box, deviceLabel(zone, d), () => onSelectDevice(zone.id, d.key))}>
        <Area of={areas} id={`device:${d.key}`} />
        <rect x={x - TILE / 2} y={y - TILE / 2} width={TILE} height={TILE} className="con-pd-plate" />
        {icon(d.icon, x, y - (level !== null ? 2 : 0), 22, "con-plan-icon", motionOf(d), spin(d))}
        {level !== null && <rect x={x - TILE / 2 + 4} y={y + TILE / 2 - 7} width={((TILE - 8) * level) / 100} height={3} className="con-pd-level" aria-hidden="true" />}
        {mark(d, x + TILE / 2 - 2, y - TILE / 2 + 2)}
        <text x={tx} y={ty} textAnchor={anchor} className="con-plan-name" aria-hidden="true">{d.short}</text>
        {lines.map((line, i) => <text key={i} x={tx} y={ty + 17 * (i + 1)} textAnchor={anchor} className="con-plan-value" aria-hidden="true">{line}</text>)}
      </g>
    );
  };

  /* Zone plates, the name, how many alerts stand there and whether its machines are on hold: measured first, for nothing may stand on them. */
  const plates = zones.flatMap(({ zone, tone, mark: note }) => {
    const cell = [...zoneAt].filter(([, z]) => z === zone.id).map(([k]) => k.split(":").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
    if (!cell) return [];
    const count = note?.count ?? null, name = place(zone.label), nameW = Math.ceil(labelWidth(name, 13)) + 16;
    const alarm = note ? count ? L(`경보 ${count}`, count === 1 ? "1 alert" : `${count} alerts`) : L("값 확인", "Check values") : "";
    const alarmW = alarm ? Math.ceil(labelWidth(alarm, 13)) + 14 : 0;
    const hold = onHold(zone.id, snapshot?.alerts ?? []) ? L("조작 보류", "On hold") : "", holdW = hold ? Math.ceil(labelWidth(hold, 13)) + 14 : 0;
    const x = col(cell[0]) + (cellW - rackW) / 2, y = row(cell[1]) + 2, w = nameW + alarmW + holdW;
    at.set(zone.id, [{ x: x + w + 12, y: y + 10.5 }]);
    taken.push(boxAt(x, y, w, 21));
    return [{ zone, tone, note, x, y, w, name, nameW, alarm, alarmW, hold, holdW }];
  });

  const drawn: ReactNode[] = [];
  /* Floors: the area a press selects. */
  for (const { zone, tone } of zones) {
    const cells = new Set([...zoneAt].filter(([, z]) => z === zone.id).map(([k]) => k));
    drawn.push(
      <g key={`floor-${zone.id}`} className={`con-pz is-${tone} ${selectedZone === zone.id ? "is-selected" : ""}`} onClick={() => onSelectZone(zone.id)}>
        {[...cells].map((k) => { const [c, r] = k.split(":").map(Number); return <rect key={k} x={col(c)} y={row(r)} width={cellW} height={cellH} className="con-pz-floor" />; })}
        {selectedZone === zone.id && <path d={zoneOutline(cells, house.x, house.y, cellW, cellH, 4)} className="con-pz-edge" aria-hidden="true" />}
      </g>,
    );
  }
  for (const [k, z] of zoneAt) {
    const [c, r] = k.split(":").map(Number);
    const right = zoneAt.get(`${c + 1}:${r}`), below = zoneAt.get(`${c}:${r + 1}`);
    if (right && right !== z) drawn.push(<line key={`${k}r`} x1={col(c + 1)} y1={row(r)} x2={col(c + 1)} y2={row(r + 1)} className="con-pz-border" />);
    if (below && below !== z) drawn.push(<line key={`${k}b`} x1={col(c)} y1={row(r + 1)} x2={col(c + 1)} y2={row(r + 1)} className="con-pz-border" />);
  }
  /* Walls, drawn double, with a sliding door by the entrance camera. */
  const door = { x: col(0.62) - 20, w: 40 };
  drawn.push(
    <g key="walls" aria-hidden="true">
      <rect x={house.x} y={house.y} width={house.w} height={house.h} className="con-wall" />
      <rect x={house.x - 4} y={house.y - 4} width={house.w + 8} height={house.h + 8} className="con-wall" />
      <rect x={door.x} y={house.y + house.h - 1} width={door.w} height={6} className="con-door-gap" />
      <path d={`M${door.x} ${house.y + house.h - 1}v6M${door.x + door.w} ${house.y + house.h - 1}v6M${door.x + 2} ${house.y + house.h + 1}h${door.w - 14}M${door.x + 12} ${house.y + house.h + 3}h${door.w - 14}`} className="con-door" />
    </g>,
  );

  /* Roof line: the shade curtain as the length of roof it covers. */
  if (layers.devices) for (const { zone, bySlot } of zones) {
    const top = zone.id === topZone;
    const shade = bySlot("top").find((d) => d.target === "shade_curtain");
    if (shade) drawn.push(
      <g key={`${zone.id}-shade`} aria-hidden="true">
        <rect x={house.x} y={top ? house.y - 13 : house.y + house.h + 7} width={house.w} height={6} className="con-shade-track" />
        <rect x={house.x} y={top ? house.y - 13 : house.y + house.h + 7} width={(house.w * percent(shade)) / 100} height={6} className="con-shade" />
      </g>,
    );
  }

  /* Racks. */
  const head = g.detail === "full" ? 30 : 23, lead = g.detail === "full" ? 34 : 7;
  // The whole drawing writes a count one way: as "24 plants" only when the longest name leaves room for it.
  const inFull = (cycles ?? []).every((c) => c.status !== "growing" || labelWidth(`${cropName(c)}, ${c.remaining_count} plants`, 13) <= rackW - lead - 6);
  const cropWords = (c: CropCycle) => {
    const n = c.remaining_count, name = cropName(c), short = name.replace(/^Selected /, "Sel. ");
    return fitting([L(`${name} ${n}포기`, inFull ? `${name}, ${n} plants` : `${name} ×${n}`), L(name, `${short} ×${n}`), name, short, L(`${n}포기`, `${n} plants`)], rackW - lead - 6, 13);
  };
  for (const b of layout.beds) {
    const { x, y } = rackAt(b.id);
    const tiers = bedTiers(cycles, b.id, plantScales);
    const crop = bedCrop(cycles, b.id);
    const growing = (cycles ?? []).filter((c) => c.bed_id === b.id && c.status === "growing");
    const selected = selection?.bedId === b.id;
    const wide = g.detail === "full";
    const tag = layers.crops && g.detail !== "small" ? crop.harvest : null;
    const numW = labelWidth(bedNo(b.label), 14), wet = watered.has(b.id);
    // The bed's number comes first: a tag that would run into it, or into the drop beside it, becomes the plain harvest mark.
    const tagText = tag ? fitting([tag.text, tag.short], rackW - numW - 27 - (wet ? 18 : 0), 13) : "";
    const tagW = tag ? Math.ceil(labelWidth(tagText, 13)) + 12 : 0;
    const step = (rackH - head) / 4;
    // Over the rack's corner, so its number and its harvest stay readable.
    at.set(b.id, [{ x: x + rackW - 14, y: y - 11 }, { x: x + rackW / 2, y: y - 11 }, { x: x + rackW, y: y + rackH / 2 }]);
    const label = `${place(b.label)}: ${bedText(cycles, b.id, cropsRead)}`;
    drawn.push(
      <g key={b.id} data-bed={b.id} aria-pressed={selected} className={`con-pb fm-pb ${crop.planted ? "is-planted" : "is-empty"} ${selected ? "is-selected" : ""} ${served.has(b.id) ? "is-served" : ""}`} {...press("bed", b.id, x + rackW / 2, y + rackH / 2, boxAt(x, y, rackW, rackH), label, () => onSelectBed(b.id))}>
        <rect x={x} y={y} width={rackW} height={rackH} className="con-pb-rack" />
        {layers.crops && rowsTopDown.map((tier, i) => {
          const ty = y + head + i * step;
          const plant = tiers.get(tier);
          const c = growing.find((v) => v.tier === tier);
          const words = c && g.detail !== "small" ? cropWords(c) : "";
          return (
            <g key={tier} aria-hidden="true" className={plant !== undefined ? "is-planted" : undefined}>
              {plant !== undefined && <rect x={x + 1} y={ty} width={rackW - 2} height={step - 1} className="con-pb-bed" />}
              {plant !== undefined && <rect x={x + 1} y={ty} width={(rackW - 2) * Math.max(0.12, Math.min(1, plant))} height={step - 1} className="con-pb-crop" />}
              <line x1={x + 1} x2={x + rackW - 1} y1={ty} y2={ty} className={i === 0 ? "con-pb-head" : "con-pb-shelf"} />
              {wide && <text x={x + 8} y={ty + step / 2 + 4.5} className="con-pb-tier">{L(`${tier}단`, `T${tier}`)}</text>}
              {words && <text x={x + lead} y={ty + step / 2 + 4.5} className="con-pb-words">{words}</text>}
            </g>
          );
        })}
        <text x={x + 7} y={y + head / 2 + 5} className="con-pb-num">{bedNo(b.label)}</text>
        {wet && icon("water", x + 7 + numW + 13, y + head / 2, 14, "con-plan-icon is-water")}
        {tag && tagText && (
          <g aria-hidden="true" className={`con-pb-tag is-${tag.tone}`}>
            <rect x={x + rackW - tagW - 3} y={y + (head - 19) / 2} width={tagW} height={19} />
            <text x={x + rackW - 3 - tagW / 2} y={y + head / 2 + 4.5} textAnchor="middle">{tagText}</text>
          </g>
        )}
        {layers.crops && crop.harvest && !tagText && icon("harvest", x + rackW - 13, y + head / 2, 16, `con-plan-icon is-harvest-${crop.harvest.tone}`)}
        <rect x={x} y={y} width={rackW} height={rackH} className="con-pb-frame" />
      </g>,
    );
  }

  /* Devices where they work. The day's order goes in under them, over the racks. */
  const ground = drawn.length;
  if (layers.devices) for (const { zone, bySlot } of zones) {
    const top = zone.id === topZone;
    const wallRow = top ? 0 : grid.rows - 1;
    const midY = row(wallRow) + cellH / 2 + 6;
    const outY = top ? house.y - 15 - TILE / 2 : house.y + house.h + 15 + TILE / 2;
    const shade = bySlot("top").find((d) => d.target === "shade_curtain"), vent = bySlot("top").find((d) => d.target === "roof_vent");
    // Clear of the cameras at the corners and of the entrance.
    if (shade) drawn.push(wallDevice(zone, shade, col(1) + 10 + TILE / 2, outY, "right"));
    if (vent) drawn.push(wallDevice(zone, vent, house.x + house.w - 14 - TILE / 2, outY, "left"));
    const side = bySlot("bottom").find((d) => d.target === "side_vent");
    if (side) drawn.push(wallDevice(zone, side, house.x - g.side / 2, midY - 10, "below"));
    const fan = bySlot("right")[0];
    if (fan) drawn.push(wallDevice(zone, fan, house.x + house.w + g.side / 2, midY - 10, "below"));

    /* The zone's thermometer hangs in the aisle, with what it reads. */
    const sensor = bySlot("bottom").find((d) => d.target === "air_temperature_sensor_reset");
    if (sensor) {
      const aisle = Math.max(1, top ? 1 : grid.rows - 1);
      const c = top ? 1 : grid.cols - 2;
      const suspect = sensor.tone === "attention";
      const text = suspect ? L(`센서 확인 ${sensor.state}`, `Check ${sensor.state}`) : sensor.state || (snapshot ? sensor.text : sensor.short);
      const w = Math.ceil(labelWidth(text, 14)) + 36, x = col(c) + 7, y = row(aisle) - 3;
      // Its number stands after it, or before it where the next zone's plate leaves no room to press one.
      const after = { x: x + w + 14, y: y + 12.5 }, before = { x: x - 14, y: y + 12.5 }, tight = plates.some((p) => p.y < y + 25 && p.y + 21 > y && p.x > x + w && p.x < x + w + 3 + LEAST);
      at.set(sensor.key, tight ? [before, after] : [after, before]);
      taken.push({ left: x, top: y, right: x + w, bottom: y + 25 });
      drawn.push(
        <g key={sensor.key} className={deviceClass(sensor)} {...press("device", sensor.key, x + w / 2, y + 12, boxAt(x, y, w, 25), deviceLabel(zone, sensor, sensor.state ? `, ${sensor.state}` : ""), () => onSelectDevice(zone.id, sensor.key))}>
          <Area of={areas} id={`device:${sensor.key}`} />
          <rect x={x} y={y} width={w} height={25} className="con-pd-plate" />
          {icon("temperature", x + 14, y + 12.5, 17)}
          <text x={x + 26} y={y + 17} className="con-plan-value" aria-hidden="true">{text}</text>
        </g>,
      );
    }

    /* The plant room: a short list, a line to the house, and the tank it draws from. */
    const machines = bySlot("machinery");
    // Machines left on manual are nobody's schedule: how many there are stands at the head of the room, and opens their list.
    const { count: manual, text: manualText, width: manualW } = manualOf(zone.id);
    const room = names.get(zone.id)!;
    const index = layout.zones.findIndex((z) => z.id === zone.id);
    const rx = g.rooms === "right" ? house.x + house.w + g.side : house.x + index * (g.room.w + 16);
    const ry = g.rooms === "right" ? (top ? house.y - 4 : house.y + house.h + 4 - g.room.h) : house.y + house.h + 74;
    if (machines.length) {
      const running = connected && machines.some((d) => d.on && d.tone === "on");
      if (g.rooms === "right") {
        const dy = ry + 15;
        drawn.push(<g key={`${zone.id}-duct`} aria-hidden="true"><path d={`M${house.x + house.w + 4} ${dy - 4}H${rx}M${house.x + house.w + 4} ${dy + 4}H${rx}`} className="con-duct" />{running && <path d={`M${rx} ${dy}H${house.x + house.w + 4}`} className="con-duct-flow" />}</g>);
      }
      drawn.push(
        <g key={`${zone.id}-room`}>
          <rect x={rx} y={ry} width={g.room.w} height={g.room.h} className="con-room" />
          <g className="con-room-head fm-room" {...press("zone", `room-${zone.id}`, rx + g.room.w / 2, ry + 14, boxAt(rx, ry, g.room.w - manualW, ROOM_HEAD), L(`${room.said}: 설비 목록 열기`, `${room.said}: open its equipment`), () => onSelectDevice(zone.id))}>
            <Area of={areas} id={`zone:room-${zone.id}`} />
            <text x={rx + 10} y={ry + 20} aria-hidden="true">{room.shown}</text>
          </g>
          {manual > 0 && (
            <g className="con-room-head is-manual" {...press("zone", `manual-${zone.id}`, rx + g.room.w - manualW / 2, ry + 14, boxAt(rx + g.room.w - manualW, ry, manualW, ROOM_HEAD), L(`${zone.label} ${manualText} 모아 보기`, `${place(zone.label)}: ${manualText}, list them`), () => onSelectManual?.(zone.id))}>
              <Area of={areas} id={`zone:manual-${zone.id}`} />
              <text x={rx + g.room.w - 12} y={ry + 20} textAnchor="end" aria-hidden="true">{manualText}</text>
            </g>
          )}
          {machines.map((d, i) => {
            const y = ry + ROOM_HEAD + i * ROOM_ROW;
            // A long state goes under the name instead of over it.
            const shortW = labelWidth(d.short, 13), stateW = labelWidth(d.state, 14), two = 48 + shortW + 10 + stateW + 12 > g.room.w;
            // A mark stands after the name, and on the plate's corner where the state leaves no room.
            at.set(d.key, [{ x: rx + 48 + shortW + 18, y: y + (two ? 12.5 : ROOM_ROW / 2) }, { x: rx + 38, y: y + 6 }]);
            taken.push(two ? { left: rx + 48, top: y + 23, right: rx + 48 + stateW, bottom: y + ROOM_ROW } : { left: rx + g.room.w - 12 - stateW, top: y, right: rx + g.room.w - 12, bottom: y + ROOM_ROW });
            return (
              <g key={d.key} className={`${deviceClass(d)} is-row`} {...press("device", d.key, rx + g.room.w / 2, y + ROOM_ROW / 2, boxAt(rx + 1, y, g.room.w - 2, ROOM_ROW), deviceLabel(zone, d), () => onSelectDevice(zone.id, d.key))}>
                <Area of={areas} id={`device:${d.key}`} />
                <line x1={rx + 1} x2={rx + g.room.w - 1} y1={y} y2={y} className="con-room-line" aria-hidden="true" />
                <rect x={rx + 8} y={y + 5} width={30} height={30} className="con-pd-plate" />
                {icon(d.icon, rx + 23, y + 20, 19, "con-plan-icon", motionOf(d))}
                {mark(d, rx + 36, y + 7)}
                <text x={rx + 48} y={y + (two ? 17 : 25)} className="con-plan-name" aria-hidden="true">{d.short}</text>
                <text x={two ? rx + 48 : rx + g.room.w - 12} y={y + (two ? 34 : 25)} textAnchor={two ? "start" : "end"} className="con-plan-value" aria-hidden="true">{d.state}</text>
              </g>
            );
          })}
          {g.room.tank && <Tank metric={snapshot?.metrics.find((m) => /tank/.test(m.key) && m.zoneId === zone.id) ?? null} x={rx} y={ry + ROOM_HEAD + ROOM_ROW * 3} w={g.room.w} />}
        </g>,
      );
    }
  }

  /* Cameras: a plate and the way it looks; the field of view opens only while it is pointed at. */
  if (layers.cameras) for (const c of cameras) {
    const y = cameraY(c.row, g), half = CAMERA;
    // One outside the walls stays near them however wide the house is drawn, and one in the aisle clears the zone's plate.
    const wall = house.x + house.w, near = Math.round(c.col < grid.cols ? Math.max(house.x - 16, col(c.col)) : Math.max(wall + 8, Math.min(wall + 22, col(c.col)))), plate = plates.find((p) => near + 19 > p.x && near - 19 < p.x + p.w && y + half > p.y && y - half < p.y + 21);
    const x = plate ? Math.round(plate.x + plate.w + 19) : near;
    const open = pointed?.kind === "camera" && pointed.id === c.id;
    // The arrow stands clear of the plate's corner when the camera looks aslant.
    const turn = (c.angle * Math.PI) / 180, out = half / Math.max(Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn)));
    // Beside the camera, toward the house where it hangs on the left wall's line.
    at.set(c.id, c.col <= 0 ? [{ x: x - 28, y }, { x: x + 30, y }] : [{ x: x + 30, y }, { x: x - 28, y }]);
    const box = boxAt(x - half, y - half, half * 2, half * 2);
    taken.push(box);
    drawn.push(
      <g key={c.id} className={`con-pcam fm-pcam is-${c.tone ?? "ok"}`} {...press("camera", c.id, x, y, box, c.note ? `${c.label}: ${c.note}` : c.label, () => onSelectCamera?.(c.id))}>
        {open && <path d="M0 0 L118 -46 A126 126 0 0 1 118 46 Z" transform={`translate(${x} ${y}) rotate(${c.angle})`} className="con-pcam-fov" aria-hidden="true" />}
        <Area of={areas} id={`camera:${c.id}`} />
        <path d={`M${out} -5L${out + CAMERA_WAY} 0L${out} 5Z`} transform={`translate(${x} ${y}) rotate(${c.angle})`} className="con-pcam-way" aria-hidden="true" />
        <rect x={box.left} y={box.top} width={half * 2} height={half * 2} className="con-pcam-plate" />
        {icon("camera", x, y, 15)}
        {c.tone === "attention" && <rect x={x + 8} y={y - 15} width={8} height={8} className="con-pd-lamp" aria-hidden="true" />}
        {c.tone === "held" && <rect x={x + 8.5} y={y - 14.5} width={7} height={7} className="con-pcam-held" aria-hidden="true" />}
        {c.tone === "off" && <path d={`M${box.left} ${box.bottom}L${box.right} ${box.top}`} className="con-pcam-cut" aria-hidden="true" />}
        {c.tone === "unread" && <g className="con-pcam-unread" aria-hidden="true"><rect x={x + 4} y={y - 21} width={15} height={17} /><text x={x + 11.5} y={y - 8} textAnchor="middle">?</text></g>}
      </g>,
    );
  }

  for (const { zone, tone, note, x, y, w, name, nameW, alarm, alarmW, hold, holdW } of plates) drawn.push(
    <g key={`plate-${zone.id}`} className={`con-pz-plate is-${tone}`} {...press("zone", zone.id, x + nameW / 2, y + 11, boxAt(x, y, w, 21), `${[name, alarm, hold].filter(Boolean).join(", ")}${note ? `: ${note.text}` : ""}`, () => onSelectZone(zone.id))}>
      <Area of={areas} id={`zone:${zone.id}`} />
      <rect x={x} y={y} width={nameW} height={21} className="con-pz-name" />
      <text x={x + 8} y={y + 15.5} aria-hidden="true">{name}</text>
      {note && <><rect x={x + nameW} y={y} width={alarmW} height={21} className={`con-pz-alarm is-${note.tone}`} /><text x={x + nameW + alarmW / 2} y={y + 15.5} textAnchor="middle" className={`con-pz-alarm-text is-${note.tone}`} aria-hidden="true">{alarm}</text></>}
      {hold && <><rect x={x + nameW + alarmW} y={y + 0.5} width={holdW} height={20} className="con-pz-hold" /><text x={x + nameW + alarmW + holdW / 2} y={y + 15.5} textAnchor="middle" className="con-pz-hold-text" aria-hidden="true">{hold}</text></>}
    </g>,
  );

  /* The day's order: the stops joined, then each numbered where it stands. */
  const offers = (a: BriefAnchor) => at.get(a.kind === "device" ? a.deviceKey : a.kind === "bed" ? a.bedId : a.kind === "camera" ? a.cameraId : a.zoneId);
  const stops = pins.flatMap((pin) => {
    const spots = offers(pin.anchor);
    if (!spots) return [];
    // Two marks for one place stand side by side, and none covers a name, a sensor or a camera: it moves along to the nearest free spot.
    const aside = Array.from({ length: 24 }, (_, i) => ({ x: spots[0].x + (i % 2 ? 12 : -12) * (1 + Math.floor(i / 2)), y: spots[0].y }));
    const q = clearSpot([...spots, ...aside], taken);
    taken.push({ left: q.x - 11, top: q.y - 11, right: q.x + 11, bottom: q.y + 11 });
    return [{ pin, ...q }];
  });
  // The line joins what is walked, in the order the stops come in; a number is the job's own and says nothing of that order.
  const walk = stops.filter((s) => s.pin.stop);
  if (layers.route && walk.length > 1) drawn.splice(ground, 0, <polyline key="route" points={aisleWalk(walk, walkLanes(g)).map((s) => `${s.x},${s.y}`).join(" ")} className="con-route" aria-hidden="true" />);
  for (const { pin, x, y } of stops) drawn.push(
    <g key={`pin-${pin.id}`} className={`con-pin is-${pin.tone} ${activePin === pin.id ? "is-active" : ""}`} {...press("pin", pin.id, x, y, boxAt(x - 11, y - 11, 22, 22), L(`${pin.rank}번 할 일: ${pin.label}`, `Job ${pin.rank}: ${pin.label}`), () => onPin?.(pin.id))}>
      <title>{pin.label}</title>
      <Area of={areas} id={`pin:${pin.id}`} />
      <rect x={x - 10} y={y - 10} width={20} height={20} className="con-pin-plate" />
      <text x={x} y={y + 5} textAnchor="middle" aria-hidden="true">{pin.rank}</text>
    </g>,
  );

  // Now that every mark has its place, each gets the room around it to be pressed by. A camera stands between its number and a corner of the house.
  const turn = (t: Target) => ["camera", "pin", "zone"].findIndex((k) => t.id.startsWith(`${k}:`)) >>> 0;
  for (const [id, b] of pressAreas([...targets].sort((a, b) => turn(a) - turn(b)), LEAST, g)) areas.set(id, b);
  // One tab stop: the last item visited, or the most pressing one.
  const first = entry && items.some((i) => i.id === entry) ? entry : stops[0] ? `pin:${stops[0].pin.id}` : items[0]?.id;
  return (
    <svg width={g.w} height={g.h} role="group" aria-label={L("농장 배치도. 화살표 키로 옮겨 다닙니다", "Farm plan. Move with the arrow keys")} ref={(el) => { el?.querySelectorAll<SVGGElement>("[data-item]").forEach((n) => n.setAttribute("tabindex", n.dataset.item === first ? "0" : "-1")); }}>
      <defs>
        <pattern id="con-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="con-hatch-bg" /><rect width="2.4" height="6" className="con-hatch-line" /></pattern>
      </defs>
      {drawn}
    </svg>
  );
}

/** The nutrient tank as its own level gauge. */
function Tank({ metric, x, y, w }: { metric: Metric | null; x: number; y: number; w: number }) {
  if (!metric) return null;
  const v = Math.max(0, Math.min(100, Number(metric.value)));
  if (!Number.isFinite(v)) return null;
  return (
    <g className="con-tank" role="img" aria-label={`${term(metric.label)} ${readingText(metric)}`}>
      <line x1={x + 1} x2={x + w - 1} y1={y} y2={y} className="con-room-line" />
      <text x={x + 10} y={y + 20} className="con-plan-name">{L("양액 탱크", "Tank")}</text>
      <rect x={x + 72} y={y + 11} width={w - 72 - 50} height={8} className="con-tank-track" />
      <rect x={x + 72} y={y + 11} width={((w - 72 - 50) * v) / 100} height={8} className="con-tank-level" />
      <text x={x + w - 12} y={y + 20} textAnchor="end" className="con-plan-value">{Math.round(v)}%</text>
    </g>
  );
}

const CARD_W = 280;
/** The part of the drawing that is on screen, in the drawing's own measure: the box may scroll, and so may the page around it. */
function seenPart(root: HTMLElement): Box {
  const own = root.getBoundingClientRect(), page = root.closest(".con-overview")?.getBoundingClientRect();
  const top = Math.max(own.top, page?.top ?? 0, 0), bottom = Math.min(own.bottom, page?.bottom ?? Infinity, window.innerHeight);
  return { left: root.scrollLeft, right: root.scrollLeft + root.clientWidth, top: top - own.top + root.scrollTop, bottom: bottom - own.top + root.scrollTop };
}
/** What is pointed at, said in full beside it. It only reads; pressing the thing opens it. */
export function PlanCard({ at, layout, snapshot, connected = true, cycles, cropsRead = true, zones, cameras }: { at: Pointed; layout: FarmLayout; snapshot: DashboardSnapshot | null; connected?: boolean; cycles?: CropCycle[]; cropsRead?: boolean; zones: ReturnType<typeof planZones>; cameras: PlanCamera[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ left: number; top: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current, root = el?.parentElement;
    if (!el || !root) return;
    // Under half the drawing, so that one side of the thing always has room for it.
    const width = Math.min(CARD_W, Math.floor(root.clientWidth / 2) - 14);
    el.style.width = `${width}px`;
    setSpot({ width, ...cardPlace(at.box, { w: width, h: el.offsetHeight }, seenPart(root)) });
  }, [at]);
  let body: ReactElement | null = null;
  if (at.kind === "bed") {
    const bed = layout.beds.find((b) => b.id === at.id);
    if (!bed) return null;
    const zone = layout.zones.find((z) => z.id === bed.zone_id);
    const growing = (cycles ?? []).filter((c) => c.bed_id === bed.id && c.status === "growing");
    const readings = ["air_temperature_c", "relative_humidity_pct", "root_zone_temperature_c", "substrate_moisture_pct"].map((key) => snapshot?.metrics.find((m) => m.key === key && m.zoneId === bed.zone_id)).filter((m): m is Metric => !!m);
    body = (
      <>
        <header><strong>{place(bed.label)}</strong><span>{zone ? place(zone.label) : ""}</span></header>
        <table>
          <tbody>
            {rowsTopDown.map((tier) => {
              const c = growing.find((v) => v.tier === tier);
              return (
                <tr key={tier} className={c ? "is-planted" : undefined}>
                  <th scope="row">{L(`${tier}단`, `Tier ${tier}`)}</th>
                  <td>{c ? L(`${cropName(c)} ${c.remaining_count}포기`, `${cropName(c)}, ${c.remaining_count} plants`) : cropsRead ? L("비어 있음", "Empty") : L("기록 받지 못함", "No record yet")}</td>
                  <td>{c && c.planned_harvest_from ? harvestState(c).text : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {readings.length > 0 && (
          <dl>
            {readings.map((m) => { const flag = readoutFlag(m); return <div key={m.key} className={flag ? `is-${flag.tone}` : undefined}><dt>{term(m.label)}</dt><dd>{flag?.suspect ? L(`센서 확인 (수신 ${readingText(m)})`, `Check sensor (reads ${readingText(m)})`) : readingText(m)}</dd></div>; })}
          </dl>
        )}
        {readings.length > 0 && zone && <small>{connected ? L(`${zone.label} 공용 센서 값`, `Readings shared by ${place(zone.label)}`) : L(`${zone.label} 공용 센서의 마지막 값`, `Last readings shared by ${place(zone.label)}`)}</small>}
      </>
    );
  } else if (at.kind === "device") {
    const z = zones.find((v) => v.devices.some((d) => d.key === at.id));
    const d = z?.devices.find((v) => v.key === at.id);
    if (!z || !d) return null;
    const reach = (layout.devices.find((v) => v.key === d.key)?.affected_bed_ids ?? []).map((id) => layout.beds.find((b) => b.id === id)?.label).filter((v): v is string => !!v);
    const sensor = d.target === "air_temperature_sensor_reset";
    body = (
      <>
        <header><strong>{d.short}</strong><span>{place(z.zone.label)}</span></header>
        <p className={`con-plan-card-state is-${d.tone}`}><span className={`con-lamp is-${d.tone === "attention" ? "attention" : d.on ? "run" : "off"}`} aria-hidden="true" />{d.text}{sensor && d.state ? `, ${d.state}` : ""}</p>
        {!connected && snapshot && <p>{L("수신이 끊기기 전 상태입니다", "From before the line dropped")}</p>}
        {!sensor && reach.length > 0 && <p>{L(`베드 ${reach.length}개에 닿음: ${bedRange(reach)}`, `Reaches ${reach.length} ${reach.length === 1 ? "bed" : "beds"}: ${bedRange(reach)}`)}</p>}
        <small>{sensor ? L("누르면 센서 점검 기록을 엽니다", "Press for the sensor's checks") : L("누르면 상태와 조절을 엽니다", "Press for its state and controls")}</small>
      </>
    );
  } else {
    const c = cameras.find((v) => v.id === at.id);
    if (!c) return null;
    body = (<><header><strong>{c.label}</strong></header>{c.note && <p>{c.note}</p>}<small>{L("누르면 카메라 화면을 엽니다", "Press for the camera screen")}</small></>);
  }
  return <div className="con-plan-card" ref={ref} style={{ width: CARD_W, ...(spot ?? { left: 0, top: 0, visibility: "hidden" }) }} aria-hidden="true">{body}</div>;
}

/** "1~9번", or a list when the beds do not run in a row. */
export function bedRange(labels: string[]): string {
  const n = labels.map((l) => Number(l.match(/\d+/)?.[0])).filter(Number.isFinite).sort((a, b) => a - b);
  if (!n.length) return "";
  const runs: [number, number][] = [];
  for (const v of n) { const last = runs[runs.length - 1]; if (last && v === last[1] + 1) last[1] = v; else runs.push([v, v]); }
  const text = runs.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}~${b}`)).join(", ");
  return L(`${text}번`, text.replace(/~/g, " to "));
}
