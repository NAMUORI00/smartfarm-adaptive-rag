import { useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent, ReactElement } from "react";
import type { CropCycle, FarmLayout, FarmSelection } from "../farm-spatial";
import { daysUntil } from "./suggestions";
import type { Actuator, DashboardSnapshot, Metric } from "../types";
import { iconPath } from "./FarmIcon";
import type { IconName } from "./FarmIcon";
import { deviceIcon, deviceLevel, deviceShortLabel } from "./stage-cues";
import { progressText } from "./device-progress";
import type { DeviceProgress } from "./device-progress";
import { shortAlertTitle } from "./todo-engine";
import { latestObservedAt, observationProblem } from "./workspace-state";
import { L, place, term } from "./i18n";
import type { BriefAnchor, BriefTone } from "./ai-brief";
import { readingValue } from "./SensorReadings";
import { shortStamp } from "./time-format";

type Tone = "ok" | "attention" | "danger";
type ChipTone = "on" | "off" | "attention";

export type PlanProps = {
  layout: FarmLayout;
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  selection: FarmSelection | null;
  selectedZone: string | null;
  selectedDevice: string | null;
  cycles?: CropCycle[];
  /** Plant scale per crop cycle, as the 3D model draws it (growth-display.ts). */
  plantScales?: Record<string, number>;
  onSelectBed: (bedId: string) => void;
  onSelectZone: (zoneId: string) => void;
  /** A zone's whole equipment list, or one device by its actuator key. */
  onSelectDevice: (zoneId: string, deviceKey?: string) => void;
  /** Devices still applying a change, or staying away from it (device-progress.ts). */
  progress?: Record<string, DeviceProgress>;
  /** Print the zones' readings above the plan (left off where the page shows them elsewhere). */
  readouts?: boolean;
};

export type PlanDevice = {
  key: string; target: string | null; short: string; text: string; icon: IconName; tone: ChipTone; slot: "top" | "bottom" | "right" | "machinery"; on: boolean; progress: DeviceProgress | null;
  /** What a control screen prints beside the symbol: the opening, run or stop, or the sensor's reading. */
  state: string;
};


// Where a device sits on the zone: vents and the curtain on the roof line,
// the side vent and the sensor along the lower edge, the fan on the end wall,
// machines (chiller, heater, pump) in their own block beside the zone.
function slotFor(target: string | null | undefined): PlanDevice["slot"] {
  switch (target) {
    case "roof_vent":
    case "shade_curtain": return "top";
    case "side_vent":
    case "air_temperature_sensor_reset": return "bottom";
    case "ventilation_fan": return "right";
    default: return "machinery";
  }
}
const slotOrder: Record<PlanDevice["slot"], string[]> = {
  top: ["roof_vent", "shade_curtain"],
  bottom: ["side_vent", "air_temperature_sensor_reset"],
  right: ["ventilation_fan"],
  machinery: ["root_zone_chiller", "heater", "irrigation_pump"],
};

/** A reading with its unit as a control screen prints it: "65.0°C", "72%", "2.05 dS/m". */
export function readingText(m: Metric): string {
  const value = readingValue(m).text;
  return /^(°C|%)$/.test(m.unit) ? `${value}${m.unit}` : `${value} ${m.unit}`;
}

function planDevice(d: Actuator, sensorSuspect: boolean, progress: DeviceProgress | null, airReading: Metric | null): PlanDevice {
  const level = deviceLevel(d);
  const fault = d.health === "fault" || d.health === "offline";
  const sensor = d.target === "air_temperature_sensor_reset";
  const text = sensor ? (sensorSuspect ? L("확인 필요", "needs check") : L("정상", "Normal")) : fault ? (d.health === "offline" ? L("응답 없음", "No response") : L("점검 필요", "needs service")) : term(level.text);
  const state = sensor
    ? (airReading ? readingText(airReading) : "")
    : fault ? (d.health === "offline" ? L("응답 없음", "No reply") : L("점검", "Check"))
    : level.percent !== null ? `${level.percent}%`
    : level.text === L("보고 없음", "No report") ? "" : level.on ? L("가동", "On") : L("정지", "Off");
  return {
    state,
    key: d.key,
    target: d.target ?? null,
    short: term(deviceShortLabel(d.target, d.label)),
    text: progress ? `${text}, ${progressText(progress)}` : text,
    icon: deviceIcon(d.target),
    // A lasting difference between request and output is something to check, like a fault.
    tone: fault || (sensor && sensorSuspect) || progress?.state === "differs" ? "attention" : level.on && !sensor ? "on" : "off",
    slot: slotFor(d.target),
    on: level.on && !sensor && !fault,
    progress,
  };
}

/** What each zone shows on the plan: tone, one mark, its devices. Shared by the SVG plan and the phone list. */
export function planZones({ layout, snapshot, connected, progress }: Pick<PlanProps, "layout" | "snapshot" | "connected" | "progress">) {
  const alerts = (snapshot?.alerts ?? []).filter((a) => a.status !== "resolved");
  return layout.zones.map((zone) => {
    const beds = layout.beds.filter((b) => b.zone_id === zone.id);
    const zoneAlerts = alerts.filter((a) => !a.zoneId || a.zoneId === zone.id);
    const metrics = snapshot?.metrics.filter((m) => !m.zoneId || m.zoneId === zone.id) ?? [];
    const actuators = (snapshot?.actuators ?? []).filter((d) => d.zoneId === zone.id);
    const sensorSuspect = zoneAlerts.some((a) => a.kind === "sensor_health") || metrics.some((m) => m.key === "air_temperature_c" && !!m.quality && m.quality !== "good");
    const air = metrics.find((m) => m.key === "air_temperature_c" && m.zoneId === zone.id) ?? null;
    const devices = actuators.map((d) => planDevice(d, sensorSuspect, progress?.[d.key] ?? null, air));
    const bySlot = (slot: PlanDevice["slot"]) => devices.filter((d) => d.slot === slot).sort((a, b) => slotOrder[slot].indexOf(a.target ?? "") - slotOrder[slot].indexOf(b.target ?? ""));
    const faults = devices.filter((d) => d.tone === "attention").length;
    const tone: Tone = !connected ? "attention" : zoneAlerts.some((a) => a.severity === "critical") ? "danger" : zoneAlerts.length || faults || observationProblem(metrics) ? "attention" : "ok";
    const first = [...zoneAlerts].sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical"))[0];
    const mark = first
      ? { text: L(`${shortAlertTitle(first.title)} ${zoneAlerts.length}건`, `${term(shortAlertTitle(first.title))} (${zoneAlerts.length})`), tone: (first.severity === "critical" ? "danger" : "attention") as Tone }
      : connected && observationProblem(metrics)
        ? { text: L("값 확인", "Check values"), tone: "attention" as Tone }
        : null;
    return { zone, beds, tone, mark, devices, bySlot, faults };
  });
}

