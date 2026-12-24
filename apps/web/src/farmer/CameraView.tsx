import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FarmLayout } from "../farm-spatial";
import type { FarmId } from "../types";
import { MULTIVIEW_FOCUS, loadDemoCameras } from "./demo-cameras";
import type { DemoCameraManifest } from "./demo-cameras";
import { ExampleVideos } from "./ExampleVideos";
import { FarmIcon } from "./FarmIcon";
import { reducedMotion, useStopWhenStill } from "./motion";
import { L, place } from "./i18n";
import { stamp } from "./time-format";
import type { CameraFeedsRuntime } from "./useCameraFeeds";
import type { PatrolRuntime } from "./usePatrolEvents";
import { useCameraAsk } from "./console/camera-ask";
import { useClosing } from "./console/camera-closing";
import { CameraCompare } from "./console/camera-compare";
import { cameraAddress, exampleItems, feedItems, lastRecorded, listTrouble, receivingLine, sortRecords, unlinkedCameras } from "./console/camera-model";
import type { CameraMode } from "./console/camera-model";
import { CameraOne } from "./console/camera-one";
import { CameraRecords, useKeptRecords } from "./console/camera-records";
import { CameraWall } from "./console/camera-wall";
import "./console/camera.css";

/**
 * The cameras: the wall of a control room, or one of them large. Under either,
 * the records a person has to close, then what two cameras said to one
 * question, then clips to learn from. The AI only says what it saw. Its
 * readings here lead to no equipment change and count as no evidence for advice.
 */
