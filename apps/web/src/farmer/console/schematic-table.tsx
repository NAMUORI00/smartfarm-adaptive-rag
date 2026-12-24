import type { FarmLayout } from "../../farm-spatial";
import { FarmIcon } from "../FarmIcon";
import { L, place } from "../i18n";
import { shortStamp } from "../time-format";
import { bedRange } from "./Plan";
import { unreadWord } from "./record-state";
import type { ReadState } from "./record-state";
import { kindRows, listed } from "./schematic";
import type { Change, DeviceView } from "./schematic";

/**
 * The machines in words, under the drawing: both zones side by side while
 * there is room, a list per zone when there is not. A cell or a row is one
 * button and opens that machine's controls beside the screen.
 */
type OnPick = (view: DeviceView) => void;

/** `read`: whether the change records have come. A machine is only called unchanged, and a change nobody's, once they have. */
const who = (c: Change, read: ReadState) => (c.by === "ai" ? L("AI 제안", "AI proposal") : c.by === "hand" ? L("작업자 직접", "by hand") : read !== "ready" ? L(`변경자 ${unreadWord(read)}`, `by: ${unreadWord(read).toLowerCase()}`) : L("변경자 기록 없음", "not logged"));
const changeSaid = (c: Change | null, read: ReadState) => (c ? `${shortStamp(c.at)}${c.asked ? ` ${c.asked}` : ""}, ${who(c, read)}` : unreadWord(read) || L("기록 없음", "no record"));
/** The whole of a machine in one line, in the order it is printed. */
const said = (v: DeviceView, zone: string, read: ReadState) => [`${zone} ${v.name}: ${v.state || L("받는 중", "receiving")}`, v.detail, v.mode, (v.known || v.change) && `${L("마지막 변경", "last change")} ${changeSaid(v.change, read)}`].filter(Boolean).join(", ");

function State({ v }: { v: DeviceView }) {
  // A thermometer that reads as it should neither runs nor stops, and of a machine that has said nothing nobody knows: neither has a lamp.
  return <span className="con-equipment-state"><i className={(v.sensor || !v.known) && !v.check ? "con-equipment-nolamp" : `con-lamp ${v.check ? "is-warn" : v.on ? "is-run" : ""}`} aria-hidden="true" />{v.state ? <b>{v.state}</b> : <span className="is-quiet">{L("받는 중", "Receiving")}</span>}</span>;
}
/** How far open or turned up; for the rest, the fact that belongs beside the state. */
function Extent({ v }: { v: DeviceView }) {
  if (v.sensor) return <span className="con-equipment-extent is-long">{v.detail}</span>;
  if (v.detail) return <span className={`con-equipment-extent ${v.check ? "is-check" : ""}`}>{v.detail}</span>;
  return <span className="con-equipment-extent">{v.percent !== null && <i className="con-equipment-bar" aria-hidden="true"><i style={{ width: `${v.percent}%` }} /></i>}</span>;
}
/** How it is run, and for how long it has been by hand: in a narrow column the second goes under the first, as who made a change goes under its time. */
function Mode({ v }: { v: DeviceView }) {
  if (v.sensor) return null;
  const [word, more] = (v.brief ?? "").split(", ");
  return <span className={v.manual ? "con-equipment-mode" : "con-equipment-mode is-quiet"}>{word}{more && <><span className="is-join">, </span><span className="is-under">{more}</span></>}</span>;
}
function Changed({ v, read, named = false }: { v: DeviceView; read: ReadState; named?: boolean }) {
  const c = v.change;
  // A machine that has said nothing: that it was never changed cannot be said either.
  if (!c && !v.known) return <span className="con-equipment-change" />;
  if (!c && read !== "ready") return <span className="con-equipment-change is-quiet">{named ? L(`변경 기록 ${unreadWord(read)}`, `Changes: ${unreadWord(read).toLowerCase()}`) : unreadWord(read)}</span>;
  if (!c) return <span className="con-equipment-change is-quiet">{named ? L("변경 기록 없음", "No change on record") : L("기록 없음", "No record")}</span>;
  return (
    <span className="con-equipment-change">
      {named && <span className="is-quiet">{L("변경", "Changed")} </span>}
      <span>{shortStamp(c.at)}</span><span className="is-join">{c.asked ? " " : ", "}</span><span className="is-under">{c.asked && `${c.asked}, `}<span className={`is-who ${c.by === "ai" ? "is-ai" : c.by ? "" : "is-quiet"}`}>{who(c, read)}</span></span>
    </span>
  );
}

