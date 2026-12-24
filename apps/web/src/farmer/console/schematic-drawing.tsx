import { useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, SVGProps } from "react";
import type { FarmBed } from "../../farm-spatial";
import { iconPath } from "../FarmIcon";
import type { IconName } from "../FarmIcon";
import { L, place } from "../i18n";
import { neighbour } from "./plan-geometry";
import type { SpatialItem } from "./plan-geometry";
import { drainGap, wordsOf } from "./schematic";
import type { DeviceView, TagView } from "./schematic";
import { arrowsAlong, flapTip, LINE, pipePath, rackSide, RULE, schematicGeometry, VENT_TRAVEL } from "./schematic-geometry";
import type { DeviceWords, Gap, PlateSpot, Pt, Schematic, SchematicInput, TagId, TagSpot } from "./schematic-geometry";
import type { Reading } from "./readings";

/**
 * One zone in section, moving as its machines do: the ridge vent stands as far
 * open as it is reported to, the curtain covers as much of the span, the fan
 * turns at its output, and the supply pipe runs only while water does. The
 * marks are the plan's: a filled plate runs, an outlined one is stopped, amber
 * asks for a look. One tab stop enters it and the arrow keys walk it.
 */
export type SchematicProps = {
  zoneName: string;
  beds: FarmBed[]; bedsText: string;
  /** What grows on a bed: tier to the size its plants are drawn at. */ cropsOf: (bedId: string) => Map<number, number>;
  views: DeviceView[]; tags: Partial<Record<TagId, TagView>>; readings: Partial<Record<TagId, Reading>>;
  /** What the other zones say in the same places, so that the drawing keeps its shape from zone to zone. */ others: SchematicInput["others"];
  flows: boolean; connected: boolean;
  selected: string | null;
  /** The height the wide drawing may take. */ height: number;
  /** How big a target has to be here. */ target: number;
  /** The nutrient line written out, for a sheet too narrow to draw it on. */ line: ReactNode;
  onDevice: (view: DeviceView) => void; onReading: (key: string) => void; onBed: (bedId: string) => void;
};

const MOTION: Record<string, string> = { ventilation_fan: "is-spin", root_zone_chiller: "is-chill", heater: "is-heat", irrigation_pump: "is-drop" };
/** The order a keyboard or a screen reader meets them in: the sky, the roof, the air, then the line as the water goes. */
const ORDER = ["wind", "sun", "rain", "roof_vent", "shade_curtain", "side_vent", "ventilation_fan", "air_temperature_sensor_reset", "air", "humidity", "co2", "light", "heater", "tank", "irrigation_pump", "current", "pressure", "flow", "supplyEc", "supplyPh", "root_zone_chiller", "root", "moisture", "beds", "drainPh", "drainEc"];

type Press = (id: string, x: number, y: number, label: string, fn: () => void) => SVGProps<SVGGElement> & { "data-item"?: string };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

export function SchematicDrawing(props: SchematicProps) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [entry, setEntry] = useState<string | null>(null);
  if (!w) return <><div ref={ref} className="con-equipment-stage" style={{ minHeight: props.height }} /></>;
  const words = wordsOf(props.views);
  const g = schematicGeometry({ w, h: props.height, beds: props.beds.length, tiers: Math.max(1, ...props.beds.map((b) => b.tiers.length)), bedsText: props.bedsText, devices: words, tags: props.tags, others: props.others, target: props.target });
  return (
    <>
      <div ref={ref} className={`con-equipment-stage is-${g.kind} ${props.connected ? "" : "is-stale"}`}>
        <Drawing {...props} g={g} words={words} entry={entry} setEntry={setEntry} root={ref} />
      </div>
      {g.kind === "phone" && props.line}
    </>
  );
}

