import assert from "node:assert/strict";
import test from "node:test";
import { WORD_JOIN } from "./farmer/book-text.ts";
import {
  addressTail, answersAtHand, answersSearch, answerToOpen, askedQuestions, describedBy, EMPTY_ADDRESS, excerptsOf, headingSpans, indexWords, keptWord, kindKey, kindWord, lengthWord, lookAlikes,
  pageRuns, pageSpan, partsWord, plainTitle, plainWords, readingText, readLibraryAddress, sentencesWith, shelves, sortGuides, unreadyNote, unwrapped, wordSpans, writeLibraryAddress,
} from "./farmer/console/library-model.ts";
import { setLang } from "./farmer/i18n.ts";
import type { EntryStats, LibraryEntry } from "./farmer/library-entries.ts";

const guide = (over: Partial<LibraryEntry>): LibraryEntry => ({
  id: "g", title: "고추냉이 재배 기술 자료", issuer: "농촌진흥청", year: 2019, type: "PDF 문서", pages: null, parts: 1, url: null, scope: "public", category: "official", evidenceClass: "official_agronomy",
  state: "active", pausedParts: 0, status: "ready", owned: false, applicability: [], documentIds: ["d"], groupIds: ["g"], summary: "", updatedAt: null, ...over,
} as LibraryEntry);
const counted = (over: Partial<EntryStats> = {}): EntryStats => ({ chars: 900, cultivationTerms: 5, cited: 0, lastCitedAt: null, emptyParts: 0, ...over });
const ids = (list: LibraryEntry[]) => list.map((e) => e.id);

test("a guide is named without its page number, and its kind and parts read the same everywhere", () => {
  assert.equal(plainTitle("고추냉이 재배 기술 자료 · 34쪽"), "고추냉이 재배 기술 자료");
  assert.equal(plainTitle("고추냉이 공개 농업 자료 · 섹션 7"), "고추냉이 공개 농업 자료");
  assert.equal(plainTitle("근권·관수 대응"), "근권, 관수 대응");
  assert.equal(plainWords("환경·양액 — 운영"), "환경, 양액, 운영");
  assert.equal(kindWord("farm_sop"), "농장 절차");
  assert.equal(kindWord(null), "기타");
  assert.equal(kindKey("something new"), "other");
  assert.equal(partsWord({ pages: "5~46쪽" }, 3), "3쪽");
  assert.equal(partsWord({ pages: null }, 3), "섹션 3개");
  setLang("en");
  try {
    assert.equal(kindWord("peer_reviewed"), "Paper");
    assert.deepEqual([partsWord({ pages: "5~46쪽" }, 1), partsWord({ pages: null }, 3)], ["1 page", "3 sections"]);
  } finally {
    setLang("ko");
  }
});

test("a printed guide is as long as its pages, any other as its letters, and none is given a length it does not say", () => {
  const web = { pages: null, parts: 8 };
  assert.equal(lengthWord({ pages: "5~46쪽", parts: 20 }, 24_000), "20쪽");
  assert.deepEqual([980, 2_580, 9_999, 20_137, 91_960].map((n) => lengthWord(web, n)), ["980자", "2,580자", "9,999자", "2만 자", "9.2만 자"]);
  assert.equal(lengthWord(web, 0), null);
  setLang("en");
  try {
    assert.equal(lengthWord({ pages: "5~46쪽", parts: 20 }, 24_000), "20 p.");
    assert.deepEqual([980, 2_580, 20_137, 91_960].map((n) => lengthWord(web, n)), ["980 chars", "2.6k chars", "20k chars", "92k chars"]);
  } finally {
    setLang("ko");
  }
});

test("pages picked out of a longer book are counted against the pages they come from", () => {
  const cases = [{ pages: "5~46쪽", parts: 20 }, { pages: "34~36쪽", parts: 3 }, { pages: "5쪽", parts: 1 }, { pages: null, parts: 8 }, { pages: null, parts: 1 }];
  const kept = () => cases.map((c) => keptWord(c, 20_137));
  assert.deepEqual(kept(), ["원문 5~46쪽 가운데 20쪽", "34~36쪽", "5쪽", "20,137자, 섹션 8개", "20,137자"]);
  // While the letters are not counted, the sections are all there is to say.
  assert.deepEqual([keptWord(cases[3], 0), keptWord(cases[4], 0)], ["섹션 8개", ""]);
  setLang("en");
  try {
    assert.deepEqual(kept(), ["20 pages of pp. 5 to 46", "pp. 34 to 36", "p. 5", "20,137 characters, 8 sections", "20,137 characters"]);
  } finally {
    setLang("ko");
  }
});

