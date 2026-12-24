import assert from "node:assert/strict";
import { test } from "node:test";
import type { FarmLayout, CropCycle } from "./farm-spatial.ts";
import type { Actuator, Alert, CultivationStrategyThreshold, DashboardSnapshot, KnowledgeDocument, Metric } from "./types.ts";
import type { CameraFeed } from "./video-api.ts";
import type { BriefItem } from "./farmer/ai-brief.ts";
import { deviceState, finderItems, groupLimit, groupTitle, guideItems, GROUPS, placeForms, placeId, readRecent, remember } from "./farmer/console/finder-items.ts";
import type { FinderData, FinderItem } from "./farmer/console/finder-items.ts";
import { parseRoute } from "./farmer/console/route.ts";
import { excerpt, find, grouped, looser, marked, merged, onKoreanKeys, plain, prepare, search } from "./farmer/console/search.ts";
import { setLang } from "./farmer/i18n.ts";

const now = Date.parse("2026-10-09T03:00:00Z"); // noon in Seoul

/* ---------------------------------------------------------- one small farm */
const zoneOf = (n: number) => (n <= 9 ? "zone-a" : "zone-b");
const bedId = (n: number) => `bed-${String(n).padStart(2, "0")}`;
const numbers = Array.from({ length: 18 }, (_, i) => i + 1);
const MACHINES: [target: string, label: string, valueType: "boolean" | "percentage", value: number | boolean][] = [
  ["root_zone_chiller", "근권 냉각기", "boolean", true], ["heater", "난방기", "boolean", false], ["irrigation_pump", "관수 펌프", "boolean", false],
  ["ventilation_fan", "환기팬", "percentage", 25], ["roof_vent", "천창", "percentage", 12], ["side_vent", "측창", "percentage", 8],
  ["shade_curtain", "차광 커튼", "percentage", 92], ["air_temperature_sensor_reset", "공기 온도 센서", "boolean", true],
];
const zones = ["zone-a", "zone-b"];
const layout = {
  farm_id: "farm-wasabi-a", version: "1", cameras: [],
  beds: numbers.map((n) => ({ id: bedId(n), label: `${n}번 베드`, zone_id: zoneOf(n), position: { x: (n - 1) % 6, y: 0, z: Math.floor((n - 1) / 6) }, tiers: [1, 2, 3, 4].map((tier) => ({ id: `${bedId(n)}-tier-${tier}`, tier, label: `${tier}단` })), camera_ids: [] })),
  zones: [{ id: "zone-a", label: "A구역", bed_ids: numbers.filter((n) => n <= 9).map(bedId) }, { id: "zone-b", label: "B구역", bed_ids: numbers.filter((n) => n > 9).map(bedId) }],
  devices: zones.flatMap((zone_id) => MACHINES.map(([target, label]) => ({ key: `${zone_id}:${target}`, label, zone_id, affected_bed_ids: [] }))),
} as unknown as FarmLayout;
const cycle = (id: string, bed_id: string, tier: number, cultivar: string, remaining_count: number, from: string | null = null, to: string | null = null) =>
  ({ id, bed_id, tier, crop: "고추냉이", cultivar, harvest_part: "잎", remaining_count, planned_harvest_from: from, planned_harvest_to: to, status: "growing", harvests: [] }) as unknown as CropCycle;
const METRICS: [string, string, string, string][] = [
  ["air_temperature_c", "재배실 온도", "18.0", "°C"], ["relative_humidity_pct", "상대 습도", "72", "%"], ["root_zone_temperature_c", "근권 온도", "16.0", "°C"],
  ["supply_ec_ds_m", "공급 EC", "2.05", "dS/m"], ["drain_ec_ds_m", "배액 EC", "2.26", "dS/m"], ["supply_ph", "공급 pH", "6.20", "pH"], ["drain_ph", "배액 pH", "6.32", "pH"], ["co2_ppm", "CO₂", "560", "ppm"],
  ["outside_wind_speed_m_s", "외부 풍속", "1.4", "m/s"], ["rain_detected", "강우 감지", "0", "boolean"],
];
const metric = (zoneId: string, [key, label, value, unit]: (typeof METRICS)[number]) =>
  ({ key, label, value: key === "air_temperature_c" && zoneId === "zone-a" ? "65.0" : value, unit, zoneId, status: "normal", quality: key === "air_temperature_c" && zoneId === "zone-a" ? "bad" : "good", observedAt: "2026-10-09T02:59:58Z" }) as unknown as Metric;
const actuator = (zoneId: string, [target, label, valueType, value]: (typeof MACHINES)[number]) =>
  ({ key: `${zoneId}:${target}`, target, label, state: "", zoneId, mode: zoneId === "zone-b" ? "manual" : "scheduled", health: "normal", effectiveValue: value, capability: { valueType } }) as unknown as Actuator;
