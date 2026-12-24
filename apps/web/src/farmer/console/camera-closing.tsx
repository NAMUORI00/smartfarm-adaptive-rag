import { useEffect, useRef, useState } from "react";
import type { FarmId } from "../../types";
import { listPatrolEvents, patrolRequest } from "../../video-api";
import type { PatrolEvent } from "../../video-api";
import { useVideoSession, useVideoValue } from "../../video-context";
import type { VideoRequest } from "../../video-session";
import { outcomesFor } from "../camera-feeds";
import { L } from "../i18n";
import { outcomeWord, recordTitle, troubleText } from "./camera-model";

/** How long a closing can be taken back. A closed record cannot be opened again, so it is sent only after this. */
const TAKE_BACK_MS = 6000;
type Waiting = { event: PatrolEvent; outcome: string };

/**
 * Closing a camera record, from its camera or from the table. The press is held
 * for a few seconds so a slip of the thumb can be taken back, then sent as
 * before; closing another record or leaving the screen or the page sends it at
 * once.
 */
export function useClosing(farmId: FarmId, events: PatrolEvent[], onSent: () => void) {
  const session = useVideoSession();
  const [mutation] = useVideoValue<VideoRequest<PatrolEvent>>("events.mutation", { status: "idle" });
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const held = useRef<{ entry: Waiting; timer: number } | null>(null);
  const line = useRef<Promise<void>>(Promise.resolve());
  const sent = useRef(onSent), shown = useRef(events);
  sent.current = onSent;
  shown.current = events;

  /** One change at a time: the session keeps a single request under this key. A page that is going away has no time to wait its turn: that one leaves now, and only its answer waits. */
  function send(event: PatrolEvent, operation: "brief" | "resolve", body: object, leaving = false): Promise<void> {
    const suffix = `/${event.id}/${operation}`, gone = leaving ? patrolRequest(farmId, suffix, body, undefined, true) : null;
    gone?.catch(() => undefined);
    line.current = line.current.then(() => session.run("events.mutation", async (signal) => {
      const updated = await (gone ?? patrolRequest(farmId, suffix, body, signal));
      // A list on its way may have been answered before this change, so it lands first and the change is laid over it.
      // When none comes, the change is laid over the list on the screen.
      await session.run("events.catalog", (s) => listPatrolEvents(farmId, s));
      if (!signal.aborted) {
        const latest = session.read<VideoRequest<PatrolEvent[]>>("events.catalog")?.value ?? shown.current;
        session.write("events.catalog", { status: "ready", value: [updated, ...latest.filter((e) => e.id !== updated.id)] });
      }
      return updated;
    }, true)).then(() => sent.current());
    return line.current;
  }
  function flush(leaving = false) {
    const now = held.current;
    if (!now) return;
    window.clearTimeout(now.timer);
    held.current = null;
    setWaiting(null);
    void send(now.entry.event, "resolve", { outcome: now.entry.outcome }, leaving);
  }
  const flushLatest = useRef(flush);
  flushLatest.current = flush;
  useEffect(() => {
    // Put in the background, a page may be closed without another word (a phone does so): hidden counts as leaving.
    const leave = () => flushLatest.current(true), hide = () => { if (document.visibilityState === "hidden") leave(); };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hide);
    return () => { window.removeEventListener("pagehide", leave); document.removeEventListener("visibilitychange", hide); flushLatest.current(); };
  }, []);

  return {
    /** The record just closed here and not yet sent. */
    waiting,
    busy: mutation.status === "loading",
    error: troubleText(mutation.error ?? ""),
    close(event: PatrolEvent, outcome: string) {
      flush();
      const entry = { event, outcome };
      held.current = { entry, timer: window.setTimeout(() => flushLatest.current(), TAKE_BACK_MS) };
      setWaiting(entry);
    },
    takeBack() {
      if (held.current) window.clearTimeout(held.current.timer);
      held.current = null;
      setWaiting(null);
    },
    send,
  };
}
export type Closing = ReturnType<typeof useClosing>;

/**
 * The ways to close this record, and once pressed, the way back. The same
 * record can stand on the screen twice, at its camera and in the table; the
 * focus follows the press and stays where it was made.
 */
export function CloseButtons({ event, closing, primary = false }: { event: PatrolEvent; closing: Closing; primary?: boolean }) {
  const group = useRef<HTMLSpanElement>(null), pressed = useRef(false);
  const waiting = closing.waiting?.event.id === event.id ? closing.waiting : null;
  useEffect(() => {
    if (!pressed.current) return;
    group.current?.querySelector("button")?.focus({ preventScroll: true });
    if (!waiting) pressed.current = false;
  }, [waiting]);
  return (
    <span className={waiting ? "con-camera-closing" : "con-camera-closes"} ref={group}>
      {waiting ? (
        <>
          <span role="status">{L(`${outcomeWord(waiting.outcome)}, 닫는 중`, `${outcomeWord(waiting.outcome)}, closing`)}</span>
          <button type="button" className="con-btn" onClick={closing.takeBack}>{L("되돌리기", "Undo")}</button>
        </>
      ) : outcomesFor(event.check_id).map((o, i) => (
        <button key={o.outcome} type="button" className={primary && i === 0 ? "fm-primary" : "con-btn"} aria-label={`${o.label}: ${recordTitle(event)}`} disabled={closing.busy} onClick={() => { pressed.current = true; closing.close(event, o.outcome); }}>{o.label}</button>
      ))}
    </span>
  );
}
