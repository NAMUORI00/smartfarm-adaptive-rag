import { memo, useEffect, useRef } from "react";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import type { Lang } from "../i18n";
import { LineKey } from "./charts";
import { groupTitle, pastOf, samePh } from "./climate-model";
import type { GroupId, Track, ZoneTrack } from "./climate-model";
import { domain, spacingOf } from "./readings";
import { unreadWord } from "./record-state";

type Zones = { id: string; label: string; slot: number }[];

/** Both zones over the period on one scale, as wide as its column. The first is wider and underneath, so two that read the same are both seen. */
function PairSpark({ track, t0, t1 }: { track: Track; t0: number; t1: number }) {
  const drawn = track.zones.filter((z) => z.samples.length > 1);
  if (!drawn.length) return <span aria-hidden="true" />;
  const width = 100, height = 28;
  const range = [track.lower, track.upper].filter((v): v is number => v !== null);
  const [lo, hi] = domain(drawn.flatMap((z) => z.samples.map((p) => p.value)), track.digits, range);
  const X = (t: number) => 3 + ((t - t0) / Math.max(1, t1 - t0)) * (width - 6), Y = (v: number) => 4 + (1 - (v - lo) / (hi - lo)) * (height - 8);
  const line = (z: ZoneTrack) => {
    const hole = spacingOf(z.samples) * 3.5;
    let before = -Infinity;
    return z.samples.map((p) => { const t = Date.parse(p.time), joined = t - before <= hole; before = t; return `${joined ? "L" : "M"}${X(t).toFixed(1)} ${Math.round(Y(p.value))}`; }).join("");
  };
  return (
    <svg className="con-climate-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {track.lower !== null && track.upper !== null && <rect x={0} width={width} y={Y(track.upper)} height={Math.max(0, Y(track.lower) - Y(track.upper))} className="con-chart-band" />}
      {drawn.map((z, i) => <path key={z.zoneId} d={line(z)} className={`con-chart-line is-z${z.slot} ${i === 0 && drawn.length > 1 ? "con-climate-under" : "is-spark"}`} />)}
    </svg>
  );
}

/** What a zone reads now: the value, or why there is none. */
export function NowValue({ zone }: { zone: ZoneTrack }) {
  switch (zone.state) {
    case "suspect": return <><em className="is-warn">{L("센서 확인", "Check")}<span className="con-sr">{L("", " sensor")}</span></em><small>{L(`수신 ${zone.text}`, `reads ${zone.text}`)}</small></>;
    case "held": return <small>{L("계산 보류", "On hold")}</small>;
    case "missing": return <small>{L("없음", "None")}</small>;
    case "low": return <><b className="is-warn">{zone.text}</b><em className="is-warn">{L("낮음", "Low")}</em></>;
    case "high": return <><b className="is-warn">{zone.text}</b><em className="is-warn">{L("높음", "High")}</em></>;
    default: return <b>{zone.text}</b>;
  }
}

type ListProps = {
  /** Listed so a change of language draws the list again. */
  lang: Lang;
  tracks: Track[]; zones: Zones; chosen: string[]; t0: number; t1: number; hours: number;
  status: string; onToggle: (key: string) => void; onAutomatic: (() => void) | null;
};

/**
 * Every reading of the house in one column of rows, grouped the way the house
 * is: a press puts a reading on the charts or takes it off. Readings the farm
 * keeps no record of are listed with their value only.
 */
