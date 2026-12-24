import { L } from "../i18n.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Which day it is on the farm (Asia/Seoul keeps no summer time). */
const farmDay = (at: number) => Math.floor((at + 9 * HOUR) / DAY);

/** Midnights on the farm between two moments: what was done at 23:45 was done yesterday at 00:03. */
export const daysBetween = (from: number, to: number): number => Math.max(0, farmDay(to) - farmDay(from));

/** "11일째": counted by the calendar everywhere, so of two things begun on one day neither reads older than the other. */
export const dayText = (days: number): string => L(`${days}일째`, `${days} ${days === 1 ? "day" : "days"}`);

/** How long something has stood: days once a whole day is over, hours and minutes before that. */
export function stoodText(from: number, to: number): string {
  const ms = Math.max(0, to - from), hours = Math.floor(ms / HOUR), minutes = Math.floor(ms / MINUTE);
  if (ms >= DAY) return dayText(daysBetween(from, to));
  if (hours >= 1) return L(`${hours}시간째`, `${hours} ${hours === 1 ? "hour" : "hours"}`);
  return minutes >= 1 ? L(`${minutes}분째`, `${minutes} min`) : L("방금", "just now");
}
