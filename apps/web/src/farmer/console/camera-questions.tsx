import { useState } from "react";
import type { FarmId } from "../../types";
import type { CameraSegment } from "../../video-api";
import type { DemoCameraManifest } from "../demo-cameras";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import type { CameraAsk } from "./camera-ask";
import { answeredBefore, answeredNow, answeredState, questionsFor } from "./camera-model";
import type { Answered, CameraItem, CameraQuestion } from "./camera-model";
import { StateWord, Still, WaitButton } from "./camera-parts";
import type { Scene } from "./camera-screen";

/** What a camera answered: held back or a finding by its mark, then its own words, how sure it was, and when. */
export function AnswerText({ answer, when }: { answer: Answered; when: string }) {
  const state = answeredState(answer);
  const sure = answer.confidence === null ? "" : L(`AI 확신도 ${Math.round(answer.confidence * 100)}%`, `AI confidence ${Math.round(answer.confidence * 100)}%`);
  const line = [sure, when].filter(Boolean).join(", ");
  return (
    <span className="con-camera-answer">
      {state !== "clear" && <StateWord state={state} word={answer.finding ?? L("판단 보류", "Undecided")} />}
      <span>{answer.text}</span>
      {line && <small>{line}</small>}
    </span>
  );
}

/**
 * Questions this camera can be asked about what it shows now. An answer opens
 * under its question; the others keep one word of theirs on their line. When
 * the answer cannot be had, the reading saved on the example still stands in,
 * with its date.
 */
export function CameraQuestions({ farmId, item, manifest, readOn, ask, segments, onAsk, onShow }: {
  farmId: FarmId;
  item: CameraItem;
  manifest: DemoCameraManifest | null;
  readOn: string;
  ask: CameraAsk;
  segments: readonly CameraSegment[];
  onAsk: (question: string, zoneId: string, bedId?: string | null) => void;
  /** Puts the frame an answer rests on onto the large screen. */
  onShow: (scene: Scene, segmentId: string | null) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const questions = questionsFor(item.id, manifest);
  if (!questions.length) return null;
  return (
    <section className="con-camera-ask" aria-labelledby="con-camera-ask">
      <h3 id="con-camera-ask" className="con-sub">{L("이 카메라에 묻기", "Ask this camera")}</h3>
      <ul>{questions.map((q) => <Question key={q.id} {...{ farmId, item, q, readOn, ask, segments, onAsk, onShow }} open={!item.feed || openId === q.id} onOpen={setOpenId} />)}</ul>
    </section>
  );
}

function Question({ farmId, item, q, readOn, ask, segments, open, onOpen, onAsk, onShow }: Omit<Parameters<typeof CameraQuestions>[0], "manifest"> & { q: CameraQuestion; open: boolean; onOpen: (id: string | null) => void }) {
  const a = ask.asked(item, q.text);
  const running = a?.status === "running", failed = a?.status === "failed";
  const now = a?.reply ? answeredNow(a.reply, q.saved) : null;
  // Without a camera set up, the saved reading is what there is; with one, it only stands in for an answer that did not come.
  const before = !now && q.saved && (failed || !item.feed) ? answeredBefore(q.saved) : null;
  const answer = now ?? before, foldable = !!item.feed && (!!answer || failed);
  const path = now ? a!.reply!.frame_url ?? item.example?.image ?? null : item.example?.image ?? null;
  const segmentId = a?.reply?.segment_id ?? null, from = segments.find((s) => s.id === segmentId);
  const at = from?.frames.find((f) => f.url === path)?.at ?? null;
  const recorded = a?.reply?.recorded_at;
  const when = now ? L(`${recorded ? `${shortStamp(recorded)} 녹화를 ` : ""}${shortStamp(a!.at)}에 판독`, `${recorded ? `recorded ${shortStamp(recorded)}, ` : ""}read ${shortStamp(a!.at)}`) : L(`${readOn}에 예시 사진 판독`, `example still read ${readOn}`);
  const state = answer ? answeredState(answer) : "clear";
  const scene: Scene | null = answer && { key: `${item.id}:${q.id}:${now ? a!.at : readOn}`, path, at, box: answer.box, state, label: answer.label, recordedAt: now ? recorded ?? null : null };
  const put = () => { onOpen(q.id); void ask.ask(item, q.text); };
  return (
    <li aria-busy={running || undefined}>
      <WaitButton className="con-camera-question" waiting={running} aria-expanded={foldable ? open : undefined} onClick={() => (foldable ? onOpen(open ? null : q.id) : put())}>
        <span>{q.text}</span>
        {running ? <b>{L("판독 중", "Reading")}</b>
          : !foldable ? <b>{now ? L("다시 묻기", "Ask again") : L("묻기", "Ask")}</b>
          : <span className="con-camera-told">{!open && (answer ? <StateWord state={state} word={answer.finding ?? (state === "held" ? L("판단 보류", "Undecided") : L("답함", "Answered"))} /> : L("답 없음", "No answer"))}<FarmIcon name="chevron" /></span>}
      </WaitButton>
      {open && failed && !now && <p className="con-camera-error" role="status">{before ? L("지금은 답을 받지 못해 저장된 판독을 보입니다.", "No answer right now, so the saved reading is shown.") : L("지금은 답을 받지 못했습니다. 잠시 뒤 다시 물어보세요.", "No answer right now. Ask again in a moment.")}</p>}
      {open && !running && (answer || failed) && (
        <div className="con-camera-replied">
          {answer && scene && (
            <>
              <button type="button" className="con-camera-thumb" title={L("큰 화면에 보기", "Show large")} aria-label={L("판독한 장면 크게 보기", "Show the frame it read")} onClick={() => onShow(scene, segmentId)}>
                <Still farmId={farmId} path={path} clip={from?.video_url} at={at} box={answer.box} state={state} />
              </button>
              <div role={now ? "status" : undefined}><AnswerText answer={answer} when={when} /></div>
            </>
          )}
          <span className="con-camera-more">
            {answer?.finding && q.saved?.ask_ko && item.zoneId && <button type="button" className="con-link" onClick={() => onAsk(q.saved!.ask_ko!, item.zoneId!, item.bedId)}>{L("AI에게 묻기", "Ask AI")}</button>}
            {foldable && <button type="button" className="con-link" onClick={put}>{L("다시 묻기", "Ask again")}</button>}
          </span>
        </div>
      )}
    </li>
  );
}
