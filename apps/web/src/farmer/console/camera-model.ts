import type { CameraCheckRow, CameraFeed, CameraFeedList, CameraSegment, PatrolEvent } from "../../video-api.ts";
import type { FarmLayout } from "../../farm-spatial.ts";
import { alertTitle, checkTitle, eventTitle, feedHeadline, feedTitle, isCameraEvent, rowText } from "../camera-feeds.ts";
import { cameraCards, videoErrorMessage } from "../camera-state.ts";
import type { CameraCard } from "../camera-state.ts";
import { answerText, cameraFinding, cameraLabel, questionText } from "../demo-cameras.ts";
import type { DemoCamera, DemoCameraManifest, DemoMultiview, DemoQuestion } from "../demo-cameras.ts";
import { L } from "../i18n.ts";
import { stamp } from "../time-format.ts";

/**
 * What the camera screen computes: how a camera's last reading is named, the
 * order records are looked at, how often one was seen again, which stored
 * frame a reading rests on, and what two cameras said to one question. The AI
 * only observes; nothing here decides which camera is right.
 */

/* ------------------------------------------------------------- readings */

/** Each state has a shape and a word of its own (camera-parts.tsx draws them). */
export type CameraState = "check" | "clear" | "closed" | "held" | "none" | "wait";
export type CameraVerdict = { state: CameraState; word: string; text: string };

/** Which finding is looked at first: standing water before a blocked aisle, before leaves, before a person passing. */
const ORDER = ["floor_water", "aisle", "leaves", "people"];
export const urgency = (checkId: string | null | undefined): number => {
  const at = ORDER.indexOf(checkId ?? "");
  return at < 0 ? ORDER.length : at;
};

/** The rows of a reading that was made, now or kept from an identical scene; none while there is no reading. */
export function readRows(segment: Pick<CameraSegment, "reading"> | null | undefined): CameraCheckRow[] {
  const reading = segment?.reading;
  if (!reading || (reading.status !== "read" && reading.status !== "unchanged")) return [];
  return [...reading.checks].sort((a, b) => Number(b.needs_check) - Number(a.needs_check) || urgency(a.id) - urgency(b.id));
}

const isOpen = (e: Pick<PatrolEvent, "status">) => e.status !== "resolved";

/** A person closed this finding after the reading that raised it: the camera no longer asks for a look. */
function closedSince(cameraId: string, row: CameraCheckRow, readAt: string | undefined, records: PatrolEvent[]): PatrolEvent | null {
  return records.find((e) => {
    if (!isCameraEvent(e) || isOpen(e) || e.camera_id !== cameraId || e.check_id !== row.id) return false;
    const at = closing(e)?.at;
    return !!at && (!readAt || Date.parse(at) >= Date.parse(readAt));
  }) ?? null;
}

/**
 * A camera in one word. An open record comes first and is called by what was
 * seen, not by "to check" over and over; then a finding without a record. A
 * reading that held back on any of its checks is held back, never "no issue".
 */
export function verdictOf(feed: Pick<CameraFeed, "id" | "state" | "latest" | "open_events">, records: PatrolEvent[] = []): CameraVerdict {
  if (feed.state === "no_signal") return { state: "none", word: L("신호 없음", "No signal"), text: L("이 카메라에서 영상이 오지 않습니다.", "No video is coming from this camera.") };
  const rows = readRows(feed.latest);
  const open = records.filter((e) => isCameraEvent(e) && isOpen(e) && e.camera_id === feed.id).sort(byUrgency);
  if (open.length) {
    const row = rows.find((r) => r.id === open[0].check_id);
    return { state: "check", word: recordTitle(open[0]), text: row ? rowText(row) : recordText(open[0]) };
  }
  const flagged = rows.filter((r) => r.needs_check);
  const waiting = flagged.find((r) => !closedSince(feed.id, r, feed.latest?.reading?.read_at, records));
  if (waiting) return { state: "check", word: alertTitle(waiting.id), text: rowText(waiting) };
  if (flagged.length) {
    const closed = closedSince(feed.id, flagged[0], feed.latest?.reading?.read_at, records)!;
    return { state: "closed", word: outcomeWord(closed.outcome), text: rowText(flagged[0]) };
  }
  if (feed.open_events > 0) return { state: "check", word: L(`확인할 기록 ${feed.open_events}건`, `${feed.open_events} to check`), text: L("AI가 남긴 확인 기록이 있습니다.", "The AI left a record to check.") };
  if (rows.some((r) => r.decision === "abstain")) {
    const held = rows.find((r) => r.decision === "abstain")!;
    return { state: "held", word: L("판단 보류", "Undecided"), text: rowText(held) || L("화면만으로 판단하기 어렵습니다.", "The frames alone are not enough to judge.") };
  }
  if (rows.length) return { state: "clear", word: L("확인할 일 없음", "Nothing to check"), text: rowText(rows[0]) };
  const line = feedHeadline(feed);
  return { state: "wait", word: line.label, text: line.text };
}

