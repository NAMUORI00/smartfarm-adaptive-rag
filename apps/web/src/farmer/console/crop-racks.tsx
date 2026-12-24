import { memo, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode, RefObject } from "react";
import type { FarmBed, FarmLayout } from "../../farm-spatial";
import { L, place, term } from "../i18n";
import { bag, BAG, BEAM, nextCell, PLANT_MIN, plants, POST, rackSheet, racksFit, rackX, sprouts } from "./crop-geometry";
import type { RackSheet } from "./crop-geometry";
import { bedShort, cropText, dayText, daysText, growthShare, harvestAgenda, kgText, nameText, periodText, recordDay, slotId, spotText } from "./crop-rows";
import type { CropRow } from "./crop-rows";
import type { CropGo } from "./crop-summary";
import { capital } from "./log-words";
import { bedRange } from "./Plan";
import { fitting, labelWidth } from "./plan-geometry";
import type { ReadState } from "./record-state";

/**
 * Every rack of the farm from the side, zone by zone, with its shelves in the
 * order they stand: the top one at the top. A planted tier shows its bags and
 * as many plants as are left; an empty one is a bare shelf. Plants whose
 * growth was written down are filled, the rest are outlined because their height
 * only follows the planting date, and with no basis at all they are bare stems.
 * One tab stop enters the racks and the arrow keys walk the tiers. Where the racks do not fit, the beds are listed with a
 * bar for each tier.
 */
type Zone = { id: string; label: string; beds: FarmBed[]; /** Top shelf first. */ tiers: number[] };
type Pointed = { id: string; left: number; top: number; right: number; bottom: number };
type Slot = { bed: FarmBed; tier: number };

const PAD_L = 20, PAD_R = 16;
/** A zone's name row over its racks (lower on a low screen), and what stands under the last zone. */
const headOf = (height: number) => (height < 720 ? 34 : 46), UNDER = 10;
const tierText = (tier: number) => L(`${tier}단`, `T${tier}`);

function zonesOf(layout: FarmLayout): Zone[] {
  return layout.zones.map((z) => {
    const beds = layout.beds.filter((b) => b.zone_id === z.id);
    return { id: z.id, label: z.label, beds, tiers: [...new Set(beds.flatMap((b) => b.tiers.map((t) => t.tier)))].sort((a, b) => b - a) };
  }).filter((z) => z.beds.length > 0 && z.tiers.length > 0);
}

