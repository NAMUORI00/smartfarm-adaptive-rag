import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { AdvisorTurn, Evidence, KnowledgeDocument } from "./types";
import { normalizeApiErrorDetail } from "./api-error.ts";
import { retrievalSummary } from "./farmer/answer-diff.ts";
import { answerSections, answerState, citedNumbers, copyText, firstList, frameLine, inReadingOrder, languageRuns, listText, LONGEST, nestedLists, onlyUnits, pairMarks, plainMarks, plainText, planAnswer, sectionKind, sectionTitle, splitCites, spoken, standing, stateWord, troubleText, zonesIn } from "./farmer/console/chat-answer.ts";
import { foreign, isKorean } from "./farmer/console/tongue.ts";
import { answered, demoNote, recordedQuestions } from "./farmer/console/chat-demo.ts";
import { guidesOf, guidesToPick } from "./farmer/console/chat-guides.ts";
import { logKind, logLines, logQuery } from "./farmer/console/chat-log.ts";
import { askedAt, firstWritten, pastTurns, questionName, readTicks, replacedIds, saysAll, TICKS_KEY, toggleTick, writeTicks } from "./farmer/console/chat-past.ts";
import { photoFault, photoQuestion, photoRefusal } from "./farmer/console/chat-photo-text.ts";
import { basisAt, heldZones, otherLive, ownRecord, plainTimes, splitRows, toldByTable, turnZones, usedMachines, usedReadings, usedTrends } from "./farmer/console/chat-readings.ts";
import { prose, setLang } from "./farmer/i18n.ts";
import { suggestedQuestions } from "./farmer/suggestions.ts";

afterEach(() => setLang("ko"));

/* ---------------------------------------------------------------- fixtures: answers as the server writes them */
const LLM = `## 현황
A구역 재배실 온도만 **65 °C로 경고 상태**이며, B구역은 **18 °C**입니다. [1]

## 가능한 원인

- 센서의 오측정 가능성
- 국소적인 열원 가능성

어느 것도 확정할 수 없습니다. [1]

## 현장에서 확인할 일

1. 휴대용 온도계로 교차 측정합니다.
2. 커넥터와 배선 상태를 확인합니다. [1]
3. 흡·배기구가 막히지 않았는지 확인합니다.

현재 자료만으로는 구분할 수 없습니다.`;
const LOCAL = `## 현황
현재 운영 관측: 근권 온도 18 °C (기준 범위), 재배실 온도 65 °C (센서 품질 의심, 판단에서 제외), 강우 감지 0 boolean (기준 범위).

## 판단
재배 자료에는 이렇게 나옵니다.
- 센서 점검 작업을 우선한다. (운영 SOP) [4]

## 점검 순서
1. 센서 원시값과 관측 시각을 확인합니다.
2. 최근 작업 이력을 대조합니다.

## 근거와 한계
검색된 근거: 운영 SOP (본문 구간 1).`;

let serial = 0;
const live = (source: string, excerpt: string, over: Partial<Evidence> = {}) => ({ id: `e${++serial}`, sourceId: `farm:${serial}`, sourceKind: "private_simulation", sourceGroupId: null, documentId: null, source, excerpt, locator: "telemetry snapshot", sourceUrl: null, ...over }) as Evidence;
const telemetry = (zone: 1 | 2, label: string, value: string, at = "2026-10-09T11:41:57+00:00", tail = "") =>
  live(`A동 · ${zone}구역 최신 ${label}`, `${zone}구역 (zone-${zone === 1 ? "a" : "b"}), ${at} 관측값: ${value} (상태: ${tail ? "확인 필요" : "기준 범위"}).${tail}`);
const SUSPECT = " 센서 품질 의심: 이 값은 실제 환경으로 해석하지 말고 판단 근거에서 제외하세요.";
const guide = live("운영 SOP", "센서 점검 작업을 우선한다.", { sourceKind: "private_knowledge", documentId: "doc:sop" });

const turn = (over: Partial<AdvisorTurn> = {}): AdvisorTurn => ({
  id: "t1", responseId: "r1", status: "complete", error: null, controlDrafts: [], toolTrace: null, agentRun: null, recordedAt: "2026-10-09T11:41:59Z",
  queryContext: { zoneScopeMode: "focused", selectedZoneIds: ["zone-a"], selectedSourceIds: [], includeSimulationContext: true, sourceVisibility: "public" },
  userMessage: { id: "u", role: "user", content: "온도 센서 고장 점검 방법", createdAt: "" }, assistantMessage: { id: "a", role: "assistant", content: LOCAL, createdAt: "" },
  evidence: [telemetry(1, "근권 온도", "18 °C"), telemetry(1, "재배실 온도", "65 °C", undefined, SUSPECT), telemetry(1, "강우 감지", "0 boolean"), guide],
  execution: {}, retrieval: {}, stateReview: null, ...over,
}) as unknown as AdvisorTurn;
const review = (over: Record<string, unknown> = {}) => ({ mode: "selective", status: "current", baseline_revision: 1, previous_response_id: null, refresh_count: 0, units: [], ...over }) as unknown as NonNullable<AdvisorTurn["stateReview"]>;
const metric = (zoneId: string, key: string, label: string, value: string, over: Record<string, unknown> = {}) => ({ key, label, value, unit: "", zoneId, status: "normal", quality: "good", ...over }) as never;
const farm = (metrics: unknown[], alerts: unknown[] = [], connected = true) => ({ metrics, alerts, connected }) as never;

