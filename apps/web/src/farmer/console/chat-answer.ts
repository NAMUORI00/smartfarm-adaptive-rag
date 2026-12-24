import type { AdvisorTurn } from "../../types";
import { cut } from "../book-text.ts";
import { getLang, L } from "../i18n.ts";
import { foreign, isKorean } from "./tongue.ts";

/**
 * A written answer taken apart, so a person on the floor meets it in the order
 * they need it: what it comes to, what to do there, how to manage it, and
 * everything else one press away under the heading the answer gave it.
 * Nothing is reworded and nothing is dropped; only the order changes.
 */
export type SectionKind = "conclusion" | "judgement" | "do" | "method" | "cause" | "observed" | "limit" | "other";
export type AnswerSection = { title: string | null; kind: SectionKind; body: string };
export type TodoList = { title: string | null; before: string; items: string[]; after: string };
export type AnswerPlan = {
  /** What the answer comes to. */
  lead: AnswerSection | null;
  /** Work on site, one line each. */
  todo: TodoList | null;
  /** Standing instructions, read in full. */
  open: AnswerSection[];
  /** The rest, folded under its own heading. */
  more: AnswerSection[];
};

// The first pattern that fits a heading names it, so "근거와 한계" is a limit and "회복 확인 기준과 대기" a method.
const KINDS: [SectionKind, RegExp][] = [
  ["limit", /한계|추정|주의할 점|limitation|estimate|caveat/i],
  ["conclusion", /^(?:결론|요약|conclusion|summary)/i],
  ["do", /확인할 일|할 일|점검 순서|점검 방법|조치 순서|field check|what to (?:check|do)|next steps?/i],
  ["method", /확인 기준|회복 확인|대기|기다릴|관리 방법|recovery check|waiting time|management/i],
  ["cause", /원인|\bcauses?\b/i],
  ["judgement", /^(?:판단|judge?ment|assessment)/i],
  ["observed", /현황|관측|현재 상태|observed|observations?|current (?:status|state)|readings?/i],
];
export function sectionKind(title: string | null): SectionKind {
  if (!title) return "other";
  return KINDS.find(([, pattern]) => pattern.test(title.trim()))?.[0] ?? "other";
}

/** The answer cut at its main headings; deeper headings stay inside their section. */
export function answerSections(content: string): AnswerSection[] {
  const lines = content.replace(/\r/g, "").split("\n");
  const depth = (line: string) => line.trim().match(/^(#{1,4})\s+\S/)?.[1].length ?? 0;
  const depths = lines.map(depth).filter(Boolean);
  const main = depths.length ? Math.min(...depths) : 0;
  const heading = (line: string): string | null => {
    const t = line.trim();
    if (main) return depth(line) === main ? t.replace(/^#+\s+/, "").replace(/\*\*/g, "").trim() : null;
    // An answer without "#" marks its parts with a line in bold.
    return t.match(/^\*\*([^*]+)\*\*:?$/)?.[1].trim() ?? null;
  };
  const out: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }];
  for (const line of lines) {
    const title = heading(line);
    if (title !== null) out.push({ title, lines: [] });
    else out[out.length - 1].lines.push(line);
  }
  return out
    .map((s) => ({ title: s.title, kind: sectionKind(s.title), body: s.lines.join("\n").trim() }))
    .filter((s) => s.body);
}

const ITEM = /^(?:\d+[.)]|[-*•])\s+(.+)$/;

/** The first list of a section, with what stands before and after it. Null when the section has none. */
export function firstList(body: string): { before: string; items: string[]; after: string } | null {
  const lines = body.split("\n");
  const start = lines.findIndex((l) => ITEM.test(l.trim()));
  if (start < 0) return null;
  const items: string[] = [];
  let end = start;
  for (let i = start; i < lines.length; i += 1) {
    const text = lines[i].trim();
    const item = text.match(ITEM);
    if (item) { items.push(item[1]); end = i + 1; }
    // A wrapped line belongs to its item; a blank line may stand between two items.
    else if (text && /^\s{2,}\S/.test(lines[i])) { items[items.length - 1] += ` ${text}`; end = i + 1; }
    else if (text) break;
  }
  return { before: lines.slice(0, start).join("\n").trim(), items, after: lines.slice(end).join("\n").trim() };
}