export function CameraView({ farmId, layout, selectedZone, zoneLabel, patrol: arriving, feeds, focusCamera, onAsk, params, setParams }: {
  farmId: FarmId;
  layout: FarmLayout | null;
  selectedZone: string | null;
  zoneLabel: (id?: string | null) => string;
  patrol: PatrolRuntime;
  feeds: CameraFeedsRuntime;
  /** The camera another screen sent the reader to, or "multiview" for the question put to two cameras. */
  focusCamera?: string | null;
  onAsk: (question: string, zoneId: string, bedId?: string | null) => void;
  /** What the address keeps for this screen: "c" the camera, "v" the wall or one. */
  params: Record<string, string>;
  setParams: (next: Record<string, string>) => void;
}) {
  const [manifest, setManifest] = useState<DemoCameraManifest | null>(null);
  const [examplesAsked, setExamplesAsked] = useState(false);
  useEffect(() => { void loadDemoCameras().then((m) => { setManifest(m); setExamplesAsked(true); }); }, []);
  const [playing, setPlaying] = useState(() => !reducedMotion());
  useStopWhenStill(() => setPlaying(false));
  const body = useRef<HTMLDivElement>(null), fromWall = useRef(false);
  const patrol = useKeptRecords(arriving);
  const ask = useCameraAsk(farmId, zoneLabel);
  const closing = useClosing(farmId, patrol.events, () => void feeds.reload());

  const { list, error, live } = feeds;
  // No camera set up here (the service is off, or lists none): the example stills stand in and are called that.
  const none = error.includes("(404)") || (!!list && !live?.length);
  const items = useMemo(() => {
    const labels = { zone: zoneLabel, bed: (id?: string | null) => place(layout?.beds.find((b) => b.id === id)?.label) };
    return live?.length ? feedItems(live, patrol.events, manifest, labels) : none ? exampleItems(manifest, labels) : [];
    // The labels follow the layout and the language; both re-render this screen.
  }, [live, none, manifest, patrol.events, zoneLabel, layout]);
  const readOn = (manifest?.analysis.created_at ?? "").replaceAll("-", ".");
  const stale = !!live?.length && !!error;
  // Sent here from another screen with a camera in mind: the address takes it over, and alone decides from then on.
  const [taken, setTaken] = useState<string | null>(null);
  const sent = focusCamera && focusCamera !== MULTIVIEW_FOCUS && focusCamera !== taken ? focusCamera : null;
  useEffect(() => {
    if (!sent) return;
    setTaken(sent);
    if (params.c !== sent) setParams({ c: sent, v: "one" });
  }, [sent]); // eslint-disable-line react-hooks/exhaustive-deps
  const { mode, id } = cameraAddress(sent && params.c !== sent ? { c: sent, v: "one" } : params, items.map((c) => c.id));
  const item = items.find((c) => c.id === id) ?? null;
  const seen = useRef<string | null>(null);
  useEffect(() => { if (mode === "one" && item) seen.current = item.id; }, [mode, item]);
  // A camera opens at its picture, and the wall, long on a phone, comes back where it was left.
  const wallAt = useRef(0), was = useRef(mode);
  useLayoutEffect(() => {
    if (was.current === mode) return;
    was.current = mode;
    body.current?.scrollTo({ top: mode === "wall" ? wallAt.current : 0 });
  }, [mode]);
  const open = sortRecords(patrol.events).open;
  const show = (next: CameraMode, camera?: string | null) => {
    fromWall.current = false;
    setParams(next === "one" && camera ? { c: camera, v: "one" } : { v: next });
  };
  /** One camera: the one last looked at, else the one whose record is most pressing. */
  const openOne = () => show("one", seen.current || open.find((e) => items.some((c) => c.id === e.camera_id))?.camera_id || items[0]?.id);
  function goTo(anchor: string) {
    const at = body.current?.querySelector<HTMLElement>(anchor);
    if (!at) return;
    // The body alone moves; scrollIntoView would also push the clipped frame around it.
    body.current?.scrollTo({ top: at.offsetTop, behavior: reducedMotion() ? "auto" : "smooth" });
    at.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
  }
  // Sent here for the question put to two cameras: that section is brought up once it can be drawn.
  const compareReady = items.length > 0 && !!manifest;
  useEffect(() => {
    if (focusCamera !== MULTIVIEW_FOCUS || !compareReady) return;
    const frame = requestAnimationFrame(() => goTo("#con-camera-compare"));
    return () => cancelAnimationFrame(frame);
  }, [focusCamera, compareReady]);

  const unlinked = unlinkedCameras(layout, items.map((c) => c.id), selectedZone);
  const synthetic = items.some((c) => c.synthetic);
  const lastAt = lastRecorded(live ?? []);
  return (
    <div className="con-view con-camera">
      <header className="con-head">
        <h2>{L("카메라", "Cameras")}</h2>
        {(live?.length || none) && <span className="con-head-note">{stale ? L(`카메라 ${live!.length}대`, `${live!.length} cameras`) : live?.length && list ? receivingLine(list) : L("설치된 카메라 없음", "No cameras installed")}</span>}
        {synthetic && <span className="con-tag is-info">{live?.length ? L("예시 영상(생성)", "Example video (generated)") : L("예시 사진(생성)", "Example stills (generated)")}</span>}
        <div className="con-head-tools">
          {items.length > 0 && (
            <div className="con-seg" role="group" aria-label={L("보기", "View")}>
              <button type="button" aria-pressed={mode === "wall"} onClick={() => show("wall")}>{L("전체", "All")}</button>
              <button type="button" aria-pressed={mode === "one"} onClick={openOne}>{L("한 대", "One")}</button>
            </div>
          )}
          {mode === "wall" && !!live?.length && !stale && <button type="button" className="con-btn con-camera-motion" onClick={() => setPlaying((v) => !v)}><FarmIcon name={playing ? "pause" : "play"} /><span>{playing ? L("영상 멈춤", "Pause") : L("영상 재생", "Play")}</span></button>}
          {open.length > 0 && <button type="button" className="con-btn" onClick={() => goTo("#fm-patrol")}>{L("확인할 기록", "To check")}<b className="con-num">{open.length}</b></button>}
        </div>
      </header>
      <div className="con-body" ref={body}>
        {stale && <p className="con-stale" role="status"><b>{L("새 영상을 받지 못함", "No new video")}</b><span>{L(`${stamp(lastAt)}까지의 녹화입니다.`, `Recordings up to ${stamp(lastAt)}.`)}</span><button type="button" className="con-btn" onClick={() => void feeds.reload()}>{L("다시 받기", "Try again")}</button></p>}
        {items.length === 0 ? (
          <div className={`con-camera-waiting ${list || error ? "is-short" : ""}`} role="status">
            {!list && !error ? L("카메라를 불러오는 중", "Loading the cameras")
              : none ? (examplesAsked ? L("설치된 카메라가 없습니다.", "No cameras are installed.") : L("예시 화면을 불러오는 중", "Loading the example stills"))
              : <><span>{listTrouble(error, "cameras")}</span><button type="button" className="con-btn" onClick={() => void feeds.reload()}>{L("다시 받기", "Try again")}</button></>}
          </div>
        ) : mode === "one" && item ? (
          <CameraOne {...{ farmId, items, item, manifest, readOn, ask, closing, stale, onAsk }} records={patrol.events} recordsLoading={!patrol.events.length && (patrol.status === "loading" || patrol.status === "idle")} focusList={fromWall.current} onPick={(next) => show("one", next)} />
        ) : (
          <CameraWall {...{ farmId, items, playing, stale, readOn }} onOpen={(next) => { wallAt.current = body.current?.scrollTop ?? 0; show("one", next); fromWall.current = true; }} />
        )}
        <CameraRecords {...{ farmId, patrol, items, closing, zoneLabel, onAsk }} onCamera={(next) => { show("one", next); body.current?.scrollTo({ top: 0 }); }} />
        <CameraCompare {...{ farmId, items, manifest, readOn, ask, zoneLabel }} records={patrol.events} current={mode === "one" ? item?.id ?? null : null} onOpen={(next) => { show("one", next); body.current?.scrollTo({ top: 0 }); }} />
        {unlinked.length > 0 && (
          <section className="con-camera-unlinked" aria-labelledby="con-camera-unlinked">
            <h3 id="con-camera-unlinked" className="con-sub">{L("등록만 된 카메라", "Registered cameras without video")}</h3>
            <ul>{unlinked.map((c) => <li key={c.id}><strong>{c.id}</strong><span>{c.bedLabels.length ? c.bedLabels.map(place).join(", ") : L("연결된 베드 없음", "No bed linked")}</span></li>)}</ul>
          </section>
        )}
        <ExampleVideos farmId={farmId} />
        {synthetic && <p className="con-camera-note con-camera-source">{live?.length
          ? L("화면의 영상은 예시 카메라 사진을 첫 장면으로 영상 생성 AI가 만든 것입니다. 이 농장의 실제 녹화가 아닙니다.", "These videos were made by a video generation AI from example camera stills. They are not recordings from this farm.")
          : L("화면의 사진은 만든 예시입니다. 이 농장의 실제 화면이 아닙니다.", "These stills are generated examples. They are not pictures of this farm.")}</p>}
      </div>
    </div>
  );
}