function Drawing({ g, words, zoneName, beds, bedsText, cropsOf, views, tags, readings, flows, connected, selected, onDevice, onReading, onBed, entry, setEntry, root }: SchematicProps & {
  g: Schematic; words: Partial<Record<string, DeviceWords>>; entry: string | null; setEntry: (id: string) => void; root: { current: HTMLDivElement | null };
}) {
  const { house, plates } = g;
  const items: SpatialItem[] = [];
  const of = (target: string) => views.find((v) => v.target === target);

  const press: Press = (id, x, y, label, fn) => {
    items.push({ id, x, y });
    return {
      role: "button", tabIndex: 0, "data-item": id, "aria-label": label, onClick: fn,
      onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); return; }
        const next = neighbour(items, { id, x, y }, e.key);
        if (next) { e.preventDefault(); root.current?.querySelector<SVGGElement>(`[data-item="${CSS.escape(next.id)}"]`)?.focus(); }
      },
      onFocus: () => setEntry(id),
    };
  };

  /** A machine: its plate, how far it is open or turned up as a bar along the plate's foot, and its words. */
  const machine = (v: DeviceView, at: PlateSpot) => {
    const { x, y, size, text } = at, half = size / 2, w = words[v.target]!;
    const under = text.anchor === "middle", live = connected && v.on && !v.check;
    const turn = live && v.target === "ventilation_fan" ? { animationDuration: `${Math.max(0.7, 3.2 - (v.percent ?? 0) / 40)}s` } : undefined;
    const said = [v.state, v.detail, v.mode].filter(Boolean).join(", ");
    const px = v.sensor ? 20 : 22;
    return (
      <g key={v.key} className={`con-equipment-dev ${v.on ? "is-on" : ""} ${v.check ? "is-check" : v.known ? "" : "is-silent"} ${v.progress?.state === "settling" ? "is-settling" : ""} ${selected === v.key ? "is-selected" : ""}`} aria-pressed={selected === v.key} {...press(v.target, x, y, said ? `${v.name}: ${said}` : v.name, () => onDevice(v))}>
        <rect {...boxOf(at.hit)} className="con-equipment-hit" />
        <rect x={x - half} y={y - half} width={size} height={size} className="con-equipment-plate" />
        <g transform={`translate(${x - px / 2} ${y - px / 2 - (v.percent !== null ? 2 : 0)})`} aria-hidden="true">
          <g className={live ? MOTION[v.target] : undefined} style={turn}><path d={iconPath(v.icon as IconName)} transform={`scale(${px / 24})`} className="con-equipment-icon" /></g>
        </g>
        {v.percent !== null && <rect x={x - half + 4} y={y + half - 7} width={((size - 8) * v.percent) / 100} height={3} className="con-equipment-level" aria-hidden="true" />}
        {v.progress?.state === "differs"
          ? <g className="con-equipment-differs" aria-hidden="true"><rect x={x + half - 11} y={y - half - 7} width={18} height={18} /><text x={x + half - 2} y={y - half + 7} textAnchor="middle">≠</text></g>
          : v.check && !v.sensor ? <rect x={x + half - 7} y={y - half - 3} width={10} height={10} className="con-equipment-flag" aria-hidden="true" /> : null}
        {(!v.sensor || !tags.air) && (
          <g aria-hidden="true">
            <text x={text.x} y={text.y} textAnchor={text.anchor} className="con-equipment-name">{w.name}{w.mark && !under && <tspan className="con-equipment-mark" dx="5">{w.mark}</tspan>}</text>
            <text x={text.x} y={text.y + LINE} textAnchor={text.anchor} className="con-equipment-value">{w.state}</text>
            {w.mark && under && <text x={text.x} y={text.y + LINE * 2} textAnchor="middle" className="con-equipment-mark">{w.mark}</text>}
          </g>
        )}
      </g>
    );
  };

  /** A reading where it is measured. */
  const measured = (t: TagView, at: TagSpot) => {
    const gauge = t.foot === "rule" ? readings[t.id]?.gauge : null;
    const ruleX = at.anchor === "start" ? at.x : at.anchor === "middle" ? at.x - RULE / 2 : at.x - RULE;
    const unit = t.unit && <tspan className="con-equipment-unit" dx="4">{t.unit}</tspan>;
    return (
      <g key={t.id} className={`con-equipment-tag ${t.state === "suspect" ? "is-check is-doubt" : t.state === "low" || t.state === "high" ? "is-check" : ""}`} {...press(t.id, at.hit.x + at.hit.w / 2, at.y, t.said, () => onReading(t.key))}>
        <rect {...boxOf(at.hit)} className="con-equipment-hit" />
        {t.id === "tank" && g.tank && <rect {...boxOf(g.tank)} fill="transparent" />}
        <g aria-hidden="true">
          {at.inline
            ? <text x={at.x} y={at.y} className="con-equipment-value"><tspan className="con-equipment-name">{t.name}</tspan><tspan dx="7">{t.value}</tspan>{unit}</text>
            : <><text x={at.x} y={at.y} textAnchor={at.anchor} className="con-equipment-name">{t.name}</text><text x={at.x} y={at.y + LINE} textAnchor={at.anchor} className="con-equipment-value">{t.value}{unit}</text></>}
          {!at.inline && !at.bare && t.foot && t.foot !== "rule" && <text x={at.x} y={at.foot + 10} textAnchor={at.anchor} className="con-equipment-foot">{t.foot.text}</text>}
          {gauge && (
            <g className={`con-equipment-rule ${gauge.outside ? "is-outside" : ""}`} transform={`translate(${ruleX} ${at.foot})`}>
              <rect y={4} width={RULE} height={1} className="is-line" />
              <rect x={(RULE * gauge.bandStart) / 100} y={3} width={(RULE * (gauge.bandEnd - gauge.bandStart)) / 100} height={3} className="is-band" />
              <rect x={(RULE * gauge.needle) / 100 - 2.5} y={-0.5} width={5} height={10} className="is-halo" />
              <rect x={(RULE * gauge.needle) / 100 - 1.5} width={3} height={9} className="is-needle" />
            </g>
          )}
        </g>
      </g>
    );
  };

  const drawn = ORDER.map((id) => {
    const v = of(id), t = tags[id as TagId], spot = g.tags[id as TagId];
    if (id === "beds") return <Racks key="beds" g={g} beds={beds} cropsOf={cropsOf} press={g.kind === "phone" ? null : press} onBed={onBed} />;
    if (v && plates[id]) return machine(v, plates[id]!);
    return t && spot ? measured(t, spot) : null;
  });
  const first = [entry, views.find((v) => v.key === selected)?.target, views.find((v) => v.check)?.target].find((id) => id && items.some((i) => i.id === id)) ?? items[0]?.id;
  const curtain = of("shade_curtain"), drain = g.pipes.drain[0];

  return (
    <svg width={g.w} height={g.h} role="group" aria-label={L(`${zoneName} 계통도. 화살표 키로 옮겨 다닙니다`, `${zoneName} schematic. Move with the arrow keys`)}
      ref={(el) => { el?.querySelectorAll<SVGGElement>("[data-item]").forEach((n) => { const at = n.dataset.item === first ? "0" : "-1"; if (n.getAttribute("tabindex") !== at) n.setAttribute("tabindex", at); }); }}>
      <defs>
        <pattern id="con-equipment-shade" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="con-equipment-shade-bg" /><rect width="2.4" height="6" className="con-equipment-shade-line" /></pattern>
        <pattern id="con-equipment-soil" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1" height="7" className="con-equipment-soil-line" /></pattern>
      </defs>
      <g aria-hidden="true">
        <rect y={house.ground} width={g.w} height={9} fill="url(#con-equipment-soil)" />
        <path d={`${g.outer}Z`} className="con-equipment-floor" />
        <path d={g.outer} className="con-equipment-wall is-outer" />
        <path d={g.inner} className="con-equipment-wall" />
        <line x2={g.w} y1={house.ground} y2={house.ground} className="con-equipment-ground" />
        {of("side_vent") && <SideVent g={g} open={of("side_vent")!.percent} />}
        {plates.ventilation_fan && <FanDuct g={g} at={plates.ventilation_fan} />}
        {of("roof_vent") && <RidgeVent g={g} open={of("roof_vent")!.percent} />}
        {curtain && plates.shade_curtain && (
          <>
            <line x1={plates.shade_curtain.x} x2={plates.shade_curtain.x} y1={plates.shade_curtain.y} y2={g.curtain.y} className="con-equipment-tie" />
            <rect {...boxOf(g.curtain)} className="con-equipment-track" />
            {!!curtain.percent && <rect {...boxOf(g.curtain)} width={(g.curtain.w * curtain.percent) / 100} className="con-equipment-shade" />}
          </>
        )}
        <Pipes lines={[...g.pipes.suction, ...g.pipes.supply, ...g.pipes.drain]} />
        <Pipes lines={g.pipes.chill} />
        {flows && <Flow lines={[...g.pipes.suction, ...g.pipes.supply]} />}
        {connected && of("root_zone_chiller")?.on && <Flow lines={g.pipes.chill} />}
        {drain && <PipeEnd points={drain} />}
        {g.taps.map(([x, y], i) => <rect key={i} x={x - 2.5} y={y - 2.5} width={5} height={5} className="con-equipment-tap" />)}
        <path d={g.leads.map(pipePath).join("")} className="con-equipment-tie" />
        {g.tank && <Tank at={g.tank} reading={readings.tank} />}
        {g.span.line && <path d={`M${g.span.from} ${g.span.y}H${g.span.words.x}M${g.span.words.x + g.span.words.w} ${g.span.y}H${g.span.to}M${g.span.from} ${g.span.y - 4}v8M${g.span.to} ${g.span.y - 4}v8`} className="con-equipment-dim" />}
        <text x={g.span.text.x} y={g.span.text.y} textAnchor={g.span.text.anchor} className="con-equipment-beds">{bedsText}</text>
      </g>
      {g.gaps && (
        <>
          <Difference at={g.gaps.ec} name="EC" unit=" dS/m" gap={drainGap(readings.supplyEc?.metric, readings.drainEc?.metric)} />
          <Difference at={g.gaps.ph} name="pH" unit="" gap={drainGap(readings.supplyPh?.metric, readings.drainPh?.metric)} />
        </>
      )}
      {drawn}
    </svg>
  );
}

