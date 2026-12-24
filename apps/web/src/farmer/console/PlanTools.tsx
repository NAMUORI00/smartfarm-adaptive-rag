import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import type { PlanLayers } from "./Plan";

/**
 * The row over the drawing: how the house is shown, what is drawn on it, and
 * the key to its marks. The wall screen starts here too.
 */
export function PlanTools({ mode, onMode, layers, onLayers, cameras, onWall, onNearModel }: {
  mode: "plan" | "model"; onMode: (mode: "plan" | "model") => void;
  layers: PlanLayers; onLayers: (layers: PlanLayers) => void; cameras: boolean; onWall: () => void;
  /** The pointer or the keyboard has come to the 3D's button. */
  onNearModel?: () => void;
}) {
  const toggles: [keyof PlanLayers, string][] = [
    ["crops", L("작물", "Crops")],
    ["devices", L("설비", "Equipment")],
    ...(cameras ? [["cameras", L("카메라", "Cameras")] as [keyof PlanLayers, string]] : []),
    ["route", L("작업 순서", "Route")],
  ];
  return (
    <div className="con-plan-tools">
      <div className="con-seg" role="group" aria-label={L("보기", "View")}>
        <button type="button" aria-pressed={mode === "plan"} onClick={() => onMode("plan")}>{L("배치도", "Plan")}</button>
        <button type="button" aria-pressed={mode === "model"} onPointerEnter={onNearModel} onFocus={onNearModel} onClick={() => onMode("model")}>{L("3D 모형", "3D model")}</button>
      </div>
      {mode === "plan" && (
        <>
          <div className="con-layers" role="group" aria-label={L("배치도에 그릴 것", "Shown on the plan")}>
            {toggles.map(([key, label]) => (
              <label key={key}><input type="checkbox" checked={layers[key]} onChange={(e) => onLayers({ ...layers, [key]: e.target.checked })} />{label}</label>
            ))}
          </div>
          <ul className="con-key" aria-label={L("범례", "Key")}>
            <li><i className="is-run" />{L("가동", "Running")}</li>
            <li><i className="is-off" />{L("정지", "Stopped")}</li>
            <li><i className="is-check" />{L("점검", "Needs service")}</li>
            <li><i className="is-crop" />{L("작물 크기", "Plant size")}</li>
          </ul>
        </>
      )}
      <button type="button" className="con-btn con-wall-btn" onClick={onWall}><FarmIcon name="screen" />{L("벽걸이 화면", "Wall screen")}</button>
    </div>
  );
}
