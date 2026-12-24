import { L } from "../i18n";
import { END_GAP, LineChart, LineKey } from "./charts";
import type { ChartMark } from "./charts";
import { durationText, lowHigh, pastOf, rangeText, timeOutside } from "./climate-model";
import type { Track, ZoneTrack } from "./climate-model";
import { domain } from "./readings";
import { unreadWord } from "./record-state";
import type { ReadState } from "./record-state";

/** How one zone stood over the period, in words: lowest and highest, or that it stood still, the time outside the farm's range when there is one, and how long nothing was written down. */
function Spent({ track, zone, start, end }: { track: Track; zone: ZoneTrack; start: number; end: number }) {
  const ends = lowHigh(zone.samples);
  if (!ends && zone.past !== "ready") return <span>{L(`지난 측정값 ${unreadWord(zone.past)}`, `Past readings: ${unreadWord(zone.past).toLowerCase()}`)}</span>;
  if (!ends) return <span>{track.recorded ? L("이 기간의 기록 없음", "No record in this period") : L("지난 기록 없음", "No past record")}</span>;
  const spent = timeOutside(zone.samples, track.lower, track.upper, end, start), outside = spent?.outside ?? null, low = ends.low.toFixed(track.digits), high = ends.high.toFixed(track.digits);
  return (
    <>
      {low === high ? <span>{L("변화 없음", "No change")}</span> : <><span>{L("최저", "Low")} <b>{low}</b></span><span>{L("최고", "High")} <b>{high}</b></span></>}
      {outside !== null && <span className={outside ? "is-warn" : undefined} title={L("다음 기록까지 같은 값이 이어졌다고 보고 시간을 셉니다.", "Each recorded value counts until the next one.")}>{outside ? L(`기준 밖 ${durationText(outside)}`, `Out of range ${durationText(outside)}`) : L("기준 밖 없음", "Never out of range")}</span>}
      {spent && spent.missing > 0 && <span>{L(`자료 없음 ${durationText(spent.missing)}`, `No data ${durationText(spent.missing)}`)}</span>}
    </>
  );
}

function ZoneHead({ track, zone, name, start, end, onOpen }: { track: Track; zone: ZoneTrack; name: string; start: number; end: number; onOpen: () => void }) {
  const doubt = zone.state === "suspect" || zone.state === "held";
  const out = zone.state === "low" || zone.state === "high";
  return (
    <li className={doubt || out ? "has-act" : undefined}>
      <p className="con-climate-zone">
        <LineKey slot={zone.slot} />
        <span>{name}</span>
        {zone.state === "suspect" ? <em className="con-tag is-warn">{L("센서 확인", "Check sensor")}</em>
          : zone.state === "held" ? <em className="con-tag">{L("계산 보류", "On hold")}</em>
          : zone.state === "missing" ? <small>{L("없음", "None")}</small>
          : <strong className={out ? "is-warn" : undefined}>{zone.text}</strong>}
        {out && <em className="is-warn">{zone.state === "low" ? L("기준보다 낮음", "Below range") : L("기준보다 높음", "Above range")}</em>}
      </p>
      <p className="con-climate-spent">
        {zone.state === "suspect" ? <span>{L("수신", "reads")} {zone.text} {track.unit}</span>
          : zone.state === "held" ? <span>{L("센서 확인 전", "Until the sensor is checked")}</span>
          : zone.state === "missing" ? null
          : <Spent track={track} zone={zone} start={start} end={end} />}
      </p>
      {(doubt || out) && <button type="button" className="con-btn" data-spot={`head:${track.key}:${zone.zoneId}`} onClick={onOpen}>{doubt ? L("센서 보기", "View sensor") : L("측정값 열기", "Open reading")}</button>}
    </li>
  );
}

/** Why nothing is drawn, when nothing is and the head does not say so already. */
function blankText(track: Track): string | null {
  const unread = (state: ReadState) => (state === "failed" ? L("지난 측정값을 받지 못했습니다.", "The past readings did not arrive.") : state === "loading" ? L("지난 측정값을 받는 중입니다.", "Receiving the past readings.") : null);
  if (!track.recorded) return unread(pastOf(track)) ?? L("지난 기록이 없는 측정값입니다. 지금 값만 받습니다.", "The farm keeps no record of this reading. Only its value now is received.");
  if (track.zones.every((z) => z.state === "held" || z.state === "missing")) return null;
  if (track.zones.every((z) => z.state === "suspect" || z.state === "missing")) return L("센서 확인 전이라 선을 그리지 않습니다.", "Nothing is drawn until the sensor is checked.");
  return unread(track.zones.find((z) => z.past !== "ready")?.past ?? "ready") ?? L("이 기간의 기록이 없습니다.", "No record in this period.");
}

