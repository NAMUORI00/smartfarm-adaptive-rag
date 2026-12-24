import "./console/landing.css";
import { FarmIcon } from "./FarmIcon";
import type { IconName } from "./FarmIcon";
import { MODULES } from "./research-modules";
import { ModuleDiagram } from "./ModuleDiagram";
import { ModuleCode } from "./ModuleTag";
import type { ModuleId } from "./research-modules";
import { L } from "./i18n";

type Go = "plan" | "bed" | "advisor" | "devices" | "camera";

/** A farmer's day, step by step, with the research module that runs at each step. Built at render so it follows the language. */
const flow = (): { id: string; step: string; icon: IconName; what: string; modules: ModuleId[]; go: Go }[] => [
  { id: "plan", step: L("출근해서 배치도 보기", "Check the farm plan on arrival"), icon: "map", what: L("문제 있는 구역, 베드, 설비가 배치도에 표시됩니다.", "Zones, beds and equipment that need attention are marked on the plan."), modules: [], go: "plan" },
  { id: "bed", step: L("베드 상태 확인", "Check bed status"), icon: "bed", what: L("고른 베드만 3D로 보고 센서 값과 기준을 봅니다.", "View the chosen bed in 3D with its sensor values and target ranges."), modules: [], go: "bed" },
  { id: "ask", step: L("농장 상담에 묻기", "Ask the farm advisor"), icon: "advisor", what: L("측정값과 재배 자료로 답하고 출처를 붙입니다.", "Answers from readings and cultivation references, with sources cited."), modules: ["rag", "qact"], go: "advisor" },
  { id: "recheck", step: L("값이 바뀌면 답 다시 확인", "Recheck the answer when values change"), icon: "compare", what: L("바뀐 값에 기대는 부분만 다시 씁니다.", "Only the parts that depend on changed values are rewritten."), modules: ["sr"], go: "advisor" },
  { id: "approve", step: L("설비 조절 허용", "Allow an equipment change"), icon: "controls", what: L("허용 직전 상태를 다시 읽고, 달라졌으면 멈춥니다.", "State is reread just before the change is allowed; if it has moved, the command stops."), modules: ["gate"], go: "devices" },
  { id: "camera", step: L("카메라로 현장 확인", "Check the site by camera"), icon: "camera", what: L("근거가 보이는 화면만으로 답하고, 없으면 판단을 보류합니다.", "Answers only from views that show the evidence, and stays undecided otherwise."), modules: ["video"], go: "camera" },
];

/** The farmer's day down the page, and at each step the research modules that work there: what for, what they do, and in which code. */
export function ModuleMap({ onBack, onGo, showTags, onToggleTags }: {
  onBack: () => void;
  onGo: (target: Go) => void;
  showTags: boolean;
  onToggleTags: () => void;
}) {
  const steps = flow();
  return (
    <section className="con-view con-land-map" aria-labelledby="con-land-map-title">
      <header className="con-head">
        <h2 id="con-land-map-title">{L("연구 모듈 지도", "Research module map")}</h2>
        <p className="con-head-note">{L(`하루 일 ${steps.length}단계, 모듈 ${Object.keys(MODULES).length}개`, `${steps.length} steps of the day, ${Object.keys(MODULES).length} modules`)}</p>
        <div className="con-head-tools">
          <label className="con-land-map-check"><input type="checkbox" checked={showTags} onChange={onToggleTags} />{L("화면에 모듈 위치 표시", "Show module locations on screen")}</label>
          <button type="button" className="con-btn" onClick={onBack}>{L("배치도로", "Back to plan")}</button>
        </div>
      </header>
      <div className="con-body">
        <ol className="con-land-map-steps">
          {steps.map((f, i) => (
            <li key={f.id}>
              <i className={`con-land-no ${f.modules.length ? "is-ai" : ""}`}>{i + 1}</i>
              <div className="con-land-map-step">
                <h3><FarmIcon name={f.icon} />{f.step}</h3>
                <p>{f.what}</p>
                <button type="button" className="con-btn" aria-label={L(`${f.step}, 화면에서 보기`, `${f.step}, view on screen`)} onClick={() => onGo(f.go)}>{L("화면에서 보기", "View on screen")}<FarmIcon name="chevron" /></button>
              </div>
              <div className="con-land-map-mods">
                {f.modules.length === 0 && <p className="con-land-map-none">{L("연구 모듈 없음", "No research module")}</p>}
                {f.modules.map((id) => {
                  const m = MODULES[id];
                  return (
                    <article key={id} aria-labelledby={`con-land-map-${id}`}>
                      <h4 id={`con-land-map-${id}`}>{m.name}</h4>
                      <dl>
                        <div><dt>{L("현장 문제", "Field problem")}</dt><dd>{m.problem}</dd></div>
                        <div><dt>{L("하는 일", "What it does")}</dt><dd>{m.does}</dd></div>
                        <div><dt>{L("있는 곳", "Where it is")}</dt><dd>{m.where}</dd></div>
                        <div><dt>{L("실행 코드", "Code that runs")}</dt><dd><ModuleCode code={m.code} /></dd></div>
                      </dl>
                      <ModuleDiagram id={id} />
                    </article>
                  );
                })}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