/** What one check saw, in a few words: "사람 보임", "변색 안 보임". */
export function rowFinding(row: Pick<CameraCheckRow, "id" | "decision" | "present">): string {
  if (row.decision === "abstain") return L("판단 보류", "Undecided");
  const words: Record<string, [string, string, string]> = {
    people: ["사람", "Someone seen", "No one seen"],
    aisle: ["막힌 곳", "Blockage seen", "No blockage seen"],
    floor_water: ["고인 물", "Standing water seen", "No standing water seen"],
    leaves: ["변색", "Discoloration seen", "No discoloration seen"],
  };
  const [ko, yes, no] = words[row.id] ?? [checkTitle(row.id), `${checkTitle(row.id)}: seen`, `${checkTitle(row.id)}: not seen`];
  return row.present ? L(`${ko} 보임`, yes) : L(`${ko} 안 보임`, no);
}
export const rowState = (row: Pick<CameraCheckRow, "decision" | "needs_check">): CameraState =>
  row.needs_check ? "check" : row.decision === "abstain" ? "held" : "clear";

/** "4대 수신 중, 10초씩 녹화": how many cameras send and how long each recording is. The times under the pictures say when they came: what the list calls its interval is a target, and stored recordings need not keep to it. */
export function receivingLine(list: Pick<CameraFeedList, "receiving" | "segment_seconds" | "cameras">): string {
  const all = list.cameras.length, up = list.cameras.filter((c) => c.state !== "no_signal").length;
  const length = L(`${list.segment_seconds}초씩 녹화`, `recordings of ${list.segment_seconds} s`);
  if (!list.receiving) return L(`카메라 ${all}대, 녹화를 받지 않는 중`, `${all} ${all === 1 ? "camera" : "cameras"}, not receiving`);
  if (up === all) return L(`${all}대 수신 중, ${length}`, `${all} receiving, ${length}`);
  return L(`${all}대 중 ${up}대 수신 중, ${length}`, `${up} of ${all} receiving, ${length}`);
}

/** When the newest recording of all the cameras was made; empty when none sent one. */
export const lastRecorded = (cameras: readonly CameraFeed[]): string =>
  cameras.reduce((at, c) => (c.latest && c.latest.recorded_at > at ? c.latest.recorded_at : at), "");

/** Why something did not arrive. What the browser says about its own connection is not shown to a person. */
export function troubleText(error: string): string {
  if (/\((403|404|409)\)/.test(error)) return videoErrorMessage(error);
  return error ? L("카메라 서버에서 답이 오지 않습니다.", "The camera server is not answering.") : "";
}

/** Why a list did not arrive. Reading one is refused in other words than a change is, since nothing was going to change. */
export function listTrouble(error: string, what: "cameras" | "records"): string {
  if (/\(403\)/.test(error)) return what === "cameras" ? L("카메라를 볼 권한이 없습니다.", "You do not have permission to see the cameras.") : L("기록을 볼 권한이 없습니다.", "You do not have permission to see the records.");
  return what === "cameras" ? L("카메라 서버에서 답이 오지 않습니다.", "The camera server is not answering.") : L("기록을 받지 못했습니다.", "The records did not arrive.");
}