const boxOf = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x, y: b.y, width: b.w, height: b.h });

/** The racks as they stand, a planted tier green and its plants as tall as they have grown. */
function Racks({ g, beds, cropsOf, press, onBed }: { g: Schematic; beds: FarmBed[]; cropsOf: SchematicProps["cropsOf"]; press: Press | null; onBed: (id: string) => void }) {
  const { head, tier, legs } = g.rack, side = rackSide(g.racks);
  return (
    <g>
      {beds.map((b, i) => {
        const { x, y, w, h, cx } = g.racks[i], crops = cropsOf(b.id), foot = y + h - legs;
        const said = `${place(b.label)}: ${crops.size ? L(`${crops.size}개 단 재배 중`, `${crops.size} of ${b.tiers.length} tiers planted`) : L("빈 베드", "empty")}`;
        const act = press ? press(`bed:${b.id}`, cx, y + h / 2, said, () => onBed(b.id)) : { "aria-hidden": true };
        return (
          <g key={b.id} className={`con-equipment-rack ${crops.size ? "is-planted" : ""}`} {...act}>
            <rect x={x - side} y={y} width={w + side * 2} height={h} className="con-equipment-hit" />
            <path d={`M${x + 3} ${foot}V${y + h}M${x + w - 3} ${foot}V${y + h}`} className="con-equipment-legs" />
            <rect x={x} y={y} width={w} height={h - legs} className="con-equipment-frame" />
            {[...b.tiers].sort((p, q) => q.tier - p.tier).map((t, k) => {
              const top = y + head + k * tier, base = top + tier, size = crops.get(t.tier);
              const tall = size === undefined ? 0 : (tier - 6) * Math.max(0.25, Math.min(1, size));
              return (
                <g key={t.id} aria-hidden="true">
                  {size !== undefined && <><rect x={x + 0.5} y={top} width={w - 1} height={tier} className="con-equipment-bed" /><rect x={x + 3} y={base - 1 - tall} width={w - 6} height={tall} className="con-equipment-crop" /></>}
                  <line x1={x} x2={x + w} y1={Math.round(top) + 0.5} y2={Math.round(top) + 0.5} className={k ? "con-equipment-shelf" : "con-equipment-shelf is-top"} />
                </g>
              );
            })}
            {w >= 17 && <text x={cx} y={y + 15} textAnchor="middle" className="con-equipment-num" aria-hidden="true">{b.label.match(/\d+/)?.[0] ?? place(b.label)}</text>}
          </g>
        );
      })}
    </g>
  );
}

