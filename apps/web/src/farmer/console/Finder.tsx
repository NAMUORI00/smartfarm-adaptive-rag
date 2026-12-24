import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { getKnowledge } from "../../api";
import type { FarmId, KnowledgeDocument } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { readingText } from "../FarmPlan";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { finderItems, groupLimit, groupTitle, GROUPS, guideItems, placeId, readRecent, RECENT_KEY, remember } from "./finder-items";
import type { FinderItem, FinderTarget } from "./finder-items";
import { useFocusReturn, useKeysWithin, useSetAside } from "./finder-window";
import { kindIcon, kindWord } from "./RecentEvents";
import { parseRoute } from "./route";
import { excerpt, grouped, looser, marked, onKoreanKeys, prepare, search } from "./search";
import type { Hit, HitGroup, Range } from "./search";
import { sections } from "./Shell";
import { callsFind, singleKeysOff, takeAhead } from "./shortcuts";
import type { ConsoleCommand, ConsoleScreenProps } from "./types";
import "./charts.css";
import "./finder.css";

/* The library's list is asked for when the box opens, and kept a minute for the next time. */
type Guides = { state: "wait" | "ready" | "failed"; documents: KnowledgeDocument[] };
let kept: { farmId: FarmId; at: number; list: ReturnType<typeof getKnowledge> } | null = null;
function guidesOf(farmId: FarmId) {
  if (!kept || kept.farmId !== farmId || Date.now() - kept.at > 60_000) kept = { farmId, at: Date.now(), list: getKnowledge(farmId) };
  return kept.list;
}
function useGuides(farmId: FarmId): [Guides, () => void] {
  const [guides, setGuides] = useState<Guides>({ state: "wait", documents: [] });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let on = true;
    void guidesOf(farmId).then((r) => {
      if (r.state !== "connected") kept = null;
      if (on) setGuides({ state: r.state === "connected" ? "ready" : "failed", documents: r.data });
    });
    return () => { on = false; };
  }, [farmId, turn]);
  return [guides, () => { setGuides({ state: "wait", documents: [] }); setTurn((n) => n + 1); }];
}

function tabStorage(): Storage | null {
  try { return sessionStorage; } catch { return null; }
}
function keepRecent(ids: string[]) {
  try { tabStorage()?.setItem(RECENT_KEY, JSON.stringify(ids)); } catch { /* storage full or unavailable */ }
}

const bare = (item: FinderItem): Hit<FinderItem> => ({ item, rank: 0, label: [], where: [], state: [], text: [] });
/** A row of the list: a thing to open, the rest of a group, or the question for the advisor. */
type Row = { key: string } & ({ hit: Hit<FinderItem> } | { more: string; count: number } | { ask: string });
/** The words the list answers when the ones typed find nothing: read from the keys, without the verb, or without the number. */
type Read = { text: string; by: "keys" | "verb" | "number" };
/** A row's id in the page. A guide's own id may carry a space, and then nothing could point to it. */
const idOf = (key: string) => `con-finder-${key.replace(/\s/g, "_")}`;

/**
 * One box for the whole console: a bed by its number, a machine by its zone
 * and name, a reading, a camera, a past event, a guide. Each row says where
 * the thing is and what stands there now, so looking up a value needs no
 * second step. Enter opens the place; nothing is operated from here.
 */
