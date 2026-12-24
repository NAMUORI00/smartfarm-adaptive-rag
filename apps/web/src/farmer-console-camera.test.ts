import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  againText, agreement, agreementNote, answeredBefore, answeredByReading, answeredNow, answeredState, cameraAddress, checkQuestion, closing, evidenceOf, exampleItems, farApart, feedItems, listTrouble,
  locationOf, longAgo, outlineAt, placeOf, questionsFor, readRows, readingOf, receivingLine, recordEvidence, restsOn, rowFinding, seenAgain, seenByDay, segmentStill, sharedChecks, sharedQuestion,
  sortRecords, spread, troubleText, unlinkedCameras, urgency, verdictOf, wallColumns, whereOf,
} from "./farmer/console/camera-model.ts";
import type { DemoCamera, DemoCameraManifest, DemoQuestion } from "./farmer/demo-cameras.ts";
import { setLang } from "./farmer/i18n.ts";
import type { CameraCheckRow, CameraFeed, CameraReading, CameraSegment, PatrolEvent } from "./video-api.ts";

const row = (over: Partial<CameraCheckRow> = {}): CameraCheckRow => ({
  id: "aisle", decision: "answer", present: false, needs_check: false, summary_ko: "통로가 비어 있습니다.", summary_en: "The aisle is clear.", frames: [], box: null, confidence: 0.9, ...over,
});
const flagged = row({ present: true, needs_check: true, summary_ko: "통로에 수레가 있습니다.", frames: [4, 5], box: [0.2, 0.7, 0.2, 0.2] });
const segment = (id: string, checks: CameraCheckRow[], reading: Partial<CameraReading> = {}, at = "2026-10-06T05:20:00Z"): CameraSegment => ({
  id, camera_id: "cam-a1", recorded_at: at, duration_seconds: 10, video_url: `/v1/video/cameras/segments/${id}/video`,
  frames: Array.from({ length: 6 }, (_, i) => ({ url: `/v1/video/cameras/segments/${id}/frames/${i}`, at: 0.8 + i * 1.6 })),
  reading: { status: "read", read_at: "2026-10-06T05:20:05Z", checks, ...reading },
});
const feed = (over: Partial<CameraFeed> = {}): CameraFeed => ({
  id: "cam-a1", title: "A구역 통로", title_en: "Zone A aisle", zone_id: "zone-a", bed_id: null, synthetic: true, generator: null, source_kind: "file", checks: ["aisle"], state: "receiving", last_error_at: null, latest: segment("a1.1", [row()]), open_events: 0, ...over,
});
const record = (over: Partial<PatrolEvent> = {}): PatrolEvent => ({
  id: "e1", clip_id: null, camera_id: "cam-a1", check_id: "aisle", title: "통로 막힘 확인", title_en: "Aisle blocked", source: "camera_reading", status: "new", outcome: null,
  created_at: "2026-10-05T01:00:00Z", last_seen_at: "2026-10-06T05:20:00Z", start_seconds: 0, end_seconds: 10, analysis: null, zone_id: "zone-a", bed_id: null,
  history: [{ at: "2026-10-05T01:00:00Z", label: "AI 카메라 판독: 확인 필요" }, { at: "2026-10-06T05:20:00Z", label: "AI 카메라 판독: 다시 보임" }], ...over,
});

test("a camera is called by what was found, and by one of four other states when nothing was", () => {
  assert.equal(verdictOf(feed({ state: "no_signal" }), [record()]).state, "none");
  assert.deepEqual(verdictOf(feed(), [record()]), { state: "check", word: "통로 막힘 확인", text: "통로가 비어 있습니다." });
  assert.equal(verdictOf(feed()).word, "확인할 일 없음");
  // A check that held back is never folded into "no issue", even beside one that answered.
  assert.equal(verdictOf(feed({ latest: segment("a1.1", [row(), row({ id: "people", decision: "abstain", present: null })]) })).state, "held");
  assert.equal(verdictOf(feed({ latest: null, state: "waiting" })).state, "wait");
});