const alert = { id: "a1", occurrenceId: "o1", severity: "critical", title: "재배실 온도 센서 건전성 경보", detail: "", time: "", status: "new", kind: "sensor_health", zoneId: "zone-a" } as unknown as Alert;
const snapshot = { metrics: zones.flatMap((z) => METRICS.map((m) => metric(z, m))), actuators: zones.flatMap((z) => MACHINES.map((m) => actuator(z, m))), alerts: [alert] } as unknown as DashboardSnapshot;
const guide = (id: string, title: string, evidenceClass: string, summary: string) =>
  ({ id, sourceGroupId: id, farmId: null, title, scope: "public", version: null, retrievalState: "active", status: "ready", updatedAt: null, tags: [], summary, issuer: "농촌진흥청", publishedYear: 2020, documentType: "웹 문서", sourceUrl: `https://example.test/${id}`, summaryProvider: "provided", isResearchArchive: false, sourceLocator: null, evidenceClass }) as unknown as KnowledgeDocument;

const data: FinderData = {
  layout, snapshot, connected: true, cyclesState: "ready", progress: {}, now,
  thresholds: [{ metric: "supply_ph", lower: 5.5, upper: 6.0 }] as unknown as CultivationStrategyThreshold[],
  cycles: [cycle("c1", "bed-17", 4, "", 8), cycle("c2", "bed-10", 1, "달마", 24, "2026-09-26", "2026-10-06"), cycle("c3", "bed-02", 1, "선발 계통", 17)],
  feeds: [{ id: "cam-a1", title: "A구역 통로", title_en: "Zone A aisle", zone_id: "zone-a", bed_id: null, synthetic: true, state: "receiving", latest: null, open_events: 1 }] as unknown as CameraFeed[],
  brief: [{ id: "b1", tone: "danger", priority: 1, anchor: { kind: "zone", zoneId: "zone-a" }, what: "재배실 온도 센서 이상 의심", why: "", todo: "센서 점검", go: {}, ask: null, sources: [] }] as unknown as BriefItem[],
  events: [
    { id: "alert-o1", at: "2026-09-28T01:10:33Z", kind: "alert", where: "A구역", text: "재배실 온도 센서 확인", result: "미확인", tone: "danger" },
    { id: "control-1", at: "2026-10-09T02:42:00Z", kind: "control", where: "B구역", text: "냉각기 가동", result: "적용 확인", tone: "plain" },
    { id: "crop-1", at: "2026-09-20T15:00:00Z", kind: "crop", where: "10번 베드 1단", text: "정식", note: "달마", dateOnly: true, result: "24포기", tone: "plain" },
  ],
  screens: [{ id: "map", label: "현황", icon: "map", keys: "1" }, { id: "equipment", label: "설비", icon: "controls", keys: "3" }, { id: "library", label: "자료실", icon: "book", keys: "7" }],
  commands: [{ id: "refresh", label: "새로 받기", keys: "R", run: () => undefined }],
  zoneLabel: (id) => (id === "zone-a" ? "A구역" : id === "zone-b" ? "B구역" : ""),
  say: { reading: (m) => `${m.value}${/^(°C|%)$/.test(m.unit) ? "" : " "}${m.unit}`, event: (k) => ({ alert: "경보", control: "설비", crop: "재배", ai: "AI 상담", camera: "카메라" })[k], eventIcon: () => "warning" },
};
const guides = guideItems([
  guide("g1", "고추냉이 재배 기술 자료", "official_agronomy", "물고추냉이 주산지는 산림이 울창하고 차가운 물이 흐르는 곳이다."),
  guide("g2", "Effects of electrical conductivity on wasabi", "peer_reviewed", "Leaf growth under four solutions."),
], "farm-wasabi-a");
const items = [...finderItems(data), ...guides];
const entries = prepare(items);
const hits = (q: string) => search(entries, q);
const ids = (q: string, n = 99) => hits(q).slice(0, n).map((h) => h.item.id);
const item = (id: string): FinderItem => items.find((i) => i.id === id)!;

/* ------------------------------------------------------------ matching */
test("spaces, marks, case and small figures do not matter", () => {
  assert.equal(plain("CO₂ 농도").text, "co2농도");
  assert.equal(plain("B 구역 - 17번").text, "b구역17번");
  assert.equal(find("근권냉각기", plain("근권 냉각기"))?.rank, 0);
  // Text that arrives with its syllables taken apart is still the same text.
  assert.equal(plain("환기팬".normalize("NFD")).text, "환기팬");
});

test("a whole name beats its front, its last word, another word, and the middle", () => {
  const rank = (q: string, name: string) => find(q, plain(name))?.rank;
  assert.deepEqual([rank("냉각기", "냉각기"), rank("근권", "근권 냉각기"), rank("냉각기", "근권 냉각기"), rank("온도", "공기 온도 센서"), rank("습도", "상대습도계")], [0, 1, 2, 2.3, 3]);
  assert.equal(rank("없음", "근권 냉각기"), undefined);
});

test("first consonants find a name, also when the keyboard joins two of them", () => {
  assert.equal(find("ㅎㄱㅍ", plain("환기팬"))?.rank, 0.5);
  assert.equal(find("ㄳㅍㅍ", plain("관수 펌프"))?.rank, 0.5);
  assert.equal(find("ㄴㄱㄱ", plain("근권 냉각기"))?.rank, 2.5);
  // Not from inside a word, where any two syllables would do.
  assert.equal(find("ㄱㅍ", plain("환기팬")), null);
});

