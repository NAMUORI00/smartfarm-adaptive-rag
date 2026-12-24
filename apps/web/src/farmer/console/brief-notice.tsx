import "./brief.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { visit } from "../storage";
import { addTold, calling, joinedTo, occurrences, readTold, untold, urgentNames, urgentSaid, urgentTitle } from "./brief-urgent";
import { overPage } from "./held-place";
import type { Incident } from "./incidents";

const KEY = "farmer.urgentTold", SAID_FOR = 15_000;

/**
 * Tells of an urgent alert the moment it opens, once, on whatever screen is
 * up. What already stood when the page opened is news only where nothing on
 * the screen shows it (`shown`), and is never read aloud.
 */
export function useUrgentAlerts({ standing, ready, shown, seeing, home, nameOf }: {
  standing: readonly Incident[]; /** The alerts and who has seen them have both arrived. */ ready: boolean;
  shown: boolean; /** The alert list is open: it says all of this itself. */ seeing: boolean; /** On the first screen, whose briefing lists them all. */ home: boolean; nameOf: (i: Incident) => string;
}) {
  const calls = calling(standing), key = calls.flatMap(occurrences).join("|");
  const [notice, setNotice] = useState<string[]>([]), [noticed, setNoticed] = useState<string[]>([]);
  const [said, setSaid] = useState({ n: 0, text: "" });
  const opening = useRef(true);
  useEffect(() => {
    if (!ready) return;
    const told = readTold(visit.get(KEY)), fresh = untold(calls, told), first = opening.current;
    opening.current = false;
    if (key) visit.set(KEY, JSON.stringify(addTold(told, calls.flatMap(occurrences))));
    const follow = (now: string[]) => { const more = joinedTo(now, calls.map(occurrences)); return more.length ? [...now, ...more] : now; };
    setNotice(follow); setNoticed(follow);
    if (!fresh.length || (first && shown)) return;
    setNotice((now) => [...now, ...fresh.flatMap(occurrences)]);
    setNoticed((now) => [...now, ...fresh.flatMap(occurrences)]);
    if (!first) setSaid((now) => ({ n: now.n + 1, text: urgentSaid(fresh.map(nameOf)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);
  useEffect(() => { if (seeing && notice.length) setNotice([]); }, [seeing, notice]);
  // Whoever comes to the briefing finds there what the notice was about; one that opens while they read it is still told.
  useEffect(() => { if (home) setNotice([]); }, [home]);
  // Said once and gone, so that it is not met again later as if it were new.
  useEffect(() => {
    if (!said.text) return;
    const id = window.setTimeout(() => setSaid((now) => ({ ...now, text: "" })), SAID_FOR);
    return () => window.clearTimeout(id);
  }, [said.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const about = (ids: readonly string[], i: Pick<Incident, "alerts">) => occurrences(i).some((id) => ids.includes(id));
  return {
    /** What the notice on the screen is about; one that is seen or over leaves it. */
    names: calls.filter((i) => about(notice, i)).map(nameOf),
    /** It has been told in a notice, so nothing else needs to bring it up. */
    noticed: (i: Pick<Incident, "alerts">) => about(noticed, i),
    /** Puts the notice away, or takes out of it the one that is being gone to. */
    close: (i?: Pick<Incident, "alerts">) => setNotice((now) => (i ? now.filter((id) => !occurrences(i).includes(id)) : [])),
    /** Outside the page's own frame: the wall screen and the search box set aside all that stands in it. */
    spoken: createPortal(<p className="con-sr" role="status">{said.text && <span key={said.n}>{said.text}</span>}</p>, document.body),
  };
}

/**
 * On a phone the notice is a line of the page and takes its height from what is
 * under it. Whatever has been scrolled is scrolled on by as much, so the line
 * being read, and the button about to be pressed, stay where they are; what
 * stands at its top comes down whole. The same the other way when it goes. A
 * window over the page (search, more screens) is not pushed, nor is what is in it.
 */
function useHeldPlace() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current, frame = el?.closest(".con");
    if (!el || !frame) return;
    let height = 0;
    const settle = (next: number) => {
      const by = next - height;
      height = next;
      if (!by) return;
      let held: Element | null = null;
      for (const part of frame.querySelectorAll("*")) {
        // What stands inside a part that was put back has come along with it.
        if (part.scrollTop <= 0 || held?.contains(part) || !/auto|scroll/.test(getComputedStyle(part).overflowY) || overPage(part, (e) => getComputedStyle(e).position)) continue;
        held = part;
        part.scrollTop += by;
      }
    };
    const read = () => settle(getComputedStyle(el).position === "static" ? el.offsetHeight : 0);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => { watch.disconnect(); settle(0); };
  }, []);
  return box;
}

/** The notice itself. On a wide screen it lies over a corner and moves nothing; on a phone it is a line under the bar. */
export function UrgentNotice({ names, onOpen, onClose }: { names: readonly string[]; onOpen: () => void; onClose: () => void }) {
  const box = useHeldPlace();
  return (
    <div className="con-urgent" ref={box} role="region" aria-label={urgentTitle(names.length)}>
      <p><strong><FarmIcon name="warning" />{urgentTitle(names.length)}</strong>{" "}<span>{urgentNames(names)}</span></p>
      <button type="button" className="con-btn" onClick={onOpen}>{L("경보 보기", "See alerts")}</button>
      <button type="button" className="con-btn is-icon" aria-label={L("알림 닫기", "Dismiss")} title={L("알림 닫기", "Dismiss")} onClick={onClose}><FarmIcon name="close" /></button>
    </div>
  );
}