export function Racks({ layout, rows, scales, width, height, read, unknown, go }: {
  layout: FarmLayout; rows: CropRow[]; scales: Record<string, number>; width: number; height: number;
  /** Whether the crop records have come. The racks stand all the same, and no tier is called empty before they have. */
  read: ReadState; /** No crop is known of. */ unknown: boolean; go: CropGo;
}) {
  const waiting = read !== "ready";
  const root = useRef<HTMLDivElement>(null);
  const [entry, setEntry] = useState<string | null>(null);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const zones = useMemo(() => zonesOf(layout), [layout]);
  const planted = useMemo(() => new Map(rows.map((r) => [slotId(r.bedId, r.tier), r])), [rows]);
  const w = width - PAD_L - PAD_R, head = headOf(height), each = (height - UNDER) / Math.max(1, zones.length) - head;
  const drawn = racksFit(w, Math.max(1, ...zones.map((z) => z.beds.length)));
  const sheets = useMemo(() => zones.map((z) => rackSheet(w, each, z.beds.length, z.tiers.length)), [zones, w, each]);
  const order = zones.map((z) => (drawn ? z.tiers.map((t) => z.beds.map((b) => slotId(b.id, t))) : z.beds.map((b) => [...z.tiers].reverse().map((t) => slotId(b.id, t)))));

  // One tab stop: the tier visited last, else the most pressing harvest, else the first planted one.
  const agenda = harvestAgenda(rows);
  const start = agenda.week[0] ?? agenda.month[0] ?? agenda.after[0] ?? rows[0];
  const stop = entry && order.flat(2).includes(entry) ? entry : start ? slotId(start.bedId, start.tier) : order[0]?.[0]?.[0];

  const press = ({ bed, tier }: Slot) => {
    const id = slotId(bed.id, tier), row = planted.get(id);
    const point = (el: HTMLElement) => {
      if (!row || !root.current) return;
      const r = el.getBoundingClientRect(), b = root.current.getBoundingClientRect();
      setPointed({ id, left: r.left - b.left, top: r.top - b.top, right: r.right - b.left, bottom: r.bottom - b.top });
    };
    const leave = () => setPointed((now) => (now?.id === id ? null : now));
    return {
      type: "button" as const,
      "data-slot": id,
      "data-spot": id,
      tabIndex: id === stop ? 0 : -1,
      "aria-label": row
        ? `${spotText(row)}, ${cropText(row)}, ${row.harvest.text}${row.measured ? L(`, 자람 정도 ${row.measured.percent}%`, `, growth ${row.measured.percent}%`) : ""}`
        : `${spotText({ bed: bed.label, tier })}${waiting ? "" : L(", 빈 단", ", empty")}`,
      onClick: () => { setPointed(null); go.bed(bed.id, tier); },
      onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
        // The first Escape only puts the card away; the console's own Escape comes after it.
        if (e.key === "Escape" && pointed) { e.stopPropagation(); setPointed(null); return; }
        const next = nextCell(order, id, e.key);
        if (!next) return;
        e.preventDefault();
        root.current?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(next)}"]`)?.focus();
      },
      // A finger has no hover: a tap goes straight to the bed and leaves no card behind.
      onPointerEnter: (e: PointerEvent<HTMLButtonElement>) => { if (e.pointerType === "mouse") point(e.currentTarget); },
      onPointerLeave: leave,
      onFocus: (e: { currentTarget: HTMLElement }) => { setEntry(id); if (e.currentTarget.matches(":focus-visible")) point(e.currentTarget); },
      onBlur: leave,
    };
  };

  const at = pointed ? planted.get(pointed.id) : undefined;
  return (
    <div ref={root} data-part="racks" className={`con-crops-racks ${drawn ? "" : "is-list"}`} aria-busy={read === "loading" || undefined}>
      {zones.map((zone, i) => {
        const own = rows.filter((r) => r.zoneId === zone.id);
        const tiers = zone.beds.reduce((sum, b) => sum + b.tiers.length, 0);
        const range = bedRange(zone.beds.map((b) => b.label));
        return (
          <section key={zone.id} className="con-crops-zone" aria-labelledby={`crops-${zone.id}`}>
            <header style={drawn ? { height: head } : undefined}>
              <h3 id={`crops-${zone.id}`}>{place(zone.label)}</h3>
              <span>{L(`${range} 베드`, `Beds ${range.replace(/~/g, " to ")}`)}{!unknown && L(`, ${tiers}단 가운데 ${own.length}단 재배`, `, ${own.length} of ${tiers} tiers planted`)}</span>
              {i === 0 && drawn && rows.length > 0 && <SizeKey />}
            </header>
            {i === 0 && !drawn && rows.length > 0 && <SizeKey bars />}
            {drawn
              ? <Sheet zone={zone} s={sheets[i]} planted={planted} scales={scales} waiting={waiting} press={press} />
              : <BedList zone={zone} width={width} planted={planted} scales={scales} waiting={waiting} press={press} />}
          </section>
        );
      })}
      {at && pointed && <Card row={at} known={at.id in scales} at={pointed} root={root} />}
    </div>
  );
}

type Press = (slot: Slot) => { "data-slot": string; tabIndex: number; onClick: () => void };
type ZoneProps = { zone: Zone; planted: Map<string, CropRow>; scales: Record<string, number>; waiting: boolean; press: Press };