test("a word still being typed keeps finding its thing at every key", () => {
  for (const typed of ["ㅎ", "화", "환", "환ㄱ", "환기", "환깊", "환기ㅍ", "환기패", "환기팬"]) assert.ok(find(typed, plain("환기팬")), typed);
  assert.equal(find("환깃", plain("환기팬")), null);
});

test("figures match whole numbers from the front, short Latin words from the front of a word", () => {
  assert.equal(find("7", plain("17번 베드")), null);
  assert.ok(find("17", plain("17번 베드")));
  assert.equal(find("ec", plain("Effects of light")), null);
  assert.ok(find("ec", plain("공급EC")));
  assert.ok(find("conduct", plain("electrical superconductivity")));
});

/* ----------------------------------------------------- what people type */
test("a bed and tier are found the way they are said on the phone", () => {
  for (const q of ["17-4", "17 4", "17번 4단", "17번4단", "17번 베드 4단", "bed 17 tier 4"]) assert.equal(ids(q)[0], "bed:bed-17:4", q);
  assert.deepEqual(ids("17", 2), ["bed:bed-17", "bed:bed-17:4"]);
  assert.equal(ids("1번")[0], "bed:bed-01");
  assert.ok(!ids("1번").includes("bed:bed-11"));
  assert.equal(ids("b구역 17번")[0], "bed:bed-17");
});

test("an empty tier is found by its own name and stays out of everything else", () => {
  assert.equal(ids("17-2")[0], "bed:bed-17:2");
  assert.equal(item("bed:bed-17:2").state, "빈 단");
  assert.ok(!ids("17").includes("bed:bed-17:2"));
  assert.ok(!ids("B구역").includes("bed:bed-17:2"));
});

test("a zone and a machine may be named together, in either order, with or without a space", () => {
  for (const q of ["B구역 냉각기", "B구역냉각기", "b 냉각기", "b냉각기", "냉각기 B구역", "zone b chiller"]) assert.equal(ids(q)[0], "device:zone-b:root_zone_chiller", q);
  // One letter is a place only when it stands alone.
  assert.ok(!ids("bed").some((id) => id.startsWith("device:")));
});

test("a place said in two words is one place, and its letter is not the start of another word", () => {
  const zoneOnly = (q: string, wrong: string) => { const found = ids(q); assert.ok(found.length > 0, q); assert.deepEqual(found.filter((id) => id.includes(wrong)), [], q); };
  for (const q of ["zone a", "a 구역", "A 구역 온도", "zone a temperature", "a 온도", "온도 a", "a temperature"]) zoneOnly(q, "zone-b");
  for (const q of ["zone b", "b 구역 온도", "temperature zone b", "b 냉각기"]) zoneOnly(q, "zone-a");
  // "Air temperature" is one of the names of zone B's reading; the "a" asked for is the zone.
  assert.equal(ids("a 온도")[0], "reading:zone-a:air_temperature_c");
  assert.deepEqual(hits("zone a").find((h) => h.item.id === "device:zone-a:root_zone_chiller")?.label, []);
  // Two letters that only happen to stand together are still two words.
  assert.equal(ids("bed 17")[0], "bed:bed-17");
});

test("asked for a zone alone, each group keeps its own order and what waits there comes first", () => {
  const brief = ["A구역 통로 막힘 확인", "재배실 온도 센서 이상 의심"].map((what, i) => ({ ...data.brief[0], id: `t${i}`, what }));
  const found = search(prepare(finderItems({ ...data, brief: [...brief].reverse() })), "A구역");
  assert.equal(found[0].item.id, "zone:zone-a");
  assert.deepEqual(found.filter((h) => h.item.group === "todo").map((h) => h.item.id), ["todo:t1", "todo:t0"]);
  assert.deepEqual(grouped(found, GROUPS, groupLimit).map((g) => g.id), ["zone", "todo", "bed", "reading", "device", "camera", "event"]);
});

test("a thing to look at carries the briefing's own title, and its zone is said once", () => {
  const brief = [
    { ...data.brief[0], id: "room" },
    { ...data.brief[0], id: "aisle", what: "A구역 통로 막힘 확인" },
    { ...data.brief[0], id: "leaf", what: "4번 베드 잎 변색 확인", anchor: { kind: "bed" as const, zoneId: "zone-a", bedId: "bed-04" } },
    { ...data.brief[0], id: "line", what: "수신 끊김", anchor: null },
  ];
  const items = finderItems({ ...data, brief }).filter((i) => i.group === "todo");
  assert.deepEqual(items.map((i) => [i.label, i.where]), [
    ["A구역 재배실 온도 센서 이상 의심", undefined], ["A구역 통로 막힘 확인", undefined], ["4번 베드 잎 변색 확인", "A구역"], ["수신 끊김", undefined],
  ]);
  // The words without the zone are still its name, so they find it as an exact match.
  const first = search(prepare(items), "재배실 온도 센서 이상 의심")[0];
  assert.deepEqual([first.item.id, first.rank < 1, first.label], ["todo:room", true, [[4, 19]]]);
});

