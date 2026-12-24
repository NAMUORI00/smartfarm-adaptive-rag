import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import type { FarmId } from "../../types";
import type { CameraSegment, PatrolEvent } from "../../video-api";
import { rowText } from "../camera-feeds";
import type { DemoCameraManifest } from "../demo-cameras";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import type { CameraAsk } from "./camera-ask";
import { CloseButtons } from "./camera-closing";
import type { Closing } from "./camera-closing";
import { againText, closing as closingOf, evidenceOf, lastSeen, longAgo, outcomeWord, placeOf, readRows, recordEvidence, recordStatus, recordTitle, rowFinding, rowState, seenAgain, segmentStill, sortRecords, spread } from "./camera-model";
import type { CameraItem, Evidence } from "./camera-model";
import { StateWord, Still } from "./camera-parts";
import { CameraQuestions } from "./camera-questions";
import { CameraScreen } from "./camera-screen";
import type { Recording, Scene } from "./camera-screen";
import { useSegments } from "./camera-segments";
import { formatRoute } from "./route";

const recordingOf = (s: CameraSegment): Recording => ({ id: s.id, path: s.video_url, recordedAt: s.recorded_at, seconds: s.duration_seconds });

/** What stands on the screen of one camera: a recording picked from the list, a frame a reading rests on, and the check it answers. */
type Shown = { id: string; picked: Recording | null; scene: Scene | null; check: string | null; /** Opened before the records had arrived. */ waiting: boolean };
/** A camera opens on the frame its open record rests on, since that is what someone came to see; without one, on its latest recording. */
function opening(item: CameraItem, open: PatrolEvent | undefined, waiting: boolean): Shown {
  const marked = open?.analysis?.frame_urls.length ? sceneOf(recordTitle(open), "check", recordEvidence(open), 0) : null;
  return { id: item.id, picked: recordOf(open), scene: marked ?? exampleScene(item), check: null, waiting };
}

/** Whether an element is as narrow as the stylesheet's own break, for parts that come in another order there: read and tabbed through as they are seen. */
function useNarrow(ref: RefObject<HTMLElement | null>, width: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const see = () => setNarrow(el.clientWidth <= width);
    see();
    const watch = new ResizeObserver(see);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, width]);
  return narrow;
}

/**
 * One camera: its picture large, the other cameras beside it, and under it what
 * the AI saw, on which frames, and what can be done about it. Then its recent
 * recordings and the questions it can be asked.
 */
