import type { ReactNode } from "react";
import { runningHead } from "../book-text";
import { segments } from "../doc-reader";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import type { Mark, Span } from "../doc-reader";
import { korean } from "./library-list";
import { headingSpans, readingText, unwrapped } from "./library-model";
import type { Heading } from "./library-model";

/** A stored page ready to be set: its text, the text as it is read, its headings and its running head. */
export type PageSetting = { text: string; display: string; headings: Heading[]; head: Span | null };

/** A printed page (a PDF) is read as paragraphs and its headings are found; a web page or a plain file is read without its wrapped line ends. */
export function settingOf(text: string, printed: boolean): PageSetting {
  const display = printed ? readingText(text) : unwrapped(text);
  return { text, display, headings: printed ? headingSpans(display) : [], head: printed ? runningHead(text) : null };
}

/** A part of a guide the AI was given, shown as it was given when the guide's own text is not at hand. */
export function GivenPart({ head, note, text, printed, level, asked }: { head: string; note?: string | null; text: string; printed: boolean; level: 3 | 4; asked?: { question: string; at: string | null } }) {
  return (
    <div className="con-library-text con-library-chunk is-cited" lang={korean(text)}>
      <p className="con-library-citedby"><b>{head}</b> {note}</p>
      {typeset(settingOf(text.trim(), printed), [], { level })}
      {asked && <p className="con-library-asked" lang={korean(asked.question)}><b>{L("질문", "Asked")}</b> {asked.question} {asked.at && <span>{shortStamp(asked.at)}</span>}</p>}
    </div>
  );
}

/** A line shorter than this is a line of its own (a caption, a table's cell), not a paragraph. */
const SHORT = 36;

/**
 * A stretch of a page as paragraphs, headings and its running head, with the
 * marks kept on the letters they were measured on. `level` is the heading level
 * next under what the page stands in; `numberOf` numbers the places looked for,
 * so the screen can step through them.
 */
export function typeset(page: PageSetting, marks: Mark[], { level, from = 0, to = page.display.length, numberOf }: { level: 3 | 4 | 5; from?: number; to?: number; numberOf?: (at: number) => number | undefined }): ReactNode[] {
  const Head = `h${level}` as const;
  const segs = segments(page.text, page.head ? [{ ...page.head, kind: "runhead" }, ...marks] : marks);
  const stretch = (a: number, b: number) => segs.filter((s) => s.end > a && s.start < b).map((s) => {
    const start = Math.max(s.start, a);
    const words = page.display.slice(start, Math.min(s.end, b));
    return s.kind ? <mark key={start} className={`con-library-mark is-${s.kind}`} data-find={numberOf?.(start)}>{words}</mark> : <span key={start}>{words}</span>;
  });
  const out: ReactNode[] = [];
  let at = from;
  for (const line of page.display.slice(from, to).split("\n")) {
    const start = at, end = at + line.length;
    at = end + 1;
    if (!line.trim()) continue;
    const heading = page.headings.findIndex((h) => h.start >= start && h.end <= end);
    if (page.head && start <= page.head.start && page.head.end <= end) out.push(<p key={start} className="is-runhead">{stretch(start, end)}</p>);
    else if (heading >= 0) {
      out.push(<Head key={start} className="con-library-heading" data-heading={heading}>{stretch(start, end)}</Head>);
      // Taken out of a PDF, a table is a run of words and numbers: which number belongs to which word is lost.
      if (page.headings[heading].table) out.push(<p key={`${start}-cells`} className="con-library-cells">{L("표의 칸 구분이 남아 있지 않습니다. 값은 원문에서 확인해야 합니다.", "The table's columns were not kept. Check its values in the source.")}</p>);
    }
    else out.push(<p key={start} className={line.trim().length < SHORT ? "is-line" : undefined}>{stretch(start, end)}</p>);
  }
  return out;
}
