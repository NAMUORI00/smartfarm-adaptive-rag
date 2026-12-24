import { useEffect, useState } from "react";
import { getAdvisorSessions } from "../../api";
import type { useFarmRuntime } from "../useFarmRuntime";
import type { StartIntent } from "../FarmerWorkspace";
import type { KnowledgeComposition } from "../assist-api";
import { FlowBoard } from "../FlowLanes";
import type { FlowFeed, FlowStep } from "../FlowLanes";
import { readingEvidence } from "../flow-model";
import { CHANNELS, channelCounts, channelName, graphUsed, pickKnowledgeTurn, rankedSources, readable, routeWeights } from "../how-it-works";
import type { Channel } from "../how-it-works";
import { getLang, L, place, prose, term } from "../i18n";
import { kindName } from "../library-entries";
import { stamp } from "../time-format";
import { answerParts, askedFirst, searched, sourceParts, together } from "./landing-line";

type Runtime = ReturnType<typeof useFarmRuntime>;

const count = (n: number) => n.toLocaleString(getLang() === "ko" ? "ko-KR" : "en-US");
/** A record's own Korean stays Korean on the English screen, and is marked so. */
export const inKorean = (text: string) => (getLang() !== "ko" && /[가-힣]/.test(text) ? "ko" : undefined);

/** What each search method looks through in the library. */
const CHANNEL_INDEX: Record<Channel, [string, string]> = {
  dense: ["조각의 의미 벡터", "passage meaning vectors"],
  sparse: ["조각의 낱말 색인", "passage word index"],
  graph: ["자료에서 뽑은 관계", "relations drawn from the guides"],
};

/** The guide library the advisor searches: guides cut into pages and passages, by kind of source. */
function Library({ c }: { c: KnowledgeComposition }) {
  const parts: [number, string][] = [[c.guides, L("등록 자료", "guide records")], [c.documents, L("쪽과 섹션", "pages")], [c.chunks, L("검색 조각", "passages")]];
  if (c.graph_edges > 0) parts.push([c.graph_edges, L("뽑은 관계", "relations")]);
  return (
    <>
      <dl className="con-land-store-parts">{parts.map(([n, name]) => <div key={name}><dt>{name}</dt><dd>{count(n)}</dd></div>)}</dl>
      <span className="con-land-share" aria-hidden="true">{c.by_kind.map((k, i) => <i key={k.evidence_class} className={`is-${Math.min(i, 3)}`} style={{ flexGrow: Math.max(k.guides, 1) }} />)}</span>
      <ul className="con-land-kinds">{c.by_kind.map((k, i) => <li key={k.evidence_class}><i className={`is-${Math.min(i, 3)}`} aria-hidden="true" />{kindName(k.evidence_class)}<b>{count(k.guides)}</b></li>)}</ul>
      <p className="con-land-note">{L("한 책을 나눠 등록한 자료는 따로 셉니다. 자료실은 책 단위로 묶어 보입니다.", "A book added in parts counts once for each part; the library groups them by book.")}</p>
    </>
  );
}

/** A quoted sentence with its source's number, which never stands on a line without the last word. */
function Cited({ text, no }: { text: string; no: number }) {
  const cut = text.lastIndexOf(" ") + 1;
  return <>{text.slice(0, cut)}<span className="con-land-keep">{text.slice(cut)} <i className="con-land-mark">{no}</i></span></>;
}