test("one of a kind asks for the whole kind, in Korean and in either English number", () => {
  const kinds: [string, string, string][] = [["센서", "sensor", "sensors"], ["카메라", "camera", "cameras"], ["기록", "record", "records"], ["설비", "device", "devices"], ["측정값", "reading", "readings"]];
  for (const [ko, one, many] of kinds) {
    const all = ids(ko).filter((id) => ids(many).includes(id));
    assert.ok(all.length > 0, ko);
    for (const id of ids(many)) assert.ok(ids(one).includes(id), `${one}: ${id}`);
  }
  assert.ok(ids("sensor").includes("reading:zone-b:supply_ph"));
  assert.ok(ids("sensor zone b").includes("reading:zone-b:supply_ph"));
  // Stored in the singular, asked for in the plural.
  const alert = prepare([{ id: "a", group: "event", label: "Root zone warm", places: ["Zone B"], kinds: ["Alert"] }]);
  for (const q of ["alert", "alerts", "alerts zone b", "zone b alerts"]) assert.equal(search(alert, q).length, 1, q);
});

test("other names find the same things", () => {
  assert.deepEqual(ids("냉각기", 2), ["device:zone-a:root_zone_chiller", "device:zone-b:root_zone_chiller"]);
  assert.deepEqual(ids("히터", 2), ["device:zone-a:heater", "device:zone-b:heater"]);
  assert.deepEqual(ids("ec", 2), ["reading:zone-a:supply_ec_ds_m", "reading:zone-b:supply_ec_ds_m"]);
  assert.deepEqual(ids("pH", 2), ["reading:zone-a:supply_ph", "reading:zone-b:supply_ph"]);
  assert.deepEqual(ids("co2", 2), ["reading:zone-a:co2_ppm", "reading:zone-b:co2_ppm"]);
  assert.equal(ids("달마")[0], "bed:bed-10:1");
});

test("a kind of thing lists all of its kind, and a place lists what is in it", () => {
  const machines = ids("설비");
  assert.equal(machines[0], "screen:equipment");
  assert.equal(machines.filter((id) => id.startsWith("device:")).length, 16);
  assert.equal(ids("A구역 설비").filter((id) => id.startsWith("device:")).length, 8);
  assert.deepEqual(ids("A구역 경보"), ["event:alert-o1"]);
  const zone = ids("B구역");
  assert.equal(zone[0], "zone:zone-b");
  assert.ok(zone.includes("device:zone-b:heater") && !zone.includes("device:zone-a:heater"));
});

test("a guide is found by its name first and by its summary last", () => {
  assert.equal(ids("재배 기술")[0], "guide:g1");
  const [hit] = hits("산림");
  assert.equal(hit.item.id, "guide:g1");
  assert.ok(hit.rank >= 6);
  assert.deepEqual(marked(hit.item.text!, hit.text).filter((p) => p.hit).map((p) => p.text), ["산림"]);
});

test("words may stand apart, one in a guide's name and one in its summary", () => {
  const [hit] = hits("고추냉이 산림");
  assert.equal(hit.item.id, "guide:g1");
  assert.deepEqual([marked(hit.item.label, hit.label), marked(hit.item.text!, hit.text)].map((parts) => parts.filter((p) => p.hit).map((p) => p.text).join("|")), ["고추냉이", "산림"]);
  assert.ok(!ids("고추냉이 트랙터").includes("guide:g1"));
});

test("a day on record is not given an hour, and a planting is found by its cultivar", () => {
  assert.equal(item("event:crop-1").where, "10번 베드 1단, 09.21, 달마");
  assert.deepEqual(ids("달마"), ["bed:bed-10:1", "event:crop-1"]);
  assert.deepEqual(ids("달마 정식"), ["event:crop-1"]);
});

test("what people call a thing finds it, though the screens use another word", () => {
  assert.deepEqual(ids("비료"), ["reading:zone-a:supply_ec_ds_m", "reading:zone-b:supply_ec_ds_m"]);
  assert.deepEqual(ids("산도"), ["reading:zone-a:supply_ph", "reading:zone-b:supply_ph"]);
  assert.deepEqual(ids("날씨"), ["reading:zone-a:outside_wind_speed_m_s", "reading:zone-a:rain_detected"]);
  assert.deepEqual(ids("CCTV"), ["camera:cam-a1"]);
  assert.deepEqual(ids("설명서"), ["screen:library"]);
  assert.deepEqual(ids("와사비", 3), ["bed:bed-02:1", "bed:bed-10:1", "bed:bed-17:4"]);
  // One letter inside such a word is no reason to list the thing: "물" does not stand for "작물".
  const crops = prepare([{ id: "crops", group: "screen", label: "재배", names: ["작물"] }]);
  assert.deepEqual([search(crops, "작물").length, search(crops, "물").length], [1, 0]);
});

test("a state asks for everything that stands in it, and what needs a look answers to its trouble", () => {
  assert.ok(ids("수동").length > 0 && ids("수동").every((id) => id.startsWith("device:zone-b:")));
  assert.deepEqual(ids("가동").filter((id) => id.startsWith("device:zone-b")), ["device:zone-b:root_zone_chiller", "device:zone-b:ventilation_fan"]);
  assert.deepEqual(marked(item("device:zone-b:ventilation_fan").state!, hits("가동").find((h) => h.item.id === "device:zone-b:ventilation_fan")!.state).filter((p) => p.hit).map((p) => p.text), ["가동"]);
  assert.deepEqual(ids("고장"), ["reading:zone-a:air_temperature_c", "device:zone-a:air_temperature_sensor_reset"]);
  assert.ok(ids("빈 베드").includes("bed:bed-01") && !ids("빈 베드").includes("bed:bed-10"));
  assert.ok(ids("빈 베드").every((id) => /^bed:bed-\d+$/.test(id)));
});

