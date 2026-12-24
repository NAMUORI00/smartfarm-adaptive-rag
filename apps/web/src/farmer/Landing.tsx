import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import type { useFarmRuntime } from "./useFarmRuntime";
import type { StartIntent } from "./FarmerWorkspace";
import { FarmIcon } from "./FarmIcon";
import { Prefs, usePrefs } from "./Prefs";
import { getLang, L } from "./i18n";
import { knowledgeComposition } from "./assist-api";
import type { KnowledgeComposition } from "./assist-api";
import { ArchitectureFigure } from "./ArchitectureFigure";
import { LandingResearch } from "./LandingFlows";
import { ReplayNote } from "./ReplayNote";
import { studyTargets } from "./flow-model";
import { pickKnowledgeTurn } from "./how-it-works";
import { systemName } from "./study-refs";
import { useStill } from "./motion";
import { useInSteps } from "./in-steps";
import { farmNow } from "./console/landing-now";
import type { FarmNow } from "./console/landing-now";
import { isConsoleHash } from "./console/route";
import "./console/landing.css";

type Runtime = ReturnType<typeof useFarmRuntime>;

/** Kept while the page is open, so the browser's back button finds this page as it was left. */
let library: KnowledgeComposition | undefined, leftAt = 0, cameBack = false;
if (typeof window !== "undefined") window.addEventListener("popstate", () => { cameBack = !isConsoleHash(location.hash); }, true);

const BAR = 56;
/** Whether an element is out of sight, under the bar or below the screen. */
function useOutOfSight(ref: RefObject<Element | null>): boolean {
  const [out, setOut] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const seen = new IntersectionObserver(([e]) => setOut(!e.isIntersecting), { rootMargin: `-${BAR}px 0px 0px 0px` });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, [ref]);
  return out;
}

/**
 * The introduction, one of two parts beside the working dashboard and made of
 * the same plates. Figure 1 shows the whole system, with this farm's state on
 * a line above it; below it the three studies are explained in order, each
 * where it works in the farm system and run on a farm example (real records or
 * a run made now). Working with the farm happens in the dashboard.
 */
export function Landing({ runtime, onEnter, onResearch }: { runtime: Runtime; onEnter: (intent?: StartIntent) => void; onResearch: () => void }) {
  const { resolved } = usePrefs();
  const { still } = useStill();
  // Undefined while it is on the way, null when it did not come; asked for again once the farm answers.
  const [composition, setComposition] = useState<KnowledgeComposition | null | undefined>(library);
  useEffect(() => { void knowledgeComposition(runtime.farmId).then((c) => { library = c; setComposition(c); }).catch(() => setComposition((c) => c ?? null)); }, [runtime.farmId, runtime.unreached]);
  // What is below the first screen is drawn a moment later and in small pieces, so the first words and the way in do not wait for it.
  // Someone coming back to a place further down gets the page whole.
  const [whole] = useState(() => cameBack);
  const step = useInSteps(5, { whole });
  // The browser puts the page back by itself only when it is drawn in time.
  useLayoutEffect(() => {
    if (cameBack) window.scrollTo(0, leftAt);
    cameBack = false;
    const keep = () => { leftAt = window.scrollY; };
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep);
  }, []);
  // The bar says the name and offers the way in only while the page's own, larger ones are out of sight: neither is on the screen twice.
  const name = useRef<HTMLHeadingElement>(null), way = useRef<HTMLButtonElement>(null);
  const nameGone = useOutOfSight(name), wayGone = useOutOfSight(way);
  // Where each study is at work in the dashboard, so a visitor can open the real case.
  const targets = studyTargets({
    askedAt: pickKnowledgeTurn(runtime.turns)?.queryContext,
    metrics: runtime.snapshot?.metrics ?? [],
    actuators: runtime.snapshot?.actuators ?? [],
    firstZone: runtime.layout?.zones[0]?.id ?? null,
  });
  return (
    <main className="farmer-workspace con-land" data-theme={resolved} data-still={still || undefined}>
      <div className="con con-land-page">
        <header className="con-land-bar">
          <div className="con-land-in">
            <strong className={nameGone ? undefined : "is-away"}>{systemName()}</strong>
            <button type="button" className={`con-land-enter ${wayGone ? "" : "is-away"}`} onClick={() => onEnter()}>{L("대시보드", "Dashboard")}</button>
            <Prefs compact />
          </div>
        </header>
        <section className="con-land-top" aria-labelledby="lp-title">
          <div className="con-land-in">
            <h1 id="lp-title" ref={name}>{systemName()}</h1>
            <p>{L("센서 값으로 상태를 판단하고, 질문에는 근거를 붙여 답합니다. 설비는 사람이 허용한 것만 움직입니다.", "It judges the farm's state from sensor readings and answers questions with their sources. Equipment changes only when a person allows it.")}</p>
            <NowLine runtime={runtime} way={way} onOpen={() => onEnter()} />
          </div>
        </section>
        {step > 0 && <div className="con-land-ground"><div className="con-land-in"><ArchitectureFigure onEnter={onEnter} /></div></div>}
        <LandingResearch upTo={step - 1} runtime={runtime} composition={composition} targets={targets} onEnter={onEnter} />
        {step > 4 && <footer className="con-land-foot">
          <div className="con-land-in">
            <div>
              <ReplayNote />
              <p>{L("센서 값은 구역 공용입니다. 카메라 화면은 생성한 예시 영상과 이미지, 공개 연구 영상입니다. 설비는 사람이 허용해야 움직입니다.", "Sensor values are shared per zone. Camera views are generated example videos and images and public research footage. Equipment moves only when a person allows it.")}</p>
            </div>
            <button type="button" className="con-btn" onClick={onResearch}>{L("연구 모듈 지도", "Research module map")}<FarmIcon name="chevron" /></button>
          </div>
        </footer>}
      </div>
    </main>
  );
}

