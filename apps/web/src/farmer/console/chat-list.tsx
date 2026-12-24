import type { AdvisorTurn } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import { answerState, stateWord } from "./chat-answer";
import { foreign } from "./tongue";
import { askedAt, saysAll } from "./chat-past";
import { basisAt } from "./chat-readings";

/** So many rows are looked over at a glance; a longer list can be searched. */
const GLANCE = 8;

/** Earlier questions as rows of a log: what was asked, where and when. A row opens its answer in place. */
export function PastList({ turns, questionLabel, zoneLabel, placeOf, onOpen, words = "", setWords }: {
  turns: readonly AdvisorTurn[];
  questionLabel: (question: string) => string;
  zoneLabel: (id: string) => string;
  /** The farm's own name for where a question was asked. */
  placeOf?: (turn: AdvisorTurn) => string | null;
  onOpen: (turn: AdvisorTurn) => void;
  /** What the list is searched for. The panel keeps it, so an answer opened from the list leads back to the same rows. */
  words?: string;
  setWords?: (words: string) => void;
}) {
  const row = (t: AdvisorTurn) => {
    const asked = t.userMessage?.content ?? "";
    return { t, asked, name: questionLabel(asked), where: placeOf?.(t) ?? askedAt(t, zoneLabel), at: shortStamp(basisAt(t)) };
  };
  const wanted = setWords && turns.length > GLANCE ? words.trim() : null;
  const rows = turns.map(row).filter((r) => !wanted || saysAll([r.name, r.asked, r.where, r.at], wanted));
  return (
    <>
      {wanted !== null && (
        <div className="con-chat-find">
          <label className="con-field">
            <FarmIcon name="search" /><span className="con-sr">{L("질문이나 자리로 찾기", "Find by question or place")}</span>
            <input type="search" value={words} placeholder={L("질문이나 자리로 찾기", "Find by question or place")} onChange={(e) => setWords?.(e.target.value)} />
          </label>
          <p className="con-sr" role="status">{wanted && L(`${rows.length}건 찾음`, `${rows.length} found`)}</p>
          {!rows.length && <p className="con-chat-none">{L("맞는 상담이 없습니다.", "Nothing earlier matches.")}</p>}
        </div>
      )}
      <ul className="con-chat-past">
        {rows.map(({ t, asked, name, where, at }) => {
          const state = answerState(t);
          return (
            <li key={t.id}>
              <button type="button" data-turn={t.id} title={name !== asked ? asked : undefined} onClick={() => onOpen(t)}>
                <b lang={foreign(name)}>{name}</b>
                <span>{where}<time dateTime={basisAt(t) ?? undefined}>{at}</time>{state === "ask" && <em>{stateWord(state)}</em>}</span>
                <FarmIcon name="chevron" />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
