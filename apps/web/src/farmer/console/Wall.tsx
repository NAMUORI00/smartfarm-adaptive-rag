import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { Actuator, Alert, Metric } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { getLang, L, place, term } from "../i18n";
import { useHalted } from "../OperatingPanel";
import { workPlan } from "../report-lines";
import { readingValue } from "../SensorReadings";
import { deviceShortLabel } from "../stage-cues";
import { shortStamp, stamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { placedWhat, urgencyWord } from "./brief-lines";
import { marksOn } from "./day-list";
import { markedIds } from "./day-marks";
import type { BriefItem } from "../ai-brief";
import { deviceState } from "./finder-items";
import { useFocusReturn, useKeysWithin, useSetAside } from "./finder-window";
import { incidents, openIncidents } from "./incidents";
import { labelWidth } from "./plan-geometry";
import { outsideText, READOUT_KEYS } from "./Readouts";
import { nameRoom, reading } from "./readings";
import type { ConsoleScreenProps } from "./types";
import { useBox, WallPlan } from "./WallPlan";
import { ago, changesToday, clockText, dateText, doubtSince, harvestToday, linesOf, openEvents, receive, receptionState, secondStamp, shareRows, standing, stoodStill, valuesOf, wallShape } from "./wall-state";
import type { Line, Reception, WallList } from "./wall-state";
import "./charts.css";
import "./wall.css";

/* ---------------------------------------------------- what a wall display needs */
function useViewport() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => { const on = () => setSize(read()); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []);
  return size;
}

/**
 * The time, renewed on every full second or minute. The seconds live inside
 * the parts that print them, so the rest of the wall is drawn again only for
 * new readings and for the minute, which also turns "today" over at midnight
 * while nothing is received.
 */
function useNow(step: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let id = 0;
    const wait = () => { id = window.setTimeout(() => { setNow(Date.now()); wait(); }, step - (Date.now() % step)); };
    wait();
    return () => window.clearTimeout(id);
  }, [step]);
  return now;
}
const SECOND = 1000, MINUTE = 60_000;

/** Awake for a few seconds after a hand moves: the two buttons show only then. */
function useAwake(ms = 4000): boolean {
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    let id = 0;
    const wake = () => { setAwake(true); window.clearTimeout(id); id = window.setTimeout(() => setAwake(false), ms); };
    const move = (e: PointerEvent) => { if (e.pointerType !== "mouse" || e.movementX || e.movementY) wake(); };
    wake();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => { window.clearTimeout(id); window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", wake); window.removeEventListener("keydown", wake); };
  }, [ms]);
  return awake;
}

/** Keeps the display on while the wall is shown, where the browser allows it; elsewhere the display follows its own settings. */
function useScreenOn() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null, gone = false;
    const ask = () => {
      if (gone || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      navigator.wakeLock.request("screen").then((got) => { if (gone) void got.release().catch(() => undefined); else lock = got; }).catch(() => undefined);
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => { gone = true; document.removeEventListener("visibilitychange", ask); void lock?.release().catch(() => undefined); };
  }, []);
}

/** Full screen is only ever entered by the button, and left again with the wall. */
function useFullscreen() {
  const [on, setOn] = useState(() => !!document.fullscreenElement);
  const ours = useRef(false);
  useEffect(() => {
    const read = () => { setOn(!!document.fullscreenElement); if (!document.fullscreenElement) ours.current = false; };
    document.addEventListener("fullscreenchange", read);
    return () => { document.removeEventListener("fullscreenchange", read); if (ours.current && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); };
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) { void document.exitFullscreen().catch(() => undefined); return; }
    // The whole page, not only the wall, so the search box can still open over it.
    document.documentElement.requestFullscreen().then(() => { ours.current = true; }).catch(() => undefined);
  };
  return { on, possible: document.fullscreenEnabled === true, toggle };
}

