import { L } from "../i18n.ts";
import { clipSearch, reflowText, WORD_JOIN } from "../book-text.ts";
import { count } from "../formats.ts";
import { thinOnCultivation } from "../library-entries.ts";
import { readableLocator } from "../readable-excerpt.ts";
import type { EntryStats, LibraryEntry, LibraryFilter } from "../library-entries.ts";
import type { CitingAnswer, PassageCitations } from "../assist-api.ts";
import type { AdvisorTurn } from "../../types.ts";

/**
 * The library's catalogue and reading desk, kept pure so it can be tested: a
 * guide's name and length as the catalogue prints them, the order and the
 * shelves of the list, the pages of a guide that hold no text gathered into one
 * line, the headings and the word index of a guide, the questions that cited
 * it, sentences found without the server, and what the address keeps.
 */

// ---------------------------------------------------------------- names

/** Kinds of guide, in the order a grower reaches for them. */
export const KINDS = ["official_agronomy", "farm_sop", "public_reference", "peer_reviewed", "simulated"] as const;
const KIND_WORDS: Record<string, [string, string]> = {
  official_agronomy: ["공식 자료", "Official"],
  farm_sop: ["농장 절차", "Farm SOP"],
  public_reference: ["공개 자료", "Public"],
  peer_reviewed: ["학술 논문", "Paper"],
  simulated: ["운영 정책", "Policy"],
};
/** The kind of a guide in one or two words: a column of the list, and the same words wherever the library or the finder names it. */
export const kindWord = (kind: string | null | undefined) => L(...(KIND_WORDS[kind ?? ""] ?? ["기타", "Other"]));
export const kindKey = (kind: string | null | undefined) => ((KINDS as readonly string[]).includes(kind ?? "") ? kind! : "other");
const kindRank = (kind: string | null | undefined) => { const at = (KINDS as readonly string[]).indexOf(kind ?? ""); return at < 0 ? KINDS.length : at; };

/** Words from a source as the screen prints them: a middle dot or a long dash becomes a comma. */
export const plainWords = (text: string) => text.replace(/\s*[·—]+\s*/g, ", ").replace(/^,\s*|,\s*$/g, "").trim();

/** A guide's name without the page or section number its first stored part carries. */
export function plainTitle(title: string): string {
  const bare = title.replace(/\s*[·|-]\s*(?:\d+\s*쪽|(?:섹션|section)\s*\d*)\s*$/iu, "").trim();
  return plainWords(bare || title);
}

/** What a guide is, when its stored summary says so ("…온도의 영향을 비교한 실험입니다."); a line cut out of its text, a web menu or a summary still to come says nothing about it. */
export function describedBy(summary: string | null | undefined): string | null {
  const text = (summary ?? "").replace(/\s+/g, " ").trim();
  return /니다\.$/.test(text) && !/원본을 추출|준비 중/.test(text) ? plainWords(text) : null;
}

/** Why answers cannot use a guide yet: its text is still being taken out of the file, or could not be. */
export function unreadyNote(entry: Pick<LibraryEntry, "status" | "owned" | "parts">): string | null {
  if (entry.status === "working") return L("본문을 준비하고 있습니다. 끝나면 답변에 쓸 수 있습니다.", "Its text is being prepared. Answers can use it once that is done.");
  if (entry.status !== "failed") return null;
  if (entry.parts > 1) return L("본문을 준비하지 못한 부분이 있습니다.", "Part of its text could not be prepared.");
  const told = L("본문을 준비하지 못해 답변에 쓸 수 없습니다.", "Its text could not be prepared, so answers cannot use it.");
  return entry.owned ? L(`${told} 지우고 다시 올리세요.`, `${told} Remove it and upload it again.`) : told;
}

/** The end of a web address that tells two guides with one name apart ("s41597-023-02356-z/tables/3"). */
export function addressTail(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const at = new URL(url);
    const parts = at.pathname.split("/").filter((p) => p && !/^(?:articles?|journals?|full|html?|index\.\w+|abstract|pdf|taxon|n)$/i.test(p)).map((p) => decodeURIComponent(p));
    const tail = parts.slice(-3).join("/");
    if (!tail) return at.hostname.replace(/^www\./, "");
    return tail.length > 44 ? `…${tail.slice(-43)}` : tail;
  } catch {
    return null;
  }
}

