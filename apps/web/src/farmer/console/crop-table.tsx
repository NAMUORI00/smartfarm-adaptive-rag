import type { MouseEvent, ReactNode } from "react";
import { FarmIcon } from "../FarmIcon";
import { getLang, L, place, term } from "../i18n";
import { cropText, dayText, daysText, isSort, kgText, nameText, partText, periodText, recordDay, sortRows, spotText, totalKg } from "./crop-rows";
import type { ClosedCrop, CropRow, CropSort, HarvestEntry } from "./crop-rows";
import { HarvestWord } from "./crop-summary";
import type { CropGo } from "./crop-summary";
import { labelWidth } from "./plan-geometry";

/**
 * Every crop as a ledger. A column head sorts by its column and turns round on
 * a second press; the choice stays in the address. Crops that have ended and
 * the harvests on record are folded under it. A phone gets the same rows as a
 * list with the order in one field.
 */
/** The narrowest box its eleven columns fit in, and the one from which they stand with room and full wording. */
const fits = () => (getLang() === "en" ? 1010 : 900), ROOMY = 1180;
/** The records under it have fewer columns, so they stay tables on a tablet too. */
const RECORDS = 740;
const tierText = (tier: number) => L(`${tier}단`, String(tier));
const plantsText = (n: number) => L(`${n}포기`, String(n));

type Column = { key: CropSort; label: string; num?: boolean; cell: (r: CropRow) => ReactNode };
const columns = (roomy: boolean): Column[] => [
  { key: "bed", label: L("베드", "Bed"), cell: (r) => place(r.bed) },
  { key: "tier", label: L("단", "Tier"), cell: (r) => tierText(r.tier) },
  { key: "name", label: L("품종", "Cultivar"), cell: (r) => <b>{nameText(r)}</b> },
  { key: "part", label: L("부위", "Part"), cell: partText },
  { key: "planted", label: L("정식일", "Planted on"), num: true, cell: (r) => dayText(r.plantedOn) },
  { key: "days", label: L("며칠째", "Age"), num: true, cell: (r) => daysText(r.days) },
  { key: "initial", label: L("심은 포기", "Plants set"), num: true, cell: (r) => plantsText(r.initial) },
  { key: "remaining", label: L("남은 포기", "Left"), num: true, cell: (r) => <b>{plantsText(r.remaining)}</b> },
  { key: "growth", label: L("자람 정도", "Growth"), num: true, cell: (r) => (r.measured ? <><b>{r.measured.percent}%</b> <small>{recordDay(r.measured.at)}</small></> : <span className="con-crops-plain">{L("기록 없음", "No record")}</span>) },
  { key: "harvest", label: L("수확 기간", "Harvest dates"), num: true, cell: (r) => periodText(r.from, r.to) || <span className="con-crops-plain">{L("예정일 없음", "No date")}</span> },
  { key: "state", label: L("상태", "State"), cell: (r) => <State row={r} full={roomy} /> },
];
/** Where the harvest dates have a place of their own, a crop without them is simply growing. */
const State = ({ row, full = true, room }: { row: CropRow; full?: boolean; room?: number }) => (row.harvest.phase === "none" ? <span className="con-crops-plain">{L("재배 중", "Growing")}</span> : <HarvestWord state={row.harvest} brief={!full} room={room} />);