/* ---------------------------------------------------------------- the order of an answer */
test("each heading of a recorded answer is known for what it is, in both languages", () => {
  const kinds: [string, string][] = [
    ["결론", "conclusion"], ["현황", "observed"], ["관측으로 확인된 사실", "observed"], ["관측으로 확인된 상태", "observed"], ["판단", "judgement"], ["가능한 원인", "cause"],
    ["현장에서 확인할 일", "do"], ["점검 순서", "do"], ["확인 기준과 대기 시간", "method"], ["회복 확인 기준과 대기", "method"], ["관리 방법", "method"],
    ["추정 및 한계", "limit"], ["추정과 한계", "limit"], ["근거와 한계", "limit"], ["문헌 범위와 한계", "limit"],
    ["Conclusion", "conclusion"], ["Observed facts", "observed"], ["Current observations", "observed"], ["Possible causes", "cause"], ["Field checks", "do"], ["What to check", "do"],
    ["Recovery check", "method"], ["Waiting time and interpretation", "method"], ["Management approach", "method"], ["Estimate and limitation", "limit"], ["Source scope and limitations", "limit"], ["기타", "other"],
  ];
  for (const [title, kind] of kinds) assert.equal(sectionKind(title), kind, title);
});

test("the conclusion leads, the work on site follows, and the causes wait folded", () => {
  const plan = planAnswer(LLM);
  assert.equal(plan.lead?.title, "현황");
  assert.equal(plan.todo?.title, "현장에서 확인할 일");
  assert.equal(plan.todo?.items.length, 3);
  assert.equal(plan.todo?.after, "현재 자료만으로는 구분할 수 없습니다.");
  assert.deepEqual(plan.more.map((s) => s.title), ["가능한 원인"]);
  assert.deepEqual(planAnswer("## 관측으로 확인된 사실\n가\n\n## 결론\n나").lead?.body, "나");
});

test("an answer about waiting leads with what to watch, not with the readings again", () => {
  const plan = planAnswer("## 관측으로 확인된 사실\n- 18°C [2]\n\n## 확인 기준과 대기 시간\n- 근권 온도\n\n## 추정 및 한계\n- 모름");
  assert.equal(plan.lead?.kind, "method");
  assert.deepEqual(plan.open, []);
  assert.deepEqual(plan.more.map((s) => s.kind), ["observed", "limit"]);
});

test("standing instructions stay open under the conclusion", () => {
  const plan = planAnswer("## 결론\n가\n\n## 현재 관측\n| 항목 | 값 |\n|---|---|\n| 온도 | 18 |\n\n## 관리 방법\n- 나\n\n## 문헌 범위와 한계\n- 다");
  assert.deepEqual([plan.lead?.kind, plan.open.map((s) => s.title), plan.more.map((s) => s.title)], ["conclusion", ["관리 방법"], ["현재 관측", "문헌 범위와 한계"]]);
});

test("nothing of an answer is lost whichever way it is cut", () => {
  for (const content of [LLM, LOCAL, "제목 없는 한 문단.\n\n둘째 문단.", "**우선 점검**\n1. 가\n2. 나\n\n**그 밖**\n다"]) {
    const plan = planAnswer(content);
    const shown = [plan.lead?.body, plan.todo?.before, ...(plan.todo?.items ?? []), plan.todo?.after, ...plan.open.map((s) => s.body), ...plan.more.map((s) => s.body)].join("\n");
    for (const s of answerSections(content)) for (const line of s.body.split("\n")) {
      const words = line.trim().replace(/^(?:\d+[.)]|[-*•])\s+/, "");
      if (words) assert.ok(shown.includes(words), words);
    }
  }
});

test("a list keeps its wrapped lines and stops at the next paragraph", () => {
  assert.deepEqual(firstList("먼저\n1. 가\n   이어짐\n\n2. 나\n\n끝"), { before: "먼저", items: ["가 이어짐", "나"], after: "끝" });
  assert.equal(firstList("목록 없음"), null);
});

test("source numbers come off a line of work and are kept beside it", () => {
  assert.deepEqual(splitCites("배선을 확인합니다. [1][3]"), { text: "배선을 확인합니다.", cites: [1, 3] });
  assert.deepEqual([...citedNumbers(LLM)], [1]);
});

test("a middle dot reads as a comma, a slash in a compound or a space in a unit", () => {
  assert.equal(plainMarks("근권·배지 온도"), "근권, 배지 온도");
  assert.equal(plainMarks("흡·배기구와 천·측창"), "흡/\u2060배기구와 천/\u2060측창");
  // The shared wording turns the dots of a list into commas; a word in two halves is settled before it.
  assert.equal(plainMarks(prose(pairMarks("환기·냉방 장치와 흡·배기구를 확인합니다."))), "환기, 냉방 장치와 흡/\u2060배기구를 확인합니다.");
  assert.equal(plainMarks("공개 자료 · 섹션 7"), "공개 자료, 섹션 7");
  assert.equal(plainMarks("µmol·m⁻²·s⁻¹"), "µmol m⁻² s⁻¹");
  assert.equal(plainMarks("가 — 나"), "가, 나");
});

test("a table is copied as rows of words without its rule", () => {
  assert.equal(plainText("| 항목 | 값 |\n|---|---:|\n| 온도 | **18°C** [2] |"), "항목, 값\n온도, 18°C");
});

test("the copied text carries the question, the ticks and the sources", () => {
  const text = copyText({ question: "센서 점검 방법", place: "A구역", at: "20:41", plan: planAnswer(LLM), readings: ["재배실 온도 센서 확인"], done: [1], sources: ["운영 SOP"] });
  assert.match(text, /^AI 상담: 센서 점검 방법\n\nA구역, 20:41 기준\. AI가 쓴 글이며 사람이 확인해야 합니다\./);
  assert.match(text, /\[ \] 휴대용 온도계로 교차 측정합니다\.\n\[x\] 커넥터와 배선 상태를 확인합니다\./);
  assert.match(text, /읽은 값\n재배실 온도 센서 확인\n\n근거\n1\. 운영 SOP$/);
});