/* ------------------------------------------------------------ the racks */
function Sheet({ zone, s, planted, scales, waiting, press }: ZoneProps & { s: RackSheet }) {
  return (
    <div className="con-crops-sheet" style={{ width: s.w, height: s.h }}>
      <Drawing zone={zone} s={s} planted={planted} scales={scales} />
      <div role="grid" aria-label={L(`${zone.label} 재배대. 화살표 키로 단을 옮깁니다`, `Racks of ${place(zone.label)}. Move between tiers with the arrow keys`)}>
        <div role="row" className="con-crops-beds" style={{ height: s.headH }}>
          <span role="columnheader" className="con-sr">{L("단", "Tier")}</span>
          {zone.beds.map((b, i) => <span key={b.id} role="columnheader" className={b.tiers.some((t) => planted.has(slotId(b.id, t.tier))) ? "is-planted" : undefined} style={{ left: rackX(s, i), width: s.rackW }}>{L(bedShort(b.label), String(b.label.match(/\d+/)?.[0] ?? place(b.label)))}</span>)}
        </div>
        {zone.tiers.map((tier, r) => (
          <div key={tier} role="row" className="con-crops-shelf" style={{ top: s.headH + r * s.tierH, height: s.tierH }}>
            <span role="rowheader">{tierText(tier)}</span>
            {zone.beds.map((bed, i) => {
              const row = planted.get(slotId(bed.id, tier));
              if (!bed.tiers.some((t) => t.tier === tier)) return null;
              return (
                <div key={bed.id} role="gridcell" style={{ left: rackX(s, i), width: s.rackW }}>
                  <button className={`con-crops-tier ${row ? "is-planted" : ""}`} {...press({ bed, tier })}>
                    {row ? <Words row={row} inner={s.rackW - 2 * (POST + 3)} /> : !waiting && <span className="con-crops-bare" aria-hidden="true">{L("빈 단", "Empty")}</span>}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A tier in two lines: what grows there and how many, then its harvest and, where someone wrote it down, its growth. */
function Words({ row, inner }: { row: CropRow; inner: number }) {
  const name = nameText(row), size = 13;
  // The count always stands, as a bare number where the name needs the room; a name longer still gives up its end, and the card says it in full.
  const count = fitting([L(`${row.remaining}포기`, `${row.remaining} plants`)], inner - labelWidth(name, size) - 5, size) || String(row.remaining);
  const tagged = row.harvest.tone === "warn" || row.harvest.phase === "now";
  const undated = row.harvest.phase === "none";
  const lines = undated ? [L("예정일 없음", "No date"), L("예정 없음", "No date")] : [row.harvest.text, row.harvest.short];
  const room = inner - (tagged ? 10 : 0);
  // A percentage never stands alone: it is the growth someone wrote down.
  const grown = row.measured ? L(`자람 ${row.measured.percent}%`, `growth ${row.measured.percent}%`) : "";
  const withGrown = grown ? fitting(lines, room - labelWidth(grown, size) - 11, size) : "";
  // In the tightest tier it says more than a date nobody set.
  const state = withGrown || (undated && grown ? capital(grown) : fitting(lines, room, size) || lines[lines.length - 1]);
  return (
    <>
      <span><b title={name}>{name}</b><i>{count}</i></span>
      <span>
        {tagged ? <em className={`con-crops-flag is-${row.harvest.phase}`}>{state}</em> : <em>{state}</em>}
        {withGrown && <i>{grown}</i>}
      </span>
    </>
  );
}

/** The racks and what stands on them. Kept between renders, so a pointer crossing the tiers does not redraw every plant. */
const Drawing = memo(function Drawing({ zone, s, planted, scales }: { zone: Zone; s: RackSheet; planted: Map<string, CropRow>; scales: Record<string, number> }) {
  const floor = s.h - 1.5;
  return (
    <svg className="con-crops-draw" width={s.w} height={s.h} aria-hidden="true" focusable="false">
      {zone.beds.map((bed, i) => {
        const x = rackX(s, i), w = s.rackW, right = x + w;
        const tiers = zone.tiers.map((t) => planted.get(slotId(bed.id, t)));
        const inside = x + POST + 3, run = w - 2 * POST - 6;
        const parts: ReactNode[] = [];
        tiers.forEach((row, r) => {
          const top = s.headH + r * s.tierH, shelf = top + s.tierH - BEAM;
          if (row) {
            const base = shelf - BAG, scale: number | undefined = scales[row.id];
            const p = plants(row.remaining, inside, run, base, Math.max(PLANT_MIN, s.plantH * Math.min(1, scale ?? 0)));
            const third = (run - 4) / 3;
            parts.push(
              <g key={row.id} className={row.measured ? "is-measured" : undefined}>
                <rect x={x + POST} y={top} width={w - 2 * POST} height={s.tierH - BEAM} className="con-crops-lit" />
                <path d={scale === undefined ? sprouts(p.at, base) : p.stems} className="con-crops-stem" />
                {scale !== undefined && <path d={p.leaves} className="con-crops-leaf" />}
                <path d={[0, 1, 2].map((n) => bag(inside + n * (third + 2), base, third, BAG)).join("")} className="con-crops-bag" />
              </g>,
            );
          }
          parts.push(<rect key={`shelf-${r}`} x={x + POST} y={shelf + 0.5} width={w - 2 * POST} height={BEAM - 1} className="con-crops-beam" />);
        });
        return (
          <g key={bed.id} className={`con-crops-rack ${tiers.some(Boolean) ? "is-planted" : ""}`}>
            <rect x={x} y={s.headH} width={w} height={s.tierH * tiers.length} className="con-crops-back" />
            {parts}
            <path d={`M${x + POST} ${s.headH + 1.5}H${right - POST}`} className="con-crops-rail" />
            {[x + 0.5, right - POST + 0.5].map((px) => <rect key={px} x={px} y={s.headH - 3.5} width={POST - 1} height={floor - s.headH + 1} className="con-crops-post" />)}
            <path d={`M${x - 2} ${floor - 1.5}h${POST + 4}M${right - POST - 2} ${floor - 1.5}h${POST + 4}`} className="con-crops-foot" />
          </g>
        );
      })}
      <line x1={s.left - 4} x2={s.w} y1={floor} y2={floor} className="con-crops-floor" />
    </svg>
  );
});

/* ------------------------------------------------- the beds as a list */
function BedList({ zone, width, planted, scales, waiting, press }: ZoneProps & { width: number }) {
  const tiers = [...zone.tiers].reverse();
  // Padding, borders and the gap to the next bar, and a little for bold letters.
  const inner = (width - 32 - 38) / tiers.length - 16;
  return (
    <table className="con-crops-list">
      <thead><tr><th scope="col">{L("베드", "Bed")}</th>{tiers.map((t) => <th key={t} scope="col">{L(`${t}단`, `Tier ${t}`)}</th>)}</tr></thead>
      <tbody>
        {zone.beds.map((bed) => (
          <tr key={bed.id} className={tiers.some((t) => planted.has(slotId(bed.id, t))) ? "is-planted" : undefined}>
            <th scope="row">{L(bedShort(bed.label), String(bed.label.match(/\d+/)?.[0] ?? place(bed.label)))}</th>
            {tiers.map((tier) => {
              const row = planted.get(slotId(bed.id, tier));
              if (!bed.tiers.some((t) => t.tier === tier)) return <td key={tier} />;
              const size = row ? growthShare(row, scales[row.id]) : null;
              return (
                <td key={tier}>
                  <button className={`con-crops-bar ${row ? "is-planted" : ""} ${size === null ? "" : "is-sized"} ${row?.measured ? "is-measured" : ""}`} style={size === null ? undefined : ({ "--size": `${Math.round(size * 100)}%` } as CSSProperties)} {...press({ bed, tier })}>
                    {row ? <BarWords row={row} inner={inner} /> : !waiting && <span className="con-crops-bare" aria-hidden="true">{L("빈 단", "Empty")}</span>}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What grows on a tier and how many, its growth where someone wrote it down, and its harvest once a date is set. */
function BarWords({ row, inner }: { row: CropRow; inner: number }) {
  const n = row.remaining, name = nameText(row);
  const one = fitting([L(`${name} ${n}포기`, `${name}, ${n}`)], inner, 13);
  const near = row.harvest.phase === "past" || row.harvest.phase === "now";
  const state = fitting([row.harvest.text, row.harvest.short], inner - (near ? 10 : 0), 13) || row.harvest.short;
  // The line under the name: the count where the name left no room for it, and the recorded growth.
  const count = one ? "" : L(`${n}포기`, `${n} ${n === 1 ? "plant" : "plants"}`), grown = row.measured ? L(`자람 ${row.measured.percent}%`, `growth ${row.measured.percent}%`) : "";
  const lines = [[count, grown].filter(Boolean).join(", "), count || grown].map(capital);
  const more = fitting(lines, inner, 13) || lines[lines.length - 1];
  return (
    <>
      <b title={name}>{one || name}</b>
      {more && <span>{more}</span>}
      {near ? <em className={`con-crops-flag is-${row.harvest.phase}`}>{state}</em> : row.harvest.phase === "before" && <span>{state}</span>}
    </>
  );
}

/* ---------------------------------------------------------- key, card */
function PlantMark({ measured = false }: { measured?: boolean }) {
  const p = plants(1, 0, 18, 15, 14);
  return <svg className={measured ? "is-measured" : undefined} width="18" height="16" aria-hidden="true" focusable="false"><path d={p.stems} className="con-crops-stem" /><path d={p.leaves} className="con-crops-leaf" /></svg>;
}

/** What the height of the drawn plants rests on, or in the list the length of the bars. */
function SizeKey({ bars = false }: { bars?: boolean }) {
  const mark = (measured: boolean) => (bars ? <i className={measured ? "is-measured" : undefined} aria-hidden="true" /> : <PlantMark measured={measured} />);
  return (
    <p className={`con-crops-size ${bars ? "is-bars" : ""}`}>
      <span>{L("작물 크기", "Plant size")}</span>
      <span>{mark(true)}{L("적어 둔 자람 정도", "Recorded growth")}</span>
      <span>{mark(false)}{L("심은 날 기준", "By planting date")}</span>
    </p>
  );
}

const CARD_W = 288;
/** The tier under the pointer or the keyboard, said in full beside it. Pressing the tier opens its bed. */
function Card({ row, known, at, root }: { row: CropRow; /** There is a basis for the drawn size. */ known: boolean; at: Pointed; root: RefObject<HTMLDivElement | null> }) {
  const boxW = root.current?.clientWidth ?? 0, boxH = root.current?.clientHeight ?? 0;
  const right = at.right + 8 + CARD_W <= boxW - 8;
  const style: CSSProperties = {
    width: CARD_W, left: right ? at.right + 8 : Math.max(8, at.left - 8 - CARD_W),
    ...(at.top > boxH * 0.5 ? { bottom: boxH - at.bottom } : { top: at.top }),
  };
  const last = [...row.records].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const facts: [string, ReactNode][] = [
    [L("정식일", "Planted"), row.days === null ? dayText(row.plantedOn) : L(`${dayText(row.plantedOn)}, ${daysText(row.days)}`, `${dayText(row.plantedOn)}, day ${row.days}`)],
    [L("남은 포기", "Plants left"), L(`심은 ${row.initial}포기 가운데 ${row.remaining}포기`, `${row.remaining} of ${row.initial} set`)],
    [L("수확 기간", "Harvest dates"), periodText(row.from, row.to) || L("예정일 없음", "No date")],
    [L("자람 정도", "Growth"), row.measured ? `${row.measured.percent}%, ${recordDay(row.measured.at)}` : L("기록 없음", "No record")],
    ...(row.measured ? [] : [[L("그림의 크기", "Drawn size"), known ? L("심은 날 기준", "By planting date") : L("기준 없음", "No basis")] as [string, ReactNode]]),
    ...(last ? [[L("최근 수확", "Last harvest"), `${kgText(last.kg)} kg, ${recordDay(last.at)}`] as [string, ReactNode]] : []),
  ];
  return (
    <div className="con-crops-card" style={style} aria-hidden="true">
      <header><strong>{spotText(row)}</strong><span>{nameText(row)}, {term(row.part)}</span></header>
      {row.harvest.phase !== "none" && <p className={`is-${row.harvest.tone}`}>{row.harvest.text}</p>}
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  );
}
