import type { Approval, RuntimeState } from "../../types";
import { L } from "../i18n.ts";
import type { PendingControl } from "../pending-controls";

/**
 * What became of a change whose answer never came. It is looked up in the
 * farm's own records, where a change is kept under the number it was sent
 * with; nothing is sent to find out. When the records do not have it, the
 * question is put again, and only a person's "변경 허용" sends it.
 */

/** The farm keeps the number of a request behind this word. */
const RECORDED_AS = "control-";
/** The API gives up on its own servers within this; until then a request it took may still turn up in the records. */
export const STILL_AT_WORK_MS = 30_000;
/** A request can cross the first lookup on its way: the second one is not made sooner than this after it was sent. */
const CROSSED_MS = 1_500;

export type Lookup =
  /** It is on record, and how it ended is known. */ | { kind: "ended"; record: Approval }
  /** It is on record, and no machine has answered it. */ | { kind: "open"; record: Approval }
  /** It never arrived. */ | { kind: "absent" }
  /** Not on record, or not ended, but too soon to say that it will not be. */ | { kind: "early" }
  /** The records did not come. */ | { kind: "unread" };

export const recordOf = (records: readonly Approval[], key: string) => records.find((a) => a.correlationId === RECORDED_AS + key) ?? null;
const ended = (a: Approval) => a.status === "rejected" || a.status === "failed" || a.executionStatus !== "not_executed";
/** The record of a request that has come to its end, or null while the list does not tell one. */
export const endOf = (records: readonly Approval[], key: string) => { const a = recordOf(records, key); return a && ended(a) ? a : null; };

/** Of the changes without an answer, those whose end the farm's list already tells: the lost answer is not needed any more, and nobody has to look for it. */
export async function settled<P extends Pick<PendingControl, "requestId">>(waiting: readonly P[], records: readonly Approval[], keyOf: (requestId: string) => Promise<string>): Promise<{ asked: P; record: Approval }[]> {
  const found = await Promise.all(waiting.map(async (asked) => ({ asked, record: endOf(records, await keyOf(asked.requestId)) })));
  return found.filter((f): f is { asked: P; record: Approval } => !!f.record);
}

/**
 * Of the ends found, those to close and those to say. The change whose box is
 * open goes first and alone; another question keeps its box, and the others wait
 * until it is closed. One whose end was said is closed without a second word.
 */
export function endsToTell<F extends { asked: { requestId: string } }>(found: readonly F[], boxed: string | null, told: ReadonlySet<string>): { close: F[]; say: F[] } {
  const close = boxed === null ? [...found] : found.filter((f) => f.asked.requestId === boxed);
  return { close, say: close.filter((f) => !told.has(f.asked.requestId)) };
}

/** `key` is the number as it was sent (control-request-key.ts); `read` gives the farm's list of changes. */
export async function lookUp(
  p: Pick<PendingControl, "sentAt" | "dropped">, key: string,
  read: () => Promise<{ state: RuntimeState; data: Approval[] }>,
  pause: (ms: number) => Promise<unknown> = (ms) => new Promise((done) => setTimeout(done, ms)), now: () => number = Date.now,
): Promise<Lookup> {
  // Reads of one list are shared (api.ts), so the first may have left before the request did. "Not there" is said by the second.
  for (let first = true; ; first = false) {
    const list = await read();
    if (list.state !== "connected") return { kind: "unread" };
    const over = endOf(list.data, key), record = over ?? recordOf(list.data, key);
    if (over) return { kind: "ended", record: over };
    if (!first) return !p.dropped && p.sentAt && now() - p.sentAt < STILL_AT_WORK_MS ? { kind: "early" } : record ? { kind: "open", record } : { kind: "absent" };
    await pause(Math.max(0, (p.sentAt ?? 0) + CROSSED_MS - now()));
  }
}

/**
 * A sending was turned down, and one with the same number had gone before it
 * without an answer. The "no" is about this sending alone: while the earlier
 * one is not known to have ended or never to have arrived, it is still waited for.
 */
export function refusedAgain(kind: Lookup["kind"] | undefined): string | null {
  const no = L("이번 요청은 받아들여지지 않았습니다.", "This request was not accepted.");
  if (kind === "open") return `${no} ${L("앞의 요청은 기록에 있지만 장치가 답하지 않아 결과를 아직 모릅니다. 현장에서 설비 상태를 확인하세요.", "The earlier one is on record, but the device never answered it, so its result is still not known. Check the device on site.")}`;
  if (kind === "unread" || kind === "early") return `${no} ${L("처리 기록을 받지 못해 앞의 요청이 어떻게 됐는지는 아직 모릅니다. 잠시 뒤 다시 확인하세요.", "The records did not arrive, so what became of the earlier one is still not known. Check again shortly.")}`;
  return null;
}
/** Said when a person stops looking for a result that does not come. */
export const givenUpText = () => L("이 요청의 결과는 더 찾지 않습니다. 결과는 모르는 채로 남으니 현장에서 설비 상태를 확인하세요.", "This result is no longer looked for. It stays unknown, so check the device on site.");

/** What is said when a lookup did not end the matter. */
export function lookupText(kind: Exclude<Lookup["kind"], "ended">): string {
  switch (kind) {
    case "absent": return L("앞의 요청은 장치에 닿지 않았습니다. 바꾸려면 지금 상태를 보고 다시 허용하세요.", "The earlier request never reached the device. To make the change, look at how it stands now and allow it again.");
    case "open": return L("앞의 요청은 기록에 있지만 장치가 답하지 않았습니다. 다시 허용하면 같은 요청으로 이어지며 두 번 실행되지 않습니다.", "The earlier request is on record, but the device never answered it. Allowing it again goes on with the same request; it cannot run twice.");
    case "early": return L("아직 알 수 없습니다. 서버가 처리하는 중일 수 있으니 30초쯤 뒤에 다시 확인하세요. 다시 보내지는 않았습니다.", "It is still not known. The server may be working on it; check again in about 30 seconds. Nothing was sent again.");
    case "unread": return L("처리 기록을 받지 못해 아직 알 수 없습니다. 다시 보내지는 않았습니다. 잠시 뒤 다시 확인하세요.", "The records did not arrive, so it is still not known. Nothing was sent again. Check again shortly.");
  }
}
