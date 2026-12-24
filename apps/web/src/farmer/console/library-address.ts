import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_ADDRESS, readLibraryAddress, writeLibraryAddress } from "./library-model";
import type { LibraryAddress } from "./library-model";
import { formatRoute, parseRoute } from "./route";
import { backOnce } from "../back-once";

const here = (): LibraryAddress => {
  const route = parseRoute(window.location.hash);
  return route?.view === "library" ? readLibraryAddress(route.params) : EMPTY_ADDRESS;
};

/** Marks an address the library itself added to the browser's history. */
const STEP = { library: "step" };

/**
 * What the library shows, kept in the address: the guide and its page, the
 * words looked for, the filters and the order. Opening something is a step the
 * browser's back button undoes; a filter or a turned page replaces the address
 * it stands at. `onReturn` is told when the browser goes back or forward.
 * `leave` closes what was opened last: a step back when it was a step of its
 * own, else the address is put right in place.
 */
export function useLibraryAddress(onReturn: (at: LibraryAddress) => void) {
  const [at, setAt] = useState<LibraryAddress>(here);
  const now = useRef(at);
  const timer = useRef<number | null>(null);
  const pushing = useRef(false);
  const told = useRef(onReturn);
  told.current = onReturn;

  const go = useCallback((next: Partial<LibraryAddress>, step = false) => {
    now.current = { ...now.current, ...next };
    setAt(now.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    pushing.current ||= step;
    // After the frame has written the section's own address, and a moment after typing or scrolling stops. A tab is
    // written at once: what is pressed in it can lead to another screen before that moment is over.
    timer.current = window.setTimeout(() => {
      timer.current = null;
      const push = pushing.current;
      pushing.current = false;
      if (parseRoute(window.location.hash)?.view !== "library") return;
      const address = formatRoute({ view: "library", params: writeLibraryAddress(now.current) });
      if (address !== window.location.hash) history[push ? "pushState" : "replaceState"](push ? STEP : history.state, "", address);
    }, pushing.current || "tab" in next ? 0 : 250);
  }, []);
  const leave = useCallback((otherwise: Partial<LibraryAddress>) => {
    if (timer.current === null && history.state?.library === STEP.library) backOnce();
    else go(otherwise);
  }, [go]);
  // What another section left in the address says nothing here: it is written again with what the library shows.
  useEffect(() => {
    go({});
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    };
  }, [go]);
  useEffect(() => {
    const back = () => {
      if (parseRoute(window.location.hash)?.view !== "library") return;
      if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; pushing.current = false; }
      now.current = here();
      setAt(now.current);
      told.current(now.current);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  return [at, go, leave] as const;
}