test("a stored summary is used only when it describes the guide", () => {
  assert.equal(describedBy("공기와 양액 온도가 생육에 미치는  영향을 비교한 실험입니다."), "공기와 양액 온도가 생육에 미치는 영향을 비교한 실험입니다.");
  assert.equal(describedBy("Nature Portfolio · 웹 문서 원본을 추출·색인했습니다."), null);
  assert.equal(describedBy("상세보기 < 보도자료 < 새소식"), null);
  assert.equal(describedBy("2 | Scientific Data Skip to main content"), null);
  assert.equal(describedBy("색인 요약을 준비 중입니다."), null);
  assert.equal(describedBy(null), null);
});

test("a guide answers cannot use yet says why, and what to do about the farm's own", () => {
  const entry = { status: "ready", owned: true, parts: 1 } as const;
  assert.equal(unreadyNote(entry), null);
  assert.equal(unreadyNote({ ...entry, status: "working" }), "본문을 준비하고 있습니다. 끝나면 답변에 쓸 수 있습니다.");
  assert.equal(unreadyNote({ ...entry, status: "failed" }), "본문을 준비하지 못해 답변에 쓸 수 없습니다. 지우고 다시 올리세요.");
  // Only the farm's own can be removed here, and one bad page does not speak for the whole guide.
  assert.equal(unreadyNote({ ...entry, status: "failed", owned: false }), "본문을 준비하지 못해 답변에 쓸 수 없습니다.");
  assert.equal(unreadyNote({ ...entry, status: "failed", parts: 20 }), "본문을 준비하지 못한 부분이 있습니다.");
});

test("guides that read the same in every column are told apart by their address; others need nothing more", () => {
  const list = [
    guide({ id: "a", title: "Fig. 1", year: null, url: "https://www.nature.com/articles/s41597-023-02356-z/figures/1" }),
    guide({ id: "b", title: "Fig. 1", year: null, url: "https://www.nature.com/articles/s41597-024-03903-y/figures/1" }),
    guide({ id: "c", title: "Fig. 1", year: null, parts: 2 }),
    guide({ id: "d", title: "Fig. 1", year: 2024 }),
  ];
  assert.deepEqual([...lookAlikes(list)].sort(), ["a", "b"]);
  assert.equal(addressTail(list[0].url), "s41597-023-02356-z/figures/1");
  assert.equal(addressTail("https://www.example.org/"), "example.org");
  assert.equal(addressTail("not an address"), null);
});

test("page numbers in a row are written as a span once there are three", () => {
  assert.equal(pageSpan([31, 5, 25, 26, 28, 29, 30]), "5, 25, 26, 28~31");
  assert.equal(pageSpan([34, 35]), "34, 35");
  assert.equal(pageSpan([7, 7]), "7");
  setLang("en");
  try {
    assert.equal(pageSpan([5, 28, 29, 30]), "5, 28 to 30");
  } finally {
    setLang("ko");
  }
});

