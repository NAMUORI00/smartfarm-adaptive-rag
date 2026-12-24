/**
 * The recorded-replay demo (a static build for GitHub Pages): what the API
 * answered while the dashboard was used, played back in the browser. These are
 * the pure parts: how a request is named, how recorded times are moved to now,
 * which frame of a recorded sequence is current, and how a question is matched.
 */

/** What a recorded answer moves to the day it is seen: nothing, its timestamps, or its dates too. */
export type ShiftKind = "none" | "time" | "time+date";

export type ReplayEntry = { file: string; shift?: ShiftKind; type?: string; status?: number };
export type ReplaySeries = { files: string[]; times: string[]; interval_ms: number; shift?: ShiftKind };
export type ReplayPost = { method: string; path: string; body: Record<string, unknown> | null; file: string; status: number; shift?: ShiftKind; recorded_at: string };

export type ReplayManifest = {
  version: 1;
  captured_at: string;
  source_commit: string;
  farm_id: string;
  /** GET responses by request key (`requestKey`). */
  get: Record<string, ReplayEntry>;
  /** Responses the dashboard polls, recorded as a sequence and played in a loop. */
  series: Record<string, ReplaySeries>;
  /** Writes made while recording, with what the server answered. */
  posts: ReplayPost[];
  advisor: {
    /** The conversation the dashboard reads (its newest session). */
    session_key: string;
    /** Turns (client_turn_id) shown from the start; the others appear when their question is asked. */
    base_turns: string[];
  } | null;
  /** A real control execution used as the shape of the ones made in the browser. */
  control_template: string | null;
  /** An empty answer for a path whose query the recording cannot know (a search typed in the demo). */
  fallback?: Record<string, string>;
  /** Files served for every path matching a pattern (a placeholder for frames not redistributed). */
  patterns?: { re: string; file: string; type: string }[];
};

/** A request's name: its path and its query, sorted, without empty values. */
export function requestKey(path: string, search: string | URLSearchParams = ""): string {
  const params = new URLSearchParams(search);
  const pairs = [...params.entries()].filter(([, v]) => v !== "").sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)));
  const query = new URLSearchParams(pairs).toString();
  return query ? `${path}?${query}` : path;
}

const ISO_TIME = /"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))"/g;
/** A time written into a sentence. One glued to an id ("zone-a:temperature:2026-…") is part of a name and stays. */
const TOLD_TIME = /(?<=[\s(*|~]|\\n)(\d{4}-\d{2}-\d{2})([T ])(\d{2}:\d{2})(:\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?(?!\d)/g;
/** A planting day is told apart: it is moved with the hours of the crop's own records. */
const ISO_DATE = /("planted_on":\s*)?"(\d{4}-\d{2}-\d{2})"/g;
const MINUTE = 60_000;
const DAY = 86_400_000;
const SEOUL = 9 * 3_600_000;

/** How far the whole recording moves: once, when the page is opened, and by whole minutes, so two moments of one minute stay in one minute. */
export const recordShift = (captured: number, opened: number) => Math.floor((opened - captured) / MINUTE) * MINUTE;

/** Midnights between two moments on the farm's calendar: 21:00 to 08:00 the next morning is one day. */
export const farmDays = (from: number, to: number) => Math.floor((to + SEOUL) / DAY) - Math.floor((from + SEOUL) / DAY);

export type ShiftOptions = {
  /** Date-only values move by this many whole days. */ days?: number;
  /** What had already happened before `before` moves by its own amount, so one alert has one start in every answer. */
  past?: { before: number; deltaMs: number };
};

/** Every time in a JSON text moved by `deltaMs`, those told inside a sentence too. */
export function shiftTimes(text: string, deltaMs: number, { days = 0, past }: ShiftOptions = {}): string {
  const by = (t: number) => (past && t < past.before ? past.deltaMs : deltaMs);
  let out = text;
  if (deltaMs || past?.deltaMs) {
    out = out.replace(ISO_TIME, (whole, iso: string) => {
      const t = Date.parse(iso);
      return Number.isFinite(t) ? `"${new Date(t + by(t)).toISOString()}"` : whole;
    }).replace(TOLD_TIME, (whole, day: string, gap: string, clock: string, seconds: string | undefined, zone: string | undefined) => {
      const t = Date.parse(`${day}T${clock}${seconds ?? ":00"}${zone ?? "Z"}`);
      if (!Number.isFinite(t)) return whole;
      // Written back in the clock it was told in.
      const offset = zone && zone !== "Z" ? Number(`${zone[0]}1`) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4))) * 60_000 : 0;
      const told = new Date(t + by(t) + offset).toISOString();
      return `${told.slice(0, 10)}${gap}${told.slice(11, seconds ? 19 : 16)}${zone ?? ""}`;
    });
  }
  if (days) {
    out = out.replace(ISO_DATE, (whole, planted: string | undefined, day: string) => {
      const t = Date.parse(`${day}T00:00:00Z`);
      if (!Number.isFinite(t)) return whole;
      // Only the days that have gone by in full, so nothing is harvested the day before it was planted.
      const n = planted ? Math.floor(by(t) / DAY) : days;
      return `${planted ?? ""}"${new Date(t + n * DAY).toISOString().slice(0, 10)}"`;
    });
  }
  return out;
}