export default function Finder(props: ConsoleScreenProps & { onClose: () => void; commands?: ConsoleCommand[] }) {
  const { farmId, layout, snapshot, connected, connecting, thresholds, cycles, cyclesState, feeds, brief, events, progress, zoneLabel, narrow, go, onClose, commands } = props;
  const root = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false), went = useRef(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<{ key: string; at: number; by: "keys" | "pointer" } | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [guides, askAgain] = useGuides(farmId);
  // A key is printed beside what it opens where there is a keyboard and the key works.
  const [keysWork] = useState(() => !singleKeysOff()), keyed = keysWork && !narrow;
  // The place the reader is at joins the list for next time; it is not offered now.
  const [recent] = useState(() => {
    const here = placeId(parseRoute(location.hash));
    const ids = remember(readRecent(tabStorage()), here);
    keepRecent(ids);
    return ids.filter((id) => id !== here);
  });
  useSetAside(root);
  useFocusReturn(went);
  useKeysWithin(root, onClose, true);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    const typed = takeAhead();
    if (typed) setQuery(typed);
  }, []);
  // On a phone the keyboard covers the page instead of shrinking it, so the box takes the height that is left.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!narrow || !seen) return;
    const fit = () => root.current?.style.setProperty("--con-finder-h", `${Math.round(seen.height)}px`);
    fit();
    seen.addEventListener("resize", fit);
    return () => seen.removeEventListener("resize", fit);
  }, [narrow]);

  const screens = sections({ devices: 0, cameras: 0, alerts: 0 }).map(({ id, label, icon }, i) => ({ id, label, icon, keys: String(i + 1) }));
  const farm = useMemo(() => finderItems({
    layout, snapshot, connected, thresholds, cycles, cyclesState, feeds, brief, events, progress, zoneLabel, commands: commands ?? [],
    screens: [
      ...screens,
      { id: "wall", label: L("벽걸이 화면", "Wall screen"), icon: "screen", keys: "W" },
      { id: "report", label: L("주간 보고서", "Weekly report"), icon: "print" },
      { id: "settings", label: L("설정", "Settings"), icon: "settings" },
    ],
    // "공급 pH 6.20": the name has said the unit already.
    say: { reading: (m) => readingText(m), event: kindWord, eventIcon: kindIcon },
  }), [layout, snapshot, connected, thresholds, cycles, cyclesState, feeds, brief, events, progress, zoneLabel, commands]); // eslint-disable-line react-hooks/exhaustive-deps
  const library = useMemo(() => guideItems(guides.documents, farmId), [guides.documents, farmId]);
  const entries = useMemo(() => prepare([...farm, ...library]), [farm, library]);

  // What to look at first stays as it was when the box opened: a new alert would push the list under the finger. The alarm button tells of it.
  const urgent = useRef<string[]>([]);
  if (!urgent.current.length) urgent.current = farm.filter((i) => i.first).map((i) => i.id);
  const typed = query.trim();
  const { groups, read } = useMemo((): { groups: HitGroup<FinderItem>[]; read: Read | null } => {
    if (!typed) {
      const byId = new Map(entries.map((e) => [e.item.id, e.item]));
      const lists: [string, FinderItem[]][] = [
        ["recent", recent.flatMap((id) => byId.get(id) ?? []).slice(0, 4)],
        ["urgent", urgent.current.flatMap((id) => byId.get(id) ?? [])],
        ["screen", farm.filter((i) => i.group === "screen")],
        ["command", farm.filter((i) => i.group === "command")],
      ];
      return { groups: lists.filter(([, l]) => l.length).map(([id, l]) => ({ id, hits: l.map(bare), more: 0 })), read: null };
    }
    const hits = search(entries, typed);
    if (hits.length) return { groups: grouped(hits, GROUPS, groupLimit, open), read: null };
    // Nothing by these letters: the keyboard may have been left in the other language, or the words say more than any name does.
    const korean = onKoreanKeys(typed);
    const tries: Read[] = [...(korean ? [{ text: korean, by: "keys" as const }] : []), ...looser(typed).map((q) => ({ text: q.text, by: q.number ? "number" as const : "verb" as const }))];
    for (const next of tries) {
      const again = search(entries, next.text);
      if (again.length) return { groups: grouped(again, GROUPS, groupLimit, open), read: next };
    }
    return { groups: [], read: null };
  }, [entries, farm, typed, open, recent]);

  const waiting = guides.state === "wait" && !!typed;
  const none = !!typed && !groups.length;
  const rows: Row[] = none
    ? waiting ? [] : [{ key: "ask", ask: typed }]
    : groups.flatMap((g): Row[] => [
      ...g.hits.map((hit) => ({ key: `${g.id}|${hit.item.id}`, hit })),
      ...(g.more ? [{ key: `${g.id}|more`, more: g.id, count: g.more }] : []),
    ]);
  // Fresh readings change the list every few seconds. The chosen row is kept by its name; should it leave, the one now in its place is chosen.
  const found = rows.findIndex((r) => r.key === active?.key);
  const at = found >= 0 ? found : Math.max(0, Math.min(active?.at ?? 0, rows.length - 1));
  const current = rows[at] as Row | undefined;
  const total = groups.reduce((n, g) => n + g.hits.length + g.more, 0);
  const firstGuide = groups.find((g) => g.id.startsWith("guide:"))?.id;

  // The list follows the keys and starts over with each word. Neither the pointer nor a fresh reading moves it.
  useEffect(() => {
    if (active?.by === "pointer") return;
    if (at === 0) list.current?.scrollTo({ top: 0 });
    else document.getElementById(idOf(rows[at].key))?.scrollIntoView({ block: "nearest" });
  }, [active, typed]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The wall covers the chat, so what opens the chat leaves the wall first. */
  const offTheWall = () => { if (parseRoute(location.hash)?.view === "wall") go.section("map"); };
  function follow(t: FinderTarget) {
    switch (t.to) {
      case "screen": return t.view === "library" ? go.library() : t.view === "report" ? go.report() : go.section(t.view);
      case "zone": return go.zone(t.zoneId);
      case "bed": return go.bed(t.bedId, t.tier);
      case "device": return go.device(t.key);
      case "reading": return go.reading(t.key, t.zoneId);
      case "camera": return go.camera(t.cameraId);
      case "event": return go.section("log", { k: t.kind, id: t.id });
      case "guide": return go.library(t.documentId);
      case "todo": { const item = brief.find((b) => b.id === t.id); return item && props.openBrief(item); }
      case "command": if (t.id === "chat") offTheWall(); return commands?.find((c) => c.id === t.id)?.run();
    }
  }
  function pick(row: Row | undefined) {
    if (!row) return;
    if ("more" in row) {
      // The row's own place goes to the first of what it uncovers.
      const next = search(entries, read?.text ?? typed).filter((h) => h.item.group === row.more)[groupLimit(row.more)];
      setOpen((now) => new Set(now).add(row.more));
      setActive(next ? { key: `${row.more}|${next.item.id}`, at, by: "keys" } : null);
      field.current?.focus();
      return;
    }
    if ("ask" in row) { onClose(); offTheWall(); go.ask(row.ask); return; }
    const { id, target } = row.hit.item;
    keepRecent(remember(readRecent(tabStorage()), id));
    went.current = target.to !== "command" || target.id === "handover" || target.id === "work";
    onClose();
    follow(target);
  }
  function onKeyDown(e: KeyboardEvent) {
    // Keys that finish a Korean syllable belong to the keyboard, not to the list.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    // Called for again while it is open, it is ready for another word.
    if (callsFind(e.nativeEvent)) { e.preventDefault(); field.current?.select(); return; }
    // From here on only the field: a button keeps its own keys.
    if (e.target !== field.current || !rows.length) return;
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) {
      e.preventDefault();
      // One step goes round the ends; a page stops at them.
      const to = Math.abs(step) === 1 ? (at + step + rows.length) % rows.length : Math.max(0, Math.min(rows.length - 1, at + step));
      setActive({ key: rows[to].key, at: to, by: "keys" });
    } else if (e.key === "Enter") { e.preventDefault(); pick(current); }
  }
  /** The pointer chooses a row only when it moves, not when the list moves under it. */
  const point = (key: string) => ({
    onPointerMove: (e: PointerEvent) => { if (e.pointerType === "mouse" && (e.movementX || e.movementY) && current?.key !== key) setActive({ key, at: rows.findIndex((r) => r.key === key), by: "pointer" }); },
    onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
  });

  const last = latestObservedAt(snapshot?.metrics ?? []);
  const note = (id: string): string | null => {
    if (id === firstGuide) return L("이름과 요약에서 찾음", "Names and summaries only");
    // What has not arrived is said once for the group, not guessed at in every row.
    if (id === "bed" && cyclesState !== "ready") return cyclesState === "loading" ? L("재배 기록 받는 중", "Loading crop records") : L("받은 재배 기록 없음", "No crop record has arrived");
    if (id === "device" && !snapshot) return connecting ? L("상태 받는 중", "Receiving their state") : L("받은 상태 없음", "No state has arrived");
    if (!connected && snapshot && (id === "reading" || id === "device" || id === "zone")) return L(`수신 끊김, ${shortStamp(last)} 값`, `Disconnected, values from ${shortStamp(last)}`);
    return null;
  };
  // What has not arrived was not looked through: that a name is missing from the list then means nothing, so it is said which.
  const readings = L("측정값", "readings"), crops = L("재배 기록", "crop records"), books = L("자료실 목록", "library list");
  const names = (list: (string | false)[]) => list.filter(Boolean).reduce<string>((said, name, i, all) => (i ? `${said}${i < all.length - 1 ? ", " : L("과 ", " and ")}${name}` : `${name}`), "");
  const onTheWay = [!snapshot && connecting && readings, cyclesState === "loading" && crops, waiting && books], lost = [!snapshot && !connecting && readings, cyclesState === "failed" && crops];
  const coming = names(onTheWay), missed = names(lost), unread = names([...onTheWay, ...lost, guides.state === "failed" && books]);
  const counted = [L(`${total}건`, `${total} found`), coming && L(`${coming} 받는 중`, `${coming} loading`), missed && L(`${missed} 받지 못함`, `${missed} not received`)].filter(Boolean).join(", ");
  const said = !typed ? "" : !none ? counted : waiting ? L("찾는 중", "Searching") : L("찾은 것이 없습니다", "Nothing found");
  const instead = read?.by === "keys" ? L(`영문 자판으로 쓴 '${read.text}'의 결과`, `Results for '${read.text}', typed on the English keyboard`)
    : read?.by === "number" ? L(`맞는 번호가 없어 '${read.text}'의 결과`, `No such number: results for '${read.text}'`) : null;

  return (
    <div
      ref={root} className="con-finder" role="dialog" aria-modal="true" aria-label={L("찾기", "Search")} onKeyDown={onKeyDown}
      onPointerDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedOutside.current && e.target === e.currentTarget) onClose(); }}
    >
      <div className={`con-finder-box ${connected ? "" : "is-stale"}`}>
        <div className="con-finder-head">
          <FarmIcon name="search" />
          <input
            ref={field} type="text" role="combobox" value={query} placeholder={L("베드, 설비, 측정값, 기록, 자료", "Bed, device, reading, record or guide")}
            aria-label={L("찾을 말", "Search for")} aria-expanded={rows.length > 0} aria-controls="con-finder-list" aria-autocomplete="list" aria-activedescendant={current && idOf(current.key)}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go"
            onChange={(e) => { setQuery(e.target.value); setActive(null); setOpen(new Set()); }}
          />
          <button type="button" className="con-btn is-icon con-finder-close" aria-label={L("닫기", "Close")} title={L("닫기", "Close")} onClick={onClose}><FarmIcon name="close" /></button>
        </div>
        <div className="con-finder-body">
          {instead && <p className="con-finder-read">{instead}</p>}
          {none && (
            <div className="con-finder-none">
              <strong>{waiting ? L("자료실 목록을 받는 중입니다", "Receiving the library list") : L("찾은 것이 없습니다", "Nothing found")}</strong>
              {!waiting && <p>{unread
                ? coming ? L(`${unread}은 아직 받지 못해 찾아보지 못했습니다.`, `Not received yet, so not searched: ${unread}.`) : L(`${unread}은 받지 못해 찾아보지 못했습니다.`, `Not received, so not searched: ${unread}.`)
                : L("농장의 이름과 기록, 자료의 이름과 요약에서 찾았습니다.", "Looked through the farm's names and records and the guides' names and summaries.")}</p>}
            </div>
          )}
          <div id="con-finder-list" ref={list} className="con-finder-scroll" role="listbox" aria-label={L("찾은 것", "Results")}>
            {none && !waiting && (
              <div id={idOf("ask")} role="option" aria-selected="true" className="con-finder-row is-ask is-active" {...point("ask")} onClick={() => pick(rows[0])}>
                <span className="con-finder-mark"><FarmIcon name="advisor" /></span>
                <span className="con-finder-name"><b>{L("AI에게 묻기", "Ask AI")}</b><span className="con-finder-where">{typed}</span></span>
              </div>
            )}
            {groups.map((g, i) => (
              <div key={g.id} role="group" aria-labelledby={`con-finder-g${i}`} className="con-finder-group">
                <div role="presentation" className="con-finder-title"><span id={`con-finder-g${i}`}>{groupTitle(g.id)}</span>{note(g.id) && <small>{note(g.id)}</small>}</div>
                {g.hits.map((hit) => { const key = `${g.id}|${hit.item.id}`; return <Line key={key} id={idOf(key)} hit={hit} active={current?.key === key} keyed={keyed} on={point(key)} onPick={() => pick({ key, hit })} />; })}
                {g.more > 0 && (
                  <div id={idOf(`${g.id}|more`)} role="option" aria-selected={current?.key === `${g.id}|more`} className={`con-finder-row is-more ${current?.key === `${g.id}|more` ? "is-active" : ""}`} {...point(`${g.id}|more`)} onClick={() => pick({ key: `${g.id}|more`, more: g.id, count: g.more })}>
                    <span className="con-finder-mark"><FarmIcon name="down" /></span>
                    <span className="con-finder-name">{L(`${g.more}건 더 보기`, `${g.more} more`)}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        {/* On a phone there are no keys to print, so the line is there only while it has something to say. */}
        <div className={narrow && (none || !said) && guides.state !== "failed" ? "con-sr" : "con-finder-foot"}>
          <span role="status" className={none ? "con-sr" : undefined}>{instead && <span className="con-sr">{instead}. </span>}{said}</span>
          {guides.state === "failed" && <span className="con-finder-again">{!none && L("자료실 목록을 받지 못했습니다", "The library list did not arrive")}<button type="button" className="con-link" onClick={askAgain}>{none ? L("자료실 목록 다시 받기", "Load the library list again") : L("다시 받기", "Try again")}</button></span>}
          {!narrow && <span className="con-finder-keys"><kbd>↑</kbd><kbd>↓</kbd>{L("이동", "Move")}<kbd>Enter</kbd>{L("열기", "Open")}<kbd>Esc</kbd>{L("닫기", "Close")}</span>}
        </div>
      </div>
    </div>
  );
}

function Bold({ text, ranges }: { text: string; ranges: readonly Range[] }) {
  return <>{marked(text, ranges).map((p, i) => (p.hit ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}</>;
}

/** A state one phrase at a time, so that a narrow row breaks between "24포기" and "수확 예정일 3일 지남" and not inside them. */
function Phrases({ text, ranges }: { text: string; ranges: readonly Range[] }) {
  let end = 0;
  return text.split(/(?<=,) /).map((phrase, i) => {
    const from = end, to = from + phrase.length;
    end = to + 1;
    const own = ranges.flatMap(([a, b]): Range[] => (a < to && b > from ? [[Math.max(a, from) - from, Math.min(b, to) - from]] : []));
    return <Fragment key={i}>{i > 0 && " "}<span><Bold text={phrase} ranges={own} /></span></Fragment>;
  });
}

function Line({ id, hit, active, keyed, on, onPick }: { id: string; hit: Hit<FinderItem>; active: boolean; keyed: boolean; on: object; onPick: () => void }) {
  const { item } = hit;
  // A guide found by its summary shows the part that matched; any other shows where the thing is.
  const why = hit.text.length ? excerpt(item.text!, hit.text) : null;
  return (
    <div id={id} role="option" aria-selected={active} className={`con-finder-row ${active ? "is-active" : ""}`} {...on} onClick={onPick}>
      {item.rank
        ? <span className={`con-finder-mark is-pin is-${item.tone}`} aria-hidden="true">{item.rank}</span>
        : <span className={`con-finder-mark ${item.group === "device" ? `is-plate ${item.running ? "is-on" : ""} ${item.tone === "attention" ? "is-attention" : ""}` : ""}`}><FarmIcon name={item.icon} /></span>}
      <span className="con-finder-name">
        <span className="con-finder-label" title={item.label}><Bold text={item.label} ranges={hit.label} /></span>
        {item.example && <em className="con-tag is-info">{L("예시", "Example")}</em>}
        {why ? <span className="con-finder-where is-why" title={item.text}><Bold text={why.text} ranges={why.ranges} /></span>
          : item.where && <span className="con-finder-where" title={item.where}><Bold text={item.where} ranges={hit.where} /></span>}
      </span>
      {item.state && <span className={`con-finder-state is-${item.tone ?? "plain"}`}><Phrases text={item.state} ranges={hit.state} /></span>}
      {item.keys && keyed && <kbd aria-hidden="true">{item.keys}</kbd>}
    </div>
  );
}
