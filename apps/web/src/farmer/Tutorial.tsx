import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { L } from "./i18n";
import { kept, TOUR_KEY } from "./storage";
import { useFocusReturn, useKeysWithin, useSetAside } from "./console/finder-window";
import { tourSteps } from "./console/tour-steps";
import { cardAt, seenPart } from "./console/tour-place";
import type { Rect, View } from "./console/tour-place";
import "./console/tour.css";

/**
 * First-visit tour. Each step lights up one real thing on the screen and says
 * one line about it; everything else is dimmed. Each step tries its selectors
 * in order (the drawing, then the phone list); a step with nothing on screen
 * is left out (no search button on a phone's bar, no search step).
 */
/** A screen used with a mouse has a keyboard at hand; a phone or a tablet is told nothing of keys. The same width as farmer.css turns the drawing into a list. */
const steps = () => {
  const is = (query: string) => typeof matchMedia === "function" && matchMedia(query).matches;
  return tourSteps({ listed: is("(max-width: 899px)"), keyboard: is("(hover: hover) and (pointer: fine)") });
};

/** The window between the bars that stay in place, unless the thing pointed at stands on one of them. The ring needs a few pixels of its own. */
function viewFor(el: Element | null): View {
  const bar = document.querySelector(".con-bar"), tabs = document.querySelector(".con-tabbar");
  const head = bar && !bar.contains(el) ? bar.getBoundingClientRect().bottom : 0, foot = tabs && !tabs.contains(el) ? tabs.getBoundingClientRect() : null;
  return { top: Math.max(0, head), bottom: foot?.height ? foot.top - 8 : window.innerHeight, width: window.innerWidth };
}
const seen = (el: Element): Rect | null => seenPart(el.getBoundingClientRect(), viewFor(el));
function findTarget(targets: string[], anywhere = false): Element | null {
  for (const selector of targets) {
    for (const el of document.querySelectorAll(selector)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (anywhere || seen(el))) return el;
    }
  }
  return null;
}

export function Tutorial({ onClose }: { onClose: () => void }) {
  // Only the steps that have something to point at. They are counted once the first screen is drawn,
  // since the tour is also started from other screens. Ids are kept so the wording follows a language change.
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    let frame = 0, left = 30;
    const count = () => {
      const found = steps().filter((s) => findTarget(s.targets, true)).map((s) => s.id);
      // The drawing measures itself before it appears: give it a few frames.
      if (!found.includes("plan") && left-- > 0) { frame = requestAnimationFrame(count); return; }
      if (found.length) setIds(found); else onClose();
    };
    frame = requestAnimationFrame(count);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ids.length ? <Tour ids={ids} onClose={() => { kept.set(TOUR_KEY, "true"); onClose(); }} /> : null;
}

function Tour({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardH, setCardH] = useState(190);
  const ref = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const shown = steps().filter((s) => ids.includes(s.id));
  const step = shown[index];
  const last = index === shown.length - 1;
  // Nothing behind the tour can be reached until it is over; then the keyboard goes back to where it was.
  useFocusReturn();
  useSetAside(ref);
  useKeysWithin(ref, onClose, true);
  // Bring the thing into view, then follow it: the layout can shift while data arrives.
  useLayoutEffect(() => {
    const first = findTarget(step.targets, true);
    if (first && !(first instanceof SVGElement)) first.scrollIntoView({ block: "nearest" });
    let frame = 0;
    const measure = () => {
      const el = findTarget(step.targets);
      const r = el ? seen(el) : null;
      setRect((was) => (was && r && Math.abs(was.top - r.top) < 0.5 && Math.abs(was.left - r.left) < 0.5 && Math.abs(was.width - r.width) < 0.5 && Math.abs(was.height - r.height) < 0.5 ? was : r));
      if (cardRef.current) setCardH(cardRef.current.offsetHeight);
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);
  useEffect(() => { cardRef.current?.querySelector<HTMLElement>("[data-next]")?.focus(); }, [index]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === "ArrowRight") setIndex((i) => Math.min(shown.length - 1, i + 1));
    else if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
  }

  const cardW = Math.min(360, window.innerWidth - 32);
  const place = cardAt(rect, { w: cardW, h: cardH }, viewFor(findTarget(step.targets)));

  return (
    <div className="con-tour" ref={ref} role="dialog" aria-modal="true" aria-labelledby="con-tour-title" aria-describedby="con-tour-text" onKeyDown={onKey}>
      {rect
        ? <div className="con-tour-spot" style={{ top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8 }} aria-hidden="true" />
        : <div className="con-tour-dim" aria-hidden="true" />}
      <div className="con-tour-card" ref={cardRef} style={{ ...place, width: cardW }}>
        <p className="con-tour-count">{L(`사용법 ${index + 1} / ${shown.length}`, `How to use, ${index + 1} of ${shown.length}`)}</p>
        <h2 id="con-tour-title">{step.title}</h2>
        <p id="con-tour-text">{step.text}</p>
        <div>
          <button type="button" className="con-tour-skip" onClick={onClose}>{last ? L("닫기", "Close") : L("그만 보기", "Skip")}</button>
          {index > 0 && <button type="button" className="con-btn" onClick={() => setIndex(index - 1)}>{L("이전", "Back")}</button>}
          <button type="button" data-next className="con-btn is-main" onClick={() => (last ? onClose() : setIndex(index + 1))}>{last ? L("시작하기", "Start") : L("다음", "Next")}</button>
        </div>
      </div>
    </div>
  );
}