/** The zone and the bed a camera is registered at, without what its own name already says. */
export function whereOf(name: string, zone: string, bed: string | null | undefined): string {
  return [zone, bed ?? ""].filter((part) => part && !name.includes(part)).join(" ");
}

/* -------------------------------------------------------------- cameras */

/** One camera of the screen: what it sends or, where no camera is set up, its example still. */
export type CameraItem = {
  id: string;
  name: string;
  where: string;
  zoneId: string | null;
  bedId: string | null;
  /** Generated example pictures, not this farm's own. */
  synthetic: boolean;
  feed: CameraFeed | null;
  /** The shipped example still with its questions; its id is the camera's own. */
  example: DemoCamera | null;
  verdict: CameraVerdict;
};
type Labels = { zone: (id?: string | null) => string; bed: (id?: string | null) => string };

/** The farm's cameras in the order the server lists them, so each keeps its place on the wall. */
export function feedItems(feeds: readonly CameraFeed[], records: PatrolEvent[], manifest: DemoCameraManifest | null, labels: Labels): CameraItem[] {
  return feeds.map((feed) => {
    const name = feedTitle(feed);
    return {
      id: feed.id, name, where: whereOf(name, feed.zone_id ? labels.zone(feed.zone_id) : "", feed.bed_id ? labels.bed(feed.bed_id) : ""),
      zoneId: feed.zone_id, bedId: feed.bed_id, synthetic: feed.synthetic, feed,
      example: manifest?.cameras.find((c) => c.id === feed.id) ?? null, verdict: verdictOf(feed, records),
    };
  });
}
/** The example stills, each with the reading saved with it. Used only where no camera is set up. */
export function exampleItems(manifest: DemoCameraManifest | null, labels: Labels): CameraItem[] {
  return (manifest?.cameras ?? []).map((c) => {
    const name = cameraLabel(c);
    return {
      id: c.id, name, where: whereOf(name, labels.zone(c.zone_id), c.bed_id ? labels.bed(c.bed_id) : ""),
      zoneId: c.zone_id, bedId: c.bed_id, synthetic: true, feed: null, example: c, verdict: exampleVerdict(c),
    };
  });
}
function exampleVerdict(c: DemoCamera): CameraVerdict {
  const finding = cameraFinding(c);
  if (finding) return { state: "check", word: L(finding.finding_ko ?? finding.question_ko, finding.finding_en ?? finding.question_en), text: answerText(finding) };
  if (c.questions.some((q) => q.decision === "answer")) return { state: "clear", word: L("확인할 일 없음", "Nothing to check"), text: L(c.summary_ko, c.summary_en) };
  return { state: "held", word: L("판단 보류", "Undecided"), text: c.questions[0] ? answerText(c.questions[0]) : "" };
}

/** Cameras the farm's layout registers that send nothing to this screen. */
export const unlinkedCameras = (layout: Pick<FarmLayout, "cameras" | "beds"> | null, shown: readonly string[], zoneId?: string | null): CameraCard[] =>
  cameraCards(layout, zoneId).filter((c) => !shown.includes(c.id));

/** The bed a camera watches, or the zone it stands in, for the link that leads there. */
export const placeOf = (item: Pick<CameraItem, "zoneId" | "bedId">) =>
  item.bedId ? { kind: "bed" as const, bedId: item.bedId, tier: 1 } : item.zoneId ? { kind: "zone" as const, zoneId: item.zoneId } : null;

/* ------------------------------------------------------------ questions */

/** A question that can be put to a camera, and the reading saved for it on the example still. */
export type CameraQuestion = { id: string; text: string; saved: DemoQuestion | null };
/**
 * What this camera can be asked: first what is asked of two cameras at once,
 * then the camera's own. The question the shared one stands for is not listed twice.
 */