/** "1~9번 베드", "Beds 1 to 9": the beds a zone's machines reach, said once at its head. */
export function zoneBeds(layout: Pick<FarmLayout, "beds">, zoneId: string): string {
  const range = bedRange(layout.beds.filter((b) => b.zone_id === zoneId).map((b) => b.label));
  return L(`${range} 베드`, `Beds ${range.replace(/~/g, " to ")}`);
}

export function PairTable({ layout, views, held, selected, read, onPick }: { layout: FarmLayout; views: DeviceView[]; held: (zoneId: string) => boolean; selected: string | null; read: ReadState; onPick: OnPick }) {
  const zones = layout.zones, rows = kindRows(views, zones.map((z) => z.id));
  return (
    <table className="con-table con-equipment-pair">
      <caption className="con-sr">{L("구역별 설비 상태", "Equipment by zone")}</caption>
      <colgroup><col className="con-equipment-kind" />{zones.map((z) => <col key={z.id} />)}</colgroup>
      <thead>
        <tr>
          <th scope="col">{L("설비", "Equipment")}</th>
          {zones.map((z) => (
            <th scope="col" key={z.id}>
              <span className="con-equipment-zonehead"><strong>{place(z.label)}</strong><span>{zoneBeds(layout, z.id)}</span>{held(z.id) && <em className="con-tag is-warn">{L("조작 보류", "On hold")}</em>}</span>
              <span className="con-equipment-cols" aria-hidden="true"><span>{L("상태", "State")}</span><span /><span>{L("운전", "Mode")}</span><span>{L("마지막 변경", "Last change")}</span></span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <th scope="row"><span className="con-equipment-kindname"><FarmIcon name={r.icon} />{r.name}</span></th>
            {r.cells.map((v, i) => (v ? (
              <td key={zones[i].id} className={`${v.check ? "is-check" : ""} ${selected === v.key ? "is-selected" : ""}`}>
                <button type="button" className="con-equipment-cell" data-device={v.key} aria-pressed={selected === v.key} aria-label={said(v, place(zones[i].label), read)} onClick={() => onPick(v)}>
                  <State v={v} /><Extent v={v} /><Mode v={v} /><Changed v={v} read={read} /><FarmIcon name="chevron" />
                </button>
              </td>
            ) : <td key={zones[i].id} className="is-none">{L("없음", "None")}</td>))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Rows that stand alone: one zone's machines, or both zones' under a filter (then each says its zone). */
export function DeviceRows({ views, zoneName, withZone = false, selected, read, onPick }: { views: DeviceView[]; zoneName: (id: string) => string; withZone?: boolean; selected: string | null; read: ReadState; onPick: OnPick }) {
  return (
    <ul className={`con-equipment-rows ${withZone ? "has-zone" : ""}`}>
      {views.map((v) => (
        <li key={v.key} className={`${v.check ? "is-check" : ""} ${selected === v.key ? "is-selected" : ""}`}>
          <button type="button" className={`con-equipment-row ${v.detail ? "has-detail" : ""}`} data-device={v.key} aria-pressed={selected === v.key} aria-label={said(v, zoneName(v.zoneId), read)} onClick={() => onPick(v)}>
            <span className="con-equipment-kindname"><FarmIcon name={v.icon} /><span>{withZone && <small>{zoneName(v.zoneId)} </small>}{v.name}</span></span>
            <State v={v} /><Extent v={v} /><span className="con-equipment-more"><Mode v={v} /><Changed v={v} read={read} named /></span><FarmIcon name="chevron" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ZoneLists({ layout, views, first, held, selected, read, onPick }: { layout: FarmLayout; views: DeviceView[]; first: string | null; held: (zoneId: string) => boolean; selected: string | null; read: ReadState; onPick: OnPick }) {
  const zones = [...layout.zones].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  const zoneName = (id: string) => place(layout.zones.find((z) => z.id === id)?.label);
  return zones.map((z) => (
    <section key={z.id} className="con-equipment-zone" aria-labelledby={`con-equipment-${z.id}`}>
      <h3 className="con-sub" id={`con-equipment-${z.id}`}>{L(`${place(z.label)} 설비`, `${place(z.label)} equipment`)}<small>{zoneBeds(layout, z.id)}</small>{held(z.id) && <em className="con-tag is-warn">{L("조작 보류", "On hold")}</em>}</h3>
      <DeviceRows views={listed(views.filter((v) => v.zoneId === z.id))} zoneName={zoneName} selected={selected} read={read} onPick={onPick} />
    </section>
  ));
}