/* ---------------------------------------------------------------- the readings it used, then and now */
test("the readings of an answer become one table, the sensor in doubt set aside", () => {
  const used = usedReadings(turn())!;
  assert.deepEqual([used.zones, used.count, used.moved], [["zone-a"], 3, 0]);
  const [root, air, rain] = used.rows;
  assert.deepEqual([root.name, root.unit, root.cells["zone-a"].then], ["근권 온도", "°C", "18.0"]);
  assert.deepEqual([air.asks, air.cells["zone-a"].doubt, air.cells["zone-a"].then], [true, true, "65.0"]);
  assert.deepEqual([rain.unit, rain.cells["zone-a"].then], ["", "없음"]);
  setLang("en");
  assert.equal(usedReadings(turn())!.rows[2].name, "Rain detected");
});

test("a reading an answer used has the name the climate list gives it", async () => {
  const { readingName } = await import("./farmer/console/climate-model.ts");
  const said = { PPFD: ["ppfd_umol_m2_s", "광량 (PPFD)", "Light (PPFD)"], "양액 pH": ["ph", "양액 pH", "Nutrient solution pH"], "양액 탱크": ["tank_level_pct", "양액 탱크", "Nutrient tank"], "외부 풍속": ["outside_wind_speed_m_s", "바깥 풍속", "Outside wind speed"], "강우 감지": ["rain_detected", "강우 감지", "Rain detected"] };
  const answer = turn({ evidence: Object.keys(said).map((label) => telemetry(1, label, "1 x")) });
  for (const [i, lang] of (["ko", "en"] as const).entries()) {
    setLang(lang);
    const shown = Object.values(said).map((w) => w[i + 1]).sort();
    assert.deepEqual(usedReadings(answer)!.rows.map((r) => r.name).sort(), shown, lang);
    assert.deepEqual(Object.entries(said).map(([label, [key]]) => readingName(key, label)).sort(), shown, lang);
  }
});

test("a value that moved since is told apart from one that only rounds differently", () => {
  const t = turn({ evidence: [telemetry(2, "근권 온도", "16.4 °C"), telemetry(2, "CO₂", "559.5 ppm"), telemetry(2, "공급 EC", "2.08 dS/m")], queryContext: { ...turn().queryContext!, selectedZoneIds: ["zone-b"] } });
  const used = usedReadings(t, farm([metric("zone-b", "root_zone_temperature_c", "근권 온도", "16.0008"), metric("zone-b", "co2_ppm", "CO₂", "559.49"), metric("zone-b", "supply_ec_ds_m", "공급 EC", "2.08")]))!;
  assert.deepEqual(used.rows.map((r) => [r.cells["zone-b"].then, r.cells["zone-b"].now?.text, r.cells["zone-b"].moved]), [["16.4", "16.0", true], ["560", "559", false], ["2.08", "2.08", false]]);
  assert.equal(used.moved, 1);
});

test("a sensor in doubt is never compared, and a lost connection gives no value for now", () => {
  const now = [metric("zone-a", "air_temperature_c", "재배실 온도", "30", { quality: "bad" }), metric("zone-a", "root_zone_temperature_c", "근권 온도", "12")];
  const used = usedReadings(turn(), farm(now))!;
  assert.deepEqual([used.rows[1].cells["zone-a"].moved, used.rows[1].cells["zone-a"].now], [false, { text: "30.0", doubt: true }]);
  assert.equal(used.rows[0].cells["zone-a"].moved, true);
  assert.equal(usedReadings(turn(), farm(now, [], false))!.rows[0].cells["zone-a"].now, null);
});

test("an answer over the whole farm puts both zones in one row, and the kept record says which sensor was bad", () => {
  const list = "1구역 재배실 온도: 65 °C (warning); 2구역 재배실 온도: 18 °C (normal); 1구역 공급 pH: 6.2 pH (normal); 2구역 공급 pH: 6.2 pH (normal)";
  const t = turn({ evidence: [live("현재 센서 상태", list)], queryContext: { ...turn().queryContext!, zoneScopeMode: "all", selectedZoneIds: [] }, stateReview: review({ baseline: { "metric:zone-a:air_temperature_c": [64.9992, "bad", "warning", false], "metric:zone-b:air_temperature_c": [null, "good", "normal", false] } }) });
  const used = usedReadings(t)!;
  assert.deepEqual(used.zones, ["zone-a", "zone-b"]);
  assert.equal(used.rows.length, 2);
  assert.deepEqual([used.rows[0].cells["zone-a"].doubt, used.rows[0].cells["zone-b"].doubt, used.rows[1].unit], [true, false, ""]);
});

test("a long table opens on what needs a look and what moved, and folds the rest", () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ label: `r${i}`, name: `r${i}`, unit: "", cells: {}, asks: i === 7, moved: i === 4 }));
  const { first, rest } = splitRows(rows);
  assert.deepEqual(first.map((r) => r.label), ["r7", "r4", "r0", "r1"]);
  assert.equal(rest.length, 5);
  assert.equal(splitRows(rows.slice(0, 5)).rest.length, 0);
});

test("the line of readings is left to the table only when the table holds all of it", () => {
  const body = answerSections(LOCAL)[0].body;
  assert.equal(toldByTable(body, usedReadings(turn())), true);
  assert.equal(toldByTable(body, usedReadings(turn({ evidence: [telemetry(1, "근권 온도", "18 °C")] }))), false);
  assert.equal(toldByTable("현재 운영 관측을 확인하지 못했습니다.", usedReadings(turn())), false);
  assert.equal(planAnswer(LOCAL, (s) => toldByTable(s.body, usedReadings(turn()))).lead?.title, "판단");
});

