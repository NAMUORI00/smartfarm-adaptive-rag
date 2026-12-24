import type { Approval } from "../../types";
import { L, term } from "../i18n.ts";
import { deviceShortLabel } from "../stage-cues.ts";
import { stamp } from "../time-format.ts";

/**
 * The words the log, the alert desk and the case card share: what a machine
 * was asked to do, how that ended, how long something lasted, and which day a
 * row belongs to. One place, so one event reads the same on every screen.
 */

const RECALIBRATION = "air_temperature_sensor_reset";

/** A requested value as a number or a switch, whether it came raw (15, true, "on") or already worded ("냉각 켜기"). */
export function plainValue(raw: string | number | boolean | null | undefined): number | boolean | null {
  if (typeof raw === "number" || typeof raw === "boolean") return raw;
  const t = (raw ?? "").trim().toLowerCase();
  if (/^(on|true|running)$|(켜기|시작)$/.test(t)) return true;
  if (/^(off|false|stopped)$|(끄기|멈춤)$/.test(t)) return false;
  const n = Number.parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

/** "가동", "정지", "15% 열림", "10% 펼침", "95% 가동": the state a change asks for. */
export function stateWord(target: string | null | undefined, value: string | number | boolean | null | undefined): string {
  if (target === RECALIBRATION) return L("재보정", "recalibration");
  const v = plainValue(value);
  if (v === null) return typeof value === "string" && value.trim() ? term(value) : "-";
  const percent = typeof v === "number" ? Math.round(v) : null;
  if (target === "roof_vent" || target === "side_vent") return percent !== null ? L(`${percent}% 열림`, `${percent}% open`) : v ? L("열림", "open") : L("닫힘", "closed");
  if (target === "shade_curtain") return percent !== null ? L(`${percent}% 펼침`, `${percent}% extended`) : v ? L("펼침", "extended") : L("걷힘", "drawn back");
  if (!v) return L("정지", "stopped");
  return percent !== null ? L(`${percent}% 가동`, `running at ${percent}%`) : L("가동", "running");
}

/** How the farm's data stand. Before the first reply nothing has failed yet, so nothing is called lost. */
export const linkWord = (connected: boolean, connecting: boolean): string =>
  connected ? L("정상 수신", "Receiving") : connecting ? L("연결 중", "Connecting") : L("수신 끊김", "Disconnected");

/** The machine's name without the old wording an approval still carries ("A동 2구역 · 순환팬"). */
export const machineName = (target: string | null | undefined, sent = "") => deviceShortLabel(target, sent.split("·").pop()!.trim());

/** "냉각기 가동", "측창 15% 열림", "온도 센서 재보정". */
export const changeText = (target: string | null | undefined, value: string | number | boolean | null | undefined, sent = "") => `${machineName(target, sent)} ${stateWord(target, value)}`;

/** The end of an English name, standing on its own: "outside the possible range" opens a line with a capital. */
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The value an approval asked for, unworded when the reply kept it. */
export const askedValue = (p: Pick<Approval, "requestedValue" | "verification">) => p.verification?.requestedValue ?? p.requestedValue;

export type Tone = "ok" | "attention" | "danger" | "info" | "plain";

/**
 * How a change ended, in a few words. That the machine took the value and that
 * the room came back into range are two different endings: only the second is
 * green, and a change that is still being watched is not said to be done.
 */
export function changeResult(p: Pick<Approval, "status" | "executionStatus" | "verification">): { word: string; tone: Tone } {
  if (p.status === "rejected") return { word: L("거절", "Rejected"), tone: "plain" };
  if (p.status === "failed" || p.executionStatus === "failed") return { word: L("실패", "Failed"), tone: "attention" };
  if (p.status === "waiting") return { word: L("허용 대기", "Awaiting approval"), tone: "info" };
  switch (p.verification?.outcome) {
    case "device_applied": return { word: L("적용 확인", "Applied"), tone: "plain" };
    case "device_pending": return { word: L("응답 대기", "Awaiting reply"), tone: "info" };
    case "recovery_pending": return { word: L("회복 지켜보는 중", "Watching recovery"), tone: "info" };
    case "resolved": return { word: L("회복 확인", "Recovered"), tone: "ok" };
    case "unrecovered": return { word: L("회복 안 됨", "Not recovered"), tone: "attention" };
    case "mismatch": return { word: L("값 다름", "Differs"), tone: "attention" };
    case "unavailable": return { word: L("판단할 기록 부족", "Not enough record"), tone: "attention" };
    default: return { word: L("실행", "Sent"), tone: "info" };
  }
}

/** True for a change the farm's alert rule or the advisor drafted; a person still allowed it. */
export const draftedByAi = (p: Pick<Approval, "origin" | "advisorRunId">) => p.origin === "verified_telemetry_rule" || !!p.advisorRunId;

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

/** "4분", "3시간 5분", "11일 10시간": two units at most, to the nearest of the smaller one, since the times it runs between are printed beside it. */
export function lasted(ms: number): string {
  if (!(ms >= MINUTE)) return L("1분 미만", "under a minute");
  const step = ms >= DAY ? HOUR : MINUTE, t = Math.round(ms / step) * step;
  const d = Math.floor(t / DAY), h = Math.floor((t % DAY) / HOUR), m = Math.floor((t % HOUR) / MINUTE);
  const days = d && L(`${d}일`, `${d} ${d === 1 ? "day" : "days"}`), hours = h && L(`${h}시간`, `${h} h`), minutes = m && L(`${m}분`, `${m} min`);
  return (d ? [days, hours] : [hours, minutes]).filter(Boolean).join(" ");
}

/** The farm's calendar day of a moment: "2026.12.22". Empty when the moment cannot be read. */
export const dayKey = (at: string | null | undefined) => { const s = stamp(at); return s === "-" ? "" : s.slice(0, 10); };

const WEEK = [["일", "Sun"], ["월", "Mon"], ["화", "Tue"], ["수", "Wed"], ["목", "Thu"], ["금", "Fri"], ["토", "Sat"]] as const;

/** A day head: "12.22 화", with its year when it is not this year's, and "오늘" or "어제" beside it. */
export function dayHead(key: string, now: Date = new Date()): { text: string; near: string | null } {
  const [y, m, d] = key.split(".").map(Number);
  const weekday = WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const today = dayKey(now.toISOString()), before = dayKey(new Date(now.valueOf() - DAY).toISOString());
  const date = key.slice(0, 4) === today.slice(0, 4) ? key.slice(5) : key;
  return { text: weekday ? `${date} ${L(weekday[0], weekday[1])}` : date, near: key === today ? L("오늘", "Today") : key === before ? L("어제", "Yesterday") : null };
}