export function questionsFor(cameraId: string, manifest: DemoCameraManifest | null): CameraQuestion[] {
  const camera = manifest?.cameras.find((c) => c.id === cameraId);
  if (!camera) return [];
  const shared = (manifest?.multiview ?? []).flatMap((m) => m.candidates.filter((c) => c.camera_id === cameraId).map((c) => ({ m, saved: camera.questions.find((q) => q.id === c.question_id) ?? null })));
  const taken = new Set(shared.map((s) => s.saved?.id));
  return [
    ...shared.map(({ m, saved }) => ({ id: m.id, text: sharedQuestion(m), saved })),
    ...camera.questions.filter((q) => !taken.has(q.id)).map((q) => ({ id: q.id, text: questionText(q), saved: q })),
  ];
}

/** One camera's answer to one question, however it was made: read now, saved earlier, or taken from its last reading. */
export type Answered = {
  decision: "answer" | "abstain";
  present: boolean | null;
  /** What it said, or why it held back, in its own words. */
  text: string;
  confidence: number | null;
  /** Where in the frame it is. An answer that nothing was seen outlines nothing. */
  box: readonly number[] | null;
  /** What stands on the outline. */
  label: string;
  /** The finding's own name, when the answer raises one. */
  finding: string | null;
};
type Reply = { decision: "answer" | "abstain"; present: boolean | null; answer: string | null; reason: string; confidence: number; box: readonly number[] | null };
const findingName = (q: DemoQuestion | null) => (q?.finding_ko ? L(q.finding_ko, q.finding_en ?? q.finding_ko) : null);
export function answeredNow(reply: Reply, saved: DemoQuestion | null): Answered {
  const answered = reply.decision === "answer", finding = answered && reply.present ? findingName(saved) : null;
  return {
    decision: reply.decision, present: reply.present, text: [answered ? reply.answer ?? "" : "", reply.reason].filter((t, i, all) => t && all.indexOf(t) === i).join(" "),
    confidence: answered ? reply.confidence : null, box: answered && reply.present ? reply.box : null, label: finding ?? L("본 곳", "Seen here"), finding,
  };
}
export function answeredBefore(saved: DemoQuestion): Answered {
  const answered = saved.decision === "answer", finding = answered && saved.alert ? findingName(saved) : null;
  return {
    decision: saved.decision, present: finding ? true : null, text: answerText(saved), confidence: answered ? saved.confidence : null,
    box: answered ? saved.box : null, label: finding ?? L("본 곳", "Seen here"), finding,
  };
}
export function answeredByReading(row: CameraCheckRow): Answered {
  const finding = row.needs_check ? alertTitle(row.id) : null;
  return {
    decision: row.decision, present: row.present, text: rowText(row), confidence: row.decision === "answer" ? row.confidence : null,
    box: row.present ? row.box : null, label: finding ?? rowFinding(row), finding,
  };
}
export const answeredState = (a: Pick<Answered, "decision" | "finding">): CameraState => (a.decision === "abstain" ? "held" : a.finding ? "check" : "clear");

export const sharedQuestion = (m: Pick<DemoMultiview, "question_ko" | "question_en">): string => L(m.question_ko, m.question_en);
/** Where a camera stands, sent with a question so the AI is told the zone instead of reading it off the frame. */
export const locationOf = (name: string, zone: string): string => (!zone || name.includes(zone) ? name : `${zone} ${name}`);

/* -------------------------------------------------------------- records */

/** History lines that say how a person handled the record; every other line of a camera record is a sighting. */
const HANDLING = new Set(["현장 확인 중", "허가된 출입", "오탐", "현장 조치 완료"]);
const sightings = (e: Pick<PatrolEvent, "history">) => e.history.filter((h) => !HANDLING.has(h.label));

/** How many times the same finding came up again: the history's lines less the first. Null where a record is not a camera's reading. */
export function seenAgain(e: Pick<PatrolEvent, "history" | "source">): number | null {
  return isCameraEvent(e) ? Math.max(0, sightings(e).length - 1) : null;
}
/** "다시 보임 3번": how often it came up again, as part of a line. */
export const againText = (n: number): string => L(`다시 보임 ${n}번`, n === 0 ? "not seen again" : n === 1 ? "seen again once" : `seen again ${n} times`);
export const lastSeen = (e: Pick<PatrolEvent, "last_seen_at" | "created_at">): string => e.last_seen_at ?? e.created_at;

