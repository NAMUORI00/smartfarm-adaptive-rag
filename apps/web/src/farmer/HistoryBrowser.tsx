import { useEffect, useRef, useState } from "react";
import { farmRequest } from "../farm-spatial";
import type { FarmLayout } from "../farm-spatial";
import type { FarmId } from "../types";
import { plainMarks } from "./console/chat-answer";
import { foreign } from "./console/tongue";
import { logLines, logQuery } from "./console/chat-log";
import type { LogEvent, LogFilter } from "./console/chat-log";
import { readFailure, worthRetry } from "./console/work-form";
import { backendText, L, place as placeName } from "./i18n";
import { shortStamp } from "./time-format";
import "./console/chat.css";

/** Not kept here, rather than a failure: said without alarm. */
const notKept = (e: unknown) => (e as { status?: number } | null)?.status === 404;

/** The farm's stored records of work, found by kind, place and day. The next page is added under the last. */
export function HistoryBrowser({ farmId, layout }: { farmId: FarmId; layout?: FarmLayout | null }) {
  const [filter, setFilter] = useState<LogFilter>({ kind: "all", place: "", tier: "", date: "" });
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<unknown>(null);
  /** Nothing stands in the way, and the records end here all the same. */
  const [ended, setEnded] = useState(false);
  const [tries, setTries] = useState(0);
  /** Replies of an earlier filter are dropped. */
  const turn = useRef(0);
  const narrowed = filter.kind !== "all" || !!filter.place || !!filter.date;
  // A pressed button may be gone once its answer is in: the keyboard's place moves to what stands there then.
  const kind = useRef<HTMLSelectElement>(null), end = useRef<HTMLParagraphElement>(null), asked = useRef(false);
  useEffect(() => { if (busy || !asked.current) return; asked.current = false; if (!cursor) end.current?.focus({ preventScroll: true }); }, [busy, cursor]);
  const read = (next?: number | null) => farmRequest<{ events: LogEvent[]; next_cursor: number | null }>(farmId, logQuery(filter, next));
  useEffect(() => {
    const mine = ++turn.current;
    setEvents([]); setCursor(null); setError(null); setEnded(false); setBusy(true);
    read()
      .then((v) => { if (mine === turn.current) { setEvents(v.events); setCursor(v.next_cursor); } })
      .catch((e: unknown) => { if (mine === turn.current) setError(e); })
      .finally(() => { if (mine === turn.current) setBusy(false); });
    return () => { turn.current += 1; };
  }, [farmId, filter, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  async function more() {
    if (!cursor || busy) return;
    const mine = turn.current;
    asked.current = true;
    setBusy(true); setError(null);
    try {
      const v = await read(cursor);
      if (mine === turn.current) { setEvents((e) => [...e, ...v.events]); setCursor(v.next_cursor); }
    } catch (e) {
      if (mine !== turn.current) return;
      if (notKept(e)) { setCursor(null); setEnded(!narrowed); }
      setError(e);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }
  const set = (over: Partial<LogFilter>) => setFilter((f) => ({ ...f, ...over }));
  const zoneLabel = (id: string) => placeName(layout?.zones.find((z) => z.id === id)?.label ?? id);
  return (
    <section className="con-chat-log" aria-label={L("작업 기록 찾기", "Find work records")}>
      <form onSubmit={(e) => e.preventDefault()}>
        <label>{L("종류", "Kind")}
          <select ref={kind} value={filter.kind} onChange={(e) => set({ kind: e.target.value })}>
            <option value="all">{L("모든 작업", "All work")}</option>
            <option value="control">{L("설비 조절", "Equipment")}</option>
            <option value="cultivation">{L("재배와 수확", "Growing, harvest")}</option>
            <option value="advisor">{L("AI 상담", "AI advice")}</option>
          </select>
        </label>
        <label>{L("위치", "Place")}
          <select value={filter.place} onChange={(e) => set({ place: e.target.value, tier: "" })}>
            <option value="">{L("농장 전체", "Whole farm")}</option>
            {layout?.zones.map((z) => <option key={z.id} value={z.id}>{placeName(z.label)}</option>)}
            {layout?.beds.map((b) => <option key={b.id} value={b.id}>{placeName(b.label)}</option>)}
          </select>
        </label>
        {filter.place.startsWith("bed-") && (
          <label>{L("단", "Tier")}
            <select value={filter.tier} onChange={(e) => set({ tier: e.target.value })}>
              <option value="">{L("모든 단", "All tiers")}</option>
              {[1, 2, 3, 4].map((t) => <option key={t} value={t}>{L(`${t}단`, `Tier ${t}`)}</option>)}
            </select>
          </label>
        )}
        <label>{L("날짜", "Day")}<input type="date" value={filter.date} onChange={(e) => set({ date: e.target.value })} /></label>
        {narrowed && <button type="button" className="con-btn" onClick={() => { setFilter({ kind: "all", place: "", tier: "", date: "" }); kind.current?.focus({ preventScroll: true }); }}>{L("조건 지우기", "Clear")}</button>}
      </form>
      {events.length > 0 && (
        <ol>
          {logLines(events, zoneLabel).map((line) => {
            const note = plainMarks(backendText(line.note));
            return (
              <li key={line.id}>
                <time dateTime={line.at}>{shortStamp(line.at)}</time>
                <b>{line.kind}</b>
                <span>{line.what}{line.what && note && ", "}{note && <span lang={foreign(note)}>{note}</span>}</span>
              </li>
            );
          })}
        </ol>
      )}
      {busy && !events.length && <p role="status">{L("기록을 찾는 중입니다.", "Searching the records.")}</p>}
      {!busy && !error && !events.length && <p>{L("조건에 맞는 기록이 없습니다.", "No records match.")}</p>}
      {!!error && (
        <p role={notKept(error) ? "status" : "alert"} tabIndex={-1} ref={end}>
          {ended ? L("이보다 앞선 기록은 받을 수 없습니다.", "Records older than these are not available.") : readFailure(error, L("기록을 불러오지 못했습니다.", "Could not load the records."))}
        </p>
      )}
      {!!error && !cursor && worthRetry(error) && <button type="button" className="con-btn" onClick={() => { kind.current?.focus({ preventScroll: true }); setTries((n) => n + 1); }}>{L("다시 받기", "Try again")}</button>}
      {cursor && <button type="button" className="con-btn" aria-disabled={busy || undefined} onClick={() => void more()}>{busy ? L("불러오는 중", "Loading") : L("이전 기록 더 보기", "Show older records")}</button>}
      {!busy && !error && !cursor && events.length > 0 && <p tabIndex={-1} ref={end}>{L("최근 기록 5,000건 안에서 찾은 전부입니다.", "Everything found in the latest 5,000 records.")}</p>}
    </section>
  );
}