/** This farm at a glance, as an instrument's plate reads: a small name over each figure, one line between them. */
function NowLine({ runtime: r, way, onOpen }: { runtime: Runtime; way: RefObject<HTMLButtonElement | null>; onOpen: () => void }) {
  const now: FarmNow = farmNow({
    snapshot: r.snapshot, connected: r.connected, unreached: r.unreached, replay: typeof window !== "undefined" && !!window.__smartfarmReplay,
    layout: r.layout, cycles: r.cycles, cyclesState: r.cyclesState, cases: r.cases, approvals: r.approvals,
  });
  const down = now.line.state === "down", ko = getLang() === "ko";
  // A figure that has not come yet keeps its place; one that will not come is said so.
  const wait = (failed: boolean) => (failed ? <span className="is-none">{L("받지 못함", "Not received")}</span> : <span className="con-land-now-wait"><span className="con-sr">{L("받는 중", "Receiving")}</span></span>);
  const of = (part: number, whole: number, unit: [string, string]): ReactNode => (ko ? <><small>{`${whole}${unit[0]} 가운데`}</small> <b>{`${part}${unit[0]}`}</b></> : <><b>{part}</b> <small>{`of ${whole} ${unit[1]}`}</small></>);
  return (
    <div className={`con-land-now ${down ? "is-down" : ""}`}>
      <dl>
        <div className="is-farm"><dt>{L("지금 이 농장", "This farm now")}</dt><dd><b>{now.farm}</b></dd></div>
        <div className="is-line">
          <dt>{L("수신", "Readings")}</dt>
          <dd><span role="status"><i className={`con-lamp ${{ ok: "is-ok", wait: "is-off", down: "is-warn" }[now.line.state]}`} aria-hidden="true" /><b>{now.line.text}</b></span>{now.line.at && <small className="con-num">{down ? L(`마지막 ${now.line.at}`, `last ${now.line.at}`) : now.line.at}</small>}</dd>
        </div>
        <div><dt>{L("재배 중인 단", "Tiers growing")}</dt><dd>{now.crops ? of(now.crops.planted, now.crops.tiers, ["단", "tiers"]) : wait(r.cyclesState === "failed" || r.layoutState === "failed" || (r.unreached && !r.layout))}</dd></div>
        <div><dt>{L("가동 중인 설비", "Equipment running")}</dt><dd>{now.machines ? of(now.machines.running, now.machines.total, ["대", "devices"]) : wait(r.unreached || !!r.snapshot)}</dd></div>
        <div>
          <dt>{L("풀리지 않은 경보", "Open alerts")}</dt>
          <dd>{now.alerts ? (now.alerts.count ? <><i className={`con-lamp is-${now.alerts.tone}`} aria-hidden="true" /><b>{L(`${now.alerts.count}건`, String(now.alerts.count))}</b></> : <b>{L("없음", "None")}</b>) : wait(r.unreached)}</dd>
        </div>
      </dl>
      <button ref={way} type="button" className="con-btn is-main" onClick={onOpen}>{L("대시보드 열기", "Open the dashboard")}</button>
    </div>
  );
}