test("a harvest asked for is first the one that is due, then the ones on record", () => {
  assert.equal(ids("수확")[0], "bed:bed-10:1");
  assert.equal(ids("오늘 수확")[0], "bed:bed-10:1");
  // The part that is cut is no name for the bed: "잎" is a word of what was seen on one.
  assert.ok(!ids("잎").some((id) => id.startsWith("bed:")));
});

test("a record is found by its day, however the day is said", () => {
  const seen = { ...data.events[1], id: "seen", at: "2026-10-08T05:20:00Z", kind: "camera" as const, text: "잎 변색 확인", note: "2번 다시 보임" };
  const list = prepare(finderItems({ ...data, events: [data.events[1], seen, data.events[0]] })), found = (q: string) => search(list, q).filter((h) => h.item.group === "event").map((h) => h.item.id);
  assert.deepEqual(found("오늘"), ["event:control-1"]);
  for (const q of ["어제", "yesterday", "10월 8일", "8일", "10.08", "10/08", "10-08", "October 8", "14:20"]) assert.deepEqual(found(q), ["event:seen"], q);
  assert.deepEqual(found("B구역 10.08"), ["event:seen"]);
  assert.deepEqual(found("10월"), ["event:control-1", "event:seen"]);
  // How often a camera saw it again is the log's to tell, and "2" does not find it by that.
  assert.equal(list.find((e) => e.item.id === "event:seen")!.item.where, "B구역, 10.08 14:20");
});

test("a small figure is the number of a bed or a tier, not a part of a day or an hour", () => {
  const at = (id: string, where: string, iso: string) => ({ ...data.events[1], id, where, at: iso });
  const list = prepare(finderItems({ ...data, events: [at("hour", "B구역", "2026-10-08T08:17:00Z"), at("bed", "17번 베드 4단", "2026-09-11T01:00:00Z")] }));
  const found = (q: string) => search(list, q).filter((h) => h.item.group === "event").map((h) => h.item.id);
  for (const q of ["17", "17-4", "베드 17", "17번 베드"]) assert.deepEqual(found(q), ["event:bed"], q);
  assert.deepEqual(found("4-17"), []);
  assert.deepEqual(found("11"), []);
});

test("nothing is made up for words the farm does not have", () => {
  assert.deepEqual(ids("트랙터"), []);
  assert.deepEqual(ids("   "), []);
  assert.deepEqual(ids("?!"), []);
});

/* ------------------------------------------------------------ the list */
test("the best match is the first row, and equal groups keep one order", () => {
  const groups = grouped(hits("온도"), GROUPS, groupLimit);
  assert.equal(groups[0].id, "reading");
  assert.deepEqual(groups.map((g) => g.id), ["reading", "todo", "device", "event"]);
  assert.equal(grouped(hits("설비"), GROUPS, groupLimit)[0].id, "screen");
  // Asked for a kind, its own group comes before the names that only carry the word.
  const beds = [...data.brief, { ...data.brief[0], id: "leaf", what: "4번 베드 잎 변색 확인" }];
  assert.deepEqual(grouped(search(prepare(finderItems({ ...data, brief: beds })), "베드"), GROUPS, groupLimit).slice(0, 2).map((g) => g.id), ["bed", "todo"]);
});

test("the farm's own things come before a guide whose title happens to begin with the word", () => {
  const list = prepare([
    { id: "g", group: "guide:peer_reviewed", label: "물와사비의 수온" }, { id: "t", group: "todo", label: "바닥 물 고임 확인" }, { id: "p", group: "device", label: "관수 펌프", names: ["물 주기"] },
  ]);
  const order = (q: string) => grouped(search(list, q), GROUPS, groupLimit).flatMap((g) => g.hits.map((h) => h.item.id));
  assert.deepEqual(order("물"), ["t", "p", "g"]);
  // Several words that begin its title are no accident.
  assert.equal(grouped(hits("고추냉이 재배"), GROUPS, groupLimit)[0].id, "guide:official_agronomy");
});

test("what finds nothing is asked again without its verb, and then without its number", () => {
  assert.deepEqual(looser("설정 열기"), [{ text: "설정", number: false }]);
  assert.deepEqual(looser("open settings"), [{ text: "settings", number: false }]);
  assert.deepEqual(looser("카메라 2 보기"), [{ text: "카메라 2", number: false }, { text: "카메라", number: true }]);
  for (const q of ["2번 카메라", "카메라 2번", "카메라2"]) assert.deepEqual(looser(q), [{ text: "카메라", number: true }], q);
  // A figure that belongs to a name stays, and a number alone is no question without it.
  for (const q of ["트랙터", "CO2", "co2 센서", "17-9", "보기"]) assert.deepEqual(looser(q), [], q);
});