/** A list of work written back as the text it came from, for an answer that is only read. */
export const listText = (t: TodoList) => [t.before, t.items.map((x, i) => `${i + 1}. ${x}`).join("\n"), t.after].filter(Boolean).join("\n\n");

const LEAD_ORDER: SectionKind[] = ["conclusion", "judgement", "method", "observed", "other", "cause", "limit"];

/**
 * The order of an answer. `told` says which section only repeats the table of
 * readings under the answer; that one is left to the table.
 */
export function planAnswer(content: string, told: (section: AnswerSection) => boolean = () => false): AnswerPlan {
  const sections = answerSections(content).filter((s) => !told(s));
  const work = sections.find((s) => s.kind === "do" && firstList(s.body));
  const list = work ? firstList(work.body) : null;
  const rest = sections.filter((s) => s !== work);
  const lead = LEAD_ORDER.map((kind) => rest.find((s) => s.kind === kind)).find(Boolean) ?? null;
  const others = rest.filter((s) => s !== lead);
  return {
    lead,
    todo: work && list ? { title: work.title, ...list } : null,
    open: others.filter((s) => s.kind === "method" || s.kind === "do"),
    more: others.filter((s) => s.kind !== "method" && s.kind !== "do"),
  };
}

const CITES = /\s*\[(\d{1,2})\](?!\()/g;

/** A line and the source numbers written in it, apart, so the line can be ticked and the numbers pressed. */
export function splitCites(text: string): { text: string; cites: number[] } {
  return { text: text.replace(CITES, "").trim(), cites: [...new Set([...text.matchAll(CITES)].map((m) => Number(m[1])))] };
}

/** Every source number the answer names. */
export function citedNumbers(content: string): Set<number> {
  return new Set([...content.matchAll(CITES)].map((m) => Number(m[1])));
}

/**
 * One word written in two halves ("흡·배기구") takes a slash. This comes before
 * the shared wording, which reads every middle dot as the comma of a list. The
 * joiner after the slash keeps the halves on one line.
 */
export function pairMarks(text: string): string {
  return text.replace(/(^|[^가-힣A-Za-z0-9])([가-힣])[·・](?=[가-힣])/gm, "$1$2/\u2060");
}

/**
 * The screen's punctuation: a middle dot between words is a comma, between a
 * single syllable and its pair a slash, inside a unit a space; a long dash is
 * a comma.
 */
export function plainMarks(text: string): string {
  return pairMarks(text.replace(/[ \t]+[·・][ \t]+/g, ", "))
    .replace(/([A-Za-zµμ⁻⁰-⁹²³])[·・](?=[A-Za-zµμ])/g, "$1 ")
    .replace(/[·・]/g, ", ")
    // A dash alone in a table cell means "no value", not a pause in a sentence.
    .replace(/(^|\|)[ \t]*—[ \t]*(?=\||$)/gm, "$1 - ")
    .replace(/[ \t]*—[ \t]*/g, ", ")
    // Dates read as they do on the rest of the screen.
    .replace(/\b(20\d\d)-(\d\d)-(\d\d)\b(?!T)/g, "$1.$2.$3")
    // A number and its unit stay on one line.
    .replace(/(\d) (?=°C|%|ppm\b|dS\/m|mS\/cm|W\/m²|m\/s|L\/min|bar\b)/g, "$1\u00a0");
}

// What the farm's own server sets around the sentences it quotes. The lines are
// the same in every such answer, so they are the program's words: they read in
// the screen's language and without its inner terms.
const FRAME: [RegExp, (found: string) => string][] = [
  [/^재배 자료에는 이렇게 나옵니다\.$/, () => L("재배 자료에는 이렇게 나옵니다.", "The growing guides say, in Korean:")],
  [/^센서 원시값과 관측 시각을 확인합니다\.$/, () => L("센서가 보낸 값과 측정 시각을 확인합니다.", "Check the sensor's raw value and when it was read.")],
  [/^최근 관수·냉각·환기 작업 이력을 대조합니다\.$/, () => L("최근 관수, 냉각, 환기 작업 이력을 대조합니다.", "Compare it with the recent irrigation, cooling and ventilation work.")],
  [/^수치 조치 전 연결된 원문에서 적용 범위를 확인합니다\.$/, () => L("수치 조치 전 연결된 원문에서 적용 범위를 확인합니다.", "Before acting on a number, check in the linked source where it applies.")],
  [/^검색된 근거: (.+)\. 판단의 문장은 원문에서 그대로 옮겼으며, 현재 답변은 검색 결과를 정리한 로컬 요약입니다\.$/, (found) => {
    // A name that already ends with its place in the source does not say it twice.
    const names = found.replace(/( · ([^()]+)) \(\2\)/g, "$1");
    return L(`찾은 자료: ${names}. 판단의 문장은 원문에서 그대로 옮겼으며, 이 답은 농장 서버가 찾은 자료를 정리한 글입니다.`, `Sources found: ${names.replace(/본문 구간 (\d+)/g, "passage $1")}. The sentences of the assessment are copied from them word for word; this answer is the farm server's own summary of what it found.`);
  }],
];
/** One of the server's fixed lines in the screen's words; any other line as it is. */
export function frameLine(line: string): string {
  const [, mark, text] = line.match(/^(\s*(?:(?:\d+[.)]|[-*•])\s+)?)(.*)$/)!;
  for (const [pattern, say] of FRAME) {
    const m = text.trim().match(pattern);
    if (m) return mark + say(m[1] ?? "");
  }
  return line;
}

