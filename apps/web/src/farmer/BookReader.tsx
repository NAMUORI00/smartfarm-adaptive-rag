import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type { FarmId } from "../types";
import { originalStatus } from "./assist-api";
import type { CitingAnswer, KnowledgeDocumentDetail, OriginalStatus, PassageCitations } from "./assist-api";
import { clipSearch, LONGEST_SEARCH, rememberReading, tocLabel } from "./book-text";
import type { BookPart, ReadingMark } from "./book-text";
import { bring, scrollRootOf, useHeldPlace, useWidth } from "./console/library-dom";
import { korean } from "./console/library-list";
import { answerToOpen, askedQuestions, indexWords, pageRuns, pageSpan, wordSpans } from "./console/library-model";
import type { Excerpt, LibraryTab, PageState } from "./console/library-model";
import { GivenPart, settingOf, typeset } from "./console/library-page";
import type { PageSetting } from "./console/library-page";
import { guideText } from "./console/library-texts";
import type { GuideText } from "./console/library-texts";
import { findSpan, pageNumber } from "./doc-reader";
import type { Mark, Span } from "./doc-reader";
import type { Highlight, Jump } from "./original-types";
import { FarmIcon } from "./FarmIcon";
import { count as number } from "./formats";
import { L } from "./i18n";
import { replaying } from "./replaying";
import { shortStamp, stamp } from "./time-format";

const OriginalViewer = lazy(() => import("./OriginalViewer").then((m) => ({ default: m.OriginalViewer })));

/** Where a guide opens: a page, a sentence on it to mark, and words to look for in it. */
export type BookStart = { documentId?: string | null; quote?: string | null; find?: string };
/** The place an answer was asked about, as the workspace opens it. */
export type AskedPlace = { queryContext?: { bedId?: string | null; zoneScopeMode?: string; selectedZoneIds?: string[] } | null; responseId?: string | null };

const SIZES = [14, 16, 20] as const;
// How large an original is drawn (a PDF page, a web page, a Word document).
const ZOOMS = [0.8, 1, 1.25, 1.5] as const;
const SIZE_KEY = "farmer.bookSize";
/** Below this width the contents give way to a page picker. */
const WITH_CONTENTS = 720;
const pageId = (documentId: string) => `con-library-${documentId.replace(/[^A-Za-z0-9_-]/g, "_")}`;

/** The guides this farm read lately, newest first (this device only). */
export const readingKey = (farmId: FarmId) => `farmer.reading.${farmId}`;
export function readingHistory(farmId: FarmId): ReadingMark[] {
  try {
    const value = JSON.parse(localStorage.getItem(readingKey(farmId)) ?? "[]");
    return Array.isArray(value) ? value.filter((v) => v && typeof v.entryId === "string" && typeof v.documentId === "string") : [];
  } catch {
    return [];
  }
}

/** The answers that cited one stored page, as the server counted them. */
export type PageCounts = { cited: number; lastCitedAt: string | null };

/** An answer as the place it was asked about. */
export const askedPlace = (a: CitingAnswer): AskedPlace => ({
  queryContext: { bedId: a.bed_id, zoneScopeMode: a.zone_scope_mode, selectedZoneIds: a.selected_zone_ids },
  responseId: a.response_id,
});

/** One page of a guide made ready to read: its text as set, its name in the contents, and where its stored passages lie. */
type Page = PageSetting & { part: BookPart; doc: KnowledgeDocumentDetail | null; state: PageState; name: string; chunks: { id: string; start: number; end: number }[] };
type Hit = Span & { index: number };

/**
 * The guide open on the desk, read like a book. Its contents list the pages
 * with their headings, and the back of the book lists its growing words with
 * the pages they are on. The guide opens as its original file when there is
 * one (a PDF page by page, a web page as it was published, an article, a Word
 * document) with the passages answers cited marked in it; the text taken from
 * it is one tap away, a printed page set as paragraphs, each cited passage on a
 * light ground with the questions that cited it at its head. Pages that hold no
 * text are gathered into one line. Words can be looked for, the letters or the
 * page made larger, and the place is kept to carry on later.
 */
