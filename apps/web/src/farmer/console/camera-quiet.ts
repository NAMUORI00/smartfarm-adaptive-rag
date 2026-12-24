import type { CameraFeed } from "../../video-api";
import type { BriefItem } from "../ai-brief";
import { feedTitle } from "../camera-feeds.ts";
import { L } from "../i18n.ts";
import { shortStamp } from "../time-format.ts";

/**
 * The cameras nobody can learn anything from now: no picture comes, or the AI
 * could not read the one that did. A silent camera raises no record, so without
 * this the briefing, the day's work, the bar and the handover would all take
 * its silence for "nothing seen".
 */
export type QuietCamera = { id: string; title: string; zoneId: string | null; bedId: string | null; why: "signal" | "reading"; /** When its last picture was taken. */ last: string | null; example: boolean };

type Feed = Pick<CameraFeed, "id" | "title" | "title_en" | "zone_id" | "bed_id" | "synthetic" | "state" | "latest">;

export const quietCameras = (feeds: readonly Feed[]): QuietCamera[] => feeds.flatMap((f): QuietCamera[] => {
  const why = f.state === "no_signal" ? "signal" as const : f.latest?.reading?.status === "failed" ? "reading" as const : null;
  return why ? [{ id: f.id, title: feedTitle(f), zoneId: f.zone_id, bedId: f.bed_id, why, last: f.latest?.recorded_at ?? null, example: f.synthetic }] : [];
});

const split = (quiet: readonly QuietCamera[]) => [quiet.filter((c) => c.why === "signal"), quiet.filter((c) => c.why === "reading")] as const;
const cameras = (n: number) => `${n} ${n === 1 ? "camera" : "cameras"}`;

/** "카메라 2대 신호 없음, 1대 판독 실패": how many are silent, and of what. One alone goes by its name. */
export function quietText(quiet: readonly QuietCamera[]): string {
  const [dark, unread] = split(quiet), one = quiet.length === 1 ? quiet[0] : null;
  if (one) return one.why === "signal" ? L(`${one.title} 카메라 신호 없음`, `${one.title} camera: no signal`) : L(`${one.title} 카메라 판독 실패`, `${one.title} camera: read failed`);
  if (!dark.length) return L(`카메라 ${unread.length}대 판독 실패`, `${cameras(unread.length)} could not be read`);
  return L(`카메라 ${dark.length}대 신호 없음`, `No signal from ${cameras(dark.length)}`) + (unread.length ? L(`, ${unread.length}대 판독 실패`, `, ${unread.length} could not be read`) : "");
}

const NAMED = 3;
const named = (list: readonly QuietCamera[], say: (c: QuietCamera) => string) => list.slice(0, NAMED).map(say).join(", ") + (list.length > NAMED ? L(` 외 ${list.length - NAMED}대`, ` and ${list.length - NAMED} more`) : "");

const lastShown = (dark: readonly QuietCamera[], alone: boolean, now: number) => {
  const at = (c: QuietCamera) => (c.last ? shortStamp(c.last, new Date(now)) : L("없음", "none"));
  return L("마지막 화면 ", "Last picture: ") + (alone ? at(dark[0]) : named(dark, (c) => `${c.title} ${at(c)}`));
};

/** The same in the handover's line: where the last picture of each stands. */
export const quietDetail = (quiet: readonly QuietCamera[], now = Date.now()): string => { const [dark] = split(quiet); return dark.length ? lastShown(dark, quiet.length === 1, now) : ""; };

/** Which they are, since when nothing has been seen there, and what to do about it. */
export function quietReason(quiet: readonly QuietCamera[], now = Date.now()): string {
  const [dark, unread] = split(quiet), alone = quiet.length === 1, whose = alone ? "" : `${named(unread, (c) => c.title)}: `;
  return [
    dark.length > 0 && `${lastShown(dark, alone, now)}. ${L("전원과 통신을 확인하세요.", "Check power and communication.")}`,
    unread.length > 0 && whose + L("AI가 최근 영상을 판독하지 못했습니다. 화면을 직접 보세요.", "The AI could not read the latest segment. Look at the picture yourself."),
  ].filter(Boolean).join(" ");
}

/** All of them as one job: they are looked into together, and a list of four would bury the rest of the day. */
export function quietItem(quiet: readonly QuietCamera[], now = Date.now()): BriefItem | null {
  if (!quiet.length) return null;
  const [dark] = split(quiet), one = quiet.length === 1 ? quiet[0] : null;
  return {
    id: "camera-quiet", tone: "attention", priority: dark.length ? 60 : 54, go: "camera", sources: ["camera"], ask: null, example: quiet.every((c) => c.example),
    anchor: one?.zoneId ? { kind: "camera", zoneId: one.zoneId, cameraId: one.id, bedId: one.bedId } : null,
    what: quietText(quiet), why: quietReason(quiet, now), todo: L("화면 보기", "View camera"),
    // One more camera going dark is not what was ticked before.
    stands: { of: quiet.map((c) => `${c.id}:${c.why}`), whole: true, since: dark.map((c) => c.last ?? "").sort().at(-1) || null },
  };
}
