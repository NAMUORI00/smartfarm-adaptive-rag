import "./console/brief.css";
import { useEffect, useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { getOperationMetrics } from "../api";
import type { CropCycle, FarmLayout } from "../farm-spatial";
import type { Approval, FarmId, OperationCase, OperationMetrics } from "../types";
import type { BriefItem } from "./ai-brief";
import { toClipboard } from "./clipboard";
import { lasted } from "./console/brief-lines";
import { Missing, NoteBox, PrintSheet, ShiftSheet, SignBoxes } from "./console/BriefSheet";
import { useFieldChecks } from "./console/FieldCheck";
import { countText, fitLines, handoverSections, handoverText, harvestRows, hoursRange, newRows, noteTyped, readHandover, readingsNote } from "./console/handover-record";
import type { HandoverRow, HandoverSection, HandoverSource } from "./console/handover-record";
import { unreadNote, unreadText, unreadWord } from "./console/record-state";
import type { RecordKind, RecordStates } from "./console/record-state";
import { useKept } from "./console/use-kept";
import { FarmIcon } from "./FarmIcon";
import { L, term } from "./i18n";
import { refText } from "./RefNote";
import { standingAlerts, weekChanges, weekSummary } from "./report-lines";
import type { SinceItem } from "./since-summary";
import { shortStamp } from "./time-format";
import { latestObservedAt } from "./workspace-state";

/** The lists each paper is made from. */
const HANDOVER: readonly RecordKind[] = ["cases", "changes", "crops", "camera", "answers"], WEEK: readonly RecordKind[] = ["cases", "changes", "crops"];

/** On screen the line stands above the record; the same sentence goes into the copied text and onto the paper. */
const Lacking = ({ note }: { note: string }) => (note ? <p className="con-stale" role="status"><span><b>{L("빠진 기록 있음", "Records missing")}</b>{" "}{note}</span></p> : null);

/** The parts read before anything else stand open; a long list says its one fact and opens on demand. */
const opensByItself = (s: HandoverSection) => s.id === "alerts" || s.id === "checks" || s.id === "left" || s.id === "done" || s.rows.length <= 3;

/**
 * The shift handover: one record of the period, the same on screen, as copied
 * text and on paper. "인계 완료" keeps the list as the last handover on this
 * device, and the next one marks the lines that were not in it.
 */
export function HandoverNote({ farmId, since, items, sinceLabel, hours, onHours, source: farm = null, records, loading = false }: {
  farmId: FarmId;
  since: SinceItem[];
  /** The whole briefing, alerts marked as seen included: an open alert is handed over until it clears. */
  items: BriefItem[];
  sinceLabel: string;
  hours: 12 | 24;
  onHours: (hours: 12 | 24) => void;
  /** The farm's records of the period. Without them the note keeps to what the briefing itself holds. */
  source?: HandoverSource | null;
  /** Which of the farm's lists have come: one that did not is never handed over as empty. */
  records: RecordStates;
  loading?: boolean;
}) {
  const note = useKept(`farmer.handoverText.${farmId}`), last = useKept(`farmer.handoverMemo.${farmId}`), memo = note.raw ?? "";
  const previous = useMemo(() => readHandover(last.raw), [last.raw]);
  const [said, setSaid] = useState<{ what: "copied" | "handed" | "failed"; text: string } | null>(null);
  const [, redraw] = useState(0);
  const memoId = useId(), noteId = useId();
  const range = hoursRange(hours), checks = useFieldChecks(farmId), source = farm && { ...farm, checks };
  const sections = handoverSections(source, since, items, range, records), missing = unreadNote(records, HANDOVER, "handover");
  const fresh = newRows(sections, previous);
  useEffect(() => {
    if (!said || said.what === "failed") return;
    const id = window.setTimeout(() => setSaid(null), 4000);
    return () => window.clearTimeout(id);
  }, [said]);
  function handOver() {
    const at = new Date().toISOString();
    setSaid(last.set(JSON.stringify({ at, ids: sections.flatMap((s) => s.rows.map((r) => r.id)) }))
      ? { what: "handed", text: L(`${shortStamp(at)}에 인계 완료로 남겼습니다.`, `Kept as handed over at ${shortStamp(at)}.`) }
      : { what: "failed", text: L("이 기기에 저장하지 못했습니다.", "Could not be saved on this device.") });
  }
  function copy() {
    const text = handoverText(sections, { farmName: source?.farmName, range, memo, missing, note: readingsNote(source, source?.snapshot ? latestObservedAt(source.snapshot.metrics) : null) });
    void toClipboard(text).then((done) => setSaid(done
      ? { what: "copied", text: L("전체 내용을 복사했습니다.", "The whole record is copied.") }
      : { what: "failed", text: L("복사하지 못했습니다.", "Could not copy.") }));
  }
  if (loading) return <section className="con-brief" aria-label={L("교대 인수인계", "Shift handover")}><p className="con-brief-none" role="status">{L("농장 값을 받는 중입니다.", "Receiving farm data.")}</p></section>;
  return (
    <section className="con-brief con-brief-hand" aria-label={L("교대 인수인계", "Shift handover")}>
      <div className="con-brief-period">
        <div className="con-seg" role="group" aria-label={L("넘길 기간", "Period")}>
          {([12, 24] as const).map((h) => <button type="button" key={h} aria-pressed={hours === h} onClick={() => onHours(h)}>{L(`최근 ${h}시간`, `Last ${h} h`)}</button>)}
        </div>
        <p>{sinceLabel}{previous && <span>{L(`지난 인계 ${shortStamp(previous.at)}`, `Last handover ${shortStamp(previous.at)}`)}</span>}</p>
        {source && !source.snapshot && <p>{readingsNote(source, null)}</p>}
      </div>
      <Lacking note={missing} />
      {sections.map((s) => <Part key={s.id} section={s} fresh={fresh} />)}
      <div className="con-brief-memo">
        <h3><label htmlFor={memoId}>{L("메모", "Note")}</label></h3>
        <textarea id={memoId} aria-describedby={noteId} rows={3} maxLength={400} value={memo} onChange={(e) => note.set(noteTyped(memo, e.target.value, note.latest() ?? ""))} placeholder={L("다음 근무자에게 남길 말", "For the next shift")} />
        <p className="con-brief-source" id={noteId} role="status">{note.saved && last.saved
          ? L("메모와 인계 완료 표시는 이 기기에 저장됩니다.", "The note and the handover mark are kept on this device.")
          : <strong>{L("이 기기에 저장하지 못했습니다. 이 창을 닫으면 메모가 사라집니다.", "Could not be saved on this device. The note is lost when this page closes.")}</strong>}</p>
      </div>
      <div className="con-brief-foot">
        {said && <p className={said.what === "failed" ? "is-failed" : undefined}>{said.text}</p>}
        <button type="button" className="fm-primary" onClick={handOver}>{L("인계 완료", "Handed over")}</button>
        <button type="button" className="con-btn" onClick={copy}><FarmIcon name={said?.what === "copied" ? "check" : "copy"} />{L("복사", "Copy")}</button>
        {/* Drawn again first, so the sheet carries the minute it was printed in. */}
        <button type="button" className="con-btn" onClick={() => { flushSync(() => redraw((n) => n + 1)); window.print(); }}><FarmIcon name="print" />{L("인쇄", "Print")}</button>
      </div>
      <p className="con-sr" role="status">{said?.text}</p>
      <ShiftSheet source={source} sections={sections} range={range} memo={memo} missing={missing} ranges={records.ranges} />
    </section>
  );
}

function Part({ section: s, fresh }: { section: HandoverSection; fresh: Set<string> }) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const id = useId();
  const open = choice ?? opensByItself(s);
  const count = <span className="con-brief-part-count con-num">{countText(s.id, s.rows.length, s.unread)}</span>;
  // A part with nothing in it is one line; there is nothing to open.
  if (!s.rows.length) return <section className="con-brief-part is-none"><h3><span>{s.title}{s.summary && <small> {s.summary}</small>}</span>{count}</h3></section>;
  const news = s.rows.filter((r) => fresh.has(r.id)).length;
  return (
    <section className={`con-brief-part ${open ? "is-open" : ""}`}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setChoice(!open)}>
          <span>{s.title}{(s.lacks || s.summary || (!open && news > 0)) && <small> {[s.lacks, s.summary, !open && news > 0 && L(`새로 ${news}건`, `${news} new`)].filter(Boolean).join(", ")}</small>}</span>
          {count}
          <FarmIcon name="chevron" />
        </button>
      </h3>
      {open && <ul id={id}>{s.rows.map((r) => <Line key={r.id} row={r} fresh={fresh.has(r.id)} />)}</ul>}
    </section>
  );
}