export function BookReader({ farmId, entryId, title, name, kind, meta, note, absent, parts, printed, start, quiet = false, takeFocus, phone, countsOf, citations, sourceLink, lead, use, tail, tab, onTab, answers, about, onPage, onRead, answerKept, onOpenAnswer, placeOf }: {
  farmId: FarmId;
  entryId: string;
  /** The guide's name as it is stored, and as the screen prints it. */
  title: string;
  name: string;
  kind: string;
  meta: string;
  /** What the guide is, in a sentence, when it says so. */
  note: string | null;
  /** Said in place of its text when that is not kept. */
  absent: string;
  parts: BookPart[];
  /** A printed guide (a PDF): its lines are set again as paragraphs and its headings are found. */
  printed: boolean;
  start?: BookStart | null;
  /** Laid open by the screen itself: until the reader is touched the place is not kept and no original file is fetched. */
  quiet?: boolean;
  /** The guide took the list's place: reading starts at its name. */
  takeFocus: boolean;
  /** The whole pane scrolls as one page, its tools staying at the top. */
  phone: boolean;
  /** The answers that cited a page. */
  countsOf: (documentId: string) => PageCounts | null;
  citations: PassageCitations | null;
  sourceLink: { href: string; file: boolean } | null;
  /** The way back to the list. */
  lead: ReactNode;
  /** Whether answers use the guide. */
  use: ReactNode;
  /** What sets the list aside, at the end of the head. */
  tail: ReactNode;
  tab: LibraryTab;
  onTab: (tab: LibraryTab) => void;
  /** The questions whose answers cited the guide, and what the guide is. */
  answers: ReactNode;
  about: ReactNode;
  /** The page being read, for the address. */
  onPage: (documentId: string) => void;
  /** The place was kept. */
  onRead: () => void;
  /** Whether an answer is still in the conversation, and so can be opened. */
  answerKept: (responseId: string) => boolean;
  onOpenAnswer: (asked: AskedPlace) => void;
  placeOf: (asked: AskedPlace) => string | null;
}) {
  const base = useId();
  const [box, width] = useWidth<HTMLElement>();
  const withContents = width >= WITH_CONTENTS;
  const [read, setRead] = useState<GuideText | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [current, setCurrent] = useState<string | null>(start?.documentId ?? null);
  const [mode, setMode] = useState<"text" | "original">("text");
  const chosen = useRef(quiet);
  const [touched, setTouched] = useState(!quiet);
  const [original, setOriginal] = useState<OriginalStatus | null>(null);
  // Whether the original was asked about yet: the extracted text does not flash up before the original replaces it.
  const [checked, setChecked] = useState(false);
  // The original could not be opened; the server's own word on it, when it gave one.
  const [failed, setFailed] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [jump, setJump] = useState<Jump | null>(null);
  const [originalFound, setOriginalFound] = useState(0);
  // Which cited passages the original holds (a guide kept as a summary or translation holds none of them).
  const [marked, setMarked] = useState<boolean[] | null>(null);
  // Of those not found as written, which were marked as the same content in the source's own words.
  const [similar, setSimilar] = useState<boolean[] | null>(null);
  const [size, setSize] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(SIZE_KEY));
      return (SIZES as readonly number[]).includes(saved) ? saved : 16;
    } catch {
      return 16;
    }
  });
  const [query, setQuery] = useState(clipSearch(start?.find ?? ""));
  const [hit, setHit] = useState(0);
  const [side, setSide] = useState<"contents" | "index">("contents");
  // The text is made ready once its tab is opened, and stays as it was left behind the other tabs.
  const [opened, setOpened] = useState(tab === "text");
  if (tab === "text" && !opened) setOpened(true);
  const paper = useRef<HTMLDivElement>(null);
  /** Until when the page asked for stays the current one, while the text settles: near the end it cannot reach the top. */
  const held = useRef(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const ids = parts.map((p) => p.id).join("|");

  useEffect(() => {
    let live = true;
    setRead(null);
    guideText(farmId, parts.map((p) => p.id))
      .then((r) => { if (live) setRead(r); })
      .catch(() => { if (live) setRead({ state: "lost", docs: [], excerpts: [] }); });
    return () => { live = false; };
  }, [farmId, ids, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  // A guide's pages share one original file: whether it can be shown is asked once, and it opens first when it can.
  useEffect(() => {
    if (!parts[0]) return;
    let live = true;
    setMarked(null);
    setSimilar(null);
    originalStatus(farmId, start?.documentId ?? parts[0].id)
      .then((s) => {
        if (!live) return;
        setOriginal(s);
        if (!chosen.current && (s.available || s.fetchable)) setMode("original");
      })
      .catch(() => undefined)
      .finally(() => { if (live) setChecked(true); });
    return () => { live = false; };
  }, [farmId, ids, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = !checked && !(chosen.current && mode === "text");
  const state = read?.state ?? "loading";
  useEffect(() => { if (takeFocus) titleRef.current?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pages: Page[] = useMemo(() => {
    const docs = new Map((read?.docs ?? []).map((d) => [d.id, d]));
    return parts.map((part) => {
      const doc = docs.get(part.id) ?? null;
      let text = "";
      const chunks: Page["chunks"] = [];
      [...(doc?.chunks ?? [])].sort((a, b) => a.ordinal - b.ordinal).forEach((c, i) => {
        if (i) text += "\n";
        const at = text.length;
        text += c.text;
        chunks.push({ id: c.id, start: at, end: text.length });
      });
      const set = settingOf(text, printed);
      return {
        ...set, part, doc, chunks,
        state: !doc ? "absent" as const : text.trim() ? "text" as const : "empty" as const,
        name: set.headings[0]?.name ?? (doc ? tocLabel(text, printed) : ""),
      };
    });
  }, [parts, read, printed]);
  const runs = useMemo(() => pageRuns(pages), [pages]);
  const words = useMemo(() => indexWords(pages.map((p) => ({ id: p.part.id, text: p.display })), 24), [pages]);
  const firstText = pages.find((p) => p.state === "text") ?? null;

  // Words looked for, numbered through the whole guide.
  const found: Hit[][] = useMemo(() => {
    let index = 0;
    return pages.map((p) => wordSpans(p.display, query).map((s) => ({ ...s, index: index++ })));
  }, [pages, query]);
  const textTotal = found.reduce((n, f) => n + f.length, 0);
  const total = mode === "original" ? originalFound : textTotal;
  /** Opened at a sentence that was looked for: the words in it are the current match, and stepping goes on from there. */
  const sought = !!start?.quote && !!start.find;
  const startAt = (index: number | null | undefined) => { if (sought && query === start?.find && index) setHit((h) => (h === 0 ? index : h)); };
  useEffect(() => {
    if (state !== "ready" || mode !== "text" || !sought) return;
    const at = pages.findIndex((p) => p.part.id === start?.documentId);
    const said = at < 0 ? null : findSpan(pages[at].text, start?.quote);
    if (said) startAt(found[at].find((f) => f.start >= said.start && f.start < said.end)?.index);
  }, [state, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const countOf = (chunkId: string) => citations?.chunks[chunkId]?.count ?? 0;
  // The passages answers cited, and the sentence opened at, to mark in the original.
  const highlights: Highlight[] = useMemo(() => {
    const out: Highlight[] = [];
    for (const p of pages) for (const c of p.chunks) if (countOf(c.id)) out.push({ text: p.text.slice(c.start, c.end), page: pageNumber(p.part.locator), kind: "cited" });
    if (start?.quote) out.push({ text: start.quote, page: pageNumber(parts.find((x) => x.id === start.documentId)?.locator), kind: "quote" });
    return out;
  }, [pages, citations, start, parts]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The line a page stands under: pages without text share the line of the first of them. */
  const anchorOf = (documentId: string) => runs.find((r) => r.pages.some((p) => p.part.id === documentId))?.pages[0].part.id ?? documentId;
  // Opened at a page or a sentence, or at the page the original was left at: brought into view once the text is there and
  // the pages have their cited-answer lines (which would push it down), or after a moment without them.
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (state !== "ready" || placed || mode !== "text" || waiting || tab !== "text") return;
    const place = () => {
      const quote = current === start?.documentId ? paper.current?.querySelector<HTMLElement>("mark.is-quote") : null;
      held.current = Date.now() + 400;
      // A long passage opens at its start; a sentence in the middle of the page.
      if (quote) bring(quote, quote.getBoundingClientRect().height > (scrollRootOf(quote)?.clientHeight ?? 600) * 0.4 ? "start" : "center");
      else if (current && current !== firstText?.part.id) bring(document.getElementById(pageId(anchorOf(current))), "start");
      setPlaced(true);
    };
    if (citations) {
      const id = requestAnimationFrame(place);
      return () => cancelAnimationFrame(id);
    }
    const id = window.setTimeout(place, 1200);
    return () => window.clearTimeout(id);
  }, [state, citations, placed, mode, waiting, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // The page being read: the last one that began above the upper quarter of what is on screen.
  const frame = useRef(0);
  function follow() {
    if (mode !== "text" || tab !== "text" || !paper.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const pages = paper.current?.querySelectorAll<HTMLElement>("[data-doc]");
      const root = scrollRootOf(pages?.[0]);
      if (!root || !pages || Date.now() < held.current) return;
      const edge = root.getBoundingClientRect().top;
      let seen: HTMLElement | null = null;
      for (const el of pages) {
        if (el.getBoundingClientRect().top > edge + root.clientHeight * 0.25) break;
        seen = el;
      }
      if (seen) setCurrent(seen.dataset.doc ?? null);
    });
  }
  // The letters are set in another size, the list is set aside or the chat opens beside it: the lines run differently, and what was being read stays where it stood.
  useHeldPlace(paper, `${width} ${size} ${tab}`);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // The place is kept, to carry on reading later, and the address names the page.
  const currentPart = parts.find((p) => p.id === current) ?? firstText?.part ?? parts[0];
  useEffect(() => {
    if (state !== "ready" || !touched || !currentPart) return;
    const id = window.setTimeout(() => {
      const mark: ReadingMark = { entryId, documentId: currentPart.id, title, part: currentPart.label, at: new Date().toISOString() };
      try { localStorage.setItem(readingKey(farmId), JSON.stringify(rememberReading(readingHistory(farmId), mark))); } catch { /* storage unavailable */ }
      onPage(currentPart.id);
      onRead();
    }, 700);
    return () => window.clearTimeout(id);
  }, [state, currentPart?.id, touched]); // eslint-disable-line react-hooks/exhaustive-deps
  // The current found word comes into view (the original brings its own), once: back from another tab, the reader goes on from where the page was left.
  const brought = useRef("");
  useEffect(() => {
    if (!textTotal || mode !== "text" || tab !== "text" || !query.trim() || (start?.quote && !placed)) return;
    const word = `${hit} ${textTotal} ${query}`;
    if (brought.current === word) return;
    const id = requestAnimationFrame(() => {
      brought.current = word;
      bring(paper.current?.querySelector<HTMLElement>(`mark[data-find="${hit}"]`), "center");
    });
    return () => cancelAnimationFrame(id);
  }, [hit, textTotal, query, mode, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  function goTo(documentId: string, heading?: number) {
    setTouched(true);
    if (tab !== "text") onTab("text");
    setCurrent(anchorOf(documentId));
    if (mode === "text") {
      held.current = Date.now() + 400;
      const page = document.getElementById(pageId(anchorOf(documentId)));
      bring(heading ? page?.querySelector(`[data-heading="${heading}"]`) ?? page : page, "start");
      return;
    }
    toOriginal(documentId);
  }
  /** In the original: a PDF turns to the page; another document to where the section's text begins. */
  function toOriginal(documentId: string) {
    const at = pages.find((p) => p.part.id === documentId);
    setJump({ page: pageNumber(at?.part.locator), text: at?.text.slice(0, 200) || null, nonce: Date.now() });
  }
  function resize(step: number) {
    if (mode === "original") {
      const at = ZOOMS.indexOf(zoom as (typeof ZOOMS)[number]);
      setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + step))]);
      return;
    }
    const at = SIZES.indexOf(size as (typeof SIZES)[number]);
    const next = SIZES[Math.min(SIZES.length - 1, Math.max(0, at + step))];
    setSize(next);
    try { localStorage.setItem(SIZE_KEY, String(next)); } catch { /* storage unavailable */ }
  }
  /** The other way of reading, opened at the page being read (or the one asked for). */
  function choose(next: "text" | "original", documentId = current) {
    if (next === mode) return;
    chosen.current = true;
    setTouched(true);
    setMode(next);
    setHit(0);
    setMarked(null);
    setSimilar(null);
    setPlaced(false);
    if (next === "original" && documentId && parts.length > 1) {
      setCurrent(documentId);
      toOriginal(documentId);
    }
  }
  /** A PDF page read in the original: the guide's page it is, when the library holds it. */
  function readingPage(page: number) {
    const part = parts.find((p) => pageNumber(p.locator) === page);
    if (part) setCurrent(part.id);
  }
  const step = (by: number) => setHit((h) => (total ? (h + by + total) % total : 0));
  const look = (word: string) => { setTouched(true); setQuery(word); setHit(0); if (tab !== "text") onTab("text"); };

  const canOriginal = !!original && (original.available || original.fetchable) && failed === null;
  // The passages the AI's answers cited, as far as the original holds them. A sentence that was looked for is the reader's own, counted apart.
  const onlyCited = sought || highlights.some((h) => h.kind === "cited");
  const ofAi = (list: boolean[] | null) => list && list.filter((_, i) => !onlyCited || highlights[i]?.kind === "cited");
  const located = ofAi(marked);
  const markedCount = located ? located.filter(Boolean).length : 0;
  const unmarked = mode === "original" && located !== null && markedCount < located.length;
  const likeCount = (ofAi(similar) ?? []).filter(Boolean).length;
  const quoteAt = highlights.findIndex((h) => h.kind === "quote");
  const soughtLost = mode === "original" && sought && quoteAt >= 0 && marked?.[quoteAt] === false && !similar?.[quoteAt];
  const readable = mode === "original" || state === "ready";

  const tabs: [LibraryTab, string, number | null][] = [
    ["text", L("본문", "Text"), null],
    ["answers", L("인용한 답변", "Cited in answers"), citations?.answer_count || null],
    ["about", L("자료 정보", "About"), null],
  ];
  function walkTabs(e: KeyboardEvent<HTMLDivElement>) {
    const at = tabs.findIndex(([key]) => key === tab);
    const next = e.key === "ArrowRight" ? (at + 1) % tabs.length : e.key === "ArrowLeft" ? (at + tabs.length - 1) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    onTab(tabs[next][0]);
    document.getElementById(`${base}-tab-${tabs[next][0]}`)?.focus();
  }

  const noun = printed ? L("쪽", "page") : L("섹션", "section");
  /** Pages in a row that hold no text, by their numbers. */
  const spanOf = (list: Page[]) => {
    const numbers = list.map((p) => pageNumber(p.part.locator));
    if (numbers.every((n): n is number => n !== null)) return L(`${pageSpan(numbers)}쪽`, `${numbers.length > 1 ? "pp." : "p."} ${pageSpan(numbers)}`);
    const first = list[0].part.label, last = list[list.length - 1].part.label;
    return first === last ? first : L(`${first}~${last}`, `${first} to ${last}`);
  };
  const gapName = (gap: PageState, n: number) => {
    const some = `${n} ${noun}${n === 1 ? "" : "s"}`;
    return gap === "empty" ? L(`글이 없는 ${noun} ${n}개`, `${some} without text`)
      : replaying() ? L(`이 기록에 글이 없는 ${noun} ${n}개`, `${some} whose text is not in this record`)
        : L(`글을 받지 못한 ${noun} ${n}개`, `${some} whose text could not be loaded`);
  };

  const pageOptions = (
    <select value={anchorOf(currentPart?.id ?? "")} onChange={(e) => goTo(e.target.value)}>
      {runs.map((r) => {
        const p = r.pages[0];
        return <option key={p.part.id} value={p.part.id}>{r.state === "text" ? [p.part.label, p.name].filter(Boolean).join(" ") : `${spanOf(r.pages)} ${L("글 없음", "no text")}`}</option>;
      })}
    </select>
  );
  const contents = (
    <nav className="con-library-side" aria-label={L("차례와 찾아보기", "Contents and index")}>
      <div className="con-seg" role="group" aria-label={L("차례와 찾아보기", "Contents and index")}>
        <button type="button" aria-pressed={side === "contents"} onClick={() => setSide("contents")}>{L("차례", "Contents")}</button>
        <button type="button" aria-pressed={side === "index"} disabled={!words.length} onClick={() => setSide("index")}>{L("찾아보기", "Index")}</button>
      </div>
      {side === "contents" || !words.length ? (
        <ol className="con-library-contents">
          {runs.map((r) => {
            const first = r.pages[0];
            const on = r.pages.some((p) => p.part.id === currentPart?.id);
            const cited = r.pages.reduce((n, p) => n + (countsOf(p.part.id)?.cited ?? 0), 0);
            return (
              <li key={first.part.id}>
                <button type="button" aria-current={on || undefined} onClick={() => goTo(first.part.id)}>
                  <b>{r.state === "text" ? first.part.label : spanOf(r.pages)}</b>
                  {r.state === "text"
                    ? <span lang={korean(first.name)} title={first.name}>{first.name}</span>
                    : <span className="is-none">{state === "ready" ? L("글 없음", "No text") : ""}</span>}
                  {cited > 0 && r.state === "text" && <em title={L(`AI 답변 ${cited}개가 인용`, `Cited in ${cited} AI ${cited === 1 ? "answer" : "answers"}`)}>AI {cited}</em>}
                </button>
                {on && r.state === "text" && first.headings.length > 1 && (
                  <ul>
                    {first.headings.slice(1).map((h, i) => <li key={h.start}><button type="button" lang={korean(h.name)} onClick={() => goTo(first.part.id, i + 1)}>{h.name}</button></li>)}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <ul className="con-library-index">
          {words.map((w) => (
            <li key={w.word}>
              <button type="button" aria-pressed={query.trim() === w.word} onClick={() => look(query.trim() === w.word ? "" : w.word)}>
                <b>{w.word}</b>
                <span>{printed ? pageSpan(w.documentIds.map((id) => pageNumber(parts.find((p) => p.id === id)?.locator) ?? 0).filter(Boolean)) : L(`${w.count}번`, `${w.count}×`)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );

  const [steps, sized] = mode === "original" ? [ZOOMS, zoom] : [SIZES, size];
  const tools = tab === "text" && readable && (
    <div className="con-library-tools">
      {!withContents && parts.length > 1 && !(phone && query.trim()) && (
        <label className="con-library-jump">
          <span className="con-sr">{L(`다른 ${noun}으로 가기`, `Go to a ${noun}`)}</span>
          {pageOptions}
        </label>
      )}
      <label className="con-field con-library-find">
        <FarmIcon name="search" />
        <span className="con-sr">{L("이 자료에서 찾기", "Find in this guide")}</span>
        <input type="search" value={query} maxLength={LONGEST_SEARCH} placeholder={phone ? L("찾기", "Find") : L("이 자료에서 찾기", "Find in this guide")} onChange={(e) => { setTouched(true); setQuery(clipSearch(e.target.value)); setHit(0); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); } }} />
        {query.trim() && <small role="status">{total ? `${hit + 1}/${total}` : L("없음", "None")}</small>}
      </label>
      {query.trim() && total > 1 && (
        <span className="con-library-pair">
          <button type="button" className="con-btn is-icon" aria-label={L("이전 찾은 곳", "Previous match")} onClick={() => step(-1)}><FarmIcon name="up" /></button>
          <button type="button" className="con-btn is-icon" aria-label={L("다음 찾은 곳", "Next match")} onClick={() => step(1)}><FarmIcon name="down" /></button>
        </span>
      )}
      {!(phone && query.trim()) && (
        <span className="con-library-pair" role="group" aria-label={mode === "original" ? L("원본 크기", "Size of the original") : L("글자 크기", "Text size")}>
          <button type="button" className="con-btn is-icon" aria-disabled={sized === steps[0] || undefined} aria-label={L("작게", "Smaller")} onClick={() => resize(-1)}><span aria-hidden="true" className="con-library-letter is-small">{L("가", "A")}</span></button>
          <button type="button" className="con-btn is-icon" aria-disabled={sized === steps[steps.length - 1] || undefined} aria-label={L("크게", "Larger")} onClick={() => resize(1)}><span aria-hidden="true" className="con-library-letter">{L("가", "A")}</span></button>
        </span>
      )}
      {canOriginal && (
        <div className="con-seg" role="group" aria-label={L("보기 방식", "View")}>
          <button type="button" aria-pressed={mode === "original"} onClick={() => choose("original")}>{L("원본", "Original")}</button>
          <button type="button" aria-pressed={mode === "text"} onClick={() => choose("text")}>{L("추출한 글", "Extracted text")}</button>
        </div>
      )}
    </div>
  );

  const sourceName = sourceLink?.file ? L("원문 파일", "Source file") : L("원문 사이트", "Source site");
  const toSource = sourceLink && <a className="con-link" href={sourceLink.href} target="_blank" rel="noreferrer">{L(`${sourceName}에서 보기`, `See the ${sourceName.toLowerCase()}`)}</a>;
  return (
    <article
      ref={box}
      className={`con-library-read ${phone ? "is-phone" : ""}`}
      aria-labelledby={`${base}-title`}
      // Opened at a sentence the reader looked for: it is marked in the colour of what is chosen, not of what the AI did.
      data-looked={start?.find ? "" : undefined}
      style={{ ["--read-size" as string]: `${size}px` }}
      onScrollCapture={follow}
      onPointerDownCapture={() => setTouched(true)}
      onWheelCapture={() => setTouched(true)}
      onKeyDownCapture={() => setTouched(true)}
    >
      <header className="con-library-readhead">
        {lead}
        <div className="con-library-titles">
          <h3 id={`${base}-title`} ref={titleRef} tabIndex={-1} lang={korean(name)}>{name}</h3>
          <p lang={korean(meta)}><b>{kind}</b> {meta}</p>
        </div>
        <div className="con-library-headtools">
          {use}
          {sourceLink && <a className="con-btn" href={sourceLink.href} target="_blank" rel="noreferrer">{sourceName}<FarmIcon name="external" /></a>}
          {tail}
        </div>
        {note && <p className="con-library-what" lang={korean(note)}>{note}</p>}
      </header>
      <div className="con-library-bar">
        <div className="con-library-tabs" role="tablist" aria-label={L("자료 보기", "Views of the guide")} onKeyDown={walkTabs}>
          {tabs.map(([key, label, count]) => (
            <button type="button" key={key} role="tab" id={`${base}-tab-${key}`} aria-selected={tab === key} aria-controls={`${base}-panel`} tabIndex={tab === key ? 0 : -1} onClick={() => { setTouched(true); onTab(key); }}>
              {label}{count !== null && <em>{number(count)}</em>}
            </button>
          ))}
        </div>
        {!phone && tools}
      </div>
      {phone && tools}
      {tab !== "text" && (
        <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${tab}`} className="con-library-panel">
          <div className="con-library-scroll" key={tab}>{tab === "answers" ? answers : about}</div>
        </div>
      )}
      {opened && (
        <div id={tab === "text" ? `${base}-panel` : undefined} role="tabpanel" aria-labelledby={`${base}-tab-text`} hidden={tab !== "text"} className={`con-library-panel ${withContents && state === "ready" && parts.length > 1 ? "has-side" : ""}`}>
          {withContents && state === "ready" && parts.length > 1 && contents}
          <div className="con-library-reading">
            {/* Told above the page, so it stays in sight when the page opens at a cited part. */}
            <div className="con-library-told" role="status">
              {soughtLost && (
                <p className="con-library-note">
                  {L("찾은 문장과 같은 글이 원본에는 없습니다.", "The original does not have the sentence you looked for in the same words.")}{" "}
                  <button type="button" className="con-link" onClick={() => choose("text")}>{L("추출한 글에서 보기", "See it in the extracted text")}</button>
                </p>
              )}
              {unmarked && located && (
                <p className="con-library-note">
                  {!markedCount && likeCount === located.length
                    ? L("요약해 담은 자료라 AI 답변이 인용한 글과 같은 글은 원본에 없습니다. 같은 내용을 담은 문장에 점선을 그었습니다.", "This guide was kept as a summary, so the words AI answers cited are not in the original. The sentences that say the same are underlined with dashes.")
                    : <>
                      {markedCount
                        ? L(`AI 답변이 인용한 ${located.length}곳 가운데 ${markedCount}곳을 원본에서 찾아 색칠했습니다. 나머지는 원본의 글과 다릅니다.`, `${markedCount} of the ${located.length} places AI answers cited were found in the original and tinted. The rest read differently there.`)
                        : L("AI 답변이 인용한 글과 같은 글을 원본에서 찾지 못했습니다. 요약하거나 번역해 담은 자료일 수 있습니다.", "The words AI answers cited were not found in the original. The guide may have been kept as a summary or a translation.")}{" "}
                      {likeCount > 0 && L(`그중 ${likeCount}곳은 같은 내용을 담은 문장에 점선을 그었습니다.`, `For ${likeCount} of them, the sentences that say the same are underlined with dashes.`)}
                    </>}{" "}
                  <button type="button" className="con-link" onClick={() => choose("text")}>{L("추출한 글에서 보기", "See it in the extracted text")}</button>
                </p>
              )}
              {mode === "original" && !!located?.length && !unmarked && (
                <p className="con-library-quiet">
                  {sought && !soughtLost
                    ? L("청록색은 AI 답변이 인용한 부분, 파란색은 찾은 문장입니다.", "Teal marks what AI answers cited, blue the sentence you looked for.")
                    : L("색칠한 곳은 AI 답변이 인용한 부분입니다.", "Tinted parts were cited in AI answers.")}
                </p>
              )}
              {mode === "original" && original?.origin === "local_changed" && <p className="con-library-note">{L("이 원본은 자료를 모은 뒤 다시 받은 파일이라 일부가 다를 수 있습니다.", "This original was downloaded again after the guide was collected, so parts of it may differ.")}</p>}
              {failed !== null && (
                <p className="con-library-note">
                  {state === "ready" ? L("원본을 열지 못해 추출한 글로 보여 줍니다.", "The original could not be opened, so the extracted text is shown.") : L("원본을 열지 못했습니다.", "The original could not be opened.")} {failed}{" "}
                  <button type="button" className="con-link" onClick={() => { setFailed(null); choose("original"); titleRef.current?.focus({ preventScroll: true }); }}>{L("원본 다시 열기", "Open the original again")}</button>
                </p>
              )}
            </div>
            <div
              className={`con-library-scroll con-library-paper ${mode === "original" ? "is-original" : ""}`}
              ref={paper}
              // A page of plain text holds nothing to stop at: the keyboard scrolls it from here (a phone scrolls the whole pane).
              {...(phone ? {} : { tabIndex: 0, role: "group", "aria-label": mode === "original" ? L("원본", "Original") : L("본문", "Text") })}
            >
              {(state === "loading" || (state === "ready" && waiting)) && <p className="con-empty" role="status">{L("자료를 펼치는 중", "Opening the guide")}</p>}
              {mode === "text" && !waiting && (read?.state === "absent" || read?.state === "lost") && (
                <NoText why={read.state === "lost" ? null : absent} excerpts={read.excerpts} parts={parts} printed={printed} countsOf={countsOf} source={toSource} onRetry={() => { setAttempt((n) => n + 1); titleRef.current?.focus({ preventScroll: true }); }} />
              )}
              {state !== "loading" && mode === "original" && original && parts[0] && (
                <Suspense fallback={<p className="con-empty" role="status">{L("원본 보기를 준비하는 중", "Preparing the original")}</p>}>
                  <OriginalViewer
                    farmId={farmId}
                    documentId={start?.documentId ?? parts[0].id}
                    status={original}
                    sourceUrl={sourceLink && !sourceLink.file ? sourceLink.href : null}
                    highlights={highlights}
                    focusPage={pageNumber((parts.find((p) => p.id === current) ?? parts[0]).locator) ?? original.page ?? null}
                    jump={jump}
                    zoom={zoom}
                    query={query}
                    hit={hit}
                    onFound={(count, inQuote) => { setOriginalFound(count); startAt(inQuote); }}
                    onPage={readingPage}
                    onMarked={(located, like) => { setMarked(located); setSimilar(like ?? null); }}
                    onFail={(reason) => { setFailed(reason); setMode("text"); }}
                  />
                </Suspense>
              )}
              {state === "ready" && mode === "text" && !waiting && (
                <div className="con-library-pages">
                  {runs.map((r) => {
                    const p = r.pages[0];
                    if (r.state === "text") {
                      return (
                        <BookPage
                          key={p.part.id}
                          page={p}
                          alone={pages.length === 1}
                          quote={start?.quote && start.documentId === p.part.id ? start.quote : null}
                          found={found[pages.indexOf(p)]}
                          hit={hit}
                          countOf={countOf}
                          answersOf={(id) => citations?.chunks[id]?.answers ?? []}
                          answerKept={answerKept}
                          onOpenAnswer={onOpenAnswer}
                          placeOf={placeOf}
                        />
                      );
                    }
                    return (
                      <div key={p.part.id} id={pageId(p.part.id)} data-doc={p.part.id} className="con-library-gap">
                        <p><b>{gapName(r.state, r.pages.length)}</b> {r.pages.length > 1 || !printed ? spanOf(r.pages) : `(${p.part.label})`}</p>
                        {canOriginal
                          ? <button type="button" className="con-link" onClick={() => choose("original", p.part.id)}>{L("원본에서 보기", "See the original")}</button>
                          : toSource}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * When a guide's own text is not at hand: why, and what is kept of it: the
 * parts saved answers were given, and which of its pages answers cited.
 */
function NoText({ why, excerpts, parts, printed, countsOf, source, onRetry }: {
  /** Why the text is not kept; null when it could not be asked for, and is worth asking for again. */
  why: string | null;
  excerpts: Excerpt[];
  parts: BookPart[];
  printed: boolean;
  countsOf: (documentId: string) => PageCounts | null;
  source: ReactNode;
  onRetry: () => void;
}) {
  const placeOf = (documentId: string) => (parts.length > 1 ? parts.find((p) => p.id === documentId)?.label ?? null : null);
  const cited = parts.flatMap((part) => { const counts = countsOf(part.id); return counts?.cited ? [{ part, counts }] : []; });
  const only = parts.length === 1 ? cited[0]?.counts : null;
  return (
    <div className="con-library-pages">
      <div className="con-library-gap">
        <p role="status"><b>{why ?? L("서버에 연결하지 못해 본문을 받지 못했습니다.", "Could not reach the server to load the text.")}</b></p>
        {why === null ? <button type="button" className="con-btn" onClick={onRetry}>{L("다시 받기", "Try again")}</button> : source}
      </div>
      {excerpts.length > 0 && (
        <section className="con-library-kept" aria-label={L("AI에게 넘긴 부분", "Given to the AI")}>
          {excerpts.map((e) => (
            <GivenPart
              key={`${e.documentId}:${e.text.slice(0, 40)}`}
              head={L("AI에게 넘긴 부분", "Given to the AI")}
              note={placeOf(e.documentId)}
              text={e.text}
              printed={printed}
              level={4}
              asked={{ question: e.question, at: e.askedAt }}
            />
          ))}
        </section>
      )}
      {only ? (
        <p className="con-library-quiet">{L(
          `이 자료를 인용한 AI 답변은 ${number(only.cited)}개입니다.${only.lastCitedAt ? ` 마지막 인용은 ${stamp(only.lastCitedAt)}입니다.` : ""}`,
          `${number(only.cited)} AI ${only.cited === 1 ? "answer" : "answers"} cited this guide.${only.lastCitedAt ? ` The last one was at ${stamp(only.lastCitedAt)}.` : ""}`,
        )}</p>
      ) : cited.length > 0 ? (
        <section className="con-library-kept">
          <h4>{printed ? L("AI 답변이 인용한 쪽", "Pages AI answers cited") : L("AI 답변이 인용한 섹션", "Sections AI answers cited")}</h4>
          <table className="con-table con-library-counted">
            <thead>
              <tr>
                <th scope="col">{printed ? L("쪽", "Page") : L("섹션", "Section")}</th>
                <th scope="col" className="is-num">{L("인용한 답변", "Answers")}</th>
                <th scope="col" className="is-num">{L("마지막 인용", "Last cited")}</th>
              </tr>
            </thead>
            <tbody>
              {cited.map(({ part, counts }) => (
                <tr key={part.id}>
                  <th scope="row">{part.label}</th>
                  <td className="is-num">{number(counts.cited)}</td>
                  <td className="is-num">{counts.lastCitedAt ? shortStamp(counts.lastCitedAt) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : <p className="con-library-quiet">{L("이 자료를 인용한 AI 답변은 아직 없습니다.", "No AI answer has cited this guide yet.")}</p>}
    </div>
  );
}

function BookPage({ page, alone, quote, found, hit, countOf, answersOf, answerKept, onOpenAnswer, placeOf }: {
  page: Page;
  /** The guide has this page only: its number says nothing. */
  alone: boolean;
  quote: string | null;
  found: Hit[];
  hit: number;
  countOf: (chunkId: string) => number;
  answersOf: (chunkId: string) => CitingAnswer[];
  answerKept: (responseId: string) => boolean;
  onOpenAnswer: (asked: AskedPlace) => void;
  placeOf: (asked: AskedPlace) => string | null;
}) {
  const marks: Mark[] = found.map((f) => ({ start: f.start, end: f.end, kind: f.index === hit ? "findnow" : "find" }));
  const quoted = quote ? findSpan(page.text, quote) : null;
  if (quoted) marks.push({ ...quoted, kind: "quote" });
  const body = (from: number, to: number) => typeset(page, marks, { level: alone ? 4 : 5, from, to, numberOf: (at) => found.find((f) => f.start <= at && at < f.end)?.index });
  return (
    <section id={pageId(page.part.id)} data-doc={page.part.id} className="con-library-page" aria-label={page.part.label}>
      {!alone && <h4>{page.part.label}</h4>}
      <div className="con-library-text" lang={korean(page.text)}>
        {page.chunks.map((c) => {
          const count = countOf(c.id);
          return count ? (
            <div key={c.id} className="con-library-chunk is-cited">
              <CitedBy count={count} answers={answersOf(c.id)} answerKept={answerKept} onOpenAnswer={onOpenAnswer} placeOf={placeOf} />
              {body(c.start, c.end)}
            </div>
          ) : <div key={c.id} className="con-library-chunk">{body(c.start, c.end)}</div>;
        })}
      </div>
    </section>
  );
}

/** The head of a passage answers cited: how many did, and the questions they answered, one line each; a line opens its answer while that is kept. */
function CitedBy({ count, answers, answerKept, onOpenAnswer, placeOf }: { count: number; answers: CitingAnswer[]; answerKept: (responseId: string) => boolean; onOpenAnswer: (asked: AskedPlace) => void; placeOf: (asked: AskedPlace) => string | null }) {
  const [open, setOpen] = useState(false);
  const questions = open ? askedQuestions({ answers, chunks: {} }) : [];
  const words = <><b>{L("AI 인용", "AI cited")}</b> {L(`답변 ${count}개`, `${count} ${count === 1 ? "answer" : "answers"}`)}</>;
  if (!answers.length) return <p className="con-library-citedby">{words}</p>;
  return (
    <div className="con-library-citedby">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{words}<FarmIcon name={open ? "up" : "down"} /></button>
      {/* The last few are kept with their questions: said where they are fewer than the count above. */}
      {open && answers.length < count && <p>{L(`최근 ${answers.length}개를 질문별로 모았습니다.`, `The latest ${answers.length} are listed by question.`)}</p>}
      {open && (
        <ul>
          {questions.map((q) => {
            const opens = answerToOpen(q, answerKept), told = opens ?? q.answers[0], times = q.answers.length;
            const line = (
              <>
                <span lang={korean(q.question)}>{q.question}</span>
                <small>{[times > 1 ? L(`${times}번`, `${times}×`) : null, placeOf(askedPlace(told)) ?? L("농장 전체", "Whole farm"), told.asked_at ? shortStamp(told.asked_at) : null].filter(Boolean).join(", ")}</small>
              </>
            );
            return <li key={q.question}>{opens ? <button type="button" onClick={() => onOpenAnswer(askedPlace(opens))}>{line}</button> : <div>{line}</div>}</li>;
          })}
        </ul>
      )}
    </div>
  );
}
