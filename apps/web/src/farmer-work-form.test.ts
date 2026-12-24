import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { draftLacks, fieldFault, harvestDateFaults, readFailure, saveFailure, worthRetry, writeWords } from "./farmer/console/work-form.ts";
import { setLang } from "./farmer/i18n.ts";

const weight = { label: "수확한 무게", unit: "kg", type: "number", min: "0.001" };
const plants = { label: "재배를 마친 포기", unit: "포기", type: "number", min: "0", max: "24" };

test("a field that can be saved has nothing said about it", () => {
  assert.equal(fieldFault(weight), "");
});

test("each fault says what to put right, with the right particle", () => {
  assert.equal(fieldFault({ ...weight, missing: true }), "수확한 무게를 적으세요.");
  assert.equal(fieldFault({ label: "작물", type: "text", missing: true }), "작물을 적으세요.");
  assert.equal(fieldFault({ label: "정식일", type: "date", missing: true }), "정식일을 고르세요.");
  assert.equal(fieldFault({ ...weight, under: true }), "0보다 크게 적으세요.");
  assert.equal(fieldFault({ ...plants, over: true }), "24포기 이하로 적으세요.");
  assert.equal(fieldFault({ label: "심은 포기", unit: "포기", type: "number", min: "1", under: true }), "1포기 이상으로 적으세요.");
  assert.equal(fieldFault({ ...plants, step: true }), "소수점 없이 적으세요.");
  assert.equal(fieldFault({ ...weight, step: true }), "소수점 아래 셋째 자리까지 적을 수 있습니다.");
  assert.equal(fieldFault({ label: "작업한 날짜와 시각", type: "datetime-local", over: true }), "지금보다 늦은 시각은 적을 수 없습니다.");
  assert.equal(fieldFault({ label: "정식일", type: "date", bad: true, missing: true }), "날짜를 끝까지 적으세요.");
});

test("the dates of a new crop follow one another", () => {
  assert.deepEqual(harvestDateFaults("2026-10-01", "", ""), {});
  assert.deepEqual(harvestDateFaults("2026-10-01", "2028-01-01", "2028-01-15"), {});
  assert.deepEqual(Object.keys(harvestDateFaults("2026-10-01", "2026-09-01", "")), ["from"]);
  assert.deepEqual(Object.keys(harvestDateFaults("2026-10-01", "", "2028-01-15")), ["from"]);
  assert.deepEqual(Object.keys(harvestDateFaults("2026-10-01", "2028-01-15", "2028-01-01")), ["to"]);
});

test("a refusal is said in the reader's language", () => {
  const refused = (message: string, status?: number) => Object.assign(new Error(message), status ? { status } : {});
  assert.equal(saveFailure(refused("이미 재배 중인 단입니다.", 409)), "이미 재배 중인 단입니다.");
  assert.match(saveFailure(refused("장치나 측정값, 앞선 요청의 상태가 달라졌습니다.", 409)), /최신 기록을 확인/);
  assert.equal(saveFailure(refused("공개 데모는 저장하지 않습니다.", 403)), "공개 데모는 저장하지 않습니다.");
  setLang("en");
  try {
    for (const e of [refused("권한", 403), refused("이미 재배 중인 단입니다.", 409), refused("입력", 422), refused("연결")]) assert.doesNotMatch(saveFailure(e), /[가-힣]/);
    assert.doesNotMatch(fieldFault({ label: "Weight harvested", unit: "kg", type: "number", missing: true }), /[가-힣]/);
    assert.equal(fieldFault({ label: "Plants finished", unit: "plants", type: "number", max: "24", over: true }), "Enter 24 or less.");
  } finally { setLang("ko"); }
});