/** How a text names the zones: a Korean one keeps their Korean names on the English screen too. */
export function zonesIn(text: string, zoneLabel: (id: string) => string): (id: string) => string {
  return foreign(text) === "ko" ? (id) => zoneLabel(id).replace(/^Zone ([A-Z])$/, "$1구역") : zoneLabel;
}

/** On the English screen, a text cut where its language changes; a list or a table stays whole. */
export function languageRuns(body: string): string[] {
  if (getLang() === "ko") return [body];
  const runs: string[] = [];
  let last: boolean | null = null, inList = false;
  for (const line of body.split("\n")) {
    const item = /^\s*(?:\d+[.)]\s|[-*•]\s|\|)/.test(line);
    const korean: boolean | null = line.trim() ? isKorean(line) : last;
    if (!runs.length || (last !== null && korean !== last && !(item && inList))) { runs.push(line); last = korean; }
    else { runs[runs.length - 1] += `\n${line}`; last ??= korean; }
    if (line.trim()) inList = item;
  }
  return runs.map((r) => r.trim()).filter(Boolean);
}

export type SheetList = { ordered: boolean; items: { text: string; inner: SheetList | null }[] };
const LIST_LINE = /^([ \t]*)(\d+[.)]|[-*•])\s+(.+)$/;
/** A text cut around the lists that hold a list of their own, so what stands under a line stays under it. */
export function nestedLists(body: string): (string | SheetList)[] {
  const lines = body.replace(/\n[ \t]*\n(?=[ \t]{2,}(?:\d+[.)]|[-*•])\s)/g, "\n").split("\n");
  type Line = { depth: number; ordered: boolean; text: string };
  const read = (line: string): Line | null => {
    const m = line.match(LIST_LINE);
    return m && { depth: m[1].replace(/\t/g, "    ").length, ordered: /\d/.test(m[2]), text: m[3].trim() };
  };
  // One space more is a slip of the hand, not another level.
  const listOf = (from: Line[]): SheetList => {
    const items: SheetList["items"] = [];
    for (let i = 0; i < from.length;) {
      let end = i + 1;
      while (end < from.length && from[end].depth > from[0].depth + 1) end += 1;
      items.push({ text: from[i].text, inner: end > i + 1 ? listOf(from.slice(i + 1, end)) : null });
      i = end;
    }
    return { ordered: from[0].ordered, items };
  };
  const out: (string | SheetList)[] = [];
  let plain: string[] = [];
  const flush = () => { const text = plain.join("\n").trim(); if (text) out.push(text); plain = []; };
  for (let i = 0; i < lines.length;) {
    const block: Line[] = [];
    for (let l = read(lines[i]); l; l = i + block.length < lines.length ? read(lines[i + block.length]) : null) block.push(l);
    const size = Math.max(block.length, 1);
    if (block.some((l) => l.depth > block[0].depth + 1)) { flush(); out.push(listOf(block)); }
    else plain.push(...lines.slice(i, i + size));
    i += size;
  }
  flush();
  return out;
}

