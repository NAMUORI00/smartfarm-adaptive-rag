import type { CSSProperties } from "react";
import type { CropCycle, FarmLayout, FarmSelection } from "../farm-spatial";
import { byHarvest, harvestIsNear, harvestState } from "./console/harvest";
import type { HarvestState } from "./console/harvest";
import type { Actuator, DashboardSnapshot, Metric } from "../types";
import { FarmIcon } from "./FarmIcon";
import type { IconName } from "./FarmIcon";
import { deviceIcon, deviceLevel, deviceShortLabel } from "./stage-cues";
import { progressText } from "./device-progress";
import type { DeviceProgress } from "./device-progress";
import { deviceStateText } from "./console/brief-lines";
import { leftManual } from "./console/device-words";
import { incidents, incidentsText, openIncidents } from "./console/incidents";
import { capital } from "./console/log-words";
import { observationProblem } from "./workspace-state";
import { bedNo, L, place, term } from "./i18n";
import type { BriefAnchor, BriefTone } from "./ai-brief";
import { readingValue } from "./SensorReadings";
import "./console/frame-list.css";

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
  /** The zone's machines left on manual, listed. */
  onSelectManual?: (zoneId: string) => void;
  /** Devices still applying a change, or staying away from it (device-progress.ts). */
  progress?: Record<string, DeviceProgress>;
  /** False until the crop records were read: a bed is called empty only after that. */
  cropsRead?: boolean;
};

export type PlanDevice = {
  key: string; target: string | null; short: string; text: string; icon: IconName; tone: ChipTone; slot: "top" | "bottom" | "right" | "machinery"; on: boolean; progress: DeviceProgress | null;
  /** What a control screen prints beside the symbol: the opening, run or stop, or the sensor's reading. Empty before anything was reported. */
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
  return m.unit === "pH" ? value : /^(°C|%)$/.test(m.unit) ? `${value}${m.unit}` : `${value} ${m.unit}`;
}

function planDevice(d: Actuator, sensorSuspect: boolean, progress: DeviceProgress | null, airReading: Metric | null, connected: boolean): PlanDevice {
  const level = deviceLevel(d);
  const fault = d.health === "fault" || d.health === "offline";
  const sensor = d.target === "air_temperature_sensor_reset";
  const trouble = d.health === "offline" ? L("응답 없음", "No response") : d.health === "fault" ? L("점검", "Needs service") : null;
  const said = sensor
    ? (sensorSuspect ? L("센서 확인", "Check sensor") : !airReading ? L("측정값 없음", "No reading") : connected ? L("수신 중", "Receiving") : L("마지막 수신값", "Last received value"))
    : trouble ?? capital(deviceStateText(d));
  const text = d.health === "degraded" ? `${said}, ${L("성능 저하", "degraded")}` : said;
  return {
    state: sensor ? (airReading ? readingText(airReading) : "") : trouble ?? (level.percent !== null ? `${level.percent}%` : said),
    key: d.key,
    target: d.target ?? null,
    short: term(deviceShortLabel(d.target, d.label)),
    text: progress ? `${text}, ${progressText(progress)}` : text,
    icon: deviceIcon(d.target),
    // A lasting difference between request and output is something to check, like a fault.
    tone: fault || d.health === "degraded" || (sensor && sensorSuspect) || progress?.state === "differs" ? "attention" : level.on && !sensor ? "on" : "off",
    slot: slotFor(d.target),
    on: level.on && !sensor && !fault,
    progress,
  };
}