/** The flap on the ridge at the angle it is reported to stand at, the arc it can travel, and a lead from its plate. Nothing reported: an outline, claiming no angle. */
function RidgeVent({ g, open: said }: { g: Schematic; open: number | null }) {
  const open = said ?? 0;
  const { cx, ridge } = g.house, { length, slope } = g.vent, at = g.plates.roof_vent;
  const shut = flapTip(g, 0), far = flapTip(g, 100), tip = flapTip(g, open);
  return (
    <>
      <rect x={6} y={-1.5} width={length - 6} height={7} transform={`translate(${cx} ${ridge}) rotate(${slope})`} className="con-equipment-floor" />
      <path d={`M${shut[0]} ${shut[1]}A${length} ${length} 0 0 0 ${far[0]} ${far[1]}`} className="con-equipment-travel" />
      {at && <path d={`M${at.x - at.size / 2} ${at.y}H${tip[0] + 8}L${tip[0]} ${tip[1]}`} className="con-equipment-tie" />}
      <rect y={-2.5} width={length} height={5} transform={`translate(${cx} ${ridge}) rotate(${slope - (VENT_TRAVEL * open) / 100})`} className={said === null ? "con-equipment-flap is-unknown" : "con-equipment-flap"} />
    </>
  );
}

/** The opening in the wall: the shut part solid, the open part left clear at the foot. */
function SideVent({ g, open: said }: { g: Schematic; open: number | null }) {
  const open = said ?? 0;
  const { x, top, bottom } = g.sideVent, at = g.plates.side_vent, shut = ((bottom - top) * (100 - open)) / 100;
  return (
    <>
      <rect x={x - 2} y={top} width={8} height={bottom - top} className="con-equipment-floor" />
      {open > 0 && <line x1={x + 2} x2={x + 2} y1={top + shut + 2} y2={bottom} className="con-equipment-travel" />}
      <rect x={x - 0.5} y={top} width={5} height={shut} className={said === null ? "con-equipment-flap is-unknown" : "con-equipment-flap"} />
      <path d={`M${x - 3} ${top}h10M${x - 3} ${bottom}h10`} className="con-equipment-dim" />
      {at && <line x1={at.x < x ? at.x + at.size / 2 : at.x - at.size / 2} x2={at.x < x ? x - 0.5 : x + 4.5} y1={at.y} y2={at.y} className="con-equipment-tie" />}
    </>
  );
}

