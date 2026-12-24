import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/**
 * What the search box, the key list and the wall screen share: while one of
 * them stands over the console, everything beside it is set aside, so Tab, a
 * touch and a screen reader all stay in the window; and when it closes, the
 * focus goes back to where it came from.
 */
const held = new WeakMap<HTMLElement, number>();
function hold(el: HTMLElement) {
  const n = held.get(el) ?? 0;
  if (!n) el.inert = true;
  held.set(el, n + 1);
}
function release(el: HTMLElement) {
  const n = (held.get(el) ?? 1) - 1;
  if (n > 0) { held.set(el, n); return; }
  held.delete(el);
  el.inert = false;
}

/** Sets aside everything beside `ref` in its parent. `spare` names what may stay: a window that opens over this one. */
export function useSetAside(ref: RefObject<HTMLElement | null>, spare = "") {
  useLayoutEffect(() => {
    const own = ref.current, parent = own?.parentElement;
    if (!own || !parent) return;
    const taken = new Set<HTMLElement>();
    const sweep = () => {
      for (const el of parent.children) {
        if (!(el instanceof HTMLElement) || el === own || taken.has(el) || (spare && el.matches(spare))) continue;
        hold(el);
        taken.add(el);
      }
    };
    sweep();
    const watch = new MutationObserver(sweep);
    watch.observe(parent, { childList: true });
    return () => { watch.disconnect(); taken.forEach(release); };
  }, [ref, spare]);
}

const STOPS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
/**
 * Keeps the keys with the window. `round` sends Tab from its last control to
 * its first and back; and when the focus has slipped to the page itself,
 * Escape still closes the window and Tab starts in it again. A window that
 * another one stands over does not listen.
 */
export function useKeysWithin(ref: RefObject<HTMLElement | null>, onEscape: () => void, round: boolean) {
  const leave = useRef(onEscape);
  useEffect(() => { leave.current = onEscape; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const own = ref.current;
      if (!own || own.inert) return;
      const lost = !own.contains(document.activeElement);
      if (e.key === "Escape" && lost) { e.preventDefault(); e.stopPropagation(); leave.current(); return; }
      if (e.key !== "Tab" || (!round && !lost)) return;
      const stops = [...own.querySelectorAll<HTMLElement>(STOPS)].filter((el) => el.getClientRects().length > 0);
      const edge = e.shiftKey ? stops[0] : stops.at(-1);
      if (!lost && document.activeElement !== edge) return;
      e.preventDefault();
      (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ref, round]);
}

const reachable = (el: Element | null | undefined): el is HTMLElement =>
  el instanceof HTMLElement && el !== document.body && el.isConnected && !el.closest("[inert]") && el.getClientRects().length > 0;

/** Longer than the workspace takes to give the focus to a screen that has just come. */
const SETTLED_MS = 240;
/**
 * Gives the focus back when the window closes, unless what was opened has
 * taken it: at once to the thing that opened the window. Where that is gone,
 * or the window has sent the reader somewhere (`went`), the new screen takes
 * it, or else its frame does; `home` is the last to be asked.
 */
export function useFocusReturn(went?: RefObject<boolean>, home = ".con-search") {
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  useEffect(() => () => {
    const give = (...to: (Element | null)[]) => {
      if (!document.activeElement || document.activeElement === document.body) to.find(reachable)?.focus({ preventScroll: true });
    };
    const left = !!went?.current;
    if (!left) requestAnimationFrame(() => give(opener));
    window.setTimeout(() => give(document.querySelector(".con-wallscreen"), left ? document.querySelector(".fm-world") : null, opener, document.querySelector(home)), SETTLED_MS);
  }, [opener, went, home]);
}
