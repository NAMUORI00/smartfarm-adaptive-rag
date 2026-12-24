import { L } from "../i18n";
import { cropText, harvestAgenda, kgText, nameText, recentDay, shortPeriod, spotText, totalKg } from "./crop-rows";
import type { CropRow, HarvestEntry } from "./crop-rows";
import type { HarvestState } from "./harvest";
import { labelWidth } from "./plan-geometry";
import type { ConsoleGo } from "./types";

/** The two ways out of the crop screen: to a tier's bed, and to that tier's harvest form. */
export type CropGo = Pick<ConsoleGo, "bed" | "harvest">;

/** A harvest state in words: amber once it is late, a grey plate inside its window, plain text otherwise. */
export function HarvestWord({ state, brief = false, room = Infinity }: {
  state: HarvestState;
  /** Beside the dates themselves the short wording says enough. */
  brief?: boolean;
  /** The width it may take, in px; the short wording stands in where the full one is wider. */
  room?: number;
}) {
  if (state.phase === "none") return <span className="con-crops-plain">{L("예정일 없음", "No date")}</span>;
  const plain = state.tone === "plain";
  const text = (brief && state.phase !== "before") || labelWidth(state.text, 13) + (plain ? 0 : 14) > room ? state.short : state.text;
  if (plain) return <span className="con-crops-plain">{text}</span>;
  return <em className={`con-tag ${state.tone === "warn" ? "is-warn" : state.phase === "now" ? "con-crops-open" : "is-info"}`}>{text}</em>;
}

/** How many tiers. "1단" would read as the lowest tier, so Korean counts them as places. */
export const placesText = (n: number) => L(`${n}곳`, `${n} ${n === 1 ? "tier" : "tiers"}`);

/**
 * What to harvest and when: the next seven days with what is open or late, the
 * rest of the month, and what comes after that, so the four counts add up to
 * every planted tier. How much there may be is one line over them, and the way
 * to the forecast it comes from.
 */
export function Agenda({ rows, expect = null, now, waiting, unknown, go, onSchedule }: { rows: CropRow[]; expect?: { label: string; amount: string; onOpen: () => void } | null; now: number; /** The records are on their way; or none came, which is not the same as nothing being planted. */ waiting: boolean; unknown: boolean; go: CropGo; onSchedule: (group: "before" | "none") => void }) {
  const { week, month, after, undated } = harvestAgenda(rows);
  const none = waiting ? L("재배 기록을 받는 중입니다.", "Loading crop records.")
    : unknown ? L("재배 기록을 받지 못했습니다. 잠시 후 다시 받습니다.", "The crop records did not arrive. They are asked for again shortly.")
    : L("심은 단이 없습니다. 빈 단을 누르면 심은 작물을 등록할 수 있습니다.", "Nothing is planted on record. Press an empty tier to register what was planted.");
  return (
    <section className="con-crops-agenda" aria-labelledby="crops-agenda">
      <h3 id="crops-agenda">{L("수확할 단", "To harvest")}</h3>
      {rows.length === 0
        ? <p className="con-crops-none">{none}</p>
        : (
          <>
            {expect && <p className="con-crops-expect"><span>{expect.label}</span><b>{expect.amount}</b><button className="con-link" data-spot="forecast" onClick={expect.onOpen}>{L("예상 보기", "See the forecast")}</button></p>}
            <Bucket title={L("7일 안", "Within 7 days")} rows={week} now={now} go={go} />
            <Bucket title={L("30일 안", "Within 30 days")} rows={month} now={now} go={go} most={5} onMore={() => onSchedule("before")} />
            {after.length > 0 && <Bucket title={L("그 뒤", "After that")} rows={after} now={now} go={go} most={3} onMore={() => onSchedule("before")} />}
            {undated > 0 && (
              <div className="con-crops-bucket">
                <h4>{L("예정일 없음", "No date")}<span>{placesText(undated)}</span></h4>
                <button className="con-link" data-spot="undated" onClick={() => onSchedule("none")}>{L("일정에서 보기", "See the schedule")}</button>
              </div>
            )}
          </>
        )}
    </section>
  );
}