test("the machines and the trend an answer read are shown in words, without raw records", () => {
  const t = turn({ evidence: [
    live("현재 연결 장치 상태", "1구역 근권 냉각기: off (켜기/끄기 조정 가능); 1구역 천창: 12% open (0~100% 조정 가능); 1구역 차광 커튼: 92% closed (0~100% 조정 가능); 1구역 공기 온도 센서: completed (켜기/끄기 조정 가능); 2구역 근권 냉각기: on (켜기/끄기 조정 가능)"),
    live("1구역 근권 온도 최근 추세", '1구역 (zone-a), 2026-10-09T11:10:56Z부터 2026-10-09T11:40:56Z까지 7개 관측. 최솟값 17.9992 °C, 최댓값 18.4 °C, 최근값 17.9992 °C. 구간 첫 관측 {"value": 17.9992}'),
    live("경보", "재배실 온도 센서 경보가 켜져 있습니다.", { locator: "alert registry" }),
  ] });
  assert.deepEqual(usedMachines(t)!.rows, [{ name: "냉각기", cells: { "zone-a": "정지", "zone-b": "가동" } }, { name: "천창", cells: { "zone-a": "12% 열림" } }, { name: "차광", cells: { "zone-a": "92% 펼침" } }]);
  assert.deepEqual(usedTrends(t), [{ zone: "zone-a", name: "근권 온도", unit: "°C", samples: 7, minutes: 30, low: "18.0", high: "18.4", last: "18.0" }]);
  assert.deepEqual(otherLive(t).map((p) => p.locator), ["alert registry"]);
});

/* ---------------------------------------------------------------- one time for one answer */
test("an answer stands on the time of its readings, printed the same everywhere in it", () => {
  const t = turn({ recordedAt: "2026-10-09T11:43:27Z", evidence: [telemetry(2, "근권 온도", "16.4 °C", "2026-10-09T11:43:20+00:00")] });
  assert.equal(basisAt(t), "2026-10-09T11:43:20.000Z");
  assert.equal(plainTimes("| 항목 | 2026-10-09 11:43 관측 |", t), "| 항목 | 10.09 20:43 관측 |");
  assert.equal(plainTimes("at 2026-10-09 11:43:20 UTC, then", t), "at 10.09 20:43, then");
  assert.equal(plainTimes("2026-10-01T00:00:00Z에 정식", t), "2026.10.01 09:00에 정식");
});

test("a replayed answer keeps to the time it carries now, and the times inside it move along", () => {
  const evidence = [
    telemetry(2, "근권 온도", "16.4 °C", "2026-10-09T11:48:59+00:00"),
    live("2구역 근권 온도 최근 추세", '2구역 (zone-b), 2026-10-09T11:42:00Z부터 2026-10-09T11:48:59Z까지 7개 관측. 구간 첫 관측 {"timestamp": "2026-10-09T11:42:58Z"}'),
  ];
  const t = turn({ evidence, recordedAt: "2026-12-22T05:49:20Z" });
  // The farm itself: the readings' own time, however late the answer was written.
  assert.equal(basisAt(t), "2026-10-09T11:48:59.000Z");
  assert.equal(ownRecord("정식일 2026-08-20", t), "정식일 2026-08-20");
  const page = globalThis as { __smartfarmReplay?: { capturedAt: string } };
  page.__smartfarmReplay = { capturedAt: "2026-10-09T11:49:40Z" };
  try {
    assert.equal(basisAt(t), "2026-12-22T05:49:20Z");
    assert.match(plainTimes("관측 시각: 2026-10-09T11:48:57+00:00", t), /14:49$/);
    assert.match(plainTimes("from 16.6°C at 11:42:58 to 16.0°C at 11:48:59, next at 08:00:00", t), /at (?:12\.22 )?14:43 to 16\.0°C at (?:12\.22 )?14:49, next at 08:00:00$/);
    assert.equal(ownRecord("정식일 2026-08-20", t), "정식일 2026-11-02");
    assert.equal(basisAt(turn({ evidence: [guide], recordedAt: "2026-12-22T05:20:00Z" })), "2026-12-22T05:20:00Z");
  } finally {
    delete page.__smartfarmReplay;
  }
});

test("a Korean text keeps the Korean zone names on the English screen", () => {
  const label = (id: string) => (id === "zone-a" ? "Zone A" : "Farm");
  assert.equal(zonesIn("A구역", () => "A구역")("zone-a"), "A구역");
  setLang("en");
  assert.equal(zonesIn("2구역의 모든 센서가 정상입니다.", label)("zone-a"), "A구역");
  assert.equal(zonesIn("2구역의 모든 센서가 정상입니다.", label)("farm"), "Farm");
  assert.equal(zonesIn("Zone 2 is steady.", label)("zone-a"), "Zone A");
});

test("a list under a line stays under that line, and flat lists stay plain text", () => {
  const flat = "앞 문장\n\n- 하나\n- 둘\n\n1. 첫째\n2. 둘째";
  assert.deepEqual(nestedLists(flat), [flat]);
  // A slip of one space is not a level.
  assert.deepEqual(nestedLists("- 하나\n - 둘"), ["- 하나\n - 둘"]);
  assert.deepEqual(nestedLists("## 관측\n- 냉각기 켜짐 [1]\n- 최신 값:\n  - 근권 **16°C** [2]\n    1. 다시 읽기\n\n  - 배지 16°C\n- 순변화\n\n끝 문장"), [
    "## 관측",
    { ordered: false, items: [
      { text: "냉각기 켜짐 [1]", inner: null },
      { text: "최신 값:", inner: { ordered: false, items: [
        { text: "근권 **16°C** [2]", inner: { ordered: true, items: [{ text: "다시 읽기", inner: null }] } },
        { text: "배지 16°C", inner: null },
      ] } },
      { text: "순변화", inner: null },
    ] },
    "끝 문장",
  ]);
  assert.deepEqual(nestedLists(""), []);
});

