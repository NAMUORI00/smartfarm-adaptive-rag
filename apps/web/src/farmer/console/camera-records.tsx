import { Fragment, useEffect, useRef, useState } from "react";
import type { FarmId } from "../../types";
import type { PatrolEvent } from "../../video-api";
import { patrolBriefLines, patrolBriefSections } from "../../patrol-brief";
import { isCameraEvent } from "../camera-feeds";
import { patrolHistoryLabel } from "../camera-state";
import { FarmIcon } from "../FarmIcon";
import { useMedia } from "../FeedMedia";
import { L } from "../i18n";
import { shortStamp, stamp } from "../time-format";
import type { PatrolRuntime } from "../usePatrolEvents";
import { CloseButtons } from "./camera-closing";
import type { Closing } from "./camera-closing";
import { againText, closing as closingOf, lastSeen, listTrouble, outcomeWord, recordEvidence, recordStatus, recordText, recordTitle, seenAgain, seenByDay, sortRecords, spread } from "./camera-model";
import type { CameraItem } from "./camera-model";
import { Blank, SeenTimes, StateMark, Still, WaitButton } from "./camera-parts";

/** The records, and when the ones shown arrived if a later request brought nothing. */
export type KeptRecords = PatrolRuntime & { keptFrom: string | null };
/**
 * Every refresh empties the shared list until its answer is here, and a failed
 * one leaves it empty. What arrived last stays, so an open row does not close
 * under someone's hand once a minute.
 */
export function useKeptRecords(patrol: PatrolRuntime): KeptRecords {
  const last = useRef<{ events: PatrolEvent[]; at: string } | null>(null);
  useEffect(() => { if (patrol.status === "ready") last.current = { events: patrol.events, at: new Date().toISOString() }; }, [patrol.status, patrol.events]);
  const kept = patrol.status === "ready" || patrol.error?.includes("(404)") ? null : last.current;
  return kept ? { ...patrol, events: kept.events, keptFrom: kept.at } : { ...patrol, keptFrom: null };
}

/**
 * What a person should look at, as a control room's event list: most pressing
 * first, how often it came back, and the ways to close it on the row itself. A
 * row opens to the frames it rests on, the hours it came back at, and its history.
 */