test("a long group lists a few and offers the rest", () => {
  const closed = grouped(hits("베드"), GROUPS, groupLimit).find((g) => g.id === "bed")!;
  assert.equal(closed.hits.length, 4);
  assert.ok(closed.more > 1);
  const open = grouped(hits("베드"), GROUPS, groupLimit, new Set(["bed"])).find((g) => g.id === "bed")!;
  assert.deepEqual([open.hits.length, open.more], [closed.hits.length + closed.more, 0]);
  // One left over is simply listed: a row saying "1 more" would take the same room.
  assert.equal(grouped(hits("베드").slice(0, 5), GROUPS, groupLimit)[0].more, 0);
});

test("the matched letters are the ones printed in bold", () => {
  const bold = (q: string) => { const h = hits(q)[0]; return [marked(h.item.label, h.label), marked(h.item.where ?? "", h.where)].map((parts) => parts.filter((p) => p.hit).map((p) => p.text).join("|")); };
  assert.deepEqual(bold("B구역 냉각기"), ["냉각기", "B구역"]);
  assert.deepEqual(bold("냉각기 b구역"), ["냉각기", "B구역"]);
  assert.deepEqual(bold("17-4"), ["17|4", ""]);
  // The tier is marked where it stands by itself, not at the front of the bed's number.
  assert.deepEqual(bold("17-1"), ["17|1", ""]);
  assert.deepEqual(bold("co2"), ["CO₂", ""]);
  assert.deepEqual(merged([[4, 6], [0, 2], [2, 3]]), [[0, 3], [4, 6]]);
  assert.deepEqual(marked("근권 냉각기", [[3, 6]]), [{ text: "근권 ", hit: false }, { text: "냉각기", hit: true }]);
});

test("a crop is marked at the end of the row, where it is printed, and a count is not", () => {
  const bold = (q: string, id: string) => { const h = hits(q).find((x) => x.item.id === id)!; return marked(h.item.state ?? "", h.state).filter((p) => p.hit).map((p) => p.text); };
  assert.deepEqual(bold("고추냉이", "bed:bed-17:4"), ["고추냉이"]);
  assert.deepEqual(bold("선발", "bed:bed-02:1"), ["선발"]);
  assert.deepEqual(bold("B구역 달마", "bed:bed-10:1"), ["달마"]);
  // "17" is the bed, not the 17 plants of another one; a word the name already shows is not marked twice.
  assert.deepEqual(bold("17", "bed:bed-17:4"), []);
  assert.deepEqual(hits("2번 1단").find((h) => h.item.id === "bed:bed-02:1")?.state, []);
  assert.deepEqual(hits("냉각기").map((h) => h.state.length), hits("냉각기").map(() => 0));
});

test("a long summary is shown around the match", () => {
  const text = `${"가".repeat(80)}산림${"나".repeat(80)}`;
  const cut = excerpt(text, [[80, 82]], 60);
  assert.ok(cut.text.startsWith("…") && cut.text.endsWith("…"));
  assert.equal(cut.text.slice(...cut.ranges[0]), "산림");
  assert.deepEqual(excerpt("짧은 글", [[0, 2]]), { text: "짧은 글", ranges: [[0, 2]] });
});

test("a letter or two of a name that is not shown counts only when nothing in sight has them", () => {
  const list = prepare([
    { id: "air", group: "reading", label: "재배실 온도", names: ["air temperature"], places: ["A구역", "A"] }, { id: "ask", group: "command", label: "AI 상담 열기" },
    { id: "fan", group: "device", label: "환기팬", names: ["fan"] }, { id: "ec", group: "reading", label: "양액 농도", names: ["EC"] }, { id: "echo", group: "guide:x", label: "Echo", text: "A family of plants" },
  ]);
  const found = (q: string) => search(list, q).map((h) => h.item.id);
  assert.deepEqual(found("ai"), ["ask"]);
  assert.deepEqual(found("air"), ["air"]);
  assert.deepEqual(found("a구역 ai"), ["air"]);
  assert.deepEqual(found("fa"), ["fan", "echo"]);
  assert.deepEqual(found("fan"), ["fan"]);
  assert.deepEqual(found("ec"), ["ec", "echo"]);
});

test("Korean typed with the English keyboard is read by its keys", () => {
  assert.equal(onKoreanKeys("ghksrlvos"), "환기팬");
  assert.equal(onKoreanKeys("sodrkrrl"), "냉각기");
  assert.equal(onKoreanKeys("rhksrk"), "관가");
  assert.equal(onKoreanKeys("ghksr"), "환ㄱ");
  assert.equal(onKoreanKeys("rnjs"), "권");
  assert.equal(onKoreanKeys("dlfrdma"), "읽음");
  assert.equal(onKoreanKeys("17qjs 4eks"), "17번 4단");
  assert.equal(onKoreanKeys("key"), null);
  assert.equal(onKoreanKeys("환기"), null);
});

