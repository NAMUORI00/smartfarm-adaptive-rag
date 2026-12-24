import { useMemo, useState } from "react";
import type { FarmId } from "../../types";
import type { PatrolEvent } from "../../video-api";
import type { DemoCameraManifest } from "../demo-cameras";
import { L, prose } from "../i18n";
import { ModuleTag } from "../ModuleTag";
import { shortStamp } from "../time-format";
import type { CameraAsk } from "./camera-ask";
import { agreement, agreementNote, agreementWord, answeredBefore, answeredByReading, answeredNow, answeredState, checkQuestion, evidenceOf, farApart, questionsFor, readRows, readingOf, recordEvidence, restsOn, segmentStill, sharedChecks, sharedQuestion } from "./camera-model";
import type { Answered, CameraItem, CameraQuestion, Evidence } from "./camera-model";
import { ExamplePlate, Still, Verdict, WaitButton } from "./camera-parts";
import { PublicViews, usePublicFootage } from "./camera-public";
import { AnswerText } from "./camera-questions";
import { useSegments } from "./camera-segments";

type Topic =
  | { kind: "asked"; id: string; question: string; source: string; views: { item: CameraItem; q: CameraQuestion }[] }
  | { kind: "read"; id: string; question: string; source: string; check: string; views: { item: CameraItem }[] }
  | { kind: "public"; id: string; question: string; source: string; views: [] };

/**
 * One question, two cameras, side by side: what each answered, from which
 * frame, when, and why one held back. It says whether the answers agree and
 * which view the answer rests on; whether it is right is for the person who
 * goes and looks.
 */
export function CameraCompare({ farmId, items, current, manifest, readOn, records, ask, zoneLabel, onOpen }: {
  farmId: FarmId;
  items: CameraItem[];
  /** The camera open above, whose own question is shown first. */
  current: string | null;
  manifest: DemoCameraManifest | null;
  readOn: string;
  records: PatrolEvent[];
  ask: CameraAsk;
  zoneLabel: (id?: string | null) => string;
  onOpen: (id: string) => void;
}) {
  const publicFootage = usePublicFootage(farmId);
  const [chosen, setChosen] = useState<string | null>(null);
  const topics = useMemo<Topic[]>(() => {
    const byId = (id: string) => items.find((c) => c.id === id);
    const asked = (manifest?.multiview ?? []).map((m): Topic => ({
      kind: "asked", id: m.id, question: sharedQuestion(m), source: L("두 카메라에 같은 질문", "One question to two cameras"),
      views: m.candidates.flatMap((c) => {
        const item = byId(c.camera_id), q = questionsFor(c.camera_id, manifest).find((x) => x.id === m.id);
        return item && q ? [{ item, q }] : [];
      }),
    }));
    const read = sharedChecks(items.flatMap((c) => (c.feed ? [c.feed] : []))).map((s): Topic => ({
      kind: "read", id: `${s.zoneId}:${s.check}`, question: checkQuestion(s.check, zoneLabel(s.zoneId)), source: L("카메라별 마지막 판독", "Each camera's last reading"), check: s.check,
      views: s.cameraIds.flatMap((id) => byId(id) ?? []).slice(0, 2).map((item) => ({ item })),
    }));
    const set = publicFootage.sample;
    return [
      ...[...asked, ...read].filter((t) => t.views.length > 1),
      ...(set ? [{ kind: "public" as const, id: "public", question: prose(set.question), source: L("공개 연구 영상, 이 농장이 아님", "Public research footage, not this farm"), views: [] as [] }] : []),
    ];
  }, [items, manifest, publicFootage.sample, zoneLabel]);
  if (!topics.length) return null;
  const topic = topics.find((t) => t.id === chosen) ?? topics.find((t) => t.views.some((v) => v.item.id === current)) ?? topics[0];
  return (
    <section className="con-camera-compare" id="con-camera-compare" aria-labelledby="con-camera-compare-title">
      <h3 id="con-camera-compare-title" className="con-sub" tabIndex={-1}>{L("두 화면 비교", "Two views compared")}</h3>
      <div className="con-camera-compared">
        <ul className="con-camera-topics" aria-label={L("비교할 질문", "Questions to compare")}>
          {topics.map((t) => <li key={t.id}><button type="button" aria-pressed={t.id === topic.id} onClick={() => setChosen(t.id)}><span>{t.question}</span><small>{t.source}</small></button></li>)}
        </ul>
        {topic.kind === "asked" ? <AskedViews key={topic.id} {...{ farmId, readOn, ask, onOpen }} views={topic.views} />
          : topic.kind === "read" ? <ReadViews key={topic.id} {...{ farmId, records, onOpen }} check={topic.check} views={topic.views} />
          : <PublicViews farmId={farmId} footage={publicFootage} />}
      </div>
      <ModuleTag id="video" diagram={publicFootage.diagram} live={publicFootage.summary} />
    </section>
  );
}

