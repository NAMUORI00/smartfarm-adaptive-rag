import { useState } from "react";
import type { AdvisorTurn, Evidence } from "../../types";
import type { EvidenceSourceGroup } from "../../evidence-library";
import { passagePlaces } from "../doc-reader";
import type { ReaderTarget } from "../DocReader";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { evidenceTitle, readableExcerpt, readableLocator } from "../readable-excerpt";
import { plainMarks, zonesIn } from "./chat-answer";
import { foreign } from "./tongue";
import { isDocument, ownRecord } from "./chat-readings";

/** The numbered sources under an answer, and the passages the AI was given from each. */

export type NumberedSource = { n: number; group: EvidenceSourceGroup; document: boolean };

export const isLive = (g: EvidenceSourceGroup) => !isDocument(g) && g.passages.some((p) => p.sourceKind === "private_simulation");
const placesOf = (g: EvidenceSourceGroup) => (isDocument(g) ? passagePlaces(g.passages.map((p) => p.sourceLocator ?? p.locator)) : null);
export const sourceName = (g: EvidenceSourceGroup) => plainMarks(evidenceTitle(g.title));
/** "고추냉이 재배 기술, 34, 36쪽" */
export function sourceLabel(g: EvidenceSourceGroup): string {
  const name = sourceName(g), where = placesOf(g);
  return where && !name.includes(where) ? `${name}, ${where}` : name;
}

/** The reader's view of one source: every passage of it the answer used, opening at `at`. */
export function sourceTarget(turn: AdvisorTurn, g: EvidenceSourceGroup, at?: Evidence): ReaderTarget {
  const passages = g.passages.filter((p) => p.documentId);
  return {
    passages: passages.map((p) => ({ documentId: p.documentId!, chunkId: p.id, text: p.excerpt, kind: "read" as const })),
    start: at ? Math.max(0, passages.indexOf(at)) : 0,
    responseId: turn.responseId ?? null,
  };
}

const LONG = 190;
/** One passage as the AI read it, a few lines at first. */
function Passage({ p, turn, own, zoneLabel }: { p: Evidence; turn: AdvisorTurn; own: boolean; zoneLabel: (id: string) => string }) {
  const [whole, setWhole] = useState(false);
  const text = plainMarks(readableExcerpt(own ? ownRecord(p.excerpt, turn) : p.excerpt, zonesIn(p.excerpt, zoneLabel))).replace(/\s*\n\s*/g, " ");
  const long = text.length > LONG;
  return (
    <li>
      <small>{plainMarks(readableLocator(p.sourceLocator ?? p.locator))}</small>
      <p lang={foreign(text)}>{long && !whole ? `${text.slice(0, LONG).trimEnd()}…` : text}</p>
      {long && <button type="button" className="con-chat-textbtn" aria-expanded={whole} onClick={() => setWhole((v) => !v)}>{whole ? L("줄여 보기", "Show less") : L("이어서 보기", "Read on")}</button>}
    </li>
  );
}

export function SourceRow({ s, turn, opened, onOpen, onPeek, zoneLabel }: {
  s: NumberedSource;
  turn: AdvisorTurn;
  /** The passages are unfolded under the row. */
  opened: boolean;
  /** Opens the document in the reader. Absent for the farm's own records. */
  onOpen?: () => void;
  onPeek: () => void;
  zoneLabel: (id: string) => string;
}) {
  const r = s.group.representative;
  const name = sourceName(s.group);
  // A title that already says where in the source it is does not say it twice.
  const facts = [r.issuer, r.publishedYear, placesOf(s.group)].filter(Boolean).map((x) => plainMarks(String(x))).filter((x) => !name.includes(x)).join(", ") || (s.document ? "" : plainMarks(readableLocator(r.locator)));
  const body = <><i className="con-chat-n" aria-hidden="true">{s.n}</i><span><b lang={foreign(name)}>{name}</b>{facts && <small lang={foreign(facts)}>{facts}</small>}</span></>;
  const url = r.sourceUrl && /^https?:/.test(r.sourceUrl) ? r.sourceUrl : null;
  return (
    <li data-source={s.n}>
      <div className="con-chat-src">
        {onOpen ? <button type="button" className="con-chat-src-open" aria-label={L(`근거 ${s.n}: ${name}, 원문 보기`, `Source ${s.n}: ${name}, open the original`)} onClick={onOpen}>{body}</button> : <div className="con-chat-src-open">{body}</div>}
        <button type="button" className="con-chat-peek" aria-expanded={opened} aria-label={L(`근거 ${s.n}에서 AI가 읽은 부분`, `What the AI read from source ${s.n}`)} title={L("AI가 읽은 부분", "What the AI read")} onClick={onPeek}><FarmIcon name="chevron" /></button>
      </div>
      {opened && (
        <div className="con-chat-read">
          <ul>{s.group.passages.map((p) => <Passage key={p.id} p={p} turn={turn} own={!s.document} zoneLabel={zoneLabel} />)}</ul>
          {!onOpen && url && <a className="con-chat-out" href={url} target="_blank" rel="noreferrer">{L("펴낸 곳에서 보기", "See it at the publisher")}<FarmIcon name="external" /></a>}
        </div>
      )}
    </li>
  );
}
