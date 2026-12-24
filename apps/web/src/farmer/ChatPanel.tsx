import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import type { AdvisorTurn, ControlDraft, FarmId, KnowledgeDocument } from "../types";
import { AnswerCard } from "./AnswerCard";
import { machineCount } from "./console/device-words";
import { troubleText } from "./console/chat-answer";
import { foreign } from "./console/tongue";
import { answered, demoNote, useRecordedQuestions } from "./console/chat-demo";
import { guidesOf, guidesToPick } from "./console/chat-guides";
import { PastList } from "./console/chat-list";
import { useFarmNow } from "./console/chat-now";
import type { LiveFarm } from "./console/chat-now";
import { askedAt, pastTurns, questionName, replacedIds } from "./console/chat-past";
import { PhotoPane, usePhoto } from "./console/chat-photo";
import { heldZones } from "./console/chat-readings";
import { Composer, SourcePicker, Working } from "./console/chat-tools";
import { answerWait } from "./console/chat-wait";
import type { Suggestion } from "./console/chat-tools";
import type { ReaderTarget } from "./DocReader";
import { FarmIcon } from "./FarmIcon";
import { L } from "./i18n";
import { ModuleTag } from "./ModuleTag";
import { shortStamp } from "./time-format";
import { latestObservedAt } from "./workspace-state";
import "./console/chat.css";

/** What fills the panel: the work sheet, the list of earlier answers, one of them, or a tool for the next question. */
type Pane = { kind: "sheet" } | { kind: "past" } | { kind: "turn"; id: string; from: "sheet" | "past" } | { kind: "photo" } | { kind: "sources" };
const SHEET: Pane = { kind: "sheet" };

/**
 * The advisor as a work sheet: the newest question and its answer on top,
 * earlier ones a row each under it, and the box to write in always at the foot.
 * Everything opens in this column (an earlier answer, the photo check, the
 * choice of guides) and closes back to the same line.
 */
