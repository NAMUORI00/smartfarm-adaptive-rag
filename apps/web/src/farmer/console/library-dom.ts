import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/**
 * Scrolling and measuring inside the console. A screen of the console never
 * scrolls as a whole: the list, the contents and the page being read each
 * scroll in a box of their own. Bringing something into view moves that one box
 * (scrollIntoView would also move every box around it, the frame included).
 */

const styleOf = (el: Element) => (el.ownerDocument.defaultView ?? window).getComputedStyle(el);

/**
 * The nearest box around an element that scrolls up and down, or null when
 * only the window could; `full` passes over boxes with nothing to scroll now
 * (a web page often clips its sides, which makes a box look like one that scrolls).
 */
export function scrollRootOf(el: Element | null | undefined, full = false): HTMLElement | null {
  for (let at = el?.parentElement ?? null; at; at = at.parentElement) {
    if (at === at.ownerDocument.body || at === at.ownerDocument.documentElement) return null;
    if (/(auto|scroll|overlay)/.test(styleOf(at).overflowY) && (!full || at.scrollHeight > at.clientHeight + 1)) return at;
  }
  return null;
}

/** What is on screen of the box an element scrolls in, its top and its height, and what moves it. */
function viewOf(el: Element): { top: number; height: number; move: (by: number) => void } {
  const root = scrollRootOf(el, true);
  if (root) return { top: root.getBoundingClientRect().top, height: root.clientHeight, move: (by) => root.scrollTo({ top: root.scrollTop + by }) };
  // A web page shown in its frame scrolls the frame's own window; the console's window stays where it is.
  const view = el.ownerDocument.defaultView ?? window;
  return { top: 0, height: view.innerHeight, move: (by) => { if (view !== window) view.scrollBy({ top: by }); } };
}

/** Brings an element to the top or the middle of the box it scrolls in, its own scroll margin kept clear. */
export function bring(el: Element | null | undefined, where: "start" | "center" = "start") {
  if (!el) return;
  const box = el.getBoundingClientRect(), view = viewOf(el);
  view.move(where === "start" ? box.top - view.top - (parseFloat(styleOf(el).scrollMarginTop) || 0) : box.top + box.height / 2 - (view.top + view.height / 2));
}

/** The pieces a text is made of, by which a place in it is told. */
const PIECES = "p, li, tr, h1, h2, h3, h4, h5, pre, blockquote, img, .con-library-sheet";
/** Where the reading stands: the piece at the top of what is on screen, how much of it has gone by, and how tall it was. */
type Place = { piece: Element; gone: number; tall: number };

/** The place in a text (or in the box it scrolls in) that is on screen now; null while it is not shown. */
export function placeIn(text: Element | null | undefined): Place | null {
  if (!text?.getClientRects().length) return null;
  const pieces = [...text.querySelectorAll(PIECES)], { top } = viewOf(pieces[0] ?? text);
  const at = pieces.find((piece) => { const box = piece.getBoundingClientRect(); return box.height > 0 && box.bottom > top + 1; }) ?? text;
  const box = at.getBoundingClientRect();
  return { piece: at, gone: top - box.top, tall: box.height };
}

/** Puts the same piece, as much of it gone by, at the top again. */
export function putBack(place: Place | null) {
  const box = place?.piece.getBoundingClientRect();
  if (!place || !box?.height) return;
  const view = viewOf(place.piece), gone = place.gone > 0 ? (place.gone / place.tall) * box.height : place.gone;
  view.move(box.top + gone - view.top);
}

/**
 * Keeps the reading where it stands when the text is set anew, in another size
 * or as wide as its column has become: the place is noted as the box scrolls,
 * and put back once `set` has changed. A text drawn later, in a frame with a
 * page of its own, says so by `drawn`: it is that page's scrolling that counts.
 */
export function useHeldPlace(text: RefObject<Element | null>, set: string | number, drawn = 0) {
  const place = useRef<Place | null>(null);
  useEffect(() => {
    let timer = 0;
    const page = text.current?.ownerDocument ?? document;
    const note = (e: Event) => {
      if (!text.current || !(e.target as Node).contains(text.current)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { place.current = placeIn(text.current) ?? place.current; }, 60);
    };
    page.addEventListener("scroll", note, true);
    return () => {
      window.clearTimeout(timer);
      page.removeEventListener("scroll", note, true);
    };
  }, [text, drawn]);
  useLayoutEffect(() => putBack(place.current), [set]);
}

/** Whether the window fits a media query, followed as it is resized or turned. */
export function useScreen(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const tell = () => setOn(media.matches);
    tell();
    media.addEventListener("change", tell);
    return () => media.removeEventListener("change", tell);
  }, [query]);
  return on;
}

/** An element's own width, followed as it changes; 0 until it is on screen. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
