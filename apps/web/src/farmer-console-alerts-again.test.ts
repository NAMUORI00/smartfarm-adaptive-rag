import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildBrief, mendedItems } from "./farmer/ai-brief.ts";
import type { BriefInput } from "./farmer/ai-brief.ts";
import { adviceDue, askAgainIn, sameAdvice } from "./farmer/console/advice-cache.ts";
import { joinedTo } from "./farmer/console/brief-urgent.ts";
import { quietCameras, quietDetail, quietItem, quietText } from "./farmer/console/camera-quiet.ts";
import { holds, keptUp, markedIds, readMarks, withMark, withoutMark } from "./farmer/console/day-marks.ts";
import { overPage } from "./farmer/console/held-place.ts";
import { countText, handoverSections, handoverText } from "./farmer/console/handover-record.ts";
import type { HandoverSource } from "./farmer/console/handover-record.ts";
import { setLang } from "./farmer/i18n.ts";
import { workPlan } from "./farmer/report-lines.ts";

const at = (time: string) => new Date(Date.parse(`2026-12-23T${time}:00+09:00`)).toISOString(), now = Date.parse(at("14:00"));
const alert = (occurrenceId: string, occurredAt: string, rule = "sensor-health") => ({ id: `farm:air_temperature_c:${rule}`, occurrenceId, severity: "critical" as const, title: "재배실 온도 센서 건전성 경보", detail: "", kind: "sensor_health" as const, zoneId: "zone-a", occurredAt });
const feed = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, title, title_en: `${id} view`, zone_id: "zone-a", bed_id: null, synthetic: false, state: "receiving", latest: { recorded_at: at("13:05"), reading: { status: "read", checks: [] } }, ...over }) as never;
const base: BriefInput = { connected: true, alerts: [], metrics: [], thresholds: [], actuators: [], pending: [], cycles: [], beds: [], zoneLabel: () => "A구역", cameras: [], cameraEvents: [], turns: [], now };
const brief = (over: Partial<BriefInput>) => buildBrief({ ...base, ...over });

/* ------------------------------------------- the same alert once more */
test("an alert ticked, cleared and open again on the same day is work again", () => {
  const [first] = brief({ alerts: [alert("occ-1", at("09:00"))] }), [again] = brief({ alerts: [alert("occ-2", at("13:00"))] });
  assert.equal(first.id, again.id, "the item keeps its id, and its number with it");
  const marks = withMark([], first, at("10:00"), "A구역 센서 점검");
  assert.deepEqual([markedIds(marks, [first]), markedIds(marks, [again])], [[first.id], []]);
  const both = withMark(marks, again, at("13:30"));
  assert.equal(both.length, 2, "done twice, it is written twice");
  assert.deepEqual(withoutMark(both, again), marks, "taking the second one back leaves the first");
  assert.deepEqual(readMarks(JSON.stringify(marks)), marks, "what it stood for is kept with it");
});

test("a second rule that joins the same fault does not undo its tick", () => {
  const marks = withMark([], brief({ alerts: [alert("occ-1", at("09:00"))] })[0], at("10:00"));
  const [joined] = brief({ alerts: [alert("occ-1", at("09:00")), alert("occ-9", at("11:00"), "data-quality")] });
  assert.deepEqual(markedIds(marks, [joined]), [joined.id]);
});

test("a tick stays when the rule it was made for clears and the one that joined it is left", () => {
  const one = alert("occ-1", at("09:00")), two = alert("occ-9", at("11:00"), "data-quality"), marks = withMark([], brief({ alerts: [one] })[0], at("10:00"));
  const both = brief({ alerts: [one, two] }), left = brief({ alerts: [two] }), later = brief({ alerts: [alert("occ-10", at("13:00"), "data-quality")] });
  assert.deepEqual(markedIds(marks, left), [], "left as it was, the mark would not know the second");
  const kept = keptUp(marks, both);
  assert.deepEqual([kept[0].of, markedIds(kept, left), markedIds(kept, later)], [["occ-1", "occ-9"], [left[0].id], []], "and once all of it was over, the next one is new");
  assert.equal(keptUp(kept, both), kept, "nothing new, nothing written");
  assert.equal(keptUp(marks, later), marks, "an alert that opened after it is not taken in");
  const camera = quietItem(quietCameras([dark("c1", "출입구")]), now)!, seen = withMark([], camera, at("13:10"));
  assert.equal(keptUp(seen, [quietItem(quietCameras([dark("c1", "출입구"), dark("c2", "통로")]), now)!]), seen, "one more dark camera is never taken in");
});

