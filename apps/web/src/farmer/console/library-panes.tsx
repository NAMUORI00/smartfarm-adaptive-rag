import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { uploadKnowledge } from "../../api";
import type { KnowledgeUploadResult } from "../../api";
import type { FarmId } from "../../types";
import { metricReferenceSources } from "../assist-api";
import type { MetricReferenceSources, PassageCitations } from "../assist-api";
import { askedPlace } from "../BookReader";
import type { AskedPlace } from "../BookReader";
import { clipSearch } from "../book-text";
import type { BookPart } from "../book-text";
import { FarmIcon } from "../FarmIcon";
import { count as number } from "../formats";
import { josa, L, term } from "../i18n";
import { scanSuspect, thinOnCultivation } from "../library-entries";
import type { EntryStats, LibraryEntry } from "../library-entries";
import { readableLocator } from "../readable-excerpt";
import { RefNote } from "../RefNote";
import { Switch } from "../Settings";
import { shortStamp, stamp } from "../time-format";
import { whyNot } from "./desk-words";
import { korean } from "./library-list";
import { answersAtHand, answerToOpen, askedQuestions, keptWord, kindWord, pageSpan, partsWord, plainWords } from "./library-model";
import { replaying } from "../replaying";

/** A change to a guide: whether answers use it, or taking it out of the library. */
export type GuideChange = { kind: "use" | "stop" | "remove"; entry: LibraryEntry };

// Which guides the readings' reference boxes quote: one request, kept by the server until a guide changes.
const references = new Map<string, Promise<MetricReferenceSources | null>>();
const referencesOf = (farmId: FarmId) => {
  if (!references.has(farmId)) references.set(farmId, metricReferenceSources(farmId).catch(() => { references.delete(farmId); return null; }));
  return references.get(farmId)!;
};

/** Whether answers use the guide: a switch, or for one still waiting the button that lets them. */
export function UseInAnswers({ entry, busy, onAsk }: { entry: LibraryEntry; busy: boolean; onAsk: (change: GuideChange) => void }) {
  if (entry.state === "needs_review") {
    return <button type="button" className="fm-primary" disabled={busy || entry.status !== "ready"} onClick={() => onAsk({ kind: "use", entry })}>{L("답변에 사용", "Use in answers")}</button>;
  }
  return (
    <span className="con-library-use" title={entry.state === "active" ? L("AI 상담이 이 자료를 찾아 인용합니다.", "The AI advisor searches and cites it.") : L("AI 상담이 이 자료를 찾지 않습니다.", "The AI advisor does not search it.")}>
      <span aria-hidden="true">{L("답변에 사용", "Used in answers")}</span>
      <Switch on={entry.state === "active"} disabled={busy} label={L("답변에 사용", "Used in answers")} onChange={(on) => onAsk({ kind: on ? "use" : "stop", entry })} />
    </span>
  );
}