function useReception(metrics: Metric[]): Reception | null {
  const observedAt = latestObservedAt(metrics), values = valuesOf(metrics);
  const [r, setR] = useState(() => (observedAt ? receive(null, observedAt, values, Date.now()) : null));
  useEffect(() => { if (observedAt) setR((before) => receive(before, observedAt, values, Date.now())); }, [observedAt, values]);
  return r;
}

/* ----------------------------------------------------------------- the screen */
/** Row heights of the side lists, in units. The styles take them from here, so what is counted is what is drawn. */
const HEAD = 2.7, REST = 2, ONE = 2.85, CASE = 4.75, CASE_LINE = 1.9, TODO = 2.8, SIDE = 29.5;
/** What is wrong and comes first is said in the largest letters its column gives two lines to; the rest, and a note, in the last of these. */
const TITLES = [2.4, 2.1, 1.9, 1.7], TITLE = TITLES[3];
/** The page's margin at both sides: the tables' first letters, their last figures and the walls of the plan stand on it. */
const EDGE = 1.8;
const units = (h: number) => ({ "--h": h }) as CSSProperties;

/** The machines of a zone, in the order the plant room lists them. */
const MACHINES = ["root_zone_chiller", "heater", "irrigation_pump", "ventilation_fan", "roof_vent", "side_vent", "shade_curtain"];

/**
 * The console on a wall, read from across the room without touching anything.
 * The largest letters are the values and the first thing to look at; then the
 * alerts and the time, whether readings arrive, the machines, the plan with
 * the three places to go first, what is still open and for how long, and
 * today's harvest. It asks the server for nothing of its own. The two buttons,
 * full screen and leave, appear when a hand moves.
 */
export default function Wall({ farmId, layout, snapshot, connected, connecting, thresholds, cycles, cyclesState, recordsState, plantScales, cases, brief, events, progress, zoneLabel, go }: ConsoleScreenProps & {
  /** Whether the log's records were read: only then does an empty list mean that nothing was changed today. */
  recordsState?: "loading" | "ready" | "failed";
}) {
  const root = useRef<HTMLElement>(null);
  const view = useViewport(), { shape, u } = wallShape(view.w, view.h);
  const now = useNow(MINUTE), awake = useAwake(), full = useFullscreen();
  const metrics = snapshot?.metrics ?? [], reception = useReception(metrics);
  const staleAfter = Math.max(10, ...metrics.map((m) => m.staleAfterSeconds ?? 0));
  // The server may still answer while the sensors have gone quiet: after a minute, two at most, that is said as loudly as a lost line.
  const late = connected && !!reception && now - reception.seenAt > Math.max(MINUTE, staleAfter * SECOND), live = connected && !late;
  const halted = useHalted(farmId);
  const alerts = (snapshot?.alerts ?? []).filter((a) => a.status !== "resolved");
  // Alerts of one fault count once, as on the bar and the alert desk.
  const faults = openIncidents(incidents(snapshot?.alerts ?? [], cases));
  // How wide the tables are, in units: the whole wall, or what the lists beside them leave.
  const outside = outsideText(metrics), small = shape === "small", wide = view.w / u - (shape === "wide" ? SIDE : 0);
  // The smallest letter, in units: 1.15 of them, or the 13px that no display goes under.
  const letter = Math.max(1.15, 13 / u);
  const leave = () => go.section("map");
  useSetAside(root, ".con-finder");
  useFocusReturn(undefined, ".fm-world");
  useKeysWithin(root, leave, false);
  useScreenOn();
  useLayoutEffect(() => { root.current?.focus({ preventScroll: true }); }, []);

  return (
    <section
      ref={root} tabIndex={-1} className={`con-wallscreen is-${shape} ${awake ? "is-awake" : ""}`} aria-labelledby="con-wall-title" style={{ "--u": `${u}px` } as CSSProperties}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(); } }}
    >
      <h2 id="con-wall-title" className="con-sr">{L("벽걸이 화면", "Wall screen")}</h2>
      <header className="con-wall-band">
        <Clock farm={term(layout.farm?.name ?? layout.name ?? "") || L("우리 농장", "Our farm")} />
        {outside && <p className="con-wall-out"><span>{L("바깥", "Outside")}</span><b>{outside.split(", ").map((part, i, all) => [<span key={part}>{part}{i < all.length - 1 ? "," : ""}</span>, " "])}</b></p>}
        {faults.length > 0 && <p className={`con-wall-alarm is-${faults[0].severity === "critical" ? "danger" : "attention"}`}><FarmIcon name="warning" /><span>{L("경보", "Alerts")}</span><b>{faults.length}</b></p>}
        <ReceptionPlate reception={reception} line={{ connected, connecting }} staleAfter={staleAfter} />
      </header>
      {(late || halted || (!connected && !connecting)) && <LostLine reception={reception} connected={connected} halted={halted} />}
      <div className={`con-wall-main ${live || !snapshot ? "" : "is-stale"}`}>
        <Values {...{ layout, metrics, thresholds, alerts, live, turned: small, waiting: connecting, wide, letter, now }} />
        <Machines layout={layout} actuators={snapshot?.actuators ?? []} differs={new Set(Object.keys(progress).filter((k) => progress[k].state === "differs"))} turned={small} wide={wide} letter={letter} />
        <section className="con-wall-house" aria-labelledby="con-wall-house"><h3 id="con-wall-house" className="con-sr">{L("배치도", "Plan")}</h3>
          {cyclesState === "failed" && <p className="con-wall-note">{L("받은 재배 기록이 없어 심은 작물을 그리지 않았습니다", "No crop record has arrived, so what is planted is not drawn")}</p>}
          <WallPlan {...{ layout, snapshot, cycles, plantScales, brief, u }} connected={live} edge={small ? 16 / u : EDGE} />
        </section>
      </div>
      <Side {...{ farmId, layout, brief, events, cycles, zoneLabel, shape, u, wall: view.w / u, read: connecting ? "loading" : snapshot ? "ready" : "failed", recordsState, cyclesState, now }} />
      <div className="con-wall-tools" role="group" aria-label={L("화면 도구", "Screen tools")}>
        {full.possible && <button type="button" onClick={full.toggle}><FarmIcon name="expand" />{full.on ? L("전체 화면 끝내기", "Leave full screen") : L("전체 화면", "Full screen")}</button>}
        <button type="button" onClick={leave}><FarmIcon name="back" />{L("나가기", "Leave")}</button>
      </div>
    </section>
  );
}