test("a finding closed after its reading shows how it was closed, and a newer reading raises it again", () => {
  const latest = segment("a1.1", [flagged]);
  const closed = record({ status: "resolved", outcome: "handled", history: [...record().history, { at: "2026-10-06T06:00:00Z", label: "현장 조치 완료" }] });
  assert.equal(verdictOf(feed({ latest })).state, "check");
  assert.deepEqual([verdictOf(feed({ latest }), [closed]).state, verdictOf(feed({ latest }), [closed]).word], ["closed", "조치 완료"]);
  const later = segment("a1.2", [flagged], { read_at: "2026-10-06T07:00:00Z" });
  assert.equal(verdictOf(feed({ latest: later }), [closed]).state, "check");
});

test("records come most pressing first, and closing one is not counted as seeing it again", () => {
  assert.ok(urgency("floor_water") < urgency("aisle") && urgency("aisle") < urgency("leaves") && urgency("leaves") < urgency("people") && urgency("people") < urgency("unknown"));
  const water = record({ id: "w", check_id: "floor_water" }), person = record({ id: "p", check_id: "people" });
  const done = record({ id: "d", status: "resolved", outcome: "false_alarm", history: [...record().history, { at: "2026-10-06T08:00:00Z", label: "오탐" }] });
  const { open, closed } = sortRecords([person, done, record(), water]);
  assert.deepEqual(open.map((e) => e.id), ["w", "e1", "p"]);
  assert.deepEqual(closed.map((e) => e.id), ["d"]);
  assert.equal(seenAgain(record()), 1);
  assert.equal(seenAgain(done), 1);
  assert.equal(seenAgain(record({ source: "test_event" })), null);
  assert.deepEqual(closing(done), { at: "2026-10-06T08:00:00Z", label: "오탐" });
  assert.equal(closing(record()), null);
});

test("sightings are laid out by farm day, and a day without one stays as an empty line", () => {
  const e = record({ history: ["2026-10-06T15:30:00Z", "2026-10-06T20:00:00Z", "2026-10-08T16:00:00Z"].map((at) => ({ at, label: "AI 카메라 판독: 다시 보임" })) });
  // 15:30 UTC is 00:30 the next day on the farm.
  assert.deepEqual(seenByDay(e), [{ day: "10.07", minutes: [30, 300] }, { day: "10.08", minutes: [] }, { day: "10.09", minutes: [60] }]);
  assert.equal(seenByDay(e, 2).length, 2);
  assert.deepEqual(seenByDay({ history: [] }), []);
});

test("a kept reading points at the recording it was made from, never at the newer picture", () => {
  const read = segment("a1.0", [flagged], {}, "2026-10-06T04:00:00Z");
  const kept = segment("a1.9", [flagged], { status: "unchanged", same_as: "a1.0", same_as_recorded_at: "2026-10-06T04:00:00Z" });
  assert.deepEqual(evidenceOf(flagged, read, []).frames.map((f) => f.path), ["/v1/video/cameras/segments/a1.0/frames/4", "/v1/video/cameras/segments/a1.0/frames/5"]);
  assert.deepEqual(evidenceOf(flagged, kept, [kept, read]), { ...evidenceOf(flagged, read, []), recordedAt: "2026-10-06T04:00:00Z" });
  assert.deepEqual(evidenceOf(flagged, kept, [kept]), { frames: [], recordedAt: null, segmentId: null });
  assert.equal(segmentStill(read), "/v1/video/cameras/segments/a1.0/frames/4");
  assert.equal(segmentStill(kept), "/v1/video/cameras/segments/a1.9/frames/3");
  assert.equal(segmentStill(null), null);
  assert.equal(readRows(segment("x", [row()], { status: "failed" })).length, 0);
  assert.deepEqual(readRows(segment("x", [row({ id: "people" }), flagged])).map((r) => r.id), ["aisle", "people"]);
});