/** Some of the parts a guide is kept in: pages of a printed one, sections of any other. */
export const partsWord = (entry: Pick<LibraryEntry, "pages">, n: number) =>
  entry.pages ? L(`${n}쪽`, `${n} ${n === 1 ? "page" : "pages"}`) : L(`섹션 ${n}개`, `${n} ${n === 1 ? "section" : "sections"}`);
const round = (n: number, digits: number) => String(Number(n.toFixed(digits)));
/**
 * How long a guide is, as a column of the list prints it: the pages of a printed
 * one, the letters of any other ("2,580자", "2.1만 자"). A web page's sections do
 * not say: they are where its text was cut to be stored, not chapters of its own.
 * Null while its letters are not counted.
 */
export function lengthWord(entry: Pick<LibraryEntry, "pages" | "parts">, chars: number): string | null {
  if (entry.pages) return L(`${entry.parts}쪽`, `${entry.parts} p.`);
  if (!chars) return null;
  return L(
    chars < 10_000 ? `${count(chars)}자` : `${round(chars / 10_000, 1)}만 자`,
    chars < 1_000 ? `${chars} chars` : `${round(chars / 1_000, chars < 10_000 ? 1 : 0)}k chars`,
  );
}
/**
 * What the library holds of a guide, in full. Pages picked out of a longer book
 * are counted against the pages they come from ("원문 5~46쪽 가운데 20쪽"), so
 * the two numbers are not read as two lengths; pages with none missing are named.
 */
export function keptWord(entry: Pick<LibraryEntry, "pages" | "parts">, chars: number): string {
  if (!entry.pages) {
    return [chars ? L(`${count(chars)}자`, `${count(chars)} characters`) : null, entry.parts > 1 ? partsWord(entry, entry.parts) : null].filter(Boolean).join(", ");
  }
  const pages = readableLocator(entry.pages);
  const [first, last = first] = (entry.pages.match(/\d+/g) ?? []).map(Number);
  return last - first < entry.parts ? pages : L(`원문 ${pages} 가운데 ${entry.parts}쪽`, `${partsWord(entry, entry.parts)} of ${pages}`);
}

/** Page numbers as a book's index prints them: three or more in a row become a span ("5, 25, 26, 28~31"). */
export function pageSpan(numbers: number[]): string {
  const list = [...new Set(numbers)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j += 1;
    if (j - i >= 2) out.push(L(`${list[i]}~${list[j]}`, `${list[i]} to ${list[j]}`));
    else for (let k = i; k <= j; k += 1) out.push(String(list[k]));
    i = j + 1;
  }
  return out.join(", ");
}

// ---------------------------------------------------------------- the list

export type GuideSort = "suggested" | "cited" | "recent" | "name" | "kind" | "issuer" | "year" | "length";
export const SORTS: GuideSort[] = ["suggested", "cited", "recent", "name", "kind", "issuer", "year", "length"];
/** The way a column reads first: numbers and dates from the largest, words from the first letter. */
export const startsDown = (sort: GuideSort) => sort === "cited" || sort === "recent" || sort === "year" || sort === "length";

/**
 * The guides in the chosen order. "Suggested" puts first what answers cited
 * most, then what says most about growing, then official guides and longer ones
 * (all there is to go by while the counts are not at hand). Length goes by the
 * letters of the text, so pages and web pages are put in one order; by the
 * number of parts while the letters are not counted. A guide without the value
 * sorted by (no year, no issuer) stays at the end either way.
 */
