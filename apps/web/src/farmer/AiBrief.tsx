import "./console/brief.css";
import { useEffect, useId, useRef, useState } from "react";
import type { FocusEvent, ReactNode } from "react";
import type { Actuator, AlertAdvisory, ControlDraft, CultivationStrategyThreshold } from "../types";
import { canHide, farmWords, townName } from "./ai-brief";
import type { BriefItem } from "./ai-brief";
import type { WeatherForecast } from "./assist-api";
import { analysisParts, briefOrder, forecastDays, openingsNow, placedWhat, preparations, reasonParts, sinceLine, sourceWord, unplacedWhat, urgencyWord } from "./console/brief-lines";
import { sameAdvice } from "./console/advice-cache";
import { SeenButton } from "./console/CaseCard";
import { reasonText } from "./console/work-change";
import type { ReaderTarget } from "./DocReader";
import { FarmIcon } from "./FarmIcon";
import { getLang, L, place } from "./i18n";
import { refText } from "./RefNote";
import { stopNumber, workGroups } from "./report-lines";
import type { WorkStop } from "./report-lines";
import { shortStamp } from "./time-format";
import type { AdviceState } from "./useAlertAdvice";

/** The one mark for everything the AI did: a square "AI" tag, never a sparkle. */
export function AiMark({ title }: { title?: string }) {
  return <span className="fm-ai" title={title}>AI</span>;
}

export type BriefProps = {
  items: BriefItem[];
  advice: Record<string, AdviceState>;
  active: string | null;
  /** "센서 20, 설비 16" and the time of the last reading. */
  watched: string;
  onHover: (id: string | null) => void;
  onGo: (item: BriefItem) => void;
  onAsk: (item: BriefItem) => void;
  onDraft: (draft: ControlDraft, item: BriefItem) => void;
  /** The layout's zone name, to show server wording ("1구역") as the screen does. */
  zoneLabel?: (id: string) => string;
  /** Mark an alert as seen (server record). Answers with what went wrong, or "" when it was kept. */
  onAck?: (item: BriefItem) => Promise<string>;
  /** Put an item away for today (this device). */
  onHide?: (item: BriefItem) => void;
  /** Ask the AI alert analysis again after values moved. */
  onRefresh?: (alertId: string) => void;
  /** Alert ids being acknowledged right now. */
  acking?: string[];
  /** Inside a detail panel: a heading of its own, no numbers, no list of the rest. */
  compact?: boolean;
  title?: string;
  /** The column around it already names the view and the reading time. */
  headless?: boolean;
  /** Opens the guide passages the AI alert analysis used, in the evidence reader. */
  onOpenSources?: (target: ReaderTarget) => void;
  /** Nothing has arrived from the farm yet: nothing is ranked before it does. */
  loading?: boolean;
  /** Items put away for today, and the way to bring one back. */
  hiddenItems?: BriefItem[];
  onRestore?: (id: string) => void;
  /** Said when there is nothing to look at: what comes next, and the way to it. */
  next?: { text: string; onOpen: () => void } | null;
  /** What was noted on site about an alert, for the next one to go there. */
  noted?: (item: BriefItem) => string | null;
  /** The row that was left for its place: coming back, the list opens on it. */
  back?: string | null;
};

/** The first places to look at: this many stand open to view, and are marked on the plan. The rest wait under a line. */
const PINNED = 3;

/**
 * A row that is put away, brought back or ticked leaves its place and takes the
 * keyboard's place with it. Names where to go on once the list is drawn again:
 * the first of these that is there.
 */
function useNextFocus<T extends HTMLElement>() {
  const root = useRef<T>(null), next = useRef<string[]>([]);
  useEffect(() => {
    if (!next.current.length) return;
    const target = next.current.map((selector) => root.current?.querySelector<HTMLElement>(selector)).find(Boolean);
    next.current = [];
    target?.focus();
  });
  return { root, goOn: (...selectors: string[]) => { next.current = selectors; } };
}