const HEADINGS: Record<SectionKind, string> = {
  conclusion: "Conclusion", judgement: "Assessment", do: "What to check on site", method: "How to manage it", cause: "Possible causes", observed: "What was observed", limit: "Sources and limits", other: "Details",
};
/** The answer's own heading; a Korean one is named by what the section is on the English screen. */
export function sectionTitle(section: Pick<AnswerSection, "title" | "kind">): string | null {
  if (!section.title) return null;
  return getLang() === "en" && /[가-힣]/.test(section.title) ? HEADINGS[section.kind] : plainMarks(section.title);
}

/** What the client says itself about a request that was turned down (api-error.ts). It keeps these lines in Korean only. */
const TURNED_DOWN: readonly (readonly [RegExp, string])[] = [
  [/앞선 요청의 상태가 달라졌습니다/, "A reading, a device or an earlier request changed meanwhile. Check the latest state."],
  [/권한이나 운영 조건/, "This is not allowed for you, or not in the farm's state right now."],
  [/요청 결과를 확인하지 못했습니다/, "The result did not arrive. Check the connection and what you entered."],
  [/농장 정보를 불러오지 못했습니다/, "The farm's data did not arrive. Check the connection."],
  [/^질문.*(이내로|너무 깁니다)/, "The question is too long. Shorten it and ask again."],
  [/^질문.*구체적으로/, "The question is too short. Add a few words and ask again."],
  [/(입력 내용|입력값)을? 확인해 주세요/, "Check what you entered."],
];

/** What went wrong, in words for the floor: the program's own terms never reach the sheet. */
export function troubleText(error: string): string {
  const said = error.trim();
  if (/연결할 수 없|연결되지 않습니다\. 네트워크|failed to fetch|networkerror|load failed/i.test(said)) return L("서버에 연결되지 않습니다. 네트워크를 확인하세요.", "The server cannot be reached. Check the network.");
  if (/응답 시간이 초과|응답이 늦어|aborted|timed? ?out/i.test(said)) return L("응답이 늦어 기다리기를 멈췄습니다. 잠시 후 다시 해 보세요.", "The reply took too long. Try again in a moment.");
  const own = getLang() === "en" ? TURNED_DOWN.find(([line]) => line.test(said)) : undefined;
  return own ? own[1] : plainMarks(said);
}

