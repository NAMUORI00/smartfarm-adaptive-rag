import "./alarms.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Alert } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { runningBySchedule } from "../ai-brief";
import { backendText, L, place } from "../i18n";
import { deviceShortLabel } from "../stage-cues";
import { shortStamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { SeenButton } from "./CaseCard";
import { canCheck, checkId, checkLine } from "./field-check";
import { useFieldChecks } from "./FieldCheck";
import { countText, incidentName, incidents, openIncidents, recurrence, recurrenceText, ruleText, severityWord, sinceText, stoppedBy, stoppedText } from "./incidents";
import type { Incident } from "./incidents";
import { capital } from "./log-words";
import type { ConsoleScreenProps } from "./types";

const opener = () => document.querySelector<HTMLElement>(".con-alarm");
const FOCUSABLE = "button:not(:disabled), a[href], input, [tabindex='0']";

/**
 * The press that closes the desk does only that: nearly all of the plan under
 * it can be pressed, and none of it was meant. The next press or key is a new one.
 */
function swallowPress() {
  const press = new AbortController(), early = { capture: true, signal: press.signal }, done = () => press.abort();
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); if (e.type === "click") done(); };
  document.addEventListener("mousedown", stop, early);
  document.addEventListener("click", stop, early);
  document.addEventListener("pointerdown", done, early);
  document.addEventListener("keydown", done, early);
}

/**
 * The alert desk: opened from the bar's alert button and hanging under it. One
 * entry per incident, with what it holds back and what can be done. Marking
 * one as seen says a person has looked; it stays here until it clears.
 */
