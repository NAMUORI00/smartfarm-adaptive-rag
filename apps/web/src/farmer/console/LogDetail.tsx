import { useState } from "react";
import type { ReactNode, RefObject } from "react";
import { acknowledgeOperationCase } from "../../api";
import { groupOperationCaseEvidence } from "../../operation-cases";
import type { AdvisorTurn, Approval } from "../../types";
import type { PatrolEvent } from "../../video-api";
import { sourcesLine } from "../answer-diff";
import { eventText, feedTitle } from "../camera-feeds";
import { FarmIcon } from "../FarmIcon";
import { useMedia } from "../FeedMedia";
import { backendText, L, place, term } from "../i18n";
import { metricPrecision } from "../sensor-links";
import { shortStamp, stamp } from "../time-format";
import { CaseFile, EvidenceList, SeenButton, StepLine } from "./CaseCard";
import { changedAt, earlier, reached, stretchOf } from "./change-effect";
import type { Stretch } from "./change-effect";
import { LineChart } from "./charts";
import { answerBasis, basisParts } from "./chat-basis";
import { checkId, foundText } from "./field-check";
import { useFieldChecks } from "./FieldCheck";
import { ageText, alertName, firstAlert, incidentName, incidentState, incidentSteps, incidentWith, lastAction, metricName, openIncidents, recurrence, recurrenceText, ruleText, sameSensor, severityWord, sinceText, spanOf, stoppedBy, stoppedText } from "./incidents";
import type { AlertRecord, Incident } from "./incidents";
import { answerHead, around, changeBefore, readingsOf, sameMachine } from "./log-detail";
import { plainTitle } from "./library-model";
import { cropRecords, latestFirst, plants, seenAgain, spotOf } from "./log-rows";
import type { CropRecord, LogRow } from "./log-rows";
import { askedValue, capital, changeResult, changeText, draftedByAi, lasted, stateWord } from "./log-words";
import { notApplied } from "./work-change";
import { history as samplesOf, sensorInDoubt, zoneSlot } from "./readings";
import { kindIcon, kindWord } from "./RecentEvents";
import { foreign } from "./tongue";
import type { ConsoleScreenProps } from "./types";

type Tone = LogRow["tone"];
/** What every screen gets, with the alerts already read as incidents. */
export type DetailScreen = ConsoleScreenProps & { incidents: Incident[] };
type Screen = DetailScreen;

/* ------------------------------------------------------- shared pieces */
/** What the row is, where, and how it stands; then what can be done from here. */
function Head({ row, title, state, when, heading, children }: { row: LogRow; title: string; state?: { word: string; tone: Tone } | null; when: ReactNode; heading: RefObject<HTMLHeadingElement | null>; children?: ReactNode }) {
  return (
    <header className="con-log-d-head">
      <p className="con-log-d-kind"><FarmIcon name={kindIcon(row.kind)} />{kindWord(row.kind)}<b>{row.where}</b></p>
      <h3 ref={heading} tabIndex={-1} lang={foreign(title)}>{title}</h3>
      <p className="con-log-d-when">{state && <b className={`is-${state.tone}`}>{state.word}</b>}<span>{when}</span></p>
      {children && <div className="con-log-d-acts">{children}</div>}
    </header>
  );
}