test("the list is sorted by its columns either way, and a guide without the value stays at the end", () => {
  const list = [guide({ id: "old", year: 2009, title: "가" }), guide({ id: "none", year: null, title: "나" }), guide({ id: "new", year: 2026, title: "다", parts: 9 })];
  const stats: Record<string, EntryStats> = { old: counted({ cited: 3, chars: 1_200 }), none: counted({ cited: 8 }), new: counted({ chars: 8_000 }) };
  const statsOf = (e: LibraryEntry) => stats[e.id];
  assert.deepEqual(ids(sortGuides(list, "suggested", false, statsOf)), ["none", "old", "new"]);
  assert.deepEqual(ids(sortGuides(list, "year", false, statsOf)), ["new", "old", "none"]);
  assert.deepEqual(ids(sortGuides(list, "year", true, statsOf)), ["old", "new", "none"]);
  assert.deepEqual(ids(sortGuides(list, "name", false, statsOf)), ["old", "none", "new"]);
  assert.deepEqual(ids(sortGuides(list, "name", true, statsOf)), ["new", "none", "old"]);
  assert.deepEqual(ids(sortGuides(list, "cited", false, statsOf)), ["none", "old", "new"]);
  assert.deepEqual(ids(sortGuides(list, "length", false, statsOf)), ["new", "old", "none"]);
  // By the number of parts while the letters are not counted.
  assert.deepEqual(ids(sortGuides(list, "length", false, (e) => ({ ...statsOf(e), chars: 0 }))), ["new", "none", "old"]);
  // Without counts the suggested order goes by the kind of guide, not by the alphabet alone.
  const kinds = [guide({ id: "paper", title: "가", evidenceClass: "peer_reviewed" }), guide({ id: "official", title: "나", evidenceClass: "official_agronomy" })];
  assert.deepEqual(ids(sortGuides(kinds, "suggested", false, () => counted())), ["official", "paper"]);
});

test("guides waiting for a check stand first, and those that say little on growing stand apart", () => {
  const list = [guide({ id: "drug" }), guide({ id: "grow" }), guide({ id: "mine", state: "needs_review" })];
  const out = shelves(list, (e) => counted({ cultivationTerms: e.id === "drug" ? 0 : 6 }));
  assert.deepEqual(out.map((s) => [s.key, ids(s.guides)]), [["waiting", ["mine"]], ["growing", ["grow"]], ["thin", ["drug"]]]);
  assert.deepEqual(shelves([guide({ id: "grow" })], () => counted()).map((s) => s.key), ["growing"]);
});

test("pages without text are gathered as long as they follow each other", () => {
  const runs = pageRuns([{ state: "absent" as const, n: 5 }, { state: "absent" as const, n: 25 }, { state: "text" as const, n: 32 }, { state: "text" as const, n: 33 }, { state: "empty" as const, n: 34 }, { state: "absent" as const, n: 35 }]);
  assert.deepEqual(runs.map((r) => [r.state, r.pages.map((p) => p.n)]), [["absent", [5, 25]], ["text", [32]], ["text", [33]], ["empty", [34]], ["absent", [35]]]);
});

const PAGE = [
  "제2장 고추냉이  37",
  "○ 개화 결실 특성",
  "고추냉이는 벌 등의 곤충에 의해 타가수정을 하거나 자가수정을 한다. 꽃눈은 산",
  "림이 여름철 고온에 의해 분화되고 12월 초순부터 추대(抽",
  ", 꽃줄기를 냄)하기 시작하며,",
  "개화기는 3월 하순경이다. 고추냉이 화분의 발아 최적 온도는 20~23℃이고 10℃",
  "(2) 시비",
  "기비로는 유기질 비료나 완효성 비료를 포장 전면에 시비하고 경운하여 정식하면 도움이 된",
  "다. 봄철에 화경 제거로 근경수량이 증수되었다고 한다.",
].join("\n");

test("a printed page is read as paragraphs without moving a letter", () => {
  const read = readingText(PAGE);
  assert.equal(read.length, PAGE.length);
  const plain = read.replaceAll(WORD_JOIN, "").split("\n");
  assert.deepEqual(plain.filter((l) => /^○|^\(2\)/.test(l)), ["○ 개화 결실 특성", "(2) 시비"]);
  assert.ok(plain.some((l) => l.includes("추대(抽, 꽃줄기를 냄)하기 시작하며, 개화기는 3월")));
  assert.ok(plain.some((l) => l.includes("산림이 여름철")));
  assert.ok(plain.some((l) => l.includes("도움이 된다. 봄철에")));
});

test("wrapped lines of a stored web page are joined; short lines, finished sentences and lists keep their own", () => {
  const stored = [
    "이 값은 특정 농장의 펄라이트 잎 생산 기준이므로 다른 품종과 배지와 생산 목표에 보편적 최적값으로",
    "적용하지 않는다.",
    "메뉴",
    "공급 EC가 기준을 벗어나면 배액 EC, 원수, 센서 교정 기록을 순서대로 함께 확인해야 하는데,",
    "- 배액 EC",
  ].join("\n");
  const read = unwrapped(stored);
  assert.equal(read.length, stored.length);
  assert.deepEqual(read.split("\n"), [stored.split("\n").slice(0, 2).join(" "), ...stored.split("\n").slice(2)]);
  assert.equal(unwrapped("한 줄"), "한 줄");
});

