import { useRef } from "react";
import type { ReactNode } from "react";
import { L } from "./i18n";
import { NoPhoto } from "./model/kit";
import { farmLightingAt } from "./model/stage";

/** Why a 3D view has nothing to show: this browser cannot draw it, the farm has beds the house has no place for, its photographs did not arrive, or the drawing was cut off. */
export type ModelFault = "draw" | "fit" | "photo" | "lost";
/** What went wrong while a view was opened. */
export const faultOf = (error: unknown): ModelFault => (error instanceof NoPhoto ? "photo" : "draw");
/** The same moves a drag and the wheel make, for a button. */
export type ModelSteer = { turn: (angle: number) => void; zoom: (times: number) => void; home: () => void };

/** What a 3D view says when it cannot be shown. */
export function ModelWait({ fault, onRetry, onLeave, leave }: { fault: ModelFault; onRetry: () => void; onLeave: () => void; leave: string }) {
  const box = useRef<HTMLDivElement>(null), again = fault === "lost" || fault === "photo";
  // Either button goes away once pressed; the keyboard's place moves to what stays: the view, or the switch that now shows the plan.
  const retry = () => { box.current?.closest<HTMLElement>(".con-model-view")?.focus({ preventScroll: true }); onRetry(); };
  const away = () => {
    const page = box.current?.closest(".fm-world");
    onLeave();
    requestAnimationFrame(() => page?.querySelector<HTMLElement>('.con-seg [aria-pressed="true"], .con-place-tools .con-btn')?.focus({ preventScroll: true }));
  };
  return (
    <div className="con-model-wait" ref={box} role="alert">
      <p>{fault === "draw" ? L("이 브라우저에서는 3D 모형을 그릴 수 없습니다.", "This browser cannot draw the 3D model.")
        : fault === "fit" ? L("등록된 베드 가운데 3D 모형에 자리가 없는 것이 있습니다.", "Some registered beds have no place in the 3D model.")
        : fault === "photo" ? L("3D 모형에 쓰는 사진을 받지 못했습니다.", "The photographs for the 3D model did not arrive.")
        : L("3D 모형이 멈췄습니다.", "The 3D model stopped.")}</p>
      <span>
        {/* Trying again only helps when there is something to try. */}
        {again && <button type="button" className="con-btn is-main" onClick={retry}>{fault === "photo" ? L("다시 받기", "Try again") : L("다시 그리기", "Draw it again")}</button>}
        <button type="button" className={`con-btn ${again ? "" : "is-main"}`} onClick={away}>{leave}</button>
      </span>
    </div>
  );
}

/** While the drawing is being made. The names that will stand over it wait too, or they would hang over nothing. */
export const ModelOpening = () => <p className="con-stage-wait con-model-opening" role="status">{L("3D 모형 준비 중", "Preparing the 3D model")}</p>;

const TURN = Math.PI / 6, ZOOM = 1.35;
/** Round an upright axis, the near side going left; mirrored for the other way. */
const ROUND = "M20.5 10.5c0 3-3.8 5.2-8.5 5.2-1.6 0-3.1-.2-4.4-.7M10.9 12l-3.6 3 3 3.6M20.5 10.5c0-3-3.8-5.2-8.5-5.2s-8.5 2.2-8.5 5.2c0 .8.3 1.6.8 2.3";
const Sign = ({ d, flip }: { d: string; flip?: boolean }) => (
  <svg className="fm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} transform={flip ? "matrix(-1 0 0 1 24 0)" : undefined} /></svg>
);

/** The strip under a 3D view: what the drawing rests on, and the buttons that turn it. Without a drawing there is nothing to say. */
export function ModelFoot({ children, turned, steer }: { children: ReactNode; turned: boolean; steer: ModelSteer | null }) {
  const first = useRef<HTMLButtonElement>(null);
  const daylight = farmLightingAt(new Date());
  const hour = daylight === 1 ? L("낮", "day") : daylight === 0 ? L("밤", "night") : L("아침과 저녁", "dawn and dusk");
  const moves: [string, () => void, ReactNode][] = steer ? [
    [L("왼쪽으로 돌리기", "Turn left"), () => steer.turn(TURN), <Sign d={ROUND} />],
    [L("오른쪽으로 돌리기", "Turn right"), () => steer.turn(-TURN), <Sign d={ROUND} flip />],
    [L("축소", "Zoom out"), () => steer.zoom(1 / ZOOM), <Sign d="M5 12h14" />],
    [L("확대", "Zoom in"), () => steer.zoom(ZOOM), <Sign d="M12 5v14M5 12h14" />],
  ] : [];
  return (
    <div className="con-model-foot">
      <div>{children}</div>
      <span title={L("한국 시각에 맞춘 화면 밝기입니다. 실제 일출, 날씨, 시설 조명의 상태가 아닙니다.", "The screen is lit for the hour in Korea. It is not the real sunrise, weather or facility lighting.")}>{L(`한국 시각 밝기, ${hour}`, `Lit for the hour in Korea, ${hour}`)}</span>
      {steer && (
        <div className="con-model-tools" role="group" aria-label={L("3D 모형 돌리기와 확대", "Turn and zoom the 3D model")}>
          {/* Left of the others, so they stay under the finger when it comes and goes. */}
          {turned && <button type="button" className="con-btn" onClick={() => { steer.home(); first.current?.focus({ preventScroll: true }); }}>{L("처음 위치로", "Reset the view")}</button>}
          <div className="con-model-steer">
            {moves.map(([name, go, sign], i) => <button key={i} ref={i === 0 ? first : undefined} type="button" className="con-btn is-icon" title={name} aria-label={name} onClick={go}>{sign}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}
