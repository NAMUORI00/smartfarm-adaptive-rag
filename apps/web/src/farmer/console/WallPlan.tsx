import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CropCycle, FarmLayout } from "../../farm-spatial";
import type { DashboardSnapshot } from "../../types";
import type { BriefItem } from "../ai-brief";
import { loadDemoCameras } from "../demo-cameras";
import type { DemoCameraManifest } from "../demo-cameras";
import { iconPath } from "../FarmIcon";
import type { IconName } from "../FarmIcon";
import { bedCrop, bedTiers, planZones } from "../FarmPlan";
import { bedNo, L, place, term } from "../i18n";
import { gridOf, labelWidth } from "./plan-geometry";
import { apart, wallPlanGeometry, wallSpot, zoneCorners } from "./wall-state";
import type { WallSpot } from "./wall-state";

/** The size of a box as laid out, followed while it changes. */
export function useBox<T extends HTMLElement>() {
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


/**
 * The house again, large enough to read from across the room: which beds are
 * planted and with what, which harvest is due, where an alert stands, and the
 * three numbered places of the list beside it. Drawn as the plan of the first
 * screen draws it: the same walls, door, borders, plates and marks. Nothing on
 * it can be pressed.
 */
export function WallPlan({ layout, snapshot, connected, cycles, plantScales, brief, u, edge }: {
  layout: FarmLayout; snapshot: DashboardSnapshot | null; connected: boolean; cycles: CropCycle[]; plantScales: Record<string, number>; brief: BriefItem[]; u: number; /** The page's margin, in units: the walls stand on it. */ edge: number;
}) {
  const [ref, box] = useBox<HTMLDivElement>();
  // Where the example cameras hang; the workspace has already loaded this list.
  const [cameras, setCameras] = useState<DemoCameraManifest["cameras"]>([]);
  useEffect(() => { let on = true; void loadDemoCameras().then((m) => { if (on && m) setCameras(m.cameras); }); return () => { on = false; }; }, []);
  const grid = useMemo(() => gridOf(layout), [layout]);
  const corners = useMemo(() => zoneCorners(layout), [layout]);
  return (
    <div ref={ref} className={`con-wall-plan ${connected ? "" : "is-stale"}`}>
      {box && box.w > 0 && box.h > 0 && draw(box.w, box.h)}
    </div>
  );

  function draw(w: number, h: number) {
    const size = (n: number) => Math.max(13, n * u);
    const num = size(1.7), crops = new Map(layout.beds.map((b) => [b.id, bedCrop(cycles, b.id)] as const));
    const dues = [...crops.values()].flatMap((c) => (c.harvest ? [c.harvest.short] : [])), widest = (s: number) => Math.max(0, ...dues.map((t) => labelWidth(t, s)));
    const plan = (headLines: 1 | 2) => wallPlanGeometry(w, h, u, grid.cols, grid.rows, headLines, widest(size(1.15)) + u * 0.6, edge), flat = plan(1);
    // Over the tiers the harvest tag stands in the number's line where there is room for both, else in a line of its own.
    const oneLine = labelWidth("88", num) + labelWidth(L("번", ""), num) + widest(size(1.15)) + u * 2.2 <= flat.rackW;
    const { house, cellW, cellH, rackW, rackH, stacked, numW, headH, tierH, aisle } = flat.stacked && dues.length > 0 && !oneLine ? plan(2) : flat;
    const trayW = rackW - numW, headW = stacked ? rackW : numW, room = stacked ? headH : rackH, beside = stacked && oneLine;
    // The number and, under it, the harvest tag: one block in the middle of its part of the rack. In one line, the tag stands at the right.
    // All tags have one size; where the longest does not fit, every bed that is due has the plain harvest mark instead.
    const cap = num * 0.72, gap = u * 0.4, block = (s: number) => (beside ? Math.max(cap, s * 1.42) : cap + gap + s * 1.42);
    const tag = [1.15, 1.05, 0.95].map(size).find((s) => widest(s) <= headW - u * 0.55 && block(s) <= room - u * 0.4) ?? 0, tagH = tag * 1.42;
    const mark = size(1.5), col = (c: number) => house.x + c * cellW, row = (r: number) => house.y + r * cellH;
    const zones = planZones({ layout, snapshot, connected, progress: {} });
    const zoneAt = new Map(layout.beds.map((b) => { const c = grid.cell.get(b.id)!; return [`${c.col}:${c.row}`, b.zone_id] as const; }));
    const spots = new Map<string, WallSpot>();
    const icon = (name: IconName, x: number, y: number, s: number, className: string) => <path d={iconPath(name)} transform={`translate(${x - s / 2} ${y - s / 2}) scale(${s / 24})`} className={`con-wall-icon ${className}`} />;

    const borders = [...zoneAt].flatMap(([k, z]) => {
      const [c, r] = k.split(":").map(Number), right = zoneAt.get(`${c + 1}:${r}`), below = zoneAt.get(`${c}:${r + 1}`);
      return [
        right && right !== z && <line key={`${k}r`} x1={col(c + 1)} y1={row(r)} x2={col(c + 1)} y2={row(r + 1)} className="con-wall-border" />,
        below && below !== z && <line key={`${k}b`} x1={col(c)} y1={row(r + 1)} x2={col(c + 1)} y2={row(r + 1)} className="con-wall-border" />,
      ];
    });

    // Crop names only where every planted tier can carry one, in one wording for all; the lists beside name what is due.
    const word = size(1.15), nameRoom = trayW - u * 0.7, growing = cycles.filter((c) => c.status === "growing" && grid.cell.has(c.bed_id));
    const wordings = [(c: CropCycle) => L(`${term(c.cultivar || c.crop)} ${c.remaining_count}포기`, `${term(c.cultivar || c.crop)}, ${c.remaining_count}`), (c: CropCycle) => term(c.cultivar || c.crop)];
    const says = tierH >= word * 1.05 ? wordings.find((w) => growing.every((c) => labelWidth(w(c), word) <= nameRoom)) : undefined;

    const racks = layout.beds.map((b) => {
      const c = grid.cell.get(b.id)!, x = col(c.col) + (cellW - rackW) / 2, y = row(c.row) + aisle;
      const tiers = bedTiers(cycles, b.id, plantScales), { planted, harvest } = crops.get(b.id)!, no = bedNo(b.label);
      const tagText = harvest && tag ? harvest.short : "", tagW = beside ? labelWidth(tagText, tag) + u * 0.6 : headW - u * 0.4;
      const base = y + (room - (tagText && !beside ? block(tag) : cap)) / 2 + cap, tagX = beside ? x + rackW - tagW - u * 0.4 : x + u * 0.2, tagY = beside ? y + (headH - tagH) / 2 : base + gap;
      // Without room for its words the mark stands beside the number, and the two share the middle.
      const numberW = labelWidth(no, num), pair = harvest && !tagText && !beside ? mark + u * 0.3 : 0, numX = beside ? x + u * 0.5 : x + (headW - pair) / 2;
      spots.set(`bed:${b.id}`, { x: x + rackW - u * 1.05, y: y - u * 1.25 });
      return (
        <g key={b.id} className={`con-wall-bed ${planted ? "is-planted" : "is-empty"}`}>
          <rect x={x} y={y} width={rackW} height={rackH} className="con-wall-rack" />
          {[4, 3, 2, 1].map((tier, i) => {
            const plant = tiers.get(tier), ty = y + headH + i * tierH, cycle = growing.find((v) => v.bed_id === b.id && v.tier === tier), words = cycle && says ? says(cycle) : "";
            return (
              <g key={tier}>
                {plant !== undefined && <rect x={x + numW} y={ty} width={trayW} height={tierH} className="con-wall-tray" />}
                {plant !== undefined && <rect x={x + numW} y={ty} width={trayW * Math.max(0.12, Math.min(1, plant))} height={tierH} className="con-wall-crop" />}
                {(i > 0 || stacked) && <line x1={x + numW} x2={x + rackW} y1={ty} y2={ty} className="con-wall-shelf" />}
                {words && <text x={x + numW + u * 0.4} y={ty + tierH / 2 + word * 0.36} style={{ fontSize: word }} className="con-wall-words">{words}</text>}
              </g>
            );
          })}
          {!stacked && <line x1={x + numW} x2={x + numW} y1={y} y2={y + rackH} className="con-wall-shelf" />}
          <text x={numX} y={base} textAnchor={beside ? "start" : "middle"} style={{ fontSize: num }} className="con-wall-num">{no}</text>
          {tagText && (
            <g className={`con-wall-tag is-${harvest!.tone}`}>
              <rect x={tagX} y={tagY} width={tagW} height={tagH} />
              <text x={tagX + tagW / 2} y={tagY + tagH / 2 + tag * 0.36} textAnchor="middle" style={{ fontSize: tag }}>{tagText}</text>
            </g>
          )}
          {harvest && !tagText && icon("harvest", beside ? x + headW - mark * 0.8 : numX + (numberW + pair) / 2 + u * 0.15, base - cap / 2, mark, `is-harvest-${harvest.tone}`)}
          <rect x={x} y={y} width={rackW} height={rackH} className="con-wall-frame" />
        </g>
      );
    });

    // Only the cameras the list points to; the rest have nothing to say from here.
    const top = brief.slice(0, 3), pinned = new Set(top.flatMap((i) => (i.anchor?.kind === "camera" ? [i.anchor.cameraId] : [])));
    const taken: { left: number; right: number; top: number; bottom: number }[] = [];
    const eyes = cameras.filter((c) => pinned.has(c.id)).map((c) => {
      // On the wall it hangs from, clear of the racks; its number stands on the side the house is on.
      const s = u * 2.1, x = Math.max(house.x, Math.min(house.x + house.w, col(c.col)));
      const y = c.row <= 0 ? house.y : c.row >= grid.rows ? house.y + house.h + u * 0.5 : row(c.row) + aisle / 2, inward = x > w / 2 ? -1 : 1;
      spots.set(`camera:${c.id}`, { x: x + s * 1.02 * inward, y });
      taken.push({ left: x - s * (inward < 0 ? 1.6 : 0.5), right: x + s * (inward < 0 ? 0.5 : 1.6), top: y - s / 2, bottom: y + s / 2 });
      return <g key={c.id} className="con-wall-eye"><rect x={x - s / 2} y={y - s / 2} width={s} height={s} />{icon("camera", x, y, s * 0.68, "")}</g>;
    });

    // The numbers, side by side, and as far to the right as one may stand.
    const side = u * 2.1, pinSize = size(1.4), step = side * 1.08, last = w - u * 0.2, run = (n: number) => (n ? u * 0.45 + side + (n - 1) * step : 0);

    // A thermometer in doubt hangs where it hangs on the first screen's plan; one that reads well says so in the table.
    const sensors = zones.map(({ zone, devices }) => {
      const d = devices.find((v) => v.target === "air_temperature_sensor_reset" && v.tone === "attention"), at = corners.get(zone.id);
      if (!d || !at) return null;
      const upper = at.row === 0, c = upper ? (cellW < u * 6 ? 0 : 1) : Math.max(0, grid.cols - 2), r = Math.max(grid.rows > 1 ? 1 : 0, upper ? 1 : grid.rows - 1);
      const s = Math.max(13, Math.min(u * 1.25, (aisle - u * 0.2) / 1.6)), hgt = s * 1.6, text = L("센서 확인", "Check sensor"), wide = labelWidth(text, s) + s * 2.1;
      const x = Math.min(col(Math.min(c, grid.cols - 1)) + (cellW - rackW) / 2, last - wide - run(1)), y = row(Math.min(r, grid.rows - 1)) + (aisle - hgt) / 2;
      spots.set(`device:${d.key}`, { x: x + wide + u * 1.5, y: y + hgt / 2 });
      return (
        <g key={zone.id} className="con-wall-sensor">
          <rect x={x} y={y} width={wide} height={hgt} />
          {icon("temperature", x + s * 0.95, y + hgt / 2, s * 1.25, "is-warn")}
          <text x={x + s * 1.75} y={y + hgt / 2 + s * 0.36} style={{ fontSize: s }}>{text}</text>
        </g>
      );
    });

    // What has no place of its own is numbered beside its zone's name, and there the alerts are only counted where the words leave no room.
    const atZone = top.flatMap((i) => (i.anchor && !wallSpot(i.anchor, spots) ? [i.anchor.zoneId] : []));
    const plates = zones.map(({ zone, mark }) => {
      const at = corners.get(zone.id);
      if (!at) return null;
      const s = Math.max(13, Math.min(u * 1.35, (aisle - u * 0.2) / 1.55)), hgt = s * 1.55, name = place(zone.label), nameW = labelWidth(name, s) + u * 1.1;
      const y = row(at.row) + (aisle - hgt) / 2, edge = col(at.col) + (cellW - rackW) / 2, pinsW = run(atZone.filter((z) => z === zone.id).length);
      const wordings = !mark ? [""] : mark.count ? [L(`경보 ${mark.count}`, `${mark.count} ${mark.count === 1 ? "alert" : "alerts"}`), `${mark.count}`] : [L("값 확인", "Check values"), L("확인", "Check")];
      const markW = (words: string) => (words ? labelWidth(words, s) + u : 0), alarm = wordings.find((t) => edge + nameW + markW(t) + pinsW <= last) ?? wordings.at(-1)!, alarmW = markW(alarm);
      const x = Math.max(edge, ...taken.filter((t) => t.left < edge + nameW + alarmW && t.right > edge && t.top < y + hgt && t.bottom > y).map((t) => t.right + u * 0.5));
      spots.set(`zone:${zone.id}`, { x: x + nameW + alarmW + u * 1.5, y: row(at.row) + aisle / 2 });
      return (
        <g key={zone.id} className="con-wall-plate">
          <rect x={x} y={y} width={nameW} height={hgt} className="con-wall-zone" />
          <text x={x + nameW / 2} y={y + hgt / 2 + s * 0.36} textAnchor="middle" style={{ fontSize: s }}>{name}</text>
          {mark && <><rect x={x + nameW} y={y} width={alarmW} height={hgt} className={`con-wall-mark is-${mark.tone}`} /><text x={x + nameW + alarmW / 2} y={y + hgt / 2 + s * 0.36} textAnchor="middle" style={{ fontSize: s }} className={`is-${mark.tone}`}>{alarm}</text></>}
        </g>
      );
    });

    /* The sliding door by the entrance camera, as on the first screen: a gap in both walls and two leaves. */
    const k = u * 0.075, sill = house.y + house.h, door = { x: col(0.62) - k * 20, w: k * 40 };
    const planted = layout.beds.filter((b) => crops.get(b.id)!.planted).map((b) => bedNo(b.label)).join(", ");
    const pins = apart(top.flatMap((item) => { const at = item.anchor && wallSpot(item.anchor, spots); return at && item.no ? [{ id: item.id, rank: item.no, tone: item.tone, x: at.x, y: at.y }] : []; }), step, last);
    return (
      <svg width={w} height={h} role="img" aria-label={planted ? L(`배치도. 심은 베드 ${planted}`, `Plan. Planted beds: ${planted}`) : L("배치도", "Plan")}>
        <rect x={house.x} y={house.y} width={house.w} height={house.h} className="con-wall-floor" />
        {borders}
        <rect x={house.x} y={house.y} width={house.w} height={house.h} className="con-wall-line" />
        <rect x={house.x - u * 0.3} y={house.y - u * 0.3} width={house.w + u * 0.6} height={house.h + u * 0.6} className="con-wall-line is-outer" />
        <rect x={door.x} y={sill - k} width={door.w} height={k * 6} className="con-wall-gap" />
        <path d={`M${door.x} ${sill - k}v${k * 6}M${door.x + door.w} ${sill - k}v${k * 6}M${door.x + k * 2} ${sill + k}h${door.w - k * 14}M${door.x + k * 12} ${sill + k * 3}h${door.w - k * 14}`} className="con-wall-line is-outer" />
        {racks}{plates}{sensors}{eyes}
        {pins.map((p) => (
          <g key={p.id} className={`con-wall-pin is-${p.tone}`}>
            <rect x={p.x - side / 2} y={p.y - side / 2} width={side} height={side} />
            <text x={p.x} y={p.y + pinSize * 0.36} textAnchor="middle" style={{ fontSize: pinSize }}>{p.rank}</text>
          </g>
        ))}
      </svg>
    );
  }
}