export function CameraOne({ farmId, items, item, records, recordsLoading, manifest, readOn, ask, closing, stale, focusList, onPick, onAsk }: {
  farmId: FarmId;
  items: CameraItem[];
  item: CameraItem;
  records: PatrolEvent[];
  recordsLoading: boolean;
  manifest: DemoCameraManifest | null;
  readOn: string;
  ask: CameraAsk;
  closing: Closing;
  stale: boolean;
  /** Opened by a press on the wall, whose button is gone now: the focus goes to this camera in the list. */
  focusList: boolean;
  onPick: (id: string) => void;
  onAsk: (question: string, zoneId: string, bedId?: string | null) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (focusList) list.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { feed } = item;
  const kept = useSegments(farmId, feed);
  const segments = useMemo(() => kept.list ?? (feed?.latest ? [feed.latest] : []), [kept.list, feed?.latest]);
  const mine = useMemo(() => {
    const { open, closed } = sortRecords(records.filter((e) => e.camera_id === item.id && e.source === "camera_reading"));
    return [...open, ...closed];
  }, [records, item.id]);
  const first = mine[0]?.status !== "resolved" ? mine[0] : undefined;

  // Another camera starts over; the list beside the picture stays, so the focus does too.
  const [held, setHeld] = useState<Shown>(() => opening(item, first, recordsLoading));
  const shown = held.id === item.id && !(held.waiting && !recordsLoading) ? held : opening(item, first, recordsLoading);
  if (shown !== held) setHeld(shown);
  const change = (next: Partial<Shown>) => setHeld((now) => ({ ...(now.id === item.id ? now : shown), ...next, waiting: false }));
  const { scene } = shown;
  // The recording on the screen: the one picked, else always the latest. A frame brings its own recording.
  const recording = shown.picked ?? (feed?.latest ? recordingOf(feed.latest) : null);
  // The latest one's reading comes with the camera itself, as on the wall; the list can be a turn behind.
  const segment = (recording?.id !== feed?.latest?.id && segments.find((s) => s.id === recording?.id)) || feed?.latest || null;
  const rows = readRows(segment);
  const row = rows.find((r) => r.id === shown.check) ?? rows[0] ?? null;
  const record = row ? mine.find((e) => e.check_id === row.id) ?? null : first ?? null;
  const evidence = record && record.analysis?.segment_id === (segment?.reading?.status === "unchanged" ? segment.reading.same_as : segment?.id) ? recordEvidence(record)
    : row && segment ? evidenceOf(row, segment, segments)
    : record ? recordEvidence(record) : null;
  const label = row?.needs_check && record ? recordTitle(record) : row ? rowFinding(row) : record ? recordTitle(record) : "";
  const shots = evidence ? spread(evidence.frames.map((_, i) => i), 3) : [];
  const state = record?.status === "resolved" && (!row || row.needs_check) ? "closed" : row ? rowState(row) : "check";

  function show(next: Scene, source: Evidence) {
    const from = segments.find((s) => s.id === source.segmentId);
    change({ picked: from ? recordingOf(from) : recordOf(record ?? undefined) ?? recording, scene: next });
  }
  // Closed from here: the buttons that held the focus are gone, and what they did stands in their place.
  const result = useRef<HTMLParagraphElement>(null), wasOpen = useRef<string | null>(null), done = record?.status === "resolved";
  useEffect(() => {
    if (!record) return;
    if (!done) wasOpen.current = record.id;
    else if (wasOpen.current === record.id) {
      wasOpen.current = null;
      if (document.activeElement === document.body) result.current?.focus({ preventScroll: true });
    }
  }, [done, record]);
  // Closed while its frame is on the screen: the outline there turns with the record.
  const onScreen = scene && evidence?.frames.some((f) => f.path === scene.path) ? { ...scene, state } : scene;
  const off = stale ? L("새 영상을 받지 못함", "No new video") : feed?.state === "no_signal" ? L("신호 없음", "No signal") : null;
  const marks = evidence && evidence.segmentId === recording?.id ? evidence.frames.flatMap((f) => (f.at === null ? [] : [f.at])) : [];
  const reading = segment?.reading ?? null;
  const place = placeOf(item);
  const finding = item.example?.questions.find((q) => q.alert && q.decision === "answer") ?? null;
  const question = record?.ask ?? (feed ? null : finding?.ask_ko ?? null);
  const whole = useRef<HTMLDivElement>(null), narrow = useNarrow(whole, 860);
  const frames = evidence && shots.length > 0 && (
    <div key="frames" className="con-camera-shown">
      <h4>{L("근거 장면", "Evidence frames")}{evidence.recordedAt && <small>{L(`${shortStamp(evidence.recordedAt)} 녹화`, `recorded ${shortStamp(evidence.recordedAt)}`)}</small>}</h4>
      <div>
        {shots.map((i) => {
          const f = evidence.frames[i], next = sceneOf(label, state, evidence, i);
          return (
            <button key={f.path} type="button" aria-pressed={scene?.key === next.key} title={L("큰 화면에 보기", "Show large")} onClick={() => show(next, evidence)}>
              <Still farmId={farmId} path={f.path} clip={segments.find((s) => s.id === evidence.segmentId)?.video_url ?? record?.analysis?.video_url} at={f.at} box={f.box} state={state} alt={L(`${label} 근거 장면 ${i + 1}`, `Evidence frame ${i + 1} for ${label}`)} />
              {f.at !== null && <span>{L(`${f.at.toFixed(1)}초`, `${f.at.toFixed(1)} s`)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
  const actions = (
    <div key="actions" className="con-camera-act">
      {record && record.status !== "resolved" ? (
        <>
          <p>
            <b>{recordStatus(record.status)}</b>
            <span>{`${L(`처음 ${shortStamp(record.created_at)}`, `First ${shortStamp(record.created_at)}`)}, ${againText(seenAgain(record) ?? 0)}`}</span>
          </p>
          <CloseButtons event={record} closing={closing} primary />
        </>
      ) : record ? (
        <p ref={result} tabIndex={-1}><b>{outcomeWord(record.outcome)}</b><span>{L(`${shortStamp(closingOf(record)?.at ?? lastSeen(record))}에 닫음`, `Closed ${shortStamp(closingOf(record)?.at ?? lastSeen(record))}`)}</span></p>
      ) : null}
      {closing.error && <p className="con-camera-error" role="alert">{closing.error}</p>}
      <span className="con-camera-more">
        {question && item.zoneId && <button type="button" className="con-btn" onClick={() => onAsk(question, item.zoneId!, item.bedId)}><FarmIcon name="advisor" />{L("AI에게 묻기", "Ask AI")}</button>}
        {place && <a className="con-btn" href={formatRoute({ view: "map", place })}><FarmIcon name={place.kind === "bed" ? "bed" : "map"} />{place.kind === "bed" ? L("베드 보기", "Open the bed") : L("구역 보기", "Open the zone")}</a>}
      </span>
    </div>
  );
  return (
    <div className={`con-camera-one ${feed ? "" : "is-still"} ${stale ? "is-stale" : ""}`} ref={whole}>
      <CameraScreen
        key={`${item.id}:${recording?.id ?? "still"}`} farmId={farmId} name={item.name} recording={recording} scene={onScreen} marks={marks}
        example={item.synthetic ? (feed ? "video" : "still") : null} off={off} onPlay={() => change({ scene: null })}
      />
      <ul className="con-camera-list" ref={list} style={{ "--rows": items.length } as CSSProperties} aria-label={L("카메라 고르기", "Choose a camera")}>
        {items.map((c) => {
          const latest = c.feed?.latest ?? null;
          return (
            <li key={c.id}>
              <button type="button" aria-pressed={c.id === item.id} onClick={() => onPick(c.id)}>
                <span className={`con-camera-thumb ${c.verdict.state === "none" ? "is-off" : ""}`}><Still farmId={farmId} path={c.feed ? segmentStill(latest) : c.example?.image ?? null} clip={latest?.video_url} at={(latest?.duration_seconds ?? 0) / 2} /></span>
                <span className="con-camera-about">
                  <strong>{c.name}</strong>
                  <StateWord state={c.verdict.state} word={c.verdict.word} />
                  <span className="con-camera-when">{c.where && <span>{c.where}</span>}{latest ? <span><time dateTime={latest.recorded_at}>{shortStamp(latest.recorded_at)}</time> {L("녹화", "recorded")}</span> : !c.feed && <span>{L(`${readOn} 판독`, `Read ${readOn}`)}</span>}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <section className="con-camera-reading" aria-labelledby="con-camera-name">
        <div className="con-camera-said">
          <header>
            <h3 id="con-camera-name">{item.name}{item.where && <small>{item.where}</small>}</h3>
            <dl className="con-camera-times">
              {segment && <div><dt>{L("녹화", "Recorded")}</dt><dd><time dateTime={segment.recorded_at}>{shortStamp(segment.recorded_at)}</time></dd></div>}
              {reading?.read_at && rows.length > 0 && <div><dt>{L("AI 판독", "AI read")}</dt><dd><time dateTime={reading.read_at}>{shortStamp(reading.read_at)}</time>{reading.status === "unchanged" && L(", 그때와 같은 장면", ", same scene as then")}</dd></div>}
              {feed?.latest && segment?.id !== feed.latest.id && <div><dt>{L("마지막 녹화", "Last recorded")}</dt><dd><time dateTime={feed.latest.recorded_at}>{shortStamp(feed.latest.recorded_at)}</time></dd></div>}
              {!feed && <div><dt>{L("예시 사진 판독", "Example still read")}</dt><dd>{readOn}</dd></div>}
            </dl>
          </header>
          {rows.length > 0 ? (
            <ul>
              {rows.map((r) => {
                const at = mine.find((e) => e.check_id === r.id), done = r.needs_check && at?.status === "resolved";
                const line = (
                  <>
                    <StateWord state={done ? "closed" : rowState(r)} word={r.needs_check && at ? recordTitle(at) : rowFinding(r)} />
                    {r.confidence !== null && r.decision === "answer" && <span className="con-camera-sure">{L(`AI 확신도 ${Math.round(r.confidence * 100)}%`, `AI confidence ${Math.round(r.confidence * 100)}%`)}</span>}
                    <span className="con-camera-text">{rowText(r)}</span>
                  </>
                );
                return (
                  <li key={r.id}>
                    {rows.length > 1
                      ? <button type="button" className="con-camera-check" aria-pressed={r.id === row?.id} onClick={() => change({ check: r.id })}>{line}</button>
                      : <div className="con-camera-check">{line}</div>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="con-camera-line"><StateWord state={item.verdict.state} word={item.verdict.word} /><p>{item.verdict.text}</p></div>
          )}
        </div>

        {/* Where there is one column, what to do comes right after what was seen: the first frame is on the screen above already. */}
        {narrow ? [actions, frames] : [frames, actions]}
      </section>

      {feed && (
        <section className="con-camera-recent" aria-labelledby="con-camera-recent">
          <h3 id="con-camera-recent" className="con-sub">{L("최근 녹화", "Recent recordings")}{kept.list && <small>{L(`${kept.list.length}개, 새것부터`, `${kept.list.length}, newest first`)}</small>}</h3>
          {kept.failed && <p className="con-camera-error" role="alert">{L("지난 녹화를 받지 못했습니다.", "Could not load earlier recordings.")} <button type="button" className="con-link" onClick={kept.again}>{L("다시 받기", "Try again")}</button></p>}
          {!segments.length && !kept.failed && <p className="con-camera-none">{L("받은 녹화가 없습니다.", "No recordings yet.")}</p>}
          <ol>
            {segments.slice(0, 12).map((s) => {
              const same = s.reading?.status === "unchanged", found = readRows(s)[0] ?? null, ago = longAgo(s.recorded_at, Date.now());
              return (
                <li key={s.id}>
                  <button type="button" aria-pressed={s.id === recording?.id} onClick={() => change({ picked: s.id === feed.latest?.id ? null : recordingOf(s), scene: null })}>
                    <Still farmId={farmId} path={segmentStill(s)} clip={s.video_url} at={s.duration_seconds / 2} />
                    <time dateTime={s.recorded_at}>{shortStamp(s.recorded_at)}</time>
                    <span className="con-camera-kept">{same ? L("판독한 장면과 같음", "Scene already read") : found ? L("AI 판독", "AI read") : L("판독 전", "Not read")}{ago && `, ${ago}`}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <CameraQuestions key={item.id} farmId={farmId} item={item} manifest={manifest} readOn={readOn} ask={ask} segments={segments} onAsk={onAsk} onShow={(next, id) => {
        const from = segments.find((s) => s.id === id);
        change({ ...(from ? { picked: recordingOf(from) } : {}), scene: next });
      }} />
    </div>
  );
}

/** The recording a record's frames are from, before the list of recordings has arrived. */
function recordOf(e: PatrolEvent | undefined): Recording | null {
  const a = e?.analysis;
  return e && a?.video_url && a.segment_id ? { id: a.segment_id, path: a.video_url, recordedAt: lastSeen(e), seconds: a.end_seconds } : null;
}
function sceneOf(label: string, state: Scene["state"], evidence: Evidence, i: number): Scene {
  const f = evidence.frames[i];
  return { key: `${f.path}:${label}`, path: f.path, at: f.at, box: f.box, state, label, recordedAt: evidence.recordedAt };
}
function exampleScene(item: CameraItem): Scene | null {
  if (item.feed || !item.example) return null;
  const finding = item.example.questions.find((q) => q.alert && q.decision === "answer") ?? null;
  return { key: "example", path: item.example.image, at: null, box: finding?.box ?? null, state: finding ? "check" : "clear", label: finding ? L(finding.finding_ko ?? "", finding.finding_en ?? "") : "", recordedAt: null };
}