function Line({ row: r, fresh }: { row: HandoverRow; fresh: boolean }) {
  const detail = [r.at && shortStamp(r.at), r.detail].filter(Boolean).join(", ");
  return (
    <li className={`is-${r.tone}`}>
      <p>
        <strong>{r.text}</strong>
        {r.example && <em className="con-tag is-info">{L("예시", "Example")}</em>}
        {fresh && <em className="con-tag">{L("새로", "New")}</em>}
        {(r.mark || detail) && <span className="con-num">{r.mark && <b>{r.mark}</b>}{r.mark && detail && " "}{detail}</span>}
      </p>
      {r.state && <span className="con-brief-part-state">{r.state}</span>}
    </li>
  );
}

/** Table rows one printed page holds beside its head, note and signatures (print.css). */
const WEEK_ROWS = 20;

/** A week on one page: recorded counts only, printable. */
export function WeeklyReport({ farmId, layout, cycles, cases, approvals, records, onBack, back, loading = false }: {
  farmId: FarmId; layout: FarmLayout | null; cycles: CropCycle[]; cases: OperationCase[]; approvals: Approval[]; onBack: () => void; back: string;
  /** Which of the farm's lists have come. What did not is not counted, on the screen or on the signed paper. */
  records: RecordStates;
  /** The farm's records are still on their way: nothing is counted before they arrive. */
  loading?: boolean;
}) {
  const [metrics, setMetrics] = useState<OperationMetrics | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let stop = false, again = 0;
    // One that did not come is asked for again while the report stands open.
    const missed = () => { if (!stop) { setState("error"); again = window.setTimeout(read, 10_000); } };
    const read = () => void getOperationMetrics(farmId, 168).then((r) => { if (stop) return; if (r.data) { setMetrics(r.data); setState("ready"); } else missed(); }, missed);
    read();
    return () => { stop = true; window.clearTimeout(again); };
  }, [farmId]);
  const beds = layout?.beds ?? [];
  const zoneLabel = (id: string) => layout?.zones.find((z) => z.id === id)?.label ?? id;
  const week = weekSummary({ cycles, cases, approvals, beds });
  const standing = standingAlerts(cases);
  const changes = weekChanges(approvals, zoneLabel);
  const due = harvestRows({ beds, cycles }, Date.now(), 7);
  const dotted = (d: string) => d.replaceAll("-", ".");
  const period = `${dotted(week.from)}${L("~", " to ")}${dotted(week.to)}`;
  const farmName = layout?.farm?.name ?? null;
  // Minutes read as minutes up to two hours, as hours up to two days, then as days.
  const minutes = (v: number) =>
    v < 120 ? L(`${Math.round(v)}분`, `${Math.round(v)} min`)
    : v < 2880 ? L(`약 ${Math.round(v / 60)}시간`, `about ${Math.round(v / 60)} h`)
    : L(`약 ${(v / 1440).toFixed(1)}일`, `about ${(v / 1440).toFixed(1)} days`);
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const none = L("기록 없음", "No record");
  const times = metrics && [
    { name: L("경보 확인까지 (중앙값)", "Alert seen after (median)"), value: metrics.acknowledgeMedianMinutes },
    { name: L("변경 허용까지 (중앙값)", "Change allowed after (median)"), value: metrics.approvalMedianMinutes },
    { name: L("회복까지 (중앙값)", "Recovered after (median)"), value: metrics.recoveryMedianMinutes },
  ];
  /** A count from a list that has not come is no count. */
  const counted = (kind: RecordKind, name: string, value: string, note: string) => (records[kind] === "ready" ? { name, value, note } : { name, value: unreadWord(records[kind]), note: "" });
  const counts: { name: string; value: string; note: string }[] = [
    counted("crops", L("수확", "Harvest"), week.harvestCount ? `${week.harvestKg.toFixed(2)} kg` : none, week.harvestCount ? L(`${week.harvestCount}회, 베드 ${week.harvestBeds}곳`, `${count(week.harvestCount, "time", "times")}, ${count(week.harvestBeds, "bed", "beds")}`) : ""),
    counted("cases", L("새로 생긴 경보", "New alerts"), L(`${week.alerts}건`, `${week.alerts}`), week.cleared ? L(`풀린 경보 ${week.cleared}건`, `${week.cleared} cleared`) : ""),
    counted("cases", L("풀리지 않은 경보", "Alerts still open"), L(`${standing.count}건`, `${standing.count}`), standing.since ? L(`가장 오래된 것 ${lasted(standing.since)}`, `oldest: ${lasted(standing.since)}`) : ""),
    counted("changes", L("허용한 설비 변경", "Allowed changes"), L(`${week.controls}건`, `${week.controls}`), week.controls ? L(`적용 ${week.applied}건`, `${week.applied} applied`) : ""),
    ...(times?.some((t) => t.value !== null)
      ? times.map((t) => ({ name: t.name, value: t.value === null ? none : minutes(t.value), note: "" }))
      : [{ name: L("경보 확인, 변경 허용, 회복까지 걸린 시간", "Time to see, to allow, to recover"), value: state === "loading" ? L("집계 중", "Counting") : state === "error" ? unreadWord("failed") : none, note: "" }]),
  ];
  const fact = refText("report");
  const heads = {
    beds: [L("베드", "Bed"), L("횟수", "Times"), L("무게", "Weight")],
    due: [L("베드", "Bed"), L("작물과 예정일", "Crop and planned dates"), L("상태", "State")],
    changes: [L("시각", "Time"), L("구역", "Zone"), L("변경", "Change"), L("결과", "Result"), L("요청", "Asked")],
  };
  const byBed = week.byBed.map((b) => [b.label, String(b.count), `${b.kg.toFixed(2)} kg`]);
  const dueRows = due.map((r) => [r.text, r.detail, r.state]);
  const changeRows = changes.map((c) => [shortStamp(c.at), c.where, c.text, c.result, c.by]);
  const [bedMax, dueMax, changeMax] = fitLines([byBed.length, dueRows.length, changeRows.length], WEEK_ROWS - counts.length - (records.cases === "ready" && records.changes === "ready" && records.crops === "ready" ? 0 : 1), [], [3, 3, 3]);
  const noDue = unreadText("crops", records.crops) || L("일주일 안에 수확할 베드가 없습니다.", "No bed is due within a week."), noChange = unreadText("changes", records.changes) || L("이 기간 설비 변경이 없습니다.", "No equipment changes in this period.");
  const missing = unreadNote(records, WEEK, "report");
  return (
    <section className="con-view con-brief-week">
      <header className="con-head">
        <button type="button" className="con-btn" onClick={onBack}><FarmIcon name="back" />{back}</button>
        <h2>{L("주간 보고서", "Weekly report")}</h2>
        <span className="con-head-note con-num">{period}{farmName ? `, ${term(farmName)}` : ""}</span>
        <div className="con-head-tools">
          <button type="button" className="con-btn" disabled={loading} onClick={() => window.print()}><FarmIcon name="print" />{L("인쇄", "Print")}</button>
        </div>
      </header>
      <div className="con-body" role="region" tabIndex={0} aria-label={L("보고서 내용", "Report contents")}>
        {loading ? <p className="con-brief-week-none" role="status">{L("농장 기록을 받는 중입니다.", "Receiving farm records.")}</p> : <>
        <Lacking note={missing} />
        <div className="con-brief-week-grid">
          <section aria-labelledby="con-brief-week-counts">
            <h3 className="con-sub" id="con-brief-week-counts">{L("한 주 집계", "The week in counts")}</h3>
            <table className="con-table">
              <tbody>{counts.map((c) => <tr key={c.name}><th scope="row">{c.name}</th><td className="is-num"><strong>{c.value}</strong></td><td>{c.note}</td></tr>)}</tbody>
            </table>
          </section>
          <section aria-labelledby="con-brief-week-due">
            <h3 className="con-sub" id="con-brief-week-due">{L("수확할 베드", "Beds to harvest")}<small>{L("지난 것과 7일 안", "past due and within 7 days")}</small></h3>
            <Grid head={heads.due} rows={due.map((r) => [r.text, r.detail, r.tone === "attention" ? <span className="con-tag is-attention">{r.state}</span> : r.state])} none={noDue} />
          </section>
          {/* A week without a harvest is already said in the counts. */}
          {byBed.length > 0 && <section aria-labelledby="con-brief-week-beds">
            <h3 className="con-sub" id="con-brief-week-beds">{L("베드별 수확", "Harvest by bed")}</h3>
            <Grid head={heads.beds} rows={byBed} numbers={[1, 2]} />
          </section>}
          <section aria-labelledby="con-brief-week-changes">
            <h3 className="con-sub" id="con-brief-week-changes">{L("설비 변경", "Equipment changes")}</h3>
            <Grid head={heads.changes} rows={changeRows} none={noChange} />
          </section>
        </div>
        <p className="con-brief-week-end">{fact}</p>
        </>}
      </div>
      {!loading && <PrintSheet title={L("주간 보고서", "Weekly report")} farmName={farmName} period={period} note={L(`${shortStamp(new Date().toISOString())} 인쇄`, `Printed ${shortStamp(new Date().toISOString())}`)}>
        <Missing note={missing} />
        <table className="con-print-counts"><tbody>{counts.map((c) => <tr key={c.name}><th scope="row">{c.name}</th><td>{c.value}</td><td>{c.note}</td></tr>)}</tbody></table>
        {byBed.length > 0 && <PaperGrid title={L("베드별 수확", "Harvest by bed")} head={heads.beds} rows={byBed} max={bedMax} counter="곳" />}
        <PaperGrid title={L("수확할 베드", "Beds to harvest")} head={heads.due} rows={dueRows} none={noDue} max={dueMax} counter="곳" />
        <PaperGrid title={L("설비 변경", "Equipment changes")} head={heads.changes} rows={changeRows} none={noChange} max={changeMax} />
        <NoteBox title={L("특이 사항", "Remarks")} />
        <p className="con-print-end">{fact}</p>
        <SignBoxes names={[L("작성", "Written by"), L("확인", "Checked by")]} />
      </PrintSheet>}
    </section>
  );
}

function Grid({ head, rows, none, numbers = [] }: { head: string[]; rows: ReactNode[][]; none?: string; numbers?: number[] }) {
  if (!rows.length) return <p className="con-brief-week-none">{none}</p>;
  return (
    <table className="con-table">
      <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={numbers.includes(i) ? "is-num" : undefined}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, i) => <td key={i} className={numbers.includes(i) ? "is-num" : undefined}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

function PaperGrid({ title, head, rows, none, max, counter = "건" }: { title: string; head: string[]; rows: string[][]; none?: string; max: number; counter?: "건" | "곳" }) {
  const left = rows.length - max;
  return (
    <table className="con-print-lines">
      <caption>{title}</caption>
      {rows.length > 0 && <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>}
      <tbody>
        {rows.slice(0, max).map((r, n) => <tr key={n}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}
        {!rows.length && <tr><td>{none}</td></tr>}
        {left > 0 && <tr><td colSpan={head.length}>{L(`외 ${left}${counter}은 주간 보고서 화면에 있습니다.`, `${left} more on the weekly report screen.`)}</td></tr>}
      </tbody>
    </table>
  );
}
