import "./log.css";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { FarmIcon } from "../FarmIcon";
import type { BriefItem } from "../ai-brief";
import { getLang, L, place } from "../i18n";
import { shortStamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { fileName } from "./book-csv";
import { SaveList } from "./book-save";
import { useWidth } from "./charts";
import { ageText, countText, incidents, incidentState, openIncidents } from "./incidents";
import { logCsv } from "./log-detail";
import { foreign } from "./tongue";
import { byDay, filterRows, isLogKind, LOG_FROM, LOG_KINDS, rowWith, spanOfDays } from "./log-rows";
import type { LogKind, LogRow } from "./log-rows";
import { capital } from "./log-words";
import { LogDetail, useSeen } from "./LogDetail";
import { adrift } from "./plant-return";
import { kindIcon, kindWord } from "./RecentEvents";
import { unreadList, unreadText, unreadWord } from "./record-state";
import type { ConsoleGo, ConsoleScreenProps } from "./types";

/** Below this width the record opens over the list instead of beside it. */
const TWO_COLUMNS = 760;
/** With more open incidents than this the pinned part would cover the list it is pinned over. */
const PINNED = 3;
/** The farm sends the handling records of its latest alerts and no more (api.ts), which an older alert's absence must not hide. */
const CASES = 50;

type Address = { k?: string; z?: string; d?: string; q?: string; id?: string };
const clean = (a: Address) => Object.fromEntries(Object.entries(a).filter(([, v]) => !!v)) as Record<string, string>;

/**
 * The screen's settings, kept here and written to the address a moment later:
 * an arrow key held down or a word being typed changes the list at once, and
 * the browser refuses an address that is rewritten at every step. An address
 * somebody else changed (back, a link) is taken over as it is.
 */
function useAddress(params: Record<string, string>, setParams: (next: Record<string, string>) => void) {
  const [state, setState] = useState<Address>(params);
  const written = useRef(JSON.stringify(params)), timer = useRef(0), now = useRef(state);
  /** The line an address asked for and nobody has been shown yet. */
  const asked = useRef<string | undefined>(params.id);
  const key = JSON.stringify(params);
  useEffect(() => {
    if (key === written.current) return;
    window.clearTimeout(timer.current);
    written.current = key;
    now.current = JSON.parse(key) as Address;
    asked.current = now.current.id;
    setState(now.current);
  }, [key]);
  // Leaving the screen must not write its settings onto the next one.
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = (next: Address, wait = 250) => {
    now.current = { ...now.current, ...next };
    setState(now.current);
    window.clearTimeout(timer.current);
    const write = () => { const out = clean(now.current); written.current = JSON.stringify(out); setParams(out); };
    if (wait) timer.current = window.setTimeout(write, wait); else write();
  };
  return [state, change, asked] as const;
}

/** The way from the list to a record, as the browser's own step for that record keeps it. */
function wayTo(id: string | undefined): string[] {
  const way: unknown = (history.state as { way?: unknown } | null)?.way;
  return id && Array.isArray(way) && way.at(-1) === id ? (way as string[]) : [];
}

/** The line or the button the keyboard is on, told so that it is found again on a screen drawn anew. */
function placeOf(el: Element | null): string | null {
  const line = el?.closest("[role=option]"), part = el?.closest(".con-log-detail, .con-head");
  if (line) return `[id="${line.id}"]`;
  if (!el || !part) return null;
  let path = "";
  for (let at = el; at !== part; at = at.parentElement!) path = ` > :nth-child(${[...at.parentElement!.children].indexOf(at) + 1})${path}`;
  return `.${part.classList[0]}${path}`;
}

/** The stretches of days a duty book is looked through by, as an address writes them. */
const DAYS: [string, () => string][] = [
  ["today", () => L("오늘", "Today")], ["yesterday", () => L("어제", "Yesterday")], ["7", () => L("최근 7일", "Last 7 days")], ["30", () => L("최근 30일", "Last 30 days")],
];

/** Which days are listed: one of the usual stretches, or two dates of one's own. */
function Days({ asked, onAsk }: { asked: string; onAsk: (next: string | undefined) => void }) {
  const own = asked.includes("~"), [from = "", to = ""] = own ? asked.split("~") : [], today = spanOfDays("today")!.to!.replaceAll(".", "-");
  function pick(next: string) {
    if (next !== "own") { onAsk(next || undefined); return; }
    // One's own dates begin as the days on screen now, or as the last week.
    const now = spanOfDays(asked) ?? spanOfDays("7")!;
    onAsk([now.from, now.to].map((day) => (day ?? "").replaceAll(".", "-")).join("~"));
  }
  return (
    <div className="con-log-when">
      <select aria-label={L("날짜", "Days")} value={own ? "own" : spanOfDays(asked) ? asked : ""} onChange={(e) => pick(e.target.value)}>
        <option value="">{L("모든 날", "Any day")}</option>
        {DAYS.map(([key, name]) => <option key={key} value={key}>{name()}</option>)}
        <option value="own">{L("날짜 고르기", "Pick dates")}</option>
      </select>
      {own && <span className="con-log-dates">
        <input type="date" aria-label={L("첫날", "First day")} value={from} max={to || today} onChange={(e) => onAsk(`${e.target.value}~${to}`)} /><i aria-hidden="true">~</i>
        <input type="date" aria-label={L("끝날", "Last day")} value={to} min={from || undefined} max={today} onChange={(e) => onAsk(`${from}~${e.target.value}`)} />
      </span>}
    </div>
  );
}

const Row = memo(function Row({ row, selected, stop, age, onPick }: { row: LogRow; selected: boolean; /** The one line the Tab key lands on. */ stop: boolean; /** How long an open alert has stood, in the place of its hour. */ age: string | null; onPick: (id: string, open: boolean) => void }) {
  const note = [age && L(`${shortStamp(row.at)}부터`, `since ${shortStamp(row.at)}`), row.note].filter(Boolean).join(", ");
  return (
    <div role="option" id={`con-log-${row.id}`} aria-selected={selected} tabIndex={stop ? 0 : -1} className={`con-log-row ${row.open ? "is-open" : ""}`} onClick={() => onPick(row.id, true)}>
      {age ? <span className="con-log-time is-age">{age}</span> : row.dateOnly ? <span className="con-log-time" /> : <time className="con-log-time" dateTime={row.at}>{shortStamp(row.at).slice(-5)}</time>}
      <span className="con-log-kind"><FarmIcon name={kindIcon(row.kind)} /><span>{kindWord(row.kind)}</span></span>
      <span className="con-log-where">{row.where}</span>
      <span className="con-log-text"><b lang={foreign(row.text)}>{row.text}</b>{note && <small lang={foreign(note)}>{note}</small>}</span>
      <span className={`con-log-by ${row.ai ? "is-ai" : ""}`}>{row.by}</span>
      <span className={`con-log-result is-${row.tone}`}>{row.result}</span>
    </div>
  );
}, (a, b) => a.selected === b.selected && a.stop === b.stop && a.age === b.age && (Object.keys({ ...a.row, ...b.row }) as (keyof LogRow)[]).every((k) => String(a.row[k]) === String(b.row[k])));

/**
 * The log: everything that happened, in the order a duty book keeps it. What
 * stands open is pinned on top, the rest falls under its day, and the chosen
 * line's record is read beside the list. The arrow keys walk the list.
 */
export default function EventBook(props: ConsoleScreenProps) {
  const { events, layout, snapshot, connected, go } = props;
  const [address, change, asked] = useAddress(props.params, props.setParams);
  const [frame, width] = useWidth<HTMLDivElement>();
  const one = props.narrow || (width > 0 && width < TWO_COLUMNS);

  // A mark just made here shows at once; the records bring the same a few seconds later.
  const [seenAt, setSeenAt] = useState<Record<string, string>>({});
  const seen = useSeen(props.farmId, (occurrence, at) => setSeenAt((s) => ({ ...s, [occurrence]: at })));
  const cases = useMemo(() => props.cases.map((c) => (seenAt[c.occurrenceId] && !c.acknowledgedAt ? { ...c, acknowledgedAt: seenAt[c.occurrenceId] } : c)), [props.cases, seenAt]);
  const all = useMemo(() => incidents(snapshot?.alerts ?? [], cases), [snapshot?.alerts, cases]);
  const rows = events.map((r) => {
    const i = r.kind === "alert" && r.open ? all.find((x) => r.id === `alert-${x.id}`) : null;
    return i ? { ...r, result: incidentState(i).word } : r;
  });

  const kind = isLogKind(address.k) ? address.k : null;
  const zoneId = layout.zones.some((z) => z.id === address.z) ? address.z! : null;
  const words = address.q ?? "", asksDays = address.d ?? "";
  const zoneOfBed = (id: string) => layout.beds.find((b) => b.id === id)?.zone_id ?? null;
  const sift = (f: { kind: LogKind | null; zoneId: string | null; words: string; days: string | undefined }) => filterRows(rows, { ...f, days: spanOfDays(f.days) }, zoneOfBed, kindWord);
  const inPlace = sift({ kind: null, zoneId, words, days: address.d }), shown = kind ? inPlace.filter((r) => r.kind === kind) : inPlace;
  const { open, days } = byDay(shown);
  const order = [...open, ...days.flatMap((d) => d.rows)];
  const named = rowWith(rows, address.id);
  // Beside the list something is always open: the line the address names, else the first. A named line may still be on its way.
  // A record that has been up for a moment stays up: the alert that clears, or the change that comes in, must not swap it under a reader.
  const missing = !!address.id && !named, [held, setHeld] = useState<string>();
  const [told, setTold] = useState("");
  const picked = named ?? (one || missing ? null : rowWith(order, held) ?? order[0] ?? null);
  const reading = one && !!address.id;
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!missing) return;
    const wait = window.setTimeout(() => setLate(true), 8000);
    return () => window.clearTimeout(wait);
  }, [missing, address.id]);

  const list = useRef<HTMLDivElement>(null), pinned = useRef<HTMLDivElement>(null), record = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const [pinnedHeight, setPinnedHeight] = useState(0);
  const isPinned = !one && open.length > 0 && open.length <= PINNED;
  useLayoutEffect(() => {
    const el = pinned.current;
    if (!el || !isPinned) { setPinnedHeight(0); return; }
    const read = () => setPinnedHeight(el.offsetHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [isPinned]);
  const line = (id: string) => document.getElementById(`con-log-${id}`);
  /** On a phone the whole page scrolls, head and all; elsewhere the list does. */
  const scroller = () => (props.narrow ? frame.current : list.current);
  /** Going on to another screen: the browser's own step for this one keeps where the reader stood, so Back finds it and a fresh visit does not. */
  const away = (to: () => void) => {
    history.replaceState({ ...history.state, stood: { spot: placeOf(document.activeElement), tops: [scroller()?.scrollTop ?? 0, record.current?.scrollTop ?? 0] } }, "");
    to();
  };
  useEffect(() => {
    const { stood, ...rest } = (history.state ?? {}) as { stood?: { spot: string | null; tops: number[] } };
    if (!stood) return;
    history.replaceState(rest, "");
    requestAnimationFrame(() => {
      scroller()?.scrollTo(0, stood.tops[0]);
      record.current?.scrollTo(0, stood.tops[1]);
      if (stood.spot && adrift()) frame.current?.querySelector<HTMLElement>(stood.spot)?.focus({ preventScroll: true });
    });
    // Once, when the screen appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Everything that leads from here to another screen. The advisor opens beside this one, so asking it is not among them. */
  const out: ConsoleGo = {
    ...go,
    device: (key) => away(() => go.device(key)), controls: (key) => away(() => go.controls(key)), reading: (...at) => away(() => go.reading(...at)),
    camera: (id) => away(() => go.camera(id)), answer: (turn) => away(() => go.answer(turn)), library: (...at) => away(() => go.library(...at)),
    harvest: (...at) => away(() => go.harvest(...at)), report: () => away(() => go.report()),
  };
  const wanted = useRef<"heading" | "line" | null>(null), last = useRef<string | null>(null), listTop = useRef<number | null>(null);
  /** The line the keyboard stands on. */
  const standsOn = useRef<string | null>(null);
  /** The records opened one from another over the list, each a step in the browser's history. */
  const trail = useRef<string[]>(wayTo(address.id));

  /** A record takes the place of what was on screen, so the phone's own back button brings that again. */
  function step(id: string) {
    history.pushState(null, "", window.location.href);
    // A record opened by a link has no list behind it to count back to.
    if (!reading || trail.current.length) trail.current = [...trail.current, id];
    wanted.current = "heading";
    change({ id }, 0);
  }
  function pick(id: string, enter: boolean) {
    asked.current = undefined;
    if (one && enter) { last.current = id; listTop.current = scroller()?.scrollTop ?? 0; step(id); return; }
    change({ id });
    if (!one) line(id)?.scrollIntoView({ block: "nearest" });
  }
  /** Another record, opened from inside the one on screen. */
  function follow(id: string) {
    const row = rowWith(rows, id);
    if (!row) return;
    asked.current = undefined;
    if (one) { step(row.id); return; }
    wanted.current = "heading";
    change({ id: row.id }, 0);
    line(row.id)?.scrollIntoView({ block: "nearest" });
  }
  // The rows are kept as they are while nothing in them changes, so they ask for the newest `pick` by reference.
  const picking = useRef(pick);
  picking.current = pick;
  const onPick = useCallback((id: string, enter: boolean) => picking.current(id, enter), []);
  function back() {
    const steps = trail.current.length;
    last.current ??= trail.current[0] ?? null;
    trail.current = [];
    wanted.current = "line";
    if (steps) { history.go(-steps); return; }
    // Opened by a link, the record has no place in the list to go back to yet: its own line is that place.
    if (named) { last.current = named.id; listTop.current = null; }
    change({ id: undefined }, 0);
  }
  // The browser's own back button went past the last of them, or past a record this list was not left for: one a link
  // opened, or one that was gone to another screen from. The record's own line is then the place in the list.
  const before = useRef(address.id);
  useEffect(() => {
    const was = before.current, at = address.id ? trail.current.lastIndexOf(address.id) : -1;
    before.current = address.id;
    if (at !== trail.current.length - 1) {
      if (at < 0) last.current ??= trail.current[0];
      trail.current = trail.current.slice(0, at + 1);
      wanted.current ??= at < 0 ? "line" : "heading";
    } else if (one && was && !address.id && !wanted.current) {
      last.current = was; listTop.current = null;
      wanted.current = "line";
    }
    if (!trail.current.length) trail.current = wayTo(address.id);
  }, [address.id, one]);
  // The step keeps the way to its record, for a reader who goes on from there to another screen and comes back.
  useEffect(() => {
    if (!reading || !trail.current.length) return;
    // The screen around this one writes the step's address first.
    const wait = window.setTimeout(() => history.replaceState({ ...history.state, way: trail.current }, ""), 0);
    return () => window.clearTimeout(wait);
  }, [reading, address.id]);
  useEffect(() => {
    if (!wanted.current) return;
    const to = wanted.current === "heading" ? heading.current : (last.current && line(last.current)) || list.current?.querySelector<HTMLElement>("[role=option][tabindex='0']");
    // An empty list has no line to stand on; one that is still on its way does.
    if (!to) { if (!reading && wanted.current === "line") wanted.current = null; return; }
    wanted.current = null;
    if (one && !reading) { if (listTop.current === null) to.scrollIntoView({ block: "center" }); else scroller()?.scrollTo(0, listTop.current); }
    to.focus({ preventScroll: one });
  });
  // A line that clears or moves to another day is taken out and put in again. The keys stay with it, else with the line the list stands on.
  useEffect(() => {
    if (!standsOn.current || document.activeElement !== document.body) return;
    const row = rowWith(order, standsOn.current), to = (row && line(row.id)) || list.current?.querySelector<HTMLElement>("[role=option][tabindex='0']");
    standsOn.current = null;
    to?.scrollIntoView({ block: "nearest" });
    to?.focus({ preventScroll: true });
  });
  const pickedId = picked?.id ?? null;
  useEffect(() => {
    if (!pickedId || one) return;
    if (held === pickedId) return;
    const wait = window.setTimeout(() => setHeld(pickedId), 2000);
    return () => window.clearTimeout(wait);
  }, [pickedId, one, held]);
  useEffect(() => { record.current?.scrollTo(0, 0); if (reading) frame.current?.scrollTo(0, 0); }, [pickedId, reading, frame]);
  // Opened by an address, the line is brought into sight once the list has it.
  const namedId = named?.id ?? null;
  useEffect(() => {
    if (!asked.current || !namedId || one) return;
    asked.current = undefined;
    line(namedId)?.scrollIntoView({ block: "center" });
  }, [namedId, one, asked]);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!order.length || e.altKey || e.ctrlKey || e.metaKey) return;
    const on = (e.target as HTMLElement).closest<HTMLElement>("[role=option]")?.id.slice("con-log-".length) ?? picked?.id;
    const at = order.findIndex((r) => r.id === on), page = 8;
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + page, PageUp: at - page, Home: 0, End: order.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      const next = order[Math.max(0, Math.min(order.length - 1, to))];
      if (one) { line(next.id)?.focus(); return; }
      pick(next.id, false);
      line(next.id)?.focus({ preventScroll: true });
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (on && one) pick(on, true); else heading.current?.focus();
    }
  }
  /** A filter that hides the open record lets go of it; one that keeps it keeps the reader's place. */
  function filter(next: { k?: string; z?: string; d?: string; q?: string }) {
    const f = { k: address.k, z: address.z, d: address.d, q: address.q, ...next };
    const kept = sift({ kind: isLogKind(f.k) ? f.k : null, zoneId: f.z || null, words: f.q ?? "", days: f.d });
    setHeld(undefined);
    // Said once for each filter pressed or word typed, not for every record that arrives. An empty list says so by itself.
    setTold(kept.length ? L(`기록 ${kept.length}건`, `${kept.length} ${kept.length === 1 ? "record" : "records"}`) : "");
    change({ ...next, id: named && kept.some((r) => r.id === named.id) ? address.id : undefined }, next.q === undefined ? 0 : 300);
  }
  const clear = () => filter({ k: undefined, z: undefined, d: undefined, q: undefined });
  // The head on one line, or on two: English names are longer, and two dates of one's own take room.
  const tight = width > 0 && width < 1230 + (getLang() === "en" ? 190 : 0) + (asksDays.includes("~") ? 330 : 0);
  const daysName = DAYS.find(([key]) => key === asksDays)?.[1]() ?? (spanOfDays(asksDays) ? asksDays : null);

  const counts = new Map<LogKind, number>(LOG_KINDS.map((k) => [k, inPlace.filter((r) => r.kind === k).length]));
  const standing = openIncidents(all).filter((i) => open.some((r) => r.id === `alert-${i.id}`));
  const lastAt = snapshot ? latestObservedAt(snapshot.metrics) : null;
  const waiting = !snapshot && !events.length;
  // A kind whose list has not come is not counted as none, and the list below says what it is without.
  const from = kind ? [LOG_FROM[kind]] : LOG_KINDS.map((k) => LOG_FROM[k]), absent = from.filter((k) => props.records[k] === "failed");
  const count = (k: LogKind) => {
    const state = props.records[LOG_FROM[k]];
    return counts.get(k) || state === "ready" ? counts.get(k) : state === "failed" ? <><i aria-hidden="true">-</i><em className="con-sr">{unreadWord(state)}</em></> : null;
  };
  const unread = kind ? unreadText(LOG_FROM[kind], props.records[LOG_FROM[kind]]) : "";
  // The briefing names a lost connection only once a request has failed; before that the farm is still being reached.
  const lost = props.brief.find((b) => b.id === "reconnect") ?? null;
  const again = lost && <button type="button" className="con-btn" onClick={() => props.openBrief(lost)}>{lost.todo}</button>;
  const stop = (order.find((r) => r.id === (picked?.id ?? last.current)) ?? order[0])?.id;
  const screen = { ...props, go: out, openBrief: (item: BriefItem) => away(() => props.openBrief(item)), cases, incidents: all };

  return (
    <div className={`con-view con-log ${one ? "is-one" : ""} ${tight ? "is-tight" : ""}`} ref={frame}>
      {reading ? (
        <div className="con-log-back"><button type="button" className="con-btn" onClick={back}><FarmIcon name="back" />{L("목록", "List")}</button><h2>{L("기록", "Log")}</h2></div>
      ) : (
        <header className="con-head">
          <h2>{L("기록", "Log")}</h2>
          <i className="con-log-break" aria-hidden="true" />
          <div className="con-seg con-log-kinds" role="group" aria-label={L("종류", "Kind")}>
            <button type="button" aria-pressed={!kind} onClick={() => filter({ k: undefined })}>{L("전체", "All")}{!waiting && <span>{inPlace.length}</span>}</button>
            {LOG_KINDS.map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => filter({ k })}>{kindWord(k)}{!waiting && <span>{count(k)}</span>}</button>)}
          </div>
          <div className="con-seg con-log-zones" role="group" aria-label={L("구역", "Zone")}>
            <button type="button" aria-pressed={!zoneId} onClick={() => filter({ z: undefined })}>{L("농장 전체", "Whole farm")}</button>
            {layout.zones.map((z) => <button key={z.id} type="button" aria-pressed={zoneId === z.id} onClick={() => filter({ z: z.id })}>{place(z.label)}</button>)}
          </div>
          <Days asked={asksDays} onAsk={(d) => filter({ d })} />
          <div className="con-field con-log-find">
            <FarmIcon name="search" />
            <input type="search" value={words} placeholder={L("기록 찾기", "Find in log")} aria-label={L("기록 찾기", "Find in the log")} onChange={(e) => filter({ q: e.target.value })} />
          </div>
          <div className="con-head-tools">
            <SaveList name={() => fileName([L("기록", "log"), kind && kindWord(kind), zoneId && place(props.zoneLabel(zoneId)), daysName])} text={() => logCsv(order, kindWord)} missing={unreadList(props.records, from)} disabled={!order.length} title={L(`보이는 ${order.length}건을 파일로 저장합니다`, `Save the ${order.length} shown as a file`)} />
            <button type="button" className="con-btn" onClick={() => out.report()}>{L("주간 보고서", "Weekly report")}</button>
          </div>
        </header>
      )}
      <p className="con-sr" role="status">{told}</p>
      <div className="con-log-body">
        {!connected && !waiting && <p className="con-stale" role="status"><b>{L("수신 끊김", "Disconnected")}</b>{lastAt ? L(`${shortStamp(lastAt)}까지 받은 기록입니다.`, `Records received up to ${shortStamp(lastAt)}.`) : L("새 기록이 들어오지 않습니다.", "No new records are arriving.")}{again}</p>}
        {!waiting && absent.length > 0 && <p className="con-stale" role="status"><span><b>{L("빠진 기록 있음", "Records missing")}</b>{" "}{L(`${unreadList(props.records, absent)}. 받으면 저절로 목록에 들어옵니다.`, `${capital(unreadList(props.records, absent))}. They join the list as soon as they arrive.`)}</span></p>}
        <div className="con-log-panes">
          {!reading && (order.length ? (
            <div className="con-log-list" ref={list} role="listbox" aria-label={L("기록", "Log")} style={{ "--con-log-pinned": `${pinnedHeight}px` } as CSSProperties} onKeyDown={onKey} onFocus={(e) => { standsOn.current = e.target.id.slice("con-log-".length); }} onBlur={() => { standsOn.current = null; }}>
              {open.length > 0 && (
                <div role="group" aria-labelledby="con-log-open" ref={pinned} className={`con-log-open ${isPinned ? "is-pinned" : ""}`}>
                  <div className="con-log-day" id="con-log-open" role="presentation"><b>{L("풀리지 않은 경보", "Open alerts")}</b><span>{countText(standing)}</span></div>
                  {open.map((r) => { const i = standing.find((x) => r.id === `alert-${x.id}`); return <Row key={r.id} row={r} selected={picked?.id === r.id} stop={stop === r.id} age={i ? ageText(i) : null} onPick={onPick} />; })}
                </div>
              )}
              {days.map((d) => (
                <div role="group" key={d.key} aria-labelledby={`con-log-day-${d.key}`}>
                  <div className="con-log-day" id={`con-log-day-${d.key}`} role="presentation"><b>{d.text}</b>{d.near && <span>{d.near}</span>}<span>{L(`${d.rows.length}건`, `${d.rows.length}`)}</span></div>
                  {d.rows.map((r) => <Row key={r.id} row={r} selected={picked?.id === r.id} stop={stop === r.id} age={null} onPick={onPick} />)}
                </div>
              ))}
              {(!kind || kind === "alert") && props.cases.length >= CASES && <div className="con-log-end" role="presentation">{L(`경보는 최근 처리 기록 ${CASES}건까지 보입니다.`, `Alerts are shown from the latest ${CASES} handling records.`)}</div>}
            </div>
          ) : (
            <div className="con-empty" role="status">
              {waiting ? <><strong>{lost ? L("농장에 연결하지 못해 기록을 받지 못했습니다.", "The farm could not be reached, so there is no log yet.") : L("기록을 받는 중입니다.", "Receiving the log.")}</strong>{again}</>
                : unread && !rows.some((r) => r.kind === kind) ? <strong>{unread}</strong>
                : rows.length ? <><strong>{L("맞는 기록이 없습니다.", "No matching records.")}</strong><button type="button" className="con-btn" onClick={clear}>{L("거르기 지우기", "Clear filters")}</button></>
                : <strong>{from.some((k) => props.records[k] !== "ready") ? L("아직 받은 기록이 없습니다.", "No records have arrived yet.") : L("남은 기록이 없습니다.", "Nothing on record.")}</strong>}
            </div>
          ))}
          {missing && (
            <section className="con-log-detail" aria-label={L("고른 기록", "Chosen record")}><p className="con-empty" role="status"><strong>{late ? L("이 주소의 기록을 찾지 못했습니다.", "The record in this address was not found.") : L("기록을 받는 중입니다.", "Receiving the record.")}</strong></p></section>
          )}
          {picked && (!one || reading) && (
            <section className="con-log-detail" ref={record} aria-label={L("고른 기록", "Chosen record")} onKeyDown={(e) => { if (e.key !== "Escape") return; e.stopPropagation(); if (one) back(); else line(picked.id)?.focus(); }}>
              <LogDetail row={picked} p={screen} seen={seen} heading={heading} onSelect={follow} />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
