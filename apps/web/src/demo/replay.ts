import { L } from "../farmer/i18n";
import { ANSWER_READS_MS, carryOn, changeMark, conversation, countPeriods, farmDays, findPost, heldValue, kept, missingTimes, recordedId, recordShift, requestKey, seriesIndex, shiftTimes } from "./replay-core";
import type { Asked, ReplayManifest, ShiftKind, ShiftOptions, Telemetry } from "./replay-core";

/**
 * The recorded-replay demo: a static build (VITE_DEMO_STATIC=1) that answers
 * every API request in the browser from what the API answered while the
 * dashboard was recorded (demo-data/, written by tools/demo/capture.cjs).
 *
 * - What was recorded moves once, to the moment the page was opened, and stays
 *   there: a log does not walk after the reader. The current values the
 *   dashboard polls are a recorded sequence played in a loop and told as now.
 * - A question, a camera question or a research run that was asked while
 *   recording gets its recorded answer, told as of the asking; anything else
 *   is said to be outside the recording.
 * - A device change, closing a camera record and marking an alert seen are
 *   kept in this browser only; every other write is refused with a notice.
 *
 * Nothing reaches a server or an AI model, and no key is in the build.
 */

export type ReplayInfo = { capturedAt: string; sourceCommit: string };
declare global {
  interface Window { __smartfarmReplay?: ReplayInfo }
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const refuse = () => json({ detail: L("공개 데모는 기록된 운영 데이터를 재생하며, 저장하거나 설비에 명령을 보내지 않습니다.", "This public demo replays recorded operation data; it saves nothing and sends no command to any device.") }, 403);
const notRecorded = () => json({ detail: L("공개 데모의 기록에 없는 요청입니다.", "This request is not in the demo's recording.") }, 404);
/** The farm's log was recorded as it opens, unfiltered: a search in it says how to get back to what there is. */
const historyOnly = () => json({ detail: L("공개 데모에는 조건 없이 본 최근 기록만 있습니다. 조건을 지우면 나옵니다.", "This public demo holds only the latest records, unfiltered. Clear the filters to see them.") }, 404);
const notAsked = (advisor: boolean) => json({
  detail: advisor
    ? L("공개 데모는 실제 AI에 연결되어 있지 않아, 기록해 둔 추천 질문에만 답합니다. 입력창 위의 추천 질문을 눌러 보세요.", "This public demo is not connected to an AI model and answers only its recorded suggested questions. Try one of the suggestions above the input.")
    : L("공개 데모는 실제 AI에 연결되어 있지 않아, 기록해 둔 실행만 재생합니다.", "This public demo is not connected to an AI model and replays only recorded runs."),
}, 409);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The recording could not be read: the network is gone, which the dashboard says as a lost connection. */
class Unreachable extends TypeError {}

const FORECAST = "/v1/weather/forecast", GUIDE = "/v1/knowledge/harvest-guide", SNAPSHOT = "/v1/dashboard/snapshot", LINES = "/v1/telemetry/series";
const MINUTE = 60_000;
/** The page is drawn after this long even when the recording is still on its way: it can say so better than an empty page. A request for it that hangs is given up, and made again. */
const PATIENCE_MS = 4_000, GIVE_UP_MS = 20_000;

type Answer = (method: string, path: string, search: string, body: Json | null, requestId: string | null) => Promise<Response>;

export async function installReplay(): Promise<ReplayInfo | null> {
  const root = `${import.meta.env.BASE_URL}demo-data/`;
  const native = window.fetch.bind(window);
  const apiPath = new URL(`${(import.meta.env.VITE_API_BASE_URL ?? "/api").replace(/\/$/, "")}/`, window.location.href).pathname;
  const opened = Date.now();
  /** The recording's own answers; null when this site has no recording, which leaves the API to its server. */
  const recording = kept(async (): Promise<Answer | null> => {
    const file = await native(`${root}manifest.json`, { signal: AbortSignal.timeout(GIVE_UP_MS) }).catch(() => null), text = file?.ok ? await file.text().catch(() => null) : null;
    if (file?.status === 404 || text?.trimStart().startsWith("<")) return null;
    let manifest: ReplayManifest;
    try { manifest = JSON.parse(text ?? "") as ReplayManifest; } catch { throw new Unreachable("Failed to fetch"); }
    window.__smartfarmReplay = { capturedAt: manifest.captured_at, sourceCommit: manifest.source_commit };
    return playback(manifest, opened, root, native);
  });

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin || !url.pathname.startsWith(apiPath)) return native(input, init);
    const answer = await recording();
    if (!answer) return native(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    let body: Json | null = null;
    if (typeof init?.body === "string") {
      try { body = JSON.parse(init.body) as Json; } catch { body = null; }
    }
    try {
      const requestId = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("Idempotency-Key");
      return await answer(method, `/${url.pathname.slice(apiPath.length)}`, url.search, body, requestId);
    } catch (error) {
      if (error instanceof Unreachable) throw error;
      return notRecorded();
    }
  };
  await Promise.race([recording().catch(() => null), new Promise((done) => setTimeout(done, PATIENCE_MS))]);
  return window.__smartfarmReplay ?? null;
}