/** The frame of a looping recorded sequence that is current `elapsedMs` after the page opened. */
export function seriesIndex(elapsedMs: number, intervalMs: number, count: number): number {
  if (count <= 0) return -1;
  return Math.floor(Math.max(0, elapsedMs) / Math.max(1, intervalMs)) % count;
}

type Point = { timestamp: string; value: number | null };
type Series = { sensor: string; zone_id?: string | null; points: Point[] };
export type Telemetry = { start_at: string; end_at: string; series: Series[] };

/** The moments a recorded line still lacks: every step after its last whole one, then now. Its own last point is left out, being the "now" of the recording. */
export function missingTimes(points: readonly Point[], now: number): number[] {
  const times = points.map((p) => Date.parse(p.timestamp));
  if (times.length < 3) return [];
  const last = times[times.length - 2], step = Math.max(MINUTE, last - times[times.length - 3]), out: number[] = [];
  for (let t = last + step; t < now - step / 10; t += step) out.push(t);
  return [...out, now];
}

/** A recorded line read on to now, with what the page showed at each of those moments. What was drawn before keeps its time. */
export function carryOn(data: Telemetry, now: number, shown: (at: number, zone: string | null, sensor: string) => number | null): Telemetry {
  const from = now - (Date.parse(data.end_at) - Date.parse(data.start_at));
  return {
    ...data, start_at: new Date(from).toISOString(), end_at: new Date(now).toISOString(),
    series: data.series.map((s) => {
      const more = missingTimes(s.points, now);
      if (!more.length) return s;
      const added = more.flatMap((t) => { const value = shown(t, s.zone_id ?? null, s.sensor); return value === null ? [] : [{ timestamp: new Date(t).toISOString(), value }]; });
      return { ...s, points: [...s.points.slice(0, -1), ...added].filter((p) => Date.parse(p.timestamp) >= from) };
    }),
  };
}

type Turn = { id: string; client_turn_id?: string; created_at: string; response?: { response_id?: string | null } & Record<string, unknown> } & Record<string, unknown>;
/** A question asked in this browser: the recorded turn that answers it, and when. */
export type Asked = { turn: string; at: number };

/** Older than this at the time of asking, a moment told in an answer is a record of the farm, not a reading of then. */
export const ANSWER_READS_MS = 2 * MINUTE;
const turnId = (t: Turn) => String(t.client_turn_id ?? t.id);