function Clock({ farm }: { farm: string }) {
  const now = useNow(SECOND), { time, seconds } = clockText(now);
  return (
    <>
      <time className="con-wall-clock"><b>{time}</b><span>{seconds}</span></time>
      <p className="con-wall-day"><b>{dateText(now)}</b><span>{farm}</span></p>
    </>
  );
}

/** Whether readings arrive, when the last one did, and since when nothing has moved: a still wall must not pass for a dead one. */
function ReceptionPlate({ reception, line, staleAfter }: { reception: Reception | null; line: Line; staleAfter: number }) {
  const now = useNow(SECOND), state = receptionState(reception, line, staleAfter, now);
  // The public demo plays a recording back: like the bar, the wall never calls that live, nor wonders that it stands still.
  const replay = state === "ok" && !!window.__smartfarmReplay, still = state === "ok" && !replay ? stoodStill(reception, now) : null;
  const word = replay ? L("기록 재생", "Replay") : state === "ok" ? L("정상 수신", "Receiving") : state === "late" ? L("수신 지연", "Readings late") : state === "lost" ? L("수신 끊김", "Disconnected") : state === "none" ? L("측정값 없음", "No readings") : L("연결 중", "Connecting");
  return (
    <div className={`con-wall-live is-${replay ? "replay" : state}`}>
      <strong role="status"><i aria-hidden="true" />{word}</strong>
      {reception?.observedAt && <span>{L("마지막 수신", "Last received")} <b>{secondStamp(reception.observedAt, now)}</b></span>}
      {state === "late" && <span>{ago(now - reception!.seenAt)}</span>}
      {still !== null && <span>{L(`${shortStamp(new Date(still).toISOString(), new Date(now))}부터 값 변화 없음`, `No change since ${shortStamp(new Date(still).toISOString(), new Date(now))}`)}</span>}
    </div>
  );
}

