import { labelWidth } from "./plan-geometry.ts";

/** How wide a date of the schedule is drawn: semibold figures come out a little wider than the estimate for a plain word. */
export const dateRoom = (text: string): number => labelWidth(text, 13) * 1.05;

export type DatePlace = { text: string; x: number; anchor: "start" | "end" };
/**
 * Where a harvest's dates are written so that none is cut: after its window,
 * else before it on the lead line, clear of the bar; and when neither side
 * takes them whole, the same two places again without the year, which the
 * months over the chart still tell. The last resort stands on the bar.
 */
export function datePlace(when: string, { grown, from, end, width }: { /** Where the bar of days so far ends. */ grown: number; from: number; end: number; width: number }): DatePlace {
  const plain = when.replace(/\d{4}\./g, "");
  for (const text of plain === when ? [when] : [when, plain]) {
    const room = dateRoom(text);
    if (end + 9 + room <= width) return { text, x: end + 9, anchor: "start" };
    if (from - 14 - room >= Math.max(0, grown)) return { text, x: from - 8, anchor: "end" };
  }
  return { text: plain, x: Math.min(width, Math.max(from - 8, dateRoom(plain))), anchor: "end" };
}