/**
 * A row can also leave by itself: the line came back, an alert cleared, somebody
 * else closed a record. When the keyboard stood in it, it goes on to the row
 * that is there now, and not to the top of the page.
 */
function useRowGone(root: { current: HTMLElement | null }, ids: readonly string[]) {
  const stood = useRef<string | null>(null), last = useRef<readonly string[]>(ids);
  useEffect(() => {
    const id = stood.current, before = last.current;
    last.current = ids;
    if (!id || ids.includes(id)) return;
    stood.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const at = before.indexOf(id), near = [...before.slice(at + 1), ...before.slice(0, Math.max(at, 0)).reverse()].filter((r) => ids.includes(r)).map((r) => `${rowOf(r)} :is(button, input)`);
    const target = [...near, "[data-row] :is(button, input)", ".con-brief-fold"].map((selector) => root.current?.querySelector<HTMLElement>(selector)).find(Boolean) ?? root.current;
    target?.focus();
  });
  return {
    onFocus: (e: FocusEvent<HTMLElement>) => { stood.current = e.target.closest<HTMLElement>("[data-row]")?.dataset.row ?? null; },
    // A row that is taken away sends no blur from here; one that is left does.
    onBlur: () => { stood.current = null; },
  };
}

const rowOf = (id: string) => `[data-row="${CSS.escape(id)}"]`;

/** The rows to go on from when this one leaves: the one after it, else the one before. */
const besides = (ids: readonly string[], id: string): string[] => {
  const at = ids.indexOf(id);
  return [...ids.slice(at + 1), ...ids.slice(0, Math.max(at, 0)).reverse()].slice(0, 1).map(rowOf);
};

/** Whether somebody has scrolled into what this stands in. */
const readingIn = (el: Element | null): boolean => !!el && (el.scrollTop > 0 || readingIn(el.parentElement));

/**
 * What to look at first, decided from everything the farm reported. A row says
 * what and since when; the open one adds why, the next step and one more. The
 * AI's own analysis, the rest of the reasoning and the remaining actions wait
 * behind a word, so no fact is said twice on the way to the button.
 */
