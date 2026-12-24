import { useEffect, useMemo, useState } from "react";
import type { FarmId } from "../../types";
import { analyzeResearchVideo, getResearchVideoCatalog, listResearchVideoAnalyses, researchEvidencePath } from "../../video-api";
import type { ResearchVideoAnalysis, ResearchVideoCatalog } from "../../video-api";
import { useVideoSession, useVideoValue } from "../../video-context";
import type { VideoRequest } from "../../video-session";
import { researchDecision } from "../camera-state";
import { L, prose } from "../i18n";
import { shortStamp, stamp } from "../time-format";
import { troubleText } from "./camera-model";
import { Still, Verdict, WaitButton } from "./camera-parts";

const percent = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;

/**
 * Public multi-view CCTV of one scene: which of two views shows the evidence is
 * scored first, the better one is read, and the answer is held back unless it
 * clears the release threshold. The runs are the session's, so they stay while
 * the reader moves between screens.
 */
export function usePublicFootage(farmId: FarmId) {
  const session = useVideoSession();
  const [catalogState] = useVideoValue<VideoRequest<ResearchVideoCatalog>>("research.catalog", { status: "idle" });
  const [analysis] = useVideoValue<VideoRequest<ResearchVideoAnalysis>>("research.analysis", { status: "idle" });
  const [selectedId, setId] = useVideoValue("research.selected", "");
  const [recent, setRecent] = useState<ResearchVideoAnalysis | null>(null);
  const [showRecord, setShowRecord] = useState(false);
  useEffect(() => { void session.run("research.catalog", (signal) => getResearchVideoCatalog(farmId, signal)); }, [farmId, session]);
  // The last real run, offered only when the reader cannot be reached.
  useEffect(() => {
    const controller = new AbortController();
    listResearchVideoAnalyses(farmId, controller.signal).then((rows) => setRecent(rows[0] ?? null)).catch(() => setRecent(null));
    return () => controller.abort();
  }, [farmId]);
  const catalog = catalogState.value;
  const sets = useMemo(() => catalog?.evidence_sets ?? [], [catalog]);
  const sample = sets.find((s) => s.id === selectedId) ?? sets[0] ?? null;
  const busy = analysis.status === "loading";
  const fresh = analysis.value && analysis.value.decision !== "unavailable" ? analysis.value : null;
  const result = fresh ?? (showRecord ? recent : null);
  const decision = result ? researchDecision(result) : null;
  const candidates = result?.stages.selection?.candidates ?? [];
  const chosen = result?.selected_camera_id ?? candidates.find((c) => c.view_id === result?.stages.selection?.view_id)?.camera_id ?? null;
  const viewName = (camera: string | null) => {
    const i = camera && sample ? sample.camera_ids.indexOf(camera) : -1;
    return i < 0 ? L("화면 미확인", "Unknown view") : L(`공개 화면 ${i + 1}`, `Public view ${i + 1}`);
  };
  return {
    sets, sample, busy, result, decision, candidates, chosen, viewName,
    saved: !fresh && !!result,
    ready: catalog?.inference_ready ?? catalog?.ready ?? false,
    unreachable: !busy && (analysis.value?.decision === "unavailable" || analysis.status === "error"),
    error: troubleText(analysis.error ?? ""),
    recent: showRecord ? null : recent,
    choose: (id: string) => { setId(id); setShowRecord(false); session.cancel("research.analysis"); },
    read: () => { setShowRecord(false); if (sample) void session.run("research.analysis", (signal) => analyzeResearchVideo(farmId, sample, signal), true); },
    showRecent: () => setShowRecord(true),
    recheck: () => { session.cancel("research.analysis"); void session.run("research.catalog", (signal) => getResearchVideoCatalog(farmId, signal), true); },
    diagram: result && decision ? { chosenCamera: chosen && sample ? sample.camera_ids.indexOf(chosen) : null, outcome: decision.kind === "failed" ? null : decision.kind } : undefined,
    /** What the reading did here; nothing before there is one. */
    summary: result && decision ? L(`근거 화면은 ${viewName(chosen)}, 판단은 "${decision.title}"입니다.`, `Evidence view: ${viewName(chosen)}. Decision: "${decision.title}".`) : undefined,
  };
}
export type PublicFootage = ReturnType<typeof usePublicFootage>;

