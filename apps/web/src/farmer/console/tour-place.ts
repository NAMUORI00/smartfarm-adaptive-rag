/** Where the tour points and where its card stands. Plain arithmetic, so it is tested without a browser. */
export type Rect = { top: number; left: number; width: number; height: number };
/** The part of the window the tour may light up: from the bar at the top down to the tab bar. */
export type View = { top: number; bottom: number; width: number };

const GAP = 18, EDGE = 8;

/** The part of a thing that is on screen, so a list longer than the page still leaves room for the card. */
export function seenPart(r: { top: number; left: number; right: number; bottom: number }, view: View): Rect | null {
  const top = Math.max(r.top, view.top), left = Math.max(r.left, 0);
  const width = Math.min(r.right, view.width) - left, height = Math.min(r.bottom, view.bottom) - top;
  return width > 0 && height > 0 ? { top, left, width, height } : null;
}

/** Under the thing when there is room, else above it, else inside its lower edge; in the middle when there is nothing to point at. */
export function cardAt(rect: Rect | null, card: { w: number; h: number }, view: View): { left: number; top: number } {
  if (!rect) return { left: (view.width - card.w) / 2, top: Math.max(16, view.top, (view.top + view.bottom - card.h) / 2) };
  const foot = rect.top + rect.height, under = foot + GAP, over = rect.top - GAP - card.h;
  return {
    left: Math.min(Math.max(16, rect.left + rect.width / 2 - card.w / 2), view.width - card.w - 16),
    top: under + card.h <= view.bottom - EDGE ? under : over >= view.top + EDGE ? over : Math.max(EDGE, Math.min(foot, view.bottom) - card.h - 24),
  };
}