export function CameraRecords({ farmId, patrol, items, closing, zoneLabel, onCamera, onAsk }: {
  farmId: FarmId;
  patrol: KeptRecords;
  items: CameraItem[];
  closing: Closing;
  zoneLabel: (id?: string | null) => string;
  onCamera: (id: string) => void;
  onAsk: (question: string, zoneId: string, bedId?: string | null) => void;
}) {
  const [closed, setClosed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // The list also comes anew by itself every minute; only a refresh someone asked for is shown on the button.
  const [asked, setAsked] = useState(false);
  useEffect(() => { if (patrol.status !== "loading") setAsked(false); }, [patrol.status]);
  const heading = useRef<HTMLHeadingElement>(null), had = useRef(false);
  const sorted = sortRecords(patrol.events);
  const rows = closed ? sorted.closed : sorted.open;
  const off = patrol.error?.includes("(404)") ?? false;
  const waiting = !patrol.events.length && (patrol.status === "loading" || patrol.status === "idle");
  // A row that was just closed leaves the list; the focus goes to the list's name instead of nowhere.
  useEffect(() => { if (had.current && document.activeElement === document.body) heading.current?.focus({ preventScroll: true }); }, [sorted.open.length]);
  // While the list of cameras does not come, the record still knows where it was seen.
  const cameraName = (e: PatrolEvent) => items.find((c) => c.id === e.camera_id)?.name ?? (e.zone_id ? zoneLabel(e.zone_id) : e.camera_id);
  const columns = closed
    ? [L("무엇", "What"), L("카메라", "Camera"), L("처음 본 시각", "First seen"), L("다시 보임", "Seen again"), L("마지막", "Last seen"), L("결과", "Result"), L("닫은 시각", "Closed")]
    : [L("무엇", "What"), L("카메라", "Camera"), L("처음 본 시각", "First seen"), L("다시 보임", "Seen again"), L("마지막", "Last seen"), L("상태", "State"), L("닫기", "Close")];
  return (
    <section className="con-camera-records" id="fm-patrol" aria-labelledby="fm-patrol-title" onFocus={() => { had.current = true; }} onBlur={(e) => { if (e.relatedTarget) had.current = false; }}>
      <header>
        <h3 id="fm-patrol-title" className="con-sub" ref={heading} tabIndex={-1}>{L("확인할 기록", "Records to check")}</h3>
        {patrol.events.length > 0 && (
          <div className="con-seg" role="group" aria-label={L("기록 거르기", "Filter records")}>
            <button type="button" aria-pressed={!closed} onClick={() => { setClosed(false); setOpenId(null); }}>{L(`열린 기록 ${sorted.open.length}`, `Open ${sorted.open.length}`)}</button>
            <button type="button" aria-pressed={closed} onClick={() => { setClosed(true); setOpenId(null); }}>{L(`닫은 기록 ${sorted.closed.length}`, `Closed ${sorted.closed.length}`)}</button>
          </div>
        )}
        {!off && <WaitButton className="con-btn" waiting={asked && patrol.status === "loading"} onClick={() => { setAsked(true); void patrol.reload(); }}><FarmIcon name="refresh" />{L("새로고침", "Refresh")}</WaitButton>}
      </header>
      {closing.error && <p className="con-camera-error" role="alert">{closing.error}</p>}
      {off ? <p className="con-camera-none">{L("카메라 확인 기록을 쓰지 않는 농장입니다.", "This farm keeps no camera check records.")}</p>
        : patrol.error ? <p className="con-camera-error" role="alert">{patrol.keptFrom ? L(`새 기록을 받지 못했습니다. ${shortStamp(patrol.keptFrom)}에 받은 목록입니다.`, `New records did not arrive. This list came at ${shortStamp(patrol.keptFrom)}.`) : listTrouble(patrol.error, "records")}</p>
        : waiting ? <p className="con-camera-none" role="status">{L("기록을 받는 중", "Loading records")}</p>
        : !rows.length && <p className="con-camera-none">{closed ? L("닫은 기록이 없습니다.", "No closed records.") : L("확인할 기록이 없습니다.", "Nothing to check.")}</p>}
      {rows.length > 0 && (
        <table className="con-table">
          <thead><tr>{columns.map((c, i) => <th key={c} scope="col" className={i === 3 ? "is-num" : undefined}>{c}</th>)}</tr></thead>
          <tbody>
            {rows.map((e) => {
              const open = openId === e.id, again = seenAgain(e), done = closingOf(e), evidence = recordEvidence(e);
              const toggle = () => setOpenId(open ? null : e.id);
              return (
                <Fragment key={e.id}>
                  <tr className={`is-link ${open ? "is-open" : ""}`} onClick={(ev) => { if (!(ev.target as HTMLElement).closest("button, a")) toggle(); }}>
                    <th scope="row">
                      <button type="button" className="con-camera-row" aria-expanded={open} aria-controls={`con-record-${e.id}`} onClick={toggle}>
                        {evidence.frames.length > 0 ? <span className="con-camera-thumb"><Still farmId={farmId} path={evidence.frames[0].path} clip={e.analysis?.video_url} at={evidence.frames[0].at} box={evidence.frames[0].box} state={closed ? "closed" : "check"} /></span> : <span className="con-camera-thumb is-none"><FarmIcon name="camera" /></span>}
                        <StateMark state={closed ? "closed" : "check"} />
                        <span>
                          {recordTitle(e)}
                          <small className="con-camera-sum"><span>{cameraName(e)}</span><span>{closed ? `${outcomeWord(e.outcome)}, ${shortStamp(done?.at)}` : [again === null ? "" : againText(again), L(`마지막 ${shortStamp(lastSeen(e))}`, `last ${shortStamp(lastSeen(e))}`)].filter(Boolean).join(", ")}</span></small>
                        </span>
                        <FarmIcon name="chevron" />
                      </button>
                    </th>
                    <td>{cameraName(e)}</td>
                    <td className="con-num">{shortStamp(e.created_at)}</td>
                    <td className="is-num">{again === null ? "-" : L(`${again}번`, `${again}`)}</td>
                    <td className="con-num">{shortStamp(lastSeen(e))}</td>
                    <td>{closed ? outcomeWord(e.outcome) : recordStatus(e.status)}</td>
                    <td className={closed ? "con-num" : undefined}>
                      <span className="con-camera-last">
                        {closed ? shortStamp(done?.at) : isCameraEvent(e) ? <CloseButtons event={e} closing={closing} /> : <span>{L("열어서 확인", "Open to check")}</span>}
                        <FarmIcon name="chevron" />
                      </span>
                    </td>
                  </tr>
                  {open && (
                    <tr className="con-camera-opened" id={`con-record-${e.id}`}>
                      <td colSpan={columns.length}>
                        <p className="con-camera-facts">
                          {!closed && <b>{recordStatus(e.status)}</b>}
                          <span>{[L(`처음 ${shortStamp(e.created_at)}`, `First ${shortStamp(e.created_at)}`), ...(closed ? [again === null ? "" : againText(again), L(`마지막 ${shortStamp(lastSeen(e))}`, `last ${shortStamp(lastSeen(e))}`)] : [])].filter(Boolean).join(", ")}</span>
                        </p>
                        {isCameraEvent(e)
                          ? <Sighting farmId={farmId} event={e} closed={closed} closing={closing} onCamera={onCamera} onAsk={onAsk} />
                          : <TestRecord farmId={farmId} event={e} closing={closing} />}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
      {rows.length > 0 && <p className="con-camera-none">{closed
        ? L("닫은 사람은 기록에 남지 않습니다.", "The record does not keep who closed it.")
        : L("닫을 때까지 목록에 남습니다. 자동으로 신고하거나 설비를 바꾸지 않습니다.", "A record stays until it is closed. Nothing is reported and no equipment is changed automatically.")}</p>}
    </section>
  );
}

function History({ event }: { event: PatrolEvent }) {
  const [all, setAll] = useState(false);
  const lines = [...event.history].reverse();
  const shown = all ? lines : lines.slice(0, 3);
  return (
    <div className="con-camera-history">
      <h4>{L("이력", "History")}<small>{L(`${lines.length}줄, 새것부터`, `${lines.length} lines, newest first`)}</small></h4>
      <ol>{shown.map((h, i) => <li key={`${h.at}${i}`}><time dateTime={h.at}>{shortStamp(h.at)}</time><span>{plain(patrolHistoryLabel(h.label))}</span></li>)}</ol>
      {lines.length > shown.length && <button type="button" className="con-link" onClick={() => setAll(true)}>{L("모두 보기", "Show all")}</button>}
    </div>
  );
}
/** Lines written by the server may join parts with a middle dot; the screen does not. */
const plain = (text: string) => text.replace(/([.!?])\s*·\s*/g, "$1 ").replaceAll(" · ", ", ").replaceAll("·", ", ");

function Sighting({ farmId, event, closed, closing, onCamera, onAsk }: { farmId: FarmId; event: PatrolEvent; closed: boolean; closing: Closing; onCamera: (id: string) => void; onAsk: (question: string, zoneId: string, bedId?: string | null) => void }) {
  const evidence = recordEvidence(event), days = seenByDay(event);
  const title = recordTitle(event);
  return (
    <div className="con-camera-detail">
      <div>
        <h4>{L("AI 판독", "AI reading")}</h4>
        <p>{recordText(event)}</p>
        {evidence.frames.length > 0 && (
          <div className="con-camera-frames">
            {spread(evidence.frames, 3).map((f, i) => <Still key={f.path} farmId={farmId} path={f.path} clip={event.analysis?.video_url} at={f.at} box={f.box} state={closed ? "closed" : "check"} alt={L(`${title} 근거 장면 ${i + 1}`, `Evidence frame ${i + 1} for ${title}`)} />)}
          </div>
        )}
        <span className="con-camera-more">
          {!closed && <CloseButtons event={event} closing={closing} />}
          <button type="button" className="con-btn" aria-label={L(`카메라 보기: ${title}`, `Open the camera: ${title}`)} onClick={() => onCamera(event.camera_id)}><FarmIcon name="camera" />{L("카메라 보기", "Open the camera")}</button>
          {event.ask && event.zone_id && <button type="button" className="con-btn" aria-label={L(`AI에게 묻기: ${title}`, `Ask AI: ${title}`)} onClick={() => onAsk(event.ask!, event.zone_id!, event.bed_id)}><FarmIcon name="advisor" />{L("AI에게 묻기", "Ask AI")}</button>}
        </span>
      </div>
      <div><h4>{L("보인 시각", "When it was seen")}</h4><SeenTimes days={days} /></div>
      <History event={event} />
    </div>
  );
}

const PHASES: [string, string, string][] = [["preparing", "요청 접수", "Requested"], ["extracting", "영상 확인", "Reading video"], ["analyzing", "AI 분석", "AI analysis"], ["formatting", "브리핑 정리", "Writing up"], ["completed", "완료", "Done"]];
/** Section names of a stored briefing, for English screens. */
const BRIEF: Record<string, string> = { "현재 상황": "What is seen", 판단: "Judgement", "권장 조치": "Suggested action", "확인 결과": "Result" };

/** A record entered for a stretch of a recording rather than by a camera's reading: its clip, briefing and ways to close it. */
function TestRecord({ farmId, event, closing }: { farmId: FarmId; event: PatrolEvent; closing: Closing }) {
  const a = event.analysis, p = event.progress;
  const stopped = p?.phase === "failed" || p?.phase === "interrupted";
  const reached = new Set(p?.steps.map((s) => s.phase));
  // Several records can stand open at once: heard one by one, each button says whose it is.
  const act = (label: string, operation: "brief" | "resolve", body: object, primary = false) => <WaitButton className={primary ? "fm-primary" : "con-btn"} aria-label={`${label}: ${recordTitle(event)}`} waiting={closing.busy} onClick={() => void closing.send(event, operation, body)}>{label}</WaitButton>;
  return (
    <div className="con-camera-detail">
      <div>
        <p>{L(`녹화의 ${event.start_seconds}초부터 ${event.end_seconds}초까지입니다. 시험으로 넣은 기록이며, 사람이 들어온 것을 잰 결과가 아닙니다.`, `Seconds ${event.start_seconds} to ${event.end_seconds} of a recording. A record entered as a test, not a measured entry.`)}</p>
        {event.clip_id && <TestClip farmId={farmId} event={event} />}
        {event.status !== "resolved" && (
          <span className="con-camera-more">
            {act(L("브리핑 요청", "Request a briefing"), "brief", {}, !a)}
            {act(L("현장 확인 중", "Checking on site"), "resolve", { outcome: "reviewing" })}
            {act(L("허가된 출입", "Authorized"), "resolve", { outcome: "authorized" })}
            {act(L("잘못 본 것", "Not real"), "resolve", { outcome: "false_alarm" })}
            {act(L("조치 완료", "Handled"), "resolve", { outcome: "handled" })}
          </span>
        )}
      </div>
      <div>
        <h4>{L("브리핑", "Briefing")}</h4>
        {p && p.phase !== "completed" && (
          <div className="con-camera-phases" role="status">
            {stopped && <p className="con-camera-error">{p.phase === "interrupted" ? L("분석이 멈췄습니다. 다시 요청해 주세요.", "The analysis stopped. Request it again.") : L("분석하지 못했습니다. 기록은 열린 채로 둡니다.", "The analysis failed. The record stays open.")}</p>}
            <ol>{PHASES.map(([id, ko, en]) => <li key={id} className={!stopped && p.phase === id ? "is-now" : reached.has(id) ? "is-done" : ""} aria-current={!stopped && p.phase === id ? "step" : undefined}>{L(ko, en)}</li>)}</ol>
          </div>
        )}
        {a ? patrolBriefSections(a.answer).map((s, i) => (
          <div key={i} className="con-camera-brief"><b>{L(s.title, BRIEF[s.title] ?? s.title)}</b><ul>{patrolBriefLines(s.body).map((line, j) => <li key={j}>{plain(line.replaceAll("**", ""))}</li>)}</ul></div>
        )) : <p>{L("아직 요청한 브리핑이 없습니다.", "No briefing requested yet.")}</p>}
        {a && <p className="con-camera-note">{a.decision === "answer" ? L("화면 근거 있음.", "Seen in the frames.") : a.decision === "abstain" ? L("화면 근거 부족.", "Not enough in the frames.") : L("분석 불가.", "Analysis unavailable.")} {L("누구인지, 들어와도 되는 사람인지는 사람이 확인합니다.", "Who it is and whether they may enter is checked by a person.")}</p>}
        {a && a.frame_urls.length > 0 && <div className="con-camera-frames">{a.frame_urls.slice(0, 6).map((path, i) => <Still key={path} farmId={farmId} path={path} alt={L(`근거 장면 ${i + 1}`, `Evidence frame ${i + 1}`)} />)}</div>}
      </div>
      <History event={event} />
    </div>
  );
}
function TestClip({ farmId, event }: { farmId: FarmId; event: PatrolEvent }) {
  return <span className="con-camera-still is-clip"><StretchVideo farmId={farmId} path={`/v1/video/media/${event.clip_id}`} from={event.start_seconds} to={event.end_seconds} label={L(`${recordTitle(event)} 녹화, ${stamp(event.created_at)}`, `Recording of ${recordTitle(event)}, ${stamp(event.created_at)}`)} /></span>;
}
/** One stretch of a longer recording: it starts and stops at the seconds the record names. */
function StretchVideo({ farmId, path, from, to, label }: { farmId: FarmId; path: string; from: number; to: number; label: string }) {
  const { url, failed } = useMedia(farmId, path);
  if (!url) return <Blank busy={!failed}>{failed ? L("영상을 받지 못함", "Video not loaded") : L("영상 받는 중", "Loading video")}</Blank>;
  return <video src={url} controls preload="metadata" aria-label={label} onLoadedMetadata={(e) => { e.currentTarget.currentTime = from; }} onTimeUpdate={(e) => { if (e.currentTarget.currentTime >= to) e.currentTarget.pause(); }} />;
}