export function CropTable({ rows, closed, log, width, params, setParams, go }: {
  rows: CropRow[]; closed: ClosedCrop[]; log: HarvestEntry[]; width: number;
  params: Record<string, string>; setParams: (next: Record<string, string>) => void; go: CropGo;
}) {
  const key: CropSort = isSort(params.s) ? params.s : "bed", down = params.d === "down";
  const sorted = sortRows(rows, key, down);
  const wide = width >= fits(), roomy = width >= ROOMY;
  const sort = (next: CropSort) => {
    const { s: _s, d: _d, ...rest } = params;
    const turn = next === key && !down;
    setParams({ ...rest, ...(next === "bed" ? {} : { s: next }), ...(turn ? { d: "down" } : {}) });
  };
  const open = new Set((params.open ?? "").split(",").filter(Boolean));
  const fold = (id: string) => (e: MouseEvent) => {
    e.preventDefault();
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    const { open: _open, ...rest } = params;
    setParams(next.size ? { ...rest, open: [...next].join(",") } : rest);
  };
  const cols = columns(roomy);

  return (
    <div className="con-crops-ledger">
      {wide ? (
        <table className={`con-table con-crops-table ${roomy ? "" : "is-tight"}`}>
          <caption className="con-sr">{L("재배 중인 단. 머리글을 누르면 그 열로 정렬합니다", "Growing tiers. Press a column head to sort by it")}</caption>
          <thead>
            <tr>{cols.map((c) => {
              const on = c.key === key;
              return (
                <th key={c.key} scope="col" className={c.num ? "is-num" : undefined} aria-sort={on ? (down ? "descending" : "ascending") : undefined}>
                  <button className={on ? "is-on" : undefined} onClick={() => sort(c.key)}>{c.label}<FarmIcon name={on && down ? "down" : "up"} /></button>
                </th>
              );
            })}</tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} className="is-link" onClick={() => go.bed(r.bedId, r.tier)}>
                {cols.map((c, i) => (i === 0
                  ? <th key={c.key} scope="row"><button data-spot={r.id} onClick={(e) => { e.stopPropagation(); go.bed(r.bedId, r.tier); }} aria-label={spotText(r)}>{c.cell(r)}</button></th>
                  : <td key={c.key} className={c.num ? "is-num" : undefined}>{c.cell(r)}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          {rows.length > 1 && (
            <label className="con-crops-order">
              <span>{L("정렬", "Sort by")}</span>
              <select value={key} onChange={(e) => sort(e.target.value as CropSort)}>
                {cols.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <button className="con-btn is-icon" aria-label={down ? L("내림차순, 누르면 오름차순", "Descending, press for ascending") : L("오름차순, 누르면 내림차순", "Ascending, press for descending")} onClick={() => sort(key)}><FarmIcon name={down ? "down" : "up"} /></button>
            </label>
          )}
          <ul className={`con-crops-cards ${width >= RECORDS ? "is-row" : ""}`}>
            {sorted.map((r) => <RowCard key={r.id} row={r} width={width} go={go} />)}
          </ul>
        </>
      )}
      {rows.length === 0 && <p className="con-crops-none">{L("재배 중인 단이 없습니다.", "Nothing is growing on record.")}</p>}

      <details className="con-crops-fold" open={open.has("ended")}>
        <summary onClick={fold("ended")}>{L("끝난 재배", "Ended crops")}<span>{L(`${closed.length}건`, String(closed.length))}</span><FarmIcon name="chevron" /></summary>
        {closed.length === 0 ? <p className="con-crops-none">{L("끝난 재배가 없습니다.", "No crop has ended on record.")}</p> : (
          <Records
            width={width}
            heads={[[L("단", "Tier")], [L("품종", "Cultivar")], [L("끝난 날", "Ended"), true], [L("수확 합계", "Harvested"), true], [L("심은 수", "Plants set"), true], [L("정식일", "Planted on"), true], [L("이유", "Reason")]]}
            rows={closed.map((c) => ({ id: c.id, cells: [spotText(c), nameText(c), recordDay(c.endedAt), c.records ? `${kgText(c.kg)} kg` : L("없음", "None"), plantsText(c.initial), dayText(c.plantedOn), c.reason] }))}
          />
        )}
      </details>
      <details className="con-crops-fold" data-part="log" open={open.has("log")}>
        <summary onClick={fold("log")}>{L("수확 기록", "Harvests on record")}<span>{L(`${log.length}건`, String(log.length))}{log.length > 0 && L(`, 합계 ${kgText(totalKg(log))} kg`, `, ${kgText(totalKg(log))} kg in all`)}</span><FarmIcon name="chevron" /></summary>
        {log.length === 0 ? <p className="con-crops-none">{L("수확 기록이 없습니다.", "No harvest on record.")}</p> : (
          <Records
            width={width}
            heads={[[L("단", "Tier")], [L("품종", "Cultivar")], [L("수확일", "Harvested"), true], [L("무게", "Weight"), true], [L("마친 포기", "Plants finished"), true], [L("정정", "Correction")]]}
            rows={log.map((e) => ({ id: e.id, cells: [spotText(e), nameText(e), recordDay(e.at), `${kgText(e.kg)} kg`, plantsText(e.removed), e.corrected ? L("정정한 값", "Corrected") : ""] }))}
          />
        )}
      </details>
    </div>
  );
}

/** One crop where the table has no room: what grows where and its state on a line, its dates and counts under it. */
function RowCard({ row, width, go }: { row: CropRow; width: number; go: CropGo }) {
  const crop = `${cropText(row)}, ${term(row.part)}`;
  return (
    <li>
      <button data-spot={row.id} onClick={() => go.bed(row.bedId, row.tier)}>
        <span><b>{spotText(row)}</b><span>{crop}</span><State row={row} room={width - 52 - labelWidth(spotText(row), 14) - labelWidth(crop, 14)} /></span>
        <dl>
          <div><dt>{L("정식", "Planted")}</dt><dd>{dayText(row.plantedOn)}, {daysText(row.days)}</dd></div>
          <div><dt>{L("심은 포기", "Plants set")}</dt><dd>{plantsText(row.initial)}</dd></div>
          <div><dt>{L("수확 기간", "Harvest")}</dt><dd>{periodText(row.from, row.to) || L("예정일 없음", "No date")}</dd></div>
          <div><dt>{L("자람 정도", "Growth")}</dt><dd>{row.measured ? `${row.measured.percent}%, ${recordDay(row.measured.at)}` : L("기록 없음", "No record")}</dd></div>
        </dl>
      </button>
    </li>
  );
}

/** Records that only read: a table, or on a phone each as a line of its own with the names of its numbers. */
function Records({ heads, rows, width }: { heads: [string, boolean?][]; rows: { id: string; cells: string[] }[]; width: number }) {
  // The same columns in both lists, so a date stands under a date and a weight under a weight.
  const cols = width >= fits() ? [168, 184, 128, 128, 128, 128] : [126, 122, 102, 92, 114, 102];
  if (width < RECORDS) return (
    <ul className="con-crops-cards is-plain">
      {rows.map((r) => (
        <li key={r.id}>
          <span><b>{r.cells[0]}</b><span>{r.cells[1]}</span></span>
          <dl>{r.cells.slice(2).map((v, i) => (v ? <div key={heads[i + 2][0]}><dt>{heads[i + 2][0]}</dt><dd>{v}</dd></div> : null))}</dl>
        </li>
      ))}
    </ul>
  );
  return (
    <table className="con-table con-crops-records">
      <colgroup>{heads.map((h, i) => <col key={h[0]} style={i < heads.length - 1 ? { width: cols[i] } : undefined} />)}</colgroup>
      <thead><tr>{heads.map(([name, num]) => <th key={name} scope="col" className={num ? "is-num" : undefined}>{name}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}>{r.cells.map((v, i) => (i === 0 ? <th key={i} scope="row">{v}</th> : <td key={i} className={heads[i][1] ? "is-num" : undefined}>{v}</td>))}</tr>)}</tbody>
    </table>
  );
}
