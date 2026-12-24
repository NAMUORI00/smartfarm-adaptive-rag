import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { FarmIcon, iconPath } from "../FarmIcon";
import type { IconName } from "../FarmIcon";
import { getLang, L } from "../i18n";
import { plants } from "./crop-geometry";
import { grown, houseGeometry, LEGS, PLATE, shelfGeometry, SOIL, TIERS } from "./landing-house";
import type { House, Pt } from "./landing-house";

/** How the figure is laid out, said by its style sheet: names beside the machines, names under them, or the layers on top of each other. */
type Layout = "wide" | "narrow" | "stack";
const HEIGHT: Record<Layout, number> = { wide: 268, narrow: 232, stack: 218 };
/** Room beside a machine for a name and two lines under it. */
const WORDS = 56;

type Place = { layout: Layout; shelf: number; house: number; index: number; camera: number; thermometer: number; command: number };
const FIRST: Place = { layout: "wide", shelf: 0, house: 0, index: 40, camera: 40, thermometer: 40, command: 40 };

const path = (points: readonly Pt[]) => points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");

/**
 * What the whole figure stands on, drawn as it stands: the growing guides on
 * their shelf and the greenhouse cut across. The pictures and the readings
 * leave from the camera and the thermometer in it, along the very lines the
 * layers above are joined by, and the commands come down to its machines. No
 * value and no state is shown.
 */
export function Site() {
  const lang = getLang();
  const shelf = useRef<HTMLDivElement>(null), house = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<Place>(FIRST);
  useLayoutEffect(() => {
    const a = shelf.current, b = house.current, figure = b?.closest<HTMLElement>(".con-land-arch");
    if (!a || !b || !figure) return;
    const read = () => {
      const layout = (getComputedStyle(figure).getPropertyValue("--land-figure").trim() || "wide") as Layout;
      // The arrows above are placed by the style sheet; the drawing takes them from there.
      const line = (name: string, from: DOMRect) => {
        const el = figure.querySelector(`[data-line="${name}"]`);
        return el ? Math.round(el.getBoundingClientRect().left - from.left) : 40;
      };
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const next: Place = {
        layout, shelf: Math.floor(ra.width), house: Math.floor(rb.width),
        index: line("index", ra), camera: line("frames", rb), thermometer: line("readings", rb), command: line("command", rb),
      };
      setAt((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(figure);
    return () => watch.disconnect();
    // English names are longer and may stand elsewhere.
  }, [lang]);
  const h = HEIGHT[at.layout], wide = at.layout === "wide";
  const g = useMemo(
    () => (at.house > 0 ? houseGeometry({ w: at.house, h, camera: at.camera, thermometer: at.thermometer, command: at.command, words: wide ? WORDS : 0, sky: at.layout === "stack" ? 24 : 8 }) : null),
    [at, h, wide],
  );
  const beside = (from: number, to: number) => (wide && g ? { left: from + PLATE / 2 + 10, top: g.camera[1] - PLATE / 2 - 1, maxWidth: Math.max(80, to - from - PLATE / 2 - 18) } : undefined);
  return (
    <>
      <div className="con-land-shelf">
        <div className="con-land-draw" ref={shelf} style={at.layout === "stack" ? undefined : { height: h }}>{at.shelf > 0 && <Shelf w={at.shelf} h={h} layout={at.layout} index={at.index} />}</div>
        <Part style={wide ? { left: at.index + 14, top: h - SHELF - 74, maxWidth: Math.max(120, at.shelf - at.index - 20) } : undefined} icon="book" name={L("재배 문헌", "Growing guides")} sub={L("재배 매뉴얼, 기술 자료, 농장 작업 기준", "manuals, technical guides, farm SOPs")} />
      </div>
      <div className="con-land-house">
        <div className="con-land-draw" ref={house} style={{ height: h }}>{g && <Greenhouse g={g} />}</div>
        <Part style={beside(at.camera, at.thermometer - PLATE / 2)} icon="camera" name={L("재배실 카메라", "Greenhouse cameras")} sub={L("베드와 통로 촬영", "beds and aisles")} />
        <Part style={beside(at.thermometer, at.command)} icon="temperature" name={L("센서와 설비", "Sensors and equipment")} sub={L("환경 센서, 냉난방과 관수 설비", "climate sensors, control equipment")} />
      </div>
    </>
  );
}

function Part({ icon, name, sub, style }: { icon: IconName; name: string; sub: string; style?: { left: number; top: number; maxWidth?: number } }) {
  return <p className={`con-land-part ${style ? "is-beside" : ""}`} style={style}><b><FarmIcon name={icon} />{name}</b><span>{sub}</span></p>;
}

/** The shelf's height above the ground in the wide figure. */
const SHELF = 132;

function Shelf({ w, h, layout, index }: { w: number; h: number; layout: Layout; index: number }) {
  const stack = layout === "stack", height = stack ? 84 : h, base = stack ? 83 : h - SOIL - 1;
  const tall = stack ? 82 : layout === "wide" ? SHELF : 156, top = base - tall;
  const width = stack ? w : Math.min(w, 420);
  const s = useMemo(() => shelfGeometry({ x: 1, y: top, w: width - 2, h: tall }, stack ? 2 : layout === "wide" ? 3 : 4), [width, top, tall, stack, layout]);
  return (
    <svg width={w} height={height} aria-hidden="true" focusable="false">
      {!stack && <path d={`M${index} ${top}V0`} className="con-land-signal" />}
      <rect x={s.frame.x} y={s.frame.y} width={s.frame.w} height={s.frame.h} className="con-land-h-case" />
      {s.books.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} className={`con-land-h-book is-${b.tone}`} transform={b.lean ? `rotate(14 ${b.x} ${b.y + b.h})` : undefined} />
      ))}
      {s.boards.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} className="con-land-h-board" />)}
      <path d={`M${s.frame.x} ${s.frame.y}V${base}M${s.frame.x + s.frame.w} ${s.frame.y}V${base}`} className="con-land-h-post" />
      {!stack && <line x1={0} x2={w} y1={base} y2={base} className="con-land-h-ground" />}
    </svg>
  );
}

