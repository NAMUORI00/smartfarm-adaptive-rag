/** One line of a day's list: what was ticked or put away, when, and in words, so it can still be named after it has left the briefing. */
export type DayMark = {
  id: string; /** Null for one kept before times were. */ at: string | null; text: string;
  /** What the item stood for then: the alerts by their occurrence, the cameras by name. Absent in lists of an older version. */
  of?: string[];
  /** What it was made for has ended since, and nothing in the item says so: the next time is another one. */
  over?: true;
};

/** What an item stands for now: `whole` when a mark must have known all of it, and since when. */
export type Standing = { of: string[]; whole?: boolean; since: string | null };
export type Marked = { id: string; stands?: Standing };

const markOf = (saved: unknown): DayMark[] => {
  // Lists kept before 2.0 hold the ids alone.
  if (typeof saved === "string") return [{ id: saved, at: null, text: "" }];
  const m = (saved && typeof saved === "object" ? saved : {}) as Partial<Record<keyof DayMark, unknown>>;
  if (typeof m.id !== "string") return [];
  const of = Array.isArray(m.of) ? m.of.filter((v): v is string => typeof v === "string") : [];
  return [{ id: m.id, at: typeof m.at === "string" && Number.isFinite(Date.parse(m.at)) ? m.at : null, text: typeof m.text === "string" ? m.text : "", ...(of.length > 0 && { of }), ...(m.over === true && { over: true as const }) }];
};

export function readMarks(raw: string | null): DayMark[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(saved) ? saved.flatMap(markOf) : [];
  } catch { return []; }
}

export const listKey = (farmId: string, name: string, day: string) => `farmer.${name}.${farmId}.${day}`;

/**
 * Whether a mark was made for the item as it stands now. An alert that cleared
 * and opened again keeps its id, but it is another occurrence: the tick was for
 * the first one. A second rule joining the same fault changes nothing, and the
 * mark takes it in (`keptUp`), so it holds when only that one is left. A mark of
 * an older version goes by its hour, and one without an hour holds for its day.
 */
export function holds(mark: DayMark, { id, stands }: Marked): boolean {
  if (mark.id !== id || mark.over) return false;
  if (!stands) return true;
  const known = (of: string) => mark.of!.includes(of), later = !!mark.at && !!stands.since && Date.parse(stands.since) > Date.parse(mark.at);
  return !mark.of ? !later : stands.whole ? stands.of.every(known) && !later : stands.of.some(known);
}

/**
 * The list brought up to what stands now. A mark that holds takes in the
 * alerts that joined its fault since; one for something without an occurrence
 * is over once that is mended (`mended`: ids). The same list when nothing is new.
 */
export function keptUp(kept: DayMark[], items: readonly Marked[], mended: readonly string[] = []): DayMark[] {
  let changed = false;
  const next = kept.map((m) => {
    if (!m.over && !m.of && mended.includes(m.id)) { changed = true; return { ...m, over: true as const }; }
    const stands = m.of && items.find((i) => holds(m, i))?.stands, more = stands && !stands.whole ? stands.of.filter((id) => !m.of!.includes(id)) : [];
    if (!more.length) return m;
    changed = true;
    return { ...m, of: [...m.of!, ...more] };
  });
  return changed ? next : kept;
}

/** The items a day's list holds, by their ids. */
export const markedIds = (marks: readonly DayMark[], items: readonly Marked[]): string[] => items.filter((i) => marks.some((m) => holds(m, i))).map((i) => i.id);

/**
 * What is kept now, with one item put in or taken out. Everything else stays,
 * so a tick made in another window since this one was drawn is not undone. The
 * same list comes back when nothing is new.
 */
export const withMark = (kept: DayMark[], item: Marked, at: string, text = ""): DayMark[] =>
  kept.some((m) => holds(m, item)) ? kept : [...kept, { id: item.id, at, text, ...(item.stands && { of: item.stands.of }) }];
export function withoutMark(kept: DayMark[], item: Marked): DayMark[] {
  const left = kept.filter((m) => !holds(m, item));
  return left.length < kept.length ? left : kept;
}