/** Name and value, one fact a line. A fact that is not on record is left out, not filled in. */
function Facts({ rows }: { rows: ([string, ReactNode] | null | false)[] }) {
  const kept = rows.filter((r): r is [string, ReactNode] => !!r && !!r[1]);
  return kept.length ? <dl className="con-log-facts">{kept.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl> : null;
}

/** The readings on either side of a moment, drawn only where the farm's record covers it and the sensor was not in doubt. */
function ReadingsAround({ p, zoneId, keys, moment, mark, stretch, quiet = false }: { p: Screen; zoneId: string; keys: string[]; moment: string; mark: string; /** For a change: the same machine's changes on either side of it. */ stretch?: Stretch; /** Say nothing when there is nothing to draw. */ quiet?: boolean }) {
  const [cursor, setCursor] = useState<number | null>(null);
  const zone = p.layout.zones.findIndex((z) => z.id === zoneId);
  const alerts = p.snapshot?.alerts ?? [];
  const drawn = keys.flatMap((key) => {
    const metric = p.snapshot?.metrics.find((m) => m.key === key && m.zoneId === zoneId);
    if (!metric) return [];
    const all = samplesOf(p.snapshot, zoneId, key);
    // A sensor in doubt is drawn only up to where the doubt began; without that time, not at all.
    const doubt = sensorInDoubt(metric, alerts);
    const since = doubt ? openIncidents(p.incidents).find((i) => i.kind === "sensor_health" && i.zoneId === zoneId && i.metric === key)?.openedAt ?? all[0]?.time ?? moment : null;
    const range = p.thresholds.find((t) => t.metric === key);
    return [{ key, metric, doubt, first: all[0]?.time ?? null, range, seen: around(all, moment, earlier(since, stretch?.until ?? null), stretch?.from ?? null) }];
  });
  const seen = drawn.filter((d) => d.seen);
  const first = drawn.map((d) => d.first).filter((t): t is string => !!t).sort()[0] ?? null;
  // Only where the next change is what ends the record: an hour and a half on, or past the last reading, it cut nothing.
  const cut = stretch?.until && Date.parse(stretch.until) <= Date.parse(moment) + 90 * 60_000 ? stretch.until : null;
  if (!drawn.length || (quiet && !seen.length)) return null;
  return (
    <section className="con-log-d-part">
      <h4>{L("앞뒤 측정값", "Readings around it")}{seen.length > 0 && <small><i className="con-log-markkey" aria-hidden="true" />{shortStamp(moment)} {mark}</small>}</h4>
      {seen.map((d) => {
        const digits = metricPrecision(d.key), unit = d.metric.unit ? ` ${d.metric.unit}` : "", s = d.seen!;
        const say = (v: number) => `${v.toFixed(digits)}${unit}`;
        return (
          <figure key={d.key} className="con-log-reading">
            <figcaption>
              <b>{metricName(d.key) ?? term(d.metric.label)}</b>
              <span>
                {s.before ? <>{L("직전", "Before")} <em>{say(s.before.value)}</em> <time dateTime={s.before.time}>{shortStamp(s.before.time)}</time></> : stretch?.from && L("직전 값 받지 못함", "Before: not received")}{" "}
                {s.after ? <>{L("뒤", "After")} <em>{say(s.after.value)}</em> <time dateTime={s.after.time}>{shortStamp(s.after.time)}</time></> : cut && L("뒤 값 받지 못함", "After: not received")}
              </span>
            </figcaption>
            <LineChart
              compact title={`${place(p.zoneLabel(zoneId))} ${metricName(d.key) ?? term(d.metric.label)}`} unit={unit} digits={digits} height={150}
              series={[{ id: zoneId, label: place(p.zoneLabel(zoneId)), slot: zoneSlot(Math.max(0, zone)), points: s.points }]}
              lower={d.range?.lower ?? null} upper={d.range?.upper ?? null} t0={s.t0} t1={s.t1} cursor={cursor} onCursor={setCursor} marks={[{ id: "moment", at: moment, label: mark }]}
            />
          </figure>
        );
      })}
      {!!cut && seen.length > 0 && <p className="con-log-d-none">{L(`${shortStamp(cut)}에 다음 변경이 있어, 그 전까지 받은 값만 보입니다.`, `The next change was at ${shortStamp(cut)}; only readings from before it are shown.`)}</p>}
      {drawn.filter((d) => d.doubt && !d.seen).map((d) => <p key={d.key} className="con-log-d-none"><b>{metricName(d.key) ?? term(d.metric.label)}</b>{L("센서 확인", "Check sensor")}</p>)}
      {!seen.length && drawn.some((d) => !d.doubt) && <p className="con-log-d-none">{first ? L(`이때의 측정값은 남아 있지 않습니다. 기록은 ${shortStamp(first)}부터입니다.`, `No readings are kept from this time. The record starts at ${shortStamp(first)}.`) : L("측정값 기록이 없습니다.", "No readings on record.")}</p>}
    </section>
  );
}

/* --------------------------------------------------------------- alerts */
/** A short table of records. A line that has a record of its own is one button from edge to edge. */
function Lines({ title, count, head, rows, onSelect }: { title: string; count?: number; head: [string, string, string]; rows: { id: string | null; at: ReactNode; text: ReactNode; result: ReactNode; tone?: Tone }[]; onSelect: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <section className="con-log-d-part">
      <h4>{title}{count !== undefined && <small>{L(`${count}건`, String(count))}</small>}</h4>
      <div className="con-log-lines" role="table" aria-label={title}>
        <div role="row" className="con-log-lines-head">{head.map((h) => <span role="columnheader" key={h}>{h}</span>)}</div>
        {shown.map((r, i) => (
          <div role="row" key={r.id ?? i} className={r.id ? "is-link" : undefined}>
            <span role="cell">{r.at}</span>
            <span role="cell" className="is-text">{r.id ? <button type="button" onClick={() => onSelect(r.id!)}>{r.text}</button> : r.text}</span>
            <span role="cell" className={r.tone ? `is-${r.tone}` : undefined}>{r.result}</span>
          </div>
        ))}
      </div>
      {rows.length > 5 && <button type="button" className="con-log-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? L("접기", "Show fewer") : L(`${rows.length - 5}건 더 보기`, `${rows.length - 5} more`)}</button>}
    </section>
  );
}

/** Marks every alert of an incident that still stands as seen. What failed is told beside the button, and nothing is marked here until the farm has said so. */
export function useSeen(farmId: Screen["farmId"], onSeen: (occurrenceId: string, at: string) => void) {
  const [state, setState] = useState<{ id: string; busy: boolean; text: string } | null>(null);
  async function mark(i: Incident) {
    setState({ id: i.id, busy: true, text: "" });
    try {
      for (const r of i.alerts.filter((a) => a.open && !a.acknowledged)) {
        if (!r.case) throw new Error(L("이 경보의 처리 기록을 아직 받지 못했습니다. 잠시 뒤 다시 누르세요.", "The handling record of this alert has not arrived yet. Press again shortly."));
        const c = await acknowledgeOperationCase(farmId, r.case.incidentId);
        onSeen(r.occurrenceId, c.acknowledgedAt ?? new Date().toISOString());
      }
      setState({ id: i.id, busy: false, text: L("확인을 남겼습니다. 풀릴 때까지 목록에 남습니다.", "Marked as seen. It stays listed until it clears.") });
    } catch (e) { setState({ id: i.id, busy: false, text: `${L("확인을 남기지 못했습니다.", "Could not mark it as seen.")} ${e instanceof Error ? backendText(e.message) : ""}`.trim() }); }
  }
  return { mark, of: (i: Incident) => (state?.id === i.id ? state : null) };
}

function AlertDetail({ row, i, p, seen, onSelect, heading }: { row: LogRow; i: Incident; p: Screen; seen: ReturnType<typeof useSeen>; onSelect: (id: string) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  const state = incidentState(i), mark = seen.of(i);
  const back = recurrence(i, p.incidents), past = sameSensor(i, p.incidents), stopped = p.snapshot ? stoppedBy(i, p.snapshot, p.connected) : null;
  const item = p.brief.find((b) => b.alertId && i.alerts.some((r) => r.open && r.alertId === b.alertId)) ?? null;
  const metric = p.snapshot?.metrics.find((m) => m.key === i.metric && m.zoneId === i.zoneId) ?? null;
  const cases = i.alerts.flatMap((r) => (r.case ? [r.case] : [])), evidence = groupOperationCaseEvidence(cases.flatMap((c) => c.evidence));
  const check = useFieldChecks(p.farmId).find((c) => c.id === checkId(i)) ?? null;
  const deviceKey = i.zoneId && i.kind === "sensor_health" && i.metric === "air_temperature_c" ? `${i.zoneId}:air_temperature_sensor_reset` : null;
  return (
    <>
      <Head row={row} heading={heading} title={incidentName(i)} state={state} when={sinceText(i)}>
        {i.open && item && item.go !== "ask" && <button type="button" className="fm-primary" onClick={() => p.openBrief(item)}>{item.todo}</button>}
        {!(i.open && item) && deviceKey && p.layout.devices.some((d) => d.key === deviceKey) && <button type="button" className="con-btn" onClick={() => p.go.device(deviceKey)}>{L("센서 열기", "Open the sensor")}</button>}
        {i.open && (!i.acknowledged || mark) && <SeenButton busy={!!mark?.busy} seen={i.acknowledged} onSeen={() => void seen.mark(i)} />}
        {i.open && item?.ask && <button type="button" className="con-btn" onClick={() => p.go.ask(item.ask!, item.askAt)}><FarmIcon name="advisor" />{L("AI에게 묻기", "Ask AI")}</button>}
        {!(i.open && item) && i.metric && i.zoneId && metric && <button type="button" className="con-btn" onClick={() => p.go.reading(i.metric!, i.zoneId!)}>{L("측정값 열기", "Open the reading")}</button>}
        <span role="status" className="con-log-d-said">{mark?.text ?? ""}</span>
      </Head>
      <div className="con-log-d-part"><StepLine steps={incidentSteps(i)} /></div>
      {i.open && i.alerts.length === 1 && <div className="con-log-d-part is-text"><p>{backendText(i.lead.text)}</p></div>}
      <Facts rows={[
        !!stopped && [L("보류한 것", "On hold"), stoppedText(stopped)],
        i.open && i.kind === "sensor_health" && !!metric && [L("센서가 보낸 값", "Value sent"), L(`${Number(metric.value).toFixed(metricPrecision(metric.key))} ${metric.unit}, 판단에 쓰지 않음`, `${Number(metric.value).toFixed(metricPrecision(metric.key))} ${metric.unit}, not used`)],
        !!back && [L("재발", "Recurrence"), recurrenceText(back)],
        !!check && [L("현장 점검", "On-site check"), <>{foundText(check, metric?.unit ?? "")}<time dateTime={check.at}>{shortStamp(check.at)}</time></>],
      ]} />
      {i.alerts.length > 1 && (
        <Lines title={L("감지 기록", "Detections")} count={i.alerts.length} head={[L("감지", "Detected"), L("내용", "What"), L("상태", "State")]} onSelect={onSelect}
          rows={i.alerts.map((r: AlertRecord) => ({ id: null, at: shortStamp(r.openedAt), text: <><b>{capital(ruleText(r.rule)) || alertName(r)}</b> <em className={r.open ? `is-${r.severity === "critical" ? "danger" : "attention"}` : undefined}>{severityWord(r.severity)}</em><small>{backendText(r.text)}</small></>, result: r.open ? (r.acknowledged ? L("확인함", "Seen") : L("미확인", "Not seen")) : L(`${lasted(spanOf(r))} 뒤 해소`, `cleared after ${lasted(spanOf(r))}`), tone: r.open && !r.acknowledged ? (r.severity === "critical" ? "danger" : "attention") : undefined }))} />
      )}
      {i.zoneId && i.metric && <ReadingsAround key={i.id} p={p} zoneId={i.zoneId} keys={[i.metric]} moment={i.openedAt} mark={L("감지", "detected")} quiet />}
      {i.actions.length > 0 && (
        <Lines title={L("한 일", "Changes made")} count={i.actions.length} head={[L("시각", "Time"), L("변경", "Change"), L("결과", "Result")]} onSelect={onSelect}
          rows={i.actions.map((a) => { const done = p.approvals.find((x) => x.id === a.proposalId), end = done ? changeResult(done) : null; return { id: done ? `control-${done.id}` : null, at: shortStamp(a.executedAt ?? a.createdAt), text: <b>{changeText(a.target, a.requestedValue)}</b>, result: end?.word ?? "-", tone: end?.tone }; })} />
      )}
      <Lines title={past.some((x) => Date.parse(x.openedAt) > Date.parse(i.openedAt)) ? L("같은 센서의 다른 경보", "Other alerts of this sensor") : L("같은 센서의 지난 경보", "Earlier alerts of this sensor")} count={past.length} head={[L("감지", "Detected"), L("내용", "What"), L("이어진 시간", "Lasted")]} onSelect={onSelect}
        rows={past.map((x) => { const did = lastAction(x); return { id: `alert-${x.id}`, at: shortStamp(x.openedAt), text: <><b>{incidentName(x)}</b>{did && <small>{changeText(did.target, did.requestedValue)}</small>}</>, result: x.open ? ageText(x) : lasted(spanOf(x)), tone: x.open ? incidentState(x).tone : undefined }; })} />
      {evidence.length > 0 && <section className="con-log-d-part"><h4>{L("근거", "Evidence")}</h4><EvidenceList groups={evidence} onOpen={(id) => p.go.library(id)} /></section>}
      <CaseFile key={`file-${i.id}`} farmId={p.farmId} cases={cases} />
    </>
  );
}

/* ------------------------------------------------------- device changes */
function ControlDetail({ row, a, p, onSelect, heading }: { row: LogRow; a: Approval; p: Screen; onSelect: (id: string) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  const before = changeBefore(a, p.approvals), end = changeResult(a), v = a.verification, key = `${a.zoneId ?? ""}:${a.target}`;
  const isSensor = a.target === "air_temperature_sensor_reset";
  const linked = a.alertOccurrenceId ? incidentWith(p.incidents, a.alertOccurrenceId) : null;
  const others = sameMachine(a, p.approvals);
  // The machine taking the value and the room coming back are told apart: the first is a reply, the second takes time.
  const applied = reached(a);
  const reply = a.status === "waiting" || a.status === "rejected" ? null
    : a.executionStatus === "failed" || a.status === "failed" ? L("실패", "Failed") : v?.outcome === "device_pending" ? L("응답 대기", "Awaiting reply") : v?.outcome === "mismatch" ? L("요청과 다른 값", "A different value") : applied ? L("요청대로 적용", "Applied as asked") : null;
  const recovery = !applied || v?.outcome === "device_pending" || v?.outcome === "mismatch" ? null
    : v?.outcome === "recovery_pending" ? L(`지켜보는 중${a.executedAt ? `, 적용 뒤 ${lasted(Date.now() - Date.parse(a.executedAt))}` : ""}`, `Watching${a.executedAt ? `, ${lasted(Date.now() - Date.parse(a.executedAt))} after it was applied` : ""}`)
    : v?.outcome === "resolved" ? L("회복 확인", "Recovered") : v?.outcome === "unrecovered" ? L("회복 안 됨", "Not recovered") : v?.outcome === "unavailable" ? L("판단할 기록 부족", "Not enough record to judge")
    : linked ? null : L("이 변경과 관련된 경보 없음", "No alert linked to this change");
  const reason = a.reason && a.reason !== "운영자가 선택한 설비 조절" && !/critical|warning|recipe/.test(a.reason) ? backendText(a.reason) : null;
  const watch = v && (v.outcome === "recovery_pending" || v.outcome === "resolved" || v.outcome === "unrecovered" || v.outcome === "unavailable");
  return (
    <>
      <Head row={row} heading={heading} title={changeText(a.target, askedValue(a), a.device)} state={end} when={stamp(a.createdAtIso)}>
        {p.layout.devices.some((d) => d.key === key) && <button type="button" className="con-btn" onClick={() => p.go.controls(key)}><FarmIcon name="controls" />{isSensor ? L("센서 열기", "Open the sensor") : L("설비 열기", "Open the device")}</button>}
      </Head>
      {!isSensor && (
        <div className="con-log-change">
          <span><small>{L("변경 전", "Before")}</small>{before ? capital(stateWord(before.target, askedValue(before))) : L("기록 없음", "No record")}{before && <small>{L(`${shortStamp(before.createdAtIso)}에 바꾼 값`, `as set ${shortStamp(before.createdAtIso)}`)}</small>}</span>
          <FarmIcon name="chevron" />
          <span className="is-after"><small>{L("요청한 값", "Asked for")}</small>{capital(stateWord(a.target, askedValue(a)))}<small>{shortStamp(a.createdAtIso)}</small></span>
        </div>
      )}
      <Facts rows={[
        [L("장치 응답", "Device reply"), reply && <>{reply}{(watch ? a.executedAt : v?.checkedAt ?? a.executedAt) && <time dateTime={(watch ? a.executedAt : v?.checkedAt ?? a.executedAt)!}>{shortStamp(watch ? a.executedAt : v?.checkedAt ?? a.executedAt)}</time>}</>],
        a.status === "failed" || a.executionStatus === "failed" ? [L("실패 이유", "Why it failed"), a.failureReason ? notApplied(a.failureReason) : L("기록 없음", "No record")] : null,
        [L("환경 회복", "Recovery"), recovery && <>{recovery}{watch && v?.checkedAt && v.outcome !== "recovery_pending" && <time dateTime={v.checkedAt}>{shortStamp(v.checkedAt)}</time>}</>],
        [L("누가", "By"), a.status === "waiting" ? L("AI 제안, 허용 대기", "AI proposal, awaiting approval") : draftedByAi(a) ? (a.status === "rejected" ? L("AI 제안, 작업자 거절", "AI proposal, rejected by the operator") : L("AI 제안, 작업자 허용", "AI proposal, allowed by the operator")) : L("작업자 직접", "The operator, by hand")],
        !!reason && [L("이유", "Reason"), reason],
        !!linked && [L("이어진 경보", "Linked alert"), <button type="button" className="con-link" onClick={() => onSelect(`alert-${linked.id}`)}>{incidentName(linked)}</button>],
      ]} />
      {a.zoneId && a.createdAtIso && a.target && <ReadingsAround key={a.id} p={p} zoneId={a.zoneId} keys={readingsOf(a.target)} moment={changedAt(a)!} mark={applied ? L("변경", "changed") : L("요청", "asked for")} stretch={stretchOf(a, p.approvals)} />}
      <Lines key={`same-${a.id}`} title={isSensor ? L("이 센서의 다른 재보정", "Other recalibrations of this sensor") : L("이 설비의 다른 변경", "Other changes to this device")} count={others.length} head={[L("시각", "Time"), L("요청", "Asked for"), L("결과", "Result")]} onSelect={onSelect}
        rows={others.map((x) => { const e = changeResult(x); return { id: `control-${x.id}`, at: shortStamp(x.createdAtIso), text: <b>{capital(stateWord(x.target, askedValue(x)))}</b>, result: e.word, tone: e.tone }; })} />
    </>
  );
}

/* -------------------------------------------------------------- answers */
function AnswerDetail({ row, t, p, heading }: { row: LogRow; t: AdvisorTurn; p: Screen; heading: RefObject<HTMLHeadingElement | null> }) {
  const head = t.assistantMessage?.content ? answerHead(t.assistantMessage.content) : null;
  const basis = answerBasis(t);
  // Named as guides: the page or section a passage came from is in the answer itself.
  const guides = [...new Set(basis.guides.map((g) => plainTitle(g.title)))];
  const review = t.stateReview?.status;
  return (
    <>
      <Head row={row} heading={heading} title={row.text} state={t.status === "error" || review === "stale" || review === "needs_confirmation" ? { word: row.result, tone: "attention" } : null} when={<>{stamp(t.recordedAt)}, {row.by}{foreign(head?.text ?? "") === "ko" && L("", ", in Korean")}</>}>
        <button type="button" className="fm-primary" onClick={() => p.go.answer(t)}>{L("답변 열기", "Open the answer")}</button>
      </Head>
      {row.text !== t.userMessage.content && <Facts rows={[[L("질문", "Question"), <span lang={foreign(t.userMessage.content)}>{t.userMessage.content}</span>]]} />}
      {t.status === "error" ? <div className="con-log-d-part is-text"><p>{backendText(t.error) || L("답을 받지 못했습니다.", "No answer arrived.")}</p></div>
        : head?.text && <section className="con-log-d-part is-text is-ai"><h4 lang={foreign(head.title ?? "")}>{head.title ?? L("답", "Answer")}</h4><p lang={foreign(head.text)}>{head.text}</p></section>}
      <Facts rows={[[L("근거", "Sources"), basisParts(basis).join(", ") || L("없음", "None")], guides.length > 0 && [L("쓴 자료", "Guides used"), <span lang={foreign(guides[0])}>{sourcesLine(guides)}</span>]]} />
    </>
  );
}

/* -------------------------------------------------------------- cameras */
/** The frame a record rests on, outlined where the thing was seen. */
function Shot({ p, e, path, name }: { p: Screen; e: PatrolEvent; path: string; name: string }) {
  const { url, failed } = useMedia(p.farmId, path), box = e.analysis?.box;
  return (
    <figure className="con-log-shot">
      {url ? <img src={url} alt={L(`${name} 화면`, `Frame: ${name}`)} /> : <p role="status">{failed ? L("장면을 받지 못했습니다.", "The frame did not arrive.") : L("장면을 받는 중입니다.", "Receiving the frame.")}</p>}
      {url && box && box.length === 4 && <i className={e.status === "resolved" ? undefined : "is-open"} style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${box[2] * 100}%`, height: `${box[3] * 100}%` }} aria-hidden="true" />}
      {e.synthetic && <figcaption>{L("예시 영상", "Example video")}</figcaption>}
    </figure>
  );
}
function CameraDetail({ row, e, p, heading }: { row: LogRow; e: PatrolEvent; p: Screen; heading: RefObject<HTMLHeadingElement | null> }) {
  const feed = p.feeds?.find((f) => f.id === e.camera_id), again = seenAgain(e), frame = e.analysis?.frame_urls?.[0];
  const last = e.last_seen_at ?? e.created_at, bed = e.bed_id ? p.layout.beds.find((b) => b.id === e.bed_id) : null;
  const name = feed ? feedTitle(feed) : "", closed = e.status === "resolved" ? e.history?.[e.history.length - 1] : null;
  return (
    <>
      <Head row={row} heading={heading} title={row.text} state={{ word: row.result, tone: row.tone }} when={shortStamp(e.created_at)}>
        <button type="button" className="fm-primary" onClick={() => p.go.camera(e.camera_id)}>{L("카메라 열기", "Open the camera")}</button>
      </Head>
      {frame && <Shot p={p} e={e} path={frame} name={row.text} />}
      {eventText(e) && <section className="con-log-d-part is-text is-ai"><h4>{L("AI 판독", "AI reading")}</h4><p>{eventText(e)}</p></section>}
      <Facts rows={[
        !!name && [L("카메라", "Camera"), name],
        !!bed && [L("베드", "Bed"), place(bed.label)],
        [L("처음 보임", "First seen"), shortStamp(e.created_at)],
        again > 0 && [L("다시 보임", "Seen again"), L(`${again}번, 마지막 ${shortStamp(last)}`, `${again} ${again === 1 ? "time" : "times"}, last ${shortStamp(last)}`)],
        !!closed && [L("닫은 때", "Closed"), shortStamp(closed.at)],
      ]} />
    </>
  );
}

/* ---------------------------------------------------------------- crops */
function CropDetail({ row, r, p, onSelect, heading }: { row: LogRow; r: CropRecord; p: Screen; onSelect: (id: string) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  const c = r.cycle, all = cropRecords([c]).sort(latestFirst), e = r.event;
  const day = (at: string) => stamp(at).slice(0, 10), fixes = e?.corrects ? all.find((x) => x.event?.id === e.corrects) ?? null : null, fixed = e ? all.find((x) => x.event?.corrects === e.id) ?? null : null;
  const named = term(c.cultivar), crop = term(c.crop);
  return (
    <>
      <Head row={row} heading={heading} title={`${r.what} ${r.result === "-" ? "" : r.result}`.trim()} when={r.dateOnly ? day(r.at) : stamp(r.at)}>
        <button type="button" className="con-btn" onClick={() => p.go.harvest(c.bed_id, c.tier)}><FarmIcon name="bed" />{L("베드 열기", "Open the bed")}</button>
      </Head>
      <Facts rows={[
        [L("작물", "Crop"), named && crop && named !== crop ? `${crop}, ${named}` : named || crop],
        r.dateOnly || !e ? null : [L("정식", "Planted"), c.planted_on ? L(`${day(`${c.planted_on.slice(0, 10)}T00:00:00+09:00`)}, ${plants(c.initial_count)}`, `${day(`${c.planted_on.slice(0, 10)}T00:00:00+09:00`)}, ${plants(c.initial_count)}`) : null],
        [L("지금 남은 포기", "Plants left"), plants(c.remaining_count)],
        !!e?.recorded_at && stamp(e.recorded_at) !== stamp(r.at) && [L("적은 때", "Written"), stamp(e.recorded_at)],
        !!fixes && [L("정정한 기록", "Corrects"), <><button type="button" className="con-link" onClick={() => onSelect(fixes.id)}>{fixes.what} {fixes.result}</button><time dateTime={fixes.at}>{shortStamp(fixes.at)}</time></>],
        !!fixed && [L("정정됨", "Corrected"), <><button type="button" className="con-link" onClick={() => onSelect(fixed.id)}>{fixed.what} {fixed.result}</button><time dateTime={fixed.at}>{shortStamp(fixed.at)}</time></>],
        !!e?.note && [L("메모", "Note"), <span lang={foreign(e.note)}>{e.note}</span>],
      ]} />
      <Lines key={c.id} title={L(`${spotOf(c)}의 이번 재배 기록`, `This planting on ${spotOf(c)}`)} count={all.length} head={[L("날짜", "Date"), L("한 일", "Work"), L("결과", "Result")]} onSelect={onSelect}
        rows={all.map((x) => ({ id: x.id === r.id ? null : x.id, at: day(x.at).slice(2), text: <><b>{x.what}</b>{x.corrected && <small> {L("뒤에 정정됨", "corrected later")}</small>}</>, result: x.result }))} />
    </>
  );
}

/* ------------------------------------------------------------ the record */
/** The record behind a row. A row whose record has not arrived yet still says what the list knows. */
export function LogDetail({ row, p, seen, onSelect, heading }: { row: LogRow; p: DetailScreen; seen: ReturnType<typeof useSeen>; onSelect: (id: string) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  const id = row.id.slice(row.id.indexOf("-") + 1);
  if (row.kind === "alert") {
    const i = incidentWith(p.incidents, id);
    if (i) return <AlertDetail key={firstAlert(i).occurrenceId} row={row} i={i} p={p} seen={seen} onSelect={onSelect} heading={heading} />;
  } else if (row.kind === "control") {
    const a = p.approvals.find((x) => x.id === id);
    if (a) return <ControlDetail key={a.id} row={row} a={a} p={p} onSelect={onSelect} heading={heading} />;
  } else if (row.kind === "ai") {
    const t = p.turns.find((x) => x.id === id);
    if (t) return <AnswerDetail key={t.id} row={row} t={t} p={p} heading={heading} />;
  } else if (row.kind === "camera") {
    const e = p.cameraRecords.find((x) => x.id === id);
    if (e) return <CameraDetail key={e.id} row={row} e={e} p={p} heading={heading} />;
  } else {
    const r = cropRecords(p.cycles).find((x) => x.id === row.id);
    if (r) return <CropDetail key={r.id} row={row} r={r} p={p} onSelect={onSelect} heading={heading} />;
  }
  return <Head row={row} heading={heading} title={row.text} state={{ word: row.result, tone: row.tone }} when={row.dateOnly ? stamp(row.at).slice(0, 10) : stamp(row.at)} />;
}