export function sortGuides(entries: LibraryEntry[], sort: GuideSort, reversed: boolean, statsOf: (e: LibraryEntry) => EntryStats): LibraryEntry[] {
  const byName = (a: LibraryEntry, b: LibraryEntry) => a.title.localeCompare(b.title, "ko");
  const suggested = (a: LibraryEntry, b: LibraryEntry) =>
    statsOf(b).cited - statsOf(a).cited || statsOf(b).cultivationTerms - statsOf(a).cultivationTerms || kindRank(a.evidenceClass) - kindRank(b.evidenceClass) || b.parts - a.parts || byName(a, b);
  if (sort === "suggested") return [...entries].sort(suggested);
  const value = (e: LibraryEntry): string | number | null => {
    switch (sort) {
      case "cited": return statsOf(e).cited;
      case "recent": return e.updatedAt;
      case "name": return e.title;
      case "kind": return kindRank(e.evidenceClass);
      case "issuer": return e.issuer;
      case "year": return e.year;
      default: return statsOf(e).chars || e.parts;
    }
  };
  const down = startsDown(sort) !== reversed;
  return [...entries].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) return x === y ? suggested(a, b) : x === null ? 1 : -1;
    const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko");
    return (down ? -order : order) || suggested(a, b);
  });
}

export type ShelfKey = "waiting" | "growing" | "thin";
export type Shelf = { key: ShelfKey; guides: LibraryEntry[] };
/**
 * The list on its shelves: guides waiting for a person's check, guides that say
 * something about growing, and those whose text says almost nothing about it
 * (chemistry, medicine, tourism). Order inside a shelf is kept.
 */
export function shelves(guides: LibraryEntry[], statsOf: (e: LibraryEntry) => EntryStats): Shelf[] {
  const waiting = guides.filter((e) => e.state === "needs_review");
  const rest = guides.filter((e) => e.state !== "needs_review");
  const out: Shelf[] = [
    { key: "waiting", guides: waiting },
    { key: "growing", guides: rest.filter((e) => !thinOnCultivation(statsOf(e))) },
    { key: "thin", guides: rest.filter((e) => thinOnCultivation(statsOf(e))) },
  ];
  return out.filter((s) => s.guides.length);
}

/**
 * Guides whose lines in the list read the same (name, kind, issuer, year and
 * parts), by their ids: only these need something more to be told apart.
 */
export function lookAlikes(entries: LibraryEntry[]): Set<string> {
  const lines = new Map<string, string[]>();
  for (const e of entries) {
    const line = [plainTitle(e.title), kindKey(e.evidenceClass), e.issuer ?? "", e.year ?? "", e.pages ?? "", e.parts].join("|");
    lines.set(line, [...(lines.get(line) ?? []), e.id]);
  }
  return new Set([...lines.values()].filter((ids) => ids.length > 1).flat());
}

// ---------------------------------------------------------------- the pages of a guide

/** A page with text, one whose text could not be extracted, or one that is not at hand. */
export type PageState = "text" | "empty" | "absent";
export type PageRun<T> = { state: PageState; pages: T[] };
/** The pages in reading order, with pages that hold no text gathered as long as they follow each other. */
export function pageRuns<T extends { state: PageState }>(pages: T[]): PageRun<T>[] {
  const runs: PageRun<T>[] = [];
  for (const page of pages) {
    const last = runs[runs.length - 1];
    if (last && page.state !== "text" && last.state === page.state) last.pages.push(page);
    else runs.push({ state: page.state, pages: [page] });
  }
  return runs;
}

const SENTENCE_END = /[.!?。」』”]$/;
const NUMBERED = /^(?:제\s*\d+\s*[장절편]\s|[가-하]\.\s|\(\d+\)|\d+\)\s|\d{2}\s+[가-힣]|[○●◦▪■□◆◇※①-⑳])/;

/**
 * A printed page read as paragraphs, with three printed line ends set right: a
 * numbered heading keeps its own line even when it is half a line long, a
 * sentence that ends on the next line ("…도움이 된 / 다. 봄철에…") is not taken
 * for a heading that starts with "다.", and a line that stops at a comma or an
 * open bracket goes on ("…추대(抽 / , 꽃줄기를 냄)하기 시작하며, / 개화기는…").
 * The result keeps the text's length.
 */
