import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { FarmId, KnowledgeDocument } from "../types";
import { evidenceFeedback, originalStatus, sendEvidenceFeedback } from "./assist-api";
import type { KnowledgeDocumentDetail, OriginalStatus } from "./assist-api";
import { bookParts } from "./book-text";
import { whyNot } from "./console/desk-words";
import { useSetAside } from "./console/finder-window";
import { bring, scrollRootOf, useScreen } from "./console/library-dom";
import { korean } from "./console/library-list";
import { plainTitle, plainWords } from "./console/library-model";
import { GivenPart, settingOf, typeset } from "./console/library-page";
import { libraryDocuments, sameGuide, sourceText } from "./console/library-texts";
import { findSpan, isFileUrl, pageNumber, textFragmentUrl } from "./doc-reader";
import type { Mark } from "./doc-reader";
import type { Highlight, Jump } from "./original-types";
import { FarmIcon } from "./FarmIcon";
import { L, term } from "./i18n";
import { replaying } from "./replaying";
import { readableLocator } from "./readable-excerpt";
import "./console/library.css";

const OriginalViewer = lazy(() => import("./OriginalViewer").then((m) => ({ default: m.OriginalViewer })));

/** A place in a guide to show: the excerpt the AI read from one passage, or a sentence the screen quoted. */
export type ReaderPassage = { documentId: string; chunkId?: string | null; text?: string | null; kind: "read" | "quote" };
export type ReaderTarget = {
  passages: ReaderPassage[];
  /** Which passage opens first. */
  start?: number;
  /** The answer these passages were cited in: its passages can be flagged as not fitting the question. */
  responseId?: string | null;
};

/** What is known of the guide, from its own record or from the library's list. */
type About = { id: string; title: string; issuer: string | null; year: number | null; type: string | null; url: string | null; locator: string | null; scope: string; retrieval: string };

/** On these screens the source fills the space of the answer it stands over. */
const FILLS = "(max-width: 899px)";
/** All that stays in use then: everything but the screen and the chat under it. */
const NOT_UNDER = ":not(.fm-world, .con-panel, .con-chat)";
/** Keeps the keyboard and a screen reader out of what the source covers. */
function Cover({ of }: { of: RefObject<HTMLElement | null> }) {
  useSetAside(of, NOT_UNDER);
  return null;
}

/**
 * A guide's text and whether its original can be shown. Each reply is kept with
 * what it was asked for, so nothing of the last guide stands under this one's
 * name, and only what could not be reached is asked for `again`.
 */
function useSource(farmId: FarmId, documentId: string | null) {
  const [tries, setTries] = useState({ text: 0, original: 0 });
  const textKey = `${farmId} ${documentId} ${tries.text}`;
  const originalKey = `${farmId} ${documentId} ${tries.original}`;
  const [text, setText] = useState<{ key: string; state: "ready" | "missing" | "lost"; doc: KnowledgeDocumentDetail | null } | null>(null);
  const [asked, setAsked] = useState<{ key: string; original: OriginalStatus | null; lost: boolean } | null>(null);
  useEffect(() => {
    if (!documentId) return;
    let live = true;
    void sourceText(farmId, documentId).then((found) => {
      if (live) setText(typeof found === "string" ? { key: textKey, state: found, doc: null } : { key: textKey, state: "ready", doc: found });
    });
    return () => { live = false; };
  }, [farmId, documentId, textKey]);
  useEffect(() => {
    if (!documentId) return;
    let live = true;
    originalStatus(farmId, documentId).then(
      (original) => { if (live) setAsked({ key: originalKey, original, lost: false }); },
      (e: { status?: number }) => { if (live) setAsked({ key: originalKey, original: null, lost: !e?.status }); },
    );
    return () => { live = false; };
  }, [farmId, documentId, originalKey]);
  const here = text?.key === textKey ? text : null;
  const known = asked?.key === originalKey ? asked : null;
  return {
    state: here?.state ?? ("loading" as const),
    doc: here?.doc ?? null,
    original: known?.original ?? null,
    /** The original was asked about: until then the extracted text does not flash up before the original replaces it. */
    checked: !!known,
    /** It could not be asked about: the extracted text is shown, and asking again is offered. */
    unchecked: !!known?.lost,
    again: () => setTries((n) => ({ text: n.text + (here?.state === "lost" ? 1 : 0), original: n.original + (known?.lost ? 1 : 0) })),
  };
}

