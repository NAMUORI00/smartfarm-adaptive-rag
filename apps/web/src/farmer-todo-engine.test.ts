import test from "node:test";
import assert from "node:assert/strict";
import { buildBrief } from "./farmer/ai-brief.ts";
import type { BriefInput } from "./farmer/ai-brief.ts";
import { briefOrder, nextHarvest, placedWhat } from "./farmer/console/brief-lines.ts";
import { incidents, incidentsText, openIncidents } from "./farmer/console/incidents.ts";
import { linkWord } from "./farmer/console/log-words.ts";
import { setLang } from "./farmer/i18n.ts";
import { shortAlertTitle } from "./farmer/todo-engine.ts";
import type { CropCycle } from "./farm-spatial.ts";
import type { Alert } from "./types.ts";

/* The first list of things to do was ranked by a function of its own. The AI
   brief ranks them now; what that list promised still has to hold there. */

const zoneLabel = (id?: string | null) => (id === "zone-a" ? "A구역" : id === "zone-b" ? "B구역" : "농장");
const quiet: BriefInput = {
  connected: true, alerts: [], metrics: [], thresholds: [], actuators: [], pending: [], cycles: [],
  beds: [{ id: "bed-10", label: "10번 베드", zone_id: "zone-b" }], zoneLabel, cameras: [], turns: [], now: Date.parse("2026-09-28T01:00:00Z"),
};
const TITLES: Record<string, string> = { root_zone_temperature_c: "근권 온도 경보", relative_humidity_pct: "상대 습도 경보", air_temperature_c: "재배실 온도 센서 건전성 경보" };
const alert = (severity: Alert["severity"], zoneId: string, metric = "root_zone_temperature_c", rule = metric === "air_temperature_c" ? "sensor-health" : "threshold:high"): Alert => ({
  id: `farm:${zoneId}:${metric}:${rule}`, occurrenceId: `${zoneId}:${metric}:${rule}`, severity, title: TITLES[metric], detail: "", status: "new", acknowledged: false,
  kind: metric === "air_temperature_c" ? "sensor_health" : "crop_risk", zoneId, occurredAt: "2026-09-28T00:00:00Z",
}) as unknown as Alert;
const pump = { target: "irrigation_pump", zoneId: "zone-a" };
const list = (input: BriefInput) => briefOrder(buildBrief(input));

test("a lost connection outranks every other item", () => {
  const [first] = list({ ...quiet, connected: false, alerts: [alert("critical", "zone-a")], pending: [pump, { ...pump, zoneId: "zone-b" }] });
  assert.deepEqual([first.go, first.todo, first.tone], ["reconnect", "다시 연결", "attention"]);
});

test("a critical zone comes before an unconfirmed control, which comes before warnings", () => {
  const items = list({ ...quiet, alerts: [alert("warning", "zone-b"), alert("critical", "zone-a")], pending: [pump] });
  assert.deepEqual(items.map((i) => [i.go === "pending" ? "pending" : "alert", i.tone, i.anchor?.zoneId]), [["alert", "danger", "zone-a"], ["pending", "attention", "zone-a"], ["alert", "attention", "zone-b"]]);
});

test("alerts of one zone collapse into a single item that names the count", () => {
  const open = openIncidents(incidents([alert("warning", "zone-a", "relative_humidity_pct"), alert("critical", "zone-a"), alert("warning", "zone-b")], []));
  // On the plan a zone carries one tag, and on the bar the whole farm one line: the most serious by name, the rest by number.
  assert.equal(incidentsText(open.filter((i) => i.zoneId === "zone-a")), "근권 온도 높음 외 1건");
  assert.equal(incidentsText(open), "근권 온도 높음 외 2건");
  assert.equal(incidentsText([]), "");
});

test("the first line names the place and the thing to check, not the operator alert title", () => {
  assert.equal(shortAlertTitle("재배실 온도 센서 건전성 경보"), "재배실 온도 센서 확인");
  assert.equal(shortAlertTitle("근권 온도 경보"), "근권 온도");
  assert.equal(shortAlertTitle("습도  경보"), "습도");
  const [first] = list({ ...quiet, alerts: [alert("warning", "zone-a", "air_temperature_c")] });
  assert.equal(placedWhat(first, zoneLabel), "A구역 재배실 온도 센서 이상 의심");
  assert.equal(first.todo, "센서 점검");
});

