import type { useFarmRuntime } from "./useFarmRuntime";
import type { KnowledgeComposition } from "./assist-api";
import type { DemoTarget } from "./flow-model";
import type { StartIntent } from "./FarmerWorkspace";
import { AskFlow } from "./console/landing-ask";
import { DatasetCameraFlow, FarmCameraFlow } from "./console/landing-cameras";
import { ChangeFlow, ControlFlow, SensorFlow } from "./console/landing-checks";
import { L } from "./i18n";
import { ResearchSection } from "./ResearchSection";

/**
 * The three studies, in order, each shown where it works in the farm system
 * and run on a farm example: LLM RAG advice, camera monitoring, and sensor
 * state mismatches. Every flow is drawn from real records or a run made now.
 */
export function LandingResearch({ upTo, runtime, composition, targets, onEnter }: {
  /** How many of them are drawn yet. */
  upTo: number;
  runtime: ReturnType<typeof useFarmRuntime>;
  composition: KnowledgeComposition | null | undefined;
  /** Where each study works in the dashboard. */
  targets: Record<1 | 2 | 3, DemoTarget>;
  onEnter: (intent?: StartIntent) => void;
}) {
  return (
    <>
      {upTo >= 1 && <ResearchSection
        id="lp-r1"
        no={1}
        title={L("LLM RAG 상담", "LLM RAG advisor")}
        role={L("재배 질문에 맞는 방식으로 자료를 찾고, 현재 센서 값과 함께 출처를 밝혀 답합니다.", "It searches the cultivation guides in the way each question needs and answers with its sources and the current readings.")}
        onDemo={() => onEnter(targets[1])}
        pages={[{ key: "ask", label: L("질문에서 답변까지", "From question to answer"), render: () => <AskFlow runtime={runtime} composition={composition} onEnter={onEnter} /> }]}
      />}
      {upTo >= 2 && <ResearchSection
        id="lp-r2"
        no={2}
        title={L("카메라 관제", "Camera monitoring")}
        role={L("여러 카메라 가운데 근거가 보이는 화면을 골라 판독하고, 근거가 보이지 않으면 답하지 않습니다.", "Among several cameras it reads the view that shows the evidence, and gives no answer when none does.")}
        onDemo={() => onEnter(targets[2])}
        pages={[
          { key: "farm", label: L("농장 카메라 예시", "Farm cameras"), render: () => <FarmCameraFlow runtime={runtime} /> },
          { key: "dataset", label: L("공개 데이터셋", "Public data"), render: () => <DatasetCameraFlow runtime={runtime} /> },
        ]}
      />}
      {upTo >= 3 && <ResearchSection
        id="lp-r3"
        no={3}
        title={L("센서 불일치 확인", "Sensor mismatch checks")}
        role={L("센서 값이 서로 맞지 않거나, 답변 뒤 값이 바뀌거나, 설비를 조작하는 순간 상태가 달라지면 그 지점만 다시 확인합니다.", "When sensors disagree, readings change after an answer, or the state moves as equipment is operated, only that point is checked again.")}
        onDemo={() => onEnter(targets[3])}
        pages={[
          { key: "sensors", label: L("센서 간 불일치", "Disagreement"), render: () => <SensorFlow runtime={runtime} /> },
          { key: "answer", label: L("답변 뒤 값 변화", "Value change"), render: () => <ChangeFlow runtime={runtime} /> },
          { key: "control", label: L("설비 조작", "Equipment"), render: () => <ControlFlow runtime={runtime} /> },
        ]}
      />}
    </>
  );
}