export function readingText(text: string): string {
  const lines = text.split("\n");
  const flowed = reflowText(text);
  if (flowed === text) return text;
  const lengths = lines.map((l) => l.trim().length).filter((n) => n >= 12).sort((a, b) => a - b);
  const full = lengths[Math.floor(lengths.length * 0.75)] ?? 0;
  const out = flowed.split("");
  let offset = 0;
  for (let i = 0; i < lines.length - 1; i += 1) {
    const at = offset + lines[i].length;
    offset = at + 1;
    const cur = lines[i].trim(), next = lines[i + 1].trim();
    if (!cur || !next) continue;
    if (/^[,.)\]」』]/.test(next) || /[(,]$/.test(cur)) out[at] = /,$/.test(cur) ? " " : WORD_JOIN;
    else if (NUMBERED.test(cur) && !SENTENCE_END.test(cur) && cur.length < full * 0.8) out[at] = "\n";
    else if (/^다\.(?:\s|$)/.test(next) && !SENTENCE_END.test(cur) && cur.length >= full * 0.8) out[at] = WORD_JOIN;
  }
  return out.join("");
}

const LISTED = /^(?:[-*•○●◦▪■□◆◇※#>|]|\d+[.)]\s|\(\d+\)|[가-하]\.\s|[①-⑳])/;
/**
 * Text stored from a web page or a plain file, read without the line ends its
 * lines were wrapped at: a long line that stops in the middle of a sentence
 * goes on in the next one. Short lines, finished sentences and lists keep their
 * own lines. The result keeps the text's length.
 */
export function unwrapped(text: string): string {
  const lines = text.split("\n");
  const out = text.split("");
  let offset = 0;
  for (let i = 0; i < lines.length - 1; i += 1) {
    const at = offset + lines[i].length;
    offset = at + 1;
    const cur = lines[i].trim(), next = lines[i + 1].trim();
    if (cur.length >= 40 && /[가-힣,]$/.test(cur) && /^[가-힣a-z]/.test(next) && !LISTED.test(next)) out[at] = " ";
  }
  return out.join("");
}

/** A heading in the text shown; `table` when it is the caption of a table. */
export type Heading = { start: number; end: number; name: string; table?: boolean };
const TABLE = /^<\s*표\s*[\d.-]+\s*>\s*\S/;
/**
 * The headings of a printed page, as spans of the text shown: numbered lines
 * ("(2) 시비", "○ 방제 방법"), a table's caption, and a short line that stands
 * alone above a paragraph ("매운맛의 주성분"). Cells of a table are not headings.
 */
export function headingSpans(display: string): Heading[] {
  const lines = display.split("\n");
  const out: Heading[] = [];
  let offset = 0;
  let before = "";
  lines.forEach((line, i) => {
    const text = line.trim();
    const start = offset + line.indexOf(text);
    offset += line.length + 1;
    const next = lines[i + 1]?.trim() ?? "";
    if (TABLE.test(text)) out.push({ start, end: start + text.length, name: headingName(text), table: true });
    else if (text && !SENTENCE_END.test(text)) {
      const numbered = NUMBERED.test(text) && text.length <= 44 && !/^제\s*\d+\s*장\s+\S.*\s\d{1,3}$/.test(text);
      const alone = text.length <= 16 && /[가-힣]/.test(text) && !/\d/.test(text) && next.length >= 40 && (!before || SENTENCE_END.test(before) || /\d$/.test(before) || out[out.length - 1]?.end === start - 1);
      if (numbered || alone) out.push({ start, end: start + text.length, name: headingName(text) });
    }
    if (text) before = text;
  });
  return out.filter((h) => h.name);
}
/** "○ 방제 방법", "(2) 시비" and "<표 2-1> 영양성분(100g 기준)" by their words. */
const headingName = (line: string) => line
  .replaceAll(WORD_JOIN, "")
  .replace(/^<[^>]*>\s*(.*?)\s*(?:\([^()]*\))?$/, "$1")
  .replace(/^(?:[가-하]\.\s*|\(\d+\)\s*|\d+\)\s*|\d{2}\s+(?=[가-힣])|[○●◦▪■□◆◇※①-⑳]\s*)/, "")
  .replace(/\s+/g, " ")
  .trim();

/** Growing words a guide is looked up by, as the index at the back of a book lists them. */
const INDEX_WORDS = [
  "온도", "수온", "지온", "습도", "차광", "환기", "관수", "양액", "배지", "배수", "산소", "퇴비", "비료", "파종", "육묘", "종자", "발아", "휴면", "정식", "수확", "근경", "뿌리줄기", "잎자루", "꽃대", "연부병", "병해충", "진딧물", "저장", "출하", "품종",
  "temperature", "humidity", "light", "shade", "water", "oxygen", "nutrient", "fertilizer", "substrate", "soil", "seedling", "germination", "harvest", "rhizome", "petiole", "flower", "soft rot", "disease", "storage", "cultivar",
];
export type IndexWord = { word: string; count: number; documentIds: string[] };
/** The growing words a guide's text carries, most used first; the count is what looking the word up finds. */
export function indexWords(pages: { id: string; text: string }[], limit = 14): IndexWord[] {
  return INDEX_WORDS
    .map((word) => {
      const hits = pages.map((p) => ({ id: p.id, n: wordSpans(p.text, word).length })).filter((h) => h.n);
      return { word, count: hits.reduce((n, h) => n + h.n, 0), documentIds: hits.map((h) => h.id) };
    })
    .filter((w) => w.count > 0)
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, "ko"))
    .slice(0, limit);
}

