import { Children } from "react";
import type { ReactNode } from "react";
import type { ModuleId } from "./research-modules";
import { methodLabel, ROUTE_METHODS } from "./research-modules";
import { L } from "./i18n";

/**
 * How each module works, drawn as a few boxes and lines a visitor reads in
 * seconds. Illustrations of the mechanism, not measurements. When a live
 * trace is passed (the methods this answer used, the parts it rechecked),
 * the drawing fills those parts.
 */
export type DiagramLive = {
  methods?: string[];
  changedUnits?: string[];
  chosenCamera?: number | null;
  outcome?: "answer" | "abstain" | "held" | null;
};

type Look = "" | "is-key" | "is-on" | "is-off" | "is-warn";
const Arrow = () => <i className="con-land-dg-way" aria-hidden="true" />;
const Part = ({ look = "", children }: { look?: Look; children: ReactNode }) => <span className={`con-land-dg-box ${look}`}><span>{children}</span></span>;
/** Boxes that share one place in the flow, joined to it on the side it comes in, goes out, or both. */
function Stack({ join, children }: { join: "in" | "out" | "both"; children: ReactNode }) {
  return (
    <span className={`con-land-dg-stack ${join === "out" ? "" : "is-in"} ${join === "in" ? "" : "is-out"}`}>
      {Children.map(children, (box) => <span className="con-land-dg-slot">{box}</span>)}
    </span>
  );
}

export function ModuleDiagram({ id, live }: { id: ModuleId; live?: DiagramLive }) {
  const { label, parts } = drawing(id, live ?? {});
  return (
    <figure className="con-land-dg">
      {/* Without a live trace the drawing is an example of how it works, and says so. */}
      <figcaption>{live ? L("이번에 실제로 한 일", "What it did this time") : L("작동 예시", "How it works, an example")}</figcaption>
      <div role="img" aria-label={label}>{parts}</div>
    </figure>
  );
}

function drawing(id: ModuleId, live: DiagramLive): { label: string; parts: ReactNode } {
  switch (id) {
    case "rag":
      return {
        label: L("베드 측정값과 재배 자료를 함께 읽어 출처가 붙은 답을 만듭니다", "Reads bed readings with cultivation references and writes an answer with cited sources"),
        parts: (
          <>
            <Stack join="out"><Part>{L("이 베드의 측정값", "This bed's readings")}</Part><Part>{L("재배 자료", "Cultivation references")}</Part></Stack>
            <Arrow />
            <Part look="is-key">{L("답 쓰기", "Write answer")}</Part>
            <Arrow />
            <Part>{L("답", "Answer")}<i className="con-land-mark">1</i><i className="con-land-mark">2</i></Part>
          </>
        ),
      };
    case "qact": {
      const used: string[] = live.methods ?? [ROUTE_METHODS[0], ROUTE_METHODS[1]];
      return {
        label: L(`질문을 보고 검색 방법을 고릅니다: ${used.join(", ")}`, `Chooses search methods for the question: ${used.map(methodLabel).join(", ")}`),
        parts: (
          <>
            <Part>{L("질문", "Question")}</Part>
            <Arrow />
            <Part look="is-key">{L("방법 고르기", "Choose method")}</Part>
            <Stack join="both">{ROUTE_METHODS.map((m) => <Part key={m} look={used.includes(m) ? "is-on" : "is-off"}>{methodLabel(m)}</Part>)}</Stack>
            <Arrow />
            <Part>{L("자료", "References")}</Part>
          </>
        ),
      };
    }
    case "sr": {
      const changed = live.changedUnits ?? ["action"];
      return {
        label: L("센서 값이 바뀌면 그 값에 기대는 부분만 다시 씁니다", "When a sensor value changes, only the parts that depend on it are rewritten"),
        parts: (
          <>
            <Part look="is-warn">{L("센서 값 바뀜", "Sensor value changed")}</Part>
            <Arrow />
            <Part look="is-key">{L("기대는 부분 찾기", "Find what depends on it")}</Part>
            <Stack join="in">
              {[["state", L("상태 설명", "State")], ["action", L("행동 안내", "Action")], ["evidence", L("읽은 측정값", "Readings")]].map(([k, name]) => (
                <Part key={k} look={changed.includes(k) ? "is-on" : "is-off"}>{changed.includes(k) ? L(`${name}, 다시 씀`, `${name}, rewritten`) : L(`${name}, 그대로`, `${name}, unchanged`)}</Part>
              ))}
            </Stack>
          </>
        ),
      };
    }
    case "gate":
      return {
        label: L("변경 내용을 확인하고 허용하는 순간 상태를 다시 읽어, 같으면 실행하고 다르면 멈춥니다", "After the change is reviewed, state is reread at the moment of approval: the command runs if nothing changed and stops if it did"),
        parts: (
          <>
            <Part>{L("변경 내용 확인", "Review change")}</Part>
            <Arrow />
            <Part look="is-key">{L("허용 순간 다시 읽기", "Reread at approval")}</Part>
            <Stack join="in"><Part look="is-on">{L("같으면 실행", "If same, run")}</Part><Part look="is-warn">{L("다르면 멈춤", "If different, stop")}</Part></Stack>
          </>
        ),
      };
    case "video": {
      const chosen = live.chosenCamera ?? 0, outcome = live.outcome ?? null;
      return {
        label: L("근거가 보이는 카메라를 골라, 보이면 답하고 없으면 판단을 보류하며, 공개 기준을 넘지 못하면 결론을 감춥니다", "Picks the camera that shows the evidence, answers if it is visible, leaves it undecided if not, and withholds the conclusion below the release threshold"),
        parts: (
          <>
            <Stack join="out">{[0, 1].map((i) => <Part key={i} look={i === chosen ? "is-on" : "is-off"}>{L("카메라", "Camera")} {i + 1}{i === chosen ? L(", 선택", ", selected") : ""}</Part>)}</Stack>
            <Stack join="both"><Part look={outcome === "answer" ? "is-on" : ""}>{L("보이면 답", "If visible, answer")}</Part><Part look={outcome === "abstain" ? "is-warn" : ""}>{L("없으면 판단 보류", "If not, undecided")}</Part></Stack>
            <Arrow />
            <Part look={outcome === "held" ? "is-warn" : "is-key"}>{L("공개 기준에 못 미치면 감춤", "Withheld below the release bar")}</Part>
          </>
        ),
      };
    }
  }
}