test("a window over the page is not scrolled on when the notice pushes the page", () => {
  type Part = { position: string; parentElement: Part | null };
  const part = (position: string, parentElement: Part | null = null): Part => ({ position, parentElement }), of = (p: Part) => p.position;
  const page = part("static", part("relative")), sheet = part("fixed", page);
  assert.deepEqual([page, sheet, part("static", part("relative", sheet))].map((p) => overPage(p, of)), [false, true, true]);
});

test("on the lowest screens the notice takes no height and the alert button tells it", () => {
  const css = readFileSync(new URL("./farmer/console/brief.css", import.meta.url), "utf8"), low = css.match(/@media \(max-width: 899px\) and \(max-height: 379px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(low, /\.con > \.con-urgent \{ position: absolute;/);
  assert.match(low, /:has\(> \.con-urgent\) \.con-bar button\.con-alarm\.is-danger/);
});

test("what was told or closed goes on under the rules that joined it", () => {
  assert.deepEqual(joinedTo(["a", "x"], [["a", "b"], ["c"], ["x"]]), ["b"]);
  assert.deepEqual(joinedTo([], [["a", "b"]]), []);
});

test("a device put away for today comes back when it fails again after it was well", () => {
  const device = (health: string, effectiveValue: unknown = 40) => ({ key: "zone-a:ventilation_fan", target: "ventilation_fan", label: "환기팬", zoneId: "zone-a", state: "on", health, mode: "scheduled", desiredValue: 40, effectiveValue }) as never as BriefInput["actuators"][number];
  const [item] = brief({ actuators: [device("offline")] }), hidden = withMark([], item, at("10:00"));
  assert.equal(keptUp(hidden, [item], mendedItems([device("offline")])), hidden, "still silent, still put away");
  const over = keptUp(hidden, [], mendedItems([device("normal")]));
  assert.deepEqual([markedIds(over, [item]), readMarks(JSON.stringify(over))], [[], over], "and it is remembered as over");
  assert.equal(withMark(over, item, at("13:00")).length, 2);
  assert.deepEqual(mendedItems([device("normal", 0), device("normal", null), { ...device("normal"), health: undefined }]), ["device:zone-a:ventilation_fan", "device:zone-a:ventilation_fan"], "an output still away from what was asked, or not reported, is not mended");
});

test("ticks of older versions still count, by their hour when they have one", () => {
  const [item] = brief({ alerts: [alert("occ-2", at("13:00"))] });
  assert.ok(holds(readMarks(JSON.stringify([item.id]))[0], item), "the first version kept no hour: the tick holds for its day");
  assert.ok(holds({ id: item.id, at: at("13:20"), text: "" }, item));
  assert.ok(!holds({ id: item.id, at: at("10:00"), text: "" }, item), "ticked before this one opened");
  assert.ok(holds({ id: "harvest:bed-10", at: at("10:00"), text: "" }, { id: "harvest:bed-10" }), "what has no occurrence goes by its name");
});

/* -------------------------------------------------- cameras in silence */
const dark = (id: string, title: string, last: string | null = at("13:05"), over: Record<string, unknown> = {}) => feed(id, title, { state: "no_signal", latest: last && { recorded_at: last, reading: null }, ...over });
const unread = (id: string, title: string) => feed(id, title, { latest: { recorded_at: at("13:50"), reading: { status: "failed", checks: [] } } });

test("cameras without a picture stand in the briefing and in the day's work as one line", () => {
  assert.deepEqual(quietCameras([feed("c1", "출입구"), feed("c2", "통로", { state: "waiting", latest: null })]), [], "one that is read, or has only just been switched on, is not silent");
  const quiet = quietCameras([dark("c1", "출입구"), dark("c2", "A구역 통로", at("12:40")), unread("c3", "B구역 재배실"), feed("c4", "4번 베드 근접")]);
  const items = brief({ quiet });
  assert.deepEqual(items.map((i) => [i.what, i.go, i.anchor]), [["카메라 2대 신호 없음, 1대 판독 실패", "camera", null]]);
  assert.equal(items[0].why, "마지막 화면 출입구 13:05, A구역 통로 12:40. 전원과 통신을 확인하세요. B구역 재배실: AI가 최근 영상을 판독하지 못했습니다. 화면을 직접 보세요.");
  assert.deepEqual(workPlan(items, [], ["zone-a"]).map((s) => s.id), ["camera-quiet"]);
  const [one] = brief({ quiet: quietCameras([dark("c1", "출입구", null, { bed_id: "bed-04" })]) });
  assert.deepEqual([one.what, one.why, one.anchor], ["출입구 카메라 신호 없음", "마지막 화면 없음. 전원과 통신을 확인하세요.", { kind: "camera", zoneId: "zone-a", cameraId: "c1", bedId: "bed-04" }]);
  assert.equal(quietItem([]), null);
});

test("another camera going dark, or the same one again, is not what was ticked before", () => {
  const item = (...feeds: never[]) => quietItem(quietCameras(feeds), now)!;
  const one = item(dark("c1", "출입구")), marks = withMark([], one, at("13:10"));
  assert.ok(holds(marks[0], one));
  assert.ok(!holds(marks[0], item(dark("c1", "출입구"), dark("c2", "통로"))), "one more");
  assert.ok(!holds(marks[0], item(dark("c1", "출입구", at("13:40")))), "it came back and went dark again");
  const two = withMark([], item(dark("c1", "출입구"), dark("c2", "통로")), at("13:10"));
  assert.ok(holds(two[0], one), "one of the two came back: the rest was looked at");
});

test("the handover names the silent cameras, and does not call a list that never came none", () => {
  const farm = (quiet: HandoverSource["quiet"]) => ({ farmName: null, zones: [{ id: "zone-a", label: "A구역" }], beds: [], connected: true, thresholds: [], cycles: [], approvals: [], cases: [], patrol: [], stops: [], done: [], snapshot: null, quiet }) as HandoverSource;
  const range = { from: now - 12 * 3_600_000, now }, sections = (quiet: HandoverSource["quiet"]) => handoverSections(farm(quiet), [], [], range);
  const camera = (quiet: HandoverSource["quiet"]) => sections(quiet).find((s) => s.id === "camera")!;
  const quiet = quietCameras([dark("c1", "출입구"), dark("c2", "통로")]);
  assert.deepEqual(camera(quiet).rows.map((r) => [r.text, r.detail, r.state]), [["카메라 2대 신호 없음", "마지막 화면 출입구 13:05, 통로 13:05", "확인 필요"]]);
  assert.match(handoverText(sections(quiet), { range }), /카메라 2대 신호 없음, 마지막 화면/);
  assert.deepEqual(camera(null).rows.map((r) => [r.text, r.state]), [["카메라 상태", "받지 못함"]]);
  assert.equal(countText("camera", camera([]).rows.length), "없음", "all of them send pictures and none has a record");
});

test("in the handover a reopened alert is both done and still to do", () => {
  const [again] = brief({ alerts: [alert("occ-2", at("13:00"))] }), stops = workPlan([again], [], ["zone-a"]);
  const made = handoverSections({ farmName: null, zones: [{ id: "zone-a", label: "A구역" }], beds: [], connected: true, thresholds: [], cycles: [], approvals: [], cases: [], patrol: [], stops, done: [{ id: again.id, at: at("10:00"), text: "A구역 센서 점검", of: ["occ-1"] }], snapshot: null }, [], [], { from: now - 12 * 3_600_000, now });
  assert.deepEqual(["left", "done"].map((id) => made.find((s) => s.id === id)!.rows.map((r) => r.text)), [["A구역 센서 점검"], ["A구역 센서 점검"]]);
});

test("silent cameras are said in English too", () => {
  setLang("en");
  try {
    const quiet = quietCameras([dark("c1", "출입구"), unread("c3", "재배실")]);
    assert.equal(quietText(quiet), "No signal from 1 camera, 1 could not be read");
    assert.equal(quietText(quiet.slice(0, 1)), "c1 view camera: no signal");
    assert.equal(quietDetail(quiet, now), "Last picture: c1 view 13:05");
  } finally { setLang("ko"); }
});

/* ------------------------------------------------------ the analysis */
test("a question that failed is put once more after a minute, and then waits for a person", () => {
  const kept = (status: "loading" | "ready" | "error", failed = 0) => ({ at: 0, status, failed });
  assert.ok(adviceDue(undefined, 0));
  assert.deepEqual([adviceDue(kept("ready"), 299_000), adviceDue(kept("ready"), 300_000), adviceDue(kept("error"), 59_000), adviceDue(kept("error"), 60_000), adviceDue(kept("loading"), 1e9)], [false, true, false, true, false]);
  assert.deepEqual([askAgainIn(kept("error", 1), 20_000), askAgainIn(kept("error", 1), 90_000), askAgainIn(kept("error", 2), 20_000), askAgainIn(kept("ready"), 0), askAgainIn(undefined, 0)], [40_000, 0, null, null, null]);
});

test("the same analysis coming back is said, whatever hour it carries", () => {
  const first = { generatedAt: at("09:00"), warning: "가" };
  assert.equal(sameAdvice(null, first), "", "nobody asked again");
  assert.equal(sameAdvice(first, { ...first }), "none", "nothing newer came");
  assert.equal(sameAdvice(first, { generatedAt: at("09:10"), warning: "가" }), "same");
  assert.equal(sameAdvice(first, { generatedAt: at("09:10"), warning: "나" }), "");
});