test("the headings of a page are its numbered lines and a short line above a paragraph, not the cells of a table", () => {
  const heads = headingSpans(readingText(PAGE));
  assert.deepEqual(heads.map((h) => h.name), ["개화 결실 특성", "시비"]);
  for (const h of heads) assert.ok(PAGE.slice(h.start, h.end).endsWith(h.name));
  assert.deepEqual(headingSpans("매운맛의 주성분\n매운맛의 주성분은 알릴이소치오시아네이트이며, 고추냉이를 강판에 갈면 세포가 파괴되면서 매운 맛이 생긴다.").map((h) => h.name), ["매운맛의 주성분"]);
  assert.deepEqual(headingSpans("수분 단백질 지질\n탄수화물\n36.7 5.1 0.2 15.3"), []);
  // A page that holds only a table goes by the table's caption.
  assert.deepEqual(headingSpans("34\n<표 2-1> 고추냉이의 영양성분(100g 기준)\n수분 단백질 지질\n36.7 5.1 0.2").map((h) => [h.name, h.table]), [["고추냉이의 영양성분", true]]);
});

test("the index lists growing words by how often they appear, with the pages they are on", () => {
  const words = indexWords([{ id: "p36", text: "수확 적기에 수확한다. 종자" }, { id: "p42", text: "수확과 조제" }]);
  assert.deepEqual(words, [{ word: "수확", count: 3, documentIds: ["p36", "p42"] }, { word: "종자", count: 1, documentIds: ["p36"] }]);
  assert.equal(indexWords([{ id: "p", text: "수확 종자 온도" }], 2).length, 2);
});

const answer = (id: string, question: string, asked_at: string) => ({ response_id: id, question, asked_at, bed_id: null, zone_scope_mode: "all", selected_zone_ids: [] }) as never;

test("answers to one question are one line, with how often it was asked and the pages they cited", () => {
  const asked = askedQuestions({
    answers: [answer("r1", "수확 시기", "2026-10-01T00:00:00Z"), answer("r2", "수확  시기", "2026-10-03T00:00:00Z")],
    chunks: {
      c1: { document_id: "p36", count: 1, answers: [answer("r1", "수확 시기", "2026-10-01T00:00:00Z")] },
      c2: { document_id: "p42", count: 2, answers: [answer("r2", "수확 시기", "2026-10-03T00:00:00Z"), answer("r3", "연부병 원인", "2026-10-02T00:00:00Z")] },
    },
  } as never);
  assert.deepEqual(asked.map((q) => [q.question, q.answers.map((a) => a.response_id)]), [["수확 시기", ["r2", "r1"]], ["연부병 원인", ["r3"]]]);
  assert.deepEqual([...asked[0].documentIds].sort(), ["p36", "p42"]);
  assert.equal(answersAtHand(asked), 3);
});

test("a question opens its newest answer that is still kept, and none when all are gone", () => {
  const [asked] = askedQuestions({ answers: ["r1", "r2", "r3"].map((id, i) => answer(id, "수확 시기", `2026-10-0${i + 1}T00:00:00Z`)), chunks: {} } as never);
  assert.equal(answerToOpen(asked, () => true)?.response_id, "r3");
  assert.equal(answerToOpen(asked, (id) => id === "r1")?.response_id, "r1");
  assert.equal(answerToOpen(asked, () => false), null);
  const [nameless] = askedQuestions({ answers: [answer(null as never, "수확 시기", "2026-10-01T00:00:00Z")], chunks: {} } as never);
  assert.equal(answerToOpen(nameless, () => true), null);
});

