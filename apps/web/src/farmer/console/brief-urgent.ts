import { L } from "../i18n.ts";
import type { Incident } from "./incidents";

/**
 * Which urgent alerts still have to be told. Each open one that nobody has
 * seen is told once in every way there is: a notice on the screen, a line for
 * a screen reader, a notification of the device. Told goes by the occurrence,
 * so the same alert opening again is told again, and one that merely stands,
 * or that a second rule joins, is not.
 */
export const calling = (all: readonly Incident[]) => all.filter((i) => i.open && i.severity === "critical" && !i.acknowledged);

/** The occurrences an incident goes by while it stands. */
export const occurrences = (i: Pick<Incident, "alerts">) => i.alerts.flatMap((r) => (r.open ? [r.occurrenceId] : []));

export const untold = <T extends Pick<Incident, "alerts">>(list: readonly T[], told: readonly string[]): T[] => list.filter((i) => !occurrences(i).some((id) => told.includes(id)));

/** The occurrences that joined something already in the list: it goes on under them when the first one clears. */
export const joinedTo = (ids: readonly string[], standing: readonly (readonly string[])[]): string[] => standing.flatMap((of) => (of.some((id) => ids.includes(id)) ? of.filter((id) => !ids.includes(id)) : []));

const KEEP = 200;
export const addTold = (told: readonly string[], more: readonly string[]): string[] => [...new Set([...told, ...more])].slice(-KEEP);

/** The list kept so far. An earlier version kept only the last one told, as it was. */
export function readTold(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const list: unknown = JSON.parse(stored);
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [stored];
  } catch { return [stored]; }
}

const NAMED = 3;
export const urgentTitle = (n: number) => (n === 1 ? L("긴급 경보", "Urgent alert") : L(`긴급 경보 ${n}건`, `${n} urgent alerts`));
/** Up to three by name; of more, two and how many are left. */
export function urgentNames(names: readonly string[]): string {
  const shown = names.length > NAMED ? names.slice(0, NAMED - 1) : names, left = names.length - shown.length;
  return shown.join(L(", ", "; ")) + (left ? L(` 외 ${left}건`, ` and ${left} more`) : "");
}
/** What a screen reader says: "새 긴급 경보: B구역 근권 온도 높음". */
export const urgentSaid = (names: readonly string[]) =>
  L(`새 ${urgentTitle(names.length)}: ${urgentNames(names)}`, `${names.length === 1 ? "New urgent alert" : `${names.length} new urgent alerts`}: ${urgentNames(names)}`);
