/**
 * Where the briefing stood when one of its rows opened a place, so that going
 * back lands on the same row: the same list, scrolled as it was, with the
 * keyboard on the same button. The browser's own step for the first screen
 * keeps it, so Back finds it however many screens later.
 */
export type BriefMark = {
  /** The row that was pressed, and which of its buttons. */
  id: string; button: number;
  tab: "brief" | "work" | "handover";
  /** How far the column and the page around it were scrolled. */
  tops: number[];
};

const TABS: readonly string[] = ["brief", "work", "handover"];

/** The mark in a history step's state, or null when it holds none. */
export function readMark(state: unknown): BriefMark | null {
  const mark = (state as { brief?: Partial<BriefMark> } | null)?.brief;
  return mark && typeof mark.id === "string" && TABS.includes(mark.tab ?? "") && Array.isArray(mark.tops)
    ? { id: mark.id, tab: mark.tab!, button: mark.button ?? -1, tops: mark.tops.map((top) => Number(top) || 0) } : null;
}

export function keepMark(mark: BriefMark | null): void {
  if (!mark && !readMark(history.state)) return;
  history.replaceState({ ...history.state, brief: mark ?? undefined }, "");
}

const column = () => document.getElementById("brief-body");
/** On a wide screen the column scrolls by itself, on a phone with the page. */
const scrollers = () => [column(), column()?.closest(".fm-world")];
const rowOf = (id: string) => column()?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`) ?? null;
const buttonsOf = (row: HTMLElement | null) => [...(row?.querySelectorAll<HTMLElement>("button") ?? [])];

/** The briefing is on screen. */
export const briefShown = () => !!column();

export const markBrief = (id: string, tab: BriefMark["tab"]): BriefMark =>
  ({ id, tab, button: buttonsOf(rowOf(id)).indexOf(document.activeElement as HTMLElement), tops: scrollers().map((el) => el?.scrollTop ?? 0) });

/** Puts the column back as it was left. A row that is gone since leaves the scroll alone in its place. */
export function standAgain(mark: BriefMark, focus: boolean): void {
  scrollers().forEach((el, i) => el?.scrollTo({ top: mark.tops[i] ?? 0 }));
  const row = rowOf(mark.id);
  if (!row) return;
  const buttons = buttonsOf(row);
  if (focus) (buttons[mark.button] ?? row.querySelector<HTMLElement>(".fm-primary, .con-btn") ?? buttons[0])?.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}