test("parts an answer was given are kept once each, newest first, for the guide asked about", () => {
  const turn = (recordedAt: string, question: string, evidence: { documentId: string | null; excerpt: string; sourceLocator: string | null }[]) => ({ recordedAt, userMessage: { content: question }, evidence }) as never;
  const kept = excerptsOf(["s7"], [
    turn("2026-10-01T00:00:00Z", "먼저", [{ documentId: "s7", excerpt: "같은 글", sourceLocator: "섹션 7" }, { documentId: "other", excerpt: "다른 자료", sourceLocator: null }]),
    turn("2026-10-02T00:00:00Z", "나중", [{ documentId: "s7", excerpt: " 같은 글 ", sourceLocator: "섹션 7" }, { documentId: "s7", excerpt: "  ", sourceLocator: null }]),
  ]);
  assert.deepEqual(kept, [{ documentId: "s7", text: "같은 글", place: "섹션 7", askedAt: "2026-10-02T00:00:00Z", question: "나중" }]);
});

test("a search reply counts only when it is about the words asked for", () => {
  assert.equal(answersSearch(" 연부병  방제 ", { query: "연부병 방제" }), true);
  assert.equal(answersSearch("연부병", { query: "zzqqxx-none" }), false);
  assert.equal(answersSearch("연부병", null), false);
});

test("a word is found where a printed line broke it, and a phrase across white space", () => {
  const set = `연부${WORD_JOIN}병과 연부병, 꽃대 제거`;
  assert.deepEqual(wordSpans(set, "연부병").map((s) => set.slice(s.start, s.end).replace(WORD_JOIN, "")), ["연부병", "연부병"]);
  assert.deepEqual(wordSpans("soft\nrot and Soft Rot", "soft rot").length, 2);
  assert.deepEqual(wordSpans("EC (공급)", "(공급)"), [{ start: 3, end: 7 }]);
  assert.deepEqual(wordSpans(set, "  "), []);
});

test("sentences are found with every searched word and quoted as they are stored", () => {
  const text = "고추냉이는 고온에 약하다. 기온이 25℃ 이상이면 연부\n병이 생기기 쉽다. 겨울에는 잘 견딘다.";
  const display = text.replace("연부\n병", `연부${WORD_JOIN}병`);
  const found = sentencesWith([{ id: "p38", text, display }], "연부병 기온");
  assert.equal(found.length, 1);
  assert.equal(found[0].sentence, "기온이 25℃ 이상이면 연부병이 생기기 쉽다.");
  assert.equal(found[0].quote, "기온이 25℃ 이상이면 연부\n병이 생기기 쉽다.");
  assert.equal(text.slice(found[0].at, found[0].at + found[0].quote.length), found[0].quote);
  assert.deepEqual(sentencesWith([{ id: "p38", text, display }], "수확"), []);
  assert.deepEqual(sentencesWith([{ id: "p38", text, display }], "  "), []);
  // The chapter and page number printed at the head of every page is not a sentence about it.
  const headed = "제2장 고추냉이 39\n고추냉이는 저온성 작물이다.";
  assert.deepEqual(sentencesWith([{ id: "p38", text: headed, display: headed, head: { start: 0, end: 10 } }], "고추냉이").map((s) => s.sentence), ["고추냉이는 저온성 작물이다."]);
});

test("what the library shows is kept in the address and read back; anything unknown is left at its default", () => {
  const at = { guide: "p36", find: "연부병", kind: "farm_sop", use: "paused" as const, sort: "year" as const, reversed: true, thin: true, tab: "answers" as const, show: "found" as const };
  assert.deepEqual(readLibraryAddress(writeLibraryAddress(at)), at);
  assert.deepEqual(writeLibraryAddress(EMPTY_ADDRESS), {});
  assert.deepEqual(readLibraryAddress({ kind: "nonsense", use: "maybe", sort: "price", tab: "map" }), EMPTY_ADDRESS);
  // A tab belongs to an open guide, and a direction to a chosen order.
  assert.deepEqual(writeLibraryAddress({ ...EMPTY_ADDRESS, tab: "about", reversed: true }), {});
  // Found sentences belong to a search; the form that adds a guide stands by itself.
  assert.deepEqual(writeLibraryAddress({ ...EMPTY_ADDRESS, show: "found" }), {});
  assert.equal(readLibraryAddress({ show: "found" }).show, "guide");
  assert.equal(readLibraryAddress({ show: "add" }).show, "add");
});
