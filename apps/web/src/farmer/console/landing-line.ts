import type { Evidence } from "../../types";
import { answerLines, quotedSource } from "../how-it-works.ts";
import { L } from "../i18n.ts";

/**
 * What the process lines on the introduction say, worked out from the records
 * they are drawn from. Nothing here adds a number or a word of its own: it
 * chooses, shortens and tidies. Plain functions, tested without a browser.
 */

/** What one camera's reading said, in a word: whether the thing asked about is there, not only that it answered. */
export function viewSays(q: { decision: "answer" | "abstain"; alert?: boolean; finding_ko?: string }, present?: boolean | null): string {
  if (q.decision === "abstain") return L("판단 보류", "Undecided");
  // A saved reading keeps the finding it raised instead of the plain yes or no.
  const there = present ?? (q.alert ? true : q.finding_ko ? false : null);
  return there === null ? L("답함", "Answers") : there ? L("있음", "Yes") : L("없음", "No");
}

/**
 * The documents the search itself ranked. A record attached to the question
 * (the crop cycle being asked about) was never searched for: it came without a
 * score, so it has no place in a ranking.
 */
export function searched(documents: readonly Evidence[]): Evidence[] {
  const real = documents.filter((d) => d.score !== null);
  return real.length ? real : [...documents];
}

/** "고추냉이 재배 기술 자료 · 42쪽": the document, and where in it. */
export function sourceParts(source: string): { title: string; at: string | null } {
  const cut = source.lastIndexOf(" · ");
  if (cut < 0) return { title: tidy(source), at: null };
  const tail = source.slice(cut + 3).trim();
  const page = /^(\d+)쪽$/.exec(tail), part = /^섹션\s*(\d+)$/.exec(tail);
  const at = page ? L(`${page[1]}쪽`, `p. ${page[1]}`) : part ? L(`섹션 ${part[1]}`, `section ${part[1]}`) : null;
  return at ? { title: tidy(source.slice(0, cut)), at } : { title: tidy(source), at: null };
}

/** Lists set with middle dots read as lists; a stray emphasis mark from the page it was copied from goes. */
export const tidy = (text: string) => text.replace(/\s*·\s*/g, ", ").replace(/([.!?。])\*+/g, "$1").trim();

/** A figure and its unit stay on one line. */
export const together = (text: string) => text.replace(/(\d) (?=°C|%|L\/min|mS|ppm|hPa|kPa)/g, "$1\u00a0");

/** The words of a question worth looking for in an answer, without the particles that end them. */
export function questionWords(question: string): string[] {
  const words = question.split(/[^가-힣A-Za-z0-9]+/).map((w) => w.replace(/(에서|으로|까지|부터|처럼|보다|하고|이나|의|와|과|는|은|을|를|가|로|에|도|만)$/, "")).filter((w) => w.length >= 2);
  return [...new Set(words)];
}

/** Cuts a list or a sentence that is too long for its box at a comma or a space outside brackets, and says so with "…". */
export function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  let depth = 0, comma = -1, space = -1;
  for (let i = 0; i < max; i += 1) {
    const c = text[i];
    if (c === "(") depth += 1;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && c === ",") comma = i;
    else if (depth === 0 && c === " ") space = i;
  }
  const cut = comma > max * 0.5 ? comma : space > 0 ? space : max;
  return `${text.slice(0, cut)} …`;
}

export type AnswerPart = { text: string; /** Which of the ranked documents the sentence quotes. */ cite: number | null };
/**
 * The two parts of an answer its box has room for: what it read on the site,
 * and what it quotes from a guide. Of a long quotation the sentence nearest to
 * the question is kept, and what was left out before it is marked.
 */
export function answerParts(content: string, question: string, documents: Evidence[], stampOf: (raw: string) => string = (raw) => raw): AnswerPart[] {
  // The list of readings is left out, as it is in the advisor: it gives every value a "range" word, whether the farm set a range or not, and the readings stand beside this figure.
  const lines = answerLines(content, 80).map(stampOf).filter((line) => line.length > 12 && !/^현재 운영 관측\s*:/.test(line)).map((line) => ({ line, cite: quotedSource(line, documents) }));
  const said = lines.find((l) => l.cite === null), quoted = lines.find((l) => l.cite !== null);
  const words = questionWords(question);
  const out: AnswerPart[] = [];
  if (said) out.push({ text: shorten(tidy(said.line), 96), cite: null });
  if (quoted) {
    const bare = tidy(quoted.line.replace(/\s*\([^()]*\)\s*(\[\d+\]\s*)*$/, ""));
    const sentences = bare.split(/(?<=[.!?])\s+/).filter(Boolean);
    const score = (s: string) => words.filter((w) => s.includes(w)).length;
    const best = sentences.reduce((top, s, i) => (score(s) > score(sentences[top]) ? i : top), 0);
    out.push({ text: `${best > 0 ? "… " : ""}${shorten(sentences[best] ?? bare, 150)}`, cite: quoted.cite });
  }
  // In the order the answer gives them.
  return said && quoted && lines.indexOf(quoted) < lines.indexOf(said) ? out.reverse() : out;
}

/** The readings whose names the question asks about first, the rest in the order they came. */
export function askedFirst<T extends { name: string }>(readings: readonly T[], question: string): T[] {
  const words = questionWords(question), asked = (r: T) => Number(words.some((w) => r.name.includes(w)));
  return [...readings].sort((a, b) => asked(b) - asked(a));
}

/**
 * The part of the 0 to 1 scale a confidence and the bar it has to reach are
 * told apart on: from a round figure under both of them up to one, with four
 * or five marks. `at` turns a value into a share of that part.
 */
export function gateScale(confidence: number, bar: number): { from: number; marks: number[]; digits: number; at: (v: number) => number } {
  const short = 1 - Math.min(confidence, bar);
  const span = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find((s) => s >= short * 1.35) ?? 1;
  const step = span / (span === 0.05 || span === 0.5 || span === 1 ? 5 : 4), from = Math.round((1 - span) * 1000) / 1000;
  const marks = Array.from({ length: Math.round(span / step) + 1 }, (_, i) => Math.round((from + i * step) * 10000) / 10000);
  return { from, marks, digits: span <= 0.02 ? 3 : span <= 0.2 ? 2 : 1, at: (v) => Math.max(0, Math.min(1, (v - from) / span)) };
}

/** What the example's new root-zone temperature may be, and what to say about an entry that is not one. */
export function rootZoneEntry(text: string): { value: number; why: null } | { value: null; why: string } {
  const trimmed = text.trim().replace(",", ".");
  if (!trimmed) return { value: null, why: L("새 온도를 적어 주세요.", "Enter the new temperature.") };
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { value: null, why: L("숫자로 적어 주세요.", "Enter a number.") };
  if (value < -10 || value > 60) return { value: null, why: L("-10~60 사이로 적어 주세요.", "Enter a value from -10 to 60.") };
  return { value, why: null };
}