export default function AlarmDesk(p: ConsoleScreenProps & { onClose: () => void; onAcknowledge: (alert: Alert) => Promise<void>; onGo: (alert: Alert) => void }) {
  const { snapshot, cases, narrow, onClose } = p;
  const all = incidents(snapshot?.alerts ?? [], cases), open = openIncidents(all);
  const past = all.filter((i) => !i.open).sort((a, b) => Date.parse(b.resolvedAt ?? b.openedAt) - Date.parse(a.resolvedAt ?? a.openedAt));
  const lastAt = snapshot ? latestObservedAt(snapshot.metrics) : null, lost = p.brief.find((b) => b.id === "reconnect") ?? null;
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLHeadingElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // Under the button it belongs to, wherever the bar put that button.
  const [right, setRight] = useState(0);
  useLayoutEffect(() => {
    const read = () => {
      const at = opener()?.getBoundingClientRect(), width = box.current?.offsetWidth ?? 0;
      if (at) setRight(Math.max(0, Math.min(window.innerWidth - width, window.innerWidth - at.right)));
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [narrow]);

  useEffect(() => {
    head.current?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      const at = e.target as Element;
      if (box.current?.contains(at) || at.closest(".con-alarm")) return;
      // The bar the desk hangs from stays in use while it is open.
      if (!at.closest(".con-bar")) swallowPress();
      close.current();
    };
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      // Closing leaves the reader where they were: on the button, unless something else took the focus.
      requestAnimationFrame(() => { if (!document.activeElement || document.activeElement === document.body) opener()?.focus({ preventScroll: true }); });
    };
  }, []);
  // An entry that clears takes its buttons with it. The keys must not go with them: Escape and Tab are read here, not on the page.
  useEffect(() => { if (document.activeElement === document.body) head.current?.focus({ preventScroll: true }); });
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    if (e.key !== "Tab") return;
    const stops = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null);
    const first = stops[0], last = stops[stops.length - 1], on = document.activeElement;
    if (!first) return;
    if (e.shiftKey && (on === first || on === head.current || on === box.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && on === last) { e.preventDefault(); first.focus(); }
  }
  const log = (i: Incident | null) => { onClose(); p.go.section("log", i ? { k: "alert", id: `alert-${i.id}` } : { k: "alert" }); };

  return (
    <div className={`con-alarms ${narrow ? "is-sheet" : ""}`}>
      {/* A press on the words of the desk lands on the desk itself, so the keys go on working. */}
      <div className="con-alarms-box" ref={box} tabIndex={-1} role="dialog" aria-modal={narrow || undefined} aria-labelledby="con-alarms-h" style={narrow ? undefined : { right }} onKeyDown={onKey}>
        <header role="presentation">
          <h2 id="con-alarms-h" ref={head} tabIndex={-1}>{L("경보", "Alerts")}</h2>
          {open.length > 0 && <span>{countText(open)}</span>}
          <button type="button" className="con-btn is-icon" aria-label={L("닫기", "Close")} title={L("닫기", "Close")} onClick={onClose}><FarmIcon name="close" /></button>
        </header>
        <div className="con-alarms-body">
          {!p.connected && <p className="con-stale" role="status"><b>{L("수신 끊김", "Disconnected")}</b>{lastAt ? L(`${shortStamp(lastAt)}까지의 경보입니다.`, `Alerts as of ${shortStamp(lastAt)}.`) : L("경보를 받지 못하고 있습니다.", "Alerts are not arriving.")}{lost && <button type="button" className="con-btn" onClick={() => p.openBrief(lost)}>{lost.todo}</button>}</p>}
          {p.connected && p.records.cases === "failed" && <p className="con-stale" role="status"><b>{L("빠진 기록 있음", "Records missing")}</b>{" "}{L("경보 처리 기록을 받지 못해 확인한 사람과 풀린 경보를 알 수 없습니다.", "Alert handling records were not received, so who has seen an alert and which cleared is not known.")}</p>}
          {open.length ? <ul className="con-alarms-list">{open.map((i) => <Entry key={i.key} i={i} p={p} all={all} onLog={() => log(i)} />)}</ul>
            : <div className="con-alarms-none"><strong>{snapshot ? L("풀리지 않은 경보가 없습니다.", "No open alerts.") : lost ? L("경보를 받지 못했습니다.", "The alerts did not arrive.") : L("경보를 받는 중입니다.", "Receiving alerts.")}</strong>{past[0]?.resolvedAt && <p>{L(`${shortStamp(past[0].resolvedAt)}부터 없습니다.`, `None since ${shortStamp(past[0].resolvedAt)}.`)}</p>}</div>}
          {past.length > 0 && (
            <section className="con-alarms-past">
              <h3>{L("최근 풀린 경보", "Recently cleared")}</h3>
              <ul>{past.slice(0, open.length ? 2 : 5).map((i) => (
                <li key={i.id}><button type="button" onClick={() => log(i)}><time dateTime={i.resolvedAt ?? undefined}>{shortStamp(i.resolvedAt)}</time><span>{i.zoneId ? place(p.zoneLabel(i.zoneId)) : L("농장 전체", "Whole farm")}</span><b>{incidentName(i)}</b></button></li>
              ))}</ul>
            </section>
          )}
        </div>
        <footer role="presentation"><button type="button" className="con-btn" onClick={() => log(null)}>{L("경보 기록 모두 보기", "All alert records")}</button></footer>
      </div>
    </div>
  );
}