export function AiBrief({ items, advice, active, watched, onHover, onGo, onAsk, onDraft, zoneLabel = (id) => id, onAck, onHide, onRefresh, acking = [], compact = false, title, headless = false, onOpenSources, loading = false, hiddenItems = [], onRestore, next, noted, back = null }: BriefProps) {
  const list = compact ? items : briefOrder(items);
  const top = list.slice(0, PINNED), rest = compact ? [] : list.slice(PINNED);
  // One item open at a time. The first one nobody has seen opens by itself; "" means all closed.
  const [openId, setOpenId] = useState<string | null>(back);
  const [showRest, setShowRest] = useState(() => rest.some((i) => i.id === back));
  const [said, setSaid] = useState("");
  const reach = showRest ? list : top;
  const headingId = useId(), restId = useId();
  const { root, goOn } = useNextFocus<HTMLElement>();
  // Beside a place the readings stand under this list: while they are read, a new item comes in closed instead of folding the open one away.
  const opened = useRef<string | null>(null);
  const stay = compact && reach.some((i) => i.id === opened.current) && readingIn(root.current) ? opened.current : null;
  const openNow = openId === "" ? null : reach.some((i) => i.id === openId) ? openId : stay ?? (top.find((i) => !i.acknowledgedAt) ?? top[0])?.id ?? null;
  useEffect(() => { opened.current = openNow; });
  const watchRows = useRowGone(root, reach.map((i) => i.id));
  const heading = title ?? L("먼저 볼 곳", "Look first");
  const row = (item: BriefItem) => (
    <BriefRow
      key={item.id} rank={compact ? null : item.no ?? null} item={item} compact={compact} zoneLabel={zoneLabel} noted={noted?.(item) ?? null}
      state={item.alertId ? advice[item.alertId] : undefined}
      active={active === item.id} open={openNow === item.id} onToggle={() => setOpenId(openNow === item.id ? "" : item.id)}
      onHover={onHover} onGo={onGo} onAsk={onAsk} onDraft={onDraft} onRefresh={onRefresh} onOpenSources={onOpenSources}
      // Marked as seen, the item stays open where it was pressed: the work on it only begins.
      onAck={onAck && ((i) => { setOpenId(i.id); goOn(`${rowOf(i.id)} button`); return onAck(i); })}
      onHide={onHide && ((i) => { onHide(i); goOn(...besides(reach.map((r) => r.id), i.id).map((r) => `${r} button`), ".con-brief-fold"); setSaid(L("오늘 목록에서 뺐습니다.", "Hidden for today.")); })}
      acking={!!item.alertId && acking.includes(item.alertId)}
    />
  );
  return (
    <section ref={root} tabIndex={-1} {...watchRows} className={`con-brief fm-brief ${compact ? "is-compact" : ""}`} aria-labelledby={headless ? undefined : headingId} aria-label={headless ? heading : undefined}>
      {!headless && (
        <header className="con-brief-title">
          <h3 id={headingId}>{/\bAI\b/.test(heading) ? null : <AiMark title={L("AI가 고른 순서", "Ranked by the AI")} />}{heading}</h3>
          {watched && <span>{watched}</span>}
        </header>
      )}
      {loading ? (
        <p className="con-brief-none" role="status">{L("농장 값을 받는 중입니다.", "Receiving farm data.")}</p>
      ) : list.length === 0 ? (
        <div className="con-brief-none">
          <strong>{L("먼저 볼 곳이 없습니다", "Nothing to look at first")}</strong>
          <span>{hiddenItems.length ? L("열린 경보가 없고, 남은 항목은 오늘 숨긴 것뿐입니다.", "No open alerts; what is left was put away for today.") : L("열린 경보와 밀린 일이 없습니다.", "No open alerts and nothing overdue.")}</span>
          {next && <span>{next.text}</span>}
          {next && <button type="button" className="con-btn" onClick={next.onOpen}><FarmIcon name="harvest" />{L("수확 일정", "Harvest schedule")}</button>}
        </div>
      ) : (
        <>
          {!compact && <p className="con-brief-key"><span>{L("위에서부터 급한 순서", "Most pressing first")}</span><span className="con-num">{L(`${list.length}건`, `${list.length} ${list.length === 1 ? "item" : "items"}`)}</span></p>}
          <ol className="con-brief-list">{top.map(row)}</ol>
          {rest.length > 0 && (
            <>
              <Fold open={showRest} controls={restId} onToggle={() => setShowRest(!showRest)}>{L(`다른 항목 ${rest.length}건`, `${rest.length} more`)}</Fold>
              {showRest && <ol className="con-brief-list" id={restId}>{rest.map(row)}</ol>}
            </>
          )}
        </>
      )}
      {!compact && !loading && hiddenItems.length > 0 && onRestore && (
        <HiddenToday items={hiddenItems} zoneLabel={zoneLabel} onRestore={(id) => { onRestore(id); goOn(`${rowOf(id)} button`, ".con-brief-fold", ".con-brief-name button"); setSaid(L("목록으로 되돌렸습니다.", "Brought back to the list.")); }} />
      )}
      {!compact && <p className="con-sr" role="status">{said}</p>}
    </section>
  );
}

/** A whole-width line that opens what is under it. */
function Fold({ open, controls, onToggle, children }: { open: boolean; controls: string; onToggle: () => void; children: ReactNode }) {
  return (
    <button type="button" className="con-brief-fold" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      <span>{children}</span>
      <FarmIcon name="chevron" />
    </button>
  );
}

