import { useState } from "react";
import type { ReactNode } from "react";
import type { AdvisorTurn, ControlDraft, Evidence } from "../types";
import type { CiteRenderer } from "../AdvisorMarkdown";
import { groupAnswerEvidence } from "../evidence-library";
import { AiMark } from "./AiBrief";
import { farmWords } from "./ai-brief";
import { answerRevision, retrievalSummary, revisionSummary, revisionTally, unitChangeLabel, unitLabel } from "./answer-diff";
import { toClipboard } from "./clipboard";
import { answerState, citedNumbers, copyText, frameLine, inReadingOrder, languageRuns, listText, onlyUnits, pairMarks, plainMarks, planAnswer, sectionTitle, splitCites, standing, troubleText, zonesIn } from "./console/chat-answer";
import type { AnswerPlan, AnswerSection } from "./console/chat-answer";
import { CiteMark, Fold, InlineText, SheetText } from "./console/chat-marks";
import { askedAt, firstWritten, readTicks, toggleTick, writeTicks } from "./console/chat-past";
import { answerBasis, handOf, howWritten, madeFrom } from "./console/chat-basis";
import { basisAt, heldZones, isDocument, plainTimes, toldByTable, turnZones, usedReadings } from "./console/chat-readings";
import type { FarmNow } from "./console/chat-readings";
import { isLive, sourceLabel, SourceRow, sourceTarget } from "./console/chat-sources";
import type { NumberedSource } from "./console/chat-sources";
import { ReadingsUsed } from "./console/chat-used";
import { stateWord as machineState } from "./console/log-words";
import { foreign } from "./console/tongue";
import type { ReaderTarget } from "./DocReader";
import { FarmIcon } from "./FarmIcon";
import { backendText, getLang, josa, L, prose } from "./i18n";
import { ModuleTag } from "./ModuleTag";
import { RefNote } from "./RefNote";
import { methodLabel, routeText } from "./research-modules";
import { deviceShortLabel } from "./stage-cues";
import { Steps } from "./Steps";
import { shortStamp, stamp } from "./time-format";
import "./console/chat.css";

// The last step says what the research does, recheck only what depends on a
// changed value, without claiming a rewrite that may not have happened.
const answerSteps = () => [L("자료 찾기", "Find sources"), L("측정값 읽기", "Read sensors"), L("답 쓰기", "Write answer"), L("필요한 부분만 다시 확인", "Recheck only affected parts")];
// Pill ids stay Korean because the route methods are matched against them.
const ROUTE_METHODS = ["의미 검색", "낱말 검색", "관계 근거"] as const;

const store = () => { try { return window.localStorage; } catch { return null; } };

/**
 * One answer as a work sheet: the question, what it comes to, what to do on
 * site as a list that can be ticked, how the answer stands against the farm
 * now, the readings it used then and now, and its numbered sources. Everything
 * else the answer says folds under the heading it was given. A recheck that
 * rewrote parts of it says so on top, with the previous wording one press away.
 */
