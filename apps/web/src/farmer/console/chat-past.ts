import type { AdvisorTurn } from "../../types";
import { L, place } from "../i18n.ts";

/** Earlier answers, where each was asked, and the work a person ticked off in this browser. */

type Reviewed = Pick<AdvisorTurn, "responseId" | "stateReview">;

/** Answers a later recheck replaced: the newer one stands for them. */
export function replacedIds(turns: readonly Reviewed[]): Set<string> {
  return new Set(turns.map((t) => t.stateReview?.previous_response_id).filter((id): id is string => !!id));
}

/** Every answer a person can go back to, newest first: the one on the sheet, replaced ones and failed ones left out. */
export function pastTurns(turns: readonly AdvisorTurn[], currentId?: string | null): AdvisorTurn[] {
  const replaced = replacedIds(turns);
  return turns
    .filter((t) => t.id !== currentId && t.status === "complete" && !!t.assistantMessage && !(t.responseId && replaced.has(t.responseId)))
    .sort((a, b) => (Date.parse(b.recordedAt ?? "") || 0) - (Date.parse(a.recordedAt ?? "") || 0));
}

/** Every word looked for stands somewhere in what a row says: its question, its place or its time. */
export function saysAll(texts: readonly string[], words: string): boolean {
  const said = texts.join(" ").toLowerCase();
  return words.toLowerCase().split(/\s+/).every((w) => said.includes(w));
}

/** The answer the AI wrote before any part of it was rewritten; the answer itself when nothing was. */
export function firstWritten(turn: AdvisorTurn, turns: readonly AdvisorTurn[]): AdvisorTurn {
  const seen = new Set<string>();
  let at = turn;
  while (at.stateReview?.previous_response_id && !seen.has(at.stateReview.previous_response_id)) {
    seen.add(at.stateReview.previous_response_id);
    const before = turns.find((t) => t.responseId === at.stateReview!.previous_response_id);
    if (!before) break;
    at = before;
  }
  return at;
}

/** The suggested questions by how each begins or ends; suggestions.ts words them. */
const NAMES: [RegExp, () => string][] = [
  [/^지금 센서 상태를 설명하고 /, () => L("현재 상태 점검", "Check current status")],
  [/^(?:온도 )?센서 고장 점검 방법/, () => L("센서 점검 방법", "How to check sensors")],
  [/ 대응 방법과 조절할 설비$/, () => L("경보 대응 방법", "How to respond to the alert")],
  [/^방금 .+ 조절했습니다\. 회복을 /, () => L("조절 후 확인 항목", "What to check after a change")],
  [/ 수확이 .+\. 수확 전에 확인할 것을 /, () => L("수확 전 확인 항목", "What to check before harvest")],
  [/의 온도와 습도는 어떻게 관리하나요\?/, () => L("재배 기준", "Growing standards")],
  [/^앞으로 예상되는 변화가 있나요\?/, () => L("향후 변화 전망", "Outlook for coming changes")],
];
/** A suggested question by its short name wherever it was asked; any other as it was typed. */
export const questionName = (question: string) => NAMES.find(([pattern]) => pattern.test(question))?.[1]() ?? question;

/** Where a question was asked: "4번 베드 1단", "A구역", "농장 전체". */
export function askedAt(turn: Pick<AdvisorTurn, "queryContext">, zoneLabel: (id: string) => string): string {
  const c = turn.queryContext;
  const bed = c?.bedId?.match(/^bed-0*(\d+)$/)?.[1];
  if (bed) return c?.tier ? L(`${bed}번 베드 ${c.tier}단`, `Bed ${bed}, tier ${c.tier}`) : place(`${bed}번 베드`);
  const zone = c?.zoneScopeMode === "focused" ? c.selectedZoneIds[0] : null;
  return zone ? zoneLabel(zone) : L("농장 전체", "Whole farm");
}

/* ------------------------------------------------ ticks, kept in this browser only */
export const TICKS_KEY = "farmer.chat.checks";
const KEEP = 60;
export type Ticks = Record<string, number[]>;
type Store = Pick<Storage, "getItem" | "setItem">;

export function readTicks(store: Store | null | undefined): Ticks {
  try {
    const raw = JSON.parse(store?.getItem(TICKS_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, (v as unknown[]).filter((n): n is number => Number.isInteger(n))]));
  } catch { return {}; }
}

/** One line ticked or cleared. The answer just touched is kept last, and the oldest drop off. */
export function toggleTick(ticks: Ticks, answerId: string, line: number): Ticks {
  const now = ticks[answerId] ?? [];
  const next = now.includes(line) ? now.filter((n) => n !== line) : [...now, line].sort((a, b) => a - b);
  const rest = Object.entries(ticks).filter(([id]) => id !== answerId);
  return Object.fromEntries([...rest, ...(next.length ? [[answerId, next] as [string, number[]]] : [])].slice(-KEEP));
}

export function writeTicks(store: Store | null | undefined, ticks: Ticks): void {
  try { store?.setItem(TICKS_KEY, JSON.stringify(ticks)); } catch { /* private window or full storage: the ticks last until the page closes */ }
}