// ---------------------------------------------------------------- the questions that cited it

/** One question asked of the advisor, with every answer to it that cited the guide, newest first. */
export type AskedQuestion = { question: string; answers: CitingAnswer[]; documentIds: string[] };
const answerKey = (a: CitingAnswer) => a.response_id ?? `${a.question}:${a.asked_at}`;
/** Answers given to one question gathered into one line: how often it was asked, when last, and the pages its answers cited. */
export function askedQuestions(citations: Pick<PassageCitations, "answers" | "chunks">): AskedQuestion[] {
  const answers = new Map<string, { answer: CitingAnswer; documentIds: Set<string> }>();
  const add = (answer: CitingAnswer, documentId: string | null) => {
    const at = answers.get(answerKey(answer)) ?? { answer, documentIds: new Set<string>() };
    if (documentId) at.documentIds.add(documentId);
    answers.set(answerKey(answer), at);
  };
  for (const a of citations.answers) add(a, null);
  for (const chunk of Object.values(citations.chunks)) for (const a of chunk.answers) add(a, chunk.document_id);
  const questions = new Map<string, AskedQuestion>();
  for (const { answer, documentIds } of [...answers.values()].sort((a, b) => (b.answer.asked_at ?? "").localeCompare(a.answer.asked_at ?? ""))) {
    const key = answer.question.replace(/\s+/g, " ").trim();
    const at = questions.get(key) ?? { question: key, answers: [], documentIds: [] };
    at.answers.push(answer);
    at.documentIds = [...new Set([...at.documentIds, ...documentIds])];
    questions.set(key, at);
  }
  return [...questions.values()];
}
/** How many different answers the lines above were gathered from. */
export const answersAtHand = (questions: AskedQuestion[]) => questions.reduce((n, q) => n + q.answers.length, 0);
/** The newest answer to a question that can still be opened; the count goes by answers, not by questions. */
export const answerToOpen = (question: AskedQuestion, kept: (responseId: string) => boolean) => question.answers.find((a) => !!a.response_id && kept(a.response_id)) ?? null;

/** A part of a guide the advisor was given, kept with the answer it was given for. */
export type Excerpt = { documentId: string; text: string; place: string | null; askedAt: string | null; question: string };
/** The parts of a guide that saved answers were given, newest first, each once. */
export function excerptsOf(documentIds: string[], turns: Pick<AdvisorTurn, "evidence" | "recordedAt" | "userMessage">[]): Excerpt[] {
  const seen = new Set<string>();
  return turns
    .flatMap((turn) => turn.evidence
      .filter((e) => e.documentId && documentIds.includes(e.documentId) && e.excerpt.trim())
      .map((e) => ({ documentId: e.documentId!, text: e.excerpt.trim(), place: e.sourceLocator ?? e.locator ?? null, askedAt: turn.recordedAt ?? null, question: turn.userMessage.content })))
    .sort((a, b) => (b.askedAt ?? "").localeCompare(a.askedAt ?? ""))
    .filter((e) => { const key = `${e.documentId}:${e.text}`; if (seen.has(key)) return false; seen.add(key); return true; });
}

// ---------------------------------------------------------------- looking for words

/**
 * Where the words looked for stand in a text. A printed line can end inside a
 * word ("연부 / 병"); the end is kept as a mark nobody sees, so a word is found
 * across it, and words apart by a space are found over any white space.
 */