/** Said across the whole wall: which moment the values below are from, or that none has come at all. A farm paused on purpose is called that, not late. */
function LostLine({ reception, connected, halted }: { reception: Reception | null; connected: boolean; halted: "paused" | "stopped" | null }) {
  const now = useNow(SECOND), at = reception?.observedAt;
  return (
    <div className={`con-wall-lost ${connected ? "is-late" : ""}`}>
      <FarmIcon name="warning" />
      <p role="alert"><strong>{!connected ? L("수신 끊김", "Disconnected") : halted === "paused" ? L("농장 운영 일시정지", "Farm operation paused") : halted === "stopped" ? L("농장 운영 종료됨", "Farm operation stopped") : L("수신 지연", "Readings late")}</strong><span>{at ? L(`아래는 ${secondStamp(at, now)} 값`, `Values below are from ${secondStamp(at, now)}`) : connected ? L("받은 측정값이 없습니다", "No readings received") : L("농장 서버에 연결하지 못했습니다", "The farm server could not be reached")}</span></p>
      {at && <b>{ago(now - reception!.seenAt)}</b>}
    </div>
  );
}

/** "6~20" ("6 to 20"), or the one limit a reading has: "6 이상", "from 6". */
function limits(range: ConsoleScreenProps["thresholds"][number] | undefined): string | null {
  const { lower = null, upper = null } = range ?? {};
  if (lower !== null && upper !== null) return L(`${lower}~${upper}`, `${lower} to ${upper}`);
  return lower !== null ? L(`${lower} 이상`, `from ${lower}`) : upper !== null ? L(`${upper} 이하`, `to ${upper}`) : null;
}

