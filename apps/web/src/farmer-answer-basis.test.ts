import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { AdvisorTurn, Evidence } from "./types.ts";
import { answerBasis, basisCount, basisParts, handOf, howWritten, madeFrom, writtenBy } from "./farmer/console/chat-basis.ts";
import { logRows } from "./farmer/console/log-rows.ts";
import { setLang } from "./farmer/i18n.ts";

afterEach(() => setLang("ko"));

let serial = 0;
const ev = (source: string, excerpt: string, over: Partial<Evidence>) => ({ id: `e${++serial}`, sourceId: `s${serial}`, sourceGroupId: null, documentId: null, sourceUrl: null, locator: "", source, excerpt, ...over }) as Evidence;
const reading = (label: string, value: string) => ev(`A동 · 1구역 최신 ${label}`, `1구역 (zone-a), 2026-10-09T11:41:57+00:00 관측값: ${value} (상태: 기준 범위).`, { sourceKind: "private_simulation", sourceId: `farm:telemetry:zone-a:${label}` });
const guide = (doc: string, source: string) => ev(source, "글", { sourceKind: "public_knowledge", documentId: `${doc}_${++serial}`, sourceGroupId: doc });
const planting = ev("선택한 재배 회차 등록 정보", "4번 베드 1단", { sourceKind: "private_knowledge", sourceId: "crop-cycle:1" });
const turn = (evidence: Evidence[], provider: string, content = "답입니다.", privacy = "local_only") => ({
  id: "t", responseId: "r", status: "complete", error: null, recordedAt: "2026-10-09T11:41:59Z", queryContext: null, stateReview: null, retrieval: {},
  userMessage: { id: "u", role: "user", content: "온도 관리", createdAt: "" }, assistantMessage: { id: "a", role: "assistant", content, createdAt: "" }, evidence, execution: { provider, privacy },
}) as unknown as AdvisorTurn;

// Eight readings, five passages of two guides, and the planting the question was asked about.
const eight = ["근권 온도", "재배실 온도", "관수 유량", "배지 온도", "상대 습도", "CO₂", "외부 풍속", "강우 감지"].map((label, i) => reading(label, String(10 + i)));
const asked = turn([...eight, guide("rda", "고추냉이 공개 농업 자료 · 섹션 7"), ...[42, 32, 33, 36].map((n) => guide("tech", `고추냉이 재배 기술 자료 · ${n}쪽`)), planting], "local-deterministic");

test("what an answer rests on is counted one way: readings, documents, and the farm's own records apart from the guides", () => {
  const b = answerBasis(asked);
  assert.deepEqual([b.readings, b.guides.length, b.records, b.machines], [8, 2, 1, false]);
  assert.deepEqual(basisParts(b), ["센서 값 8개", "재배 자료 2건", "농장 기록 1건"]);
  // The planting's registration is a farm record, never a guide.
  assert.ok(!b.guides.some((g) => g.title.includes("등록 정보")));
  // The log's line counts the same things as the detail lists.
  const row = logRows({ alerts: [], approvals: [], turns: [asked], patrol: [] }, (id) => id ?? "", () => null, (q) => q).find((r) => r.kind === "ai")!;
  assert.equal(row.result, `답변, 근거 ${basisCount(b)}건`);
  assert.equal(basisCount(b), 11);
});

test("an answer nobody's AI wrote and no guide was quoted in is said to be the farm server's, in one line and in full", () => {
  const t = turn(eight, "local-deterministic", "현재 센서값은 18°C입니다."), b = answerBasis(t);
  assert.equal(handOf(t, b.guides.length), "server");
  assert.equal(madeFrom(t), "센서 값 8개를 농장 서버가 정리함");
  assert.match(howWritten(t), /외부 AI로 보내지 않고, 농장 서버가 센서 값을 정해진 문장으로 정리/);
  assert.doesNotMatch(howWritten(t) + madeFrom(t), /옮겼|읽고 씀|AI가/);
  assert.equal(writtenBy("server"), "농장 서버");
  setLang("en");
  assert.equal(madeFrom(t), "Put together by the farm server from 8 readings");
  assert.doesNotMatch(madeFrom(t), /Korean/);
  assert.match(howWritten(t), /farm server set the sensor readings into fixed sentences/);
});

test("an answer the AI wrote, and one that quotes its guides, keep their own words", () => {
  const ai = turn([...eight, guide("rda", "공개 자료")], "llmgateway"), alone = turn(eight, "llmgateway");
  assert.equal(madeFrom(ai), "센서 값 8개와 재배 자료 1건을 읽고 씀");
  assert.equal(madeFrom(alone), "센서 값 8개만 읽고 씀");
  assert.match(howWritten(alone), /센서 값만 AI가 읽고 쓴 답/);
  assert.equal(madeFrom(asked), "센서 값 8개, 재배 자료 2건과 농장 기록 1건에서 옮김");
  assert.equal(madeFrom(turn([], "llmgateway")), "센서 값과 재배 자료 없이 씀");
  setLang("en");
  assert.equal(madeFrom(alone), "Written in Korean from 8 readings only");
  assert.equal(madeFrom(asked), "Quoted from 2 Korean guides, with 8 readings and 1 farm record");
});