/* ---------------------------------------------------------------- how it stands, and what holds a zone */
test("the server's verdict is said in three words and never guessed", () => {
  const said = (status: string) => stateWord(answerState({ stateReview: review({ status }) }));
  assert.deepEqual(["current", "updated", "stale", "needs_confirmation"].map(said), ["상태 유지", "바뀐 부분 고침", "새 질문 필요", "새 질문 필요"]);
  assert.equal(stateWord(answerState({ stateReview: null })), "");
});

test("a zone is held only by an open room-temperature sensor alert of its own", () => {
  const alert = (zoneId: string, id = "farm:air_temperature_c:sensor-health", status = "new") => ({ id, kind: "sensor_health", zoneId, status }) as never;
  assert.deepEqual(heldZones([alert("zone-a")], ["zone-a", "zone-b"]), ["zone-a"]);
  assert.deepEqual(heldZones([alert("zone-a", undefined, "resolved"), alert("zone-b", "farm:air_temperature_c:data-quality")], ["zone-a", "zone-b"]), []);
  assert.deepEqual(turnZones(turn(), ["zone-a", "zone-b"]), ["zone-a"]);
  assert.deepEqual(turnZones(turn({ queryContext: { ...turn().queryContext!, zoneScopeMode: "all" } }), ["zone-a", "zone-b"]), ["zone-a", "zone-b"]);
});

/* ---------------------------------------------------------------- earlier answers */
const revised = turn({ id: "t2", responseId: "r2", recordedAt: "2026-10-09T12:00:00Z", stateReview: review({ status: "updated", previous_response_id: "r1", refresh_count: 1, units: [{ id: "state", text: "가", evidence_ids: [] }] }), assistantMessage: { id: "b", role: "assistant", content: "가", createdAt: "" } as never });

test("a replaced answer leaves the list to the one that replaced it, newest first", () => {
  const first = turn();
  const other = turn({ id: "t3", responseId: "r3", recordedAt: "2026-10-09T10:00:00Z" });
  const failed = turn({ id: "t4", responseId: null, status: "error" });
  assert.deepEqual([...replacedIds([first, revised])], ["r1"]);
  assert.deepEqual(pastTurns([other, first, revised, failed]).map((t) => t.id), ["t2", "t3"]);
  assert.deepEqual(pastTurns([other, first, revised], "t2").map((t) => t.id), ["t3"]);
  assert.equal(firstWritten(revised, [first, revised]).id, "t1");
  assert.equal(firstWritten(revised, [revised]).id, "t2");
});

test("an answer written from its parts alone is known by its text", () => {
  assert.equal(onlyUnits(revised), true);
  assert.equal(onlyUnits(turn({ stateReview: review({ units: [{ id: "state", text: "가", evidence_ids: [] }] }) })), false);
});

test("a question names the place it was asked at", () => {
  const at = (over: Record<string, unknown>) => askedAt({ queryContext: { ...turn().queryContext!, ...over } }, (id) => (id === "zone-a" ? "A구역" : "B구역"));
  assert.equal(at({ bedId: "bed-04", tier: 1 }), "4번 베드 1단");
  assert.equal(at({ bedId: "bed-10", tier: null }), "10번 베드");
  assert.equal(at({}), "A구역");
  assert.equal(at({ zoneScopeMode: "all" }), "농장 전체");
  setLang("en");
  assert.equal(at({ bedId: "bed-04", tier: 1 }), "Bed 4, tier 1");
});

test("ticked work is kept per answer, and a broken or refused store does no harm", () => {
  const box = new Map<string, string>();
  const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
  let ticks = toggleTick(toggleTick({}, "r1", 2), "r1", 0);
  assert.deepEqual(ticks, { r1: [0, 2] });
  writeTicks(store, ticks);
  assert.deepEqual(readTicks(store), { r1: [0, 2] });
  ticks = toggleTick(toggleTick(ticks, "r1", 0), "r1", 2);
  assert.deepEqual(ticks, {});
  box.set(TICKS_KEY, "[broken");
  assert.deepEqual(readTicks(store), {});
  assert.deepEqual(readTicks(null), {});
  assert.doesNotThrow(() => writeTicks({ getItem: () => null, setItem: () => { throw new Error("full"); } }, { r1: [1] }));
  const many = Array.from({ length: 70 }, (_, i) => `r${i}`).reduce((t, id) => toggleTick(t, id, 0), {} as Record<string, number[]>);
  assert.equal(Object.keys(many).length, 60);
  assert.ok(!("r0" in many) && "r69" in many);
});

test("a dash alone in a cell stays a dash, and one in a sentence becomes a comma", () => {
  assert.equal(plainMarks("| CO₂ | — | 560 |"), "| CO₂ | - | 560 |");
  assert.equal(plainMarks("환기팬 — 가동"), "환기팬, 가동");
});

test("a list of work goes back to the lines it was taken from", () => {
  const list = firstList("먼저 봅니다.\n1. 온도계\n2. 배선\n\n끝입니다.")!;
  assert.equal(listText({ title: "할 일", ...list }), "먼저 봅니다.\n\n1. 온도계\n2. 배선\n\n끝입니다.");
});

test("a Korean heading is named by what it is on the English screen, and an English one stays", () => {
  assert.equal(sectionTitle({ title: "점검 순서", kind: "do" }), "점검 순서");
  setLang("en");
  assert.equal(sectionTitle({ title: "점검 순서", kind: "do" }), "What to check on site");
  assert.equal(sectionTitle({ title: "Field checks", kind: "do" }), "Field checks");
  assert.equal(sectionTitle({ title: null, kind: "other" }), null);
});