/** The seven readings of the first screen, a zone a row; on a small window a reading a row. A sensor in doubt gives no number, one gone quiet the hour of its last. */
function Values({ layout, metrics, thresholds, alerts, live, turned, waiting, wide, letter, now }: {
  layout: ConsoleScreenProps["layout"]; metrics: Metric[]; thresholds: ConsoleScreenProps["thresholds"]; alerts: Alert[]; live: boolean; turned: boolean; waiting: boolean; wide: number; letter: number; now: number;
}) {
  const keys = READOUT_KEYS.filter((key) => metrics.some((m) => m.key === key));
  if (!keys.length) return <section className="con-wall-wait" aria-label={L("구역 계측", "Zone readings")}><p role="status">{waiting ? L("측정값 받는 중", "Receiving readings") : L("받은 측정값이 없습니다", "No readings received")}</p></section>;
  const zones = nameWidth(layout, wide, letter), column = columnWidth(keys.length, wide, zones);
  // In one line where the columns are wide enough for the longest Korean name.
  const line = turned || (getLang() === "ko" && column >= 8.4);
  // "기준 1.6~2.6" where the longest of them fits its column, else the figures after a piece of the band they stand for: one wording for all.
  const ranges = new Map(keys.map((key) => [key, limits(thresholds.find((t) => t.metric === key))] as const)), word = `${L("기준", "Range")} `;
  const worded = turned || [...ranges.values()].every((r) => !r || labelWidth(word + r, letter) <= column - 0.8);
  const head = (key: string, scope: "col" | "row") => {
    const m = metrics.find((v) => v.key === key)!, says = ranges.get(key);
    // A long word would stand out over the figures below it, and from three metres the short one reads as well.
    // The unit is joined to it (U+2060): a line may otherwise break after the full stop.
    const name = term(m.label).replace(/\btemperature\b/, "temp.\u2060");
    return <th key={key} scope={scope}><span className={line ? "is-line" : undefined}>{name}{m.unit !== "pH" && <small> {m.unit}</small>}</span>{says && <em>{worded ? word : <><i aria-hidden="true" /><span className="con-sr">{word}</span></>}{says}</em>}</th>;
  };
  // The largest figures at which a value of four digits stands clear of the one before it; a column with a longer one makes room by itself.
  const figure = (key: string) => {
    const printed = metrics.filter((m) => m.key === key && reading(m, thresholds, alerts, live).state !== "suspect");
    const longest = Math.max(labelWidth("2.05", 1), ...printed.map((m) => labelWidth(readingValue(m).text, 1)));
    return { "--figure": Math.min(3.4, (column - 1.9) / longest / 1.06) } as CSSProperties;
  };
  const cell = (key: string, zoneId: string) => {
    const m = metrics.find((v) => v.key === key && v.zoneId === zoneId);
    if (!m) return <td key={`${zoneId}:${key}`} className="is-none">{L("없음", "None")}</td>;
    const r = reading(m, thresholds, alerts, live);
    if (r.state === "suspect") {
      const since = doubtSince(alerts, key, zoneId);
      return <td key={`${zoneId}:${key}`} className="is-attention"><strong className="is-word">{L("센서 확인", "Check sensor")}</strong>{since && <em>{standing(since, now)}</em>}</td>;
    }
    const flag = r.state === "low" ? L("기준보다 낮음", "Below range") : r.state === "high" ? L("기준보다 높음", "Above range") : null;
    // While everything is old the line above the table says from when; one old reading among the rest says it itself.
    const from = live && r.state === "stale" && m.observedAt ? shortStamp(m.observedAt, new Date(now)) : null;
    return (
      <td key={`${zoneId}:${key}`} className={flag ? "is-attention" : from ? "is-old" : undefined} style={figure(key)}>
        <strong>{readingValue(m).text}</strong>
        {flag ? <em>{flag}</em> : from ? <em>{L(`${from} 값`, `from ${from}`)}</em> : <span className={`con-wall-rule ${r.gauge ? "" : "is-blank"}`} aria-hidden="true">{r.gauge && <><i style={{ left: `${r.gauge.bandStart}%`, width: `${r.gauge.bandEnd - r.gauge.bandStart}%` }} /><b style={{ left: `${r.gauge.needle}%` }} /></>}</span>}
      </td>
    );
  };
  return (
    <section className="con-wall-values" aria-labelledby="con-wall-values">
      <h3 id="con-wall-values" className="con-sr">{L("구역 계측", "Zone readings")}</h3>
      <table aria-labelledby="con-wall-values">
        {turned
          ? <><thead><tr><td />{layout.zones.map((z) => <th key={z.id} scope="col">{place(z.label)}</th>)}</tr></thead><tbody>{keys.map((key) => <tr key={key}>{head(key, "row")}{layout.zones.map((z) => cell(key, z.id))}</tr>)}</tbody></>
          : <><Columns count={keys.length} wide={wide} name={zones} /><thead><tr><td />{keys.map((key) => head(key, "col"))}</tr></thead><tbody>{layout.zones.map((z) => <tr key={z.id}><th scope="row">{place(z.label)}</th>{keys.map((key) => cell(key, z.id))}</tr>)}</tbody></>}
      </table>
    </section>
  );
}

/** The zone's name, on two lines when it is long, then columns of one width; the last has the page's margin on top of it. In shares of the table, the only widths a column takes. */
const NAME_EDGE = 2.1;
const nameWidth = (layout: ConsoleScreenProps["layout"], wide: number, letter: number) => NAME_EDGE + nameRoom(layout.zones.map((z) => place(z.label)), Math.max(1.9, letter), (getLang() === "ko" ? 7.2 : wide < 66 ? 8.3 : 9) - NAME_EDGE, 11);
const columnWidth = (count: number, wide: number, name: number) => (wide - name - 1) / count;
function Columns({ count, wide, name }: { count: number; wide: number; name: number }) {
  const one = columnWidth(count, wide, name), share = (units: number) => ({ width: `${(units / wide) * 100}%` });
  return <colgroup><col style={share(name)} />{Array.from({ length: count }, (_, i) => <col key={i} style={share(i < count - 1 ? one : one + 1)} />)}</colgroup>;
}