/** How and when a record was closed, as its history tells it. The history names no person. */
export function closing(e: Pick<PatrolEvent, "status" | "history">): { at: string; label: string } | null {
  if (e.status !== "resolved") return null;
  const line = [...e.history].reverse().find((h) => HANDLING.has(h.label)) ?? e.history[e.history.length - 1];
  return line ? { at: line.at, label: line.label } : null;
}

const OUTCOMES: Record<string, [string, string]> = {
  authorized: ["허가된 출입", "Authorized"],
  false_alarm: ["잘못 본 것", "Not real"],
  handled: ["조치 완료", "Handled"],
  reviewing: ["현장 확인 중", "Checking on site"],
};
export const outcomeWord = (outcome: string | null | undefined): string => (outcome && OUTCOMES[outcome] ? L(...OUTCOMES[outcome]) : L("닫음", "Closed"));
export const recordStatus = (status: PatrolEvent["status"]): string =>
  status === "resolved" ? L("닫음", "Closed") : status === "reviewing" ? L("현장 확인 중", "Checking on site") : L("확인 전", "Not checked");

export const recordTitle = (e: Pick<PatrolEvent, "check_id" | "title" | "title_en">): string => (e.title ? eventTitle(e) : alertTitle(e.check_id ?? ""));
export const recordText = (e: Pick<PatrolEvent, "analysis">): string => (e.analysis ? L(e.analysis.answer, e.analysis.answer_en || e.analysis.answer) : "");

function byUrgency(a: PatrolEvent, b: PatrolEvent): number {
  return urgency(a.check_id) - urgency(b.check_id) || Date.parse(lastSeen(b)) - Date.parse(lastSeen(a));
}
/** Records waiting for a person, most pressing first; closed ones, the latest closed first. */
export function sortRecords(events: PatrolEvent[]): { open: PatrolEvent[]; closed: PatrolEvent[] } {
  return {
    open: events.filter(isOpen).sort(byUrgency),
    closed: events.filter((e) => !isOpen(e)).sort((a, b) => Date.parse(closing(b)?.at ?? "") - Date.parse(closing(a)?.at ?? "")),
  };
}

export type SeenDay = { day: string; /** Minutes after midnight, farm time. */ minutes: number[] };
/** When a finding was seen, one line per farm day, so the hour it comes back at can be compared between days. Days without a sighting stay in. */
export function seenByDay(e: Pick<PatrolEvent, "history">, limit = 7): SeenDay[] {
  const times = sightings(e).map((h) => stamp(h.at)).filter((t) => t !== "-").sort();
  if (!times.length) return [];
  const days = new Map<string, number[]>();
  const last = times[times.length - 1].slice(0, 10);
  // Farm days, counted in UTC noon so no zone can shift one.
  for (let t = noon(times[0].slice(0, 10)); t <= noon(last); t += 86_400_000) days.set(dayKey(t), []);
  for (const t of times) days.get(t.slice(0, 10))?.push(Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16)));
  return [...days].map(([day, minutes]) => ({ day: day.slice(5), minutes })).slice(-limit);
}
const noon = (day: string) => Date.parse(`${day.replaceAll(".", "-")}T12:00:00Z`);
const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10).replaceAll("-", ".");

/* ------------------------------------------------------------- evidence */

/** The outline of what was seen was drawn on the first frame named; on a later one a person has already walked on, so it carries none. */
export type EvidenceFrame = { path: string; at: number | null; box: number[] | null };
/** The frames a reading rests on, and the recording they belong to. */
export type Evidence = { frames: EvidenceFrame[]; recordedAt: string | null; segmentId: string | null };
const NO_EVIDENCE: Evidence = { frames: [], recordedAt: null, segmentId: null };
const outlined = (frames: { path: string; at: number | null }[], box: number[] | null): EvidenceFrame[] => frames.map((f, i) => ({ ...f, box: i === 0 ? box : null }));

/**
 * The frames a check rests on. A reading kept because the scene did not change
 * points into the earlier recording it was made from, so its frames and its box
 * are looked up there and never laid over the newer picture.
 */
