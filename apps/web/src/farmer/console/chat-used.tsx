import { useState } from "react";
import type { AdvisorTurn } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { readableExcerpt, readableLocator } from "../readable-excerpt";
import { plainMarks, zonesIn } from "./chat-answer";
import { foreign } from "./tongue";
import { otherLive, plainTimes, splitRows, usedMachines, usedTrends } from "./chat-readings";
import type { UsedCell, UsedReadings } from "./chat-readings";
import { Fold } from "./chat-marks";

/** What an answer read of the farm: readings then and now, the machines, and any trend or alert it was given. */

const suspect = (text: string) => <><em>{L("센서 확인", "Check sensor")}</em><small>{L(`수신 ${text}`, `reads ${text}`)}</small></>;
const flagged = (cell: UsedCell) => (cell.flag ? <small className="is-warn">{cell.flag}</small> : null);

/** "Root-zone temperature" inside an English sentence; "EC" and "pH" stay as they are. */
const midSentence = (name: string) => (/^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name);

/** One zone's cell in a table of two: the value, or both when it moved. */
function ZoneCell({ cell }: { cell: UsedCell | undefined }) {
  if (!cell) return <td className="is-none">{L("없음", "none")}</td>;
  if (cell.doubt) return <td className="is-doubt">{suspect(cell.then)}</td>;
  if (cell.now?.doubt) return <td className="is-doubt"><span>{cell.then}</span><small>{L("지금 센서 확인", "check sensor now")}</small></td>;
  if (cell.moved) return <td className="is-moved"><small>{L("답할 때", "then")} {cell.then}</small><b><small>{L("지금", "now")}</small> {cell.now!.text}</b></td>;
  return <td><span>{cell.then}</span>{flagged(cell)}</td>;
}

export function ReadingsUsed({ id, turn, used, connected, zoneLabel, mark }: {
  id: string;
  turn: AdvisorTurn;
  used: UsedReadings | null;
  /** The farm's readings arrive, so "now" can be said. */
  connected: boolean;
  zoneLabel: (id: string) => string;
  /** The source number the answer calls its readings by. */
  mark?: number | null;
}) {
  const [all, setAll] = useState(false);
  const machines = usedMachines(turn);
  const trends = usedTrends(turn);
  const others = otherLive(turn);
  if (!used && !machines && !trends.length && !others.length) return null;
  const { first, rest } = splitRows(used?.rows ?? []);
  const rows = all ? [...first, ...rest] : first;
  const one = used?.zones.length === 1 ? used.zones[0] : null;
  // "Now" is a column of its own only when there is something to put in it.
  const now = !!used && connected && used.rows.some((r) => Object.values(r.cells).some((c) => c.now));
  return (
    <section className="con-chat-used" aria-labelledby={id}>
      <h4 id={id} tabIndex={-1}>
        {mark ? <i className="con-chat-n" aria-hidden="true">{mark}</i> : null}
        <span>{used ? L(`답할 때 읽은 값 ${used.count}개`, `${used.count} readings used`) : L("답할 때 읽은 설비 상태", "Equipment read for this answer")}</span>
      </h4>
      {used && (
        <table className={one ? "is-one" : undefined}>
          <thead>
            <tr>
              <th scope="col">{one ? zoneLabel(one) : L("항목", "Reading")}</th>
              {one ? <><th scope="col">{L("답할 때", "Then")}</th>{now && <th scope="col">{L("지금", "Now")}</th>}</> : used.zones.map((z) => <th scope="col" key={z}>{z ? zoneLabel(z) : L("값", "Value")}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.name}{row.unit && <small> {row.unit}</small>}</th>
                {one ? (() => {
                  const cell = row.cells[one];
                  if (!cell) return <td colSpan={now ? 2 : 1} className="is-none">{L("없음", "none")}</td>;
                  return (
                    <>
                      <td className={cell.doubt ? "is-doubt" : undefined}>{cell.doubt ? suspect(cell.then) : <><span>{cell.then}</span>{flagged(cell)}</>}</td>
                      {now && (
                        <td className={cell.now?.doubt ? "is-doubt" : cell.moved ? "is-moved" : "is-same"}>
                          {!cell.now ? L("없음", "none") : cell.now.doubt ? suspect(cell.now.text) : cell.moved ? <b>{cell.now.text}</b> : cell.doubt ? cell.now.text : L("같음", "same")}
                        </td>
                      )}
                    </>
                  );
                })() : used.zones.map((z) => <ZoneCell key={z} cell={row.cells[z]} />)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rest.length > 0 && (
        <button type="button" className="con-chat-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? L("접기", "Show fewer") : L(`나머지 항목 ${rest.length}개`, `${rest.length} more readings`)}<FarmIcon name="chevron" />
        </button>
      )}
      {trends.map((t) => (
        <p className="con-chat-line" key={`${t.zone}:${t.name}`}>
          {L(`${zoneLabel(t.zone)} ${t.name}, ${t.minutes}분 동안 ${t.samples}회: ${t.low}~${t.high}${t.unit}, 마지막 ${t.last}${t.unit}`, `${zoneLabel(t.zone)} ${midSentence(t.name)}, ${t.samples} readings over ${t.minutes} min: ${t.low} to ${t.high}${t.unit}, last ${t.last}${t.unit}`)}
        </p>
      ))}
      {others.map((p) => <p className="con-chat-line" key={p.id} lang={foreign(p.excerpt)}>{plainMarks(readableExcerpt(plainTimes(p.excerpt, turn), zonesIn(p.excerpt, zoneLabel)))}<small>{readableLocator(p.locator)}</small></p>)}
      {machines && (
        <Fold title={L("답할 때 읽은 설비 상태", "Equipment read for this answer")} note={L(`${machines.rows.length}종`, `${machines.rows.length} kinds`)}>
          <table>
            <thead><tr><th scope="col">{L("설비", "Equipment")}</th>{machines.zones.map((z) => <th scope="col" key={z}>{zoneLabel(z)}</th>)}</tr></thead>
            <tbody>{machines.rows.map((m) => <tr key={m.name}><th scope="row">{m.name}</th>{machines.zones.map((z) => <td key={z} className={m.cells[z] ? "is-word" : "is-none"}>{m.cells[z] ?? L("없음", "none")}</td>)}</tr>)}</tbody>
          </table>
        </Fold>
      )}
    </section>
  );
}