export function ChatPanel(props: {
  open: boolean;
  /** It covers the whole screen, as on a phone: it is then the screen's main part, the one under it being out of reach. */
  whole: boolean;
  chatRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  label: string;
  farmId: FarmId;
  zoneId: string | null;
  bedId: string | null;
  turn: AdvisorTurn | undefined;
  turns: AdvisorTurn[];
  /** Earlier answers for the same place, oldest first. */
  history: AdvisorTurn[];
  /** An answer to bring into view and open in full (one opened from the library). */
  focusResponseId?: string | null;
  busy: boolean;
  sending: string | null;
  error: string;
  /** The answer asked for is saved on the server, and the list it stands in has not come yet. */ unread?: boolean;
  suggestions: Suggestion[];
  /** The text to show for a question: the English name of a preset question on the English screen. */
  questionLabel: (question: string) => string;
  question: string;
  setQuestion: (value: string | ((now: string) => string)) => void;
  onAsk: (question: string) => Promise<boolean>;
  onReview: (draft: ControlDraft) => void;
  onRecheck: (responseId: string) => void;
  zoneLabel: (id: string) => string;
  lang: string;
  farmConsent: boolean;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  sources: KnowledgeDocument[];
  sourceIds: string[];
  setSourceIds: (update: (ids: string[]) => string[]) => void;
  loadSources: () => void;
  sourceLoading: boolean;
  /** Opens cited passages, or a guide from the picker, in the evidence reader. */
  onOpenSource?: (target: ReaderTarget) => void;
  /** The farm as the workspace has it; without it the panel reads the farm itself while it is open. */
  live?: LiveFarm | null;
  /** The farm's own name for where a question was asked. */
  placeOf?: (turn: AdvisorTurn) => string | null;
}) {
  const { open, turn, turns, busy, sending, question, setQuestion, sourceIds, setSourceIds, zoneLabel } = props;
  // A suggested question has the same short name wherever it was asked; the workspace names the rest.
  const questionLabel = (q: string) => { const named = questionName(q); return named === q ? props.questionLabel(q) : named; };
  const [pane, setPane] = useState<Pane>(SHEET);
  const [failed, setFailed] = useState<string | null>(null);
  const [checked, setChecked] = useState<{ id: string; at: string } | null>(null);
  const [said, setSaid] = useState("");
  /** What the earlier answers are searched for, from opening their list until it is left. */
  const [words, setWords] = useState("");
  /** An answer was asked for from the library, and it is not kept here any more. */
  const [gone, setGone] = useState(false);
  /** Something was asked of the server from this panel, so what went wrong belongs here; the workspace shows its own notices. */
  const [acted, setActed] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  /** Where the sheet and the list were left, to come back to. */
  const left = useRef<Record<string, { top: number; from: HTMLElement | null }>>({});
  const { snapshot, connected } = useFarmNow(props.farmId, open, props.live ?? null);
  const now = snapshot ? { metrics: snapshot.metrics, alerts: snapshot.alerts, connected } : null;
  const recorded = useRecordedQuestions();
  const photo = usePhoto(props.farmId, props.zoneId, props.bedId);
  // Opened before its own file had come: the focus it was to get is still waiting for it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) props.chatRef.current?.focus(); }, []);

  const newest = turn?.id ?? null;
  const [wait] = useState(() => answerWait(newest));

  /* ---------------------------------------------------------------- moving inside the panel */
  /** What scrolls: the sheet, or the whole panel where the window is too low for both the head and the box. */
  const roll = () => (body.current && getComputedStyle(body.current).overflowY === "visible" ? props.chatRef.current : body.current);
  function toTop() { const s = roll(); if (s) s.scrollTop = 0; }
  function go(next: Pane) {
    const b = roll();
    if (b) left.current[pane.kind] = { top: b.scrollTop, from: document.activeElement instanceof HTMLElement ? document.activeElement : null };
    setPane(next);
  }
  const back = () => setPane((p) => (p.kind === "turn" && p.from === "past" ? { kind: "past" } : SHEET));
  const paneKey = pane.kind === "turn" ? `turn:${pane.id}` : pane.kind;
  const shown = useRef(paneKey);
  useLayoutEffect(() => {
    const b = body.current;
    if (!b || shown.current === paneKey) return;
    const from = shown.current.split(":")[0];
    shown.current = paneKey;
    const was = left.current[pane.kind];
    // Back on the sheet or the list: the same line, with the focus on what was pressed there.
    if ((pane.kind === "sheet" && from !== "sheet") || (pane.kind === "past" && from === "turn")) {
      const s = roll();
      if (s) s.scrollTop = was?.top ?? 0;
      const again = was?.from?.isConnected ? was.from : was?.from?.dataset.turn ? b.querySelector<HTMLElement>(`[data-turn="${CSS.escape(was.from.dataset.turn)}"]`) : null;
      const now = document.activeElement;
      if (open && (now === document.body || now?.hasAttribute("data-back"))) (again ?? b).focus({ preventScroll: true });
      return;
    }
    toTop();
    b.querySelector<HTMLElement>("[data-back]")?.focus({ preventScroll: true });
  }, [paneKey, pane.kind, open]);
  // Another place, another sheet. The answer that stands there is an old one: neither news nor the one waited for.
  const place = `${props.zoneId ?? ""}:${props.bedId ?? ""}:${props.label}`;
  const at = useRef(place);
  useEffect(() => {
    if (at.current === place) return;
    at.current = place;
    wait.move(newest);
    setPane(SHEET); setFailed(null); setActed(false); setGone(false); setSaid(""); toTop();
  }, [place]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------------------------------------------------------- a question on its way */
  /** The answer being checked again. */
  const checking = useRef<string | null>(null);
  useEffect(() => {
    if (sending) {
      wait.ask(sending, newest);
      setFailed(null); setActed(false); setGone(false); setPane(SHEET); setSaid("");
      toTop();
      // The question pressed has left its place: the focus goes to the sheet, where the answer will be read.
      const now = document.activeElement;
      if (open && (now === document.body || now?.matches(":disabled"))) body.current?.focus({ preventScroll: true });
      return;
    }
    // It came back without an answer: the question stays on the sheet with what went wrong.
    const back = wait.end(newest, !!props.error);
    if (back !== null) setFailed(back);
  }, [sending]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new answer is read from its top.
  useEffect(() => {
    const came = wait.look(newest);
    if (came === "same" || !newest) return;
    setFailed(null);
    toTop();
    // Moving to another place changes the answer too; only the one waited for is announced.
    if (came === "awaited" && open) setSaid(L("답이 나왔습니다.", "The answer is ready."));
    // A recheck that rewrote the answer put a new one in its place, under the hand that asked for it.
    const before = turn?.stateReview?.previous_response_id;
    if (open && before && (checking.current === before || checked?.id === before) && document.activeElement === document.body) body.current?.focus({ preventScroll: true });
  }, [newest, open]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Sends a question. Its text moves from the box to the sheet, and comes back to the box when no answer does. */
  function send(text: string) {
    const sent = text.trim();
    if (!sent || busy) return;
    const written = question.trim() === sent;
    if (written) setQuestion("");
    void props.onAsk(sent).then((ok) => { if (!ok && written) setQuestion((q) => (q.trim() ? q : sent)); });
  }

  /* ---------------------------------------------------------------- checking an answer again */
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) { wasBusy.current = true; return; }
    if (!wasBusy.current) return;
    wasBusy.current = false;
    const id = checking.current;
    checking.current = null;
    if (id && !props.error) { setChecked({ id, at: new Date().toISOString() }); setSaid(L("다시 확인했습니다.", "Rechecked.")); }
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const checkedAt = checked && turn && (turn.responseId === checked.id || turn.stateReview?.previous_response_id === checked.id) ? checked.at : null;

  /* ---------------------------------------------------------------- an answer opened from elsewhere */
  const focus = props.focusResponseId ?? null;
  useEffect(() => {
    if (!open || !focus) return;
    const t = turns.find((x) => x.responseId === focus);
    setGone(!t);
    setPane(!t || t.id === turn?.id ? SHEET : { kind: "turn", id: t.id, from: "sheet" });
  }, [open, focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Closing hands the focus back to the button in sight that opened the panel.
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    const now = document.activeElement;
    // What was pressed elsewhere keeps the focus; what had it in here is out of sight now.
    if (!closed || (now && now !== document.body && !now.closest("#farm-chat"))) return;
    [...document.querySelectorAll<HTMLElement>('[aria-controls="farm-chat"]')].find((b) => b.offsetParent !== null)?.focus();
  }, [open]);

  /* ---------------------------------------------------------------- what there is to show */
  const past = pastTurns(turns, turn?.id);
  const replaced = replacedIds(turns);
  const here = [...props.history].filter((t) => t.id !== turn?.id && past.some((p) => p.id === t.id) && !(t.responseId && replaced.has(t.responseId))).reverse();
  const elsewhere = past.filter((t) => !here.some((h) => h.id === t.id));
  const pressed = pane.kind === "turn" ? turns.find((t) => t.id === pane.id) : undefined;
  const placeName = (t: AdvisorTurn) => props.placeOf?.(t) ?? askedAt(t, zoneLabel);
  const zoneIds = snapshot ? [...new Set(snapshot.metrics.map((m) => m.zoneId).filter((z): z is string => !!z))] : [];
  const about = props.zoneId ? [props.zoneId] : zoneIds;
  const sensors = snapshot?.metrics.filter((m) => !props.zoneId || m.zoneId === props.zoneId).length ?? 0;
  const machines = machineCount(snapshot?.actuators.filter((a) => !props.zoneId || a.zoneId === props.zoneId) ?? []);
  const readAt = snapshot ? shortStamp(latestObservedAt(snapshot.metrics)) : null;
  const held = snapshot ? heldZones(snapshot.alerts, about) : [];
  const guides = useMemo(() => guidesToPick(props.sources, props.farmId), [props.sources, props.farmId, props.lang]);
  const chosen = guidesOf(guides, sourceIds);
  const subject = props.label.replace(/,\s*(?=\d+단)/, " ");
  const empty = !turn && !sending && !failed;
  // The question already on the sheet, answered or not, is asked again from the sheet itself.
  const asked = [sending, ...(pane.kind === "sheet" && !sending ? [failed ?? turn?.userMessage?.content] : [])];
  const spot = { zoneId: props.zoneId, bedId: props.bedId, tier: Number(props.label.match(/(\d+)단|tier (\d+)/)?.slice(1).find(Boolean)) || null };
  const suggestions = recorded ? answered(recorded, spot, props.lang, props.suggestions, (q) => ({ id: q, label: questionLabel(q), question: q })) : props.suggestions;
  const nothingHere = recorded && demoNote(recorded, spot, props.lang, zoneLabel);
  const offers = pane.kind === "photo" || pane.kind === "sources" ? [] : suggestions.filter((s) => !asked.includes(s.question));
  const rowsOf = (list: AdvisorTurn[], from: "sheet" | "past") => <PastList turns={list} questionLabel={questionLabel} zoneLabel={zoneLabel} placeOf={props.placeOf} onOpen={(t) => go({ kind: "turn", id: t.id, from })} {...(from === "past" ? { words, setWords } : {})} />;
  const answer = (t: AdvisorTurn, earlier: boolean) => (
    <AnswerCard
      key={t.id} turn={t} turns={turns} busy={busy} past={earlier} now={now} checkedAt={earlier ? null : checkedAt}
      question={questionLabel(t.userMessage?.content ?? "")} place={placeName(t)} zoneLabel={zoneLabel}
      onReview={props.onReview} onRecheck={(id) => { checking.current = id; setActed(true); props.onRecheck(id); }} onAsk={send}
      onOpenLibrary={props.onOpenLibrary} onOpenSource={props.onOpenSource}
    />
  );
  const why = props.error ? troubleText(props.error) : "";
  const trouble = acted && why ? <p className="con-chat-failed is-line" role="alert"><span lang={foreign(why)}>{why}</span></p> : null;
  const paneHead = (title: ReactNode, note?: ReactNode) => (
    <div className="con-chat-pane">
      <button type="button" className="con-btn" data-back onClick={back}><FarmIcon name="back" />{L("뒤로", "Back")}</button>
      <h3>{title}</h3>{note && <small>{note}</small>}
    </div>
  );

  return (
    <section
      id="farm-chat" ref={props.chatRef} className="fm-chat con-chat" role={props.whole ? "main" : undefined} aria-label={L("AI 상담", "Ask AI")} hidden={!open} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); props.onClose(); } }}
    >
      <header className="con-chat-head">
        <h2>{L("AI 상담", "Ask AI")}</h2>
        {past.length > 0 && <button type="button" className="con-btn" aria-pressed={pane.kind === "past"} onClick={() => { if (pane.kind === "past") { back(); return; } setWords(""); go({ kind: "past" }); }}>{L("지난 상담", "Earlier")} <b>{past.length}</b></button>}
        <button type="button" className="con-btn is-icon" aria-label={L("상담 닫기", "Close Ask AI")} title={L("상담 닫기", "Close Ask AI")} onClick={props.onClose}><FarmIcon name="close" /></button>
        <p>
          <b>{subject}</b>
          <span className={snapshot && !connected ? "is-warn" : undefined}>
            {!snapshot ? (connected ? L("최신 값을 받는 중", "Getting the latest readings") : L("최신 값을 받지 못함", "Latest readings unavailable"))
              : !connected ? L(`수신 끊김, ${readAt} 값`, `No link, values of ${readAt}`)
              : L(`${readAt} 기준`, `As of ${readAt}`)}
          </span>
        </p>
      </header>

      <div className="con-chat-body" ref={body} tabIndex={-1}>
        {pane.kind === "past" ? (
          <>
            {paneHead(L("지난 상담", "Earlier answers"), L(`${past.length}건`, String(past.length)))}
            {past.length ? rowsOf(past, "past") : <p className="con-chat-none">{L("지난 상담이 없습니다.", "No earlier answers.")}</p>}
          </>
        ) : pane.kind === "turn" && pressed ? (
          <>
            {paneHead(placeName(pressed), shortStamp(pressed.recordedAt ?? null))}
            {answer(pressed, true)}
          </>
        ) : pane.kind === "photo" ? (
          <>
            {paneHead(L("사진 확인", "Photo check"))}
            <PhotoPane photo={photo} farmConsent={props.farmConsent} busy={busy} onOpenSettings={props.onOpenSettings} onOpenSource={props.onOpenSource} onAsk={(q) => { setPane(SHEET); send(q); }} />
          </>
        ) : pane.kind === "sources" ? (
          <>
            {paneHead(L("이번 질문에 쓸 자료", "Guides for this question"), chosen.length ? L(`${chosen.length}건 고름`, `${chosen.length} chosen`) : undefined)}
            {trouble}
            <SourcePicker guides={guides} chosen={sourceIds} setChosen={setSourceIds} loading={props.sourceLoading} onOpenSource={props.onOpenSource} onOpenLibrary={props.onOpenLibrary} />
          </>
        ) : (
          <>
            {sending && (
              <article className="con-chat-answer is-pending" aria-label={L("보낸 질문", "Question sent")}>
                <h3 className="con-chat-q" lang={foreign(questionLabel(sending))} title={questionLabel(sending) !== sending ? sending : undefined}>{questionLabel(sending)}</h3>
                <Working since={sending} />
              </article>
            )}
            {!sending && failed && (
              <article className="con-chat-answer is-pending" aria-label={L("답을 받지 못한 질문", "Question without an answer")}>
                <h3 className="con-chat-q" lang={foreign(questionLabel(failed))} title={questionLabel(failed) !== failed ? failed : undefined}>{questionLabel(failed)}</h3>
                {props.unread ? <p className="con-chat-note" role="status">{L("답은 저장됐습니다. 상담 목록을 다시 받는 중입니다.", "The answer is saved. The list is being read again.")}</p>
                  : <p className="con-chat-failed" role="alert"><b>{L("답을 받지 못했습니다.", "No answer came back.")}</b>{why && !nothingHere && <span lang={foreign(why)}>{why}</span>}</p>}
                {/* Asked again, a saved answer would be written twice. */}
                {!props.unread && <div className="con-chat-state"><p /><div>
                  {/* A typed question is back in the box already. */}
                  {question.trim() !== failed.trim() && <button type="button" className="con-btn" onClick={() => { setQuestion(failed); setFailed(null); input.current?.focus(); }}>{L("고쳐 쓰기", "Edit")}</button>}
                  <button type="button" className="con-btn" disabled={busy} onClick={() => send(failed)}>{L("다시 묻기", "Ask again")}</button>
                </div></div>}
              </article>
            )}
            {!sending && !failed && trouble}
            {gone && <p className="con-chat-none" role="status">{L("찾는 답변은 남아 있지 않습니다. 같은 질문을 다시 하면 새로 답합니다.", "That answer is no longer kept. Ask the same question for a new one.")}</p>}
            {empty && (
              <div className="con-chat-empty">
                {held.map((z) => <p key={z} className="con-chat-held" role="note"><b>{L(`${zoneLabel(z)} 조작 보류`, `${zoneLabel(z)} on hold`)}</b>{L("재배실 온도 센서 경보가 풀릴 때까지 이 구역 설비 조작을 보류합니다. 센서 재보정은 할 수 있습니다.", "Equipment in this zone is on hold until the room temperature sensor alert clears. The sensor itself can be recalibrated.")}</p>)}
                <h3>{L("물을 수 있는 것", "What you can ask")}</h3>
                <dl>
                  <div><dt>{L("지금 상태", "Right now")}</dt><dd>{snapshot ? L(`센서 ${sensors}개와 설비 ${machines}대의 최신 값을 읽고 답합니다.`, `Reads the latest values of ${sensors} sensors and ${machines} devices.`) : L("센서와 설비의 최신 값을 읽고 답합니다.", "Reads the latest sensor and device values.")}</dd></div>
                  <div><dt>{L("재배 방법", "How to grow")}</dt><dd>{L("자료실의 재배 자료를 찾아 근거 번호와 함께 답합니다.", "Finds the growing guides and numbers its sources.")}</dd></div>
                  <div><dt>{L("설비 조절", "Equipment")}</dt><dd>{L("바꿀 내용을 만들어 보여 주고, 확인한 뒤에만 실행합니다.", "Drafts a change and runs it only after you review it.")}</dd></div>
                </dl>
                <ModuleTag id="rag" />
                <ModuleTag id="qact" />
              </div>
            )}
            {turn && answer(turn, false)}
            {here.length > 0 && <section className="con-chat-earlier"><h3>{L("이 자리의 지난 상담", "Asked here before")}</h3>{rowsOf(here.slice(0, 4), "sheet")}</section>}
            {empty && !here.length && elsewhere.length > 0 && <section className="con-chat-earlier"><h3>{L("다른 자리의 지난 상담", "Asked elsewhere")}</h3>{rowsOf(elsewhere.slice(0, 3), "sheet")}</section>}
          </>
        )}
      </div>

      <Composer
        inputRef={input} suggestions={offers} note={pane.kind === "sheet" ? nothingHere : null} rows={pane.kind === "sheet" && (empty || !!sending || !!failed)} showTitles={props.lang === "ko"} busy={busy}
        question={question} setQuestion={setQuestion} onSend={send}
        chosen={chosen.length ? chosen : sourceIds.length ? [{ id: "*", name: L("고른 자료", "Chosen guides") }] : []}
        onDrop={(id) => { const s = chosen.find((c) => c.id === id); setSourceIds((ids) => (s ? ids.filter((x) => !s.documentIds.includes(x)) : [])); }}
        photoOpen={pane.kind === "photo"} sourcesOpen={pane.kind === "sources"}
        onPhoto={() => (pane.kind === "photo" ? back() : go({ kind: "photo" }))}
        onSources={() => { if (pane.kind === "sources") { back(); return; } go({ kind: "sources" }); if (!props.sources.length) { setActed(true); props.loadSources(); } }}
      />
      <p className="con-sr" role="status">{sending ? L("답을 쓰고 있습니다.", "Writing the answer.") : said}</p>
    </section>
  );
}