test("a word begun in Latin letters and finished in Korean is one word", () => {
  for (const half of ["ghkㄴ기팬", "ghㅏㄴ기팬", "gㅘㄴ기팬", "g환기팬".replace("환", "ㅘㄴ"), "ghks기팬", "ghksrㅣ팬", "ghksrlv앤".replace("앤", "ㅐㄴ")]) assert.equal(onKoreanKeys(half), "환기팬", half);
  assert.equal(onKoreanKeys("gㄱㅍ"), "ㅎㄱㅍ");
  assert.equal(onKoreanKeys("17qㅓㄴ 4단"), "17번 4단");
  assert.equal(onKoreanKeys("dlfㄱ음"), "읽음");
  assert.equal(onKoreanKeys("rㅝㄴ"), "권");
  assert.equal(onKoreanKeys("B구역 창고"), null);
});

/* ---------------------------------------------------------- what is said */
test("machines are said to run or stop, windows to be open, the shade to be extended", () => {
  const say = (target: string, valueType: string, effectiveValue: unknown, health = "normal") => deviceState({ target, health, effectiveValue, state: "", capability: { valueType } } as unknown as Actuator).text;
  assert.deepEqual(
    [say("root_zone_chiller", "boolean", true), say("heater", "boolean", false), say("ventilation_fan", "percentage", 25), say("ventilation_fan", "percentage", 0), say("roof_vent", "percentage", 12), say("shade_curtain", "percentage", 92)],
    ["가동", "정지", "25% 가동", "정지", "12% 열림", "92% 펼침"],
  );
  assert.deepEqual([say("heater", "boolean", true, "offline"), say("heater", "boolean", true, "fault"), deviceState(null).text], ["응답 없음", "점검", "보고 없음"]);
  assert.equal(item("device:zone-b:root_zone_chiller").state, "가동, 수동");
});

test("a doubtful sensor never prints its value, and only registered readings are judged", () => {
  assert.deepEqual([item("reading:zone-a:air_temperature_c").state, item("reading:zone-a:air_temperature_c").tone], ["센서 확인", "attention"]);
  assert.equal(item("device:zone-a:air_temperature_sensor_reset").state, "센서 확인");
  assert.equal(item("reading:zone-b:supply_ph").state, "6.20 pH, 기준보다 높음");
  assert.deepEqual([item("reading:zone-b:co2_ppm").state, item("reading:zone-b:co2_ppm").tone], ["560 ppm", "plain"]);
});

test("the outside conditions are listed once, and rain is said in words", () => {
  assert.equal(items.filter((i) => i.id.endsWith("outside_wind_speed_m_s")).length, 1);
  assert.deepEqual([item("reading:zone-a:rain_detected").state, item("reading:zone-a:rain_detected").where], ["비 없음", "바깥"]);
});

test("an example camera says so, and a late harvest stands on its bed", () => {
  assert.equal(item("camera:cam-a1").example, true);
  assert.deepEqual([item("bed:bed-10").state, item("bed:bed-10").tone], ["수확 예정일 3일 지남", "attention"]);
  assert.equal(item("bed:bed-01").state, "빈 베드");
});

test("a command that opens a screen already listed is not a second row, and the others keep their pictures", () => {
  const run = () => undefined;
  const listed = finderItems({ ...data, screens: [...data.screens, { id: "wall", label: "벽걸이 화면", icon: "screen", keys: "W" }], commands: [{ id: "wall", label: "벽걸이 화면 열기", keys: "W", run }, { id: "handover", label: "인수인계 쓰기", run }, { id: "new-one", label: "다른 일", run }] });
  assert.deepEqual(search(prepare(listed), "벽걸이").map((h) => h.item.id), ["screen:wall"]);
  assert.deepEqual(listed.filter((i) => i.group === "command").map((i) => [i.id, i.icon]), [["command:handover", "records"], ["command:new-one", "chevron"]]);
});

test("it works before the first readings arrive and with nothing on record", () => {
  const bare = finderItems({ ...data, snapshot: null, cycles: [], cyclesState: "loading", feeds: null, brief: [], events: [], commands: [] });
  assert.equal(bare.find((i) => i.id === "device:zone-a:heater")!.state, undefined);
  assert.ok(!bare.some((i) => i.group === "reading" || i.group === "command"));
});

test("alerts of one fault count once in a zone's row, and one that names no zone stands in every zone", () => {
  const at = (id: string, kind: string, zoneId: string | null, severity = "warning") => ({ ...alert, id, occurrenceId: id, kind, zoneId, severity, occurredAt: new Date(now - 3600_000).toISOString() }) as Alert;
  const row = (alerts: Alert[], zone: string) => { const i = finderItems({ ...data, snapshot: { ...snapshot, alerts } }).find((x) => x.id === `zone:${zone}`)!; return [i.state, i.tone]; };
  const twice = [at("zone-a:air_temperature_c:range", "sensor_health", "zone-a", "critical"), at("zone-a:air_temperature_c:quality", "sensor_health", "zone-a")];
  assert.deepEqual(row(twice, "zone-a"), ["경보 1건", "danger"]);
  assert.deepEqual(row(twice, "zone-b"), ["베드 9개", undefined]);
  assert.deepEqual(row([...twice, at("zone-a:relative_humidity_pct:high", "climate", "zone-a")], "zone-a"), ["경보 2건", "danger"]);
  assert.deepEqual(row([at("farm:tank_level_pct:low", "device_health", null)], "zone-b"), ["경보 1건", "attention"]);
});

