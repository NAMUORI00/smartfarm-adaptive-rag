import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { deleteKnowledge, getKnowledge, updateKnowledgeRetrievalState } from "../api";
import type { KnowledgeUploadResult } from "../api";
import type { FarmId, KnowledgeDocument } from "../types";
import { documentCitations, forgetKnowledgeDocuments, libraryStats, searchPassages } from "./assist-api";
import type { LibraryStats, PassageCitations } from "./assist-api";
import { BookReader, readingHistory } from "./BookReader";
import type { AskedPlace, BookStart } from "./BookReader";
import { bookParts, clipSearch, LONGEST_SEARCH } from "./book-text";
import type { ReadingMark } from "./book-text";
import { whyNot } from "./console/desk-words";
import { useLibraryAddress } from "./console/library-address";
import { useScreen, useWidth } from "./console/library-dom";
import { GuideTable, korean } from "./console/library-list";
import { answersSearch, describedBy, keptWord, KINDS, kindKey, kindWord, lookAlikes, partsWord, plainTitle, plainWords, sentencesWith, shelves, sortGuides, SORTS, unreadyNote } from "./console/library-model";
import type { GuideSort, LibraryAddress } from "./console/library-model";
import { settingOf } from "./console/library-page";
import { FoundPane, GuideAbout, GuideAnswers, UploadPane, UseInAnswers } from "./console/library-panes";
import type { FoundLine, FoundState, GuideChange } from "./console/library-panes";
import { absentWords, forgetLibraryDocuments, textAtHand } from "./console/library-texts";
import { isFileUrl } from "./doc-reader";
import { FarmIcon } from "./FarmIcon";
import { count as number } from "./formats";
import { josa, L, term } from "./i18n";
import { entryOf, entryStats, filterLibrary, libraryBooks, libraryCounts, libraryEntries } from "./library-entries";
import type { EntryStats, LibraryEntry, LibraryFilter } from "./library-entries";
import "./console/library.css";

/** From this width on, the list and the guide stand side by side. */
const TWO_COLUMNS = 1080;
const PHONE = "(max-width: 599px), (max-height: 559px)";
/** Letters a search in the guides' text starts from. */
const ENOUGH = 2;
/** Found sentences listed at once. */
const LISTED = 100;
const NOTHING: FoundState = { state: "ready", lines: [], total: 0, scope: "all" };
const printedGuide = (e: LibraryEntry) => /pdf/i.test(e.type ?? "") || isFileUrl(e.url);
const guideMeta = (e: LibraryEntry, chars: number) => [
  e.issuer ? plainWords(e.issuer) : null,
  e.year ? L(`${e.year}년`, String(e.year)) : null,
  e.type ? plainWords(term(e.type)) : null,
  keptWord(e, chars),
].filter(Boolean).join(", ");

/** `linked`: opened by its address, not by a press, so the keyboard is not moved to it. */
type Open = { entryId: string; start: BookStart | null; quiet: boolean; linked?: boolean; turn: number };
/** Opened from another screen: a page of a guide, and a sentence on it. */
export type LibraryFocus = { documentId: string; quote?: string | null };

/**
 * 자료실, laid out like a catalogue beside a reading desk. The list on the left
 * names every guide with its kind, issuer, year, length and how many answers
 * cited it, and is sorted by its column heads; the guide open on the right has
 * its contents, its text, the answers that cited it and what it is. Searching
 * finds guides by name and sentences in their text. A narrow screen shows the
 * list first and the guide in its place. What is open, looked for and sorted by
 * is kept in the address.
 */