/** A machine the farm has registered, before it has reported anything: it stands in its place and says nothing of itself. */
function silentDevice(d: FarmLayout["devices"][number]): PlanDevice {
  const target = (d as { target?: string }).target ?? d.key.split(":").pop() ?? null;
  return {
    state: "", key: d.key, target, short: term(deviceShortLabel(target, d.label)), text: L("받은 상태 없음", "No state received"),
    icon: deviceIcon(target), tone: "off", slot: slotFor(target), on: false, progress: null,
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
    const devices = snapshot
      ? actuators.map((d) => planDevice(d, sensorSuspect, progress?.[d.key] ?? null, air, connected))
      : layout.devices.filter((d) => d.zone_id === zone.id).map(silentDevice);
    const bySlot = (slot: PlanDevice["slot"]) => devices.filter((d) => d.slot === slot).sort((a, b) => slotOrder[slot].indexOf(a.target ?? "") - slotOrder[slot].indexOf(b.target ?? ""));
    const faults = devices.filter((d) => d.tone === "attention").length;
    // Before the first values there is nothing to judge, so nothing is marked.
    const tone: Tone = !snapshot ? "ok" : !connected ? "attention" : zoneAlerts.some((a) => a.severity === "critical") ? "danger" : zoneAlerts.length || faults || observationProblem(metrics) ? "attention" : "ok";
    // Alerts of one fault are one incident, counted as on the bar and the alert desk.
    const open = openIncidents(incidents(zoneAlerts, []));
    const mark = open[0]
      ? { text: incidentsText(open), count: open.length, tone: (open[0].severity === "critical" ? "danger" : "attention") as Tone }
      : snapshot && connected && observationProblem(metrics)
        ? { text: L("값 확인", "Check values"), count: null, tone: "attention" as Tone }
        : null;
    return { zone, beds, tone, mark, devices, bySlot, faults };
  });
}

/** How many of a zone's machines are left on manual, as last reported. */
export const manualIn = (snapshot: DashboardSnapshot | null, zoneId: string): number =>
  (snapshot?.actuators ?? []).filter((d) => d.zoneId === zoneId && leftManual(d)).length;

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

/** What a bed carries, for the plan: planted or empty, and its most pressing harvest when one is near. */
export function bedCrop(cycles: CropCycle[] | undefined, bedId: string, now = Date.now()): { planted: number; harvest: HarvestState | null } {
  const growing = (cycles ?? []).filter((c) => c.bed_id === bedId && c.status === "growing");
  const near = growing.map((c) => harvestState(c, now)).filter(harvestIsNear).sort(byHarvest);
  return { planted: growing.length, harvest: near[0] ?? null };
}

