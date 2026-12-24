import "./console/landing.css";
import { FarmIcon } from "./FarmIcon";
import { L } from "./i18n";
import { ModuleDiagram } from "./ModuleDiagram";
import type { DiagramLive } from "./ModuleDiagram";
import { MODULES } from "./research-modules";
import type { ModuleId, ResearchModule } from "./research-modules";

/**
 * A small tag on the exact spot a research module runs, visible only while
 * "화면에 모듈 위치 표시" is on (CSS hides it otherwise). Opening it shows how
 * the module works, what it just did here, and which code runs.
 */
export function ModuleTag({ id, live, diagram }: { id: ModuleId; live?: string; diagram?: DiagramLive }) {
  const m = MODULES[id];
  return (
    <details className="con-land-mod" data-module={id}>
      <summary><FarmIcon name="controls" /><span>{m.name}</span></summary>
      <div>
        <ModuleDiagram id={id} live={diagram} />
        <dl>
          <div><dt>{L("현장 문제", "Field problem")}</dt><dd>{m.problem}</dd></div>
          {live && <div><dt>{L("방금 한 일", "What it just did")}</dt><dd>{live}</dd></div>}
          <div><dt>{L("실행 코드", "Code that runs")}</dt><dd><ModuleCode code={m.code} /></dd></div>
        </dl>
      </div>
    </details>
  );
}

/** The files and calls of a module, a line each. */
export function ModuleCode({ code }: { code: ResearchModule["code"] }) {
  return <ul className="con-land-code">{code.map((c, i) => <li key={i}>{c.at && <code>{c.at}</code>}{c.note && <span>{c.note}</span>}</li>)}</ul>;
}