function Entry({ i, p, all, onLog }: { i: Incident; p: ConsoleScreenProps & { onClose: () => void; onAcknowledge: (alert: Alert) => Promise<void>; onGo: (alert: Alert) => void }; all: Incident[]; onLog: () => void }) {
  const [state, setState] = useState<{ busy: boolean; text: string; failed?: boolean }>({ busy: false, text: "" });
  const standing = i.alerts.filter((r) => r.open);
  const item = p.brief.find((b) => b.alertId && standing.some((r) => r.alertId === b.alertId)) ?? null;
  // The alert the briefing speaks for, so its button leads to the same place.
  const alert = standing.find((r) => r.alert && r.alertId === item?.alertId)?.alert ?? standing.find((r) => r.alert)?.alert ?? null;
  const stopped = p.snapshot ? stoppedBy(i, p.snapshot, p.connected) : null, back = recurrence(i, all);
  const check = useFieldChecks(p.farmId).find((c) => c.id === checkId(i)) ?? null;
  const running = stopped && p.snapshot && p.connected ? runningBySchedule(p.snapshot.actuators, i.zoneId ?? "zone-a", i.metric).map((d) => deviceShortLabel(d.target, d.label)).join(", ") : "";
  async function seen() {
    setState({ busy: true, text: "" });
    try {
      for (const r of standing) if (r.alert && !r.acknowledged) await p.onAcknowledge(r.alert);
      setState({ busy: false, text: L("확인을 남겼습니다. 풀릴 때까지 목록에 남습니다.", "Marked as seen. It stays listed until it clears.") });
    } catch (e) { setState({ busy: false, failed: true, text: `${L("확인을 남기지 못했습니다.", "Could not mark it as seen.")} ${e instanceof Error ? backendText(e.message) : ""}`.trim() }); }
  }
  const tone = i.severity === "critical" ? "danger" : i.severity === "warning" ? "attention" : "info";
  return (
    <li>
      <p className="con-alarms-what"><b className={`is-${tone}`}><FarmIcon name="warning" />{severityWord(i.severity)}</b><span>{i.zoneId ? place(p.zoneLabel(i.zoneId)) : L("농장 전체", "Whole farm")}</span></p>
      <h3>{incidentName(i)}</h3>
      <p className="con-alarms-since">{sinceText(i)}</p>
      <dl>
        <div><dt>{L("확인", "Seen")}</dt><dd className={i.acknowledged ? undefined : `is-open is-${tone}`}>{i.acknowledged ? (i.acknowledgedAt ? L(`${shortStamp(i.acknowledgedAt)}에 확인함`, `Marked ${shortStamp(i.acknowledgedAt)}`) : L("확인함", "Marked as seen")) : L("미확인", "Not seen")}</dd></div>
        {stopped && <div><dt>{L("보류한 것", "On hold")}</dt><dd>{stoppedText(stopped)}</dd></div>}
        {running && <div><dt>{L("가동 중", "Running")}</dt><dd>{L(`${running} (예약 운전). 여기서 멈출 수 없으니 현장에서 확인`, `${running} (on schedule). Cannot be stopped here, so check on site`)}</dd></div>}
        {standing.length > 1 && <div><dt>{L(`이상 ${standing.length}가지`, `${standing.length} problems`)}</dt><dd>{capital(standing.map((r) => ruleText(r.rule)).filter(Boolean).join(", "))}</dd></div>}
        {back && <div><dt>{L("재발", "Recurrence")}</dt><dd>{recurrenceText(back)}</dd></div>}
        {canCheck(i) && <div><dt>{L("현장 점검", "On-site check")}</dt><dd>{checkLine(check)}</dd></div>}
      </dl>
      <div className="con-alarms-acts">
        <button type="button" className="fm-primary" disabled={!alert && !i.zoneId} onClick={() => { if (alert) p.onGo(alert); else { p.onClose(); p.go.zone(i.zoneId!); } }}>{item?.todo ?? L("구역 열기", "Open the zone")}</button>
        {(!i.acknowledged || state.busy || state.text) && <SeenButton busy={state.busy} seen={i.acknowledged} disabled={!alert} onSeen={() => void seen()} />}
        {item?.ask && <button type="button" className="con-btn" onClick={() => { p.onClose(); p.go.ask(item.ask!, item.askAt); }}>{L("AI에게 묻기", "Ask AI")}</button>}
        <button type="button" className="con-btn" onClick={onLog}>{L("기록 보기", "View the record")}</button>
      </div>
      <p className={`con-alarms-said ${state.failed ? "is-failed" : ""}`} role="status">{state.text}</p>
    </li>
  );
}