/** The fan's box through the wall. */
function FanDuct({ g, at }: { g: Schematic; at: PlateSpot }) {
  const wall = g.house.right, out = at.x > wall, edge = out ? at.x - at.size / 2 : at.x + at.size / 2;
  return (
    <>
      <rect x={wall - 5} y={at.y - 12} width={6} height={24} className="con-equipment-floor" />
      <path d={`M${out ? wall - 4 : edge} ${at.y - 12}H${out ? edge : wall}M${out ? wall - 4 : edge} ${at.y + 12}H${out ? edge : wall}`} className="con-equipment-wall" />
    </>
  );
}

function Pipes({ lines }: { lines: Pt[][] }) {
  if (!lines.length) return null;
  const d = lines.map(pipePath).join("");
  return <><path d={d} className="con-equipment-pipe" /><path d={d} className="con-equipment-bore" /></>;
}

/** Water on its way: dashes that run, or still arrowheads for a reader who asked for no motion. */
function Flow({ lines }: { lines: Pt[][] }) {
  return (
    <g className="con-equipment-flow">
      <path d={lines.map(pipePath).join("")} />
      {lines.flatMap((p) => arrowsAlong(p)).map((a, i) => <path key={i} d="M-4 -4L4 0L-4 4Z" transform={`translate(${a.x} ${a.y}) rotate(${a.angle})`} className="is-arrow" />)}
    </g>
  );
}