/** Every answer of one recording, with what was done in this browser on top of it. */
function playback(manifest: ReplayManifest, opened: number, root: string, native: typeof fetch): Answer {
  const captured = Date.parse(manifest.captured_at), moved = recordShift(captured, opened);
  const texts = new Map<string, () => Promise<string>>();
  const read = (file: string) => {
    if (!texts.has(file)) texts.set(file, kept(() => native(root + file).catch(() => { throw new Unreachable("Failed to fetch"); }).then((r) => { if (!r.ok) throw new Error(file); return r.text(); })));
    return texts.get(file)!();
  };

  // What was done in this browser on top of the recording.
  const asked: Asked[] = [];
  const resolved = new Map<string, { outcome: string; at: string; cameraId: string }>();
  const acknowledged = new Map<string, string>();
  const controls: Json[] = [];

  /** A recorded text with its times moved: a record of the farm by the recording's one step, a forecast to begin today. */
  const shifted = async (entry: { file: string; shift?: ShiftKind }, by = moved, { days = farmDays(captured, opened), past }: ShiftOptions = {}) => {
    const text = await read(entry.file), kind = entry.shift ?? "time";
    return kind === "none" ? text : shiftTimes(text, by, { days: kind === "time+date" ? days : 0, past });
  };
  /** Told as of now; what is older than `began` is a record and keeps its place. */
  const current = (entry: { file: string; shift?: ShiftKind }, recordedAt: number, began: number, now = Date.now()) =>
    shifted(entry, now - recordedAt, { days: farmDays(recordedAt, now), past: { before: began, deltaMs: moved } });

  const frames = manifest.series[SNAPSHOT];
  /** The recorded frame the page shows at a moment, or showed while it was recorded. */
  const frameAt = (at: number) => {
    if (at >= opened) return seriesIndex(at - opened, frames.interval_ms, frames.files.length);
    return Math.max(0, frames.times.filter((t) => Date.parse(t) <= at - moved).length - 1);
  };
  /** Ten hours of readings end where the page is now: the recorded line stays, and goes on with the values shown since. */
  async function lines(file: string): Promise<Telemetry> {
    const data = JSON.parse(await shifted({ file })) as Telemetry, now = Date.now();
    if (!frames) return data;
    const wanted = [...new Set(data.series.flatMap((s) => missingTimes(s.points, now)).map(frameAt))];
    const metricsOf = async (i: number) => [i, (JSON.parse(await read(frames.files[i])) as Json).metrics as Json[]] as const;
    const metrics = new Map(await Promise.all(wanted.map(metricsOf)));
    return carryOn(data, now, (at, zone, sensor) => {
      const value = metrics.get(frameAt(at))?.find((m) => m.key === sensor && m.zone_id === zone)?.value;
      return typeof value === "number" ? value : null;
    });
  }

  /** The browser's own changes laid over a recorded response. */
  function overlay(path: string, data: Json): Json {
    if (path === SNAPSHOT && Array.isArray(data.actuator_states)) {
      for (const c of controls) {
        const device = data.actuator_states.find((a: Json) => a.target === c.target && a.zone_id === c.zone_id);
        if (!device) continue;
        const value = heldValue(c as { created_at: string }, Date.now());
        Object.assign(device, { desired_value: value, reported_value: value, effective_value: value, state: value === false || value === 0 ? "off" : "on", mode: "manual", health: "normal", feedback_at: c.execution?.executed_at ?? c.created_at });
      }
    }
    if (path === "/v1/control-proposals" && Array.isArray(data.proposals)) data.proposals = [...controls].reverse().concat(data.proposals);
    if (path === "/v1/video/events" && Array.isArray(data.events)) {
      for (const e of data.events) {
        const r = resolved.get(e.id);
        // "On site now" keeps the record open; the other answers close it.
        if (r) Object.assign(e, { status: r.outcome === "reviewing" ? "reviewing" : "resolved", outcome: r.outcome, history: [...(e.history ?? []), { at: r.at, label: { authorized: "허가된 출입", false_alarm: "오탐", handled: "현장 조치 완료", reviewing: "현장 확인 중" }[r.outcome] ?? r.outcome }] });
      }
    }
    if (path === "/v1/video/cameras" && Array.isArray(data.cameras)) {
      for (const c of data.cameras) c.open_events = Math.max(0, (c.open_events ?? 0) - [...resolved.values()].filter((r) => r.cameraId === c.id && r.outcome !== "reviewing").length);
    }
    if (path === "/v1/operations/cases" && Array.isArray(data.records)) {
      for (const c of data.records) if (acknowledged.has(c.incident_id)) c.acknowledged_at = acknowledged.get(c.incident_id);
    }
    return data;
  }

  async function get(path: string, search: string): Promise<Response> {
    const query = new URLSearchParams(search), answerId = query.get("response_id");
    if (answerId) query.set("response_id", recordedId(answerId));
    const key = requestKey(path, query);
    const series = manifest.series[key];
    if (series) {
      const i = seriesIndex(Date.now() - opened, series.interval_ms, series.files.length);
      const text = await current({ file: series.files[i], shift: series.shift }, Date.parse(series.times[i]), Date.parse(series.times[0]) - MINUTE);
      return json(overlay(path, JSON.parse(text)));
    }
    const pattern = manifest.patterns?.find((x) => new RegExp(x.re).test(path));
    const empty = manifest.fallback?.[path];
    const entry = manifest.get[key] ?? manifest.get[path] ?? (pattern ? { file: pattern.file, type: pattern.type, shift: "none" as const } : empty ? { file: empty, shift: "none" as const } : null);
    if (!entry) return path === "/v1/operations/history" ? historyOnly() : notRecorded();
    if (entry.type && !entry.type.includes("json")) {
      const file = await native(root + entry.file).catch(() => { throw new Unreachable("Failed to fetch"); });
      if (!file.ok) return notRecorded();
      return new Response(await file.blob(), { status: entry.status ?? 200, headers: { "Content-Type": entry.type } });
    }
    if (path === LINES) return json(await lines(entry.file));
    if (path === manifest.advisor?.session_key) {
      const { turns: recorded, ...session } = JSON.parse(await read(entry.file)) as Json;
      const turns = conversation(recorded ?? [], manifest.advisor.base_turns, asked, moved);
      return json({ ...JSON.parse(shiftTimes(JSON.stringify(session), moved)), turns, turn_count: turns.length });
    }
    // Their dates are days of the calendar, not records of one.
    if (path === FORECAST) return json(JSON.parse(await shifted({ file: entry.file, shift: "time+date" }, moved, { days: farmDays(captured, Date.now()) })));
    if (path === GUIDE) return json(countPeriods(JSON.parse(await shifted({ file: entry.file, shift: "time+date" })) as Json));
    return json(overlay(path, JSON.parse(await shifted(entry))), entry.status ?? 200);
  }

  async function write(method: string, path: string, body: Json | null, requestId: string | null): Promise<Response> {
    // A device change: applied in this browser, in the shape of a recorded execution.
    if (method === "POST" && path === "/v1/control-proposals" && body && manifest.control_template) {
      const template = JSON.parse(await read(manifest.control_template)) as Json;
      // The server files a change under the number it was asked with: the same number again is the same change, and a lost answer is looked up by it.
      const mark = requestId ? changeMark(requestId) : null, made = mark && controls.find((c) => c.correlation_id === mark);
      if (made) return json(made);
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const value = body.value;
      const proposal = {
        ...template, id, action: body.action, target: body.target, zone_id: body.zone_id ?? null, value, rationale: body.rationale ?? template.rationale,
        status: "approved", correlation_id: mark, created_at: now, approved_at: now, origin: body.origin ?? null, alert_id: body.alert_id ?? null,
        execution: { ...template.execution, status: "applied_to_simulator", zone_id: body.zone_id ?? null, executed_at: now, execution_id: `demo-${id}`, correlation_id: mark, failure_reason: null },
        verification: { ...template.verification, status: "verified", outcome: "device_applied", checked_at: now, requested_value: value, target_state: value === false || value === 0 ? "off" : "on" },
      };
      controls.push(proposal);
      return json(proposal);
    }
    const resolve = path.match(/^\/v1\/video\/events\/([A-Za-z0-9]+)\/resolve$/);
    if (method === "POST" && resolve && body) {
      const events = JSON.parse(await shifted(manifest.get["/v1/video/events"] ?? { file: "", shift: "none" }).catch(() => '{"events":[]}')) as Json;
      const event = (events.events ?? []).find((e: Json) => e.id === resolve[1]);
      if (!event) return notRecorded();
      resolved.set(event.id, { outcome: String(body.outcome), at: new Date().toISOString(), cameraId: String(event.camera_id) });
      return json(overlay("/v1/video/events", { events: [event] }).events[0]);
    }
    const ack = path.match(/^\/v1\/operations\/cases\/([^/]+)\/acknowledge$/);
    if (method === "POST" && ack) {
      const id = decodeURIComponent(ack[1]);
      acknowledged.set(id, new Date().toISOString());
      // The server answers with the whole record, so the page can redraw it.
      const list = await get("/v1/operations/cases", "?limit=50").then((r) => r.json() as Promise<Json>);
      const record = (list.records ?? []).find((c: Json) => c.incident_id === id);
      return record ? json(record) : notRecorded();
    }
    if (method === "POST" && path === "/v1/advisor/sessions") {
      const list = JSON.parse(await shifted(manifest.get["/v1/advisor/sessions"])) as Json;
      return json(list.sessions?.[0] ?? {});
    }
    // A run recorded with the same request: its recorded answer.
    const recorded = findPost(manifest.posts, method, path, typeof body?.response_id === "string" ? { ...body, response_id: recordedId(body.response_id) } : body);
    if (recorded) {
      // A camera answer is about a clip already in the list, which keeps the list's time; an advisor answer reads the last hours.
      const at = Date.parse(recorded.recorded_at), now = Date.now();
      const text = await current(recorded, at, at - (path === "/v1/video/cameras/ask" ? 5_000 : ANSWER_READS_MS), now);
      // The recorded turn this question made joins the conversation the dashboard reads, behind what was asked before it.
      const turn = (recorded.body as Json | null)?.client_turn_id;
      if (path === "/v1/advisor/questions" && turn) asked.push({ turn: String(turn), at: now });
      return json(JSON.parse(text), recorded.status);
    }
    // The dashboard rechecks a saved answer whenever the looping readings move; a recheck not recorded keeps the answer as it is.
    if (method === "POST" && /^\/v1\/advisor\/sessions\/[^/]+\/recheck$/.test(path)) return json({ status: "current" });
    const replayable = ["/v1/advisor/questions", "/v1/video/cameras/ask", "/v1/research/answer-review/run", "/v1/research/answer-review/baseline", "/v1/video/research/analyses", "/v1/controls/preview"];
    if (method === "POST" && replayable.includes(path)) return notAsked(path === "/v1/advisor/questions");
    return refuse();
  }

  return (method, path, search, body, requestId) => (method === "GET" ? get(path, search) : write(method, path, body, requestId));
}
