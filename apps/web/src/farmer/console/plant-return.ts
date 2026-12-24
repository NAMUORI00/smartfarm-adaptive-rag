import { useEffect } from "react";
import type { RefObject } from "react";

/**
 * Where the reader stood when something on a screen took them to another one,
 * so that going back lands on the same spot: scrolled as it was, with the
 * keyboard on the same button.
 */
type Left = { spot: string | null; tops: number[]; open: boolean };
/** The browser's own step for a screen keeps it, so Back finds it however many screens later and a fresh visit does not. */
const left = (): Left | null => (history.state as { left?: Left } | null)?.left ?? null;

/** The keyboard is nowhere: on the page itself, or on a button that has just left the screen. */
export const adrift = () => { const now = document.activeElement; return !now || now === document.body || !now.checkVisibility(); };

/** Going back to a screen that was left with its list unfolded. */
export const leftOpen = () => left()?.open ?? false;

/** `spot` names the button the keyboard is on, so that it can be found again after the screen is drawn anew; `parts` are what scrolls. Whatever leads away goes through the function this returns. */
export function useReturn({ root, spot, parts, open = false }: { root: RefObject<HTMLElement | null>; spot: () => string | null; parts: () => readonly (Element | null | undefined)[]; open?: boolean }): (to: () => void) => void {
  useEffect(() => {
    const was = left();
    if (!was) return;
    history.replaceState({ ...history.state, left: undefined }, "");
    requestAnimationFrame(() => {
      parts().forEach((el, i) => el?.scrollTo({ top: was.tops[i] }));
      if (was.spot && adrift()) root.current?.querySelector<HTMLElement | SVGElement>(was.spot)?.focus({ preventScroll: true });
    });
    // Once, when the screen appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (to) => {
    history.replaceState({ ...history.state, left: { spot: spot(), tops: parts().map((el) => el?.scrollTop ?? 0), open } }, "");
    to();
  };
}