/** Study 1: one saved question, from how it was searched to the answer with its sources. */
export function AskFlow({ runtime, composition, onEnter }: { runtime: Runtime; composition: KnowledgeComposition | null | undefined; onEnter: (intent?: StartIntent) => void }) {
  const turn = pickKnowledgeTurn(runtime.turns);
  // Whether there are saved answers at all is asked of their list: they come in one large reply, on a slow line long after everything else.
  const [saved, setSaved] = useState<"some" | "none" | "missed" | null>(null), farmId = runtime.farmId, here = !!turn;
  useEffect(() => {
    if (here) return;
    let on = true;
    void getAdvisorSessions(farmId).then((list) => (list[0]?.turnCount ? "some" : "none"), () => "missed" as const).then((said) => { if (on) setSaved(said); });
    return () => { on = false; };
  }, [farmId, here]);
  const route = turn?.retrieval.route, weights = routeWeights(route), counts = turn ? channelCounts(turn.retrieval) : {};
  const question = prose(turn?.userMessage?.content ?? "");
  const ranked = turn ? rankedSources(turn.evidence) : { documents: [], readings: [] };
  const documents = searched(ranked.documents), top = documents.slice(0, 3), best = Math.max(...top.map((d) => d.score ?? 0), 1e-9);
  // The same reading from two zones is named with its zone ("상대 습도, A구역").
  const zoneOf = (source: string) => { const n = source.match(/(\d+)\s*구역/)?.[1]; const id = n === "1" ? "zone-a" : n === "2" ? "zone-b" : null; return id ? place(runtime.layout?.zones.find((z) => z.id === id)?.label ?? "") : null; };
  const values = askedFirst(ranked.readings.map((e) => { const v = readingEvidence(e.source, e.excerpt); return v ? { ...v, zone: zoneOf(e.source) } : null; }).filter((v): v is NonNullable<typeof v> => !!v), question);
  const parts = turn ? answerParts(turn.assistantMessage?.content ?? "", question, top, (raw) => readable(raw, (iso) => stamp(iso))) : [];
  const cited = [...new Set(parts.map((p) => p.cite).filter((c): c is number => c !== null))].sort();
  // Whether a language model wrote the answer; the page names the kind of model, not the product.
  const byModel = !!turn?.execution.model, korean = parts.some((p) => inKorean(p.text));
  const steps: FlowStep[] = [
    { id: "q", lane: "screen", title: L("질문 입력", "Question"), wide: [1], mid: [1], out: L("질문", "question"), body: turn && <p className="con-land-say" lang={inKorean(question)}>{question}</p> },
    {
      id: "how", lane: "ai", title: L("검색 방식 결정", "Choosing the search"), role: L("질문마다 세 방식의 비중을 정함", "Weights three methods per question"), wide: [2], mid: [2],
      out: L("비중", "weights"),
      body: turn && (
        <ul className="con-land-bars">
          {CHANNELS.map((c) => <li key={c}><span>{channelName(c)}</span><i aria-hidden="true"><b className="is-ai" style={{ width: `${Math.round(weights[c] * 100)}%` }} /></i><em>{weights[c].toFixed(1)}</em></li>)}
        </ul>
      ),
    },
    {
      id: "find", lane: "ai", title: L("자료 검색", "Searching"), wide: [3], mid: [3],
      out: turn && L(`후보 ${count(turn.retrieval.candidateCount ?? 0)}`, `${count(turn.retrieval.candidateCount ?? 0)} candidates`),
      body: turn && (
        <ul className="con-land-rows is-inline">
          {CHANNELS.map((c) => <li key={c}><span>{channelName(c)}<small> {L(...CHANNEL_INDEX[c])}</small></span>{c === "graph" && !graphUsed(route) ? <em>{L("쓰지 않음", "not used")}</em> : <b>{counts[c] !== undefined ? count(counts[c]!) : "-"}</b>}</li>)}
        </ul>
      ),
    },
    {
      id: "rank", lane: "ai", title: L("검색 결과 통합", "Merging the results"), wide: [4], mid: [1, 1, 4, 2],
      out: turn && L(`자료 ${turn.retrieval.returnedCount ?? top.length}`, `${turn.retrieval.returnedCount ?? top.length} passages`),
      body: turn && (
        <>
          <p className="con-land-sub">{L("점수 높은 순", "Highest score first")}</p>
          <ol className="con-land-ranks">
            {top.map((d, i) => {
              const s = sourceParts(d.source);
              return <li key={d.id}><i className="con-land-mark">{i + 1}</i><span lang={inKorean(d.source)}>{s.title}{s.at && <small lang={getLang()}> {s.at}</small>}</span><u aria-hidden="true"><b style={{ width: `${Math.round(((d.score ?? 0) / best) * 100)}%` }} /></u></li>;
            })}
          </ol>
        </>
      ),
    },
    {
      id: "write", lane: "ai", title: L("답변 생성", "Writing the answer"), role: L("찾은 자료와 현재 값만 근거로 씀", "Grounded only in the guides and readings"), wide: [5], mid: [2, 1, 4], out: L("답변", "answer"),
      body: turn && (
        <>
          <em className={`con-tag ${byModel ? "is-ai" : "is-info"}`}>{byModel ? "LLM" : L("원문 발췌", "Quoted")}</em>
          <p className="con-land-note">{byModel ? L("대규모 언어 모델이 자료와 센서 값을 읽고 작성", "A large language model reads the guides and readings") : L("농장 자료가 있어 외부 모델로 보내지 않고 원문을 옮김", "Farm records inside: quoted, not sent to an outside model")}</p>
        </>
      ),
    },
    {
      id: "ans", lane: "screen", title: L("답변과 출처", "Answer and sources"), wide: [6, 1, 1, 2], mid: [3, 1, 4, 2],
      body: turn && (
        <>
          <div className="con-land-answer" lang={korean ? "ko" : undefined}>{parts.map((p, i) => <p key={i}>{p.cite === null ? together(p.text) : <Cited text={together(p.text)} no={p.cite + 1} />}</p>)}</div>
          {korean && <p className="con-land-note">Answered in Korean</p>}
          {cited.length > 0 && (
            <ul className="con-land-cites" aria-label={L("출처", "Sources")}>
              {cited.map((c) => { const s = sourceParts(top[c].source); return <li key={c}><i className="con-land-mark">{c + 1}</i><span lang={inKorean(top[c].source)}>{s.title}{s.at && <small lang={getLang()}> {s.at}</small>}</span></li>; })}
            </ul>
          )}
        </>
      ),
    },
  ];
  const feeds: FlowFeed[] = [
    { id: "store", to: "find", lane: "server", early: true, title: L("재배 자료 저장소", "Guide library"), wide: [1, 4, 2], mid: [1, 3, 2], label: composition && L(`조각 ${count(composition.chunks)}`, `${count(composition.chunks)} passages`), body: composition ? <Library c={composition} /> : <div className="con-land-store-none">{composition === null ? <p className="con-land-note">{L("자료 구성을 받지 못했습니다.", "What the library holds did not arrive.")}</p> : <i className="con-land-wait" aria-hidden="true" />}</div> },
    {
      id: "now", to: "write", lane: "field", title: L("현재 센서 값", "Current readings"), wide: [5, 1, 2], mid: [2, 1, 5], label: turn && L(`센서 값 ${values.length}`, `${values.length} readings`),
      body: turn && (
        <ul className="con-land-rows is-pairs">
          {values.slice(0, 4).map((v, i) => (
            <li key={`${v.name}:${v.zone ?? i}`} className={v.doubtful ? "is-doubt" : ""}>
              <span>{term(v.name)}{v.zone && values.filter((x) => x.name === v.name).length > 1 ? `, ${v.zone}` : ""}{v.doubtful && <small> {L("판단 제외", "Left out")}</small>}</span><b>{v.value}</b>
            </li>
          ))}
        </ul>
      ),
    },
  ];
  const lost = !turn && (runtime.unreached || saved === "missed"), state = turn ? "ready" : lost || saved === "none" || runtime.turns.length ? "none" : "wait";
  return (
    <FlowBoard
      title={L("질문에서 답변까지", "From a question to an answer")}
      notice={lost ? (
        <p className="con-land-said is-warn" role="status">
          {runtime.unreached
            ? L("농장에 연결하지 못해 상담 기록을 받지 못했습니다. 연결되면 이 순서로 채워집니다.", "The farm could not be reached, so the advisor's records did not arrive. They fill these steps once it is connected.")
            : L("상담 기록을 받지 못해 다시 요청하고 있습니다. 받으면 이 순서로 채워집니다.", "The advisor's records did not arrive and are being asked for again. They fill these steps once they come.")}
        </p>
      ) : state === "none" ? (
        <p className="con-land-said" role="status">
          {L("아직 재배 자료를 인용한 상담 기록이 없습니다. AI 상담에 질문하면 그 기록이 이 순서로 채워집니다.", "No answer citing the growing guides yet. Ask the AI advisor and its record fills these steps.")}
          <button type="button" className="con-btn" onClick={() => onEnter({ kind: "chat" })}>{L("AI 상담 열기", "Open AI advisor")}</button>
        </p>
      ) : null}
      steps={steps}
      feeds={feeds}
      columns={{ wide: [0.95, 1.05, 1.1, 1.4, 1.1, 1.5], mid: [1, 1, 1] }}
      resetKey={turn?.id ?? "none"}
      state={state}
      waiting={L("상담 기록 받는 중", "Receiving the advisor records")}
      hold={{ ko: [490, 958, 1113, 1311, 1428], en: [558, 958, 1183, 1361, 1557], wide: [1, 1], mid: [24, 0, 19, 24], down: [2, 5, 6, 0, 11, 4, 8, 21] }}
    />
  );
}