/** The answer as plain lines for a message or a work log: no marks of the page, tables as rows of words. */
export function plainText(markdown: string): string {
  return markdown
    .split("\n")
    .filter((line) => !/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?)?\s*$/.test(line))
    .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split("|").map((c) => c.trim()).join(", ") : line))
    .map((line) => line.replace(/^\s*#{1,4}\s+/, "").replace(/\*\*/g, "").replace(/`/g, "").replace(CITES, "").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type CopyParts = {
  question: string;
  place: string;
  /** When the readings the answer stands on were taken. */
  at: string;
  plan: AnswerPlan;
  /** The readings the answer used, one line each. */
  readings: string[];
  /** Which lines of the work were ticked. */
  done: number[];
  sources: string[];
};

/** What "copy" puts on the clipboard: the question, the answer in the order shown, the work with its ticks, the readings and the sources. */
export function copyText(p: CopyParts): string {
  const section = (s: AnswerSection) => [s.title, plainText(s.body)].filter(Boolean).join("\n");
  const todo = p.plan.todo;
  return [
    `${L("AI 상담", "AI advisor")}: ${p.question}`,
    L(`${p.place}, ${p.at} 기준. AI가 쓴 글이며 사람이 확인해야 합니다.`, `${p.place}, as of ${p.at}. Written by AI; to be checked by a person.`),
    p.plan.lead && section(p.plan.lead),
    todo && [todo.title ?? L("할 일", "To do"), todo.before && plainText(todo.before), ...todo.items.map((t, i) => `[${p.done.includes(i) ? "x" : " "}] ${plainText(t)}`), todo.after && plainText(todo.after)].filter(Boolean).join("\n"),
    ...p.plan.open.map(section),
    ...p.plan.more.map(section),
    p.readings.length > 0 && [L("읽은 값", "Readings used"), ...p.readings].join("\n"),
    p.sources.length > 0 && [L("근거", "Sources"), ...p.sources.map((s, i) => `${i + 1}. ${s}`)].join("\n"),
  ].filter(Boolean).join("\n\n").replaceAll("\u2060", "").replaceAll("\u00a0", " ");
}

export type AnswerState = "kept" | "revised" | "ask" | "none";

/** How the answer stands against the farm now, by the server's own verdict. */
export function answerState(turn: Pick<AdvisorTurn, "stateReview">): AnswerState {
  const status = turn.stateReview?.status;
  if (!status) return "none";
  return status === "updated" ? "revised" : status === "current" ? "kept" : "ask";
}

export function stateWord(state: AnswerState): string {
  return state === "kept" ? L("상태 유지", "Still holds")
    : state === "revised" ? L("바뀐 부분 고침", "Changed parts revised")
    : state === "ask" ? L("새 질문 필요", "Out of date")
    : "";
}

/** `since`: the word counts from the moment of the readings, not as of it. */
export type Standing = { word: string; lamp: "ok" | "warn" | "off"; since: boolean };
/**
 * How the answer stands, said once: readings that moved after it was written
 * come before "still holds", until a person has it checked against them.
 */
export function standing(state: AnswerState, { moved, blind, checked }: { moved: number; /** Readings do not arrive, so nothing can be compared. */ blind: boolean; checked: boolean }): Standing | null {
  if (state === "ask") return { word: stateWord(state), lamp: "warn", since: false };
  if (blind) return state === "none" ? null : { word: L("수신 끊김, 견주지 못함", "No link, not compared"), lamp: "off", since: false };
  if (moved && !checked) return { word: L(`바뀐 값 ${moved}개`, `${moved} ${moved === 1 ? "reading" : "readings"} changed`), lamp: "warn", since: true };
  if (state === "none") return null;
  return { word: moved && state === "kept" ? L("답 그대로", "Answer unchanged") : stateWord(state), lamp: "ok", since: false };
}

/** True when the server wrote the answer from its three parts alone, so those parts are the answer. */
export function onlyUnits(turn: Pick<AdvisorTurn, "stateReview" | "assistantMessage">): boolean {
  const units = turn.stateReview?.units ?? [];
  const flat = (text: string) => text.replace(/\s+/g, " ").trim();
  return units.length > 0 && flat(units.map((u) => u.text).join("\n\n")) === flat(turn.assistantMessage?.content ?? "");
}

/** The longest question the server takes. */
export const LONGEST = 900;

/** Spoken words go on from what is typed already; they never take its place. */
export const spoken = (typed: string, heard: string): string => cut([typed.trimEnd(), heard.trim()].filter(Boolean).join(" "), LONGEST);

/** The sources in the order an answer first points at them; "[n]" there is the n-th passage the AI was given. What it never points at keeps its order, after the rest. */
export function inReadingOrder<P, G extends { passages: readonly P[] }>(groups: readonly G[], passages: readonly P[], text: string): G[] {
  const met = [...citedNumbers(text)].map((n) => passages[n - 1]);
  const at = new Map(groups.map((g) => { const i = met.findIndex((p) => p !== undefined && g.passages.includes(p)); return [g, i < 0 ? met.length : i]; }));
  return [...groups].sort((a, b) => at.get(a)! - at.get(b)!);
}
