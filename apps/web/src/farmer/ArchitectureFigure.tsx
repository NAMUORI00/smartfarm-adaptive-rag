import { Fragment } from "react";
import type { StartIntent } from "./FarmerWorkspace";
import { FarmIcon } from "./FarmIcon";
import type { IconName } from "./FarmIcon";
import { getLang, josa, L } from "./i18n";
import type { Lane } from "./flow-model";
import { laneName } from "./flow-model";
import { LaneMark } from "./FlowLanes";
import { Site } from "./console/landing-site";
import { STUDIES, studyDesign, studyReference, systemName } from "./study-refs";
import type { StudyNo } from "./study-refs";
import { reducedMotion } from "./motion";

/*
 * Figure 1: the whole system as four layers, the farmer's screen, the AI
 * models, the operations server, and the site with the sources it reads. The
 * system has one fixed name; each of its three AI functions carries one
 * study's detailed design, cited under the figure as references [1] to [3].
 * The arrows between the layers say what passes. The top row opens the
 * dashboard at that feature; a function takes the reader to its explanation
 * further down the page.
 *
 * It is laid out as text on a grid, never scaled: a layer is a row, a function
 * is a column, and a phone stacks the same boxes. Only the greenhouse at the
 * bottom is a drawing, made at the size it is shown.
 */
type Way = "up" | "down" | "both";
/** What passes between two layers: under which function, on its first or second line, which way, and whether the AI made it. */
type Wire = { col: StudyNo; at: "a" | "b"; way: Way; text: string; ai?: boolean; line?: string };

/** The figure's own name for a layer (the flows keep "농장 현장" for the bottom one: the guides are not on site). */
const figureLane = (lane: Lane) => (lane === "field" ? L("현장과 자료", "Site and sources") : laneName(lane));

/**
 * Down the page to a study's explanation (its section keeps clear of the top
 * bar). The flows above it can still grow while their records arrive, so the
 * section is followed until it stays at the top; the reader's own scrolling or
 * a key ends the follow at once.
 */
