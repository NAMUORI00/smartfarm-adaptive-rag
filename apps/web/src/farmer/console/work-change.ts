import type { Approval } from "../../types";
import { L, backendText, getLang, josa, term } from "../i18n.ts";
import { shortAlertTitle } from "../todo-engine.ts";
import { stateWord } from "./log-words.ts";
import { busyText, replyKind } from "./work-reply.ts";

/**
 * One machine's change, as the work panel tells it: what is different since the
 * review was opened, how far the last change got, and which values can be asked for.
 */

/** A change asked for within this time still shows where it stands. */
export const RECENT_CHANGE_MS = 30 * 60 * 1000;

const modeWord = (mode: unknown) =>
  mode === "manual" ? L("수동", "manual") : mode === "scheduled" ? L("예약", "scheduled") : mode === "assisted" ? L("예약, AI 보조", "scheduled, AI assisted") : mode === "off" ? L("정지", "off") : L("보고 없음", "not reported");

/**
 * What is different now from when a review was opened, one line for each part of
 * the machine's revision (workspace-state.ts, deviceRevision). Empty when nothing is.
 */
export function changedSince(then: string, now: string, target: string | null | undefined): string[] {
  if (then === now) return [];
  const read = (text: string): unknown[] | null => { try { const p: unknown = JSON.parse(text); return Array.isArray(p) && p.length === 9 ? p : null; } catch { return null; } };
  const a = read(then), b = read(now);
  const general = L("장치나 경보 상태가 바뀜", "The device or alert status changed");
  if (!a || !b) return [general];
  const differs = (i: number) => JSON.stringify(a[i] ?? null) !== JSON.stringify(b[i] ?? null);
  const word = (v: unknown) => (typeof v === "number" || typeof v === "boolean" ? stateWord(target, v) : L("보고 없음", "no report"));
  const moved = (name: [string, string], from: string, to: string) => L(`${name[0]} ${from}에서 ${to}${josa(to, "으로", "로")} 바뀜`, `${name[1]} went from ${from} to ${to}`);
  const out: string[] = [];
  if (differs(3)) out.push(target === "air_temperature_sensor_reset" ? L("센서 보고가 바뀜", "The sensor's report changed") : moved(["지금 상태가", "It"], word(a[3]), word(b[3])));
  else if (differs(4)) out.push(moved(["요청한 값이", "The requested value"], word(a[4]), word(b[4])));
  if (differs(5)) out.push(moved(["운전이", "The mode"], modeWord(a[5]), modeWord(b[5])));
  if (differs(6)) out.push(b[6] === "fault" ? L("설비가 고장을 보고함", "The device reports a fault") : b[6] === "offline" ? L("설비 응답이 없어짐", "The device stopped responding") : b[6] === "degraded" ? L("설비가 성능 저하를 보고함", "The device reports that it runs degraded") : L("설비가 다시 정상으로 응답함", "The device responds normally again"));
  if (differs(7)) out.push(b[7] ? L("설비 조절이 다시 열림", "Adjustment is allowed again") : L("설비 조절이 막힘", "Adjustment is no longer allowed"));
  const ids = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const raised = ids(b[8]).filter((id) => !ids(a[8]).includes(id)).length, cleared = ids(a[8]).filter((id) => !ids(b[8]).includes(id)).length;
  if (raised) out.push(L(`새 경보 ${raised}건`, `${raised} new alert${raised === 1 ? "" : "s"}`));
  if (cleared) out.push(L(`풀린 경보 ${cleared}건`, `${cleared} alert${cleared === 1 ? "" : "s"} cleared`));
  return out.length ? out : [general];
}

/**
 * How many of the five steps the machine's last change has behind it; 0 when
 * nothing recent is on its way. That the machine took the value (4) and that
 * the readings came back (5) are two different things.
 */
export function changeStep(recent: Pick<Approval, "createdAtIso" | "executionStatus" | "verification" | "status"> | null, now = Date.now()): number {
  if (!recent?.createdAtIso || !(now - Date.parse(recent.createdAtIso) < RECENT_CHANGE_MS)) return 0;
  if (recent.status === "failed" || recent.status === "rejected" || recent.executionStatus === "failed") return 0;
  const outcome = recent.verification?.outcome ?? (recent.executionStatus === "applied_to_simulator" ? "device_applied" : null);
  return outcome === "device_pending" ? 3 : outcome === "device_applied" || outcome === "recovery_pending" || outcome === "unrecovered" ? 4 : outcome === "resolved" ? 5 : 0;
}

/** The next value up or down that can be asked for. A machine may stand between two of them (12% in steps of 5): from there it is the nearest one in that direction. */
export function nextStep(value: number, direction: 1 | -1, min: number, max: number, step: number): number {
  const at = (value - min) / step, near = Math.round(at);
  const from = Math.abs(at - near) < 1e-6 ? near + direction : direction > 0 ? Math.ceil(at) : Math.floor(at);
  return Math.max(min, Math.min(max, min + from * step));
}

/** The reason the farm keeps when nobody wrote one. It is stored as this, and said in the words of the screens. */
export const NO_REASON = "운영자가 선택한 설비 조절";
/** The one sentence the farm's alert rule writes under what it proposes. */
const FOR_ALERT = /경보 '(.+)'에 대응하는 장치 조정안/;
export function reasonText(rationale: string): string {
  if (rationale === NO_REASON) return L("작업자가 고른 설비 조절", "Change chosen by the operator");
  const alert = rationale.match(FOR_ALERT)?.[1];
  if (alert) return L(`'${shortAlertTitle(alert)}' 경보에 대한 AI 조정안`, `AI proposal for the alert "${term(shortAlertTitle(alert))}"`);
  return backendText(rationale);
}

