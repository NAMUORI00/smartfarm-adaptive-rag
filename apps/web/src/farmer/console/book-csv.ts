import { L } from "../i18n.ts";
import { stamp } from "../time-format.ts";

/** The files a list hands over: one field, a whole text, a name, and the hand-over, so every screen saves the same way. */

type Cell = string | number | null | undefined;

/** One field: quoted when it must be, and never read as a formula by a spreadsheet. What only looks like the start of one, a number with its sign or a lone dash, stays as it is. */
function field(value: Cell): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && text !== "-" && !Number.isFinite(Number(text)) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
export const csvText = (rows: readonly (readonly Cell[])[]) => rows.map((cells) => cells.map(field).join(",")).join("\r\n") + "\r\n";

/** "2026-12-22 08:16": a moment in farm time, written as a spreadsheet reads a date. */
export const fileStamp = (at: string | number): string => stamp(new Date(at).toISOString()).replaceAll(".", "-");

/** "기록_설비_B구역_2026-12-22.csv": what the file holds, then its day in farm time. */
export const fileName = (parts: readonly (string | null | undefined | false)[], at = new Date().toISOString()) =>
  `${[...parts.filter(Boolean), fileStamp(at).slice(0, 10)].join("_").replace(/[\\/:*?"<>|\s]+/g, "-")}.csv`;

/** "기록_2026-12-22_일부.csv": a file made while part of it had not been received says so by its name, which goes where the file goes. */
export const partName = (name: string) => name.replace(/\.csv$/, `_${L("일부", "partial")}.csv`);

/** Hands a text to the browser as a file. The mark at its start makes a spreadsheet read Korean as Korean. */
export function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