function View({ farmId, item, answer, used = false, when, evidence, still, clip, onOpen }: {
  farmId: FarmId; item: CameraItem; answer: Answered | null; /** The answer to the question rests on this view. */ used?: boolean; when: string; evidence: { path: string | null; at: number | null }; still: boolean; clip?: string | null; onOpen: (id: string) => void;
}) {
  return (
    <li>
      <button type="button" className="con-camera-view" aria-label={L(`${item.name} 카메라 보기`, `Open ${item.name}`)} onClick={() => onOpen(item.id)}>
        <Still farmId={farmId} path={evidence.path} at={evidence.at} clip={clip} box={answer?.box} state={answer ? answeredState(answer) : "clear"} label={answer?.label} />
        {item.synthetic && <span className="con-camera-plates"><ExamplePlate still={still} /></span>}
      </button>
      <h4>{item.name}{item.where && <small>{item.where}</small>}{used && <span className="con-tag is-info">{L("근거로 채택", "Used as evidence")}</span>}</h4>
      {answer ? <AnswerText answer={answer} when={when} /> : <p className="con-camera-note">{when}</p>}
    </li>
  );
}

function AskedViews({ farmId, views, readOn, ask, onOpen }: { farmId: FarmId; views: { item: CameraItem; q: CameraQuestion }[]; readOn: string; ask: CameraAsk; onOpen: (id: string) => void }) {
  const said = views.map(({ item, q }) => ({ item, q, a: ask.asked(item, q.text) }));
  const running = said.some((s) => s.a?.status === "running"), tried = said.some((s) => s.a && s.a.status !== "running");
  // Those still without an answer. When only some are, the button asks just them.
  const left = said.filter((s) => !s.a?.reply), some = left.length > 0 && left.length < said.length;
  // The reading saved on the example stills stands in until a camera has answered, never beside an answer of today.
  const saved = left.length === said.length && views.every((v) => v.q.saved);
  const answers = said.map((s) => (s.a?.reply ? answeredNow(s.a.reply, s.q.saved) : saved ? answeredBefore(s.q.saved!) : null));
  const known = answers.flatMap((a) => a ?? []);
  const verdict = known.length === views.length ? agreement(known) : null, rests = verdict ? restsOn(known) : null;
  return (
    <div className="con-camera-topic" aria-busy={running || undefined}>
      <Verdict
        note={!saved ? (verdict ? agreementNote(verdict, rests !== null) : "") : tried ? L(`지금은 답을 받지 못해 ${readOn} 예시 사진 판독을 보입니다.`, `No answer right now, so the example stills read ${readOn} are shown.`) : L(`${readOn} 예시 사진 판독`, `Example stills read ${readOn}`)}
        action={
          <WaitButton className={left.length ? "fm-primary" : "con-btn"} waiting={running} onClick={() => (some ? left : said).forEach(({ item, q }) => void ask.ask(item, q.text))}>
            {running ? L("판독 중", "Reading") : some ? L(`${left[0].item.name}에도 묻기`, `Ask ${left[0].item.name} too`) : tried ? L("다시 묻기", "Ask again") : L("지금 두 카메라에 묻기", "Ask both cameras now")}
          </WaitButton>
        }
      >
        {verdict ? agreementWord(verdict) : running ? L("두 카메라를 판독하는 중", "Reading both cameras") : some ? L("한 카메라만 답함", "Only one camera answered") : L("답을 받지 못함", "No answer")}
      </Verdict>
      <ul className="con-camera-views">
        {said.map(({ item, a }, i) => {
          const r = a?.reply, answer = answers[i], old = saved || !item.feed;
          return (
            <View
              key={item.id} farmId={farmId} item={item} answer={answer} used={rests === i} still={old} onOpen={onOpen}
              evidence={{ path: r?.frame_url ?? (old ? item.example?.image ?? null : segmentStill(item.feed?.latest ?? null)), at: null }}
              clip={old ? null : item.feed?.latest?.video_url}
              when={r ? L(`${r.recorded_at ? `${shortStamp(r.recorded_at)} 녹화를 ` : ""}${shortStamp(a!.at)}에 판독`, `${r.recorded_at ? `recorded ${shortStamp(r.recorded_at)}, ` : ""}read ${shortStamp(a!.at)}`)
                : answer ? "" : a?.status === "running" ? L("판독 중", "Reading") : a ? L("답을 받지 못했습니다.", "No answer came.") : L("이 카메라에는 아직 묻지 않았습니다.", "This camera has not been asked yet.")}
            />
          );
        })}
      </ul>
    </div>
  );
}