/**
 * Why the device did not take a change. The reason kept with it is written for
 * whoever runs the servers (addresses, status codes), so only what a grower can
 * act on is taken from it.
 */
export function notApplied(reason: string | null | undefined): string {
  const text = reason ?? "";
  if (/conflict|does not match|no longer/i.test(text)) return L("그사이 장치나 경보 상태가 달라져 적용하지 않았습니다.", "The device or alert status had changed, so it was not applied.");
  if (/request failed|timed? ?out|unavailable|unreachable|connection/i.test(text)) return L("장치의 응답을 받지 못했습니다.", "No reply came from the device.");
  return getLang() === "ko" && /[가-힣]/.test(text) ? text : L("장치가 변경을 적용하지 못했습니다.", "The device did not apply the change.");
}

/** What a recorded change has to say beyond its one-word ending; empty when that word says it all. The checker words its findings in Korean only. */
export function changeNote(a: Pick<Approval, "status" | "executionStatus" | "verification" | "failureReason" | "target">): string {
  if (a.status === "failed" || a.executionStatus === "failed") return notApplied(a.failureReason);
  const said = (en: string, ko: string) => L(a.verification?.detail || ko, en);
  switch (a.verification?.outcome) {
    case "resolved": return a.target === "air_temperature_sensor_reset" ? said("The recalibration was applied and the sensor alert cleared.", "재보정을 적용했고 센서 경보가 풀렸습니다.") : said("The device applied it and the alert cleared.", "장치에 적용됐고 경보가 풀렸습니다.");
    case "recovery_pending": return said("The device applied it. The reading is being watched for recovery.", "장치에 적용됐습니다. 값이 돌아오는지 지켜보고 있습니다.");
    case "unrecovered": return said("The device applied it, but the reading did not recover.", "장치에 적용됐지만 값이 돌아오지 않았습니다.");
    case "device_pending": return said("Waiting for the device to reply.", "장치의 응답을 기다리고 있습니다.");
    case "mismatch": return said("The device reports a value other than the one asked for.", "장치가 보고한 값이 요청한 값과 다릅니다.");
    case "unavailable": return said("There is not enough record to judge the result.", "결과를 판단할 기록이 부족합니다.");
    default: return "";
  }
}

/** In a replay a change is made on this page alone; said before it is allowed and with its result (replaying.ts). */
export const demoLine = () => L("공개 데모라 실제 설비에는 보내지 않습니다.", "This is a public demo; nothing is sent to a real device.");

/** What is said when a change has its answer, whether it came at once or was found in the records later. */
export function changeSaid(a: Pick<Approval, "status" | "executionStatus" | "verification" | "failureReason" | "target">, demo = false): string {
  if (a.status === "rejected") return L("이 요청은 실행하지 않은 것으로 기록되어 있습니다.", "The records say this request was not carried out.");
  if (a.status === "failed" || a.executionStatus === "failed") return notApplied(a.failureReason);
  if (a.executionStatus !== "applied_to_simulator") return L("장치 반영 여부를 확인해야 합니다.", "Check whether the device applied the change.");
  if (demo) return `${L("화면의 값을 바꿨습니다.", "Changed on this screen.")} ${demoLine()}`;
  switch (a.verification?.outcome) {
    case "resolved": return L("장치 반영과 환경 회복을 확인했습니다.", "Device change and environment recovery confirmed.");
    case "device_pending": case "mismatch": case "unavailable": return changeNote(a);
    case "recovery_pending": return L("장치가 응답했습니다. 값이 돌아오는지 지켜봅니다.", "The device replied. Watching whether the readings recover.");
    default: return L("장치가 응답했습니다.", "The device replied.");
  }
}

/** A change made by hand answers no alert, so nothing after the machine's reply is waited for. */
export const endsAtReply = (outcome: string | null | undefined) => outcome === "device_applied";

/**
 * Why a change was not carried out, or why its result is not known, in the
 * reader's language: the layer below words its errors in Korean only.
 */
export function changeFailure(e: unknown): string {
  const status = (e as { status?: number } | null)?.status ?? 0, text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/already has the requested state|이미 선택한 상태/i.test(text)) return L("이미 그 상태라 새 명령은 만들지 않았습니다.", "It is already in that state, so no new command was made.");
  if (status === 409) return L("그사이 장치나 경보 상태가 달라졌습니다. 지금 상태에서 다시 고르세요.", "The device or alert status changed meanwhile. Choose again from the state it is in now.");
  if (status === 403) return L("지금은 이 변경을 허용하는 권한이나 운영 조건이 아닙니다.", "This change is not permitted under the present rights or operating conditions.");
  if (replyKind(e) === "busy") return busyText();
  if (replyKind(e) === "unknown") return L("응답을 받지 못해 장치가 바뀌었는지 아직 모릅니다. '결과 다시 확인'은 처리 기록만 찾아보며, 다시 보내지는 않습니다.", "No reply was received, so it is not known whether the device changed. 'Check the result again' only looks in the records; nothing is sent again.");
  return getLang() === "ko" && /[가-힣]/.test(text) ? text : L("요청을 처리하지 못했습니다.", "The request could not be carried out.");
}