test("a record's own frames keep their second and the recording they belong to", () => {
  const e = record({ analysis: { id: "a", decision: "answer", answer: "수레", clip_id: "", start_seconds: 0, end_seconds: 10, frame_urls: ["/f/4", "/f/5"], frame_times: [7.4], box: [0, 0, 1, 1], segment_id: "a1.0" } });
  assert.deepEqual(recordEvidence(e), { frames: [{ path: "/f/4", at: 7.4, box: [0, 0, 1, 1] }, { path: "/f/5", at: null, box: null }], recordedAt: "2026-10-06T05:20:00Z", segmentId: "a1.0" });
  assert.equal(recordEvidence(record()).frames.length, 0);
});

test("the outline stands only on the frame it was drawn on, not on the later ones a person has moved in", () => {
  const read = segment("a1.0", [flagged]);
  assert.deepEqual(evidenceOf(flagged, read, []).frames.map((f) => f.box), [flagged.box, null]);
  assert.deepEqual(spread(evidenceOf(row({ frames: [0, 1, 2, 3, 4, 5], box: [0, 0, 0.5, 0.5] }), read, []).frames, 3).map((f) => f.box !== null), [true, false, false]);
});

test("two answers to one question agree, differ, or one of them holds back", () => {
  const yes = { decision: "answer", present: true } as const, no = { decision: "answer", present: false } as const, held = { decision: "abstain", present: null } as const;
  assert.equal(agreement([yes, yes]), "same");
  assert.equal(agreement([yes, no]), "differs");
  assert.equal(agreement([yes, held]), "held");
  assert.equal(agreement([held, held]), "both-held");
  assert.equal(agreement([yes]), null);
});

test("an answer rests on the surer view that showed it, and on none where they held back or contradict each other evenly", () => {
  const says = (decision: "answer" | "abstain", present: boolean | null, confidence: number | null) => ({ decision, present, confidence });
  assert.equal(restsOn([says("abstain", null, 0.9), says("answer", true, 0.6)]), 1);
  assert.equal(restsOn([says("answer", true, 0.7), says("answer", true, 0.95)]), 1);
  assert.equal(restsOn([says("answer", false, 0.86), says("answer", true, 0.98)]), 1);
  assert.equal(restsOn([says("answer", true, 0.9), says("answer", false, 0.9)]), null);
  assert.equal(restsOn([says("abstain", null, null), says("abstain", null, null)]), null);
  assert.match(agreementNote("both-held", false), /답하지 않습니다/);
  assert.match(agreementNote("differs", true), /근거로 채택했습니다. 현장에서 확인/);
  assert.equal(agreementNote("differs", false), "현장에서 확인하세요.");
  assert.equal(agreementNote("same", true) + agreementNote("held", true), "");
});

test("how often a finding came again reads as a plain sentence in both languages", () => {
  assert.equal(againText(3), "다시 보임 3번");
  setLang("en");
  try { assert.deepEqual([againText(0), againText(1), againText(2)], ["not seen again", "seen again once", "seen again 2 times"]); } finally { setLang("ko"); }
});

test("cameras of one zone that read the same thing can be set side by side", () => {
  const feeds = [
    feed({ id: "cam-e1", zone_id: "zone-b", latest: segment("e", [row({ id: "people" })]) }),
    feed({ id: "cam-a1", latest: segment("a", [row(), row({ id: "people" })]) }),
    feed({ id: "cam-b1", zone_id: "zone-b", latest: segment("b", [row({ id: "floor_water" }), row({ id: "people" })]) }),
  ];
  assert.deepEqual(sharedChecks(feeds), [{ zoneId: "zone-b", check: "people", cameraIds: ["cam-e1", "cam-b1"] }]);
});

test("two readings are told apart in time by the picture each speaks of, not by when it was kept", () => {
  const kept = segment("b", [row()], { status: "unchanged", same_as: "b0", same_as_recorded_at: "2026-10-06T04:00:00Z" });
  assert.equal(readingOf(kept), "2026-10-06T04:00:00Z");
  assert.equal(readingOf(segment("a", [row()])), "2026-10-06T05:20:00Z");
  assert.equal(readingOf(null), "");
  assert.equal(farApart([readingOf(kept), readingOf(segment("a", [row()]))]), true);
  assert.equal(farApart(["2026-10-06T05:20:00Z", "2026-10-06T05:22:00Z"]), false);
  assert.equal(farApart(["2026-10-06T05:20:00Z", ""]), false);
});