export function evidenceOf(row: Pick<CameraCheckRow, "frames" | "box">, segment: CameraSegment, segments: readonly CameraSegment[]): Evidence {
  const reading = segment.reading;
  if (!reading) return NO_EVIDENCE;
  const source = reading.status === "unchanged" ? segments.find((s) => s.id === reading.same_as) : segment;
  if (!source) return NO_EVIDENCE;
  const frames = row.frames.flatMap((i) => (source.frames[i] ? [{ path: source.frames[i].url, at: source.frames[i].at }] : []));
  return frames.length ? { frames: outlined(frames, row.box), recordedAt: source.recorded_at, segmentId: source.id } : NO_EVIDENCE;
}
/** The frames stored with a record: those of the recording it was last seen in. */
export function recordEvidence(e: Pick<PatrolEvent, "analysis" | "last_seen_at" | "created_at">): Evidence {
  const a = e.analysis;
  if (!a?.frame_urls.length) return NO_EVIDENCE;
  return { frames: outlined(a.frame_urls.map((path, i) => ({ path, at: a.frame_times?.[i] ?? null })), a.box ?? null), recordedAt: lastSeen(e), segmentId: a.segment_id ?? null };
}

/** A few of many, evenly spread and always with the first, which carries the outline. */
export function spread<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  return Array.from({ length: count }, (_, i) => items[Math.round((i * (items.length - 1)) / (count - 1))]);
}

/** "7시간 전" for a recording that is no longer from around now; empty for a recent one, whose time says enough. */
export function longAgo(at: string, now: number): string {
  const hours = Math.floor((now - Date.parse(at)) / 3_600_000);
  if (!Number.isFinite(hours) || hours < 1) return "";
  const days = Math.floor(hours / 24);
  return days >= 1 ? L(`${days}일 전`, `${days} d ago`) : L(`${hours}시간 전`, `${hours} h ago`);
}

/** The still that stands for a recording: the frame its own reading rests on, else the middle one. */
export function segmentStill(segment: CameraSegment | null): string | null {
  if (!segment?.frames.length) return null;
  const own = segment.reading?.status === "read" ? segment.reading.checks.find((c) => c.needs_check)?.frames[0] : undefined;
  return (segment.frames[own ?? Math.floor(segment.frames.length / 2)] ?? segment.frames[0]).url;
}

/**
 * Where the outline of a finding stands, as CSS insets in its own picture: a
 * strip of the picture stays outside the line, so one that reaches the edge is
 * not taken for the edge, and water at the foot of a picture is outlined there.
 */
export function outlineAt(box: readonly number[] | null | undefined): { left: string; top: string; right: string; bottom: string } | null {
  if (!box || box.length < 4) return null;
  const [x, y, w, h] = box, inset = (part: number) => `max(3px, ${(part * 100).toFixed(2)}%)`;
  return { left: inset(x), top: inset(y), right: inset(1 - x - w), bottom: inset(1 - y - h) };
}

/** Tiles across for so many cameras, so the wall stays as square as it can. */
export const wallColumns = (count: number): number => (count <= 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4);

/* -------------------------------------------------------- two cameras */

export type Said = { decision: "answer" | "abstain"; present: boolean | null };
export type Agreement = "same" | "differs" | "held" | "both-held";
/** How the answers to one question stand to each other; it does not say which is right. */
export function agreement(said: readonly Said[]): Agreement | null {
  if (said.length < 2) return null;
  const held = said.filter((s) => s.decision === "abstain").length;
  if (held) return held === said.length ? "both-held" : "held";
  return said.every((s) => s.present === said[0].present) ? "same" : "differs";
}
export function agreementWord(a: Agreement): string {
  switch (a) {
    case "same": return L("두 답이 같음", "The answers agree");
    case "differs": return L("두 답이 다름", "The answers differ");
    case "held": return L("한쪽은 판단 보류", "One camera undecided");
    case "both-held": return L("두 카메라 모두 판단 보류", "Both cameras undecided");
  }
}

