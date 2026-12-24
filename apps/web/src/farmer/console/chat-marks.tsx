import type { ReactNode } from "react";
import { AdvisorMarkdown } from "../../AdvisorMarkdown";
import type { CiteRenderer } from "../../AdvisorMarkdown";
import { FarmIcon } from "../FarmIcon";
import { nestedLists } from "./chat-answer";
import type { SheetList } from "./chat-answer";

/** The small parts an answer is set with: a line's bold words, its source numbers, and a row that folds. */

/** One line of an answer with its bold words and, with `cite`, its source numbers where they stand. */
export function InlineText({ text, cite }: { text: string; cite?: CiteRenderer }) {
  // Every second piece is a run of numbers written side by side.
  const numbered = (s: string, key: number): ReactNode => (cite
    ? s.split(/((?:\s*\[\d{1,2}\](?!\())+)/g).map((p, i) => (i % 2 ? cite([...p.matchAll(/\d+/g)].map((m) => Number(m[0])), `${key}-${i}`) : p))
    : s);
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, i) =>
        part.startsWith("**") ? <strong key={i}>{numbered(part.slice(2, -2), i)}</strong> : part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : <span key={i}>{numbered(part, i)}</span>)}
    </>
  );
}

function NestedList({ list, cite }: { list: SheetList; cite: CiteRenderer }) {
  const Tag = list.ordered ? "ol" : "ul";
  return <Tag>{list.items.map((item, i) => <li key={i}><InlineText text={item.text} cite={cite} />{item.inner && <NestedList list={item.inner} cite={cite} />}</li>)}</Tag>;
}

/** The body of a section. A list inside a list keeps its level, which the plain reader would lose. */
export function SheetText({ body, cite }: { body: string; cite: CiteRenderer }) {
  return <>{nestedLists(body).map((run, i) => (typeof run === "string" ? <AdvisorMarkdown key={i} content={run} cite={cite} /> : <NestedList key={i} list={run} cite={cite} />))}</>;
}

/** A source's number where the answer used it: a teal square that opens the source. */
export function CiteMark({ n, name, onPress }: { n: number; name: string; onPress: () => void }) {
  return <button type="button" className="con-chat-cite" aria-label={name} title={name} onClick={onPress}><span>{n}</span></button>;
}

/** A row that opens in place, under the heading the answer gave it. */
export function Fold({ title, note, children, onOpen }: { title: ReactNode; note?: ReactNode; children: ReactNode; onOpen?: () => void }) {
  return (
    <details className="con-chat-fold" onToggle={onOpen ? (e) => { if (e.currentTarget.open) onOpen(); } : undefined}>
      <summary><span>{title}</span>{note && <small>{note}</small>}<FarmIcon name="chevron" /></summary>
      <div>{children}</div>
    </details>
  );
}