function HiddenToday({ items, zoneLabel, onRestore }: { items: BriefItem[]; zoneLabel: (id: string) => string; onRestore: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Fold open={open} controls={id} onToggle={() => setOpen(!open)}>{L(`오늘 숨긴 항목 ${items.length}건`, `${items.length} put away today`)}</Fold>
      {open && (
        <ul className="con-brief-put" id={id}>
          {items.map((item) => (
            <li key={item.id}>
              <span>{placedWhat(item, zoneLabel)}</span>
              <button type="button" className="con-btn" onClick={() => onRestore(item.id)} aria-label={L(`되돌리기: ${placedWhat(item, zoneLabel)}`, `Restore: ${placedWhat(item, zoneLabel)}`)}>{L("되돌리기", "Restore")}</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type RowProps = Pick<BriefProps, "onHover" | "onGo" | "onAsk" | "onDraft" | "onAck" | "onHide" | "onRefresh" | "onOpenSources"> & {
  item: BriefItem; state?: AdviceState; zoneLabel: (id: string) => string; acking: boolean; noted: string | null;
};

function BriefRow({ rank, active, open, compact, onToggle, ...props }: RowProps & { rank: number | null; active: boolean; open: boolean; compact: boolean; onToggle: () => void }) {
  const { item, onHover, zoneLabel } = props;
  const id = useId();
  const seen = item.acknowledgedAt ?? null;
  const Name = compact ? "h4" : "h3";
  return (
    <li
      data-row={item.id}
      className={`con-brief-item is-${item.tone} ${active ? "is-active" : ""} ${open ? "is-open" : ""} ${seen ? "is-seen" : ""}`}
      onMouseEnter={() => onHover(item.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(item.id)}
      onBlur={() => onHover(null)}
    >
      <Name className="con-brief-name">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          {rank === null ? <i className={`con-lamp is-${item.tone}`} aria-hidden="true" /> : <span className="con-brief-pin con-num">{rank}</span>}
          {/* In a place's own panel the place is already named above. */}
          <strong>{compact ? item.what : placedWhat(item, zoneLabel)}</strong>
          <FarmIcon name="chevron" />
          <span className="con-brief-state">
            {item.example && <em className="con-tag is-info">{L("예시", "Example")}</em>}
            {/* Seen says that somebody has looked. How pressing it is stays as it was. */}
            <b>{urgencyWord(item.tone)}</b>
            {seen && <span className="con-num">{L(`확인함 ${shortStamp(seen)}`, `Seen ${shortStamp(seen)}`)}</span>}
            <StartedAt item={item} />
          </span>
        </button>
      </Name>
      {open && <BriefDetail id={id} {...props} />}
    </li>
  );
}

/** An alert says since when and for how long; a camera record when it was first seen; a harvest how late it is. */
function StartedAt({ item }: { item: BriefItem }) {
  const text = item.alertId ? sinceLine(item.since) : item.since && item.sources.includes("camera") ? L(`${shortStamp(item.since)} 처음 보임`, `First seen ${shortStamp(item.since)}`) : item.late;
  return text ? <span className="con-num">{text}</span> : null;
}

type Act = { label: string; title?: string; run: () => void };

function BriefDetail({ id, item, state, zoneLabel, acking, noted, onGo, onAsk, onDraft, onAck, onHide, onRefresh, onOpenSources }: RowProps & { id: string }) {
  const [more, setMore] = useState(false);
  const [refused, setRefused] = useState("");
  // Marked as seen while this stands open, its button stays where it was: the second press of a double click must not land on the act that would move up into its place.
  const [marking] = useState(!!onAck && !!item.alertId && !item.acknowledgedAt);
  const moreId = useId();
  const { lead, rest } = reasonParts(item.why);
  const ready = state?.status === "ready" ? state.advisory : null;
  const draft = ready?.controlDrafts[0] ?? null;
  const guides = ready ? ready.evidence.filter((e) => e.sourceKind !== "private_simulation" && e.documentId) : [];
  const guideWord = L(`재배 자료 ${guides.length}건`, `${guides.length} guide ${guides.length === 1 ? "passage" : "passages"}`);
  // The next step is the item's own; beside it stands the first of these that applies, and the others wait.
  const acts: Act[] = [
    ...(draft ? [{ label: L("AI 조정안 확인", "Review AI proposal"), title: reasonText(farmWords(draft.rationale, zoneLabel)), run: () => onDraft(draft, item) }] : []),
    ...(item.ask && item.go !== "ask" ? [{ label: L("AI에게 묻기", "Ask AI"), title: L(item.ask, "Searches the growing guides for this"), run: () => onAsk(item) }] : []),
    ...(onHide && canHide(item) ? [{ label: L("오늘 숨기기", "Hide for today"), title: L("오늘 이 기기에서만 목록에서 뺍니다.", "Removes it from the list on this device for today."), run: () => onHide(item) }] : []),
  ];
  const second = marking ? null : acts[0] ?? null, others = marking ? acts : acts.slice(1);
  // One more way on its own is shown where it is; "더 보기" is for what would crowd the card.
  const third = !rest && others.length === 1 ? others[0] : null;
  return (
    <div className="con-brief-open" id={id}>
      <p className="con-brief-why">{lead}</p>
      {noted && <p className="con-brief-noted"><b>{L("현장 점검", "On-site check")}</b> {noted}</p>}
      <div className="con-brief-acts">
        <button type="button" className="fm-primary" onClick={() => onGo(item)}>{item.todo}</button>
        {marking && <span style={{ display: "contents" }} title={L("이 경보를 봤다고 기록합니다. 경보는 값이 회복되면 닫힙니다.", "Records that you saw this alert. It closes when values recover.")}><SeenButton busy={acking} seen={!!item.acknowledgedAt} onSeen={() => { setRefused(""); void onAck?.(item).then(setRefused); }} /></span>}
        {second && <button type="button" className="con-btn" title={second.title} onClick={second.run}>{second.label}</button>}
        {third ? <button type="button" className="con-link" title={third.title} onClick={third.run}>{third.label}</button>
          : (rest || others.length > 0) && <button type="button" className="con-link" aria-expanded={more} aria-controls={moreId} onClick={() => setMore(!more)}>{more ? L("접기", "Less") : L("더 보기", "More")}</button>}
      </div>
      {refused && <p className="con-brief-refused" role="alert">{refused}</p>}
      {more && !third && (
        <div className="con-brief-rest" id={moreId}>
          {rest && <p>{rest}</p>}
          {others.length > 0 && <div className="con-brief-links">{others.map((a) => <button type="button" className="con-link" key={a.label} title={a.title} onClick={a.run}>{a.label}</button>)}</div>}
        </div>
      )}
      {item.go !== "reconnect" && <p className="con-brief-source">
        <span>{L("근거", "Based on")}</span> {item.sources.map(sourceWord).join(", ")}
        {guides.length > 0 && <>, {onOpenSources
          ? <button type="button" className="con-link" onClick={() => onOpenSources({ passages: guides.map((e) => ({ documentId: e.documentId!, chunkId: e.id, text: e.excerpt, kind: "read" as const })) })}>{guideWord}</button>
          : guideWord}</>}
      </p>}
      {item.ref && <p className="con-brief-source">{refText(item.ref)}</p>}
      {state && <Analysis state={state} zoneLabel={zoneLabel} onRefresh={onRefresh && item.alertId ? () => onRefresh(item.alertId!) : undefined} />}
    </div>
  );
}

/** The AI's own analysis of the alert: one line until it is asked for, then in full, with the way to ask again. */
function Analysis({ state, zoneLabel, onRefresh }: { state: AdviceState; zoneLabel: (id: string) => string; onRefresh?: () => void }) {
  const [open, setOpen] = useState(false);
  // The analysis that stood when another was asked for: the same one coming back means there is no newer one.
  const [before, setBefore] = useState<AlertAdvisory | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const again = onRefresh && (
    <button type="button" className="con-link" onClick={() => {
      setBefore(state.status === "ready" ? state.advisory : null);
      // The button is gone until the answer comes; the keyboard waits on the block it stood in.
      box.current?.focus();
      onRefresh();
    }}>{L("다시 분석", "Analyze again")}</button>
  );
  if (state.status !== "ready") return (
    <div className="con-brief-ai" ref={box} tabIndex={-1}>
      <p className="con-brief-ai-line" role="status"><AiMark />{state.status === "loading" ? L("분석 중", "analysis running") : <>{L("분석을 받지 못했습니다", "analysis not received")}{again}</>}</p>
    </div>
  );
  const { advisory } = state;
  const parts = analysisParts(farmWords(advisory.warning, zoneLabel));
  // The analysis is kept in the language it was written in; an English screen says so before it is opened.
  const korean = (line: string) => /[가-힣]/.test(line);
  const lines = parts.flatMap((p) => p.lines), ko = lines.filter(korean).length;
  const language = getLang() !== "en" || !ko ? "" : ko === lines.length ? ", written in Korean" : ", partly in Korean";
  const at = shortStamp(advisory.generatedAt), same = sameAdvice(before, advisory);
  return (
    <div className="con-brief-ai" ref={box} tabIndex={-1}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <AiMark title={advisory.remoteLlmUsed ? L("재배 자료를 근거로 한 AI 경보 분석", "AI alert analysis from the growing guides") : L("자동 경보 분석", "Automatic alert analysis")} />
        <span className="con-num">{L("분석", "analysis")} {at}{language}</span>
        <span className="con-brief-ai-open">{open ? L("접기", "Hide") : L("펼치기", "Show")}</span>
        <FarmIcon name="chevron" />
      </button>
      {open && (
        <div className="con-brief-ai-text" id={id}>
          {parts.map((part, i) => (
            <section key={i}>
              {part.title && <b>{part.title}</b>}
              <ul>{part.lines.map((line, n) => <li key={n} lang={korean(line) ? "ko" : undefined}>{line}</li>)}</ul>
            </section>
          ))}
          {/* There before it has anything to say, so that a screen reader hears it. */}
          <p className={same ? "con-brief-source" : "con-sr"} role="status">{same === "none" ? L(`새 분석을 받지 못해 ${at} 분석을 그대로 둡니다.`, `No newer analysis came back. This one is from ${at}.`) : same && L("다시 받은 분석도 앞의 분석과 같습니다. 바뀐 내용이 없습니다.", "The analysis that came back is the same as before. Nothing in it changed.")}</p>
          {again && <div className="con-brief-links">{again}</div>}
        </div>
      )}
    </div>
  );
}

/** What the day's list needs to say about the weather. */
export type ForecastProps = {
  weather: WeatherForecast | null;
  thresholds: CultivationStrategyThreshold[];
  actuators: Actuator[];
  zoneIds: string[];
  /** Asks the advisor how to prepare. */
  onAsk: (question: string) => void;
  /** Opens the settings where the farm's place is chosen. */
  onPlace?: () => void;
};

/**
 * Today's work in walking order, each job under the number it has everywhere.
 * A tick only marks the list on this device; records are made by the task's
 * own button (a harvest record, an alert marked seen, a change allowed).
 */
export function WorkPlanList({ stops, done, onToggle, onGo, active, onHover, zoneLabel = (id) => id, forecast, loading = false, back = null, saved = true, closed = [], unread = "" }: {
  stops: WorkStop[]; done: string[]; onToggle: (id: string) => void; onGo: (item: BriefItem) => void; active: string | null; onHover: (id: string | null) => void;
  /** The layout's zone name, for the headings. */
  zoneLabel?: (id: string) => string;
  forecast?: ForecastProps;
  loading?: boolean;
  /** The row that was left for its place: coming back, it is in view though it is ticked. */
  back?: string | null;
  /** Whether the ticks could be kept on this device. */
  saved?: boolean;
  /** Camera findings dealt with today: done like the ticked ones, though they have left the briefing. */
  closed?: { id: string; text: string; state: string; example: boolean }[];
  /** The lists the work is read from that did not come. */
  unread?: string;
}) {
  const [showDone, setShowDone] = useState(() => !!back && done.includes(back));
  const doneId = useId();
  const { root, goOn } = useNextFocus<HTMLElement>();
  const groups = workGroups(stops, done);
  const watchRows = useRowGone(root, stops.filter((s) => showDone || !done.includes(s.id)).map((s) => s.id));
  const finished = stops.map((stop, i) => ({ stop, n: stopNumber(stop, i) })).filter(({ stop }) => done.includes(stop.id));
  const left = stops.length - finished.length, total = finished.length + closed.length;
  // A tick goes on to the next stop still to walk; taken back, it follows its row to where that belongs.
  const toggle = (id: string) => {
    const ticked = done.includes(id), walk = stops.map((s) => s.id).filter((s) => s === id || !done.includes(s));
    onToggle(id);
    goOn(...(ticked ? [rowOf(id)] : besides(walk, id)).map((r) => `${r} input`), ".con-brief-fold");
  };
  const stopRow = ({ stop, n }: { stop: WorkStop; n: number }, placed: boolean) => {
    const ticked = done.includes(stop.id), { item } = stop;
    const what = placed ? placedWhat(item, zoneLabel) : unplacedWhat(item, zoneLabel);
    return (
      <li key={stop.id} data-row={stop.id} className={`con-brief-stop is-${item.tone} ${ticked ? "is-done" : ""} ${active === stop.id ? "is-active" : ""}`} onMouseEnter={() => onHover(stop.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(stop.id)} onBlur={() => onHover(null)}>
        <label className="con-brief-tick">
          <input type="checkbox" checked={ticked} onChange={() => toggle(stop.id)} aria-label={L(`${n} ${what} 완료`, `${n} ${what} done`)} />
          <span className="con-brief-pin con-num" aria-hidden="true">{n}</span>
        </label>
        <span className="con-brief-stop-what">
          <strong>{what}</strong>
          {stop.urgent && !ticked && <b>{urgencyWord("danger")}</b>}
          {item.example && <em className="con-tag is-info">{L("예시", "Example")}</em>}
        </span>
        <button type="button" className="con-btn" onClick={() => onGo(item)} aria-label={`${item.todo}: ${what}`}>{item.todo}</button>
      </li>
    );
  };
  return (
    <section ref={root} tabIndex={-1} {...watchRows} className="con-brief" aria-label={L("오늘 작업", "Today's work")}>
      {loading ? (
        <p className="con-brief-none" role="status">{L("농장 값을 받는 중입니다.", "Receiving farm data.")}</p>
      ) : stops.length + closed.length === 0 ? (
        <div className="con-brief-none"><strong>{unread ? L(`${unread}, 오늘 작업을 다 알 수 없습니다`, `Today's work is not fully known: ${unread}`) : L("오늘 기록에 잡힌 작업이 없습니다", "No work in today's records")}</strong></div>
      ) : (
        <>
          <p className="con-brief-key"><span>{L("위에서부터 걷는 순서", "In walking order")}</span><span className="con-num" role="status">{L(`남은 일 ${left}, 완료 ${total}`, `${left} left, ${total} done`)}</span></p>
          {left === 0 && <div className="con-brief-none"><strong>{L("오늘 목록을 모두 마쳤습니다", "Everything on today's list is done")}</strong></div>}
          {groups.map((g) => (
            <section className="con-brief-group" key={g.stops[0].stop.id}>
              <h3>{g.zoneId ? place(zoneLabel(g.zoneId)) : L("농장 전체", "Whole farm")}</h3>
              <ol>{g.stops.map((s) => stopRow(s, false))}</ol>
            </section>
          ))}
          {total > 0 && (
            <>
              <Fold open={showDone} controls={doneId} onToggle={() => setShowDone(!showDone)}>{L(`완료한 일 ${total}건`, `${total} done`)}</Fold>
              {showDone && <ol className="con-brief-finished" id={doneId}>{finished.map((s) => stopRow(s, true))}{closed.map((c) => <li key={c.id} className="con-brief-stop"><span /><span className="con-brief-stop-what"><strong>{c.text}</strong>{c.example && <em className="con-tag is-info">{L("예시", "Example")}</em>}</span><span>{c.state}</span></li>)}</ol>}
            </>
          )}
          <p className="con-brief-source">{saved ? L("완료 표시는 이 기기에 저장됩니다.", "Ticks are kept on this device.") : L("이 기기에 저장하지 못했습니다. 이 창을 닫으면 완료 표시가 사라집니다.", "Could not be saved on this device. The ticks are lost when this page closes.")}</p>
        </>
      )}
      {forecast && <Forecast {...forecast} zoneLabel={zoneLabel} />}
    </section>
  );
}

/** Three days of outside weather. Only a cell that leaves the farm's own range says so. */
function Forecast({ weather, thresholds, actuators, zoneIds, onAsk, onPlace, zoneLabel }: ForecastProps & { zoneLabel: (id: string) => string }) {
  const id = useId();
  if (!weather) return null;
  const days = forecastDays(weather, thresholds);
  const openings = openingsNow(actuators, zoneIds, zoneLabel);
  const rows = [
    { key: "high", name: L("최고", "High") }, { key: "low", name: L("최저", "Low") },
    { key: "rain", name: L("비", "Rain") }, { key: "humidity", name: L("최고 습도", "Highest humidity") },
  ] as const;
  return (
    <section className="con-brief-weather" aria-labelledby={id}>
      <h3 id={id}>{L("날씨와 대비", "Weather ahead")}</h3>
      {days.length === 0 ? (
        <p className="con-brief-source">
          {weather.configured ? L("예보를 받지 못했습니다.", "The forecast could not be received.") : L("농장 위치가 없어 예보를 받지 않습니다.", "No farm location is set, so no forecast is received.")}{" "}
          {!weather.configured && onPlace && <button type="button" className="con-link" onClick={onPlace}>{L("위치 정하기", "Set the location")}</button>}
        </p>
      ) : (
        <>
          <table>
            <thead><tr><td />{days.map((d) => <th key={d.day} scope="col">{d.day}</th>)}</tr></thead>
            <tbody>
              {rows.map(({ key, name }) => (
                <tr key={key}>
                  <th scope="row">{name}</th>
                  {days.map((d) => <td key={d.day} className={d[key].mark ? "is-over" : undefined}>{d[key].text}{d[key].mark && <span>{d[key].mark}</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {openings.length > 0 && (
            <dl>{openings.map((o) => <div key={o.zone}><dt>{L(`${o.zone} 지금`, `${o.zone} now`)}</dt><dd>{o.text}</dd></div>)}</dl>
          )}
          {preparations(days).length > 0 && <div className="con-brief-links">{preparations(days).map((p) => <button type="button" className="con-link" key={p.id} onClick={() => onAsk(p.question)}>{p.label}</button>)}</div>}
          {weather.configured && weather.available && <p className="con-brief-source">{L(`설정한 곳 ${weather.label}의 바깥 예보 (${weather.source}), ${shortStamp(weather.fetched_at)} 받음`, `Outside forecast for ${townName(weather.label)}, the place you set (${weather.source}), received ${shortStamp(weather.fetched_at)}`)}</p>}
        </>
      )}
    </section>
  );
}
