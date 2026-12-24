import type { SensorTrendSample } from "../../sensor-trends";
import type { Approval } from "../../types";
import { L } from "../i18n.ts";
import { shortStamp } from "../time-format.ts";
import { changedAt, earlier, reached, stretchOf } from "./change-effect.ts";
import { around } from "./log-detail.ts";
import { askedValue, changeResult, stateWord } from "./log-words.ts";

/** A reading the machine moves, with its record. */
export type PastReading = { name: string; unit: string; digits: number; samples: readonly SensorTrendSample[]; /** Since when its sensor is in doubt: nothing after that is told as a reading. */ doubtSince: string | null };

/**
 * A machine's last change, told to whoever is about to make the next one: when
 * and to what, how it ended, and the first of its readings on record on either
 * side of it. What a change that never reached the machine moved is not asked.
 */
export function pastChange(a: Approval, approvals: readonly Approval[], readings: readonly PastReading[]): { text: string; note?: string } {
  const at = changedAt(a), ended = changeResult(a).word;
  const text = `${at ? `${shortStamp(at)} ` : ""}${stateWord(a.target, askedValue(a))}, ${L(ended, ended.toLowerCase())}`;
  if (!at || !reached(a) || !readings.length) return { text };
  const { from, until } = stretchOf(a, approvals);
  for (const r of readings) {
    const seen = around(r.samples, at, earlier(r.doubtSince, until), from);
    const say = (s: SensorTrendSample) => `${s.value.toFixed(r.digits)}${r.unit}`;
    const parts = [seen?.before && L(`직전 ${say(seen.before)}`, `${say(seen.before)} before`), seen?.after && L(`뒤 ${say(seen.after)} (${shortStamp(seen.after.time)})`, `${say(seen.after)} after (${shortStamp(seen.after.time)})`)].filter(Boolean);
    if (parts.length) return { text, note: `${r.name} ${parts.join(", ")}` };
  }
  return { text, note: L("이때의 측정값은 남아 있지 않습니다.", "No readings are kept from this time.") };
}
