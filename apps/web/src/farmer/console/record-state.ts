import { josa, L } from "../i18n.ts";

/**
 * Whether each list of the farm's records has been read. An empty list means
 * "none" only once it has: until then every screen, the copied text and the
 * printed sheets say it was not received, in the words kept here.
 */
export type ReadState = "loading" | "ready" | "failed";
export type RecordKind = "cases" | "changes" | "crops" | "camera" | "answers" | "ranges";
export type RecordStates = Record<RecordKind, ReadState>;

export const ALL_READ: RecordStates = { cases: "ready", changes: "ready", crops: "ready", camera: "ready", answers: "ready", ranges: "ready" };

/** What came of a round of reads put into what is known. A list that came once stays: the connection says how old it is. The same object comes back when nothing changed. */
export function withReads<K extends string>(known: Record<K, ReadState>, came: Partial<Record<K, boolean>>): Record<K, ReadState> {
  const next = { ...known };
  for (const kind of Object.keys(came) as K[]) next[kind] = came[kind] ? "ready" : known[kind] === "ready" ? "ready" : "failed";
  return (Object.keys(next) as K[]).every((kind) => next[kind] === known[kind]) ? known : next;
}

const NAMES: Record<RecordKind, [string, string]> = {
  cases: ["경보 처리 기록", "alert handling records"],
  changes: ["설비 변경 기록", "equipment changes"],
  crops: ["재배 기록", "crop records"],
  camera: ["카메라 기록", "camera records"],
  answers: ["AI 상담 기록", "AI answers"],
  ranges: ["재배 기준", "growing ranges"],
};
const big = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const list = (names: string[]) => L(names.join(", "), [names.slice(0, -1).join(", "), names[names.length - 1]].filter(Boolean).join(" and "));
const namesOf = (kinds: readonly RecordKind[]) => list(kinds.map((k) => L(...NAMES[k])));

/** What stands where a count would: "받지 못함", "받는 중". Empty once the list has been read. */
export const unreadWord = (state: ReadState): string => (state === "failed" ? L("받지 못함", "Not received") : state === "loading" ? L("받는 중", "Loading") : "");

/** The same as a sentence, in the place of "there are none". */
export function unreadText(kind: RecordKind, state: ReadState): string {
  const name = L(...NAMES[kind]), object = `${name}${josa(name, "을", "를")}`;
  return state === "failed" ? L(`${object} 받지 못했습니다.`, `${big(name)} were not received.`) : state === "loading" ? L(`${object} 받는 중입니다.`, `Loading the ${name}.`) : "";
}

const inState = (records: RecordStates, kinds: readonly RecordKind[], state: ReadState) => kinds.filter((k) => records[k] === state);
/** How a part made from several lists stands: not received as soon as one of them was not. */
export const worstOf = (records: RecordStates, kinds: readonly RecordKind[]): ReadState =>
  inState(records, kinds, "failed").length ? "failed" : inState(records, kinds, "loading").length ? "loading" : "ready";

/** "재배 기록, 카메라 기록 받지 못함": which of a part's lists are missing. */
export function unreadList(records: RecordStates, kinds: readonly RecordKind[]): string {
  return (["failed", "loading"] as const).flatMap((state) => {
    const these = inState(records, kinds, state);
    return these.length ? [L(`${namesOf(these)} ${unreadWord(state)}`, `${namesOf(these)} ${unreadWord(state).toLowerCase()}`)] : [];
  }).join(", ");
}

/** The line at the head of a report or a handover, on screen and on paper: what it was made without. Empty when everything has come. */
export function unreadNote(records: RecordStates, kinds: readonly RecordKind[], what: "report" | "handover"): string {
  const failed = inState(records, kinds, "failed"), loading = inState(records, kinds, "loading");
  const names = namesOf(failed), later = namesOf(loading);
  return [
    failed.length > 0 && L(`${names}${josa(names, "을", "를")} 받지 못한 채 만든 ${what === "report" ? "보고서" : "인수인계"}입니다.`, `This ${what} was made without the ${names}, which were not received.`),
    loading.length > 0 && L(`${later}${josa(later, "은", "는")} 아직 받는 중입니다.`, `The ${later} are still loading.`),
  ].filter(Boolean).join(" ");
}