/** What every machine does now, under the same zones: a running one is a filled plate, as on the plan. */
function Machines({ layout, actuators, differs, turned, wide, letter }: { layout: ConsoleScreenProps["layout"]; actuators: Actuator[]; differs: ReadonlySet<string>; turned: boolean; wide: number; letter: number }) {
  const targets = MACHINES.filter((t) => actuators.some((a) => a.target === t));
  if (!targets.length) return null;
  const name = (t: string) => deviceShortLabel(t, "");
  type State = Pick<ReturnType<typeof deviceState>, "text" | "on" | "percent"> & { odd: boolean };
  const states = new Map<string, State>(actuators.map((a) => {
    const s = deviceState(a), other = differs.has(a.key);
    return [`${a.zoneId}:${a.target}`, { ...s, text: other ? L("요청과 다름", "Not as asked") : s.text, odd: other || s.tone === "attention" }];
  }));
  // One size of letter for all plates, the largest at which the longest state fits, with a little to spare for the estimate;
  // a warning longer than that takes a second line. Where "Running at 100%" is too long for its plate, a machine that runs
  // by degrees says the figure alone under its name, as it does on the plan of the first screen.
  const says = (s: State, short: boolean) => (short && !s.odd && s.percent !== null ? `${s.percent}%` : s.text);
  // A small window has a column a zone, beside names that take 38% of it (wall.css).
  const zones = nameWidth(layout, wide, letter);
  const plate = turned ? (wide * 0.62) / layout.zones.length - 2.6 : columnWidth(targets.length, wide, zones) - 1.3;
  const fits = (short: boolean) => plate / Math.max(1, ...[...states.values()].filter((s) => !s.odd).map((s) => labelWidth(says(s, short), 1))) / 1.06;
  const short = fits(false) < letter, lamp = { "--lamp": Math.max(letter, Math.min(1.4, fits(short))) } as CSSProperties;
  const cell = (t: string, zoneId: string) => {
    const s = states.get(`${zoneId}:${t}`);
    if (!s) return <td key={`${zoneId}:${t}`} className="is-none">{L("없음", "None")}</td>;
    return <td key={`${zoneId}:${t}`}><span className={`con-wall-lamp ${s.odd ? "is-attention" : s.on ? "is-on" : ""}`}>{says(s, short)}</span></td>;
  };
  return (
    <section className="con-wall-machines" aria-labelledby="con-wall-machines" style={lamp}>
      <h3 id="con-wall-machines" className="con-sr">{L("설비", "Equipment")}</h3>
      <table aria-labelledby="con-wall-machines">
        {turned
          ? <><thead><tr><td />{layout.zones.map((z) => <th key={z.id} scope="col">{place(z.label)}</th>)}</tr></thead><tbody>{targets.map((t) => <tr key={t}><th scope="row">{name(t)}</th>{layout.zones.map((z) => cell(t, z.id))}</tr>)}</tbody></>
          : <><Columns count={targets.length} wide={wide} name={zones} /><thead><tr><td />{targets.map((t) => <th key={t} scope="col">{name(t)}</th>)}</tr></thead><tbody>{layout.zones.map((z) => <tr key={z.id}><th scope="row">{place(z.label)}</th>{targets.map((t) => cell(t, z.id))}</tr>)}</tbody></>}
      </table>
    </section>
  );
}

/** Today's jobs still to do. What was ticked off is kept in this browser by the first screen (day-list.ts), so the two count the same. */
function jobsLeft(jobs: BriefItem[], farmId: string, now: number): number {
  const day = stamp(new Date(now).toISOString()).slice(0, 10).replaceAll(".", "-");
  return jobs.length - markedIds(marksOn(farmId, "workDone", day), jobs).length;
}