function ReadViews({ farmId, views, check, records, onOpen }: { farmId: FarmId; views: { item: CameraItem }[]; check: string; records: PatrolEvent[]; onOpen: (id: string) => void }) {
  const rows = views.map(({ item }) => readRows(item.feed?.latest).find((r) => r.id === check) ?? null);
  const verdict = agreement(rows.flatMap((r) => r ?? []));
  return (
    <div className="con-camera-topic">
      <Verdict note={verdict && farApart(views.map(({ item }) => readingOf(item.feed?.latest))) ? L("두 녹화의 시각이 서로 다릅니다.", "The two recordings are from different times.") : ""}>{verdict ? agreementWord(verdict) : L("판독 없음", "Not read")}</Verdict>
      <ul className="con-camera-views">{views.map(({ item }) => <ReadView key={item.id} {...{ farmId, item, check, records, onOpen }} />)}</ul>
    </div>
  );
}
function ReadView({ farmId, item, check, records, onOpen }: { farmId: FarmId; item: CameraItem; check: string; records: PatrolEvent[]; onOpen: (id: string) => void }) {
  const { list } = useSegments(farmId, item.feed);
  const latest = item.feed!.latest!, row = readRows(latest).find((r) => r.id === check)!;
  const record = records.find((e) => e.camera_id === item.id && e.check_id === check && e.source === "camera_reading");
  const found: Evidence = evidenceOf(row, latest, list ?? []), evidence = found.frames.length || !record ? found : recordEvidence(record);
  const source = list?.find((s) => s.id === evidence.segmentId);
  const frame = evidence.frames[0] ?? null, recorded = evidence.recordedAt ?? readingOf(latest);
  // The outline is only true on the frame it was drawn for.
  const answer = { ...answeredByReading(row), box: frame?.box ?? null };
  return (
    <View
      farmId={farmId} item={item} still={false} onOpen={onOpen} answer={answer}
      evidence={{ path: frame?.path ?? (list ? segmentStill(latest) : null), at: frame?.at ?? null }} clip={frame ? source?.video_url ?? record?.analysis?.video_url : list ? latest.video_url : null}
      when={L(`${shortStamp(recorded)} 녹화`, `recorded ${shortStamp(recorded)}`)}
    />
  );
}