const bedNumber = (label: string) => label.replace(/\s*베드$/, "");
/** The bed number as shown ("4번" in Korean, "4" in English). */
const bedNumberText = (label: string) => place(bedNumber(label));
/** bedCrop keeps Korean values; these are its display forms. */
const harvestText = (h: string) => (h === "수확 지남" ? L("지남", "Late") : h === "오늘 수확" ? L("오늘", "Today") : h);
const harvestAria = (h: string) => (h === "수확 지남" ? L(h, "harvest past due") : h === "오늘 수확" ? L(h, "harvest due today") : L(h, `harvest ${h}`));

/**
 * The tiers of a bed that carry a crop, lowest first, each with the size its
 * plants are drawn at (1 when nothing sets it). Tier 4 alone shows in the
 * fourth slot, not the first.
 */
export function bedTiers(cycles: CropCycle[] | undefined, bedId: string, scales?: Record<string, number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const c of cycles ?? []) if (c.bed_id === bedId && c.status === "growing") out.set(c.tier, scales?.[c.id] ?? 1);
  return out;
}

/** What a bed carries, for the plan: planted or empty, and the nearest harvest within a week. */
export function bedCrop(cycles: CropCycle[] | undefined, bedId: string, now = Date.now()): { planted: number; harvest: string | null } {
  const growing = (cycles ?? []).filter((c) => c.bed_id === bedId && c.status === "growing");
  const days = growing.map((c) => daysUntil(c.planned_harvest_from, now)).filter((d): d is number => d !== null && d <= 7);
  const soonest = days.length ? Math.min(...days) : null;
  return { planted: growing.length, harvest: soonest === null ? null : soonest < 0 ? "수확 지남" : soonest === 0 ? "오늘 수확" : `D-${soonest}` };
}

/** The readings a greenhouse controller keeps on its first screen, one column each, in this order. */
const READOUT_KEYS = ["air_temperature_c", "relative_humidity_pct", "root_zone_temperature_c", "substrate_moisture_pct", "supply_ec_ds_m", "supply_ph", "co2_ppm"];
/** On a phone only the first three columns are kept. */
const READOUT_PHONE = 3;

/** Why a reading is marked: the sensor itself is in doubt, or the value is outside its range. */
export function readoutFlag(m: Metric): { tone: "attention" | "danger"; text: string; suspect?: boolean } | null {
  if (m.quality && m.quality !== "good") return { tone: "attention", text: L("센서 확인", "Check sensor"), suspect: true };
  if (m.status === "critical") return { tone: "danger", text: L("기준 밖", "Out of range") };
  if (m.status === "warning") return { tone: "attention", text: L("기준 밖", "Out of range") };
  return null;
}

/** The outside conditions the controller reads (wind, rain, sunlight), said once for the house. */
function outsideLine(metrics: Metric[]): string {
  const first = (key: string) => metrics.find((m) => m.key === key);
  const parts: string[] = [];
  const wind = first("outside_wind_speed_m_s");
  if (wind) parts.push(L(`외부 풍속 ${readingText(wind)}`, `Wind ${readingText(wind)}`));
  const rain = first("rain_detected");
  if (rain) parts.push(Number(rain.value) > 0 ? L("강우 감지", "Rain") : L("강우 없음", "No rain"));
  const sun = first("solar_w_m2");
  if (sun) parts.push(L(`일사량 ${readingText(sun)}`, `Solar ${readingText(sun)}`));
  return parts.join(", ");
}

/**
 * The zones' current readings as a controller prints them: one row per zone,
 * fixed columns, units in the head, a reading in doubt marked where it stands.
 * Tapping a zone name opens that zone.
 */
