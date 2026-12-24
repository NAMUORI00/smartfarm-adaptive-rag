import type { AdvisorTurn } from "../../types";
import { groupAnswerEvidence } from "../../evidence-library.ts";
import type { EvidenceSourceGroup } from "../../evidence-library";
import { getLang, josa, L } from "../i18n.ts";
import { isKorean } from "./tongue.ts";
import { isDocument, otherLive, usedMachines, usedReadings, usedTrends } from "./chat-readings.ts";

/** What an answer rests on and who wrote it, counted and said one way wherever the answer is told of: under it, in the log's line and in the log's detail. */

export type AnswerBasis = {
  /** Sensor readings, one a value. */
  readings: number;
  /** It read what the machines were doing. */
  machines: boolean;
  /** Growing guides and other documents: one a document, however many passages of it were read. */
  guides: EvidenceSourceGroup[];
  /** The farm's own records besides: the planting asked about, a stretch of readings, an alert. */
  records: number;
};
export function answerBasis(turn: AdvisorTurn): AnswerBasis {
  const groups = groupAnswerEvidence(turn.evidence);
  const kept = groups.filter((g) => !isDocument(g) && !g.passages.some((p) => p.sourceKind === "private_simulation"));
  return { readings: usedReadings(turn)?.count ?? 0, machines: !!usedMachines(turn), guides: groups.filter(isDocument), records: kept.reduce((n, g) => n + g.passages.length, 0) + usedTrends(turn).length + otherLive(turn).length };
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Each kind of thing it rests on, with its count. */
export const basisParts = (b: AnswerBasis): string[] => [
  b.readings > 0 && L(`센서 값 ${b.readings}개`, some(b.readings, "reading")),
  b.machines && L("설비 상태", "equipment states"),
  b.guides.length > 0 && L(`재배 자료 ${b.guides.length}건`, some(b.guides.length, "guide")),
  b.records > 0 && L(`농장 기록 ${b.records}건`, some(b.records, "farm record")),
].filter((x): x is string => !!x);
/** How many things that is in all: the number a line of the log has room for. */
export const basisCount = (b: AnswerBasis) => b.readings + (b.machines ? 1 : 0) + b.guides.length + b.records;

const joined = (list: string[]) => list.length < 2 ? list[0] ?? "" : L(`${list.slice(0, -1).join(", ")}${josa(list[list.length - 2], "과", "와")} ${list[list.length - 1]}`, `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

/** An AI wrote it from what it read, the farm server carried over sentences of the guides it found, or, where there was no guide to quote, set the readings into sentences of its own. */
export type AnswerHand = "ai" | "quoted" | "server";
export const handOf = (turn: Pick<AdvisorTurn, "execution">, guides: number): AnswerHand => (turn.execution?.provider === "llmgateway" ? "ai" : guides > 0 ? "quoted" : "server");

/** What the answer was made from and how, in one line. */
export function madeFrom(turn: AdvisorTurn, b: AnswerBasis = answerBasis(turn)): string {
  const hand = handOf(turn, b.guides.length), list = joined(basisParts(b));
  if (hand === "server") return list ? L(`${list}${josa(list, "을", "를")} 농장 서버가 정리함`, `Put together by the farm server from ${list}`) : L("농장 서버가 정해진 문장으로 답함", "A fixed reply from the farm server");
  if (getLang() === "en") {
    if (hand === "quoted") {
      const beside = joined(basisParts({ ...b, guides: [] }));
      return `Quoted from ${b.guides.length} Korean ${b.guides.length === 1 ? "guide" : "guides"}${beside ? `, with ${beside}` : ""}`;
    }
    // An answer asked for on the Korean screen stays in Korean here: say so before the text does.
    const written = isKorean(turn.assistantMessage?.content ?? "") ? "Written in Korean" : "Written";
    return list ? `${written} from ${list}${b.guides.length ? "" : " only"}` : `${written} without readings or guides`;
  }
  if (!list) return "센서 값과 재배 자료 없이 씀";
  if (hand === "quoted") return `${list}에서 옮김`;
  return b.guides.length ? `${list}${josa(list, "을", "를")} 읽고 씀` : `${list}만 읽고 씀`;
}

/** The same said in full, for "how this answer was made". */
export function howWritten(turn: AdvisorTurn, b: AnswerBasis = answerBasis(turn)): string {
  const hand = handOf(turn, b.guides.length), inside = turn.execution?.privacy === "local_only";
  const read = joined([L("센서 값", "sensor readings"), ...(b.machines ? [L("설비 상태", "equipment states")] : []), ...(b.records ? [L("농장 기록", "farm records")] : [])]);
  if (hand === "ai") return b.guides.length
    ? L("센서 값과 검색한 재배 자료를 AI가 읽고 쓴 답입니다.", "Written by the AI from your readings and the growing guides it found.")
    : L(`${read}만 AI가 읽고 쓴 답입니다. 재배 자료는 쓰지 않았습니다.`, `Written by the AI from the ${read} alone; no growing guide was used.`);
  if (hand === "server") return inside
    ? L(`외부 AI로 보내지 않고, 농장 서버가 ${read}${josa(read, "을", "를")} 정해진 문장으로 정리했습니다. 재배 자료는 쓰지 않았습니다.`, `Nothing was sent to an outside AI: the farm server set the ${read} into fixed sentences. No growing guide was used.`)
    : L(`농장 서버가 ${read}${josa(read, "을", "를")} 정해진 문장으로 정리했습니다. 재배 자료는 쓰지 않았습니다.`, `The farm server set the ${read} into fixed sentences. No growing guide was used.`);
  return inside
    ? L("농장 전용 자료나 센서 값이 있어 외부 AI로 보내지 않고, 찾은 원문의 문장을 그대로 옮겼습니다.", "Farm-only records were involved, so nothing was sent to an outside AI; sentences are quoted from the sources found.")
    : L("찾은 원문의 문장을 그대로 옮겼습니다.", "Sentences are quoted from the sources found.");
}

/** Who wrote it, for a line of the log. */
export const writtenBy = (hand: AnswerHand) => (hand === "ai" ? L("AI 작성", "Written by AI") : hand === "quoted" ? L("원문 발췌", "Quoted") : L("농장 서버", "Farm server"));