/* ---------------------------------------------------------------- the search over stored records */
test("the server's fixed lines read in the screen's language, and every other line stays", () => {
  const found = "검색된 근거: 운영 SOP (본문 구간 1), 공개 농업 자료 · 섹션 7 (섹션 7). 판단의 문장은 원문에서 그대로 옮겼으며, 현재 답변은 검색 결과를 정리한 로컬 요약입니다.";
  assert.equal(frameLine(found), "찾은 자료: 운영 SOP (본문 구간 1), 공개 농업 자료 · 섹션 7. 판단의 문장은 원문에서 그대로 옮겼으며, 이 답은 농장 서버가 찾은 자료를 정리한 글입니다.");
  assert.equal(frameLine("- 센서 하나만 급격하게 상승하면 점검을 우선한다. [2]"), "- 센서 하나만 급격하게 상승하면 점검을 우선한다. [2]");
  setLang("en");
  assert.equal(frameLine("재배 자료에는 이렇게 나옵니다."), "The growing guides say, in Korean:");
  assert.equal(frameLine("1. 센서 원시값과 관측 시각을 확인합니다."), "1. Check the sensor's raw value and when it was read.");
  assert.match(frameLine(found), /^Sources found: 운영 SOP \(passage 1\), 공개 농업 자료 · 섹션 7\. The sentences/);
});

test("Korean is marked as Korean on the English screen, and a Korean title in an English sentence is not", () => {
  assert.equal(isKorean("센서 하나만 상승하면 SOP에 따라 점검한다."), true);
  assert.equal(isKorean("“고추냉이 재배 기술 자료, 42쪽” separates water cultivation from field cultivation."), false);
  assert.equal(isKorean("18 °C"), false);
  assert.equal(foreign("Good Agricultural Practices for wasabi"), "en", "an English guide on the Korean screen");
  assert.equal(foreign("고추냉이 GAP 자료"), undefined);
  const mixed = "The growing guides say, in Korean:\n- 센서 점검을 우선한다.\n- Root zone first.\n\nCheck again tomorrow.";
  assert.deepEqual(languageRuns(mixed), [mixed]);
  setLang("en");
  assert.equal(foreign("“고추냉이 재배 기술 자료, 42쪽” separates water cultivation from field cultivation."), undefined);
  assert.equal(foreign("静岡水わさびの伝統栽培"), "ja");
  assert.deepEqual(languageRuns(mixed), ["The growing guides say, in Korean:", "- 센서 점검을 우선한다.\n- Root zone first.", "Check again tomorrow."]);
});

test("a search for one day covers that day in farm time, and a tier only counts with its bed", () => {
  const url = new URL(logQuery({ kind: "control", place: "bed-04", tier: "1", date: "2026-12-22" }), "http://x");
  assert.deepEqual(Object.fromEntries(url.searchParams), { kind: "control", bed_id: "bed-04", tier: "1", since: "2026-12-21T15:00:00.000Z", until: "2026-12-22T15:00:00.000Z" });
  assert.equal(logQuery({ kind: "all", place: "zone-a", tier: "1", date: "" }, 12), "/v1/operations/history?kind=all&zone_id=zone-a&cursor=12");
  assert.equal(logQuery({ kind: "all", place: "", tier: "", date: "not a day" }), "/v1/operations/history?kind=all");
});

test("a stored record is named by its kind and says only what it holds", () => {
  assert.deepEqual(["cultivation_observed", "control.proposal_created", "advisor.question", "video.camera_ask", "started"].map(logKind), ["재배", "설비", "AI 상담", "카메라", "운영"]);
  const event = (id: string, event_type: string, details: Record<string, unknown> = {}) => ({ id, event_type, created_at: "2026-10-09T11:42:18Z", details });
  const lines = logLines([
    event("1", "cultivation_harvest_recorded", { note: " 잎 끝이 마름 " }), event("2", "advisor.question", { advisor_intent: "live_status", control_draft_created: true }),
    event("3", "video.camera_ask", { decision: "abstain" }), event("4", "started"),
  ], (z) => z);
  assert.deepEqual(lines.map((l) => [l.what, l.note]), [["수확", "잎 끝이 마름"], ["현재 상태 질문, 조정안 만듦", ""], ["영상 질문, 판단 보류", ""], ["", ""]]);
});

test("a change of equipment is one line that says how far it got", () => {
  const step = (id: string, event_type: string, details: Record<string, unknown>) => ({ id, event_type, created_at: "2026-10-09T11:42:18Z", details: { proposal_id: "p1", ...details } });
  const made = step("1", "control.proposal_created", { preview_device_id: "root_zone_chiller", mcp_target_value: true, zone_id: "zone-b" });
  const sent = step("2", "control.execution_tracked", { execution_count: 1 });
  const applied = step("3", "control.proposal_approved", { verification_status: "verified", zone_id: "zone-b" });
  const zone = (id: string) => (id === "zone-b" ? "B구역" : id);
  assert.deepEqual(logLines([applied, sent, made], zone).map((l) => [l.id, l.kind, l.what]), [["3", "설비", "B구역 냉각기 가동, 적용 확인"]]);
  assert.equal(logLines([made], zone)[0].what, "B구역 냉각기 가동, 변경 내용 만듦");
  assert.equal(logLines([step("4", "control.rejected", {}), made], zone)[0].what, "B구역 냉각기 가동, 허용 안 함");
  assert.equal(logLines([step("5", "control.proposal_created", { preview_device_id: "roof_vent", mcp_target_value: 12.4 })], zone)[0].what, "천창 12% 열림, 변경 내용 만듦");
});

test("what went wrong is said without the program's words, and the server's own sentence stays", () => {
  assert.equal(troubleText("API에 연결할 수 없습니다."), "서버에 연결되지 않습니다. 네트워크를 확인하세요.");
  assert.equal(troubleText("API 응답 시간이 초과되었습니다."), "응답이 늦어 기다리기를 멈췄습니다. 잠시 후 다시 해 보세요.");
  assert.equal(troubleText("기록해 둔 추천 질문에만 답합니다."), "기록해 둔 추천 질문에만 답합니다.");
  setLang("en");
  assert.match(troubleText("TypeError: Failed to fetch"), /cannot be reached/);
});