test("the address opens one camera when it names one, and the wall otherwise", () => {
  const ids = ["cam-e1", "cam-a1"];
  assert.deepEqual(cameraAddress({}, ids), { mode: "wall", id: "cam-e1" });
  assert.deepEqual(cameraAddress({ c: "cam-a1" }, ids), { mode: "one", id: "cam-a1" });
  assert.deepEqual(cameraAddress({ c: "cam-a1", v: "wall" }, ids), { mode: "wall", id: "cam-a1" });
  // A camera that is gone falls back to the wall; a view of another screen left in the address means nothing here.
  assert.deepEqual(cameraAddress({ c: "cam-x" }, ids), { mode: "wall", id: "cam-e1" });
  assert.deepEqual(cameraAddress({ v: "3d" }, ids), { mode: "wall", id: "cam-e1" });
  // Before the cameras arrive the one asked for is kept in mind.
  assert.deepEqual(cameraAddress({ c: "cam-a1" }, []), { mode: "one", id: "cam-a1" });
});

test("a place is said once: what the camera's name already holds is left out", () => {
  assert.equal(whereOf("A구역 통로", "A구역", ""), "");
  assert.equal(whereOf("4번 베드 근접", "A구역", "4번 베드"), "A구역");
  assert.equal(whereOf("출입구", "B구역", null), "B구역");
});

test("findings are said in a few words and the receiving line counts cameras", () => {
  assert.equal(rowFinding(row({ id: "people", present: true })), "사람 보임");
  assert.equal(rowFinding(row({ id: "leaves" })), "변색 안 보임");
  assert.equal(rowFinding(row({ decision: "abstain", present: null })), "판단 보류");
  const list = { receiving: true, interval_seconds: 120, segment_seconds: 10, cameras: [feed(), feed({ id: "b", state: "no_signal" })] };
  // The list's interval is a target the stored recordings need not keep to, so the line does not promise it.
  assert.equal(receivingLine(list), "2대 중 1대 수신 중, 10초씩 녹화");
  assert.equal(receivingLine({ ...list, cameras: [feed()] }), "1대 수신 중, 10초씩 녹화");
  setLang("en");
  assert.equal(receivingLine({ ...list, cameras: [feed()] }), "1 receiving, recordings of 10 s");
  assert.equal(rowFinding(row({ id: "floor_water", present: true })), "Standing water seen");
  setLang("ko");
});

test("layout helpers: a finding low in the picture keeps the floor, stills are spread, the wall stays square", () => {
  // The picture is shown whole, so the floor is always in it; the outline of what is on it ends at the picture's own foot.
  assert.equal(outlineAt(null), null);
  assert.equal(outlineAt([0.19, 0.63]), null);
  assert.deepEqual(outlineAt([0.19, 0.63, 0.45, 0.37]), { left: "max(3px, 19.00%)", top: "max(3px, 63.00%)", right: "max(3px, 36.00%)", bottom: "max(3px, 0.00%)" });
  assert.match(readFileSync(new URL("./farmer/console/camera.css", import.meta.url), "utf8"), /con-camera-still > video \{[^}]*object-fit: contain/, "no camera picture is cut to its frame");
  assert.deepEqual(spread([0, 1, 2, 3, 4, 5], 3), [0, 3, 5]);
  assert.deepEqual(spread([1, 2], 3), [1, 2]);
  assert.deepEqual([1, 2, 4, 5, 10].map(wallColumns), [1, 2, 2, 3, 4]);
});

