import { useMemo } from "react";
import { getLang, L } from "../i18n";
import { stamp } from "../time-format";
import { monthTicks, scheduleAxis, scheduleBar } from "./crop-geometry";
import type { Axis, MonthTick } from "./crop-geometry";
import { cropText, dayText, kgText, periodText, phaseText, recordDay, scheduleGroups, shortPeriod, spotText } from "./crop-rows";
import type { CropRow } from "./crop-rows";
import { HarvestWord, placesText } from "./crop-summary";
import type { CropGo } from "./crop-summary";
import { labelWidth } from "./plan-geometry";
import { datePlace, dateRoom } from "./schedule-dates";

/**
 * When each crop is to be harvested, one line per crop. The bar is the time
 * gone by since planting, the frame is the registered harvest dates, and the
 * amber piece is what has passed since the last of them. The axis shows a few
 * months back and the months ahead; an older planting is cut at the edge with
 * its date written on it.
 */
const WIDE = 760;
const ROW = 52, BAR = 22, FRAME = 32;

export function Schedule({ rows, width, now, go }: { rows: CropRow[]; width: number; now: number; go: CropGo }) {
  const groups = scheduleGroups(rows);
  const axis = useMemo(() => scheduleAxis(rows, now), [rows, now]);
  const wide = width >= WIDE;
  const english = getLang() === "en";
  const names = english ? 176 : 156, state = english ? 216 : 172, act = english ? 152 : 122;
  const chart = Math.max(120, Math.floor(wide ? width - names - state - act : width - 32));
  // Room for the longest of them, the year that January carries.
  const ticks = monthTicks(axis, chart, english ? 42 : 54);
  const today = (now - axis.t0) / (axis.t1 - axis.t0);
  const plot = { axis, ticks, today, w: chart, now };

  if (!wide) return (
    <div className="con-crops-when">
      <div className="con-crops-axis" style={{ width: chart }}><Axis ticks={ticks} today={today} w={chart} now={now} /></div>
      {groups.map((g) => (
        <section key={g.phase} data-part={g.phase} aria-labelledby={`crops-when-${g.phase}`}>
          <h3 id={`crops-when-${g.phase}`}>{phaseText(g.phase)} <span>{placesText(g.rows.length)}</span></h3>
          <ul>
            {g.rows.map((row) => {
              const dates = <span className="con-crops-dates"><span>{L(`${dayText(row.plantedOn)} 정식`, `Planted ${dayText(row.plantedOn)}`)}</span>{row.from && <span>{L(`수확 ${periodText(row.from, row.to)}`, `Harvest ${periodText(row.from, row.to)}`)}</span>}</span>;
              const due = g.phase === "past" || g.phase === "now";
              return (
                <li key={row.id}>
                  <button className="con-crops-line" data-spot={row.id} onClick={() => go.bed(row.bedId, row.tier)}>
                    <span><b>{spotText(row)}</b> <span>{cropText(row)}</span><HarvestWord state={row.harvest} room={chart - labelWidth(spotText(row), 14) - labelWidth(cropText(row), 13) - 18} /></span>
                    <Track row={row} {...plot} h={34} bar={14} frame={22} bare />
                    {!due && dates}
                  </button>
                  {due && <div>{dates}<button className="con-btn" data-spot={`record ${row.id}`} onClick={() => go.harvest(row.bedId, row.tier)} aria-label={L(`${spotText(row)} 수확 기록`, `Record harvest, ${spotText(row)}`)}>{L("수확 기록", "Record harvest")}</button></div>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <Key />
    </div>
  );

  return (
    <div className="con-crops-when">
      <table className="con-crops-gantt" aria-label={L("수확 일정", "Harvest schedule")}>
        <colgroup><col style={{ width: names }} /><col /><col style={{ width: state }} /><col style={{ width: act }} /></colgroup>
        <thead>
          <tr>
            <th scope="col">{L("단", "Tier")}</th>
            <th scope="col" className="con-crops-axis"><span className="con-sr">{L("정식일부터 수확 기간까지", "From planting to harvest dates")}</span><Axis ticks={ticks} today={today} w={chart} now={now} /></th>
            <th scope="col">{L("수확", "Harvest")}</th>
            <th scope="col"><span className="con-sr">{L("기록", "Record")}</span></th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.phase} data-part={g.phase}>
            <tr className="con-crops-phase">
              <th scope="rowgroup" colSpan={4}>
                <span>{phaseText(g.phase)} <small>{placesText(g.rows.length)}</small></span>
                <svg width={chart} height="100%" style={{ left: names }} aria-hidden="true" focusable="false"><Lines ticks={ticks} today={today} w={chart} /></svg>
              </th>
            </tr>
            {g.rows.map((row) => (
              <tr key={row.id} className="is-link" onClick={() => go.bed(row.bedId, row.tier)}>
                <th scope="row"><button data-spot={row.id} onClick={(e) => { e.stopPropagation(); go.bed(row.bedId, row.tier); }}><b>{spotText(row)}</b> <span>{cropText(row)}</span></button></th>
                <td><Track row={row} {...plot} h={ROW} bar={BAR} frame={FRAME} /></td>
                <td><HarvestWord state={row.harvest} /></td>
                <td>{(g.phase === "past" || g.phase === "now") && <button className="con-btn" data-spot={`record ${row.id}`} onClick={(e) => { e.stopPropagation(); go.harvest(row.bedId, row.tier); }} aria-label={L(`${spotText(row)} 수확 기록`, `Record harvest, ${spotText(row)}`)}>{L("수확 기록", "Record harvest")}</button>}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <Key />
    </div>
  );
}

function Lines({ ticks, today, w }: { ticks: MonthTick[]; today: number; w: number }) {
  return (
    <>
      {ticks.map((t) => <line key={t.t} x1={Math.round(t.at * w) + 0.5} x2={Math.round(t.at * w) + 0.5} y1="0" y2="100%" className={`con-crops-month ${t.year ? "is-year" : ""}`} />)}
      <line x1={Math.round(today * w)} x2={Math.round(today * w)} y1="0" y2="100%" className="con-crops-today" />
    </>
  );
}

/** The months, and today's date on a plate over its line. */
function Axis({ ticks, today, w, now }: { ticks: MonthTick[]; today: number; w: number; now: number }) {
  const day = L(`오늘 ${stamp(new Date(now).toISOString()).slice(5, 10)}`, `Today ${stamp(new Date(now).toISOString()).slice(5, 10)}`);
  const plate = Math.ceil(labelWidth(day, 13)) + 14, x = Math.round(today * w);
  const left = Math.max(0, Math.min(w - plate, Math.round(x - plate / 2)));
  return (
    <svg width={w} height={50} aria-hidden="true" focusable="false">
      {ticks.map((t) => <g key={t.t}><line x1={Math.round(t.at * w) + 0.5} x2={Math.round(t.at * w) + 0.5} y1={28} y2={50} className={`con-crops-month ${t.year ? "is-year" : ""}`} /><text x={Math.round(t.at * w) + 6} y={43} className={t.year ? "is-year" : undefined}>{t.label}</text></g>)}
      <line x1={x} x2={x} y1={24} y2={50} className="con-crops-today" />
      <rect x={left} y={4} width={plate} height={21} className="con-crops-plate" />
      <text x={left + plate / 2} y={19} textAnchor="middle" className="con-crops-plate-text">{day}</text>
    </svg>
  );
}

function Track({ row, axis, ticks, today, w, now, h, bar, frame, bare = false }: {
  row: CropRow; axis: Axis; ticks: MonthTick[]; today: number; w: number; now: number; h: number; bar: number; frame: number;
  /** Bars without words, where the dates stand under them. */
  bare?: boolean;
}) {
  const b = scheduleBar(row, axis, now);
  const y = Math.round((h - bar) / 2), fy = Math.round((h - frame) / 2), mid = Math.round(h / 2) + 0.5;
  const px = (v: number) => Math.round(v * w);
  const said = [
    bare ? "" : L(`${dayText(row.plantedOn)} 정식${row.from ? `, 수확 기간 ${periodText(row.from, row.to)}` : ""}`, `Planted ${dayText(row.plantedOn)}${row.from ? `, harvest ${periodText(row.from, row.to)}` : ""}`),
    row.records.length ? L(`수확 기록 ${row.records.map((r) => `${recordDay(r.at)} ${kgText(r.kg)} kg`).join(", ")}`, `Harvested ${row.records.map((r) => `${kgText(r.kg)} kg on ${recordDay(r.at)}`).join(", ")}`) : "",
  ].filter(Boolean).join(", ");
  // The planting date stands in its bar, or before it when the bar is too short to hold it.
  const from = b.grown ? px(b.grown.from) : 0, to = b.grown ? px(b.grown.to) : 0;
  const inset = b.grown?.cut ? 14 : 8;
  const full = L(`${dayText(row.plantedOn)} 정식`, `Planted ${dayText(row.plantedOn)}`), short = L(`${dayText(row.plantedOn).slice(5)} 정식`, `Planted ${dayText(row.plantedOn).slice(5)}`);
  const frameFrom = b.window ? px(b.window.from) : Infinity;
  const inner = Math.min(to, frameFrom) - from - inset - 6;
  const planted = [full, short].find((t) => labelWidth(t, 13) <= inner);
  const before = !planted && b.grown && !b.grown.cut && frameFrom >= from && labelWidth(short, 13) + 8 <= from ? short : "";
  const when = row.from ? shortPeriod(row.from, row.to, now) : "";
  const end = b.window ? Math.max(px(b.window.to), b.late ? to : 0) : 0;
  const date = !bare && when ? datePlace(when, { grown: to, from: b.window ? px(b.window.from) : 0, end, width: w }) : null;
  return (
    <>
      <svg className="con-crops-track" width={w} height={h} aria-hidden="true" focusable="false">
        <Lines ticks={ticks} today={today} w={w} />
        {b.window && b.window.from > today && <line x1={to} x2={date?.anchor === "end" ? Math.max(to, date.x - 6 - dateRoom(date.text)) : px(b.window.from)} y1={mid} y2={mid} className="con-crops-lead" />}
        {b.grown && <path d={grownPath(from, to, y, bar, b.grown.cut)} className="con-crops-grown" />}
        {b.late && <rect x={px(b.late.from)} y={y} width={Math.max(2, px(b.late.to) - px(b.late.from))} height={bar} className="con-crops-late" />}
        {b.window && <rect x={px(b.window.from) + 0.75} y={fy + 0.75} width={Math.max(5, px(b.window.to) - px(b.window.from)) - 1.5} height={frame - 1.5} className="con-crops-frame" />}
        <line x1={px(today)} x2={px(today)} y1="0" y2="100%" className="con-crops-today" />
        {b.records.map((at, i) => <rect key={i} x={px(at) - 2} y={y + bar - 3} width={4} height={10} className="con-crops-cut" />)}
        {!bare && planted && <text x={from + inset} y={mid + 4.5}>{planted}</text>}
        {!bare && before && <text x={from - 6} y={mid + 4.5} textAnchor="end" className="is-muted">{before}</text>}
        {date && <text x={date.x} y={mid + 4.5} textAnchor={date.anchor} className="con-crops-date">{date.text}</text>}
      </svg>
      {said && <span className="con-sr">{said}</span>}
    </>
  );
}

/** The bar, with a torn left edge when it began before the axis does. */
function grownPath(from: number, to: number, y: number, h: number, cut: boolean): string {
  if (!cut) return `M${from} ${y}H${to}V${y + h}H${from}Z`;
  const teeth = 4, step = h / teeth;
  let d = `M${from + 5} ${y}H${to}V${y + h}H${from + 5}`;
  for (let i = teeth; i > 0; i--) d += `L${from} ${(y + (i - 0.5) * step).toFixed(1)}L${from + 5} ${(y + (i - 1) * step).toFixed(1)}`;
  return `${d}Z`;
}

function Key() {
  return (
    <p className="con-crops-key">
      <span><i className="is-grown" aria-hidden="true" />{L("정식 뒤 지난 기간", "Since planting")}</span>
      <span><i className="is-frame" aria-hidden="true" />{L("등록한 수확 기간", "Registered harvest dates")}</span>
      <span><i className="is-late" aria-hidden="true" />{L("기간이 지난 날", "Days past them")}</span>
      <span><i className="is-cut" aria-hidden="true" />{L("수확 기록", "Harvest on record")}</span>
    </p>
  );
}