export const ReadingList = memo(function ReadingList({ tracks, zones, chosen, t0, t1, hours, status, onToggle, onAutomatic }: ListProps) {
  const groups = [...new Set(tracks.map((t) => t.group))];
  const box = useRef<HTMLDivElement>(null), here = useRef(false);
  // A reading chosen by an address or by the search is brought into sight. What is pressed in the list is in sight already, and the list stays where it is.
  useEffect(() => {
    const el = box.current, own = here.current;
    here.current = false;
    const rows = own || !el ? [] : [...el.querySelectorAll<HTMLElement>('[aria-pressed="true"]')];
    if (!el || !rows.length) return;
    const view = el.getBoundingClientRect(), head = el.firstElementChild?.clientHeight ?? 0, places = rows.map((r) => r.getBoundingClientRect());
    if (!places.some((r) => r.top >= view.top + head && r.bottom <= view.bottom)) el.scrollTop += places[0].top - view.top - el.clientHeight / 3;
  }, [chosen.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (key: string) => { here.current = true; onToggle(key); };
  const row = (t: Track) => {
    const on = chosen.includes(t.key);
    const cells = (
      <>
        <span className="con-climate-check" aria-hidden="true">{t.recorded && <i>{on && <FarmIcon name="check" />}</i>}</span>
        <span className="con-climate-name">{t.name}{t.unit && <small>{`\u00A0${t.unit}`}</small>}</span>
        {t.zones.map((z, i) => <span key={z.zoneId} className={`con-climate-now is-${z.state}`}><span className="con-sr">{` ${zones[i]?.label ?? ""} `}</span><NowValue zone={z} /></span>)}
        {t.recorded ? <PairSpark track={t} t0={t0} t1={t1} /> : <small className="con-climate-norecord">{unreadWord(pastOf(t)) || L("기록 없음", "No record")}</small>}
      </>
    );
    return <li key={t.key}>{t.recorded || on ? <button type="button" className="con-climate-row" aria-pressed={on} onClick={() => pick(t.key)}>{cells}</button> : <div className="con-climate-row">{cells}</div>}</li>;
  };
  return (
    <div className={`con-climate-list ${zones.length === 1 ? "is-single" : zones.length > 2 ? "is-many" : ""}`} id="con-climate-list">
      <div className="con-climate-scroll" ref={box}>
        <div className="con-climate-cols" aria-hidden="true">
          <span />
          <span>{L("측정값", "Reading")}</span>
          {zones.map((z) => <span key={z.id}><LineKey slot={z.slot} /><span>{z.label}</span></span>)}
          <span><span className="con-climate-last">{L("최근", "Last")}</span>{L(`${hours}시간`, `${hours} h`)}</span>
        </div>
        {groups.map((g: GroupId) => {
          const own = tracks.filter((t) => t.group === g), measured = own.filter((t) => !t.derived), derived = own.filter((t) => t.derived);
          return (
            <section key={g} aria-label={groupTitle(g)}>
              <h3>{groupTitle(g)}</h3>
              <ul>{measured.map(row)}</ul>
              {samePh(measured) && <p className="con-climate-same">{L("양액 pH와 공급 pH는 지금 같은 값으로 들어옵니다.", "Nutrient solution pH and supply pH now arrive as the same value.")}</p>}
              {derived.length > 0 && <><AirFormula /><ul>{derived.map(row)}</ul></>}
            </section>
          );
        })}
      </div>
      {(status || onAutomatic) && (
        <footer>
          <p role="status">{status}</p>
          {onAutomatic && <button type="button" className="con-link" onClick={onAutomatic}>{L("볼 만한 측정값으로 고르기", "Choose the readings worth a look")}</button>}
        </footer>
      )}
    </div>
  );
});

/** How dryness and dew point are worked out and what they mean, folded away. */
function AirFormula() {
  return (
    <details className="con-climate-formula">
      <summary>{L("온도와 습도로 계산한 값", "Worked out from temperature and humidity")}</summary>
      <dl>
        <dt>{L("공기 건조 정도 (VPD)", "Air dryness (VPD)")}</dt>
        <dd>{L("공기가 물을 더 머금을 수 있는 정도. 클수록 건조합니다.", "How much more water the air could hold. Larger is drier.")}<span className="con-num">es = 0.6108 × e^(17.27 T ÷ (T + 237.3))<br />VPD = es × (1 − RH ÷ 100)</span></dd>
        <dt>{L("이슬점", "Dew point")}</dt>
        <dd>{L("공기가 이 온도까지 식으면 물방울이 맺히기 시작합니다.", "Cooled to this temperature, the air starts to leave drops of water.")}<span className="con-num">g = ln(RH ÷ 100) + 17.27 T ÷ (T + 237.3)<br />{L("이슬점", "Dew point")} = 237.3 g ÷ (17.27 − g)</span></dd>
        <dt>{L("쓴 값", "Taken from")}</dt>
        <dd>{L("T는 재배실 온도, RH는 상대 습도입니다. 잎 온도 센서가 없어 공기 온도로 계산합니다.", "T is the room temperature, RH the relative humidity. There is no leaf sensor, so the air temperature is used.")}</dd>
      </dl>
    </details>
  );
}

/** On a phone: the readings with a record in one line to swipe through, and a button that unfolds them all. */
export function ReadingStrip({ tracks, chosen, open, onPick, onOpen }: { tracks: Track[]; chosen: string | null; open: boolean; onPick: (key: string) => void; onOpen: () => void }) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The chosen one stands at the left with an edge of the one before it, so it shows that there is more that way.
    const bring = () => {
      const box = strip.current, el = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (box && el) box.scrollTo({ left: Math.max(0, el.offsetLeft - 16) });
    };
    bring();
    // Names change width when the typeface arrives.
    if (document.fonts.status === "loading") void document.fonts.ready.then(bring);
  }, [chosen]);
  return (
    <div className="con-climate-pick">
      <div className="con-climate-strip" ref={strip} role="group" aria-label={L("그래프로 볼 측정값", "Reading on the chart")}>
        {tracks.filter((t) => t.recorded).map((t) => (
          <button key={t.key} type="button" aria-pressed={t.key === chosen} onClick={() => onPick(t.key)}>
            <span>{t.name}</span>
            <span className="con-climate-chip">{t.zones.map((z) => <span key={z.zoneId}><LineKey slot={z.slot} />{z.state === "suspect" ? <em className="is-warn">{L("확인", "Check")}</em> : z.state === "held" ? <small>{L("보류", "Held")}</small> : z.state === "missing" ? <small>{L("없음", "None")}</small> : <b className={z.state === "low" || z.state === "high" ? "is-warn" : undefined}>{z.text}</b>}</span>)}</span>
          </button>
        ))}
      </div>
      <button type="button" className="con-climate-unfold" aria-expanded={open} aria-controls="con-climate-list" onClick={onOpen}>{L("전체", "All")}<span className="con-sr">{L(" 측정값", " readings")}</span><FarmIcon name={open ? "up" : "down"} /></button>
    </div>
  );
}
