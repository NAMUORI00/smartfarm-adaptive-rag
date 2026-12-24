/**
 * The farm's numbers and dates, written one way. Building an Intl formatter
 * costs far more than using it, and a screen writes hundreds of values at every
 * poll, so each one is built once and kept.
 */
const FARM_ZONE = "Asia/Seoul";
const numbers = new Map<number, Intl.NumberFormat>();

/** A number with a fixed count of decimals, so values of a kind line up: 18.0 beside 16.1. */
export function fixed(n: number, digits: number): string {
  let format = numbers.get(digits);
  if (!format) {
    format = new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numbers.set(digits, format);
  }
  return format.format(n);
}

const ONE_AT_MOST = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
/** A number with one decimal where it has one: 18, 16.1. */
export const oneAtMost = (n: number): string => ONE_AT_MOST.format(n);

const WHOLE = new Intl.NumberFormat("en-US");
/** A count: 1,204. */
export const count = (n: number): string => WHOLE.format(n);

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: FARM_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
/** The farm's calendar day at a moment: "2026-09-23". */
export const farmDay = (at: number | Date = Date.now()): string => DAY.format(at);

const MINUTE = new Intl.DateTimeFormat("en-CA", {
  timeZone: FARM_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
/** The parts of a moment in farm time, each already padded: { year: "2026", month: "09", day: "23", hour: "15", minute: "20" }. */
export function farmParts(at: number | Date): Record<"year" | "month" | "day" | "hour" | "minute", string> {
  const parts = { year: "", month: "", day: "", hour: "", minute: "" };
  for (const { type, value } of MINUTE.formatToParts(at)) if (type in parts) parts[type as keyof typeof parts] = value;
  return parts;
}

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: FARM_ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
/** Farm time to the second: "15:20:07". */
export const farmClock = (at: number | Date): string => CLOCK.format(at);
