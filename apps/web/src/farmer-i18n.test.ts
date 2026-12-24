import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { L, place, prose, setLang, term } from "./farmer/i18n.ts";

test("Korean is the default and returns the Korean wording", () => {
  assert.equal(L("종합 현황", "Overview"), "종합 현황");
  assert.equal(place("A구역"), "A구역");
});

test("English converts places, farm names and fixed alert sentences", () => {
  setLang("en");
  try {
    assert.equal(L("종합 현황", "Overview"), "Overview");
    assert.equal(place("4번 베드"), "Bed 4");
    assert.equal(place("A구역"), "Zone A");
    assert.equal(term("고추냉이 고설베드 A동"), "Wasabi raised-bed House A");
    assert.equal(prose("근권 온도가 시범 운영 재배 기준 범위를 크게 벗어났습니다."), "Root-zone temperature is far outside the trial range.");
    assert.match(prose("온도 센서 값이 물리 허용 범위를 벗어났습니다. 센서, 배선, 통신 상태를 먼저 점검하세요."), /physically possible range/);
    assert.equal(prose("알 수 없는 문장"), "알 수 없는 문장");
  } finally {
    setLang("ko");
  }
});

test("backend sentences are translated whole or kept whole, never mixed word by word", async () => {
  const { backendText, setLang } = await import("./farmer/i18n.ts");
  setLang("en");
  try {
    assert.equal(backendText("온도 센서 값이 물리 허용 범위를 벗어났습니다. 센서, 배선, 통신 상태를 먼저 점검하세요."), "The temperature sensor reading is outside the physically possible range. Check the sensor, wiring and communication first.");
    assert.equal(backendText("재배실 온도와 근권 온도의 차이가 비정상적으로 큽니다. 작물 위험 판단 전에 센서 상태를 점검하세요."), "The gap between Room temperature and Root-zone temperature is abnormally large. Check the sensors before judging crop risk.");
    assert.equal(backendText("재배실 온도가 시범 운영 recipe 상한을 벗어났습니다."), "Room temperature is above the trial upper limit.");
    // An unknown sentence stays Korean rather than turning into "Temperature sensor 값이 …".
    const unknown = "온도 센서 값이 이상하게 흔들립니다.";
    assert.equal(backendText(unknown), unknown);
    assert.equal(backendText("근권 온도"), "Root-zone temperature");
    // The parts of a structured answer read in English, so a rewritten part is legible.
    assert.equal(backendText("재배실 온도 65°C (관측 확인 필요) · 근권 온도 16°C (기준 범위)"), "Room temperature 65°C (reading needs a check) · Root-zone temperature 16°C (in range)");
    assert.equal(backendText("상태가 달라졌습니다. 필요한 조절을 다시 확인한 뒤 허용해 주세요."), "Conditions changed. Review the needed adjustment again before allowing it.");
  } finally {
    setLang("ko");
  }
  assert.equal(backendText("재배실 온도가 시범 운영 recipe 상한을 벗어났습니다."), "재배실 온도가 시범 운영 재배 기준 상한을 벗어났습니다.");
});

test("why a request failed is said in the reader's language, never in the browser's own words", async () => {
  const { backendText, setLang } = await import("./farmer/i18n.ts");
  const { normalizeApiErrorDetail } = await import("./api-error.ts");
  const browser = ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "signal timed out", "signal is aborted without reason", "The user aborted a request.", "The operation was aborted."];
  for (const said of browser) assert.match(backendText(said), /[가-힣]/, said);
  assert.equal(backendText("Failed to fetch"), "서버에 연결되지 않습니다. 네트워크를 확인하세요.");
  // A list the server joins with a middle dot is written with a comma here.
  assert.doesNotMatch(backendText(normalizeApiErrorDetail("changed", 409)), /·/);
  setLang("en");
  try {
    for (const said of browser) assert.doesNotMatch(backendText(said), /[가-힣]|fetch|abort/i, said);
    const refusals = [
      normalizeApiErrorDetail("changed", 409), normalizeApiErrorDetail("forbidden", 403), normalizeApiErrorDetail("broken", 500),
      normalizeApiErrorDetail("device already has the requested state", 409), normalizeApiErrorDetail("idempotency conflict", 409),
      normalizeApiErrorDetail(undefined, 500), normalizeApiErrorDetail([], 422), normalizeApiErrorDetail([{ loc: ["header", "x"] }], 422),
      normalizeApiErrorDetail([{ loc: ["body", "rationale"], type: "string_too_short" }], 422), normalizeApiErrorDetail([{ type: "missing" }], 422),
    ];
    for (const said of refusals) assert.doesNotMatch(backendText(said), /[가-힣]/, said);
  } finally {
    setLang("ko");
  }
});

test("the farm's fixed lines are said in the words of the screens", async () => {
  const { backendText, setLang } = await import("./farmer/i18n.ts");
  assert.equal(backendText("구역 공용 관측 40개 기준입니다. 관측 시각: 2026-10-09T11:56:31Z"), "구역 공용 측정값 40개 기준입니다. 측정 시각: 2026-10-09T11:56:31Z");
  assert.equal(backendText("재배실 온도 65°C (관측 확인 필요)"), "재배실 온도 65°C (센서 확인 필요)");
  // Free text, as an answer of the AI is, keeps its words.
  assert.equal(backendText("- 관측으로 확인한 사실: 외부 풍속이 셉니다."), "- 관측으로 확인한 사실: 외부 풍속이 셉니다.");
  setLang("en");
  try { assert.equal(backendText("구역 공용 관측 40개 기준입니다. 관측 시각: 11:56"), "Based on 40 shared zone readings. Read at: 11:56"); } finally { setLang("ko"); }
});

test("no screen goes back to a word that was given up", () => {
  const korean = /개체|성숙도|관리자|평면도|외부 풍속|판단 유보|센서값|·/, english = /·|\b(?:grey|colour|centre|metres?|litres?|organis\w+|recognis\w+|analysed|catalogue|labelled|cancelled|mould|behaviour|judgement|floor plan|maturity)\b/i;
  // Every pair of wordings written out in the source; the 3D model's files have their own tests.
  const pairs = (source: string) => [...source.matchAll(/\bL\(\s*(["`])((?:\\.|(?!\1).)*)\1\s*,\s*(["`])((?:\\.|(?!\3).)*)\3/g)].map((m) => [m[2], m[4]]);
  const old = (source: string) => pairs(source).filter(([ko, en]) => korean.test(ko) || english.test(en));
  assert.equal(old('L("개체 3", "3 plants"); L(`회색`, `Grey`); L("포기", "plants")').length, 2, "the search itself finds them");
  const root = new URL("./farmer/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll("\\", "/")).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("model/"));
  const read = files.map((f) => [f, readFileSync(new URL(f, root), "utf8")]);
  assert.ok(read.reduce((n, [, text]) => n + pairs(text).length, 0) > 1000);
  assert.deepEqual(read.flatMap(([f, text]) => old(text).map((pair) => [f, ...pair])), []);
});