test("the screen's cameras carry their place and, without a feed, the saved reading of their example still", () => {
  const labels = { zone: (id?: string | null) => (id === "zone-a" ? "A구역" : "B구역"), bed: () => "4번 베드" };
  const [live] = feedItems([feed({ bed_id: "bed-04", title: "4번 베드 근접" })], [], null, labels);
  assert.deepEqual([live.name, live.where, live.bedId], ["4번 베드 근접", "A구역", "bed-04"]);
  const question = { id: "q1", question_ko: "잎 끝이 황변하고 있습니까?", question_en: "?", decision: "answer", answer_ko: "예, 보입니다.", answer_en: "Yes.", reason_ko: "", reason_en: "", confidence: 0.9, box: null } as const;
  const camera = (over: Partial<DemoCamera>): DemoCamera => ({ id: "cam-a2", label_ko: "4번 베드 근접", label_en: "Bed 4 close-up", zone_id: "zone-a", bed_id: "bed-04", col: 0, row: 0, angle: 0, image: "/demo-cameras/cam-a2.jpg", summary_ko: "잎이 보입니다.", summary_en: "Leaves.", questions: [question], ...over });
  const manifest = (...cameras: DemoCamera[]) => ({ kind: "example", note_ko: "", note_en: "", images: { generator: "", created_at: "", synthetic: true }, analysis: { analyzer: "", created_at: "2026-09-23", precomputed: true }, cameras }) as DemoCameraManifest;
  const states = exampleItems(manifest(
    camera({ questions: [{ ...question, alert: true, finding_ko: "잎 가장자리 황변" }] }),
    camera({}),
    camera({ questions: [{ ...question, decision: "abstain", answer_ko: null, reason_ko: "화면이 어둡습니다." }] }),
  ), labels).map((i) => [i.verdict.state, i.verdict.word]);
  assert.deepEqual(states, [["check", "잎 가장자리 황변"], ["clear", "확인할 일 없음"], ["held", "판단 보류"]]);
  assert.deepEqual(exampleItems(null, labels), []);
});

test("a camera is asked the question shared by two cameras first, and its own wording of it is not listed again", () => {
  const shipped = JSON.parse(readFileSync(new URL("../public/demo-cameras/manifest.json", import.meta.url), "utf8")) as DemoCameraManifest;
  const shared = shipped.multiview![0];
  for (const { camera_id, question_id } of shared.candidates) {
    const list = questionsFor(camera_id, shipped), own = shipped.cameras.find((c) => c.id === camera_id)!.questions;
    assert.deepEqual([list[0].id, list[0].text, list[0].saved?.id], [shared.id, sharedQuestion(shared), question_id]);
    assert.equal(list.length, own.length);
    assert.ok(!list.slice(1).some((q) => q.id === question_id));
  }
  assert.deepEqual(questionsFor("cam-x", shipped), []);
  assert.deepEqual(questionsFor("cam-a1", null), []);
});

test("an answer is outlined where something was seen, named when it is a finding, and says why it held back", () => {
  const saved: DemoQuestion = { id: "q", question_ko: "?", question_en: "?", decision: "answer", answer_ko: "예, 보입니다.", answer_en: "Yes.", reason_ko: "", reason_en: "", confidence: 0.99, box: [0.1, 0.2, 0.3, 0.4], alert: true, finding_ko: "잎 가장자리 황변", finding_en: "Leaf edges yellowing" };
  const reply = { decision: "answer", present: true, answer: "변색이 보입니다.", reason: "", confidence: 0.98, box: [0, 0, 0.5, 0.5] } as const;
  const yes = answeredNow(reply, saved);
  assert.deepEqual([yes.finding, yes.label, yes.box, yes.confidence, answeredState(yes)], ["잎 가장자리 황변", "잎 가장자리 황변", [0, 0, 0.5, 0.5], 0.98, "check"]);
  // Seen, but not a finding of ours: outlined without a finding's name.
  assert.deepEqual([answeredNow(reply, null).finding, answeredNow(reply, null).label], [null, "본 곳"]);
  // Nothing seen: no outline on the picture, even when the answer brought one.
  const no = answeredNow({ ...reply, present: false, answer: "보이지 않습니다." }, saved);
  assert.deepEqual([no.box, no.finding, answeredState(no)], [null, null, "clear"]);
  const held = answeredNow({ ...reply, decision: "abstain", present: null, answer: null, reason: "화면이 어둡습니다." }, saved);
  assert.deepEqual([held.text, held.confidence, held.box, answeredState(held)], ["화면이 어둡습니다.", null, null, "held"]);
  // An answer and a reason that say the same are said once.
  assert.equal(answeredNow({ ...reply, reason: reply.answer }, saved).text, "변색이 보입니다.");
  assert.deepEqual([answeredBefore(saved).finding, answeredState(answeredBefore(saved))], ["잎 가장자리 황변", "check"]);
  assert.deepEqual([answeredBefore({ ...saved, decision: "abstain", reason_ko: "멀어서 구별하기 어렵습니다." }).text, answeredBefore({ ...saved, decision: "abstain" }).confidence], ["멀어서 구별하기 어렵습니다.", null]);
  assert.deepEqual([answeredByReading(flagged).finding, answeredByReading(row()).box, answeredState(answeredByReading(row()))], ["통로 막힘 확인", null, "clear"]);
});