function showStudy(no: StudyNo) {
  const el = document.getElementById(`lp-r${no}`);
  if (!el) return;
  const go = () => el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  go();
  // The keyboard goes on from there, not from the figure it left.
  document.getElementById(`lp-r${no}-title`)?.focus({ preventScroll: true });
  const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
  const inputs = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  let done = false;
  // The scroll already under way ends with it, where the reader is.
  const stop = () => { if (!done) window.scrollTo({ top: window.scrollY, behavior: "instant" }); done = true; };
  let finished = false;
  const cleanup = () => { finished = true; for (const type of inputs) window.removeEventListener(type, stop); };
  // From the next frame: the Enter or click that asked for the scroll is not the reader taking over.
  requestAnimationFrame(() => { if (!finished) for (const type of inputs) window.addEventListener(type, stop, { passive: true }); });
  const until = performance.now() + 4000;
  let last = Number.NaN, calm = 0;
  const follow = () => {
    const top = el.getBoundingClientRect().top;
    const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    calm = Math.abs(top - last) < 0.5 ? calm + 1 : 0;
    last = top;
    if (done || performance.now() > until || (calm >= 8 && (Math.abs(top - margin) <= 2 || atBottom))) { cleanup(); return; }
    // At rest but not at the top: the page grew under the scroll, so go the rest of the way.
    if (calm >= 8) { go(); calm = 0; }
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
}

export function ArchitectureFigure({ onEnter }: { onEnter: (intent?: StartIntent) => void }) {
  const entry = (icon: IconName, title: string, go: StartIntent | undefined) => (
    <button type="button" className="con-land-entry" aria-label={L(`${title} 열기`, `Open ${title}`)} onClick={() => onEnter(go)}>
      <FarmIcon name={icon} /><span>{title}</span><FarmIcon name="chevron" />
    </button>
  );
  const studies: { no: StudyNo; title: string; role: string; kind: string }[] = [
    { no: 1, title: L("LLM RAG 상담", "LLM RAG advisor"), role: L("재배 자료를 찾아 근거와 함께 답변", "Answers with sources from the guides"), kind: "LLM" },
    { no: 2, title: L("카메라 관제", "Camera monitoring"), role: L("근거가 보이는 화면만 골라 판독", "Reads only the view that shows it"), kind: "VLM" },
    { no: 3, title: L("센서 불일치 확인", "Sensor mismatch checks"), role: L("어긋난 값과 답변을 다시 확인", "Rechecks mismatched values and answers"), kind: L("규칙", "Rules") },
  ];
  const server: [string, string][] = [
    [L("재배 자료 저장소", "Guide library"), L("재배 문헌 색인과 근거 검색", "indexed guides, grounded search")],
    [L("영상 기록", "Video records"), L("촬영 화면, AI 판독 결과", "frames, AI readings")],
    [L("운영 기록과 설비 제어", "Records and control"), L("수신, 품질 검사, 허용, 실행", "intake, checks, approval, commands")],
  ];
  return (
    <figure className="con-land-arch" aria-labelledby="con-land-fig-cap">
      <h2 id="con-land-fig-title" className="con-sr">{L(`${systemName()}의 전체 구조와 세부 설계`, `Overall architecture and detailed designs of the ${systemName()}`)}</h2>
      <Layer lane="screen">
        <div className="con-land-pair is-1">
          {entry("advisor", L("AI 상담", "AI advisor"), { kind: "chat" })}
          {entry("book", L("자료실", "Library"), { kind: "library" })}
        </div>
        <div className="is-2">{entry("camera", L("카메라", "Cameras"), { kind: "camera" })}</div>
        <div className="is-3">{entry("map", L("배치도", "Farm plan"), undefined)}</div>
      </Layer>
      <Wires between={["screen", "ai"]} wires={[
        { col: 1, at: "a", way: "up", ai: true, text: L("근거 있는 답변", "answer") },
        { col: 1, at: "b", way: "down", text: L("질문", "question") },
        { col: 2, at: "a", way: "up", ai: true, text: L("판독 결과", "reading") },
        { col: 2, at: "b", way: "down", text: L("질문", "question") },
        { col: 3, at: "a", way: "up", ai: true, text: L("알림", "alerts") },
        { col: 3, at: "b", way: "down", text: L("허용", "approval") },
      ]} />
      <Layer lane="ai">
        {studies.map((st) => (
          <button key={st.no} type="button" className={`con-land-study is-${st.no}`} onClick={() => showStudy(st.no)}>
            <span className="con-land-study-top">
              <span className="con-land-study-name"><i className="con-land-no is-ai">{st.no}</i>{" "}<b><em className="con-tag is-ai">{st.kind}</em>{" "}{st.title}</b></span>{" "}
              <span className="con-land-study-role">{st.role}</span>
            </span>{" "}
            <span className="con-land-study-design"><small>{L(`세부 설계 [${st.no}]`, `Design [${st.no}]`)}</small>{" "}<u><span>{L("설명 보기", "Explained below")}</span><FarmIcon name="down" /></u>{" "}<b>{studyDesign(st.no)}</b></span>
          </button>
        ))}
      </Layer>
      <Wires between={["ai", "server"]} wires={[
        { col: 1, at: "a", way: "up", text: L("찾은 자료", "passages found") },
        { col: 2, at: "a", way: "up", text: L("판독할 화면", "views") },
        { col: 3, at: "a", way: "up", text: L("센서 상태", "sensor state") },
        { col: 3, at: "b", way: "both", ai: true, text: L("허용 시점 재확인", "recheck") },
      ]} />
      <Layer lane="server">
        {server.map(([title, sub], i) => <p key={title} className={`con-land-store is-${i + 1}`}><b>{title}</b><span>{sub}</span></p>)}
      </Layer>
      <Wires between={["server", "field"]} wires={[
        { col: 1, at: "a", way: "up", line: "index", text: L("색인", "indexed") },
        { col: 2, at: "a", way: "up", line: "frames", text: L("영상", "frames") },
        { col: 3, at: "a", way: "up", line: "readings", text: L("센서 값", "readings") },
        { col: 3, at: "b", way: "down", line: "command", text: L("제어 명령", "control commands") },
      ]} />
      <Layer lane="field"><Site /></Layer>
      <figcaption id="con-land-fig-cap">
        <b>{L("그림 1.", "Figure 1.")}</b> {L(`${systemName()}의 전체 구조. 세 AI 기능은 참고 문헌 [1], [2], [3]의 연구를 각각 세부 설계로 구현했습니다. 맨 위 줄을 누르면 대시보드의 그 기능이, 기능 상자를 누르면 아래의 설명이 열립니다.`, `Overall architecture of the ${systemName()}. Each of the three AI functions implements the design of one study, references [1], [2] and [3]. The top row opens that feature in the dashboard; a function box takes you to its explanation below.`)}
      </figcaption>
      <StudyReferences />
    </figure>
  );
}

function Layer({ lane, children }: { lane: Lane; children: React.ReactNode }) {
  const id = `con-land-layer-${lane}`;
  return (
    <section className={`con-land-layer is-${lane}`} aria-labelledby={id}>
      <h3 id={id}><LaneMark lane={lane} /><span>{lane === "ai" ? L("모델", "models") : figureLane(lane)}</span></h3>
      {children}
    </section>
  );
}

/** The arrows between two layers. A phone gathers them into one line up and one line down: the first of each draws it, and what is said twice is said once. */
function Wires({ between: [upper, lower], wires }: { between: [Lane, Lane]; wires: Wire[] }) {
  const lead = (w: Wire) => wires.find((x) => x.way === w.way) === w, twin = (w: Wire) => wires.find((x) => x.way === w.way && x.text === w.text) !== w;
  const way = { up: L("위로", "up"), down: L("아래로", "down"), both: L("위아래로", "both ways") };
  return (
    <ul className={`con-land-wires is-over-${lower}`} aria-label={L(`${figureLane(upper)}${josa(figureLane(upper), "과", "와")} ${figureLane(lower)} 사이에 오가는 것`, `What passes between ${figureLane(upper)} and ${figureLane(lower)}`)}>
      {wires.map((w) => (
        <li key={`${w.col}${w.at}`} data-line={w.line} className={`is-${w.col} is-${w.at} is-${w.way} ${w.ai ? "is-ai" : ""} ${lead(w) ? "is-lead" : ""} ${twin(w) ? "is-twin" : ""}`}>
          {w.way === "both" && <i aria-hidden="true" />}
          <span className="con-sr">{way[w.way]} </span>{w.text}
        </li>
      ))}
    </ul>
  );
}

/** The studies the figure's detailed designs come from, cited as a figure's sources are, each under its function. */
export function StudyReferences() {
  return (
    <section className="con-land-refs" aria-labelledby="con-land-refs-title">
      <h3 id="con-land-refs-title">{L("참고 문헌", "References")}</h3>
      <ol>
        {STUDIES.map((no) => {
          const r = studyReference(no);
          return (
            <li key={no} id={`fm-ref-${no}`}>
              <b>[{no}]</b>
              <span>
                {r.authors}, “<cite lang={getLang() === "ko" ? undefined : r.titleLang}>{r.title}</cite>”, {r.venue.split(/(\d+–\d+)/).map((part, i) => (i % 2 ? <i key={i}>{part}</i> : part))}.
                {r.doi && <> <a href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">doi:{r.doi.split(/(?<=[/.])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</a></>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
