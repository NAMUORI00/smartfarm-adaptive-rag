import { useEffect, useLayoutEffect, useState } from "react";
import type { MouseEvent, RefObject } from "react";
import { VoiceButton, voiceSupported } from "../CaptureAssist";
import type { ReaderTarget } from "../DocReader";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { RefNote } from "../RefNote";
import { LONGEST, spoken } from "./chat-answer";
import { foreign } from "./tongue";
import type { PickGuide } from "./chat-guides";
import { saysAll } from "./chat-past";
import { onePress } from "./press-once";

/** Seconds since `since` began, counted only while it is set. */
export function useSeconds(since: string | null): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (since === null) return;
    const from = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - from) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return seconds;
}

/**
 * While an answer is written. The server says only that it is at work, so the
 * three things it does are named in their order and none is claimed as done.
 */
export function Working({ since }: { since: string }) {
  const seconds = useSeconds(since);
  return (
    <div className="con-chat-working">
      <p><b>{L("답을 쓰고 있습니다", "Writing the answer")}</b><span aria-hidden="true">{L(`${seconds}초`, `${seconds} s`)}</span></p>
      <i aria-hidden="true" />
      <ol aria-label={L("답이 나오기까지", "What happens before the answer")}>
        <li>{L("센서 값 확인", "Read the sensors")}</li><li>{L("자료 찾기", "Find guides")}</li><li>{L("답 쓰기", "Write")}</li>
      </ol>
    </div>
  );
}

/** The guides that can be named for the next question; none chosen means the advisor finds them itself. */
export function SourcePicker({ guides, chosen, setChosen, loading, onOpenSource, onOpenLibrary }: {
  guides: PickGuide[];
  chosen: string[];
  setChosen: (update: (ids: string[]) => string[]) => void;
  loading: boolean;
  onOpenSource?: (target: ReaderTarget) => void;
  onOpenLibrary: () => void;
}) {
  const [query, setQuery] = useState("");
  const found = guides.filter((g) => saysAll([g.name, g.about], query.trim()));
  return (
    <div className="con-chat-pick">
      <p className="con-chat-hint">{L("고르지 않으면 알맞은 자료를 찾아 답합니다.", "With none chosen, suitable guides are found automatically.")}</p>
      <label className="con-field">
        <FarmIcon name="search" /><span className="con-sr">{L("자료 이름이나 기관으로 찾기", "Find by title or publisher")}</span>
        <input type="search" value={query} placeholder={L("자료 이름이나 기관으로 찾기", "Find by title or publisher")} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {loading && !guides.length && <p className="con-chat-none" role="status">{L("자료 목록을 받는 중입니다.", "Loading the list of guides.")}</p>}
      {!loading && !guides.length && <p className="con-chat-none">{L("고를 수 있는 자료가 없습니다.", "There are no guides to choose from.")}</p>}
      {guides.length > 0 && !found.length && <p className="con-chat-none">{L("맞는 자료가 없습니다.", "No guide matches.")}</p>}
      <ul>
        {found.slice(0, 40).map((g) => (
          <li key={g.id}>
            <label>
              <input type="checkbox" checked={g.documentIds.every((id) => chosen.includes(id))} onChange={(e) => setChosen((ids) => (e.target.checked ? [...new Set([...ids, ...g.documentIds])] : ids.filter((id) => !g.documentIds.includes(id))))} />
              <span><b lang={foreign(g.name)}>{g.name}</b><small lang={foreign(g.about)}>{g.about}</small></span>
            </label>
            {onOpenSource && <button type="button" className="con-chat-textbtn" aria-label={L(`${g.name} 보기`, `Read ${g.name}`)} onClick={() => onOpenSource({ passages: [{ documentId: g.first, kind: "quote", text: null }] })}>{L("보기", "Read")}</button>}
          </li>
        ))}
      </ul>
      {found.length > 40 && <p className="con-chat-hint">{L(`앞의 40건입니다. 이름으로 찾으면 나머지 ${found.length - 40}건도 나옵니다.`, `The first 40. Search by title for the other ${found.length - 40}.`)}</p>}
      <button type="button" className="con-chat-textbtn" onClick={onOpenLibrary}>{L("자료를 더하거나 빼려면 자료실로", "Add or remove guides in the library")}</button>
    </div>
  );
}

export type Suggestion = { id: string; label: string; question: string };