test("a failed reading is said in the reader's language, never in the server's own terms", () => {
  const failed = (message: string, status?: number) => Object.assign(new Error(message), status ? { status } : {});
  const developer = [failed("Internal Server Error", 500), failed("metric not found", 404), failed("농장 정보를 불러오지 못했습니다. 연결을 다시 확인해 주세요.", 502), failed("요청 결과를 확인하지 못했습니다. 연결과 입력 내용을 확인하세요.", 422)];
  for (const e of developer) assert.equal(readFailure(e, "기록을 불러오지 못했습니다."), "기록을 불러오지 못했습니다.");
  // A dropped line is not told to look for the result of a request: nothing was changed.
  assert.equal(readFailure(failed("연결을 확인하지 못했습니다. 같은 요청으로 결과를 다시 확인하세요."), "기록"), "서버에 연결되지 않습니다. 네트워크를 확인하세요.");
  assert.equal(readFailure(failed("재배 자료를 검색할 수 없습니다.", 503), "자료"), "재배 자료를 검색할 수 없습니다.");
  setLang("en");
  try {
    for (const e of [...developer, failed("연결"), failed("재배 자료를 검색할 수 없습니다.", 503)]) assert.doesNotMatch(readFailure(e, "Could not load the records."), /[가-힣]|Internal|metric not/);
  } finally { setLang("ko"); }
});

test("what the demo says about its own recording is kept as it words it", () => {
  const refusals = [...readFileSync(new URL("./demo/replay.ts", import.meta.url), "utf8").matchAll(/json\(\{ detail: L\("([^"]+)", "([^"]+)"\)/g)];
  assert.ok(refusals.length >= 3);
  for (const [lang, at] of [["ko", 1], ["en", 2]] as const) {
    setLang(lang);
    try { for (const r of refusals) assert.equal(readFailure(Object.assign(new Error(r[at]), { status: 404 }), "own"), r[at]); } finally { setLang("ko"); }
  }
});

test("asking again is offered only when it can help", () => {
  assert.deepEqual([undefined, 500, 503].map((status) => worthRetry(Object.assign(new Error("x"), { status }))), [true, true, true]);
  assert.deepEqual([403, 404, 422].map((status) => worthRetry(Object.assign(new Error("x"), { status }))), [false, false, false]);
});

test("an unanswered save is told from the others by what it records", () => {
  const words = (payload: Record<string, unknown>) => writeWords({ path: "/", payload });
  assert.equal(words({ kind: "harvest", weight_kg: 0.3, removed_count: 1 }), "수확 0.3kg");
  assert.equal(words({ kind: "observation", growth_percent: 65 }), "자람 정도 65%");
  assert.equal(words({ kind: "correction", weight_kg: 0.5 }), "정정 0.5kg");
  assert.equal(words({ kind: "closure", reason: "dead" }), "재배 종료");
  assert.equal(words({ cycles: [{}, {}] }), "새 재배 2곳");
  setLang("en");
  try { assert.equal(words({ cycles: [{}] }), "New crop, 1 place"); assert.equal(words({ kind: "harvest", weight_kg: 0.3 }), "Harvest 0.3kg"); } finally { setLang("ko"); }
});

test("a draft says what it still lacks in the reader's language, whatever the server calls it", () => {
  const draft = { kind: "harvest" as const, bed_id: "bed-11", tier: 1, weight_kg: null, removed_count: 2, growth_percent: null, note: null };
  assert.equal(draftLacks({ draft: { ...draft, weight_kg: 0.4 }, missing: [], message: null }), "");
  assert.equal(draftLacks({ draft, missing: ["weight_kg"], message: null }), "빠진 항목: 수확한 무게");
  assert.equal(draftLacks({ draft, missing: ["무게"], message: "무게를 적어 주세요." }), "무게를 적어 주세요.");
  setLang("en");
  try {
    assert.equal(draftLacks({ draft, missing: ["무게"], message: "무게를 적어 주세요." }), "Missing: weight harvested");
    assert.equal(draftLacks({ draft: { ...draft, kind: null }, missing: ["kind"], message: null }), "Missing: kind of record");
    assert.doesNotMatch(draftLacks({ draft: { ...draft, weight_kg: 0.4 }, missing: ["베드"], message: null }), /[가-힣]/);
  } finally { setLang("ko"); }
});