/** The drain goes on to somewhere the farm has not registered: the pipe is broken off, as on a drawing. */
function PipeEnd({ points }: { points: Pt[] }) {
  const [x, y] = points[points.length - 1], way = x < points[points.length - 2][0] ? -1 : 1;
  return <path d={`M${x + 3 * way - 3} ${y + 7}l6 -14M${x + 8 * way - 3} ${y + 7}l6 -14`} className="con-equipment-dim" />;
}

function Tank({ at, reading: r }: { at: { x: number; y: number; w: number; h: number }; reading: Reading | undefined }) {
  const level = r && r.state !== "suspect" && Number.isFinite(r.value) ? Math.max(0, Math.min(100, r.value)) : null;
  const inner = at.h - 6, y = (p: number) => at.y + 3 + inner * (1 - p / 100);
  return (
    <g className={`con-equipment-tank ${r ? "" : "is-unknown"}`}>
      <rect {...boxOf(at)} className="is-wall" />
      {level !== null && <><rect x={at.x + 3} y={y(level)} width={at.w - 6} height={(inner * level) / 100} className="is-water" /><line x1={at.x + 3} x2={at.x + at.w - 3} y1={y(level)} y2={y(level)} className="is-surface" /></>}
      {r && <path d={[25, 50, 75].map((p) => `M${at.x + 3} ${y(p)}h${p === 50 ? 10 : 6}`).join("")} className="is-marks" />}
    </g>
  );
}

/** What the drain reads over the supply, written on a dimension line between the two. */
function Difference({ at, name, unit, gap }: { at: Gap; name: string; unit: string; gap: ReturnType<typeof drainGap> }) {
  if (!gap) return null;
  const { x, top, bottom } = at, mid = (top + bottom) / 2, hold = gap === "hold";
  const said = hold ? L(`${name} 차이 계산 보류, 센서 확인`, `${name} difference on hold, check sensor`) : L(`배액에서 공급을 뺀 ${name} ${gap.text}${unit}`, `Drain minus supply, ${name} ${gap.text}${unit}`);
  return (
    <g role="img" aria-label={said} className="con-equipment-gap">
      <title>{said}</title>
      <path d={`M${x} ${top}V${mid - 19}M${x} ${mid + 20}V${bottom}M${x - 4} ${top}h8M${x - 4} ${bottom}h8`} className="con-equipment-dim" />
      <text x={x} y={mid - 4} textAnchor="middle" className="con-equipment-name">{L("차이", "Diff.")}</text>
      <text x={x} y={mid + 13} textAnchor="middle" className={hold ? "con-equipment-foot is-check" : "con-equipment-value"}>{hold ? L("계산 보류", "On hold") : gap.text}</text>
    </g>
  );
}