/** The questions whose answers cited the guide: one line a question, newest first, each opening its last answer while that answer is kept. */
export function GuideAnswers({ citations, failed, onRetry, stats, parts, printed, phone, answerKept, onOpenAnswer, placeOf }: {
  citations: PassageCitations | null;
  /** The answers could not be looked through. */
  failed: boolean;
  onRetry: () => void;
  stats: EntryStats;
  parts: BookPart[];
  printed: boolean;
  /** A narrow screen keeps the question and the count; the rest goes under the question. */
  phone: boolean;
  /** Whether an answer is still in the conversation, and so can be opened. */
  answerKept: (responseId: string) => boolean;
  onOpenAnswer: (asked: AskedPlace) => void;
  placeOf: (asked: AskedPlace) => string | null;
}) {
  if (failed) {
    return (
      <div className="con-empty" role="alert">
        <strong>{L("인용한 답변을 받지 못했습니다.", "Could not load the answers that cited it.")}</strong>
        <button type="button" className="con-btn" onClick={onRetry}>{L("다시 받기", "Try again")}</button>
      </div>
    );
  }
  if (!citations) return <p className="con-empty" role="status">{L("인용한 답변을 찾는 중", "Looking through the answers")}</p>;
  const questions = askedQuestions(citations);
  if (!questions.length) {
    return (
      <p className="con-empty" role="status">
        <strong>{stats.cited ? L("답변 목록이 없습니다.", "The answers are not listed.") : L("아직 인용한 답변이 없습니다.", "No answer has cited it yet.")}</strong>
        {stats.cited > 0 && L(
          `AI 답변이 ${number(stats.cited)}번 인용했습니다.${stats.lastCitedAt ? ` 마지막 인용은 ${stamp(stats.lastCitedAt)}입니다.` : ""}`,
          `AI answers cited it ${number(stats.cited)} ${stats.cited === 1 ? "time" : "times"}.${stats.lastCitedAt ? ` The last time was ${stamp(stats.lastCitedAt)}.` : ""}`,
        )}
      </p>
    );
  }
  const listed = answersAtHand(questions), all = citations.answer_count;
  const open = questions.filter((q) => answerToOpen(q, answerKept)).length;
  // One answer can cite several pages: the list counts each of them, the tab counts the answer once.
  const sums = [
    stats.cited > all ? L(`답변 ${number(all)}개가 합해서 ${number(stats.cited)}번 인용했습니다.`, `${number(all)} answers cited this guide ${number(stats.cited)} times in all.`)
      : all > listed ? L(`답변 ${number(all)}개가 인용했습니다.`, `${number(all)} answers cited this guide.`) : null,
    all > listed ? L(`최근 ${number(listed)}개를 질문별로 모았습니다.`, `The latest ${number(listed)} are listed by question.`) : null,
    open === questions.length ? null : open ? L(`지금 열 수 있는 답변은 ${number(open)}개입니다.`, `${number(open)} can still be opened.`) : L("답변 글은 남아 있지 않습니다.", "The answers themselves are not kept."),
  ].filter(Boolean).join(" ");
  /** The pages or sections cited, by their numbers. */
  const placesOf = (ids: string[]) => pageSpan(parts.filter((p) => ids.includes(p.id) && p.order < Number.MAX_SAFE_INTEGER).map((p) => p.order));
  return (
    <>
      {sums && <p className="con-library-quiet">{sums}</p>}
      <table className="con-table con-library-questions">
        <caption className="con-sr">{L("이 자료를 인용한 답변의 질문", "Questions whose answers cited this guide")}</caption>
        <thead>
          <tr>
            <th scope="col">{L("질문", "Question")}</th>
            {!phone && parts.length > 1 && <th scope="col">{printed ? L("인용한 쪽", "Pages cited") : L("인용한 섹션", "Sections cited")}</th>}
            <th scope="col" className="is-num">{L("답변", "Answers")}</th>
            {!phone && <th scope="col">{L("물은 곳", "Asked about")}</th>}
            {!phone && <th scope="col" className="is-num">{L("최근", "Latest")}</th>}
          </tr>
        </thead>
        <tbody>
          {questions.map((q) => {
            const opens = answerToOpen(q, answerKept), told = opens ?? q.answers[0];
            const pages = parts.length > 1 ? placesOf(q.documentIds) : "";
            const where = placeOf(askedPlace(told)) ?? L("농장 전체", "Whole farm");
            const last = told.asked_at ? shortStamp(told.asked_at) : "";
            const line = (
              <>
                <span lang={korean(q.question)}>{q.question}</span>
                {phone && <small>{[pages && (printed ? L(`${pages}쪽`, `p. ${pages}`) : L(`섹션 ${pages}`, `section ${pages}`)), where, last].filter(Boolean).join(", ")}</small>}
              </>
            );
            return (
              <tr key={q.question} className={opens ? "is-link" : undefined} onClick={opens ? () => onOpenAnswer(askedPlace(opens)) : undefined}>
                <th scope="row">{opens ? <button type="button">{line}</button> : <div>{line}</div>}</th>
                {!phone && parts.length > 1 && <td className="con-num">{pages}</td>}
                <td className="is-num">{number(q.answers.length)}</td>
                {!phone && <td className="con-library-askedat">{where}</td>}
                {!phone && <td className="is-num">{last}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** What the guide is, where its sentences are used beside the readings, how its text was taken from it, and removing the farm's own. */
export function GuideAbout({ farmId, entry, stats, change, busy, onAsk, onApply, onCancel, metricKeys, metricLabel, onOpenReading }: {
  farmId: FarmId;
  entry: LibraryEntry;
  stats: EntryStats;
  change: GuideChange | null;
  busy: boolean;
  onAsk: (change: GuideChange) => void;
  onApply: (change: GuideChange) => void;
  onCancel: () => void;
  metricKeys: string[];
  metricLabel: (key: string) => string;
  onOpenReading: (metricKey: string) => void;
}) {
  const removeButton = useRef<HTMLButtonElement>(null);
  /** The question is put away: the keyboard goes back to the button that asked it. */
  function keep() {
    onCancel();
    requestAnimationFrame(() => removeButton.current?.focus());
  }
  // Null while asked for, false when it could not be asked.
  const [uses, setUses] = useState<{ key: string; places: string[] }[] | null | false>(null);
  useEffect(() => {
    let live = true;
    setUses(null);
    void referencesOf(farmId).then((sources) => {
      if (!live) return;
      setUses(sources ? sources.metrics
        .filter((m) => metricKeys.includes(m.metric))
        .flatMap((m) => {
          const mine = m.passages.filter((p) => p.document_id && entry.documentIds.includes(p.document_id));
          return mine.length ? [{ key: m.metric, places: [...new Set(mine.map((p) => p.location).filter((v): v is string => !!v))] }] : [];
        }) : false);
    });
    return () => { live = false; };
  }, [farmId, entry.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const length = keptWord(entry, stats.chars);
  const rows: [string, ReactNode][] = [
    [L("종류", "Kind"), kindWord(entry.evidenceClass)],
    ...(entry.issuer ? [[L("낸 곳", "Issuer"), <span key="i" lang={korean(entry.issuer)}>{plainWords(entry.issuer)}</span>] as [string, ReactNode]] : []),
    ...(entry.year ? [[L("낸 해", "Year"), String(entry.year)] as [string, ReactNode]] : []),
    ...(entry.type ? [[L("형식", "Format"), plainWords(term(entry.type))] as [string, ReactNode]] : []),
    ...(length ? [[L("분량", "Length"), length] as [string, ReactNode]] : []),
    [L("공개 범위", "Scope"), entry.scope === "private" ? L("농장 전용", "Farm only") : L("공개 자료", "Public")],
    // Any other guide's length is the letters of its text already.
    ...(entry.pages && stats.chars ? [[L("추출한 글", "Extracted text"), L(`${number(stats.chars)}자`, `${number(stats.chars)} characters`)] as [string, ReactNode]] : []),
    ...(entry.updatedAt ? [[L("바뀐 날", "Changed"), stamp(entry.updatedAt)] as [string, ReactNode]] : []),
  ];
  const flags = [
    entry.state === "active" && entry.pausedParts ? L(`${partsWord(entry, entry.pausedParts)}${entry.pages ? "은" : "는"} 답변에 쓰지 않습니다.`, `Answers do not use ${entry.pausedParts} of its ${entry.pages ? "pages" : "sections"}.`) : null,
    stats.emptyParts > 0 ? L(`글이 추출되지 않은 ${entry.pages ? "쪽" : "섹션"}이 ${stats.emptyParts}개 있습니다.`, `${stats.emptyParts} ${entry.pages ? "page" : "section"}${stats.emptyParts === 1 ? " has" : "s have"} no extracted text.`) : null,
    scanSuspect(entry, stats) ? L("쪽당 글자가 매우 적습니다. 스캔한 PDF일 수 있고, 그림 속 글은 읽지 않았습니다.", "Very little text per page. It may be a scanned PDF, and text inside images was not read.") : null,
    thinOnCultivation(stats) ? L("본문에 재배 관련 낱말이 거의 없습니다. 재배 질문의 근거로 맞는지 확인하세요.", "The text carries almost no growing-practice words. Check that it fits growing questions.") : null,
  ].filter((v): v is string => !!v);
  return (
    <div className="con-library-about">
      {flags.length > 0 && <ul className="con-library-flags">{flags.map((f) => <li key={f}>{f}</li>)}</ul>}
      <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <section>
        <h4>{L("측정값 기준에 쓰인 곳", "Used for a reading's range")}</h4>
        {uses === null ? <p role="status">{L("확인하는 중", "Checking")}</p>
          : uses === false ? <p role="status">{replaying() ? L("이 기록에 없습니다.", "Not in this record.") : L("확인하지 못했습니다.", "Could not check.")}</p>
            : !uses.length ? <p>{L("없습니다.", "None.")}</p>
              : (
                <ul className="con-library-readings">
                  {uses.map((u) => (
                    <li key={u.key}>
                      <button type="button" onClick={() => onOpenReading(u.key)}>
                        <b>{metricLabel(u.key)}</b><span>{u.places.map(readableLocator).join(", ")}</span><FarmIcon name="chevron" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
      </section>
      {entry.owned && (
        <section>
          <h4>{L("자료 지우기", "Remove the guide")}</h4>
          {change?.kind === "remove" ? (
            <div className="con-library-confirm" role="alertdialog" aria-label={L("자료 지우기 확인", "Confirm removing the guide")} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); keep(); } }}>
              <p>{L(`'${plainWords(entry.title)}'${josa(entry.title, "을", "를")} 자료실에서 지웁니다. 되돌릴 수 없습니다.`, `'${plainWords(entry.title)}' will be removed from the library. This cannot be undone.`)}</p>
              <div>
                <button type="button" className="con-btn con-library-danger" disabled={busy} onClick={() => onApply(change)}>{L("지우기 확인", "Confirm remove")}</button>
                <button type="button" className="con-btn" autoFocus onClick={keep}>{L("취소", "Cancel")}</button>
              </div>
            </div>
          ) : (
            <div className="con-library-remove">
              <p>{L("우리 농장이 올린 자료입니다. 지우면 답변에도 쓰이지 않습니다.", "Added by this farm. Once removed, answers no longer use it.")}</p>
              <button type="button" ref={removeButton} className="con-btn con-library-danger-line" disabled={busy} onClick={() => onAsk({ kind: "remove", entry })}>{L("자료 지우기", "Remove the guide")}</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** The name a file gives its guide until the farmer writes one. */
const fileTitle = (file: File | null) => file?.name.replace(/\.[^.]+$/, "") ?? "";
/** Adding the farm's own document: farm-only by default, so it never goes to an outside AI unless the farm allows it. */
export function UploadPane({ farmId, lead, onCancel, onDone }: { farmId: FarmId; lead: ReactNode; onCancel: () => void; onDone: (title: string, result: KnowledgeUploadResult) => void | Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState<"private" | "public">("private");
  const [issuer, setIssuer] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scopes: ["private" | "public", string, string][] = [
    ["private", L("농장 전용", "Farm only"), L("우리 농장의 기준과 기록입니다. 설정에서 허용하지 않으면 외부 AI로 보내지 않고 원문 발췌로만 답합니다.", "Your own rules and records. Unless settings allow it, they are not sent to an outside AI and answers only quote them.")],
    ["public", L("공개 자료", "Public"), L("누구나 볼 수 있는 기관 자료나 논문입니다. 외부 AI가 읽고 답할 수 있습니다.", "Published guides or papers anyone can read. The outside AI may read them.")],
  ];
  return (
    <section className="con-library-add" aria-labelledby="con-library-add-title">
      <header className="con-library-readhead">
        {lead}
        <div className="con-library-titles">
          <h3 id="con-library-add-title" tabIndex={-1}>{L("자료 추가", "Add a guide")}</h3>
          <p>{L("올린 자료는 '검토 대기'로 들어갑니다. 내용을 확인하고 '답변에 사용'을 눌러야 AI 답변에 쓰입니다.", "Uploads start as 'To check'. Answers use them after you check them and choose 'Use in answers'.")}</p>
        </div>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!file || !title.trim() || busy) return;
          setBusy(true); setError("");
          uploadKnowledge(farmId, file, scope, { title: title.trim(), issuer, publishedYear: year })
            .then((result) => (result.job?.status === "failed"
              ? setError(L("파일에서 글을 읽지 못했습니다. 글이 든 파일인지 확인하세요.", "No text could be read from the file. Check that it holds text."))
              : onDone(title.trim(), result)))
            .catch((reason) => setError(whyNot(reason)))
            .finally(() => setBusy(false));
        }}
      >
        <label className="con-library-formrow">
          <span>{L("파일", "File")}<small>PDF, DOCX, TXT, MD, CSV</small></span>
          <input type="file" accept=".pdf,.docx,.txt,.md,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv" onChange={(e) => {
            const next = e.target.files?.[0] ?? null;
            if (!title.trim() || title === fileTitle(file)) setTitle(fileTitle(next));
            setFile(next);
          }} />
        </label>
        <label className="con-library-formrow">
          <span>{L("자료 이름", "Title")}</span>
          <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={L("예: 우리 농장 관수 기준", "e.g. Our irrigation rules")} />
        </label>
        <fieldset className="con-library-formrow">
          <legend>{L("공개 범위", "Scope")}</legend>
          <div>
            {scopes.map(([key, name, note]) => (
              <label key={key} className="con-library-scope">
                <input type="radio" name="con-library-scope" checked={scope === key} onChange={() => setScope(key)} />
                <span><b>{name}</b><small>{note}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="con-library-formrow">
          <span>{L("낸 곳", "Issuer")}<small>{L("선택", "Optional")}</small></span>
          <input value={issuer} maxLength={120} onChange={(e) => setIssuer(e.target.value)} />
        </label>
        <label className="con-library-formrow is-short">
          <span>{L("낸 해", "Year")}<small>{L("선택", "Optional")}</small></span>
          <input inputMode="numeric" value={year} maxLength={4} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} />
        </label>
        {error && <p className="con-library-note is-danger" role="alert">{error}</p>}
        <div className="con-library-formacts">
          <button className="fm-primary" disabled={!file || !title.trim()} aria-disabled={busy || undefined}>{busy ? L("올리는 중", "Uploading") : L("올리기", "Upload")}</button>
          <button type="button" className="con-btn" onClick={onCancel}>{L("취소", "Cancel")}</button>
        </div>
        <RefNote kind="standards" compact />
      </form>
    </section>
  );
}

/** One sentence found in a guide's text. */
export type FoundLine = { key: string; entry: LibraryEntry; documentId: string; quote: string; sentence: string; place: string | null };
export type FoundState = {
  state: "loading" | "ready";
  /** The sentences listed, and how many were found: a common word is in more than a list can hold. */
  lines: FoundLine[];
  total: number;
  /** Where the sentences were looked for: every guide's text, or only the guides named (their text was at hand). */
  scope: "all" | { guides: string[] };
};
/** Sentences in the guides' text that carry the searched words, gathered under their guides; says where it looked when it could not look everywhere. */
export function FoundPane({ query, found, lead, onOpen }: { query: string; found: FoundState; lead: ReactNode; onOpen: (line: FoundLine) => void }) {
  const byGuide = new Map<string, { entry: LibraryEntry; lines: FoundLine[] }>();
  for (const line of found.lines) byGuide.set(line.entry.id, { entry: line.entry, lines: [...(byGuide.get(line.entry.id)?.lines ?? []), line] });
  const n = found.total, listed = found.lines.length;
  const scope = found.scope;
  return (
    <section className="con-library-foundpane" aria-labelledby="con-library-found-title">
      <header className="con-library-readhead">
        {lead}
        <div className="con-library-titles">
          <h3 id="con-library-found-title" tabIndex={-1}>{found.state === "loading" ? L("본문에서 찾는 중", "Searching the text")
            : n || scope === "all" ? L(`본문에서 찾은 문장 ${number(n)}개`, `${number(n)} ${n === 1 ? "sentence" : "sentences"} in the text`)
              // Only some of the text was looked through, or none of it: that is not "none found".
              : scope.guides.length ? L("찾아본 본문에는 없습니다", "Not in the text that was searched") : L("본문은 찾아보지 못했습니다", "The text could not be searched")}</h3>
          <p role="status">
            {found.state === "loading" ? <q>{query}</q>
              : scope === "all" ? (n ? L(`모든 자료의 본문에서 '${query}'${josa(query, "을", "를")} 찾았습니다.`, `Every guide's text was searched for '${query}'.`) : L("모든 자료의 본문에서 찾지 못했습니다. 낱말을 줄이거나 바꿔 보세요.", "Nothing in any guide's text. Try fewer or other words."))
                : scope.guides.length
                  ? L(`${scope.guides.join(", ")}의 본문만 찾아보았습니다. 다른 자료의 본문은 찾아보지 못했습니다.`, `Only the text of ${scope.guides.join(", ")} was searched. The other guides' text could not be searched.`)
                  : L("자료 목록은 제목, 낸 곳, 요약에서 찾은 것입니다.", "The list shows guides found by title, issuer and summary.")}
            {n > listed && L(` 앞의 ${number(listed)}개만 보입니다.`, ` The first ${number(listed)} are listed.`)}
          </p>
        </div>
      </header>
      <div className="con-library-scroll">
        {[...byGuide.values()].map(({ entry, lines }) => (
          <section key={entry.id} className="con-library-foundguide">
            <h4 lang={korean(entry.title)}>{plainWords(entry.title)}</h4>
            <ul>
              {lines.map((line) => (
                <li key={line.key}>
                  <button type="button" data-found={line.key} onClick={() => onOpen(line)}>
                    <span className="con-library-foundplace">{line.place ? readableLocator(line.place) : ""}</span>
                    <span lang={korean(line.sentence)}>{highlight(line.sentence, query)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

/** The searched words marked in a found sentence. */
function highlight(sentence: string, query: string) {
  const words = clipSearch(query).split(/\s+/).filter((w) => w.length > 0).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return sentence;
  const parts = sentence.split(new RegExp(`(${words.join("|")})`, "gi"));
  return parts.map((part, i) => (i % 2 === 1 ? <mark key={i} className="con-library-mark is-find">{part}</mark> : part));
}