export function PlanReadouts({ layout, snapshot, connected, selectedZone, onSelectZone, phone = false }: Pick<PlanProps, "layout" | "snapshot" | "connected" | "selectedZone" | "onSelectZone"> & { phone?: boolean }) {
  const metrics = snapshot?.metrics ?? [];
  if (!metrics.length) return null;
  const keys = READOUT_KEYS.filter((key) => metrics.some((m) => m.key === key)).slice(0, phone ? READOUT_PHONE : undefined);
  const head = (key: string) => metrics.find((m) => m.key === key)!;
  const at = latestObservedAt(metrics);
  const outside = outsideLine(metrics);
  return (
    <section className={`fm-readouts ${connected ? "" : "is-stale"} ${phone ? "is-phone" : ""}`} aria-label={L("구역 계측값", "Zone readings")}>
      <table>
        <caption>
          <span>{L("구역 계측", "Zone readings")}</span>
          <span className="fm-readouts-meta">
            {connected ? L(`${shortStamp(at)} 기준`, `As of ${shortStamp(at)}`) : L(`수신 끊김, ${shortStamp(at)} 값`, `Disconnected, values from ${shortStamp(at)}`)}
            {!phone && outside ? `, ${outside}` : ""}
          </span>
        </caption>
        <thead>
          <tr>
            <th scope="col">{L("구역", "Zone")}</th>
            {keys.map((key) => (
              <th scope="col" key={key}>
                {term(head(key).label)}
                <small>{head(key).unit}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {layout.zones.map((zone) => (
            <tr key={zone.id} className={selectedZone === zone.id ? "is-selected" : undefined}>
              <th scope="row">
                <button type="button" onClick={() => onSelectZone(zone.id)} aria-label={L(`${zone.label} 보기`, `View ${place(zone.label)}`)}>{place(zone.label)}</button>
              </th>
              {keys.map((key) => {
                const m = metrics.find((x) => x.key === key && x.zoneId === zone.id);
                if (!m) return <td key={key} className="is-none">{L("없음", "none")}</td>;
                const flag = readoutFlag(m);
                return (
                  <td key={key} className={flag ? `is-${flag.tone} ${flag.suspect ? "is-suspect" : ""}` : undefined} title={flag ? `${term(m.label)} ${readingText(m)}: ${flag.text}` : undefined}>
                    {/* A sensor in doubt: the check comes first and the number is only what was received. */}
                    {flag?.suspect ? <><em>{flag.text}</em><span className="fm-readouts-raw">{L(`수신 ${readingValue(m).text}`, `got ${readingValue(m).text}`)}</span></> : <>{readingValue(m).text}{flag && <em>{flag.text}</em>}</>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * The inside line of a zone's floor, a few units in from its edge, so two
 * zones' lines never lie on each other. Convex corners pull in, concave ones
 * reach out, and straight runs join cell to cell.
 */
export function zoneOutline(cells: Set<string>, x0: number, y0: number, w: number, h: number, inset: number): string {
  const has = (c: number, r: number) => cells.has(`${c}:${r}`);
  const out: string[] = [];
  for (const key of cells) {
    const [c, r] = key.split(":").map(Number);
    const left = x0 + c * w, right = left + w, top = y0 + r * h, bottom = top + h;
    const end = (side: boolean, diagonal: boolean, edge: number, sign: number) => (!side ? edge + sign * inset : diagonal ? edge - sign * inset : edge);
    if (!has(c, r - 1)) out.push(`M${end(has(c - 1, r), has(c - 1, r - 1), left, 1)} ${top + inset}H${end(has(c + 1, r), has(c + 1, r - 1), right, -1)}`);
    if (!has(c, r + 1)) out.push(`M${end(has(c - 1, r), has(c - 1, r + 1), left, 1)} ${bottom - inset}H${end(has(c + 1, r), has(c + 1, r + 1), right, -1)}`);
    if (!has(c - 1, r)) out.push(`M${left + inset} ${end(has(c, r - 1), has(c - 1, r - 1), top, 1)}V${end(has(c, r + 1), has(c - 1, r + 1), bottom, -1)}`);
    if (!has(c + 1, r)) out.push(`M${right - inset} ${end(has(c, r - 1), has(c + 1, r - 1), top, 1)}V${end(has(c, r + 1), has(c + 1, r + 1), bottom, -1)}`);
  }
  return out.join("");
}

/**
 * The first screen: the greenhouse drawn from above, so it reads without the
 * words. The two zones are shaded floor areas in their real interlocking
 * shape; each bed is a tray with one leaf per planted tier; every device is a
 * pictogram where it works — vents and the shade band on the roof side, the
 * fan on the end wall (turning when it runs), the side vent on the side wall,
 * the thermometer in the aisle, and chiller, heater and pump in the machine
 * room, each with its own pipe into the zone that flows while it runs. Colour
 * carries the state: green running, amber check, red urgent; a change still
 * being applied runs a dashed ring round its device. When readings stop,
 * nothing moves. Pointing at a device marks the beds it serves. Names and
 * values are in each item's tooltip and label, and in the panel that opens on tap.
 */
export type PlanCamera = { id: string; label: string; zoneId: string; col: number; row: number; angle: number; tone?: "ok" | "attention"; /** What the AI last read there, for the card that opens on pointing. */ note?: string };
/** A numbered AI brief item pinned to the place it concerns. */
export type PlanPin = { id: string; rank: number; tone: BriefTone; anchor: BriefAnchor; label: string };
type PinProps = { pins?: PlanPin[]; activePin?: string | null; onPin?: (id: string) => void; onPinHover?: (id: string | null) => void; /** Join the pins in order: today's walking route. */ route?: boolean };

const GX = 64, GY = 78, CELL_W = 118, CELL_H = 132;
const TRAY_W = 94, TRAY_H = 72;
const MACHINE_W = 150;
/** The machine room is tall enough for one pipe per machine under the machines. */
const ROOM_H = 118;
/** The motion a running machine's pictogram makes on the plan. */
const MOTION: Record<string, string> = { ventilation_fan: "fm-pd-spin", root_zone_chiller: "fm-pd-anim-chill", heater: "fm-pd-anim-heat", irrigation_pump: "fm-pd-anim-drop" };

export function FarmPlan(props: PlanProps & { cameras?: PlanCamera[]; onSelectCamera?: (id: string) => void } & PinProps) {
  const { layout, snapshot, connected, selection, selectedZone, selectedDevice, cycles, plantScales, onSelectBed, onSelectZone, onSelectDevice, cameras = [], onSelectCamera, pins = [], activePin, onPin, onPinHover, route = false, progress } = props;
  // The device pointed at (or chosen) marks the beds it serves.
  const [pointed, setPointed] = useState<string | null>(null);
  // What the pointer or the keyboard is on, and where it sits in the plan box: the card beside it says what it is.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [inspect, setInspect] = useState<Inspect | null>(null);
  const look = (kind: Inspect["kind"], id: string) => ({
    onMouseEnter: (e: MouseEvent<SVGGElement>) => setInspect(placeCard(kind, id, e.currentTarget, wrapRef.current, kind === "device" ? servedBy(id) : undefined)),
    onFocus: (e: FocusEvent<SVGGElement>) => setInspect(placeCard(kind, id, e.currentTarget, wrapRef.current, kind === "device" ? servedBy(id) : undefined)),
    onMouseLeave: () => setInspect((v) => (v?.id === id ? null : v)),
    onBlur: () => setInspect((v) => (v?.id === id ? null : v)),
  });
  const servedBy = (key: string | null | undefined) => new Set(key ? layout.devices.find((x) => x.key === key)?.affected_bed_ids ?? [] : []);
  const served = servedBy(pointed ?? selectedDevice);
  // Where each thing is drawn, so an AI brief pin can sit on it.
  const devicePos = new Map<string, { x: number; y: number }>();
  const zoneTagPos = new Map<string, { x: number; y: number }>();
  const activate = (fn: () => void) => (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fn(); }
  };
  const xs = [...new Set(layout.beds.map((b) => b.position.x))].sort((a, b) => a - b);
  const zs = [...new Set(layout.beds.map((b) => b.position.z))].sort((a, b) => a - b);
  const cols = xs.length, rows = zs.length;
  const houseW = cols * CELL_W, houseH = rows * CELL_H;
  const machineX = GX + houseW + 84;
  const W = machineX + MACHINE_W + 24;
  const H = GY + houseH + 78;
  const cellOf = (bedId: string) => {
    const b = layout.beds.find((x) => x.id === bedId)!;
    return { col: xs.indexOf(b.position.x), row: zs.indexOf(b.position.z) };
  };
  const cx = (col: number) => GX + col * CELL_W + CELL_W / 2;
  const cy = (row: number) => GY + row * CELL_H + CELL_H / 2;
  const zones = planZones({ layout, snapshot, connected, progress });
  // Water reaching the beds while a pump runs (only while readings arrive).
  const watered = new Set<string>();
  if (connected) for (const z of zones) for (const d of z.devices) if (d.target === "irrigation_pump" && d.on) servedBy(d.key).forEach((id) => watered.add(id));
  const zoneAt = new Map<string, string>();
  for (const b of layout.beds) { const c = cellOf(b.id); zoneAt.set(`${c.col}:${c.row}`, b.zone_id); }
  // Which wall a zone faces: the zone holding the first row has the top wall, the other the bottom wall.
  const topZone = zoneAt.get("0:0");
  const plantedTiers = (bedId: string) => new Set((cycles ?? []).filter((c) => c.bed_id === bedId && c.status === "growing").map((c) => c.tier)).size;

  /** A device symbol with its state printed above or below it, as on a control screen. */
  const device = (zoneId: string, d: PlanDevice, x: number, y: number, extra?: ReactElement, stateAt: "above" | "below" = "below") => {
    const level = snapshot?.actuators.find((a) => a.key === d.key);
    devicePos.set(d.key, { x, y });
    // A running machine moves only while readings arrive; an old state is not shown as live.
    const motion = connected && d.on && d.tone === "on" ? MOTION[d.target ?? ""] : undefined;
    return (
      <g
        key={d.key}
        role="button"
        tabIndex={0}
        className={`fm-pd is-${d.tone} ${d.progress ? `is-${d.progress.state}` : ""} ${selectedDevice === d.key ? "is-selected" : ""} fm-pd-${d.target ?? "other"}`}
        aria-label={`${d.short}: ${d.text}`}
        onClick={() => onSelectDevice(zoneId, d.key)}
        onKeyDown={activate(() => onSelectDevice(zoneId, d.key))}
        onMouseEnter={(e) => { setPointed(d.key); look("device", d.key).onMouseEnter(e); }}
        onMouseLeave={() => { setPointed(null); look("device", d.key).onMouseLeave(); }}
        onFocus={(e) => { setPointed(d.key); look("device", d.key).onFocus(e); }}
        onBlur={() => { setPointed(null); look("device", d.key).onBlur(); }}
        transform={`translate(${x} ${y})`}
      >
        {d.progress?.state === "settling" && <rect x={-25} y={-25} width={50} height={50} rx={9} className="fm-pd-settle" />}
        <rect x={-20} y={-20} width={40} height={40} rx={6} className="fm-pd-tile" />
        {extra}
        <g className={motion} style={d.target === "ventilation_fan" ? { animationDuration: `${Math.max(0.6, 3 - (deviceLevel(level ?? ({} as Actuator)).percent ?? 0) / 40)}s` } : undefined}>
          <path d={iconPath(d.icon)} transform="translate(-12 -12)" className="fm-pd-icon" />
        </g>
        {d.progress?.state === "differs" ? (
          <g className="fm-pd-diff"><rect x={6} y={-29} width={22} height={18} rx={4} /><text x={17} y={-15}>≠</text></g>
        ) : d.tone === "attention" && <circle cx={15} cy={-15} r={6} className="fm-pd-alert" />}
        {d.state && <text y={stateAt === "above" ? -27 : 36} textAnchor="middle" className="fm-pd-state" aria-hidden="true">{d.state}</text>}
      </g>
    );
  };

  // A pin sits at the top-right corner of what it points at.
  function pinAt(anchor: BriefAnchor): { x: number; y: number } | null {
    if (anchor.kind === "device") { const p = devicePos.get(anchor.deviceKey); return p ? { x: p.x + 18, y: p.y - 18 } : null; }
    if (anchor.kind === "bed") {
      if (!layout.beds.some((b) => b.id === anchor.bedId)) return null;
      const { col, row } = cellOf(anchor.bedId);
      return { x: cx(col) + TRAY_W / 2 - 2, y: cy(row) - TRAY_H / 2 + 12 };
    }
    if (anchor.kind === "camera") {
      const c = cameras.find((x) => x.id === anchor.cameraId);
      if (!c) return null;
      return { x: GX + c.col * CELL_W + 16, y: GY + c.row * CELL_H - 16 };
    }
    const p = zoneTagPos.get(anchor.zoneId);
    return p ? { x: p.x + 6, y: p.y } : null;
  }
  return (
    <div ref={wrapRef} className={`fm-plan ${connected ? "" : "is-stale"} ${props.readouts === false ? "" : "has-readouts"}`} data-stage={selection ? "bed" : selectedZone ? "zone" : "overview"}>
      {props.readouts !== false && <PlanReadouts layout={layout} snapshot={snapshot} connected={connected} selectedZone={selectedZone} onSelectZone={onSelectZone} />}
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={L("농장 배치도", "Farm layout")} preserveAspectRatio="xMidYMid meet">
        <defs>
          <pattern id="fm-shade-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" className="fm-shade-bg" />
            <line x1="0" y1="0" x2="0" y2="8" className="fm-shade-line" />
          </pattern>
        </defs>
        {/* One concrete floor for the house: the aisles run through both zones. */}
        <rect x={GX} y={GY} width={houseW} height={houseH} className="fm-floor" />
        {/* Zone floors: the area a tap selects. A zone that needs a look is ringed on its inside edge, not painted. */}
        {zones.map(({ zone, tone }) => {
          const cells = new Set([...zoneAt.entries()].filter(([, z]) => z === zone.id).map(([key]) => key));
          const selected = selectedZone === zone.id;
          return (
            <g key={zone.id} className={`fm-pz is-${tone} ${selected ? "is-selected" : ""}`} onClick={() => onSelectZone(zone.id)}>
              {[...cells].map((key) => {
                const [col, row] = key.split(":").map(Number);
                return <rect key={key} x={GX + col * CELL_W} y={GY + row * CELL_H} width={CELL_W} height={CELL_H} className="fm-pz-floor" />;
              })}
              {(tone !== "ok" || selected) && <path d={zoneOutline(cells, GX, GY, CELL_W, CELL_H, 7)} className="fm-pz-edge" aria-hidden="true" />}
            </g>
          );
        })}
        {/* The boundary between the zones, drawn once. */}
        {[...zoneAt.entries()].flatMap(([key, z]) => {
          const [col, row] = key.split(":").map(Number);
          const out: ReactElement[] = [];
          const right = zoneAt.get(`${col + 1}:${row}`), below = zoneAt.get(`${col}:${row + 1}`);
          if (right && right !== z) out.push(<line key={`${key}r`} x1={GX + (col + 1) * CELL_W} y1={GY + row * CELL_H} x2={GX + (col + 1) * CELL_W} y2={GY + (row + 1) * CELL_H} className="fm-pz-border" />);
          if (below && below !== z) out.push(<line key={`${key}b`} x1={GX + col * CELL_W} y1={GY + (row + 1) * CELL_H} x2={GX + (col + 1) * CELL_W} y2={GY + (row + 1) * CELL_H} className="fm-pz-border" />);
          return out;
        })}
        {/* The house: walls drawn double, as on a facility drawing, and the service door at the lower left. */}
        <rect x={GX} y={GY} width={houseW} height={houseH} className="fm-house" />
        <rect x={GX + 5} y={GY + 5} width={houseW - 10} height={houseH - 10} className="fm-house-inner" aria-hidden="true" />
        <g className="fm-door" aria-hidden="true">
          <rect x={GX + 16} y={GY + houseH - 7} width={44} height={10} className="fm-door-gap" />
          <path d={`M${GX + 16} ${GY + houseH} a44 44 0 0 1 44 -44`} className="fm-door-swing" />
          <line x1={GX + 60} y1={GY + houseH} x2={GX + 60} y2={GY + houseH - 44} className="fm-door-leaf" />
        </g>
        {/* Zone tags with the alert mark. */}
        {zones.map(({ zone, tone, mark }) => {
          const cells = [...zoneAt.entries()].filter(([, z]) => z === zone.id).map(([k]) => k.split(":").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
          const [col, row] = cells[0];
          const x = GX + col * CELL_W + 8, y = GY + row * CELL_H + 7;
          const tagW = 70 + (mark ? 48 : 0);
          zoneTagPos.set(zone.id, { x: x + tagW, y });
          return (
            <g
              key={`tag-${zone.id}`}
              role="button"
              tabIndex={0}
              className={`fm-pz-tag is-${tone}`}
              aria-label={mark ? `${place(zone.label)}: ${mark.text}` : place(zone.label)}
              onClick={() => onSelectZone(zone.id)}
              onKeyDown={activate(() => onSelectZone(zone.id))}
            >
              <title>{mark ? `${place(zone.label)}: ${mark.text}` : place(zone.label)}</title>
              <rect x={x} y={y} width={tagW} height={24} rx={3} />
              <text x={x + 10} y={y + 17}>{place(zone.label)}</text>
              {mark && (
                <g className={`fm-pz-mark is-${mark.tone}`}>
                  <path d={iconPath("warning")} transform={`translate(${x + 68} ${y + 3}) scale(0.75)`} />
                  <text x={x + 90} y={y + 17}>{L(`${mark.text.match(/\d+/g)?.at(-1) ?? "!"}건`, mark.text.match(/\d+/g)?.at(-1) ?? "!")}</text>
                </g>
              )}
            </g>
          );
        })}
        {/* Beds: a four-tier rack seen from above, corner posts and all; inside, one line per tier, top tier first. */}
        {layout.beds.map((b) => {
          const { col, row } = cellOf(b.id);
          const x = cx(col) - TRAY_W / 2, y = cy(row) - TRAY_H / 2 + 10;
          const planted = plantedTiers(b.id);
          const tiers = bedTiers(cycles, b.id, plantScales);
          const crop = bedCrop(cycles, b.id);
          const selected = selection?.bedId === b.id;
          const label = `${place(b.label)}: ${planted ? L(`${planted}개 단 재배 중`, `${planted} of 4 tiers planted`) : L("빈 베드", "empty")}${crop.harvest ? `, ${harvestAria(crop.harvest)}` : ""}`;
          return (
            <g
              key={b.id}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={label}
              data-bed={b.id}
              className={`fm-pb ${planted ? "is-planted" : "is-empty"} ${selected ? "is-selected" : ""} ${served.has(b.id) ? "is-served" : ""}`}
              onClick={() => onSelectBed(b.id)}
              onKeyDown={activate(() => onSelectBed(b.id))}
              {...look("bed", b.id)}
            >
              <rect x={x} y={y} width={TRAY_W} height={TRAY_H} className="fm-pb-tray" />
              {[[x, y], [x + TRAY_W - 5, y], [x, y + TRAY_H - 5], [x + TRAY_W - 5, y + TRAY_H - 5]].map(([px, py], i) => (
                <rect key={`post${i}`} x={px} y={py} width={5} height={5} className="fm-pb-post" aria-hidden="true" />
              ))}
              {/* Tiers 4 to 1 from the top, as they stand: a planted tier is a bar as long as its plants have grown. */}
              {[4, 3, 2, 1].map((tier, i) => {
                const ty = y + 27 + i * 11;
                const plant = tiers.get(tier);
                const trackX = x + 21, trackW = TRAY_W - 30;
                return (
                  <g key={tier} className={`fm-pb-tier ${plant !== undefined ? "is-planted" : ""}`} aria-hidden="true">
                    <text x={x + 10} y={ty + 6} textAnchor="middle" className="fm-pb-tier-num">{tier}</text>
                    {plant === undefined
                      ? <line x1={trackX} y1={ty + 3.5} x2={trackX + trackW} y2={ty + 3.5} className="fm-pb-shelf" />
                      : <>
                          <rect x={trackX} y={ty} width={trackW} height={7} className="fm-pb-track" />
                          <rect x={trackX} y={ty} width={trackW * Math.max(0.18, Math.min(1, plant))} height={7} className="fm-pb-crop" />
                        </>}
                  </g>
                );
              })}
              <text x={x + 9} y={y + 18} className="fm-pb-num">{bedNumberText(b.label)}</text>
              {watered.has(b.id) && (
                <g transform={`translate(${x + TRAY_W / 2 - 6} ${y + TRAY_H + 3}) scale(0.5)`} aria-hidden="true">
                  <g className="fm-pb-drip"><path d={iconPath(deviceIcon("irrigation_pump"))} /></g>
                </g>
              )}
              {crop.harvest && (
                <g className="fm-pb-harvest">
                  <rect x={x + TRAY_W - 48} y={y + 5} width={42} height={19} rx={3} />
                  <text x={x + TRAY_W - 27} y={y + 19} textAnchor="middle">{harvestText(crop.harvest)}</text>
                </g>
              )}
            </g>
          );
        })}
        {/* Devices where they work. */}
        {zones.map(({ zone, bySlot }) => {
          const top = zone.id === topZone;
          const wallY = top ? GY : GY + houseH;
          const outY = top ? GY - 34 : GY + houseH + 34;
          const zoneRow = top ? 0 : rows - 1;
          const nodes: ReactElement[] = [];
          const shade = bySlot("top").find((d) => d.target === "shade_curtain");
          const vent = bySlot("top").find((d) => d.target === "roof_vent");
          if (shade) {
            const pct = deviceLevel(snapshot?.actuators.find((a) => a.key === shade.key) ?? ({} as Actuator)).percent ?? 0;
            nodes.push(
              <g key={`${zone.id}-shade-band`} className="fm-shade-band" aria-hidden="true">
                <rect x={GX + 60} y={top ? wallY - 12 : wallY + 4} width={houseW - 120} height={8} rx={2} className="fm-shade-track" />
                <rect x={GX + 60} y={top ? wallY - 12 : wallY + 4} width={((houseW - 120) * pct) / 100} height={8} rx={2} fill="url(#fm-shade-hatch)" />
              </g>,
            );
            nodes.push(device(zone.id, shade, GX + 30, outY, undefined, top ? "above" : "below"));
          }
          if (vent) {
            const pct = deviceLevel(snapshot?.actuators.find((a) => a.key === vent.key) ?? ({} as Actuator)).percent ?? 0;
            nodes.push(device(zone.id, vent, GX + houseW - 30, outY, <rect x={-16} y={top ? 12 : -16} width={32 * (pct / 100)} height={4} className="fm-pd-level" />, top ? "above" : "below"));
          }
          const side = bySlot("bottom").find((d) => d.target === "side_vent");
          if (side) nodes.push(device(zone.id, side, GX - 34, cy(zoneRow)));
          const sensor = bySlot("bottom").find((d) => d.target === "air_temperature_sensor_reset");
          if (sensor) nodes.push(device(zone.id, sensor, top ? GX + CELL_W : GX + houseW - CELL_W, GY + (top ? 1 : rows - 1) * CELL_H));
          const fan = bySlot("right")[0];
          if (fan) nodes.push(device(zone.id, fan, GX + houseW + 34, cy(zoneRow)));
          // Machine room beside the zone's end wall: tapping it opens the zone's equipment.
          const machines = bySlot("machinery");
          const my = cy(zoneRow) - 46;
          const roomLabel = L(`${place(zone.label)} 설비실`, `${place(zone.label)} plant room`);
          nodes.push(
            <g
              key={`${zone.id}-room`}
              className="fm-room"
              role="button"
              tabIndex={0}
              aria-label={L(`${roomLabel}: 설비 목록 열기`, `${roomLabel}: open its equipment`)}
              onClick={() => onSelectDevice(zone.id)}
              onKeyDown={activate(() => onSelectDevice(zone.id))}
            >
              <title>{L(`${roomLabel}: 설비 목록 열기`, `${roomLabel}: open its equipment`)}</title>
              <rect x={machineX} y={my} width={MACHINE_W} height={ROOM_H} className="fm-room-box" />
              <rect x={machineX + 4} y={my + 4} width={MACHINE_W - 8} height={ROOM_H - 8} className="fm-room-inner" />
              <text x={machineX} y={my - 7} className="fm-room-label">{roomLabel}</text>
            </g>,
          );
          // One pipe per machine, from under it into the zone, lanes stacked so none cross;
          // it flows from the room toward the beds only while that machine runs.
          machines.forEach((d, i) => {
            const x = machineX + 30 + i * 46, lane = my + 88 + i * 10;
            nodes.push(<path key={`${d.key}-pipe`} d={`M${x} ${my + 78} V${lane} H${GX + houseW}`} className={`fm-pipe fm-pipe-${d.target ?? "other"} ${connected && d.on && d.tone === "on" ? "is-on" : ""}`} aria-hidden="true" />);
          });
          machines.forEach((d, i) => nodes.push(device(zone.id, d, machineX + 30 + i * 46, my + 58, undefined, "above")));
          return <g key={`${zone.id}-devices`}>{nodes}</g>;
        })}
        {/* Cameras with their field of view. */}
        {cameras.map((c) => {
          const x = GX + c.col * CELL_W, y = GY + c.row * CELL_H;
          return (
            <g
              key={c.id}
              role="button"
              tabIndex={0}
              className={`fm-pcam ${c.tone === "attention" ? "is-attention" : ""}`}
              aria-label={c.note ? `${c.label}: ${c.note}` : c.label}
              onClick={() => onSelectCamera?.(c.id)}
              onKeyDown={activate(() => onSelectCamera?.(c.id))}
              {...look("camera", c.id)}
              transform={`translate(${x} ${y}) rotate(${c.angle})`}
            >
              <path d="M0 0 L120 -46 A124 124 0 0 1 120 46 Z" className="fm-pcam-fov" />
              <g transform={`rotate(${-c.angle})`}>
                <circle r={15} className="fm-pcam-dot" />
                <path d={iconPath("camera")} transform="translate(-9 -9) scale(0.75)" className="fm-pcam-icon" />
                {c.tone === "attention" && <circle cx={11} cy={-11} r={5} className="fm-pcam-flag" />}
              </g>
            </g>
          );
        })}
        {/* Today's route: the stops joined in walking order. */}
        {route && (() => {
          const points = [...pins].sort((a, b) => a.rank - b.rank).map((p) => pinAt(p.anchor)).filter((p): p is { x: number; y: number } => !!p);
          return points.length > 1 ? <polyline points={points.map((p) => `${p.x},${p.y}`).join(" ")} className="fm-route-line" aria-hidden="true" /> : null;
        })()}
        {/* AI brief: the most pressing items, numbered, on the spot they concern. */}
        {pins.map((pin) => {
          const at = pinAt(pin.anchor);
          if (!at) return null;
          return (
            <g
              key={pin.id}
              role="button"
              tabIndex={0}
              className={`fm-ppin is-${pin.tone} ${activePin === pin.id ? "is-active" : ""}`}
              aria-label={L(`AI 우선 확인 ${pin.rank}: ${pin.label}`, `AI priority ${pin.rank}: ${pin.label}`)}
              transform={`translate(${at.x} ${at.y})`}
              onClick={() => onPin?.(pin.id)}
              onKeyDown={activate(() => onPin?.(pin.id))}
              onMouseEnter={() => onPinHover?.(pin.id)}
              onMouseLeave={() => onPinHover?.(null)}
            >
              <title>{pin.label}</title>
              {pin.rank === 1 && <circle r={15} className="fm-ppin-pulse" />}
              <circle r={13} className="fm-ppin-dot" />
              <text y={5} textAnchor="middle">{pin.rank}</text>
            </g>
          );
        })}
      </svg>
      <PlanLegend cameras={cameras.length > 0} pins={pins.length > 0} />
      {inspect && <PlanCard at={inspect} layout={layout} snapshot={snapshot} cycles={cycles} zones={zones} cameras={cameras} />}
    </div>
  );
}

/** Where a pointed thing sits inside the plan box, and which side its card opens on. */
type Inspect = { kind: "bed" | "device" | "camera"; id: string; left: number; top: number; right: number; bottom: number; side: "right" | "left"; up: boolean };
const CARD_W = 272;
/**
 * The card opens beside the thing, on the side with room. A device's card
 * keeps clear of the beds the device reaches (they are marked while it is
 * pointed at): it sits above or below them when there is room.
 */
function placeCard(kind: Inspect["kind"], id: string, el: SVGGElement, wrap: HTMLDivElement | null, served?: Set<string>): Inspect | null {
  if (!wrap) return null;
  const r = el.getBoundingClientRect(), box = wrap.getBoundingClientRect();
  const left = r.left - box.left, top = r.top - box.top, right = r.right - box.left, bottom = r.bottom - box.top;
  const beside: Inspect = { kind, id, left, top, right, bottom, side: right + 12 + CARD_W <= box.width ? "right" : "left", up: top > box.height * 0.55 };
  const beds = served?.size ? [...wrap.querySelectorAll<SVGGElement>("[data-bed]")].filter((b) => served.has(b.dataset.bed ?? "")).map((b) => b.getBoundingClientRect()) : [];
  if (!beds.length) return beside;
  const reachTop = Math.min(...beds.map((b) => b.top)) - box.top, reachBottom = Math.max(...beds.map((b) => b.bottom)) - box.top;
  const reachLeft = Math.min(...beds.map((b) => b.left)) - box.left;
  // Card height is not known before it draws; 170px holds a device card.
  const x = Math.max(8, Math.min(box.width - CARD_W - 8, reachLeft));
  if (box.height - reachBottom >= 178) return { ...beside, side: "right", right: x - 12, top: reachBottom + 8, up: false };
  if (reachTop >= 178) return { ...beside, side: "right", right: x - 12, bottom: reachTop - 8, up: true };
  return beside;
}

/** The symbols as a facility drawing's legend gives them, on one line under the plan. */
function PlanLegend({ cameras, pins }: { cameras: boolean; pins: boolean }) {
  return (
    <ul className="fm-plan-legend" aria-label={L("배치도 범례", "Legend")}>
      <li><i className="is-run" aria-hidden="true" />{L("가동", "Running")}</li>
      <li><i className="is-off" aria-hidden="true" />{L("정지", "Stopped")}</li>
      <li><i className="is-check" aria-hidden="true" />{L("점검", "Check")}</li>
      <li><i className="is-crop" aria-hidden="true" />{L("심은 단", "Planted tier")}</li>
      {pins && <li><i className="is-pin" aria-hidden="true">1</i>{L("AI 우선 확인 순서", "AI priority")}</li>}
      {cameras && <li><i className="is-cam" aria-hidden="true" />{L("예시 카메라", "Example camera")}</li>}
      <li className="fm-plan-legend-hint">{L("올리면 상세, 누르면 열기", "Point for details, tap to open")}</li>
    </ul>
  );
}

/**
 * The card beside what is pointed at: a bed's tiers and its zone's air, a
 * device's state and the beds it reaches, a camera's last reading. It only
 * reads; a tap on the thing itself opens it.
 */
function PlanCard({ at, layout, snapshot, cycles, zones, cameras }: { at: Inspect; layout: FarmLayout; snapshot: DashboardSnapshot | null; cycles?: CropCycle[]; zones: ReturnType<typeof planZones>; cameras: PlanCamera[] }) {
  const style = {
    top: at.up ? undefined : at.top,
    bottom: at.up ? `calc(100% - ${at.bottom}px)` : undefined,
    left: at.side === "right" ? at.right + 12 : undefined,
    right: at.side === "left" ? `calc(100% - ${at.left - 12}px)` : undefined,
    width: CARD_W,
  };
  const zoneReadings = (zoneId: string) => {
    const keys = ["air_temperature_c", "relative_humidity_pct", "root_zone_temperature_c", "substrate_moisture_pct"];
    return keys.map((key) => snapshot?.metrics.find((m) => m.key === key && m.zoneId === zoneId)).filter((m): m is Metric => !!m);
  };
  const readingRows = (zoneId: string) => zoneReadings(zoneId).map((m) => {
    const flag = readoutFlag(m);
    return (
      <div key={m.key} className={flag ? `is-${flag.tone}` : undefined}>
        <dt>{term(m.label)}</dt>
        <dd>{readingText(m)}{flag && <em>{flag.text}</em>}</dd>
      </div>
    );
  });
  let body: ReactElement | null = null;
  if (at.kind === "bed") {
    const bed = layout.beds.find((b) => b.id === at.id);
    if (!bed) return null;
    const zone = layout.zones.find((z) => z.id === bed.zone_id);
    const growing = (cycles ?? []).filter((c) => c.bed_id === bed.id && c.status === "growing");
    body = (
      <>
        <header><strong>{place(bed.label)}</strong><span>{zone ? place(zone.label) : ""}</span></header>
        <ol className="fm-plan-card-tiers">
          {[4, 3, 2, 1].map((tier) => {
            const c = growing.find((x) => x.tier === tier);
            const days = c ? daysUntil(c.planned_harvest_from) : null;
            const harvest = days === null ? "" : days < 0 ? L("수확 지남", "harvest past due") : days === 0 ? L("오늘 수확", "harvest today") : days <= 7 ? L(`수확 D-${days}`, `harvest in ${days} d`) : "";
            return (
              <li key={tier} className={c ? "is-planted" : undefined}>
                <b>{L(`${tier}단`, `Tier ${tier}`)}</b>
                <span>{c ? L(`${c.crop} ${c.remaining_count}주`, `${term(c.crop)}, ${c.remaining_count} plants`) : L("빈 단", "Empty")}</span>
                {harvest && <em className={days !== null && days < 0 ? "is-late" : undefined}>{harvest}</em>}
              </li>
            );
          })}
        </ol>
        {zone && <dl className="fm-plan-card-readings">{readingRows(zone.id)}</dl>}
        <small>{L("누르면 3D 모형과 단별 상태를 엽니다", "Tap to open the 3D model and each tier")}</small>
      </>
    );
  } else if (at.kind === "device") {
    const z = zones.find((x) => x.devices.some((d) => d.key === at.id));
    const d = z?.devices.find((x) => x.key === at.id);
    if (!z || !d) return null;
    const reach = (layout.devices.find((x) => x.key === d.key)?.affected_bed_ids ?? [])
      .map((id) => layout.beds.find((b) => b.id === id)?.label)
      .filter((v): v is string => !!v)
      .map((label) => bedNumber(label).replace(/번$/, ""));
    body = (
      <>
        <header><strong>{d.short}</strong><span>{place(z.zone.label)}</span></header>
        <p className={`fm-plan-card-state is-${d.tone}`}>{d.text}</p>
        {reach.length > 0 && <p className="fm-plan-card-reach">{L(`닿는 베드: ${reach.join(", ")}번`, `Reaches beds ${reach.join(", ")}`)}</p>}
        <small>{d.target === "air_temperature_sensor_reset" ? L("누르면 센서 상태와 점검 기록을 엽니다", "Tap to open the sensor's state and checks") : L("누르면 상태와 조절을 엽니다. 조절은 확인 뒤 실행합니다", "Tap to open its state and controls; a change runs after you confirm")}</small>
      </>
    );
  } else {
    const c = cameras.find((x) => x.id === at.id);
    if (!c) return null;
    body = (
      <>
        <header><strong>{c.label}</strong></header>
        {c.note && <p className={`fm-plan-card-note ${c.tone === "attention" ? "is-attention" : ""}`}>{c.note}</p>}
        <small>{L("누르면 카메라 화면을 엽니다", "Tap to open the camera page")}</small>
      </>
    );
  }
  return <div className={`fm-plan-card is-${at.kind}`} style={style} aria-hidden="true">{body}</div>;
}

/**
 * The same plan for a phone: zone by zone, beds as 56px buttons in three
 * columns, then the zone's devices as rows. Nothing is scaled down to read.
 */
export function FarmPlanList(props: PlanProps & { cameras?: PlanCamera[]; onSelectCamera?: (id: string) => void } & PinProps) {
  const { selection, selectedZone, selectedDevice, cycles, onSelectBed, onSelectZone, onSelectDevice } = props;
  return (
    <div className="fm-plan-list" role="group" aria-label={L("농장 약도", "Farm plan")}>
      {props.readouts && <PlanReadouts layout={props.layout} snapshot={props.snapshot} connected={props.connected} selectedZone={selectedZone} onSelectZone={onSelectZone} phone />}
      {planZones(props).map(({ zone, beds, tone, mark, devices }) => (
        <section key={zone.id} className={`fm-plan-list-zone is-${tone} ${selectedZone === zone.id ? "is-selected" : ""}`}>
          <div className="fm-plan-list-head">
            <button type="button" onClick={() => onSelectZone(zone.id)} aria-label={L(`${zone.label} 전체 보기`, `View all of ${place(zone.label)}`)}>
              {place(zone.label)}
            </button>
            {mark && (
              <button type="button" className={`fm-plan-list-mark is-${mark.tone}`} onClick={() => onSelectZone(zone.id)}>
                {mark.text}
              </button>
            )}
          </div>
          <div className="fm-plan-list-beds">
            {beds.map((bed) => {
              const crop = bedCrop(cycles, bed.id);
              return (
                <button
                  type="button"
                  key={bed.id}
                  className={crop.planted ? "is-planted" : "is-empty"}
                  aria-pressed={selection?.bedId === bed.id}
                  aria-label={L(
                    `${bed.label} 보기, ${crop.planted ? `재배 ${crop.planted}단` : "빈 베드"}${crop.harvest ? `, ${crop.harvest}` : ""}`,
                    `View ${place(bed.label)}, ${crop.planted ? `${crop.planted} ${crop.planted === 1 ? "tier" : "tiers"} planted` : "empty bed"}${crop.harvest ? `, ${harvestAria(crop.harvest)}` : ""}`,
                  )}
                  onClick={() => onSelectBed(bed.id)}
                >
                  <span className="fm-plan-list-num">{bedNumberText(bed.label)}{crop.harvest && <em className="fm-plan-list-harvest">{harvestText(crop.harvest)}</em>}</span>
                  <span className="fm-plan-list-tiers" aria-hidden="true">
                    {(() => {
                      const tiers = bedTiers(cycles, bed.id, props.plantScales);
                      // The same rack as on the large plan: tier 4 on top, a planted tier as a bar as long as its plants have grown.
                      return [4, 3, 2, 1].map((t) => {
                        const plant = tiers.get(t);
                        return <i key={t} className={plant !== undefined ? "is-planted" : ""} style={plant !== undefined ? { width: `${Math.round(100 * Math.max(0.18, Math.min(1, plant)))}%` } : undefined} />;
                      });
                    })()}
                  </span>
                </button>
              );
            })}
          </div>
          {devices.length > 0 && (() => {
            const row = (d: PlanDevice) => (
              <button
                type="button"
                key={d.key}
                className={`fm-plan-list-device is-${d.tone}`}
                aria-pressed={selectedDevice === d.key}
                onClick={() => onSelectDevice(zone.id, d.key)}
              >
                <svg className="fm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconPath(d.icon)} /></svg>
                <span>{d.short}</span>
                <small>{d.text}</small>
              </button>
            );
            const problems = devices.filter((d) => d.tone === "attention");
            const rest = devices.filter((d) => d.tone !== "attention");
            return (
              <div className="fm-plan-list-devices">
                {problems.map(row)}
                <details className="fm-plan-list-fold">
                  <summary>{L(`설비 ${devices.length}대`, `${devices.length} devices`)}{problems.length ? L(` (점검 ${problems.length})`, ` (${problems.length} to inspect)`) : ""}</summary>
                  <div>{rest.map(row)}</div>
                </details>
              </div>
            );
          })()}
        </section>
      ))}
    </div>
  );
}