/** Where a chart prints its lines (charts.tsx): this far from its top, and from its bottom with the hours under it or without. */
const TOP = 10, foot = (hours: boolean) => (hours ? 24 : 8);
/** How high in the plot a value stands, 0 to 1, on the scale the chart gives itself. */
function standing(track: Track, drawn: readonly ZoneTrack[]): (value: number) => number {
  const [lo, hi] = domain(drawn.flatMap((z) => z.samples.map((p) => p.value)), track.digits, [track.lower, track.upper].filter((v): v is number => v !== null));
  return (value) => (value - lo) / (hi - lo);
}
const lastValue = (z: ZoneTrack) => z.samples[z.samples.length - 1].value;

/** Where a line would end if there were one: the zone's name and why there is none, on the side the other line leaves free. */
function Unread({ silent, names, high, hours, room }: { silent: ZoneTrack[]; names: Map<string, string>; high: boolean; hours: boolean; room: number }) {
  return <p className="con-climate-unread" aria-hidden="true" style={{ width: room - END_GAP, ...(high ? { bottom: foot(hours) } : { top: TOP }) }}>{silent.map((z) => <span key={z.zoneId}>{names.get(z.zoneId)} <b className={z.state === "suspect" ? "is-warn" : undefined}>{z.state === "suspect" ? L("센서 확인", "Check sensor") : L("계산 보류", "On hold")}</b></span>)}</p>;
}

/** A chart that has no line to draw is this tall, its head included. */
export const BLANK = 100;
export const drawable = (t: Track) => t.zones.some((z) => z.samples.length > 1);

/**
 * One reading over time: its name and range, what each zone reads now and how
 * it stood, then the lines. A sensor in doubt has no line; its place says what
 * it sends and leads to the sensor. A value outside the farm's range leads to
 * the reading in its zone, with its guide and the machines there.
 */
export function ReadingChart({ track, names, t0, t1, height, cursor, onCursor, marks, hours, narrow, room, ranges, onOpen }: {
  track: Track; names: Map<string, string>; t0: number; t1: number; height: number; cursor: number | null; onCursor: (t: number | null) => void;
  marks: ChartMark[]; hours: boolean; narrow: boolean; /** The right margin every chart and lane shares. */ room: number; /** Whether the farm's ranges were read: only then is a reading without one said to have none. */ ranges: ReadState; onOpen: (track: Track, zone: ZoneTrack) => void;
}) {
  const drawn = track.zones.filter((z) => z.samples.length > 1), silent = track.zones.filter((z) => z.state === "suspect" || z.state === "held");
  const series = drawn.map((z) => ({ id: z.zoneId, label: names.get(z.zoneId) ?? z.zoneId, slot: z.slot, points: z.samples }));
  const full = height + (hours ? 16 : 0), up = standing(track, drawn);
  const id = `con-climate-${track.key}`, blank = drawn.length ? null : blankText(track);
  return (
    <section className="con-climate-chart" aria-labelledby={id}>
      <header>
        <div className="con-climate-title">
          <h3 id={id}>{track.name}{track.unit && <small> {track.unit}</small>}</h3>
          <p>{track.lower !== null || track.upper !== null ? <><i className="con-climate-band" aria-hidden="true" />{L("재배 기준", "Farm range")} {rangeText(track.lower, track.upper)}</> : track.derived ? L("온도와 습도로 계산한 값", "From temperature and humidity") : ranges === "ready" ? L("재배 기준 없음", "No farm range") : L(`재배 기준 ${unreadWord(ranges)}`, `Farm range: ${unreadWord(ranges).toLowerCase()}`)}</p>
        </div>
        <ul>{track.zones.map((z) => <ZoneHead key={z.zoneId} track={track} zone={z} name={names.get(z.zoneId) ?? z.zoneId} start={t0} end={t1} onOpen={() => onOpen(track, z)} />)}</ul>
      </header>
      {drawn.length > 0 && (
        <div className="con-climate-plot">
          <LineChart title={track.name} unit={track.unit} digits={track.digits} series={series} lower={track.lower} upper={track.upper} t0={t0} t1={t1} height={full} cursor={cursor} onCursor={onCursor} hours={hours} marks={marks} compact={narrow} room={room} />
          {!narrow && silent.length > 0 && <Unread silent={silent} names={names} high={drawn.every((z) => up(lastValue(z)) > 0.45)} hours={hours} room={room} />}
        </div>
      )}
      {blank && <p className="con-climate-blank">{blank}</p>}
    </section>
  );
}