test("an event says when it was and what the log adds, but not how often an open fault was detected", () => {
  const where = (more: object) => finderItems({ ...data, events: [{ id: "e1", at: new Date(now - 3600_000).toISOString(), kind: "alert", where: "A구역", text: "재배실 온도 높음", result: "미확인", tone: "danger", ...more }] as FinderData["events"] }).find((i) => i.id === "event:e1")!.where;
  assert.equal(where({ open: true, note: "경보 2건" }), "A구역, 11:00");
  assert.equal(where({ open: false, note: "4분 동안" }), "A구역, 11:00, 4분 동안");
});

test("a bed is called empty only when the crop records were read, and a machine silent only when the farm has answered", () => {
  const states = (over: Partial<FinderData>, id: string) => finderItems({ ...data, ...over }).find((i) => i.id === id)!.state;
  for (const cyclesState of ["loading", "failed"] as const) assert.deepEqual([states({ cycles: [], cyclesState }, "bed:bed-01"), states({ cycles: [], cyclesState }, "bed:bed-01:1")], [undefined, undefined], cyclesState);
  assert.deepEqual([states({ cycles: [] }, "bed:bed-01"), states({ cycles: [] }, "bed:bed-01:1")], ["빈 베드", "빈 단"]);
  assert.equal(states({ snapshot: { ...snapshot, actuators: [] } }, "device:zone-a:heater"), "보고 없음");
});

test("both languages find the same machine", () => {
  setLang("en");
  try {
    const en = prepare(finderItems({ ...data, zoneLabel: (id) => (id === "zone-a" ? "A구역" : "B구역") }));
    for (const q of ["zone b chiller", "chiller b", "B구역 냉각기"]) assert.equal(search(en, q)[0].item.id, "device:zone-b:root_zone_chiller", q);
    const h = search(en, "bed 17")[0];
    assert.deepEqual([h.item.label, h.item.where], ["Bed 17", "Zone B"]);
    // A tier is written as on every other screen.
    assert.equal(search(en, "bed 17 tier 4")[0].item.label, "Bed 17, tier 4");
    assert.ok(GROUPS.every((g) => !/[가-힣]/.test(groupTitle(g))));
  } finally { setLang("ko"); }
});

test("a reader of the other language finds the way to it by its own name", () => {
  const top = (label: string, q: string) => search(prepare(finderItems({ ...data, commands: [{ id: "lang", label, run: () => undefined }] })), q)[0]?.item.id;
  for (const q of ["English", "영어", "언어"]) assert.equal(top("영어로 바꾸기", q), "command:lang", q);
  setLang("en");
  try { for (const q of ["한국어", "korean", "language"]) assert.equal(top("Switch to Korean", q), "command:lang", q); } finally { setLang("ko"); }
});

/* ------------------------------------------------------- what was opened */
test("the last places are kept newest first, once each, as names only", () => {
  assert.deepEqual(remember(["bed:bed-01", "device:zone-a:heater"], "device:zone-a:heater"), ["device:zone-a:heater", "bed:bed-01"]);
  assert.equal(remember(numbers.map((n) => `bed:${n}`), "zone:zone-a").length, 8);
  for (const id of ["command:refresh", "screen:climate", "todo:b1", null]) assert.deepEqual(remember(["zone:zone-a"], id), ["zone:zone-a"]);
  assert.deepEqual(readRecent({ getItem: () => '["zone:zone-a", 3, null]' }), ["zone:zone-a"]);
  assert.deepEqual(readRecent({ getItem: () => "{broken" }), []);
  assert.deepEqual(readRecent(null), []);
});

test("the address names the place the reader is at", () => {
  const at = (hash: string) => placeId(parseRoute(hash));
  assert.deepEqual(
    [at("#dashboard"), at("#dashboard/bed/bed-17/4"), at("#dashboard/device/zone-b:heater"), at("#dashboard/zone/zone-a"), at("#dashboard/camera?c=cam-a1"), at("#dashboard/log?k=alert&id=alert-o1"), at("#dashboard/climate"), at("#other")],
    ["screen:map", "bed:bed-17:4", "device:zone-b:heater", "zone:zone-a", "camera:cam-a1", "event:alert-o1", "screen:climate", null],
  );
  assert.deepEqual([placeForms("B구역"), placeForms("Zone B"), placeForms("4번 베드")], [["B구역", "Zone B", "B"], ["B구역", "Zone B", "B"], ["4번 베드"]]);
});

test("what is found is named as the tables name it, and the older names still find it", () => {
  const label = (id: string) => items.find((i) => i.id === id)!.label;
  assert.deepEqual(["root_zone_chiller", "shade_curtain", "air_temperature_sensor_reset"].map((t) => label(`device:zone-a:${t}`)), ["냉각기", "차광", "재배실 온도 센서"]);
  for (const [q, target] of [["근권 냉각기", "root_zone_chiller"], ["차광 커튼", "shade_curtain"], ["공기 온도 센서", "air_temperature_sensor_reset"], ["온도 센서", "air_temperature_sensor_reset"]]) {
    assert.ok(ids(`A구역 ${q}`, 2).includes(`device:zone-a:${target}`), q);
  }
});