/** The lists beside the plan. Each prints as many rows as the column holds and counts the rest. */
function Side({ farmId, layout, brief, events, cycles, cyclesState, recordsState, zoneLabel, shape, u, wall, read, now }: Pick<ConsoleScreenProps, "farmId" | "layout" | "brief" | "events" | "cycles" | "cyclesState" | "zoneLabel"> & { shape: "wide" | "tall" | "small"; u: number; /** The width of the wall, in units. */ wall: number; read: ConsoleScreenProps["cyclesState"]; recordsState?: ConsoleScreenProps["cyclesState"]; now: number }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const open = openEvents(events), { due, kg, times } = harvestToday(cycles, now), changes = changesToday(events, now);
  const work = jobsLeft(workPlan(brief, layout.beds, layout.zones.map((z) => z.id)).map((s) => s.item), farmId, now);
  // Upright, the two columns share the width.
  const column = shape === "wide" ? SIDE : wall / (shape === "tall" ? 2 : 1), line = column - 6.7;
  // The same titles as on the first screen, the zone in front; a bed's own title leaves the zone to the line under it.
  const todo = brief.map((item, i) => {
    const title = placedWhat(item, zoneLabel), lead = i === 0 && item.tone !== "info";
    const size = (lead && TITLES.find((s) => linesOf(title, s, line) <= 2)) || TITLE, lines = Math.min(3, linesOf(title, size, line));
    return { item, title, size, high: TODO + lines * size * 1.25, zone: item.anchor ? place(zoneLabel(item.anchor.zoneId)) : "" };
  });
  // An alert says where and since when under its name. When that leaves some of them out, that line goes and the place stands in front of the name.
  const cases = (brief: boolean) => open.map((e) => {
    const where = e.where === "-" ? "" : e.where, title = brief && where ? L(`${where} ${e.text}`, `${where}: ${e.text}`) : e.text;
    const lines = Math.min(2, linesOf(title, 1.5, column - 4.4 - labelWidth(standing(e.at, now), 1.5)));
    return { e, where, title, brief, high: (brief ? ONE : CASE) + (lines - 1) * CASE_LINE };
  });
  const share = (alerts: { high: number }[]): number[] => {
    const nothing = { rows: [ONE], idle: true }, list = (rows: number[], least: number, most: number): WallList => ({ head: HEAD, rest: REST, least, most, ...(rows.length ? { rows } : nothing) });
    // Three alerts come before the rest of the day's lists, which then say only how many they have.
    const lists = [list(todo.map((t) => t.high), 3, 3), list(alerts.map((a) => a.high), 3, 4), list(due.map(() => ONE), 1, 6), list(changes.map(() => ONE), 1, 6)];
    // On a wide wall the column is one stack; on its side it is two, and the first list has one of them to itself.
    const room = box ? box.h / u : 0;
    return shape === "small" ? [3, 9, 9, 6] : shape === "tall" ? [...shareRows(room, lists.slice(0, 1)), ...shareRows(room, lists.slice(1))] : shareRows(room, lists);
  };
  let alerts = cases(false), rows = share(alerts);
  if (rows[1] < Math.min(open.length, 4)) { const short = cases(true), more = share(short); if (more[1] > rows[1]) { alerts = short; rows = more; } }

  const count = (n: number) => L(`${n}건`, `${n}`), others = (n: number) => L(`외 ${n}건`, `${n} more`);
  const tiers = (n: number) => L(`${n}개 단`, `${n} ${n === 1 ? "tier" : "tiers"}`);
  const bed = (id: string, tier: number) => { const name = place(layout.beds.find((b) => b.id === id)?.label ?? id); return L(`${name} ${tier}단`, `${name}, tier ${tier}`); };
  /**
   * One list. What it could not print it counts, in a line under its rows or, without any, beside its title. An empty
   * one means nothing only when its records were read; before that it waits, and after a failure it has none.
   */
  const list = (i: number, id: string, title: string, total: number, note: string | null, items: ReactNode, none: string, state = read, { missing = L("받은 기록이 없습니다", "No record has arrived"), counted = count, more = others } = {}) => {
    const shown = rows[i], bare = state === "loading" ? L("받는 중", "Receiving") : state === "failed" ? L("받지 못함", "Not received") : L("없음", "None");
    const aside = shown ? note : total ? counted(total) : bare;
    return (
      <section aria-labelledby={`con-wall-${id}`} className={`con-wall-list is-${id}`}>
        <h3 id={`con-wall-${id}`} style={units(HEAD)}><span>{title}</span>{aside && <small>{aside}</small>}</h3>
        {total ? items : shown > 0 && <p className="con-wall-none" style={units(ONE)}>{state === "ready" ? none : state === "failed" ? missing : bare}</p>}
        {shown > 0 && total > shown && <p className="con-wall-rest" style={units(REST)}>{more(total - shown)}</p>}
      </section>
    );
  };
  return (
    <div className="con-wall-side" ref={ref}>
      {list(0, "todo", L("먼저 볼 곳", "Look first"), todo.length, work ? L(`오늘 작업 ${work}건`, `${work} ${work === 1 ? "job" : "jobs"} today`) : null,
        <ol>{todo.slice(0, rows[0]).map(({ item, title, size, high, zone }) => (
          <li key={item.id} style={{ "--h": high, "--t": size } as CSSProperties} className={`is-${item.tone}`}>
            {/* The job's number for the day, as in the lists and on the plan. */}
            <b aria-hidden="true">{item.no ?? <FarmIcon name={item.tone === "info" ? "clock" : "warning"} />}</b>
            <div><strong>{title}</strong><span><em>{urgencyWord(item.tone)}</em>{!title.includes(zone) && zone}{item.example && <i>{L("예시", "Example")}</i>}</span></div>
          </li>
        ))}</ol>, L("지금 먼저 볼 곳이 없습니다", "Nothing needs a look now"))}
      {list(1, "open", L("풀리지 않은 경보", "Open alerts"), open.length, null,
        <ul>{alerts.slice(0, rows[1]).map(({ e, where, title, brief, high }) => (
          <li key={e.id} style={units(high)} className={`is-${e.tone}`}><strong>{title}</strong><b>{standing(e.at, now)}</b>{!brief && <span>{[where, L(`${shortStamp(e.at, new Date(now))}부터`, `since ${shortStamp(e.at, new Date(now))}`), e.result].filter(Boolean).join(", ")}</span>}</li>
        ))}</ul>, L("풀리지 않은 경보가 없습니다", "No open alerts"))}
      {list(2, "harvest", L("오늘 수확", "Harvest today"), due.length, cyclesState !== "ready" ? null : times ? L(`수확량 ${kg} kg`, `${kg} kg harvested`) : L("수확 기록 없음", "Nothing harvested yet"),
        <ul>{due.slice(0, rows[2]).map(({ cycle, state }) => (
          <li key={cycle.id} style={units(ONE)} className={`is-${state.tone}`}><strong>{bed(cycle.bed_id, cycle.tier)}</strong><span><i>{term(cycle.cultivar || cycle.crop)}</i><i>{L(` ${cycle.remaining_count}포기`, `, ${cycle.remaining_count} ${cycle.remaining_count === 1 ? "plant" : "plants"}`)}</i></span><b>{state.short}</b></li>
        ))}</ul>, L("수확 때가 된 단이 없습니다", "No tier is due"), cyclesState, { missing: L("받은 재배 기록이 없습니다", "No crop record has arrived"), counted: tiers, more: (n) => L(`외 ${n}개 단`, `${n} more ${n === 1 ? "tier" : "tiers"}`) })}
      {list(3, "changes", L("오늘 설비 변경", "Changes today"), changes.length, changes.length ? count(changes.length) : null,
        <ul>{changes.slice(0, rows[3]).map((e) => (
          <li key={e.id} style={units(ONE)}><time>{shortStamp(e.at, new Date(now))}</time><strong><span>{L(e.where, `${e.where}:`)}</span>{" "}<span>{e.text}</span></strong><span>{e.result}</span></li>
        ))}</ul>, L("오늘 바꾼 설비가 없습니다", "No equipment was changed today"), recordsState ?? read)}
    </div>
  );
}