/** The foot of the panel: questions to ask from here, the guides chosen for the next one, and the box to write in. */
export function Composer({ inputRef, suggestions, note, rows, showTitles, busy, question, setQuestion, onSend, chosen, onDrop, onPhoto, onSources, sourcesOpen, photoOpen }: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  suggestions: Suggestion[];
  /** Said in their place where there is nothing to suggest. */
  note: string | null;
  /** Full rows while there is room for them; one line of words under an answer. */
  rows: boolean;
  showTitles: boolean;
  busy: boolean;
  question: string;
  setQuestion: (value: string | ((now: string) => string)) => void;
  onSend: (question: string) => void;
  chosen: Pick<PickGuide, "id" | "name">[];
  onDrop: (id: string) => void;
  onPhoto: () => void;
  onSources: () => void;
  photoOpen: boolean;
  sourcesOpen: boolean;
}) {
  const [voiced, setVoiced] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  // The box grows with the question, up to five lines.
  useLayoutEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = "auto";
    if (box.scrollHeight) box.style.height = `${Math.min(box.scrollHeight, 132)}px`;
  }, [question, inputRef]);
  // An answer that fails at once puts the question back in the box, under a finger that is still pressing.
  const [press] = useState(() => onePress());
  const send = () => { if (question.trim() && press(question.trim()) && !busy) { setVoiced(false); onSend(question); } };
  // A chip taken off by key takes its button along: the keyboard goes on to the chip beside it, or to the box.
  const drop = (e: MouseEvent<HTMLButtonElement>, id: string) => {
    const chip = e.currentTarget.closest("li"), beside = chip?.nextElementSibling ?? chip?.previousElementSibling;
    if (e.detail === 0) (beside?.querySelector<HTMLElement>("button") ?? inputRef.current)?.focus();
    onDrop(id);
  };
  return (
    <div className="con-chat-foot">
      {suggestions.length > 0 && (
        <div className={`con-chat-asks ${rows ? "is-rows" : ""}`} role="group" aria-label={L("추천 질문", "Suggested questions")}>
          {suggestions.map((s) => (
            <button type="button" key={s.id} disabled={busy} title={showTitles ? s.question : undefined} onClick={() => { if (press(s.question)) onSend(s.question); }}>{s.label}{rows && <FarmIcon name="chevron" />}</button>
          ))}
        </div>
      )}
      {!suggestions.length && note && <p className="con-chat-note" role="note">{note}</p>}
      {chosen.length > 0 && (
        <ul className="con-chat-chosen" aria-label={L("이번 질문에 쓸 자료", "Guides for this question")}>
          {chosen.slice(0, 3).map((g) => (
            <li key={g.id}><FarmIcon name="book" /><span title={g.name} lang={foreign(g.name)}>{g.name}</span><button type="button" aria-label={L(`${g.name} 빼기`, `Remove ${g.name}`)} title={L("빼기", "Remove")} onClick={(e) => drop(e, g.id)}><FarmIcon name="close" /></button></li>
          ))}
          {chosen.length > 3 && <li><button type="button" className="con-chat-textbtn" onClick={onSources}>{L(`외 ${chosen.length - 3}건`, `and ${chosen.length - 3} more`)}</button></li>}
        </ul>
      )}
      {voiced && question.trim() && <RefNote kind="voice" compact />}
      {voiceError && <p className="con-chat-voice-error" role="status">{voiceError}</p>}
      {busy && question.trim() && <p className="con-chat-note" role="status">{L("지금 쓰는 답이 끝나면 이 질문을 보낼 수 있습니다.", "This can be sent once the answer being written is done.")}</p>}
      <form className="con-chat-box" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <label>
          <span className="con-sr">{L("질문", "Your question")}</span>
          <textarea
            ref={inputRef} rows={1} value={question} maxLength={LONGEST} placeholder={L("질문을 적으세요", "Write a question")}
            onChange={(e) => { setQuestion(e.target.value); if (!e.target.value) setVoiced(false); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!e.repeat) send(); } }}
          />
        </label>
        <div>
          <button type="button" className="con-chat-tool" aria-pressed={photoOpen} onClick={onPhoto}><FarmIcon name="camera" />{L("사진 확인", "Photo")}</button>
          <button type="button" className="con-chat-tool" aria-pressed={sourcesOpen} onClick={onSources}><FarmIcon name="book" />{L("자료 고르기", "Guides")}</button>
          {voiceSupported() && <span className="con-chat-voice"><VoiceButton onText={(t) => { setQuestion((now) => spoken(now, t)); setVoiced(true); inputRef.current?.focus(); }} onError={setVoiceError} label={L("말로 묻기", "Ask by voice")} /></span>}
          <button type="submit" className="fm-primary" disabled={busy || !question.trim()}>{L("보내기", "Send")}</button>
        </div>
      </form>
    </div>
  );
}