function Bucket({ title, rows, now, go, most = Infinity, onMore }: {
  title: string; rows: CropRow[]; now: number; go: CropGo;
  /** Past this many the rest is left to the schedule. */
  most?: number; onMore?: () => void;
}) {
  const rest = rows.length - most;
  return (
    <div className="con-crops-bucket">
      <h4>{title}<span>{rows.length ? placesText(rows.length) : L("없음", "None")}</span></h4>
      {rows.length > 0 && (
        <ul>
          {rows.slice(0, most).map((row) => (
            <li key={row.id}>
              <button className="con-crops-spot" data-spot={`due ${row.id}`} onClick={() => go.bed(row.bedId, row.tier)}>
                <span><b>{spotText(row)}</b>{cropText(row)}</span>
                <span><HarvestWord state={row.harvest} brief />{shortPeriod(row.from, row.to, now)}</span>
              </button>
              {(row.harvest.phase === "past" || row.harvest.phase === "now") && <button className="con-btn" data-spot={`record ${row.id}`} onClick={() => go.harvest(row.bedId, row.tier)} aria-label={L(`${spotText(row)} 수확 기록`, `Record harvest, ${spotText(row)}`)}>{L("수확 기록", "Record")}</button>}
            </li>
          ))}
        </ul>
      )}
      {rest > 0 && <button className="con-link" data-spot={`rest ${title}`} onClick={onMore}>{L(`나머지 ${rest}곳은 일정에서 보기`, `See the other ${rest} on the schedule`)}</button>}
    </div>
  );
}

/** The latest harvests on record, and what all of them add up to after corrections. */
export function Recent({ log, now, waiting, unknown, wide = false, onAll }: { log: HarvestEntry[]; now: number; waiting: boolean; unknown: boolean; /** Room for the counts and the corrections too. */ wide?: boolean; onAll: () => void }) {
  return (
    <section className={`con-crops-recent ${wide ? "is-wide" : ""}`} aria-labelledby="crops-recent">
      <h3 id="crops-recent">{L("최근 수확 기록", "Latest harvests")}{log.length > 0 && <button className="con-link" data-spot="all" onClick={onAll}>{L(`전체 ${log.length}건`, `All ${log.length}`)}</button>}</h3>
      {log.length === 0
        ? <p className="con-crops-none">{waiting ? L("재배 기록을 받는 중입니다.", "Loading crop records.") : unknown ? L("수확 기록을 받지 못했습니다.", "The harvest records did not arrive.") : L("수확 기록이 없습니다.", "No harvest on record.")}</p>
        : (
          <table>
            {wide && <colgroup><col style={{ width: 92 }} /><col style={{ width: 280 }} /><col style={{ width: 100 }} /><col style={{ width: 150 }} /><col /></colgroup>}
            <thead className="con-sr"><tr><th scope="col">{L("수확일", "Date")}</th><th scope="col">{L("단", "Tier")}</th><th scope="col">{L("무게", "Weight")}</th>{wide && <><th scope="col">{L("마친 포기", "Plants finished")}</th><th scope="col">{L("정정", "Correction")}</th></>}</tr></thead>
            <tbody>
              {log.slice(0, 5).map((e) => (
                <tr key={e.id}>
                  <td>{recentDay(e.at, now)}</td>
                  <th scope="row"><b>{spotText(e)}</b> <span>{nameText(e)}</span></th>
                  <td>{kgText(e.kg)} kg</td>
                  {wide && <><td>{e.removed > 0 && L(`${e.removed}포기 마침`, `${e.removed} ${e.removed === 1 ? "plant" : "plants"} finished`)}</td><td>{e.corrected ? L("정정한 기록", "Corrected") : ""}</td></>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={2}>{L(`${log.length}건 합계`, `Total of ${log.length}`)}</td><td>{kgText(totalKg(log))} kg</td>{wide && <td colSpan={2} />}</tr></tfoot>
          </table>
        )}
    </section>
  );
}