test("a camera leads to the bed it watches, else to its zone, and tells the AI its zone once", () => {
  assert.deepEqual(placeOf({ zoneId: "zone-a", bedId: "bed-04" }), { kind: "bed", bedId: "bed-04", tier: 1 });
  assert.deepEqual(placeOf({ zoneId: "zone-a", bedId: null }), { kind: "zone", zoneId: "zone-a" });
  assert.equal(placeOf({ zoneId: null, bedId: null }), null);
  assert.equal(locationOf("출입구", "B구역"), "B구역 출입구");
  assert.equal(locationOf("A구역 통로", "A구역"), "A구역 통로");
});

test("a recording says how long ago it was made only once an hour has passed", () => {
  const now = Date.parse("2026-10-06T12:00:00Z");
  assert.equal(longAgo("2026-10-06T11:20:00Z", now), "");
  assert.equal(longAgo("2026-10-06T04:30:00Z", now), "7시간 전");
  assert.equal(longAgo("2026-10-04T10:00:00Z", now), "2일 전");
  assert.equal(longAgo("", now), "");
});

test("a camera the layout registers but that sends nothing is listed apart, and by zone once a bed is linked to it", () => {
  const layout = { cameras: [{ id: "cam-a1" }, { id: "cctv-9" }], beds: [{ label: "7번 베드", zone_id: "zone-b", camera_ids: ["cctv-7"] }] } as unknown as Parameters<typeof unlinkedCameras>[0];
  assert.deepEqual(unlinkedCameras(layout, ["cam-a1"]), [{ id: "cctv-9", bedLabels: [], zoneIds: [] }, { id: "cctv-7", bedLabels: ["7번 베드"], zoneIds: ["zone-b"] }]);
  assert.deepEqual(unlinkedCameras(layout, ["cam-a1"], "zone-a").map((c) => c.id), ["cctv-9"]);
  assert.deepEqual(unlinkedCameras(null, []), []);
});

test("a check becomes a question about its zone, and what did not arrive is said in plain words", () => {
  assert.equal(checkQuestion("people", "B구역"), "B구역에 사람이 보입니까?");
  assert.equal(troubleText("Failed to fetch"), "카메라 서버에서 답이 오지 않습니다.");
  assert.match(troubleText("영상 서비스 요청을 완료하지 못했습니다 (403)."), /권한/);
  assert.equal(troubleText(""), "");
  assert.equal(listTrouble("영상 서비스 요청을 완료하지 못했습니다 (403).", "records"), "기록을 볼 권한이 없습니다.");
  assert.equal(listTrouble("Failed to fetch", "records"), "기록을 받지 못했습니다.");
  assert.equal(listTrouble("Failed to fetch", "cameras"), "카메라 서버에서 답이 오지 않습니다.");
  setLang("en");
  assert.equal(checkQuestion("floor_water", "Zone B"), "Is there standing water in zone B?");
  assert.equal(longAgo("2026-10-06T04:30:00Z", Date.parse("2026-10-06T12:00:00Z")), "7 h ago");
  setLang("ko");
});
