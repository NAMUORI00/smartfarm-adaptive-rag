import type { Approval } from "../../types";
import type { SensorTrendSample } from "../../sensor-trends";
import { L } from "../i18n.ts";
import { relatedDeviceTargets } from "../sensor-links.ts";
import { csvText, fileStamp } from "./book-csv.ts";
import { plainMarks, plainText, planAnswer } from "./chat-answer.ts";
import type { LogKind, LogRow } from "./log-rows";

/** What stands beside an opened row: the machine's other changes, the readings around that moment, the start of an answer, and the file. */

type Change = Pick<Approval, "id" | "target" | "zoneId" | "status" | "executionStatus" | "createdAtIso">;
const asked = (p: Pick<Change, "createdAtIso">) => Date.parse(p.createdAtIso ?? "");

/** Every other change of the same machine, latest first. */
export const sameMachine = <T extends Change>(p: T, approvals: readonly T[]): T[] =>
  approvals.filter((a) => a.id !== p.id && a.target === p.target && a.zoneId === p.zoneId && Number.isFinite(asked(a))).sort((a, b) => asked(b) - asked(a));

/** The change that last ran on the same machine before this one. The value it asked for is the only "before" on record. */
export const changeBefore = <T extends Change>(p: T, approvals: readonly T[]): T | null =>
  sameMachine(p, approvals).find((a) => asked(a) < asked(p) && a.status === "approved" && a.executionStatus === "applied_to_simulator") ?? null;

const DRAWN = ["root_zone_temperature_c", "air_temperature_c", "relative_humidity_pct", "substrate_moisture_pct", "irrigation_flow_l_min", "ppfd_umol_m2_s"];
/** The readings a machine moves, most telling first; for the sensor itself, its own reading. */
export const readingsOf = (target: string): string[] => (target === "air_temperature_sensor_reset" ? ["air_temperature_c"] : DRAWN.filter((key) => (relatedDeviceTargets(key) as string[]).includes(target)));

export type Around = { t0: number; t1: number; points: SensorTrendSample[]; /** The last sample taken before the moment, and since `from`. */ before: SensorTrendSample | null; /** The last sample of the stretch, when it was taken after the moment. */ after: SensorTrendSample | null };

/**
 * A reading in the hour and a half on either side of a moment, or null when
 * the kept record does not cover that moment. `until` cuts the record where a
 * sensor came into doubt, so a bad value is never drawn as a reading, and
 * where the same machine was changed again, so the next change's work is never
 * shown as this one's. `from` does the same for the value before.
 */
export function around(samples: readonly SensorTrendSample[], moment: string, until: string | null = null, from: string | null = null, reach = 90 * 60_000): Around | null {
  const at = Date.parse(moment), end = until ? Date.parse(until) : Infinity;
  const kept = samples.filter((s) => Date.parse(s.time) < end);
  if (kept.length < 2 || !Number.isFinite(at)) return null;
  const first = Date.parse(kept[0].time), last = Date.parse(kept[kept.length - 1].time);
  // A change a few minutes newer than the last sample still has its "before".
  if (at < first || at > last + 30 * 60_000) return null;
  const t0 = Math.max(first, at - reach), t1 = Math.max(Math.min(last, at + reach), at);
  const points = kept.filter((s) => { const t = Date.parse(s.time); return t >= t0 && t <= t1; });
  if (points.length < 2) return null;
  const tail = points[points.length - 1];
  return { t0, t1, points, before: [...points].reverse().find((s) => Date.parse(s.time) <= at && (!from || Date.parse(s.time) >= Date.parse(from))) ?? null, after: Date.parse(tail.time) > at ? tail : null };
}

/** What an answer comes to, as the advisor shows it first: its conclusion without markup, cut at the end of a sentence. */
export function answerHead(content: string, max = 260): { title: string | null; text: string } {
  const lead = planAnswer(content).lead;
  const text = plainMarks(plainText(lead?.body ?? content)).split("\n").map((line) => line.trim().replace(/^[-*]\s+/, "").replace(/^\d+[.)]\s+/, "")).filter(Boolean).join(" ")
    // A footnote mark whose footnote stayed in the guide.
    .replace(/([.!?])\*(?=\s|$)/g, "$1");
  if (text.length <= max) return { title: lead?.title ?? null, text };
  const cut = text.slice(0, max), stop = cut.lastIndexOf(". ");
  return { title: lead?.title ?? null, text: stop > max * 0.4 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,.]$/, "")}…` };
}

/* ----------------------------------------------------------------- CSV */
/** The rows on screen as a file, in the order they are shown. A row that has only a day carries only the day. */
export function logCsv(rows: readonly LogRow[], kindWord: (k: LogKind) => string): string {
  const head = [L("시각", "Time"), L("종류", "Kind"), L("자리", "Place"), L("내용", "Event"), L("덧붙임", "Note"), L("결과", "Result"), L("누가", "By")];
  const when = (r: LogRow) => { const s = fileStamp(r.at); return r.dateOnly ? s.slice(0, 10) : s; };
  return csvText([head, ...rows.map((r) => [when(r), kindWord(r.kind), r.where, r.text, r.note, r.result, r.by])]);
}

/** The records of several alerts as one file: the head line is kept once. */
export function joinCsv(files: readonly string[]): string {
  const cut = files.map((f) => f.replace(/^\uFEFF/, "").replace(/\s+$/, "")).filter(Boolean).map((f) => f.split(/\r?\n/));
  if (!cut.length) return "";
  return [...cut[0], ...cut.slice(1).flatMap((lines) => (lines[0] === cut[0][0] ? lines.slice(1) : lines))].join("\r\n") + "\r\n";
}