/**
 * The source beside its answer. The part the AI was given is shown inside its
 * document, on a light ground with a word at its head; a quoted sentence is
 * underlined. The passages of one answer are stepped through, the neighbouring
 * pages of the guide are one tap away, and the guide opens as its original file
 * first when there is one. When the document's own text is not at hand, the
 * part the AI was given is still shown and the page says so. It stands left of
 * the chat on a wide screen, so the answer and its source are read together,
 * and fills a phone's screen.
 */
export function DocReader({ farmId, target, onClose, onOpenLibrary, beside = false }: {
  farmId: FarmId;
  target: ReaderTarget;
  onClose?: () => void;
  /** The whole guide in the library's reader, at this page and passage. */
  onOpenLibrary?: (documentId: string, quote?: string | null) => void;
  /** Next to the open chat window. */
  beside?: boolean;
}) {
  const last = target.passages.length - 1;
  // Where the reader stands: at a passage, or turned to a page beside it. Another source tapped starts over at its own first passage.
  const [at, setAt] = useState<{ target: ReaderTarget; index: number; page: string | null } | null>(null);
  const index = at?.target === target ? at.index : Math.max(0, Math.min(target.start ?? 0, last));
  const passage = target.passages[index] ?? null;
  const documentId = (at?.target === target ? at.page : null) ?? passage?.documentId ?? null;
  const { state, doc, original, checked, unchecked, again } = useSource(farmId, documentId);
  // The way of reading chosen is kept from passage to passage; until one is, the original opens first when there is one.
  const [choice, setChoice] = useState<"text" | "original" | null>(null);
  const [failure, setFailure] = useState<{ id: string; why: string } | null>(null);
  const failed = failure?.id === documentId ? failure : null;
  const canOriginal = !!original && (original.available || original.fetchable) && !failed;
  const view = canOriginal && choice !== "text" ? "original" : "text";
  const waiting = !checked && choice !== "text";
  const [jump, setJump] = useState<Jump | null>(null);
  // Which of this document's passages the original holds, in the order of the highlights, and which of the rest are marked as the same content in the source's own words.
  const [marked, setMarked] = useState<{ id: string; located: boolean[]; similar?: boolean[] } | null>(null);
  const [library, setLibrary] = useState<KnowledgeDocument[]>([]);
  const [flagged, setFlagged] = useState<string[]>([]);
  const [flagError, setFlagError] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const fills = useScreen(FILLS);

  // Read once and kept; asked for again with the next source when it could not be reached.
  useEffect(() => { void libraryDocuments(farmId).then(setLibrary); }, [farmId, target]);
  // A reader left open while the connection was down reads again once the browser is back online.
  const lost = state === "lost" || unchecked;
  useEffect(() => {
    if (!lost) return;
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }); // `again` asks for what is lost at the moment
  useEffect(() => {
    if (!target.responseId) return;
    let live = true;
    evidenceFeedback(farmId, target.responseId)
      .then((r) => { if (live) setFlagged(r.feedback.map((f) => `${f.document_id}:${f.chunk_id ?? ""}`)); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [farmId, target.responseId]);
  // Opening moves the keyboard into the reader; closing gives it back to what opened it, unless something else took it.
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const from = document.activeElement;
    if (from && from !== document.body && !rootRef.current?.contains(from)) opener.current = from;
    rootRef.current?.focus();
  }, [target]);
  useEffect(() => () => {
    const back = opener.current;
    requestAnimationFrame(() => {
      if (document.activeElement === document.body && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    });
  }, []);
  // The keyboard can be left nowhere (the button pressed last is gone or spent), or stand on the bar above with
  // nothing open there: Escape still closes the reader then.
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || rootRef.current?.closest("[inert]")) return;
      const on = document.activeElement;
      const nowhere = !on || on === document.body || on.matches(":disabled");
      const onBar = !!on?.closest(".con-bar, .con-tabbar") && !document.querySelector('[aria-modal="true"], [aria-haspopup="dialog"][aria-expanded="true"]');
      if (!nowhere && !onBar) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const entry = library.find((d) => d.id === documentId) ?? null;
  const about: About | null = doc
    ? { id: doc.id, title: doc.title, issuer: doc.issuer, year: doc.published_year, type: doc.document_type, url: doc.source_url, locator: doc.source_locator, scope: doc.scope, retrieval: doc.retrieval_state }
    : entry && { id: entry.id, title: entry.title, issuer: entry.issuer, year: entry.publishedYear, type: entry.documentType, url: entry.sourceUrl, locator: entry.sourceLocator ?? null, scope: entry.scope, retrieval: entry.retrievalState };
  const locator = about?.locator ?? null;
  const url = about?.url && /^https?:/i.test(about.url) ? about.url : null;
  const printed = /pdf/i.test(about?.type ?? "") || isFileUrl(url);

  // The marks on this document: every passage of the target that lives here.
  const marks = useMemo(() => {
    const byChunk = new Map<string, Mark[]>();
    if (!doc) return byChunk;
    for (const p of target.passages) {
      if (p.documentId !== doc.id) continue;
      const chunks = p.chunkId ? doc.chunks.filter((c) => c.id === p.chunkId) : doc.chunks;
      for (const chunk of chunks.length ? chunks : doc.chunks) {
        const span = findSpan(chunk.text, p.text);
        if (p.kind === "read" && p.chunkId === chunk.id) {
          byChunk.set(chunk.id, [...(byChunk.get(chunk.id) ?? []), { start: 0, end: chunk.text.length, kind: "retrieved" }, ...(span ? [{ ...span, kind: "read" as const }] : [])]);
          break;
        }
        if (span) {
          byChunk.set(chunk.id, [...(byChunk.get(chunk.id) ?? []), { ...span, kind: p.kind === "quote" ? "quote" : "read" }]);
          break;
        }
      }
    }
    return byChunk;
  }, [doc, target]);
  // The current passage is brought into view once its document is on screen.
  useEffect(() => {
    if (state !== "ready" || view !== "text" || waiting) return;
    const id = requestAnimationFrame(() => {
      const body = bodyRef.current;
      const here = passage && doc && passage.documentId === doc.id && passage.chunkId ? body?.querySelector<HTMLElement>(`[data-chunk="${CSS.escape(passage.chunkId)}"]`) : null;
      const quote = (here ?? body)?.querySelector<HTMLElement>("mark.is-quote");
      const read = here ?? body?.querySelector<HTMLElement>(".is-cited");
      const given = read?.querySelector<HTMLElement>("mark.is-read") ?? null;
      // The start of the cited part, not its middle: a long excerpt would open cut off at the top. The words at the passage's head stay in view when they are near.
      const near = !given || !read || given.getBoundingClientRect().top - read.getBoundingClientRect().top < (body?.clientHeight ?? 600) * 0.45;
      if (passage?.kind === "quote" && quote) bring(quote, "center");
      else if (read) bring(near ? read : given, "start");
      else scrollRootOf(body?.firstElementChild)?.scrollTo({ top: 0 });
    });
    return () => cancelAnimationFrame(id);
  }, [state, view, waiting, doc, passage]);

  const pages = useMemo(() => (entry ? bookParts(sameGuide(entry, library).map((d) => d.id), library) : []), [entry, library]);
  const pageAt = pages.findIndex((p) => p.id === documentId);
  const prevPage = pageAt > 0 ? pages[pageAt - 1] : null;
  const nextPage = pageAt >= 0 && pageAt < pages.length - 1 ? pages[pageAt + 1] : null;
  // The passage the reader stands at, unless a page beside it is being read.
  const onPage = passage && passage.documentId === documentId ? passage : null;
  const passageText = onPage?.text ?? null;
  const siteLink = url ? textFragmentUrl(url, passageText) : null;
  // The passages of this answer that live in this document, the current one as the one opened at.
  const highlights: Highlight[] = useMemo(() => target.passages
    .filter((p) => p.documentId === documentId && p.text)
    .map((p) => ({ text: p.text!, page: original?.page ?? pageNumber(locator), kind: p === passage ? "quote" as const : "cited" as const })), [documentId, target, passage, original, locator]);
  // Stepping to another passage of the same document turns the original to it.
  useEffect(() => {
    if (view === "original" && onPage) setJump({ page: original?.page ?? pageNumber(locator), text: passageText, nonce: Date.now() });
  }, [passage]); // eslint-disable-line react-hooks/exhaustive-deps
  // The passage opened at could not be found in the original (it holds the other passages, or none).
  const located = marked?.id === documentId ? marked : null;
  const quoteAt = highlights.findIndex((h) => h.kind === "quote");
  const quoteMissing = !!located && quoteAt >= 0 && located.located[quoteAt] === false;
  const quoteLike = quoteMissing && !!located.similar?.[quoteAt];
  const flagKey = onPage ? `${onPage.documentId}:${onPage.chunkId ?? ""}` : "";
  const readText = () => { setChoice("text"); bodyRef.current?.focus({ preventScroll: true }); };

  async function flag() {
    if (!onPage) return;
    setFlagError("");
    try {
      await sendEvidenceFeedback(farmId, { document_id: onPage.documentId, chunk_id: onPage.chunkId ?? null, response_id: target.responseId ?? null });
      setFlagged((f) => [...new Set([...f, flagKey])]);
      rootRef.current?.focus({ preventScroll: true });
    } catch (e) {
      setFlagError(whyNot(e));
    }
  }
  // Another passage or page keeps the way it is being read (the original turns to it). A button at the end of its way keeps the focus and does nothing.
  const step = (by: number) => { setFlagError(""); setAt({ target, index: Math.max(0, Math.min(last, index + by)), page: null }); };
  const turn = (to: string | undefined) => { if (to) { setFlagError(""); setAt({ target, index, page: to }); } };
  const retry = () => { again(); bodyRef.current?.focus({ preventScroll: true }); };

  // A guide's pages can be stored under names of their own: the one opened stays at the head while the pages beside it are read.
  const named = library.find((d) => d.id === passage?.documentId)?.title ?? about?.title;
  const title = named ? plainTitle(named) : L("근거 원문", "Source text");
  const meta = about ? [about.issuer ? plainWords(about.issuer) : null, about.year ? L(`${about.year}년`, String(about.year)) : null, about.type ? plainWords(term(about.type)) : null, locator ? readableLocator(locator) : null].filter(Boolean).join(", ") : "";
  const quotes = passage?.kind === "quote";
  // What the AI was given of this document, for when the document itself is not at hand.
  const given = target.passages.filter((p) => p.documentId === documentId && p.text?.trim());
  return (
    <>
      <section
        ref={rootRef}
        className={`con-library-source ${beside ? "is-beside" : ""}`}
        role="dialog"
        aria-label={L("근거 원문", "Source text")}
        tabIndex={-1}
        onKeyDown={(e) => { if (e.key === "Escape" && onClose) { e.stopPropagation(); onClose(); } }}
      >
        <header role="presentation" className="con-library-sourcehead">
          <div>
            <h2 lang={korean(title)}>{title}</h2>
            {about && (
              <p>
                <span lang={korean(meta)}>{meta}</span>
                {about.scope === "private" && <span className="con-tag is-info">{L("농장 전용", "Farm only")}</span>}
                {about.retrieval === "needs_review" && <span className="con-tag is-warn">{L("검토 대기", "To check")}</span>}
                {about.retrieval === "paused" && <span className="con-tag">{L("답변에 안 씀", "Not used in answers")}</span>}
              </p>
            )}
          </div>
          {onClose && <button type="button" className="con-btn is-icon" aria-label={L("원문 닫기", "Close source")} onClick={onClose}><FarmIcon name="close" /></button>}
        </header>
        {(last > 0 || canOriginal || pages.length > 1) && (
          <div className="con-library-sourcebar">
            {last > 0 && (
              <div className="con-library-step" role="group" aria-label={quotes ? L("인용한 문장", "Quoted sentences") : L("AI가 찾은 부분", "Passages the AI found")}>
                <button type="button" className="con-btn is-icon con-library-prev" aria-label={quotes ? L("이전 문장", "Previous sentence") : L("이전 부분", "Previous passage")} aria-disabled={index === 0 || undefined} onClick={() => step(-1)}><FarmIcon name="chevron" /></button>
                <span aria-live="polite"><span className="con-library-stepword">{quotes ? L("인용한 문장", "Sentence") : L("찾은 부분", "Passage")}</span> {L(`${index + 1}/${last + 1}`, `${index + 1} of ${last + 1}`)}</span>
                <button type="button" className="con-btn is-icon" aria-label={quotes ? L("다음 문장", "Next sentence") : L("다음 부분", "Next passage")} aria-disabled={index === last || undefined} onClick={() => step(1)}><FarmIcon name="chevron" /></button>
              </div>
            )}
            {canOriginal && (
              <div className="con-seg" role="group" aria-label={L("보기 방식", "View")}>
                <button type="button" aria-pressed={view === "original"} onClick={() => setChoice("original")}>{L("원본", "Original")}</button>
                <button type="button" aria-pressed={view === "text"} onClick={() => setChoice("text")}>{L("추출한 글", "Extracted text")}</button>
              </div>
            )}
            {pages.length > 1 && (
              <div className="con-library-turn" role="group" aria-label={L("이 자료의 앞뒤", "Before and after in this guide")}>
                <button type="button" className="con-btn con-library-prev" aria-disabled={!prevPage || undefined} onClick={() => turn(prevPage?.id)}>
                  <FarmIcon name="chevron" />{prevPage?.label ?? L("이전", "Previous")}
                </button>
                <button type="button" className="con-btn" aria-disabled={!nextPage || undefined} onClick={() => turn(nextPage?.id)}>
                  {nextPage?.label ?? L("다음", "Next")}<FarmIcon name="chevron" />
                </button>
              </div>
            )}
          </div>
        )}
        {/* Told above the page, so it stays in sight when the page opens at the cited part. */}
        <div className="con-library-told" role="status">
          {unchecked && state === "ready" && (
            <p className="con-library-note">
              {L("원본이 있는지 확인하지 못해 추출한 글로 보여 줍니다.", "Could not check for the original, so the extracted text is shown.")}{" "}
              <button type="button" className="con-link" onClick={retry}>{L("원본 다시 확인", "Check for the original again")}</button>
            </p>
          )}
          {failed && (
            <p className="con-library-note">
              {state === "ready" ? L("원본을 열지 못해 추출한 글로 보여 줍니다.", "The original could not be opened, so the extracted text is shown.") : L("원본을 열지 못했습니다.", "The original could not be opened.")} {failed.why}{" "}
              <button type="button" className="con-link" onClick={() => { setFailure(null); bodyRef.current?.focus({ preventScroll: true }); }}>{L("원본 다시 열기", "Open the original again")}</button>
            </p>
          )}
          {view === "original" && original?.origin === "local_changed" && (
            <p className="con-library-note">{L("이 원본은 자료를 모은 뒤 다시 받은 파일이라 일부가 다를 수 있습니다.", "This original was downloaded again after the guide was collected, so parts of it may differ.")}</p>
          )}
          {view === "original" && quoteMissing && (
            <p className="con-library-note">
              {quoteLike
                ? L("요약해 담은 자료라 같은 글은 원본에 없습니다. 같은 내용을 담은 문장에 점선을 그었습니다.", "This guide was kept as a summary, so the same words are not in the original. The sentences that say the same are underlined with dashes.")
                : L("같은 글을 원본에서 찾지 못했습니다. 요약하거나 번역해 담은 자료일 수 있습니다.", "The same words were not found in the original. The guide may have been kept as a summary or a translation.")}{" "}
              <button type="button" className="con-link" onClick={readText}>{L("추출한 글에서 보기", "See it in the extracted text")}</button>
            </p>
          )}
          {view === "original" && located?.located.some(Boolean) && <p className="con-library-quiet">{given.some((p) => p.kind === "read") ? L("색칠한 곳은 AI에게 넘긴 부분입니다.", "Tinted parts were given to the AI.") : L("색칠한 곳은 인용한 문장입니다.", "The tinted sentence was quoted.")}</p>}
        </div>
        <div
          className={`con-library-sourcebody ${view === "original" ? "is-original" : ""}`}
          ref={bodyRef}
          // The keyboard scrolls the source from here, also when it holds no button to stop at.
          tabIndex={0}
          role="group"
          aria-label={view === "original" ? L("원본", "Original") : L("원문", "Source text")}
        >
          {(state === "loading" || (state === "ready" && waiting)) && <p className="con-empty" role="status">{L("원문을 불러오는 중", "Loading the source")}</p>}
          {(state === "missing" || state === "lost") && view === "text" && (
            <>
              <div className="con-library-absent">
                <p role="status">{state === "lost" ? L("서버에 연결하지 못해 원문을 받지 못했습니다.", "Could not reach the server to load the source.")
                  : replaying() ? L("원문은 이 기록에 없습니다.", "The source text is not in this record.")
                    : L("원문을 찾지 못했습니다. 지워졌거나 이 농장에서 볼 수 없는 자료입니다.", "The source was not found. The guide was removed or is not visible on this farm.")}</p>
                {state === "lost" && <button type="button" className="con-btn" onClick={retry}>{L("다시 받기", "Try again")}</button>}
              </div>
              {given.map((p) => <GivenPart key={`${p.chunkId ?? ""}:${p.text!.slice(0, 24)}`} head={p.kind === "read" ? L("AI에게 넘긴 부분", "Given to the AI") : L("인용한 문장", "Quoted sentence")} text={p.text!} printed={printed} level={3} />)}
            </>
          )}
          {state === "ready" && doc && view === "text" && !waiting && (
            doc.chunks.length ? doc.chunks.map((chunk) => <SourceChunk key={chunk.id} id={chunk.id} text={chunk.text} marks={marks.get(chunk.id) ?? []} printed={printed} />)
              : <p className="con-empty">{L("이 자료에서 추출한 글이 없습니다.", "No text was extracted from this document.")}</p>
          )}
          {about && view === "original" && original && (
            <Suspense fallback={<p className="con-empty" role="status">{L("원본 보기를 준비하는 중", "Preparing the original")}</p>}>
              <OriginalViewer
                farmId={farmId}
                documentId={about.id}
                status={original}
                sourceUrl={url && !isFileUrl(url) ? url : null}
                highlights={highlights}
                focusPage={original.page ?? pageNumber(locator)}
                jump={jump}
                onMarked={(found, similar) => setMarked({ id: about.id, located: found, similar })}
                onFail={(why) => setFailure({ id: about.id, why })}
              />
            </Suspense>
          )}
        </div>
        <footer className="con-library-sourcefoot">
          {onOpenLibrary && about && <button type="button" className="con-btn" onClick={() => onOpenLibrary(about.id, passageText)}><FarmIcon name="book" />{L("자료 전체 읽기", "Read the whole guide")}</button>}
          {siteLink && (
            <a className="con-btn" href={siteLink} target="_blank" rel="noreferrer">
              {isFileUrl(url) ? L("원문 파일", "Source file") : passageText ? L("원문 사이트에서 이 부분 보기", "Open at the source") : L("원문 사이트", "Source site")}
              <FarmIcon name="external" />
            </a>
          )}
          {target.responseId && onPage && (flagged.includes(flagKey)
            ? <span className="con-library-flagged" role="status"><FarmIcon name="check" />{L("질문과 관계없다고 기록함", "Recorded as not fitting")}</span>
            : <button type="button" className="con-btn con-library-flag" onClick={() => void flag()} title={L("AI가 자료를 잘 찾는지 살피는 데만 씁니다. 답변과 자료는 바뀌지 않습니다.", "Used only to check how well the AI finds its sources. The answer and the guide do not change.")}><FarmIcon name="flag" />{L("질문과 관계없음", "Does not fit the question")}</button>)}
          {flagError && <p role="alert">{flagError}</p>}
        </footer>
      </section>
      {/* After the source, so it stands before it is told what lies under it. */}
      {fills && <Cover of={rootRef} />}
    </>
  );
}

/** A stored passage of the document. One the AI found has a word at its head; when only a part of it was given to the AI, that part is marked in it. */
function SourceChunk({ id, text, marks, printed }: { id: string; text: string; marks: Mark[]; printed: boolean }) {
  const given = marks.find((m) => m.kind === "read");
  const cited = marks.some((m) => m.kind === "retrieved" || m.kind === "read");
  const quoted = marks.some((m) => m.kind === "quote");
  const whole = !given || given.end - given.start >= text.length * 0.9;
  const shown = marks.filter((m) => m.kind !== "retrieved" && !(m.kind === "read" && whole));
  return (
    <div className={`con-library-text con-library-chunk ${cited ? "is-cited" : ""}`} data-chunk={id} lang={korean(text)}>
      {(cited || quoted) && (
        <p className="con-library-citedby">
          {cited && <b>{whole ? L("AI에게 넘긴 부분", "Given to the AI") : L("AI가 찾은 부분", "Found by the AI")}</b>}{" "}
          {cited && !whole && L("진한 곳을 AI에게 넘겼습니다.", "The darker part was given to it.")}{" "}
          {quoted && L("밑줄 친 문장을 인용했습니다.", "The underlined sentence was quoted.")}
        </p>
      )}
      {typeset(settingOf(text, printed), shown, { level: 3 })}
    </div>
  );
}