test("two notices with the same title count as one problem", () => {
  const twice = [alert("critical", "zone-a", "air_temperature_c"), alert("warning", "zone-a", "air_temperature_c", "data-quality")];
  assert.equal(list({ ...quiet, alerts: twice }).length, 1);
  assert.equal(openIncidents(incidents(twice, [])).length, 1);
});

test("open patrol records become the primary action when nothing else is wrong", () => {
  const event = { id: "e1", checkId: "aisle", cameraId: "cam-a1", cameraTitle: "A구역 통로", zoneId: "zone-a", bedId: null, title: "통로 막힘 확인", text: "수레가 통로의 일부를 차지합니다.", ask: null, synthetic: false, createdAt: "2026-09-28T00:00:00Z" };
  const items = list({ ...quiet, cameraEvents: [event] });
  assert.deepEqual(items.map((i) => i.go), ["camera"]);
});

test("stale advice and active cases are listed after observation problems", () => {
  const turn = { id: "t1", status: "complete", recordedAt: "2026-09-28T00:50:00Z", queryContext: { selectedZoneIds: ["zone-b"] }, stateReview: { status: "stale" } } as unknown as BriefInput["turns"][number];
  const items = list({ ...quiet, alerts: [alert("warning", "zone-a", "air_temperature_c")], turns: [turn] });
  assert.deepEqual(items.map((i) => i.go), ["sensor", "advice"]);
  assert.equal(items[1].todo, "다시 묻기");
});

test("a quiet farm offers exactly one calm item pointing at the harvest schedule", () => {
  const cycle = (bed_id: string, tier: number, from: string | null, status = "growing") => ({ bed_id, tier, planned_harvest_from: from, planned_harvest_to: null, status }) as unknown as CropCycle;
  assert.deepEqual(list(quiet), []);
  const next = nextHarvest([cycle("bed-10", 1, "2026-10-20"), cycle("bed-10", 2, "2026-10-08"), cycle("bed-10", 3, null), cycle("bed-10", 4, "2026-10-01", "completed")], () => "10번 베드", quiet.now);
  assert.deepEqual(next, { bedId: "bed-10", tier: 2, text: "수확 예정 2건 가운데 10번 베드 2단이 10일 뒤로 가장 가깝습니다." });
  assert.equal(nextHarvest([], () => "", quiet.now), null);
  // One that is due is work of its own, not something to come.
  const due = list({ ...quiet, cycles: [{ bed_id: "bed-10", tier: 1, crop: "고추냉이", remaining_count: 8, planned_harvest_from: "2026-09-20", status: "growing" }] });
  assert.deepEqual(due.map((i) => i.go), ["harvest"]);
});

test("observation problems are not repeated while the connection itself is down", () => {
  const old = { key: "relative_humidity_pct", label: "상대 습도", value: "72", unit: "%", status: "warning", quality: "stale", zoneId: "zone-a" } as BriefInput["metrics"][number];
  assert.deepEqual(list({ ...quiet, connected: false, metrics: [old] }).map((i) => i.go), ["reconnect"]);
});

test("before the first reply the list says it is connecting, not lost or fine", () => {
  assert.deepEqual([linkWord(false, true), linkWord(false, false), linkWord(true, false)], ["연결 중", "수신 끊김", "정상 수신"]);
});

test("in English the list uses English wording and English place names", () => {
  setLang("en");
  try {
    const [lost] = list({ ...quiet, connected: false });
    assert.deepEqual([lost.what, lost.todo], ["Farm data disconnected", "Reconnect"]);
    const open = openIncidents(incidents([alert("warning", "zone-a", "relative_humidity_pct"), alert("critical", "zone-a")], []));
    assert.equal(incidentsText(open), "Root-zone temperature high and 1 more");
    const [first] = list({ ...quiet, alerts: [alert("critical", "zone-a", "air_temperature_c")] });
    assert.match(placedWhat(first, zoneLabel), /^Zone A: Room temperature sensor suspect$/);
    assert.equal(list({ ...quiet, pending: [pump] })[0].what, "Equipment change unconfirmed");
    assert.equal(linkWord(false, true), "Connecting");
  } finally {
    setLang("ko");
  }
});