/**
 * Which view an answer to one question rests on: the only one that answered, or
 * the surer of those that did. None where every view held back, and none where
 * two contradict each other and neither is surer.
 */
export function restsOn(said: readonly (Said & { confidence: number | null })[]): number | null {
  const sure = (i: number) => said[i].confidence ?? 0;
  const answered = said.flatMap((s, i) => (s.decision === "answer" ? [i] : []));
  if (!answered.length) return null;
  const best = answered.reduce((b, i) => (sure(i) > sure(b) ? i : b));
  return answered.some((i) => said[i].present !== said[best].present && sure(i) === sure(best)) ? null : best;
}
/** What follows from it for the person reading, where it is not plain from the answers themselves. */
export const agreementNote = (a: Agreement, adopted: boolean): string =>
  a === "both-held" ? L("근거가 보이는 화면이 없어 답하지 않습니다.", "No view shows it, so there is no answer.")
    : a !== "differs" ? ""
    : adopted ? L("확신도가 더 높은 화면을 근거로 채택했습니다. 현장에서 확인하세요.", "The view with the higher AI confidence is used as evidence. Check on site.")
    : L("현장에서 확인하세요.", "Check on site.");

/** When the picture a reading speaks of was recorded: a reading kept for a scene that did not change speaks of the earlier one. */
export const readingOf = (segment: Pick<CameraSegment, "reading" | "recorded_at"> | null | undefined): string => segment?.reading?.same_as_recorded_at ?? segment?.recorded_at ?? "";
/** Readings of pictures taken more than ten minutes apart do not speak of one moment, even where they agree. */
export const farApart = (recorded: readonly string[]): boolean => {
  const times = recorded.map((at) => Date.parse(at)).filter(Number.isFinite);
  return times.length > 1 && Math.max(...times) - Math.min(...times) > 10 * 60_000;
};

/** The question a camera's own check answers, asked of a zone: "B구역에 사람이 보입니까?". */
export function checkQuestion(checkId: string, zone: string): string {
  const words: Record<string, [string, string]> = {
    people: ["사람이 보입니까?", "Is anyone in view in"],
    aisle: ["막힌 통로가 있습니까?", "Is an aisle blocked in"],
    floor_water: ["고인 물이 있습니까?", "Is there standing water in"],
    leaves: ["변색된 잎이 있습니까?", "Are there discolored leaves in"],
  };
  const found = words[checkId];
  return found ? L(`${zone}에 ${found[0]}`, `${found[1]} ${zone.replace(/^Z/, "z")}?`) : `${zone} ${checkTitle(checkId)}`;
}

export type SharedCheck = { zoneId: string; check: string; cameraIds: string[] };
/** Checks that two or more cameras of one zone both read, so their last answers can stand side by side. */
export function sharedChecks(feeds: readonly CameraFeed[]): SharedCheck[] {
  const found = new Map<string, SharedCheck>();
  for (const feed of feeds) {
    if (!feed.zone_id) continue;
    for (const row of readRows(feed.latest)) {
      const key = `${feed.zone_id}:${row.id}`;
      const at = found.get(key) ?? { zoneId: feed.zone_id, check: row.id, cameraIds: [] };
      at.cameraIds.push(feed.id);
      found.set(key, at);
    }
  }
  return [...found.values()].filter((s) => s.cameraIds.length > 1).sort((a, b) => urgency(a.check) - urgency(b.check));
}

/* -------------------------------------------------------------- address */

export type CameraMode = "wall" | "one";
/**
 * What the address asks for: "?c=<camera>&v=<wall|one>". A camera named without
 * a view opens alone; nothing named, or a camera that is not here, opens the wall.
 */
export function cameraAddress(params: Record<string, string>, ids: readonly string[]): { mode: CameraMode; id: string | null } {
  const asked = params.c || null, known = !!asked && ids.includes(asked);
  const mode: CameraMode = params.v === "wall" || params.v === "one" ? params.v : asked && (known || !ids.length) ? "one" : "wall";
  return { mode, id: known ? asked : ids.length ? ids[0] : asked };
}