/** An id as the recording knows it: a question asked again gets a number behind it. */
export const recordedId = (id: string) => id.replace(/#\d+$/, "");

/** The conversation as this browser had it: what was there from the start, then each question in the order and at the time it was asked. One asked again is a turn of its own. */
export function conversation(turns: readonly Turn[], base: readonly string[], asked: readonly Asked[], shiftMs: number): Turn[] {
  const moved = (t: Turn, by: number, past?: ShiftOptions["past"]) => JSON.parse(shiftTimes(JSON.stringify(t), by, { past })) as Turn;
  const byId = new Map(turns.map((t) => [turnId(t), t])), count = new Map(base.map((id) => [id, 1]));
  return [
    ...turns.filter((t) => base.includes(turnId(t))).map((t) => moved(t, shiftMs)),
    ...asked.flatMap(({ turn, at }) => {
      const recorded = byId.get(turn);
      if (!recorded) return [];
      const n = (count.get(turn) ?? 0) + 1, then = Date.parse(recorded.created_at);
      count.set(turn, n);
      const t = moved(recorded, at - then, { before: then - ANSWER_READS_MS, deltaMs: shiftMs });
      if (n === 1) return [t];
      const id = `${turnId(t)}#${n}`, response = t.response?.response_id ? { ...t.response, response_id: `${t.response.response_id}#${n}` } : t.response;
      return [{ ...t, id, client_turn_id: id, response }];
    }),
  ];
}

type Guide = { planted_on?: string | null; passages?: { periods?: { months_min?: number | null; months_max?: number | null; from?: string | null; to?: string | null }[] }[] };
/** The same day some months on, or the last of a shorter month. */
function monthsAfter(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number), last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
/** A guide's periods are months counted from the planting day; once that day has moved they are counted again, since months differ in length. */
export function countPeriods<T extends Guide>(guide: T): T {
  const planted = guide.planted_on;
  if (!planted || !guide.passages) return guide;
  const day = (months: number | null | undefined) => (typeof months === "number" ? monthsAfter(planted, months) : null);
  return { ...guide, passages: guide.passages.map((p) => ({ ...p, periods: p.periods?.map((x) => ({ ...x, from: day(x.months_min), to: day(x.months_max) })) })) };
}

/** One irrigation runs for two minutes and stops by itself, as the farm's simulator has it. */
const IRRIGATION_MS = 2 * MINUTE;
/** What a change made in the browser still holds the machine at. */
export const heldValue = (c: { target?: unknown; value?: unknown; created_at: string }, now: number): unknown =>
  c.target === "irrigation_pump" && c.value === true && now - Date.parse(c.created_at) >= IRRIGATION_MS ? false : c.value;

/** How the farm's records name a change: by the number of the request that asked for it. */
export const changeMark = (requestId: string) => `control-${requestId}`;

/** Something asked for until it has come: a failure is not kept, so the next one who needs it asks again. */
export function kept<T>(ask: () => Promise<T>): () => Promise<T> {
  let job: Promise<T> | null = null;
  return () => (job ??= ask().catch((e: unknown) => { job = null; throw e; }));
}

/** A question as typed or as a suggestion sends it, for matching: spaces and end punctuation do not count. */
export function normalizeQuestion(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim().replace(/[?.!。？]+$/, "").toLowerCase();
}

/** Fields of a request body that change on every request (ids, idempotency) and are not part of what was asked. */
const VOLATILE = new Set(["request_id", "client_request_id", "client_turn_id", "idempotency_key", "requested_at"]);

/** A body's stable form: keys sorted, volatile fields dropped, questions normalized. */
export function stableBody(body: unknown): string {
  const walk = (value: unknown, key = ""): unknown => {
    if (Array.isArray(value)) return value.map((v) => walk(v));
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .filter(([k]) => !VOLATILE.has(k))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, walk(v, k)]),
      );
    }
    if (typeof value === "string" && (key === "question" || key === "query")) return normalizeQuestion(value);
    return value;
  };
  return JSON.stringify(walk(body ?? null));
}

/** The recorded write that answers this one: the same path and the same stable body. */
export function findPost(posts: ReplayPost[], method: string, path: string, body: unknown): ReplayPost | null {
  const wanted = stableBody(body);
  return posts.find((p) => p.method === method && p.path === path && stableBody(p.body) === wanted) ?? null;
}
