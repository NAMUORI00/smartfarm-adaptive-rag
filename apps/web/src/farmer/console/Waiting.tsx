import { L } from "../i18n";

/**
 * Before the farm's layout has arrived there is nothing to draw. While it is
 * on its way the screen keeps the shape it will have; when it did not come,
 * it says so, says what is being done about it, and what can be used
 * meanwhile. It never shows a figure.
 */
export function Waiting({ failed, only = "all", reason, onRetry, onBack, onLibrary }: {
  failed: boolean;
  /** What is missing: everything, or the layout alone while readings and alerts are here. */ only?: "all" | "layout";
  reason?: string;
  onRetry: () => void;
  /** The way to the readings and the brief, from a screen that needs the layout. */ onBack?: () => void;
  onLibrary: () => void;
}) {
  const layout = only === "layout";
  if (!failed) return (
    <div className="con-waiting" role="status">
      <p>{layout ? L("농장 배치 정보를 받는 중입니다.", "Receiving the farm's layout.") : L("농장 배치와 측정값을 받는 중입니다.", "Receiving the farm's layout and readings.")}</p>
      {!layout && <div aria-hidden="true"><i /><i /><i /></div>}
      <div className="is-plan" aria-hidden="true" />
    </div>
  );
  return (
    <div className="con-fault" role="alert">
      <strong>{layout ? L("농장 배치 정보를 받지 못했습니다", "The farm's layout did not arrive") : L("농장 서버에 연결하지 못했습니다", "The farm server could not be reached")}</strong>
      <p>{!layout
        ? L("받은 값이 없어 농장 상태를 보여 줄 수 없습니다. 몇 초마다 다시 연결하고 있습니다. 자료실은 지금도 볼 수 있습니다.", "No values have arrived, so the farm's state cannot be shown. It is being tried again every few seconds. The library can be read meanwhile.")
        : onBack
          ? L("베드와 설비의 자리를 알 수 없어 이 화면을 그릴 수 없습니다. 몇 초마다 다시 요청합니다. 측정값, 경보, AI 브리핑은 현황에서 볼 수 있습니다.", "Without the places of the beds and devices this screen cannot be drawn. It is asked for again every few seconds. The readings, the alerts and the AI brief are on the overview.")
          : L("베드와 설비의 자리를 알 수 없어 배치도를 그릴 수 없습니다. 몇 초마다 다시 요청합니다. 측정값, 경보, AI 브리핑은 그대로 볼 수 있습니다.", "Without the places of the beds and devices the plan cannot be drawn. It is asked for again every few seconds. The readings, the alerts and the AI brief are still here.")}</p>
      <span>
        <button type="button" className="con-btn is-main" onClick={onRetry}>{layout ? L("지금 다시 받기", "Ask again now") : L("지금 다시 연결", "Try again now")}</button>
        {onBack && <button type="button" className="con-btn" onClick={onBack}>{L("현황으로", "Back to the overview")}</button>}
        <button type="button" className="con-btn" onClick={onLibrary}>{L("자료실 보기", "Open the library")}</button>
      </span>
      {reason && <details><summary>{L("자세한 오류", "Error details")}</summary><code>{reason}</code></details>}
    </div>
  );
}