function Greenhouse({ g }: { g: House }) {
  const plate = ([x, y]: Pt, icon: IconName) => (
    <g key={icon}>
      <rect x={x - PLATE / 2 + 0.5} y={y - PLATE / 2 + 0.5} width={PLATE - 1} height={PLATE - 1} className="con-land-h-plate" />
      <path d={iconPath(icon)} transform={`translate(${x - 11} ${y - 11}) scale(${22 / 24})`} className="con-land-h-icon" />
    </g>
  );
  const duct = g.fan[1];
  return (
    <svg width={g.w} height={g.h} aria-hidden="true" focusable="false">
      <defs>
        <pattern id="con-land-soil" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1" height="7" className="con-land-h-soil" /></pattern>
        <marker id="con-land-head" viewBox="0 0 8 10" refX="8" refY="5" markerWidth="8" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 5L0 10Z" className="con-land-head" /></marker>
      </defs>
      <rect y={g.ground} width={g.w} height={SOIL} fill="url(#con-land-soil)" />
      <path d={`${g.outer}Z`} className="con-land-h-floor" />
      <path d={`${path(g.view)}Z`} className="con-land-h-view" />
      <Racks g={g} />
      <path d={`M${g.rail.x1} ${g.rail.y}H${g.rail.x2}M${g.rail.x1} ${g.rail.y + 3}H${g.rail.x2}`} className="con-land-h-rail" />
      <path d={g.outer} className="con-land-h-wall is-outer" />
      <path d={g.inner} className="con-land-h-wall" />
      {/* The wall is open where the fan blows through it. */}
      <path d={`M${g.right - 6} ${duct - 12}H${g.right + 8}V${duct + 12}H${g.right - 6}Z`} className="con-land-h-floor" />
      <path d={`M${g.right - 4} ${duct - 12}H${g.right + 8}M${g.right - 4} ${duct + 12}H${g.right + 8}`} className="con-land-h-wall" />
      <line x2={g.w} y1={g.ground} y2={g.ground} className="con-land-h-ground" />
      <path d={path(g.command.bus)} className="con-land-signal" />
      {g.command.branches.map((b, i) => <path key={i} d={path(b)} className="con-land-signal" markerEnd="url(#con-land-head)" />)}
      <path d={g.pipe.map(path).join("")} className="con-land-h-pipe" />
      <path d={g.pipe.map(path).join("")} className="con-land-h-bore" />
      {g.rising.map((r, i) => <path key={i} d={path(r)} className="con-land-signal" />)}
      <rect x={g.camera[0] - 8} y={g.rail.y - 2} width={16} height={8} className="con-land-h-hanger" />
      {plate(g.camera, "camera")}{plate(g.thermometer, "temperature")}{plate(g.fan, "fan")}{plate(g.chiller, "snow")}{plate(g.pump, "water")}
    </svg>
  );
}

/** Raised beds from the side: posts, four shelves with a bag of substrate on each, and the crop. */
function Racks({ g }: { g: House }) {
  const BAG = 5;
  let frames = "", shelves = "", bags = "", stems = "", leaves = "";
  g.racks.forEach((r, i) => {
    frames += `M${r.x + 0.5} ${g.ground}V${r.y + 0.5}H${r.x + r.w - 0.5}V${g.ground}`;
    for (let t = 0; t < TIERS; t += 1) {
      const floor = g.ground - LEGS - t * g.tierH;
      shelves += `M${r.x} ${floor}h${r.w}`;
      bags += `M${r.x + 4} ${floor - BAG}h${r.w - 8}v${BAG}h${8 - r.w}z`;
      const p = plants(Math.max(3, Math.round((r.w - 10) / 11)), r.x + 5, r.w - 10, floor - BAG, (g.tierH - BAG - 6) * grown(i, t));
      stems += p.stems;
      leaves += p.leaves;
    }
  });
  return (
    <>
      <path d={frames} className="con-land-h-frame" />
      <path d={bags} className="con-land-h-bag" />
      <path d={shelves} className="con-land-h-deck" />
      <path d={stems} className="con-land-h-stem" />
      <path d={leaves} className="con-land-h-leaf" />
    </>
  );
}