export function AnswerCard({ turn, turns, busy, onReview, onRecheck, onAsk, zoneLabel = (id) => id, onOpenLibrary, onOpenSource, now = null, question, place, past = false, checkedAt = null }: {
  turn: AdvisorTurn;
  turns: AdvisorTurn[];
  busy: boolean;
  onReview: (draft: ControlDraft) => void;
  onRecheck: (responseId: string) => void;
  /** Asks the same question again, against the readings of now. */
  onAsk?: (question: string) => void;
  zoneLabel?: (id: string) => string;
  /** Where the growing guides are managed. */
  onOpenLibrary?: () => void;
  /** Opens cited passages in the evidence reader, inside their documents. */
  onOpenSource?: (target: ReaderTarget) => void;
  /** The farm as it reads now; null before the first reply. */
  now?: FarmNow | null;
  /** The question as the screen words it. */
  question?: string;
  /** Where it was asked. */
  place?: string;
  /** An earlier answer, read back: nothing is run from it. */
  past?: boolean;
  /** When this answer was last checked against the farm at a person's request. */
  checkedAt?: string | null;
}) {
  const [showBefore, setShowBefore] = useState(false);
  const [ticks, setTicks] = useState(() => readTicks(store()));
  const [opened, setOpened] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState<boolean | null>(null);
  const asked = turn.userMessage?.content ?? "";
  const heading = question ?? asked;
  const titleId = `chat-q-${turn.id}`;
  const content = turn.assistantMessage?.content ?? "";
  // The server's own fixed lines read in the screen's language, times in farm time; the AI's text stays as written.
  const inFarmWords = (text: string) => plainMarks(plainTimes(text, turn).split("\n").map((line) => farmWords(line, zonesIn(line, zoneLabel))).join("\n"));
  const say = (text: string) => inFarmWords(text.split("\n").map((line) => prose(pairMarks(frameLine(line)))).join("\n"));
  const sayUnit = (text: string) => inFarmWords(backendText(text));

  const review = turn.stateReview ?? null;
  const groups = groupAnswerEvidence(turn.evidence);
  const again = onAsk && asked ? <button type="button" className="con-btn" disabled={busy} onClick={() => onAsk(asked)}>{L("다시 묻기", "Ask again")}</button> : null;
  const title = <h3 id={titleId} className="con-chat-q" lang={foreign(heading)} title={heading !== asked ? asked : undefined}>{heading}</h3>;

  // A reply that searched nothing (small talk, or the answer service being
  // unreachable) is a plain message: no sources, readings or state it never used.
  if (turn.status === "error" || (turn.retrieval.route?.mode === "conversation" && !groups.length && !review)) {
    const failed = turn.status === "error";
    const told = (turn.error && troubleText(turn.error)) || say(content) || L("답을 받지 못했습니다. 잠시 후 다시 물어보세요.", "No answer received. Ask again in a moment.");
    return (
      <article className="con-chat-answer" aria-labelledby={titleId} data-response={turn.responseId ?? undefined}>
        {title}
        {!failed && <p className="con-chat-by"><AiMark />{L("자료 검색 없이 씀", "Written without searching sources")}</p>}
        <p className={failed ? "con-chat-failed" : "con-chat-plain"} role={failed ? "alert" : undefined} lang={foreign(told)}>{told}</p>
        <div className="con-chat-state"><p><span>{L(`${shortStamp(turn.recordedAt ?? null)} 기록`, `Recorded ${shortStamp(turn.recordedAt ?? null)}`)}</span></p><div>{again}</div></div>
      </article>
    );
  }

  const state = answerState(turn);
  const blocked = state === "ask";
  const revision = answerRevision(turn, turns);
  // Numbered as one meets them reading down the answer; what the answer never points at comes after.
  const sources: NumberedSource[] = inReadingOrder(groups, turn.evidence, [content, ...(review?.units.map((u) => u.text) ?? [])].join("\n")).map((group, i) => ({ n: i + 1, group, document: isDocument(group) }));
  const live = sources.find((s) => isLive(s.group)) ?? null;
  const listed = sources.filter((s) => s !== live);
  const guides = listed.filter((s) => s.document).length;
  const used = usedReadings(turn, now);
  const restsOn = answerBasis(turn);
  const stands = standing(state, { moved: used?.moved ?? 0, blind: !!now && !now.connected, checked: !!checkedAt });
  const usedId = `chat-used-${turn.id}`;

  // The answer in the order a person needs it. Parts the server rewrites on a
  // recheck stand in its place once they were rewritten, or when they are all it wrote.
  const first = firstWritten(turn, turns);
  const inParts = review?.mode === "selective" && (!!revision || onlyUnits(turn));
  const parts = review?.units.filter((u) => u.id !== "evidence") ?? [];
  const evidenceUnit = review?.units.find((u) => u.id === "evidence") ?? null;
  const planOf = (text: string): AnswerPlan => {
    const plan = planAnswer(text, (s) => toldByTable(s.body, used));
    const show = (s: AnswerSection): AnswerSection => ({ ...s, title: sectionTitle(s), body: say(s.body) });
    return {
      lead: plan.lead && show(plan.lead),
      todo: plan.todo && { title: sectionTitle({ title: plan.todo.title, kind: "do" }), before: say(plan.todo.before), items: plan.todo.items.map(say), after: say(plan.todo.after) },
      open: plan.open.map(show),
      more: plan.more.map(show),
    };
  };
  const unitText = (id: string, text: string): AnswerSection => ({ title: unitLabel(id), kind: "other", body: sayUnit(text) });
  const plan: AnswerPlan = inParts ? { lead: null, todo: null, open: parts.map((u) => unitText(u.id, u.text)), more: [] } : planOf(content);
  const original = inParts && !onlyUnits(first) ? planOf(first.assistantMessage?.content ?? "") : null;
  const canCompare = !!revision && revision.units.some((u) => u.textChanged && u.before !== null);

  /** A guide opens in the reader, which shows what the AI read even where the guide itself is not kept; the readings are the table below. */
  function openSource(s: NumberedSource, at?: Evidence) {
    if (s === live) {
      const target = document.getElementById(usedId);
      target?.scrollIntoView({ block: "start", behavior: "auto" });
      target?.focus({ preventScroll: true });
      return;
    }
    if (s.document && onOpenSource) { onOpenSource(sourceTarget(turn, s.group, at)); return; }
    setOpened((now) => ({ ...now, [s.n]: true }));
    requestAnimationFrame(() => document.querySelector(`#farm-chat [data-source="${s.n}"]`)?.scrollIntoView({ block: "nearest" }));
  }
  // "[n]" in the answer is the n-th passage the AI was given; it shows as that passage's source number.
  const cite: CiteRenderer = (numbers, key) => {
    const marks = new Map<number, { s: NumberedSource; item: Evidence }>();
    for (const n of numbers) {
      const item = turn.evidence[n - 1];
      const s = item && sources.find((x) => x.group.passages.includes(item));
      if (s && !marks.has(s.n)) marks.set(s.n, { s, item });
    }
    if (!marks.size) return null;
    return (
      <span key={key} className="con-chat-cites">
        {" "}{[...marks.values()].map(({ s, item }) => <CiteMark key={s.n} n={s.n} name={L(`근거 ${s.n}: ${s === live ? "답할 때 읽은 값" : sourceLabel(s.group)}`, `Source ${s.n}: ${s === live ? "readings used" : sourceLabel(s.group)}`)} onPress={() => openSource(s, item)} />)}
      </span>
    );
  };
  const text = (body: string) => languageRuns(body).map((run, i) => <div key={i} className="con-chat-text" lang={foreign(run)}><SheetText body={run} cite={cite} /></div>);
  const section = (s: AnswerSection, key: string): ReactNode => <section key={key} className="con-chat-part">{s.title && <h4>{s.title}</h4>}{text(s.body)}</section>;

  const answerId = turn.responseId ?? turn.id;
  const done = ticks[answerId] ?? [];
  function tick(line: number) {
    const next = toggleTick(readTicks(store()), answerId, line);
    writeTicks(store(), next);
    setTicks(next);
  }
  const todoOf = (todo: NonNullable<AnswerPlan["todo"]>) => (
    <section className="con-chat-todo" aria-labelledby={`chat-do-${turn.id}`}>
      <h4 id={`chat-do-${turn.id}`}><span>{todo.title ?? L("할 일", "To do")}</span><small>{done.length}/{todo.items.length}</small></h4>
      {todo.before && text(todo.before)}
      <ul>
        {todo.items.map((item, i) => {
          const line = splitCites(item);
          return (
            <li key={i} className={done.includes(i) ? "is-done" : undefined}>
              <label lang={foreign(line.text)}><input type="checkbox" checked={done.includes(i)} onChange={() => tick(i)} /><span><InlineText text={line.text} /></span></label>
              {line.cites.length > 0 && cite(line.cites, `do${i}`)}
            </li>
          );
        })}
      </ul>
      {todo.after && text(todo.after)}
      <small className="con-chat-hint">{L("표시는 이 기기에만 남습니다.", "Ticks stay on this device.")}</small>
    </section>
  );

  const held = !past && now ? heldZones(now.alerts, turnZones(turn, [...new Set(now.metrics.map((m) => m.zoneId).filter((z): z is string => !!z))])) : [];
  const basis = basisAt(turn);
  const how = howWritten(turn, restsOn);
  const route = routeText(turn.retrieval.route, turn.assistantMessage?.searchPath ?? []);
  const searched = route.methods.join(" + ") || "의미 검색";
  const cited = citedNumbers([content, ...(original ? [first.assistantMessage?.content ?? ""] : [])].join("\n"));
  const isCited = (s: NumberedSource) => s.group.passages.some((p) => cited.has(turn.evidence.indexOf(p) + 1));
  // Sources the answer names come first; those it only had at hand fold under them.
  const named = listed.some(isCited) ? listed.filter(isCited) : listed;
  const spare = listed.filter((s) => !named.includes(s));
  const row = (s: NumberedSource) => (
    <SourceRow
      key={s.group.id} s={s} turn={turn} zoneLabel={zoneLabel} opened={!!opened[s.n]}
      onOpen={s.document && onOpenSource ? () => openSource(s) : undefined}
      onPeek={() => setOpened((now) => ({ ...now, [s.n]: !now[s.n] }))}
    />
  );

  async function copy() {
    const readings = (used?.rows ?? []).flatMap((r) => used!.zones.filter((z) => r.cells[z]).map((z) => {
      const c = r.cells[z];
      const value = c.doubt ? L(`센서 확인 (수신 ${c.then}${r.unit ? ` ${r.unit}` : ""})`, `check sensor (reads ${c.then}${r.unit ? ` ${r.unit}` : ""})`) : `${c.then}${r.unit ? ` ${r.unit}` : ""}`;
      return `${z ? `${zoneLabel(z)} ` : ""}${r.name} ${value}${c.moved ? L(`, 지금 ${c.now!.text}`, `, now ${c.now!.text}`) : ""}`;
    }));
    const ok = await toClipboard(copyText({ question: heading, place: place ?? askedAt(turn, zoneLabel), at: stamp(basis), plan, readings, done, sources: named.map((s) => sourceLabel(s.group)) }));
    setCopied(ok);
    window.setTimeout(() => setCopied(null), 2000);
  }

  return (
    <article className="con-chat-answer" aria-labelledby={titleId} data-response={turn.responseId ?? undefined}>
      {title}
      <p className="con-chat-by" title={how}>{handOf(turn, guides) === "ai" && <AiMark title={how} />}{madeFrom(turn, restsOn)}</p>

      {(revision && review && review.status !== "current") || blocked ? (
        <div className={`con-chat-revision ${blocked ? "is-warn" : ""}`} role={blocked ? "alert" : "status"}>
          <FarmIcon name={blocked ? "warning" : "compare"} />
          <span>{revision ? revisionSummary(revision) : L("상태가 변경되었습니다. 새로 질문하세요.", "Conditions have changed. Ask a new question.")}</span>
          {canCompare && <button type="button" className="con-chat-textbtn" aria-pressed={showBefore} onClick={() => setShowBefore((v) => !v)}>{showBefore ? L("수정 전 닫기", "Hide previous") : L("수정 전 보기", "Show previous")}</button>}
        </div>
      ) : null}

      {inParts ? parts.map((u) => {
        const unit = revision?.units.find((x) => x.id === u.id);
        const body = sayUnit(u.text);
        const before = showBefore && unit?.textChanged && unit.before !== null ? sayUnit(unit.before) : null;
        return (
          <section key={u.id} className={`con-chat-part ${unit?.textChanged ? "is-changed" : ""}`}>
            <h4><span>{unitLabel(u.id)}</span>{unit && <small className={unit.textChanged ? "is-ai" : undefined}>{unitChangeLabel(unit)}</small>}</h4>
            {before !== null && <p className="con-chat-before"><small>{L("수정 전", "Before")}</small><del lang={foreign(before)}>{before}</del></p>}
            <p className="con-chat-now" lang={foreign(body)}>{before !== null && <small>{L("수정 후", "After")}</small>}{body}</p>
          </section>
        );
      }) : plan.lead ? <section className="con-chat-part is-lead">{plan.lead.title && <h4>{plan.lead.title}</h4>}{text(plan.lead.body)}</section> : null}

      {held.map((z) => (
        <p key={z} className="con-chat-held" role="note"><b>{L(`${zoneLabel(z)} 조작 보류`, `${zoneLabel(z)} on hold`)}</b>{L("재배실 온도 센서 경보가 풀릴 때까지 이 구역 설비 조작을 보류합니다. 센서 재보정은 할 수 있습니다.", "Equipment in this zone is on hold until the room temperature sensor alert clears. The sensor itself can be recalibrated.")}</p>
      ))}

      {plan.todo && todoOf(plan.todo)}

      {!past && turn.controlDrafts.map((d) => (
        <section key={d.id} className="con-chat-draft">
          <h4>{L("설비 조정안", "Proposed change")}</h4>
          <p><b>{[d.zoneId ? zoneLabel(d.zoneId) : null, deviceShortLabel(d.target, d.target)].filter(Boolean).join(" ")}</b><strong>{machineState(d.target, d.value)}</strong></p>
          {d.rationale && <p lang={foreign(sayUnit(d.rationale))}>{sayUnit(d.rationale)}</p>}
          <button type="button" className="fm-primary" disabled={busy || blocked} onClick={() => onReview(d)}>{L("변경 내용 확인", "Review change")}</button>
          <small className="con-chat-hint">{blocked ? L("상태가 바뀌어 이 조정안은 쓸 수 없습니다. 새로 질문하세요.", "Conditions changed, so this proposal can no longer be used. Ask again.") : L("다음 화면에서 허용하기 전에는 실행되지 않습니다.", "Nothing runs until you allow it on the next screen.")}</small>
        </section>
      ))}

      {!inParts && plan.open.map((s, i) => section(s, `open${i}`))}

      <div className="con-chat-state">
        <p>
          {stands && <b className={stands.lamp === "warn" ? "is-warn" : undefined}><i className={`con-lamp is-${stands.lamp}`} aria-hidden="true" />{stands.word}</b>}
          <span>{stands?.since ? L(`${shortStamp(basis)} 이후`, `since ${shortStamp(basis)}`) : L(`${shortStamp(basis)} 기준`, `as of ${shortStamp(basis)}`)}</span>
          {checkedAt && <span>{L(`${shortStamp(checkedAt)} 다시 확인`, `rechecked ${shortStamp(checkedAt)}`)}</span>}
        </p>
        <div>
          {!past && turn.responseId && review && !blocked
            ? <button type="button" className="con-btn" aria-disabled={busy} title={L("최신 센서 값으로 이 답을 다시 확인합니다", "Recheck this answer against the latest sensor values")} onClick={() => { if (!busy) onRecheck(turn.responseId!); }}>{busy ? L("확인하는 중", "Checking") : L("다시 확인", "Recheck")}</button>
            : again}
          <button type="button" className="con-btn" onClick={() => void copy()}>{copied === null ? L("복사", "Copy") : copied ? L("복사함", "Copied") : L("복사 안 됨", "Not copied")}</button>
        </div>
      </div>

      <ReadingsUsed id={usedId} turn={turn} used={used} connected={now?.connected ?? false} zoneLabel={zoneLabel} mark={live && isCited(live) ? live.n : null} />

      {named.length > 0 && (
        <section className="con-chat-sources" aria-labelledby={`chat-src-${turn.id}`}>
          <h4 id={`chat-src-${turn.id}`}>{L(`근거 ${named.length}건`, `Sources (${named.length})`)}</h4>
          <ul>{named.map(row)}</ul>
        </section>
      )}
      {spare.length > 0 && <Fold title={L("함께 찾은 자료", "Also found")} note={L(`${spare.length}건`, String(spare.length))}><ul className="con-chat-spare">{spare.map(row)}</ul></Fold>}

      {plan.more.map((s, i) => <Fold key={`more${i}`} title={s.title ?? L("이어지는 내용", "More")}>{text(s.body)}</Fold>)}
      {original && (
        <Fold title={L("처음 쓴 답", "The first answer")} note={shortStamp(first.recordedAt ?? null)}>
          {[original.lead, ...original.open, ...original.more].filter((s): s is AnswerSection => !!s).map((s, i) => section(s, `was${i}`))}
          {original.todo && section({ title: original.todo.title, kind: "do", body: listText(original.todo) }, "wasdo")}
        </Fold>
      )}
      <Fold title={L("이 답을 만든 방법", "How this answer was made")}>
        <p>{how}</p>
        {heading !== asked && <p>{L("보낸 질문", "Question sent")}: <span lang={foreign(asked)}>{asked}</span></p>}
        {guides > 0 && route.methods.length > 0 && <p>{L(`근거를 찾은 방법: ${route.methods.join(", ")}.`, `Found with ${route.methods.map(methodLabel).join(", ").toLowerCase()}.`)} {route.note}</p>}
        {review?.mode === "selective" && (
          <>
            <p>{revision ? `${revisionTally(revision).replaceAll(" / ", ", ")}.` : L("센서 값이 바뀌면 그 값에 기대는 부분만 다시 씁니다.", "When a sensor value changes, only the parts that depend on it are written again.")}</p>
            <dl>
              {!inParts && parts.map((u) => <div key={u.id}><dt>{unitLabel(u.id)}</dt><dd lang={foreign(sayUnit(u.text))}>{sayUnit(u.text)}</dd></div>)}
              {evidenceUnit && (() => {
                const unit = revision?.units.find((x) => x.id === "evidence");
                return (
                  <div>
                    <dt>{L("읽은 측정값", "Readings used")}{unit && <small>{unitChangeLabel(unit)}</small>}</dt>
                    <dd>{showBefore && unit?.before && unit.textChanged && <del>{sayUnit(unit.before)}</del>}{sayUnit(evidenceUnit.text)}</dd>
                  </div>
                );
              })()}
            </dl>
          </>
        )}
        {onOpenLibrary && <button type="button" className="con-chat-textbtn" onClick={onOpenLibrary}>{L("자료실에서 자료 관리", "Manage guides in the library")}</button>}
        {/* How the answer was made, step by step: only with the module display on. */}
        <section className="fm-research-only">
          <Steps
            label={L("답변이 만들어진 순서", "How this answer was made")}
            items={answerSteps()}
            completed={revision ? 4 : 3}
            active={revision ? 3 : null}
            now={revision ? undefined : L("3/4 답변 작성 완료. 값이 바뀌면 해당 항목만 재확인", "3/4 Answer written. If values change, only affected parts are rechecked")}
          />
          <p>{retrievalSummary(turn)}</p>
          {/* A search that brought back no guide explains nothing about this answer. */}
          {guides > 0 && (
            <>
              <p>{L("검색 방법", "Search method")}: {ROUTE_METHODS.map((m) => `${methodLabel(m)} ${route.methods.includes(m) ? L("사용", "used") : L("안 씀", "not used")}`).join(", ")}</p>
              <ModuleTag id="qact" diagram={{ methods: route.methods }} live={L(`${searched}${josa(searched, "으로", "로")} 자료 ${guides}건을 찾았습니다.${route.note ? ` ${route.note}` : ""}`, `Found ${guides} ${guides === 1 ? "guide" : "guides"} with ${route.methods.map(methodLabel).join(" + ") || methodLabel("의미 검색")}.${route.note ? ` ${route.note}` : ""}`)} />
            </>
          )}
          {review?.mode === "selective" && (
            <ModuleTag
              id="sr"
              diagram={revision ? { changedUnits: revision.changed } : undefined}
              live={revision ? `${revisionTally(revision)}. ${revisionSummary(revision)}` : L("이 답은 세 부분으로 나뉘어 있습니다. 센서 값이 바뀌면 그 값에 기대는 부분만 다시 씁니다.", "This answer has three parts. When a sensor value changes, only the parts that depend on it are rewritten.")}
            />
          )}
          <ModuleTag id="rag" live={guides ? L(`재배 자료 ${guides}건을 번호로 붙였습니다. 번호를 누르면 원문 위치가 열립니다.`, `Numbered ${guides} cultivation ${guides === 1 ? "guide" : "guides"}. Tap a number to open the original passage.`) : L("관련 자료가 없어 측정값만으로 답했습니다.", "No related guides, so the answer uses sensor readings only.")} />
        </section>
      </Fold>

      {/인증|출하|규격|GAP|certif|shipping|grading|export standard/i.test(asked) && <RefNote kind="standards" compact />}
      {getLang() === "en" && <RefNote kind="translation" compact />}
    </article>
  );
}