test("on the English screen a question that was turned down is answered in English, whatever the client says in Korean", () => {
  setLang("en");
  const turnedDown: [unknown, number][] = [
    ["Farm state changed", 409], ["Forbidden", 403], ["Bad gateway", 502], [null, 500],
    [[{ type: "string_too_long", loc: ["body", "question"], ctx: { max_length: 900 } }], 422],
    [[{ type: "string_too_short", loc: ["body", "question"] }], 422],
    [[{ type: "value_error", loc: ["body", "question"], msg: "bad" }], 422], [[], 422],
  ];
  for (const [detail, status] of turnedDown) assert.doesNotMatch(troubleText(normalizeApiErrorDetail(detail, status)), /[가-힣]/, String(status));
  assert.doesNotMatch(troubleText("응답이 늦어 기다리기를 멈췄습니다. 잠시 후 다시 해 보세요."), /[가-힣]/);
  assert.doesNotMatch(troubleText("서버에 연결되지 않습니다. 네트워크를 확인하세요."), /[가-힣]/);
  assert.equal(foreign(troubleText("이 농장에서는 물을 수 없습니다.")), "ko", "a sentence only the server has stays as it is, marked");
});

test("a suggested question keeps its short name wherever it was asked", () => {
  const all = (harvestInDays: number | null, title = "재배실 온도 센서 점검") => suggestedQuestions({
    crop: "고추냉이", harvestInDays, recentControl: { device: "근권 냉각기", value: "냉각 켜기" },
    alerts: [{ title, kind: "sensor_health", severity: "critical" }, { title: "근권 온도 상승 경보", kind: "crop_risk", severity: "warning" }],
  }, 9);
  for (const lang of ["ko", "en"] as const) {
    setLang(lang);
    for (const s of [...all(3), ...all(0, "센서 응답 없음"), ...all(-2)]) assert.equal(questionName(s.question), s.label);
  }
  assert.equal(all(3).length, 7);
  assert.equal(questionName("오늘 난방을 켜도 되나요?"), "오늘 난방을 켜도 되나요?");
});

/* ---------------------------------------------------------------- the public demo */
const POSTS = { posts: [
  { path: "/v1/advisor/questions", body: { question: "상태", bed_id: null, tier: null, selected_zone_ids: [], zone_scope_mode: "all" } },
  { path: "/v1/advisor/questions", body: { question: "점검", bed_id: null, tier: null, selected_zone_ids: ["zone-a"], zone_scope_mode: "focused" } },
  { path: "/v1/advisor/questions", body: { question: "기준", bed_id: "bed-04", tier: 1, selected_zone_ids: ["zone-a"], zone_scope_mode: "focused" } },
  { path: "/v1/advisor/questions", body: { question: "상태", bed_id: null, tier: null, selected_zone_ids: [], zone_scope_mode: "all", answer_language: "en" } },
  { path: "/v1/video/cameras/ask", body: { question: "잎" } },
  { path: "/v1/other", body: null },
] };
test("the demo offers only what it can answer from this place, in this language", () => {
  const recorded = recordedQuestions(POSTS);
  assert.equal(recorded.length, 4);
  const offer = (question: string) => ({ question });
  const ask = (zoneId: string | null, bedId: string | null, tier: number | null, lang = "ko") =>
    answered(recorded, { zoneId, bedId, tier }, lang, ["상태", "기준", "전망"].map(offer), offer).map((s) => s.question);
  assert.deepEqual(ask(null, null, null), ["상태"]);
  assert.deepEqual(ask("zone-a", "bed-04", 1), ["기준"]);
  // None of the suggestions was recorded for the zone: what was asked there stands in.
  assert.deepEqual(ask("zone-a", null, null), ["점검"]);
  assert.deepEqual(ask("zone-a", "bed-04", 2), []);
  assert.deepEqual(ask("zone-b", null, null), []);
  assert.deepEqual(ask("zone-a", null, null, "en"), []);
  assert.deepEqual(recordedQuestions(null), []);
});

test("a place without a recorded answer says where the answers are", () => {
  const recorded = recordedQuestions(POSTS);
  const label = (id: string) => (id === "zone-a" ? "A구역" : id);
  assert.equal(demoNote(recorded, { zoneId: "zone-a", bedId: null, tier: null }, "ko", label), null);
  assert.equal(demoNote(recorded, { zoneId: "zone-b", bedId: null, tier: null }, "ko", label), "공개 데모에는 이 자리의 답이 없습니다. 농장 전체, A구역, 4번 베드 1단에서 물으면 답을 볼 수 있습니다.");
  assert.equal(demoNote([], { zoneId: "zone-b", bedId: null, tier: null }, "ko", label), null);
  setLang("en");
  assert.equal(demoNote([...recorded, { question: "x", lang: "en", zoneId: null, bedId: "bed-04", tier: 1 }], { zoneId: "zone-b", bedId: null, tier: null }, "en", label), "The public demo has no answer for this place. It has answers for the whole farm and Bed 4 tier 1.");
});

test("how an answer stands is one word: a moved reading comes before 'still holds'", () => {
  const now = (state: "kept" | "revised" | "ask" | "none", over = {}) => standing(state, { moved: 0, blind: false, checked: false, ...over });
  assert.deepEqual(now("kept"), { word: "상태 유지", lamp: "ok", since: false });
  assert.deepEqual(now("kept", { moved: 2 }), { word: "바뀐 값 2개", lamp: "warn", since: true }, "green words never stand beside readings that moved");
  assert.deepEqual(now("kept", { moved: 2, checked: true }), { word: "답 그대로", lamp: "ok", since: false }, "a person has had it checked against them");
  assert.equal(now("kept", { blind: true })?.lamp, "off", "with no link nothing was compared");
  assert.equal(now("ask", { moved: 2 })?.lamp, "warn");
  assert.equal(now("none"), null);
});