/** Why a reading is marked: the sensor itself is in doubt, or the value is outside its range. */
export function readoutFlag(m: Metric): { tone: "attention" | "danger"; text: string; suspect?: boolean } | null {
  if (m.quality && m.quality !== "good") return { tone: "attention", text: L("센서 확인", "Check sensor"), suspect: true };
  if (m.status === "critical") return { tone: "danger", text: L("기준 밖", "Out of range") };
  if (m.status === "warning") return { tone: "attention", text: L("기준 밖", "Out of range") };
  return null;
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

export type PlanCamera = { id: string; label: string; zoneId: string; col: number; row: number; angle: number; tone?: "ok" | "attention" | "off" | "unread" | "held"; /** What the AI last read there, for the card that opens on pointing. */ note?: string };
/** A numbered AI brief item pinned to the place it concerns. */
export type PlanPin = { id: string; /** The job's own number for the day; the order walked is the order of the list. */ rank: number; tone: BriefTone; anchor: BriefAnchor; label: string; /** A stop of today's walk, not one of the first places to look at. */ stop?: boolean };

export function cropName(c: CropCycle): string {
  return term(c.cultivar || c.crop);
}

/** What a bed carries, in one line for its button: "2개 단 재배 중, 2단 마즈마 24포기, 1단 달마 24포기, 3일 지남". The top tier comes first, as the drawing shows it. */
export function bedText(cycles: CropCycle[] | undefined, bedId: string, cropsRead = true): string {
  if (!cropsRead) return L("재배 기록을 받지 못함", "no crop record yet");
  const crop = bedCrop(cycles, bedId);
  const planted = crop.planted ? L(`${crop.planted}개 단 재배 중`, `${crop.planted} of 4 tiers planted`) : L("빈 베드", "empty");
  const tiers = (cycles ?? []).filter((c) => c.bed_id === bedId && c.status === "growing").sort((a, b) => b.tier - a.tier)
    .map((c) => L(`${c.tier}단 ${cropName(c)} ${c.remaining_count}포기`, `tier ${c.tier} ${cropName(c)} ${c.remaining_count} plants`));
  return [planted, ...tiers, crop.harvest?.text.replace(/^[A-Z]/, (c) => c.toLowerCase())].filter(Boolean).join(", ");
}

/**
 * The same plan for a phone, zone by zone: the zone's own line, its beds as
 * one ruled sheet of cells, then its machines as rows, the ones to look at
 * first and the rest folded. Nothing is scaled down to read.
 */
export function FarmPlanList(props: PlanProps) {
  const { selection, selectedZone, selectedDevice, cycles, plantScales, cropsRead = true, onSelectBed, onSelectZone, onSelectDevice, onSelectManual } = props;
  const row = (zoneId: string, d: PlanDevice) => (
    <button type="button" key={d.key} data-item={`device:${d.key}`} className={`con-list-device is-${d.tone}`} aria-pressed={selectedDevice === d.key} onClick={() => onSelectDevice(zoneId, d.key)}>
      <FarmIcon name={d.icon} />
      <span>{d.short}</span>
      <em>{d.text}</em>
      <FarmIcon name="chevron" />
    </button>
  );
  return (
    <section className="con-list" aria-label={L("농장 배치도", "Farm plan")}>
      <header>
        <h2>{L("농장 배치도", "Farm plan")}</h2>
        <span><i aria-hidden="true" />{L("단마다 작물 크기", "Plant size by tier")}</span>
      </header>
      {planZones(props).map(({ zone, beds, mark, devices }) => {
        const problems = devices.filter((d) => d.tone === "attention"), rest = devices.filter((d) => d.tone !== "attention");
        const manual = manualIn(props.snapshot, zone.id);
        return (
          <section key={zone.id} className={`con-list-zone ${selectedZone === zone.id ? "is-selected" : ""}`} aria-label={place(zone.label)}>
            <button type="button" data-item={`zone:${zone.id}`} className="con-list-name" onClick={() => onSelectZone(zone.id)}>
              <strong>{place(zone.label)}</strong>
              {mark && <span className={`is-${mark.tone}`}><FarmIcon name="warning" />{mark.text}</span>}
              <FarmIcon name="chevron" />
            </button>
            <div className="con-list-beds" style={{ "--n": Math.min(9, Math.max(1, beds.length)) } as CSSProperties}>
              {beds.map((bed) => {
                const { planted, harvest } = bedCrop(cycles, bed.id), tiers = bedTiers(cycles, bed.id, plantScales);
                return (
                  <button type="button" key={bed.id} data-item={`bed:${bed.id}`} className={planted ? "is-planted" : "is-empty"} aria-pressed={selection?.bedId === bed.id} aria-label={`${place(bed.label)}: ${bedText(cycles, bed.id, cropsRead)}`} onClick={() => onSelectBed(bed.id)}>
                    <b>{bedNo(bed.label)}</b>
                    {harvest && <em className={`is-${harvest.tone}`}>{harvest.short}</em>}
                    {/* The same rack as on the large plan: tier 4 on top, a planted tier as a bar as long as its plants have grown. */}
                    <span aria-hidden="true">
                      {[4, 3, 2, 1].map((t) => { const plant = tiers.get(t); return <i key={t} style={plant === undefined ? undefined : { "--grown": `${Math.round(100 * Math.max(0.12, Math.min(1, plant)))}%` } as CSSProperties} className={plant === undefined ? undefined : "is-planted"} />; })}
                    </span>
                  </button>
                );
              })}
            </div>
            {problems.map((d) => row(zone.id, d))}
            {manual > 0 && onSelectManual && (
              <button type="button" className="con-list-device" onClick={() => onSelectManual(zone.id)}>
                <FarmIcon name="controls" />
                <span>{L("수동으로 둔 설비", "Left on manual")}</span>
                <em>{L(`${manual}대`, String(manual))}</em>
                <FarmIcon name="chevron" />
              </button>
            )}
            {rest.length > 0 && (
              <details>
                <summary><FarmIcon name="controls" /><span>{problems.length ? L(`나머지 설비 ${rest.length}대`, `${rest.length} more ${rest.length === 1 ? "device" : "devices"}`) : L(`설비 ${rest.length}대`, `${rest.length} ${rest.length === 1 ? "device" : "devices"}`)}</span><FarmIcon name="chevron" /></summary>
                {rest.map((d) => row(zone.id, d))}
              </details>
            )}
          </section>
        );
      })}
    </section>
  );
}
