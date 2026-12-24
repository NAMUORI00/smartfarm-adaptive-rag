import { Fragment } from "react";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import { LineKey } from "./charts";
import type { Note } from "./climate-events";
import { columnsOf, rangeText } from "./climate-model";
import type { TableRow, Track, ZoneTrack } from "./climate-model";

/** Width the table takes with its events in a column of their own: the time, each zone's numbers, and enough to read a line. */
export const tableWidth = (columns: number) => 80 + columns * 100 + 280;

function Clock({ at }: { at: number }) {
  const iso = new Date(at).toISOString();
  return <time dateTime={iso}>{shortStamp(iso)}</time>;
}

/**
 * The charts as numbers: a row per moment on record, latest first, a column
 * per reading and zone. What happened stands beside the row it began in, or,
 * where there is no room for that, between the rows at its own time. A sensor
 * in doubt has one tall cell that says so instead of its values, and where it
 * is all there is, the way to that sensor.
 */
export function ClimateTable({ tracks, rows, notes, names, doubtSince, between, onOpen }: {
  tracks: Track[]; rows: TableRow[]; notes: Note[][]; names: Map<string, string>; doubtSince: (key: string, zoneId: string) => string | null; between: boolean; onOpen: (track: Track, zone: ZoneTrack) => void;
}) {
  const columns = columnsOf(tracks);
  const held = (c: number) => rows[0]?.cells[c].state === "doubt" || rows[0]?.cells[c].state === "held";
  if (!rows.length) {
    const doubt = columns.find(({ zone }) => zone.state === "suspect" || zone.state === "held");
    return (
      <div className="con-empty">
        <strong>{doubt ? L("적을 값이 없습니다", "No values to list") : L("이 기간의 기록이 없습니다", "No record in this period")}</strong>
        {doubt && <span>{L("센서를 확인하기 전에는 값을 적지 않습니다.", "Values are listed once the sensor is checked.")}</span>}
        {doubt && <button type="button" className="con-btn" data-spot={`table:${doubt.track.key}:${doubt.zone.zoneId}`} onClick={() => onOpen(doubt.track, doubt.zone)}>{L("센서 보기", "View sensor")}</button>}
      </div>
    );
  }
  // A tall cell runs to the end, or to the next events that lie between the rows.
  const starts = (i: number) => i === 0 || (between && notes[i].length > 0);
  const runs = (i: number) => { let n = i + 1; while (n < rows.length && !starts(n)) n += 1; return n - i; };
  return (
    <table className={`con-table con-climate-table ${between || columns.length === tracks.length ? "is-tall" : ""}`}>
      <caption className="con-sr">{L("시각별 측정값", "Readings by time")}</caption>
      <thead>
        <tr>
          <th scope="col" rowSpan={2}>{L("시각", "Time")}</th>
          {tracks.map((t) => (
            <th key={t.key} scope="colgroup" colSpan={t.zones.length} className="is-num">
              <span>{t.name}</span>{t.unit && <small>{t.unit}</small>}
              {(t.lower !== null || t.upper !== null) && <small className="con-climate-range">{L("기준", "range")} {rangeText(t.lower, t.upper)}</small>}
            </th>
          ))}
          {!between && <th scope="col" rowSpan={2} className="con-climate-note">{L("기록", "Records")}</th>}
        </tr>
        <tr>{columns.map(({ track, zone }) => <th key={`${track.key}:${zone.zoneId}`} scope="col" className="is-num"><LineKey slot={zone.slot} />{names.get(zone.zoneId)}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <Fragment key={r.at}>
            {between && notes[i].map((n, k) => (
              <tr key={`${n.at}-${k}`} className="con-climate-noted"><th scope="row"><Clock at={n.at} /></th><td colSpan={columns.length}>{n.text}</td></tr>
            ))}
            <tr>
              <th scope="row"><Clock at={r.at} /></th>
              {r.cells.map((cell, c) => {
                if (held(c)) {
                  if (!starts(i)) return null;
                  const since = doubtSince(columns[c].track.key, columns[c].zone.zoneId), tall = runs(i);
                  return <td key={c} rowSpan={tall} className={`con-climate-held is-${cell.state}`}><span className={i && tall < 3 ? "con-sr" : undefined}>{cell.text}{since && <small>{L(`${shortStamp(since)}부터`, `since ${shortStamp(since)}`)}</small>}</span></td>;
                }
                const out = cell.state === "low" || cell.state === "high";
                return <td key={c} className={`is-num ${out ? "is-out" : ""}`}>{cell.text || "-"}{out && <small>{cell.state === "low" ? L("낮음", "Low") : L("높음", "High")}</small>}</td>;
              })}
              {!between && <td className="con-climate-note">{notes[i].map((n, k) => <p key={k}><Clock at={n.at} />{n.text}</p>)}</td>}
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
