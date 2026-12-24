import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { deviceIcon } from "../stage-cues";
import { shortStamp } from "../time-format";
import { CHART_LEFT, clock, END_GAP, useWidth } from "./charts";
import { clusters } from "./climate-events";
import type { AlertSpan, EventLane, Happening, LaneBar, LaneMark } from "./climate-events";
import { LANE } from "./climate-model";
import type { LogKind } from "./log-rows";
import { fitting, labelWidth } from "./plan-geometry";
import { hourTicks } from "./readings";
import { kindIcon, kindWord } from "./RecentEvents";

/** On a phone a lane's name stands on a line of its own, this much over it. The hours over the lanes, when no chart above prints them, take as much. */
const NAME = 24, HOURS = 24;
const LETTERS = 13;

/**
 * What happened under the lines, on the same time and margins: machines as
 * bars for as long as they are known to have run, alerts as bars that can be
 * pressed, single moments as marks. Every mark opens its record.
 */
export function EventLanes({ lanes, t0, t1, cursor, onCursor, hours, onOpen, narrow, room }: {
  lanes: EventLane[]; t0: number; t1: number; cursor: number | null; onCursor: (t: number | null) => void; hours: boolean; onOpen: (kind: LogKind, row: string) => void; narrow: boolean; /** The right margin every chart and lane shares. */ room: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const left = narrow ? 40 : CHART_LEFT, right = narrow ? 12 : room;
  const head = hours ? HOURS : 0, w = Math.max(0, width - left - right);
  let height = head;
  const rows = lanes.map((lane) => { const top = height, tall = LANE + (narrow && (lane.name || lane.sum) ? NAME : 0); height += tall; return { lane, top, tall, middle: height - LANE / 2 }; });
  const X = (t: number) => left + Math.max(0, Math.min(1, (t - t0) / Math.max(1, t1 - t0))) * w;
  return (
    <div className={`con-climate-lanes ${narrow ? "is-narrow" : ""}`} ref={ref} style={{ height }} onPointerLeave={() => onCursor(null)}
      onPointerMove={(e) => { const x = e.clientX - e.currentTarget.getBoundingClientRect().left - left; onCursor(x < 0 || x > w ? null : t0 + (x / Math.max(1, w)) * (t1 - t0)); }}>
      {width > 0 && (
        <>
          <svg width={width} height={height} aria-hidden="true">
            {hourTicks(t0, t1, Math.max(3, Math.floor(w / 90))).map((t) => <g key={t}><line x1={X(t)} x2={X(t)} y1={head} y2={height} className="con-chart-grid is-hour" />{hours && <text x={Math.min(X(t), width - 18)} y={16} textAnchor="middle">{clock(t)}</text>}</g>)}
            {rows.map(({ lane, middle }) => <line key={lane.id} x1={left} x2={left + w} y1={middle} y2={middle} className="con-lane-line" />)}
            {cursor !== null && cursor >= t0 && cursor <= t1 && <line x1={X(cursor)} x2={X(cursor)} y1={head} y2={height} className="con-chart-cursor" />}
          </svg>
          <ul aria-label={L("같은 시간의 기록", "Records over the same time")}>
            {rows.map(({ lane, top, tall }) => (
              <li key={lane.id} style={{ top, height: tall }}>
                {lane.name && <span className="con-climate-lane-icon" style={{ width: left - 8 }}><FarmIcon name={lane.target ? deviceIcon(lane.target) : kindIcon(lane.kind)} /></span>}
                {(lane.name || lane.sum) && <p className="con-climate-lane-name" style={narrow ? { left } : { width: right - END_GAP }}>{lane.name && <b title={lane.name}>{lane.name}</b>}<span>{lane.sum}</span></p>}
                {lane.bars.map((b, i) => <Bar key={b.id} bar={b} x={X(b.from)} size={Math.max(3, X(b.to) - X(b.from))} edge={left + w} next={lane.bars[i + 1] ? X(lane.bars[i + 1].from) : left + w} onOpen={onOpen} />)}
                <LaneMarks lane={lane} X={X} left={left} right={left + w} width={width} reach={narrow ? 24 : 20} onCursor={onCursor} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** A stretch of time: a machine's in one state, or an alert's, which is a button to its record and never too narrow to press. Its words stand on it, or beside it when it is too short and there is room before the next. */
function Bar({ bar, x, size, edge, next, onOpen }: { bar: LaneBar; x: number; size: number; edge: number; next: number; onOpen: (kind: LogKind, row: string) => void }) {
  const look = `con-climate-bar is-${bar.look} ${bar.before ? "is-before" : ""} ${bar.after ? "is-after" : ""}`, room = bar.row ? next - x - size - 12 : 0;
  // The fullest wording that fits either way: a zone's name is worth more than words that stand inside.
  const words = bar.words.find((t) => fitting([t], Math.max(size - 16, room), LETTERS)) ?? "", on = fitting([words], size - 16, LETTERS), beside = on ? "" : words;
  if (!bar.row) return <span className="con-climate-span" style={{ left: x, width: size }}><span aria-hidden="true" className={look} title={bar.title}>{on}</span><span className="con-sr">{bar.title}</span></span>;
  const row = bar.row;
  const wide = Math.max(40, size), from = Math.min(x, edge - wide);
  return (
    <button type="button" className="con-climate-span" data-spot={`bar:${row}`} style={{ left: from, width: wide }} title={bar.title} onClick={() => onOpen("alert", row)}>
      <span className={look} style={{ marginLeft: x - from, maxWidth: size }}>{on}</span>
      {beside && <span className="con-climate-beside" style={{ left: x - from + size + 1 }}>{beside}</span>}
      {!on && !beside && <span className="con-sr">{bar.words[0]}</span>}
    </button>
  );
}

/** The marks of one lane. Marks a fingertip cannot tell apart share one button; a mark with room beside it prints its words. */
function LaneMarks({ lane, X, left, right, width, reach, onCursor, onOpen }: { lane: EventLane; X: (t: number) => number; left: number; right: number; width: number; reach: number; onCursor: (t: number | null) => void; onOpen: (kind: LogKind, row: string) => void }) {
  const groups = clusters(lane.marks.map((m): LaneMark & { x: number } => ({ ...m, x: X(m.at) })), reach * 2);
  /** Where the last printed words end. */
  let used = left;
  return groups.map((g, i) => {
    const first = g[0], last = g[g.length - 1], size = last.x - first.x + reach * 2, from = Math.min(first.x - reach, width - size), next = groups[i + 1]?.[0];
    const more = g.length > 1 ? L(` 외 ${g.length - 1}건`, ` +${g.length - 1}`) : "";
    const options = [`${last.text}${more}`];
    // The hours stand right over the lanes and the list under them has the minute. Beside a machine's bar the bar already speaks; elsewhere the words go right of the mark, or left of the last one at the edge.
    const after = lane.bars.length ? "" : fitting(options, (next ? next.x - reach : right) - last.x - 14, LETTERS);
    const ahead = lane.bars.length || after || next ? "" : fitting(options, first.x - 14 - used, LETTERS);
    used = last.x + (after ? labelWidth(after, LETTERS) + 20 : reach);
    const titles = [...g].reverse().map((m) => m.title), words = after || ahead;
    return (
      <button key={first.id} type="button" className="con-climate-mark" data-spot={`mark:${last.id}`} style={{ left: from, width: size }} title={titles.join("\n")} aria-label={g.length > 1 && words ? `${words}: ${titles.join("; ")}` : titles.join("; ")} onClick={() => onOpen(lane.kind, last.row)} onFocus={() => onCursor(last.at)} onBlur={() => onCursor(null)}>
        {g.map((m) => <i key={m.id} className={`is-${m.look} ${lane.bars.length ? "is-edge" : ""}`} style={{ left: m.x - from }} />)}
        {words && <span style={after ? { left: last.x - from + 5 } : { right: size - (first.x - from) + 5 }}>{words}</span>}
      </button>
    );
  });
}

type Line = Pick<Happening, "id" | "at" | "kind" | "where" | "text" | "result" | "tone" | "row"> & { note: string };

/** The same happenings in words: open alerts first, then the latest. */
export function EventWords({ items, spans, t0, count, all, unread, onMore, onCursor, onOpen, onAll }: {
  items: readonly Happening[]; spans: readonly AlertSpan[]; t0: number; count: number; /** Every line, not only the first `count`. */ all: boolean; /** The lists that have not come, in words. */ unread: string; onMore: () => void;
  onCursor: (t: number | null) => void; onOpen: (kind: LogKind, row: string) => void; onAll: () => void;
}) {
  const alert = (s: AlertSpan): Line => ({ id: s.row, at: s.from, kind: "alert", where: s.where, text: s.text, note: s.note, result: s.result, tone: s.tone, row: s.row });
  const lines = [...spans.filter((s) => s.to === null).map(alert), ...[...spans.filter((s) => s.to !== null).map(alert), ...items.map((h) => ({ ...h, note: "" }))].sort((a, b) => b.at - a.at)];
  // An alert that began before the chart does has no place on it.
  const point = (l: Line) => () => onCursor(l.at >= t0 ? l.at : null), leave = () => onCursor(null);
  return (
    <section className="con-climate-words" aria-labelledby="con-climate-words">
      <header>
        <h3 id="con-climate-words">{L("이 기간의 기록", "Records of this period")} <small>{L(`${lines.length}건`, String(lines.length))}</small></h3>
        <button type="button" className="con-link" data-spot="all" onClick={onAll}>{L("기록 전체", "Full log")}</button>
      </header>
      {unread && <p>{unread}</p>}
      {lines.length === 0 ? !unread && <p>{L("이 기간에 남은 기록이 없습니다.", "Nothing was recorded in this period.")}</p> : (
        <ol>
          {lines.slice(0, all ? undefined : count).map((l) => (
            <li key={l.id}>
              <button type="button" data-spot={`row:${l.id}`} onClick={() => onOpen(l.kind, l.row)} onPointerEnter={point(l)} onPointerLeave={leave} onFocus={point(l)} onBlur={leave}>
                <time dateTime={new Date(l.at).toISOString()}>{shortStamp(new Date(l.at).toISOString())}</time>
                <span className="con-climate-kind"><FarmIcon name={kindIcon(l.kind)} />{kindWord(l.kind)}</span>
                <span className="con-climate-where">{l.where}</span>
                <span className="con-climate-text">{l.text}{l.note && " "}{l.note && <small>{l.note}</small>}</span>
                <span className={`con-climate-result is-${l.tone}`}>{l.result}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {!all && lines.length > count && <button type="button" className="con-btn" onClick={onMore}>{L(`${lines.length - count}건 더 보기`, `Show ${lines.length - count} more`)}</button>}
    </section>
  );
}