export function Library({ farmId, focus, metricKeys, metricLabel, onOpenReading, answerKept = () => true, onOpenAnswer, placeOf }: {
  farmId: FarmId;
  /** A page to open, when another screen pointed here. */
  focus?: LibraryFocus | null;
  metricKeys: string[];
  metricLabel: (key: string) => string;
  onOpenReading: (metricKey: string) => void;
  /** Whether an answer that cited a guide is still in the conversation: one that is not says so instead of leading nowhere. */
  answerKept?: (responseId: string) => boolean;
  onOpenAnswer: (asked: AskedPlace) => void;
  /** Where an answer was asked about (a bed or a zone). */
  placeOf: (asked: AskedPlace) => string | null;
}) {
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [stats, setStats] = useState<LibraryStats | null>(null);
  // The guides are put on their shelves once their counts are here, or are not coming.
  const [settled, setSettled] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [aside, setAside] = useState(false);
  const [citations, setCitations] = useState<PassageCitations | null>(null);
  const [citationsLost, setCitationsLost] = useState(false);
  const [citationsAsked, setCitationsAsked] = useState(0);
  const [history, setHistory] = useState<ReadingMark[]>(() => readingHistory(farmId));
  const [busy, setBusy] = useState<string | null>(null);
  const [change, setChange] = useState<GuideChange | null>(null);
  const [message, setMessage] = useState("");
  const [found, setFound] = useState<FoundState & { query: string }>({ ...NOTHING, query: "" });
  const [root, width] = useWidth<HTMLElement>();
  const phone = useScreen(PHONE);
  const two = width >= TWO_COLUMNS;
  const turn = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const deskPane = useRef<HTMLDivElement>(null);
  // Where the keyboard stood before a step, for the way back: a found sentence, or the button that adds a guide.
  const lastFound = useRef<string | null>(null);
  const formClosed = useRef(false);
  // Where it goes on when a press turned its own button off or away with the screen.
  const goOn = useRef("");

  const [at, go, leave] = useLibraryAddress(comeBack);

  /** The guides as the farm keeps them now; null when they could not be asked for, and a list already here then stays as it was. */
  async function load(): Promise<KnowledgeDocument[] | null> {
    const { data, state: reached } = await getKnowledge(farmId);
    const got = reached === "connected" ? data : null;
    if (got) setDocs(got);
    setState((was) => (got || was === "ready" ? "ready" : "error"));
    return got;
  }
  const refreshCounts = () => libraryStats(farmId).then(setStats).catch(() => undefined).finally(() => setSettled(true));
  useEffect(() => {
    void load();
    void refreshCounts();
    // A slow count does not hold the list back for long.
    const id = window.setTimeout(() => setSettled(true), 2500);
    return () => window.clearTimeout(id);
  }, [farmId]); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = useMemo(() => libraryBooks(libraryEntries(docs, farmId)), [docs, farmId]);
  const alike = useMemo(() => lookAlikes(entries), [entries]);
  const statsOf = useMemo(() => {
    const cache = new Map<string, EntryStats>();
    return (e: LibraryEntry) => {
      if (!cache.has(e.id)) cache.set(e.id, entryStats(e, stats?.documents));
      return cache.get(e.id)!;
    };
  }, [stats]);
  const openEntry = open ? entries.find((e) => e.id === open.entryId) ?? null : null;
  const openParts = useMemo(() => (openEntry ? bookParts(openEntry.documentIds, docs) : []), [openEntry, docs]);
  const query = at.find.trim();
  const pane = at.show === "found" && query.length < ENOUGH ? "guide" : at.show;
  const filtered = at.kind !== "all" || at.use !== "all" || query !== "";
  const listed = useMemo(() => sortGuides(
    filterLibrary(entries, { state: at.use, scope: "all", query: at.find }).filter((e) => at.kind === "all" || kindKey(e.evidenceClass) === at.kind),
    at.sort, at.reversed, statsOf,
  ), [entries, at.use, at.find, at.kind, at.sort, at.reversed, statsOf]);
  const onShelves = useMemo(() => (stats ? shelves(listed, statsOf) : listed.length ? [{ key: "growing" as const, guides: listed }] : []), [stats, listed, statsOf]);

  // ---------------------------------------------------------------- opening
  function read(e: LibraryEntry, start: BookStart | null = null, step = true, as: Pick<LibraryAddress, "tab" | "show"> = { tab: "text", show: "guide" }) {
    turn.current += 1;
    setOpen({ entryId: e.id, start, quiet: false, linked: !step && !focus, turn: turn.current });
    setChange(null);
    setMessage("");
    go({ guide: start?.documentId ?? bookParts(e.documentIds, docs)[0]?.id ?? e.documentIds[0], tab: as.tab, show: as.show }, step);
  }
  function readDocument(documentId: string, quote: string | null, as?: Pick<LibraryAddress, "tab" | "show">) {
    const e = entryOf(entries, documentId);
    if (e) read(e, { documentId, quote }, false, as);
    else { go({ guide: null }); setMessage(L("찾는 자료가 자료실에 없습니다.", "That guide is not in the library.")); }
  }
  /** The browser went back or forward: the desk is laid out as that address says. */
  function comeBack(then: LibraryAddress) {
    setChange(null);
    const e = entryOf(entries, then.guide);
    if (e) {
      turn.current += 1;
      setOpen({ entryId: e.id, start: { documentId: then.guide }, quiet: false, turn: turn.current });
    } else setOpen(null);
    if (formClosed.current) {
      formClosed.current = false;
      requestAnimationFrame(() => addButton.current?.focus());
    } else if (then.show === "found") {
      const key = lastFound.current;
      requestAnimationFrame(() => { if (key) deskPane.current?.querySelector<HTMLElement>(`[data-found="${CSS.escape(key)}"]`)?.focus(); });
    } else if (!e && !two) returnTo(open?.entryId ?? null);
  }
  /** Back at the list on a narrow screen, on the line the guide was opened from. */
  function returnTo(entryId: string | null) {
    requestAnimationFrame(() => {
      const row = entryId ? list.current?.querySelector<HTMLElement>(`[data-guide="${CSS.escape(entryId)}"]`) : null;
      row?.focus();
    });
  }
  function toList() {
    if (two) { setAside(false); return; }
    const id = pane === "guide" ? open?.entryId ?? null : null;
    // Leaving a list of sentences or a form shows the list; the guide opened before stays closed too.
    setOpen(null);
    setChange(null);
    setHistory(readingHistory(farmId));
    go({ guide: null, tab: "text", show: "guide" }, true);
    returnTo(id);
  }
  // Another screen pointed here, or the address names a guide: it opens once the list has arrived.
  const ready = state === "ready" && entries.length > 0;
  useEffect(() => {
    if (!ready) return;
    if (focus) readDocument(focus.documentId, focus.quote ?? null);
    else if (at.guide && !open) readDocument(at.guide, null, at);
  }, [ready, focus]); // eslint-disable-line react-hooks/exhaustive-deps
  // Side by side, the right half is never empty: the guide read last, or the first of the list, lies open there.
  useEffect(() => {
    if (!two || !ready || !settled || open || at.guide || focus) return;
    const last = history.flatMap((h) => { const e = entries.find((x) => x.id === h.entryId); return e ? [{ h, e }] : []; })[0];
    const e = last?.e ?? onShelves[0]?.guides[0];
    if (!e) return;
    turn.current += 1;
    setOpen({ entryId: e.id, start: last ? { documentId: last.h.documentId } : null, quiet: true, turn: turn.current });
  }, [two, ready, settled, open, at.guide]); // eslint-disable-line react-hooks/exhaustive-deps
  // The guide that lay open is not in the library any more: the desk is cleared for another.
  useEffect(() => {
    if (!ready || !open || openEntry) return;
    setOpen(null);
    go({ guide: null, tab: "text" });
  }, [ready, open, openEntry]); // eslint-disable-line react-hooks/exhaustive-deps
  // Side by side, an address that carries a search and no guide shows what was found.
  useEffect(() => {
    if (two && query.length >= ENOUGH && !at.guide && !focus && at.show === "guide") go({ show: "found" });
  }, [two]); // eslint-disable-line react-hooks/exhaustive-deps

  // Where answers cited the open guide, passage by passage.
  useEffect(() => {
    setCitations(null);
    setCitationsLost(false);
    if (!openEntry) return;
    let live = true;
    documentCitations(farmId, openEntry.documentIds).then((c) => { if (live) setCitations(c); }).catch(() => { if (live) setCitationsLost(true); });
    return () => { live = false; };
  }, [farmId, openEntry?.id, citationsAsked]); // eslint-disable-line react-hooks/exhaustive-deps

  function askCitationsAgain() {
    setCitationsAsked((n) => n + 1);
    // The button pressed goes away with the message: the keyboard waits on the tab the answers come under.
    deskPane.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }

  /** A press put another sheet on the desk (what was found, the form that adds a guide): the keyboard goes on from its title. */
  function show(sheet: "found" | "add") {
    setMessage("");
    go({ show: sheet }, true);
    requestAnimationFrame(() => deskPane.current?.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true }));
  }

  // ---------------------------------------------------------------- looking for words
  function look(typed: string) {
    const find = clipSearch(typed);
    const enough = find.trim().length >= ENOUGH;
    // The guide that made room for the search lies open again at the page it was left at.
    if (pane === "found" && !enough && open) {
      turn.current += 1;
      setOpen({ ...open, start: at.guide ? { documentId: at.guide } : open.start, turn: turn.current });
    }
    // A form being filled in stays; the line above the list leads to what was found.
    go({ find, show: pane === "add" ? "add" : enough && two ? "found" : "guide" });
  }
  function closeForm() {
    formClosed.current = true;
    leave({ show: "guide" });
    // Closed without a step back, nothing comes to take the keyboard to the button.
    requestAnimationFrame(() => { if (addButton.current && document.activeElement === document.body) { formClosed.current = false; addButton.current.focus(); } });
  }
  // The guides' own sentences that carry every searched word, a moment after typing stops (and once it is known which guides answers cite).
  useEffect(() => {
    if (query.length < ENOUGH || !ready || !settled) { setFound({ ...NOTHING, query: "" }); return; }
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      setFound({ ...NOTHING, state: "loading", query });
      void findSentences(query, ctrl.signal).then((f) => { if (!ctrl.signal.aborted) setFound({ ...f, query }); });
    }, 400);
    return () => { window.clearTimeout(id); ctrl.abort(); };
  }, [farmId, query, ready, settled]); // eslint-disable-line react-hooks/exhaustive-deps
  async function findSentences(words: string, signal: AbortSignal): Promise<FoundState> {
    const reply = await searchPassages(farmId, words, signal).catch(() => null);
    // A reply about other words says nothing about these, so it is not shown as "none found".
    if (reply && answersSearch(words, reply)) {
      const lines = reply.passages.flatMap((p): FoundLine[] => {
        const entry = entryOf(entries, p.document_id);
        return entry ? [{ key: `${p.chunk_id}:${p.sentence}`, entry, documentId: p.document_id, quote: p.sentence, sentence: p.sentence, place: p.location }] : [];
      });
      return { state: "ready", lines: lines.slice(0, LISTED), total: lines.length + Math.max(0, (reply.count ?? 0) - reply.passages.length), scope: "all" };
    }
    // The text of the guides answers cite most is looked through here instead, and the screen says so.
    const guides: string[] = [];
    const lines: FoundLine[] = [];
    for (const entry of sortGuides(entries, "suggested", false, statsOf).filter((e) => !stats || statsOf(e).cited > 0).slice(0, 6)) {
      const parts = bookParts(entry.documentIds, docs);
      const texts = await textAtHand(farmId, parts.map((p) => p.id));
      if (signal.aborted) break;
      if (!texts.length) continue;
      const name = `'${plainTitle(entry.title)}'`;
      guides.push(texts.length < entry.parts ? L(`${name} ${partsWord(entry, entry.parts)} 가운데 ${texts.length}${entry.pages ? "쪽" : "개"}`, `${name} (${texts.length} of ${partsWord(entry, entry.parts)})`) : name);
      const printed = printedGuide(entry);
      for (const s of sentencesWith(texts.map((t) => ({ id: t.id, ...settingOf(t.text, printed) })), words)) {
        lines.push({ key: `${s.documentId}:${s.at}`, entry, documentId: s.documentId, quote: s.quote, sentence: s.sentence, place: parts.find((p) => p.id === s.documentId)?.label ?? null });
      }
    }
    return { state: "ready", lines: lines.slice(0, LISTED), total: lines.length, scope: { guides } };
  }

  // ---------------------------------------------------------------- changing a guide
  useEffect(() => {
    if (busy || !goOn.current) return;
    const next = goOn.current;
    goOn.current = "";
    if (document.activeElement === document.body) root.current?.querySelector<HTMLElement>(next)?.focus({ preventScroll: true });
  }, [busy, open, state, filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  function ask(next: GuideChange) {
    // Removing always asks; using or not using applies at once.
    if (next.kind === "remove") setChange(next);
    else void apply(next);
  }
  async function apply({ kind, entry }: GuideChange) {
    setChange(null);
    setBusy(entry.id);
    setMessage("");
    goOn.current = kind === "remove" ? ".con-library-danger-line" : '.con-library-headtools :is([role="switch"], .fm-primary)';
    const name = plainTitle(entry.title), it = `'${name}'${josa(name, "을", "를")}`;
    const wanted = kind === "use" ? "active" : "paused";
    const mine = (d: KnowledgeDocument) => entry.documentIds.includes(d.id);
    const tell = () => setMessage(kind === "remove" ? L(`${it} 자료실에서 지웠습니다.`, `Removed '${name}' from the library.`)
      : kind === "use" ? L(`${it} 답변에 씁니다.`, `Answers now use '${name}'.`)
        : L(`${it} 답변에 쓰지 않습니다.`, `Answers no longer use '${name}'.`));
    let refused: unknown = null;
    try {
      if (kind === "remove") {
        for (const id of entry.documentIds) await deleteKnowledge(farmId, id);
        setDocs((all) => all.filter((d) => !mine(d)));
      } else {
        for (const group of entry.groupIds) {
          const updated = await updateKnowledgeRetrievalState(farmId, group, wanted);
          setDocs((all) => all.map((d) => updated.find((u) => u.id === d.id) ?? d));
        }
      }
      tell();
    } catch (e) {
      refused = e;
    }
    forgetKnowledgeDocuments();
    forgetLibraryDocuments();
    const fresh = await load();
    void refreshCounts();
    // Some of its parts may have changed, or all of it with the reply lost on the way: the list tells.
    const done = !refused || (!!fresh && (kind === "remove" ? !fresh.some(mine) : fresh.filter(mine).every((d) => d.retrievalState === wanted)));
    if (!done) setMessage(whyNot(refused));
    else if (refused) tell();
    if (done && kind === "remove") goOn.current = "#con-library-title";
    // The last guide that waited is in use: a list of guides that wait has nothing more to show.
    if (done && kind === "use" && at.use === "needs_review" && fresh && !fresh.some((d) => d.retrievalState === "needs_review")) go({ use: "all" });
    setBusy(null);
  }
  /** The farm's own document was taken in: it lies open to be checked, on the list of guides that wait. A file the library had already opens as it stands. */
  async function added(typed: string, { document: doc, job }: KnowledgeUploadResult) {
    forgetKnowledgeDocuments();
    forgetLibraryDocuments();
    const fresh = (await load()) ?? (doc ? [...docs.filter((d) => d.id !== doc.id), doc] : docs);
    setDocs(fresh);
    void refreshCounts();
    const e = libraryBooks(libraryEntries(fresh, farmId)).find((x) => (doc ? x.documentIds.includes(doc.id) : x.state === "needs_review" && x.title === typed));
    const waits = !e || e.state === "needs_review";
    go({ use: waits ? "needs_review" : "all", kind: "all", find: "", show: "guide" });
    goOn.current = e ? ".con-library-pane h3" : "#con-library-title";
    if (e) read(e, { documentId: doc?.id ?? e.documentIds[0] });
    const title = e ? plainTitle(e.title) : typed, name = `'${title}'${josa(title, "을", "를")}`;
    const done = job?.resultKind === "reused" ? L(`같은 파일이 이미 있어 ${name} 열었습니다.`, `The library already had this file, so '${title}' is open.`)
      : job?.resultKind === "updated" ? L(`${name} 새 파일로 바꿨습니다.`, `'${title}' was replaced with the new file.`)
        : L(`${name} 올렸습니다.`, `Uploaded '${title}'.`);
    setMessage(waits ? L(`${done} 내용을 확인한 뒤 '답변에 사용'을 누르면 AI 답변에 쓰입니다.`, `${done} Check it, then choose 'Use in answers' for the AI to use it.`) : done);
  }

  // ---------------------------------------------------------------- the catalogue
  const counts = libraryCounts(entries);
  const kinds = [...KINDS, "other"].map((key) => ({ key, n: entries.filter((e) => kindKey(e.evidenceClass) === key).length })).filter((k) => k.n);
  const uses: [LibraryFilter["state"], string, number][] = [
    ["all", L("답변 사용 전체", "Any use"), counts.all],
    ["active", L("답변에 사용", "Used in answers"), counts.active],
    ["needs_review", L("검토 대기", "To check"), counts.needs_review],
    ["paused", L("답변에 안 씀", "Not used"), counts.paused],
  ];
  function sortBy(sort: GuideSort) {
    if (at.sort !== sort) go({ sort, reversed: false });
    else if (!at.reversed) go({ reversed: true });
    else go({ sort: "suggested", reversed: false });
  }
  const reading = history.flatMap((h) => { const e = entries.find((x) => x.id === h.entryId); return e ? [{ h, e }] : []; });
  const listWidth = two ? Math.min(960, Math.max(500, Math.round(width * 0.4))) : width;
  const layout = listWidth < 480 ? "phone" : listWidth < 680 ? "plain" : "wide";
  // A search, or a list where nothing speaks of growing, opens the second shelf by itself.
  const thinOpen = at.thin || filtered;
  // With no guide to list, the whole desk says so (the form that adds one keeps its place beside the list).
  const bare = pane !== "add" && !entries.length && state !== "loading";
  const inside = !bare && (pane !== "guide" || (!!open && !open.quiet));
  const showList = two ? bare || !aside : !inside;
  const showPane = !bare && (two || inside);
  const catalogue = (
    <div className="con-library-list" ref={list} hidden={!showList}>
      {!bare && <div className="con-library-finder">
        <label className="con-field con-library-search">
          <FarmIcon name="search" />
          <span className="con-sr">{L("자료 찾기", "Find a guide")}</span>
          <input type="search" value={at.find} maxLength={LONGEST_SEARCH} onChange={(e) => look(e.target.value)} placeholder={L("제목이나 본문의 낱말", "Words in a title or the text")} />
        </label>
        <div className="con-library-filters">
          <label>
            <span className="con-sr">{L("종류", "Kind")}</span>
            <select value={at.kind} onChange={(e) => go({ kind: e.target.value })}>
              <option value="all">{entries.length ? L(`모든 종류 ${number(entries.length)}`, `All kinds ${number(entries.length)}`) : L("모든 종류", "All kinds")}</option>
              {kinds.map((k) => <option key={k.key} value={k.key}>{`${kindWord(k.key)} ${number(k.n)}`}</option>)}
            </select>
          </label>
          <label>
            <span className="con-sr">{L("답변 사용", "Use in answers")}</span>
            <select value={at.use} onChange={(e) => go({ use: e.target.value as LibraryFilter["state"] })}>
              {uses.map(([key, label, n]) => <option key={key} value={key}>{key === "all" || !entries.length ? label : `${label} ${number(n)}`}</option>)}
            </select>
          </label>
          <label>
            <span className="con-sr">{L("정렬", "Sort")}</span>
            <select value={at.sort} onChange={(e) => go({ sort: e.target.value as GuideSort, reversed: false })}>
              {SORTS.map((key) => <option key={key} value={key}>{sortName(key, key === at.sort && at.reversed)}</option>)}
            </select>
          </label>
        </div>
      </div>}
      {filtered && !bare && (
        <div className="con-library-matches">
          <span role="status">{!listed.length ? (query ? L("제목, 낸 곳, 요약에는 없습니다.", "Not in any title, issuer or summary.") : L("맞는 자료가 없습니다.", "No matching guides."))
            : query ? L(`제목, 낸 곳, 요약에서 찾은 자료 ${number(listed.length)}개`, `${number(listed.length)} by title, issuer or summary`) : L(`맞는 자료 ${number(listed.length)}개`, `${number(listed.length)} matching`)}</span>
          <button type="button" className="con-link" onClick={() => { goOn.current = ".con-library-filters select"; look(""); go({ kind: "all", use: "all" }); }}>{L("거르기 지우기", "Clear filters")}</button>
        </div>
      )}
      {query.length >= ENOUGH && !bare && (
        <button type="button" className="con-library-foundline" aria-current={two && pane === "found" ? "true" : undefined} onClick={() => show("found")}>
          <span>{found.state === "loading" || found.query !== query ? L("본문에서 찾는 중", "Searching the text")
            : found.total || found.scope === "all" ? L(`본문에서 찾은 문장 ${number(found.total)}개`, `${number(found.total)} ${found.total === 1 ? "sentence" : "sentences"} in the text`)
              : L("본문에서 찾은 결과", "What the text search found")}</span>
          <FarmIcon name="chevron" />
        </button>
      )}
      {query && query.length < ENOUGH && !bare && <p className="con-library-short">{L("본문은 두 글자부터 찾습니다.", "Type two letters or more to search the text.")}</p>}
      {!two && !filtered && reading[0] && (
        <button type="button" className="con-library-carryon" onClick={() => read(reading[0].e, { documentId: reading[0].h.documentId })}>
          <b>{L("이어 읽기", "Carry on")}</b>
          <span lang={korean(reading[0].e.title)}>{`${plainTitle(reading[0].e.title)}, ${reading[0].h.part}`}</span>
          <FarmIcon name="chevron" />
        </button>
      )}
      <div className="con-library-listbody">
        {state === "loading" || (state === "ready" && !settled) ? <p role="status" className="con-empty">{L("자료 목록을 불러오는 중", "Loading the guides")}</p>
          : state === "error" ? (
            <div className="con-empty" role="alert">
              <strong>{L("자료 목록을 받지 못했습니다.", "Could not load the guides.")}</strong>
              <button type="button" className="con-btn" onClick={() => { goOn.current = "#con-library-title"; setState("loading"); void load(); void refreshCounts(); }}>{L("다시 받기", "Try again")}</button>
            </div>
          ) : !entries.length ? <p className="con-empty"><strong>{L("자료가 없습니다.", "There are no guides yet.")}</strong></p>
            : listed.length > 0 && (
                <GuideTable
                  shelves={onShelves}
                  statsOf={statsOf}
                  counted={!!stats}
                  layout={layout}
                  openId={two && pane === "guide" && open ? open.entryId : null}
                  sort={at.sort}
                  reversed={at.reversed}
                  onSort={sortBy}
                  thinOpen={thinOpen}
                  onThin={(next) => go({ thin: next })}
                  thinFixed={filtered}
                  alike={alike}
                  places={new Map(history.map((h) => [h.entryId, h]))}
                  onOpen={(e) => { if (!(two && pane === "guide" && open?.entryId === e.id && !open.quiet)) { const kept = history.find((h) => h.entryId === e.id); read(e, kept ? { documentId: kept.documentId } : null); } }}
                />
              )}
      </div>
    </div>
  );

  // ---------------------------------------------------------------- the desk
  const back: ReactNode = !two || aside ? (
    <button type="button" className="con-btn con-library-back" onClick={toList}><FarmIcon name="back" />{L("자료 목록", "All guides")}</button>
  ) : null;
  const wider = two && !aside ? (
    <button type="button" className="con-btn is-icon" aria-label={L("목록 접기", "Hide the list")} title={L("목록 접기", "Hide the list")} onClick={() => setAside(true)}><FarmIcon name="expand" /></button>
  ) : null;
  const desk = pane === "add" ? (
    <UploadPane farmId={farmId} lead={back} onCancel={closeForm} onDone={added} />
  ) : pane === "found" ? (
    <FoundPane query={query} found={found.query === query ? found : { ...NOTHING, state: "loading" }} lead={back} onOpen={(line) => { lastFound.current = line.key; read(line.entry, { documentId: line.documentId, quote: line.quote, find: query }); }} />
  ) : openEntry && open ? (
    <BookReader
      // A guide opened anew (another guide, page or sentence) starts its reader afresh.
      key={open.turn}
      farmId={farmId}
      entryId={openEntry.id}
      title={openEntry.title}
      name={plainTitle(openEntry.title)}
      kind={kindWord(openEntry.evidenceClass)}
      meta={guideMeta(openEntry, statsOf(openEntry).chars)}
      note={unreadyNote(openEntry) ?? describedBy(openEntry.summary)}
      absent={openEntry.status === "ready" ? absentWords() : L("본문이 없습니다.", "There is no text.")}
      parts={openParts}
      printed={printedGuide(openEntry)}
      start={open.start}
      quiet={open.quiet}
      takeFocus={!two && !open.linked}
      phone={phone}
      countsOf={(id) => { const s = stats?.documents[id]; return s ? { cited: s.cited, lastCitedAt: s.last_cited_at } : null; }}
      citations={citations}
      sourceLink={openEntry.url ? { href: openEntry.url, file: isFileUrl(openEntry.url) } : null}
      lead={back}
      use={<UseInAnswers entry={openEntry} busy={busy === openEntry.id} onAsk={ask} />}
      tail={wider}
      tab={at.tab}
      // The address names the guide with its tab, also when the screen itself had laid it open: a question pressed there leads away and back to it.
      onTab={(tab) => go({ guide: at.guide ?? open.start?.documentId ?? openParts[0]?.id ?? null, tab })}
      onPage={(documentId) => go({ guide: documentId })}
      onRead={() => { setHistory(readingHistory(farmId)); setOpen((o) => (o?.quiet ? { ...o, quiet: false } : o)); }}
      answerKept={answerKept}
      onOpenAnswer={onOpenAnswer}
      placeOf={placeOf}
      answers={<GuideAnswers citations={citations} failed={citationsLost} onRetry={askCitationsAgain} stats={statsOf(openEntry)} parts={openParts} printed={printedGuide(openEntry)} phone={phone} answerKept={answerKept} onOpenAnswer={onOpenAnswer} placeOf={placeOf} />}
      about={(
        <GuideAbout
          farmId={farmId}
          entry={openEntry}
          stats={statsOf(openEntry)}
          change={change && change.entry.id === openEntry.id ? change : null}
          busy={busy === openEntry.id}
          onAsk={ask}
          onApply={(c) => void apply(c)}
          onCancel={() => setChange(null)}
          metricKeys={metricKeys}
          metricLabel={metricLabel}
          onOpenReading={onOpenReading}
        />
      )}
    />
  ) : null;

  // The introduction and the server count what was registered; a book registered in parts is one line here.
  const records = entries.reduce((n, e) => n + e.groupIds.length, 0);
  return (
    <section ref={root} className={`con-view con-library ${two ? "is-two" : "is-one"} ${two && aside ? "is-aside" : ""} ${bare ? "is-bare" : ""} ${phone ? "is-phone" : ""}`} aria-labelledby="con-library-title">
      <header className={!two && inside ? "con-sr" : "con-head"}>
        <h2 id="con-library-title" tabIndex={-1}>{L("자료실", "Library")}</h2>
        {state === "ready" && entries.length > 0 && <span className="con-head-note">{L(`자료 ${number(entries.length)}개`, `${number(entries.length)} ${entries.length === 1 ? "guide" : "guides"}`)}{records > entries.length && L(`, 등록 ${number(records)}건을 책 단위로 묶음`, `, ${number(records)} records grouped by book`)}</span>}
        {(two || !inside) && (
          <div className="con-head-tools">
            <button type="button" ref={addButton} className="fm-primary" aria-expanded={pane === "add"} onClick={() => show("add")}><FarmIcon name="plus" />{L("자료 추가", "Add a guide")}</button>
          </div>
        )}
      </header>
      <div className="con-library-desk" style={two && !aside && !bare ? { gridTemplateColumns: `${listWidth}px minmax(0, 1fr)` } : undefined}>
        {message && (
          <p className="con-library-message" role="status">
            <span>{message}</span>
            <button type="button" className="con-btn is-icon" aria-label={L("안내 닫기", "Close the notice")} onClick={() => setMessage("")}><FarmIcon name="close" /></button>
          </p>
        )}
        {catalogue}
        {showPane && <div className="con-library-pane" ref={deskPane}>{desk}</div>}
      </div>
    </section>
  );
}

/** An order of the list as its picker and its column head say it, the other way round when it is reversed. */
function sortName(sort: GuideSort, reversed: boolean): string {
  switch (sort) {
    case "cited": return reversed ? L("AI 인용 적은 순", "Least cited by AI") : L("AI 인용 많은 순", "Most cited by AI");
    case "recent": return reversed ? L("오래전에 추가한 순", "Oldest first") : L("최근 추가 순", "Recently added");
    case "name": return reversed ? L("제목 역순", "Title, Z to A") : L("제목 순", "Title");
    case "kind": return reversed ? L("종류 역순", "Kind, reversed") : L("종류 순", "Kind");
    case "issuer": return reversed ? L("낸 곳 역순", "Issuer, Z to A") : L("낸 곳 순", "Issuer");
    case "year": return reversed ? L("낸 해 오래된 순", "Oldest year") : L("낸 해 최근 순", "Latest year");
    case "length": return reversed ? L("분량 적은 순", "Shortest") : L("분량 많은 순", "Longest");
    default: return L("추천 순", "Suggested");
  }
}