test("Korean text is marked only where the screen is not Korean", () => {
  assert.equal(foreign("센서 점검 방법"), undefined);
  setLang("en");
  assert.equal(foreign("센서 점검 방법"), "ko");
  assert.equal(foreign("How to check sensors"), undefined);
});

test("an answer that searched nothing names no search method", () => {
  const readings = turn({ evidence: [telemetry(1, "근권 온도", "18 °C")], retrieval: { channels: ["dense", "sparse"] } as never });
  assert.equal(retrievalSummary(readings), "참고 자료 없음. 측정값만 사용");
  assert.equal(retrievalSummary(turn({ retrieval: { channels: ["dense", "sparse"] } as never })), "자료 1개, 의미 검색 + 낱말 검색");
});

test("spoken words follow what is typed and never take its place", () => {
  assert.equal(spoken("B구역 물을 ", " 더 줘야 하나요"), "B구역 물을 더 줘야 하나요");
  assert.equal(spoken("", "환기를 언제 하나요"), "환기를 언제 하나요");
  assert.equal(spoken("가".repeat(LONGEST), "나").length, LONGEST);
});

test("an earlier answer is found by its question, its place or its day", () => {
  const row = ["센서 점검 방법", "온도 센서 고장 점검 방법", "4번 베드", "12.20 14:03"];
  assert.ok(saysAll(row, "4번 센서"));
  assert.ok(saysAll(row, "12.20"));
  assert.ok(!saysAll(row, "5번 센서"));
  assert.ok(saysAll(row, ""));
});

test("a photo is turned down in words a person can act on", () => {
  assert.equal(photoFault({ type: "image/jpeg", size: 5e6 }), null);
  assert.match(photoFault({ type: "application/pdf", size: 1000 })!, /JPG, PNG, WEBP/);
  assert.match(photoFault({ type: "image/png", size: 60e6 })!, /6MB/);
  assert.match(photoRefusal(Object.assign(new Error("Conflict"), { status: 409 })), /설정/);
  assert.equal(photoRefusal(Object.assign(new Error("이 베드에는 재배 기록이 없습니다."), { status: 422 })), "이 베드에는 재배 기록이 없습니다.", "the server's own Korean sentence stays");
  setLang("en");
  assert.doesNotMatch(photoRefusal(Object.assign(new Error("이 베드에는 재배 기록이 없습니다."), { status: 422 })), /[가-힣]/);
});

test("a photo's findings become a question the guides can answer, and nothing seen asks nothing", () => {
  const finding = (text: string) => ({ text, confidence: 0.8 });
  assert.equal(photoQuestion({ findings: [finding("잎끝이 갈색입니다.")], symptoms: ["황변", "시듦"] } as never), "고추냉이 잎 황변 시듦 원인");
  assert.equal(photoQuestion({ findings: [finding("잎끝이 갈색입니다.")], symptoms: [] } as never), "고추냉이 잎끝이 갈색입니다 원인과 확인 방법");
  assert.equal(photoQuestion({ findings: [], symptoms: [] } as never), null);
});

test("the guides to choose from are the library's: one row a guide, official ones first, two of one name told apart", () => {
  const doc = (id: string, title: string, over: Partial<KnowledgeDocument> = {}) => ({ id, title, sourceGroupId: id, status: "ready", retrievalState: "active", scope: "public", evidenceClass: "peer_reviewed", issuer: "Kew Science · Plants", publishedYear: null, documentType: null, sourceUrl: null, sourceLocator: null, summary: "", applicability: [], updatedAt: null, ...over }) as unknown as KnowledgeDocument;
  const page = (n: number) => doc(`book_p${n}_${n}`, `고추냉이 재배 기술 자료 · ${n}쪽`, { sourceGroupId: `book-${n}`, sourceUrl: "https://example.org/book.pdf", sourceLocator: `${n}쪽`, evidenceClass: "official_agronomy", issuer: "농촌진흥청" });
  const guides = guidesToPick([
    doc("a", "고추냉이 학술 논문 · 섹션 1", { sourceUrl: "https://example.org/papers/one" }), doc("b", "고추냉이 학술 논문 · 섹션 1", { sourceUrl: "https://example.org/papers/two" }),
    page(12), page(5), doc("off", "쉬는 자료", { retrievalState: "paused" }),
  ], "farm-wasabi-a");
  assert.deepEqual(guides.map((g) => g.name), ["고추냉이 재배 기술 자료", "고추냉이 학술 논문", "고추냉이 학술 논문"]);
  assert.deepEqual([...guides[0].documentIds].sort(), ["book_p12_12", "book_p5_5"]);
  assert.equal(guides[0].first, "book_p5_5", "it opens on its lowest page");
  assert.notEqual(guides[1].about, guides[2].about);
  assert.ok(guides.every((g) => !g.about.includes("·")));
  assert.deepEqual(guidesOf(guides, ["b"]).map((g) => g.id), [guides.find((g) => g.documentIds.includes("b"))!.id]);
});

test("sources are numbered as one meets them reading down the answer", () => {
  const [a, b, c, d] = ["readings", "guide 1", "guide 2", "guide 1, page 9"], groups = [{ id: "live", passages: [a] }, { id: "g1", passages: [b, d] }, { id: "g2", passages: [c] }];
  assert.deepEqual(inReadingOrder(groups, [a, b, c, d], "물 온도를 봅니다 [3]. 습도는 [4][3], [표](x) [9].").map((g) => g.id), ["g2", "g1", "live"]);
  assert.deepEqual(inReadingOrder(groups, [a, b, c, d], "근거 표시가 없는 답.").map((g) => g.id), ["live", "g1", "g2"]);
});