export function wordSpans(text: string, query: string): { start: number; end: number }[] {
  const words = clipSearch(query.trim()).split(/\s+/).filter(Boolean)
    .map((word) => [...word].map((letter) => letter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(`${WORD_JOIN}?`));
  if (!words.length) return [];
  return [...text.matchAll(new RegExp(words.join(`[\\s${WORD_JOIN}]*`), "gi"))].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
/** Whether a search reply is about the words asked for; a reply to other words says nothing about these. */
export const answersSearch = (asked: string, reply: { query: string } | null | undefined) => !!reply && squash(reply.query) === squash(asked);

export type FoundSentence = { documentId: string; sentence: string; quote: string; at: number };
/** Every sentence that carries all the searched words, looked for in texts already at hand. The head printed on each page is not one. */
export function sentencesWith(texts: { id: string; text: string; display: string; head?: { start: number; end: number } | null }[], query: string): FoundSentence[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: FoundSentence[] = [];
  for (const page of texts) {
    let from = 0;
    // A sentence ends at a full stop before a space, or where a paragraph does.
    for (const piece of page.display.split(/(?<=[.!?。]\s)|(?<=\n)/)) {
      const start = from;
      from += piece.length;
      const lead = piece.length - piece.trimStart().length;
      const sentence = piece.trim();
      if (sentence.length < 6 || !words.every((w) => wordSpans(sentence, w).length)) continue;
      if (page.head && start <= page.head.start && page.head.end <= from) continue;
      out.push({ documentId: page.id, sentence: sentence.replaceAll(WORD_JOIN, ""), quote: page.text.slice(start + lead, start + lead + sentence.length), at: start + lead });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the address

export type LibraryTab = "text" | "answers" | "about";
export type LibraryAddress = {
  /** The guide open, by the stored page being read. */
  guide: string | null;
  find: string;
  kind: string;
  use: LibraryFilter["state"];
  sort: GuideSort;
  reversed: boolean;
  /** The shelf of guides that say little about growing is open. */
  thin: boolean;
  tab: LibraryTab;
  /** What lies on the desk: the guide, the sentences a search found, or the form that adds a guide. */
  show: "guide" | "found" | "add";
};
export const EMPTY_ADDRESS: LibraryAddress = { guide: null, find: "", kind: "all", use: "all", sort: "suggested", reversed: false, thin: false, tab: "text", show: "guide" };
const USES: LibraryFilter["state"][] = ["all", "active", "needs_review", "paused"];

/** What an address says about the library; anything it does not know is left at its default. */
export function readLibraryAddress(params: Record<string, string>): LibraryAddress {
  const kind = params.kind ?? "";
  return {
    guide: params.guide || null,
    find: clipSearch(params.find ?? ""),
    kind: kind && (kindKey(kind) === kind || kind === "other") ? kind : "all",
    use: USES.includes(params.use as LibraryFilter["state"]) ? (params.use as LibraryFilter["state"]) : "all",
    sort: SORTS.includes(params.sort as GuideSort) ? (params.sort as GuideSort) : "suggested",
    reversed: params.order === "reverse",
    thin: params.shelf === "all",
    tab: params.tab === "answers" || params.tab === "about" ? params.tab : "text",
    show: params.show === "add" || (params.show === "found" && params.find) ? params.show : "guide",
  };
}
/** The same as address words, defaults left out. */
export function writeLibraryAddress(at: LibraryAddress): Record<string, string> {
  return {
    ...(at.guide ? { guide: at.guide } : {}),
    ...(at.guide && at.tab !== "text" ? { tab: at.tab } : {}),
    ...(at.find.trim() ? { find: at.find.trim() } : {}),
    ...(at.kind !== "all" ? { kind: at.kind } : {}),
    ...(at.use !== "all" ? { use: at.use } : {}),
    ...(at.sort !== "suggested" ? { sort: at.sort } : {}),
    ...(at.reversed && at.sort !== "suggested" ? { order: "reverse" } : {}),
    ...(at.thin ? { shelf: "all" } : {}),
    ...(at.show === "add" || (at.show === "found" && at.find.trim()) ? { show: at.show } : {}),
  };
}