export function PublicViews({ farmId, footage: f }: { farmId: FarmId; footage: PublicFootage }) {
  const { sample, result, decision } = f;
  if (!sample) return null;
  const answer = result?.stages.answer, release = result?.stages.release, hold = release?.hold_reason;
  const held = !result ? "" : release?.released ? L(`답: ${result.answer}`, `Answer: ${result.answer}`)
    : hold === "model_abstained" ? L("이 화면만으로는 판단할 수 없어 답하지 않았습니다.", "This view alone cannot settle it, so there is no answer.")
    : hold === "confidence_below_threshold" ? L("확신도가 공개 기준보다 낮아 답을 감췄습니다.", "The confidence is below the release threshold, so the answer is withheld.")
    : L("공개 기준이 아직 검증되지 않아 답을 감추고 근거 화면만 보입니다.", "The release threshold is not validated yet, so the answer is withheld and only the frames are shown.");
  return (
    <div className="con-camera-topic" aria-busy={f.busy || undefined}>
      <Verdict note={result && !f.busy ? held : prose(sample.source_label)} action={<WaitButton className={result && !f.saved ? "con-btn" : "fm-primary"} waiting={f.busy} disabled={!f.ready} onClick={f.read}>{f.busy ? L("판독 중", "Reading") : result && !f.saved ? L("다시 판독", "Read again") : L("두 화면 판독", "Read both views")}</WaitButton>}>
        {f.busy ? L("두 화면을 판독하는 중", "Reading both views") : decision ? decision.title : L("아직 판독하지 않음", "Not read yet")}
      </Verdict>
      {f.sets.length > 1 && (
        <label className="con-camera-pick">{L("영상", "Footage")}
          <select value={sample.id} disabled={f.busy} onChange={(e) => f.choose(e.target.value)}>{f.sets.map((s) => <option key={s.id} value={s.id}>{prose(s.title).replaceAll(" · ", ", ")}</option>)}</select>
        </label>
      )}
      {f.unreachable && (
        <p className="con-camera-error" role="alert">{f.error || L("판독 서버에 연결하지 못했습니다.", "Could not reach the reader.")}{" "}
          {f.recent && <button type="button" className="con-link" onClick={f.showRecent}>{L(`마지막 판독 보기${f.recent.created_at ? ` (${shortStamp(f.recent.created_at)})` : ""}`, `Show the last reading${f.recent.created_at ? ` (${shortStamp(f.recent.created_at)})` : ""}`)}</button>}{" "}
          <button type="button" className="con-link" onClick={f.recheck}>{L("연결 다시 확인", "Check again")}</button>
        </p>
      )}
      <ul className="con-camera-views">
        {sample.camera_ids.map((camera) => {
          const scored = result && !f.busy ? f.candidates.find((c) => c.camera_id === camera) : undefined;
          const used = !!scored && f.chosen === camera;
          return (
            <li key={camera}>
              <span className="con-camera-view">
                <Still farmId={farmId} path={researchEvidencePath(sample.id, camera)} alt={L(`${f.viewName(camera)} 장면`, `Frame of ${f.viewName(camera)}`)} />
                <span className="con-camera-plates"><span className="con-camera-plate">{L("공개 연구 영상", "Public footage")}</span></span>
                {used && result?.frame_urls[1] && <span className="con-camera-zoomed"><Still farmId={farmId} path={result.frame_urls[1]} alt={L("판독한 확대 영역", "Zoomed area that was read")} /><span className="con-camera-plate">{L("판독한 곳", "Area read")}</span></span>}
              </span>
              <h4>{f.viewName(camera)}{scored && <small>{used ? L("근거로 채택", "Used as evidence") : L("덜 보임", "Shows less")}</small>}</h4>
              {scored && <span className="con-camera-score"><i aria-hidden="true"><b style={{ width: percent(Math.max(0, Math.min(1, scored.availability))) }} /></i>{L(`근거가 보일 가능성 ${percent(scored.availability)}`, `Chance the evidence shows ${percent(scored.availability)}`)}</span>}
            </li>
          );
        })}
      </ul>
      {result && !f.busy && (
        <dl className="con-camera-times">
          <div><dt>{f.saved ? L("지난 판독", "Earlier reading") : L("판독", "Read")}</dt><dd>{f.saved ? stamp(result.created_at) : shortStamp(result.created_at)}{typeof result.elapsed_ms === "number" && L(`, ${(result.elapsed_ms / 1000).toFixed(1)}초`, `, ${(result.elapsed_ms / 1000).toFixed(1)} s`)}</dd></div>
          {answer && <div><dt>{L("AI 확신도", "AI confidence")}</dt><dd>{answer.decision === "answer" ? percent(answer.confidence ?? 0, 1) : L("판단 보류", "Undecided")}</dd></div>}
          {release && typeof release.threshold === "number" && <div><dt>{L("공개 기준", "Release threshold")}</dt><dd>{percent(release.threshold, 2)}{release.validated === false && L(", 검증 전", ", not validated")}</dd></div>}
        </dl>
      )}
      <p className="con-camera-note">{L("농장 상담이나 설비 조절의 근거로 쓰지 않습니다.", "Not used as grounds for farm advice or equipment control.")}</p>
    </div>
  );
}
