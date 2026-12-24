import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { useFarmRuntime } from "../useFarmRuntime";
import { analyzeDemoCamera } from "../assist-api";
import type { LiveCameraAnswer } from "../assist-api";
import { cameraDisplayName, researchDecision } from "../camera-state";
import { cameraLabel, liveMultiview, loadDemoCameras, multiviewDecision } from "../demo-cameras";
import type { DemoCamera, DemoCameraManifest, DemoQuestion } from "../demo-cameras";
import { FeedImage, FeedVideo } from "../FeedMedia";
import { FlowBoard } from "../FlowLanes";
import type { FlowFeed, FlowStep } from "../FlowLanes";
import { getLang, L, place, prose } from "../i18n";
import { useCameraFeeds } from "../useCameraFeeds";
import { analyzeResearchVideo, askCamera, getResearchVideoCatalog, listResearchVideoAnalyses, researchEvidencePath } from "../../video-api";
import type { ResearchEvidenceSet, ResearchVideoAnalysis } from "../../video-api";
import { inKorean } from "./landing-ask";
import { gateScale, viewSays } from "./landing-line";

type Runtime = ReturnType<typeof useFarmRuntime>;

/** A camera's picture with its name under it; the one the answer rests on is marked in words and with a frame. */
function Frame({ name, chosen = false, box, children }: { name: string; chosen?: boolean; box?: readonly number[] | null; children: ReactNode }) {
  return (
    <figure className={`con-land-frame ${chosen ? "is-chosen" : ""}`}>
      <span>{children}{box && <u aria-hidden="true" style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${box[2] * 100}%`, height: `${box[3] * 100}%` }} />}</span>
      <figcaption>{name}{chosen && <b>{L("근거 화면", "Evidence")}</b>}</figcaption>
    </figure>
  );
}

/** One reading of both example cameras made now; kept for the page session. */
type CameraRun = { status: "running" | "done"; results: Record<string, LiveCameraAnswer>; errors: Record<string, string>; startedAt: number; finishedAt?: number };
let farmRun: CameraRun | null = null;
/** Where a camera is registered, e.g. "A구역 4번 베드 근접": the zone is given, never read off the frame. */
const cameraPlace = (c: DemoCamera, zoneLabel: (id?: string | null) => string) => {
  const zone = zoneLabel(c.zone_id), label = cameraLabel(c);
  return label.includes(zone) ? label : `${zone} ${label}`;
};
const pct = (c: number) => `${Math.round(c * 100)}%`;

/**
 * Study 2 on the farm example: one question put to two greenhouse cameras,
 * each read now by a vision-language model. With camera feeds the cameras play
 * what they sent and the latest frame is read; without, the example stills
 * are. The answer rests only on the view that shows it; the other view
 * abstains or is set aside.
 */
export function FarmCameraFlow({ runtime }: { runtime: Runtime }) {
  const [manifest, setManifest] = useState<DemoCameraManifest | null | undefined>(undefined);
  const feeds = useCameraFeeds(runtime.farmId);
  const feedOf = (id: string) => feeds.live?.find((f) => f.id === id && f.latest) ?? null;
  const [run, setRun] = useState<CameraRun | null>(farmRun);
  const box = useRef<HTMLDivElement>(null);
  const zoneLabel = (id?: string | null) => place(runtime.layout?.zones.find((z) => z.id === id)?.label ?? L("농장", "Farm"));
  useEffect(() => { void loadDemoCameras().then(setManifest); }, []);
  const m = manifest?.multiview?.[0] ?? null, cameras = manifest?.cameras ?? [];
  const saved = m ? multiviewDecision(m, cameras) : null;
  async function read() {
    if (!m || !saved) return;
    const started: CameraRun = { status: "running", results: {}, errors: {}, startedAt: Date.now() };
    farmRun = started;
    setRun(started);
    const set = (next: (r: CameraRun) => CameraRun) => setRun((r) => { const value = next(r ?? started); farmRun = value; return value; });
    const lang = getLang();
    await Promise.all(saved.candidates.map(async ({ camera }) => {
      try {
        const question = lang === "en" ? m.question_en : m.question_ko, location = cameraPlace(camera, zoneLabel);
        const result = feedOf(camera.id) ? await askCamera(runtime.farmId, { camera_id: camera.id, question, lang, location }) : await analyzeDemoCamera(runtime.farmId, camera, question, lang, location);
        set((r) => ({ ...r, results: { ...r.results, [camera.id]: result } }));
      } catch (e) {
        set((r) => ({ ...r, errors: { ...r.errors, [camera.id]: e instanceof Error ? e.message : String(e) } }));
      }
    }));
    set((r) => ({ ...r, status: "done", finishedAt: Date.now() }));
  }
  // Read once, when the page first comes into view in this session: after the feeds answer, so a live frame is read,
  // and after the farm's layout is here, for a camera is told where it stands and the zones' names come with it.
  const settled = !!runtime.layout && (!!feeds.list || !!feeds.error);
  useEffect(() => {
    const el = box.current;
    if (!el || !m || farmRun || !settled) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting) && !farmRun) { io.disconnect(); void read(); } }, { threshold: 0, rootMargin: "0px 0px -35% 0px" });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id, settled]);
  // Nothing can be read while the farm is out of reach: the saved reading is shown until it answers.
  const cut = !run && !runtime.layout && (runtime.unreached || runtime.layoutState === "failed");
  const done = run?.status === "done", failed = cut || (done && Object.keys(run!.results).length === 0);
  const streamed = !!m && m.candidates.every((c) => feedOf(c.camera_id));
  const frameOf = (camera: DemoCamera) => (run?.results[camera.id] as { frame_url?: string } | undefined)?.frame_url ?? null;
  const live = m && run && done && !failed ? liveMultiview(m, cameras, run.results) : null;
  const view = live && live.candidates.length ? live : failed ? saved : null, chosen = view?.chosen ?? null;
  const saysOf = (camera: DemoCamera, question: DemoQuestion) => viewSays(question, live && view === live ? (run?.results[camera.id] as LiveCameraAnswer | undefined)?.present : undefined);
  // Two views that answered differently: the figure says which one was believed, and why.
  const split = new Set(view?.candidates.filter((c) => c.question.decision === "answer").map((c) => saysOf(c.camera, c.question))).size > 1;
  const answer = chosen ? L(chosen.question.answer_ko ?? "", chosen.question.answer_en ?? "") : "";
  const steps: FlowStep[] = [
    { id: "q", lane: "screen", title: L("질문", "Question"), wide: [1], mid: [1], out: L("질문", "question"), early: true, body: m && <p className="con-land-say">{L(m.question_ko, m.question_en)}</p> },
    {
      id: "read", lane: "ai", title: L("화면별 판독", "Reading each view"), kind: "VLM", role: L("보이면 답하고, 안 보이면 판단 보류", "Answers if visible, undecided if not"), wide: [2], mid: [2],
      out: view && L(`판독 ${view.candidates.length}건`, view.candidates.length === 1 ? "1 reading" : `${view.candidates.length} readings`), early: true,
      body: saved && (
        <ul className="con-land-rows">
          {saved.candidates.map(({ camera }) => {
            const question = view?.candidates.find((c) => c.camera.id === camera.id)?.question, said = question && saysOf(camera, question);
            return (
              <li key={camera.id}>
                <span>{cameraLabel(camera)}</span>
                {!view ? <em>{run?.status === "running" ? L("판독 중", "Reading") : L("판독 전", "Not read yet")}</em>
                  : !question ? <em>{L("판독 실패", "Not read")}</em>
                  : question.decision === "answer" ? <b>{said} <small>{L(`확신도 ${pct(question.confidence)}`, `confidence ${pct(question.confidence)}`)}</small></b> : <em>{said}</em>}
              </li>
            );
          })}
        </ul>
      ),
    },
    {
      id: "pick", lane: "ai", title: L("근거 화면 선택", "Choosing the evidence"), role: L("근거가 보이는 화면만 사용", "Uses only the view that shows it"), wide: [3, 1, 1, 2], mid: [3, 1, 1, 2],
      out: view && (chosen ? L("답변", "answer") : L("판단 보류", "undecided")), early: true,
      body: !view ? <figure className="con-land-frame is-wait" aria-hidden="true"><span /><figcaption /></figure> : (chosen
        ? <>
            <Frame name={cameraLabel(chosen.camera)} box={chosen.question.box}>{frameOf(chosen.camera) ? <FeedImage farmId={runtime.farmId} path={frameOf(chosen.camera)!} alt="" /> : <img src={chosen.camera.image} alt="" loading="lazy" />}</Frame>
            {split && <p className="con-land-note">{L("두 화면의 답이 달라 확신도가 높은 쪽을 씀", "The views disagree; the more confident one is used")}</p>}
          </>
        : <p className="con-land-verdict is-attention">{L("근거가 보이는 화면 없음", "No view shows it")}</p>),
    },
    {
      id: "out", lane: "screen", title: L("답변", "The answer"), wide: [4], mid: [1, 3, 4],
      body: view && (chosen ? (
        <>
          <p className="con-land-say" lang={inKorean(answer)}>{answer}</p>
          <dl className="con-land-facts"><div><dt>{L("근거", "Evidence")}</dt><dd>{cameraLabel(chosen.camera)}</dd></div><div><dt>{L("확신도", "Confidence")}</dt><dd>{pct(chosen.question.confidence)}</dd></div></dl>
        </>
      ) : <p className="con-land-verdict">{L("답하지 않음", "No answer")}</p>),
    },
  ];
  const feedsIn: FlowFeed[] = [{
    id: "cams", to: "read", lane: "field", early: true, title: L("온실 카메라 2대", "Two greenhouse cameras"), wide: [1, 2, 2], mid: [1, 2, 2], label: L("화면 2장", "2 frames"),
    body: saved && (
      <>
        <div className="con-land-frames">
          {saved.candidates.map(({ camera }) => (
            <Frame key={camera.id} name={cameraLabel(camera)} chosen={chosen?.camera.id === camera.id}>
              {streamed ? <FeedVideo farmId={runtime.farmId} path={feedOf(camera.id)?.latest?.video_url ?? null} label={cameraLabel(camera)} /> : <img src={camera.image} alt="" loading="lazy" />}
            </Frame>
          ))}
        </div>
        <p className="con-land-note">{streamed ? L("예시 영상(생성), 카메라 스트림으로 받음", "Example video (generated), received as camera streams") : L("예시 이미지(생성)", "Example images (generated)")}</p>
      </>
    ),
  }];
  const state = view ? "ready" : manifest === null || (manifest && !m) ? "none" : "wait";
  return (
    <div ref={box}>
      <FlowBoard
        title={streamed ? L("생성 영상으로 본 온실 카메라 판독", "Greenhouse cameras, on generated video") : L("생성 이미지로 본 온실 카메라 판독", "Greenhouse cameras, on generated images")}
        notice={failed ? <p className="con-land-said is-warn" role="status">{!cut ? L("판독 모델에 연결하지 못해 미리 저장한 판독을 보여줍니다.", "The reading model was unreachable; a saved reading is shown.")
          : runtime.unreached ? L("농장에 연결하지 못해 미리 저장한 판독을 보여줍니다.", "The farm could not be reached; a saved reading is shown.")
          : L("농장 배치 정보를 받지 못해 미리 저장한 판독을 보여줍니다.", "The farm's layout did not arrive; a saved reading is shown.")}</p>
          : state === "none" ? <p className="con-land-said" role="status">{L("예시 카메라 화면을 받지 못했습니다. 새로고침하면 다시 받습니다.", "The example camera views did not arrive. Reload the page to ask again.")}</p> : null}
        tools={m && <button type="button" className="con-btn" disabled={run?.status === "running" || !run} onClick={() => void read()}>{run?.status === "running" ? L("판독 중", "Reading") : L("다시 판독", "Read again")}</button>}
        steps={steps}
        feeds={feedsIn}
        columns={{ wide: [2, 3.3, 5.8, 2], mid: [1, 1.5, 1.7] }}
        resetKey={run?.finishedAt ? String(run.finishedAt) : failed ? "saved" : "none"}
        state={state}
        waiting={run?.status === "running" ? L("두 카메라 화면을 판독하는 중", "Reading both camera views") : L("예시 카메라 받는 중", "Receiving the example cameras")}
        hold={{ ko: [499, 661, 917, 1127, 889], en: [520, 661, 917, 1127, 922], wide: [0, 0], mid: [0, 0, 1, 0], down: [0, 0, 1, 0, 4] }}
      />
    </div>
  );
}

/**
 * Study 2 on public multi-view CCTV data: a trained selector scores the views,
 * the model reads the chosen one, and the release bar decides whether its
 * conclusion may be shown.
 */
export function DatasetCameraFlow({ runtime }: { runtime: Runtime }) {
  const farmId = runtime.farmId;
  const [sample, setSample] = useState<ResearchEvidenceSet | null>(null);
  const [record, setRecord] = useState<ResearchVideoAnalysis | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [loaded, setLoaded] = useState(false), [lost, setLost] = useState(false);
  // A run may come back under the number it had before; it is still a run, and the flow plays it.
  const [runs, setRuns] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    // A list that did not come is not an empty one.
    const missed = () => { if (!ctrl.signal.aborted) setLost(true); };
    void Promise.all([
      getResearchVideoCatalog(farmId, ctrl.signal).then((c) => setSample(c.evidence_sets[0] ?? null)).catch(missed),
      listResearchVideoAnalyses(farmId, ctrl.signal).then((rows) => setRecord(rows[0] ?? null)).catch(missed),
    ]).finally(() => { if (!ctrl.signal.aborted) setLoaded(true); });
    return () => ctrl.abort();
  }, [farmId]);
  async function runNow() {
    if (!sample) return;
    setBusy(true); setError("");
    try {
      const result = await analyzeResearchVideo(farmId, sample, AbortSignal.timeout(60000));
      if (result.decision === "unavailable") setError(L("연구 모델 서버에 연결하지 못해 마지막 실행 기록을 보여줍니다.", "The research model server is not reachable; the last run is shown."));
      else { setRecord(result); setRuns((n) => n + 1); }
    } catch (e) {
      setError(L(`다시 판독하지 못해 마지막 실행 기록을 보여줍니다. ${e instanceof Error ? e.message : String(e)}`, `Could not read again; the last run is shown. ${e instanceof Error ? e.message : String(e)}`));
    } finally { setBusy(false); }
  }
  const candidates = record?.stages.selection?.candidates ?? [], chosen = record?.selected_camera_id ?? candidates[0]?.camera_id ?? null;
  const answer = record?.stages.answer, release = record?.stages.release, decision = record ? researchDecision(record) : null;
  const name = (camera: string | null) => cameraDisplayName(camera, sample?.camera_ids ?? []);
  const threshold = typeof release?.threshold === "number" ? release.threshold : null, confidence = answer?.confidence ?? null;
  const question = prose(sample?.question ?? ""), known = sample && record;
  const steps: FlowStep[] = [
    { id: "q", lane: "screen", title: L("질문", "Question"), wide: [1], mid: [1], out: L("질문", "question"), early: true, body: sample && <p className="con-land-say" lang={inKorean(question)}>{question}</p> },
    {
      id: "pick", lane: "ai", title: L("근거 화면 선택", "Choosing the view"), role: L("학습한 선택 모델이 화면마다 점수를 매김", "A trained selector scores each view"), wide: [2], mid: [2], out: known && name(chosen),
      body: known && (
        <ul className="con-land-bars">
          {sample.camera_ids.map((camera) => {
            const c = candidates.find((x) => x.camera_id === camera);
            return <li key={camera}><span>{name(camera)}</span><i aria-hidden="true"><b className={camera === chosen ? "is-ai" : ""} style={{ width: c ? `${Math.round(c.availability * 100)}%` : "0%" }} /></i><em>{c ? c.availability.toFixed(2) : "-"}</em></li>;
          })}
        </ul>
      ),
    },
    {
      id: "look", lane: "ai", title: L("확대 영역 판독", "Reading the region"), kind: "VLM", wide: [3, 1, 1, 2], mid: [3, 1, 1, 2], out: confidence !== null ? confidence.toFixed(3) : null,
      body: known && (
        <>
          {record.frame_urls[1] && <figure className="con-land-region"><FeedImage farmId={farmId} path={record.frame_urls[1]} alt={L(`${name(chosen)} 화면의 확대 영역`, `Region of the ${name(chosen)} view, enlarged`)} /></figure>}
          <dl className="con-land-facts">
            <div><dt>{L("판독", "Reading")}</dt><dd>{answer?.decision === "answer" ? L("답할 수 있음", "Can answer") : answer?.decision === "abstain" ? L("판단할 수 없어 보류", "Cannot tell, undecided") : L("판단 없음", "No decision")}</dd></div>
            {confidence !== null && <div><dt>{L("확신도", "Confidence")}</dt><dd>{confidence.toFixed(3)}</dd></div>}
          </dl>
        </>
      ),
    },
    {
      id: "gate", lane: "server", title: L("공개 기준 확인", "Release check"), role: L("확신이 기준에 못 미치면 결론을 숨김", "Withholds the conclusion below the bar"), wide: [4, 1, 1, 2], mid: [1, 2, 4], out: release ? (release.released ? L("공개", "shown") : L("보류", "held")) : null,
      body: known && (confidence !== null && threshold !== null
        ? <><Gate confidence={confidence} bar={threshold} />{release?.validated === false && <p className="con-land-note">{L("이 기준은 아직 검증 전입니다.", "This bar has not been validated yet.")}</p>}</>
        : <p className="con-land-note">{L("공개 기준 없음", "No release bar")}</p>),
    },
    {
      id: "out", lane: "screen", title: L("결과", "Result"), wide: [5], mid: [3, 1, 4],
      body: known && decision && (
        <>
          <p className={`con-land-verdict is-${decision.kind === "answer" ? "ok" : "attention"}`}>{decision.title}</p>
          <p className="con-land-note">{release?.released ? L("답변을 보여줌", "The answer is shown") : L("근거 화면만 보여줌", "Only the evidence frames are shown")}</p>
        </>
      ),
    },
  ];
  const feeds: FlowFeed[] = [{
    id: "views", to: "pick", lane: "field", early: true, where: L("공개 다시점 CCTV", "Public multi-view CCTV"), title: L(`카메라 ${sample?.camera_ids.length ?? 2}대`, `${sample?.camera_ids.length ?? 2} cameras`), wide: [1, 2, 2], mid: [1, 2, 2],
    label: L(`화면 ${sample?.camera_ids.length ?? 2}장`, `${sample?.camera_ids.length ?? 2} frames`),
    body: sample && <div className="con-land-frames">{sample.camera_ids.map((camera) => <Frame key={camera} name={name(camera)} chosen={!!record && camera === chosen}><FeedImage farmId={farmId} path={researchEvidencePath(sample.id, camera)} alt="" /></Frame>)}</div>,
  }];
  const state = known ? "ready" : loaded ? "none" : "wait";
  return (
    <FlowBoard
      title={L("공개 다시점 CCTV 데이터로 검증한 연구 모델", "The research model on public multi-view CCTV")}
      notice={error ? <p className="con-land-said is-warn" role="status">{error}</p>
        : state === "none" && lost ? <p className="con-land-said is-warn" role="status">{L("연구 모델 기록을 받지 못했습니다. 새로고침하면 다시 받습니다.", "The research model's record did not arrive. Reload the page to ask again.")}</p>
        : state === "none" ? <p className="con-land-said" role="status">{L("연구 모델 실행 기록이 없습니다. 카메라 화면에서 판독을 실행하면 그 기록이 이 순서로 채워집니다.", "No research model run yet. Run one on the camera screen and its record fills these steps.")}</p> : null}
      tools={sample && <button type="button" className="con-btn" disabled={busy} onClick={() => void runNow()}>{busy ? L("판독 중", "Reading") : L("다시 판독", "Read again")}</button>}
      steps={steps}
      feeds={feeds}
      columns={{ wide: [1.15, 1.75, 1.65, 1.15, 0.95], mid: [1, 1.5, 1.7] }}
      resetKey={record ? `${record.id}:${runs}` : "none"}
      state={state}
      waiting={L("연구 모델 기록 받는 중", "Receiving the research model record")}
      hold={{ ko: [470, 790, 1047, 1230, 1155], en: [470, 790, 1066, 1230, 1155], wide: [18, sample ? 0 : 29], mid: [18, sample ? 0 : 28, 28, 0], down: [0, 2, sample ? 0 : 9, 22, 20, 2] }}
    />
  );
}

/** The confidence against the bar it has to reach, on the part of the scale where the two can be told apart. */
function Gate({ confidence, bar }: { confidence: number; bar: number }) {
  const s = gateScale(confidence, bar), H = 176, y = (v: number) => (1 - s.at(v)) * H;
  // Two names that would run into each other are moved apart around their marks.
  const apart = Math.max(0, 22 - Math.abs(y(confidence) - y(bar))) / 2, up = confidence >= bar;
  return (
    <div className="con-land-gate" style={{ height: H + 18 }} role="img" aria-label={L(`확신도 ${confidence.toFixed(3)}, 공개 기준 ${bar.toFixed(4)}`, `Confidence ${confidence.toFixed(3)}, release bar ${bar.toFixed(4)}`)}>
      {s.marks.map((m) => <i key={m} className="is-mark" style={{ top: y(m) }}>{m.toFixed(s.digits)}</i>)}
      <span className="is-rule" style={{ height: H }} />
      <span className="is-open" style={{ height: Math.max(3, y(bar)) }} />
      <b className="is-bar" style={{ top: y(bar) }}><span style={{ top: up ? apart : -apart }}>{L("공개 기준", "Release bar")} <em>{bar.toFixed(4)}</em></span></b>
      <b className={`is-needle ${up ? "" : "is-short"}`} style={{ top: y(confidence) }}><span style={{ top: up ? -apart : apart }}>{L("확신도", "Confidence")} <em>{confidence.toFixed(3)}</em></span></b>
    </div>
  );
}
