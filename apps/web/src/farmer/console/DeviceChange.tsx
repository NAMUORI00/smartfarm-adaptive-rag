import "./panel.css";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { normalizeRangeValue } from "../../device-chat";
import type { Actuator, Approval } from "../../types";
import { progressText } from "../device-progress";
import type { DeviceProgress } from "../device-progress";
import { josa, L } from "../i18n";
import { deviceLevel } from "../stage-cues";
import { shortStamp } from "../time-format";
import { deviceDoes, deviceName, modeText } from "./device-words";
import { askedValue, changeResult, stateWord } from "./log-words";
import { nextStep } from "./work-change";

/** One irrigation as the telemetry simulator runs it (services/telemetry/app/simulator.py, IRRIGATION_CYCLE_SECONDS). */
const SIMULATED_IRRIGATION_SECONDS = 120;
const span = (seconds: number) => {
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m ? L(`${m}분 ${s}초`, `${m} min ${s} s`) : L(`${s}초`, `${s} s`);
};

/**
 * One machine and the change that can be asked of it. Its state is already said
 * by the head or the row it opens under. Why a change is on hold comes before
 * anyone sets a value. Asking here changes nothing yet; the review that follows
 * is where it is allowed.
 */
export function DeviceChange({ device: d, zone, beds, bedCount, stale = false, progress, hold, holdAct, last, relapse, track, reviewing = false, aside = false, waiting = false, onReview }: {
  device: Actuator; zone: string;
  /** "10~18번": the beds this machine reaches. */ beds: string; bedCount: number;
  /** Nothing is arriving: what it reported last is not said to be so now. */ stale?: boolean;
  progress?: DeviceProgress | null;
  /** Why no change can be asked now, or null. */ hold: string | null; holdAct?: ReactNode;
  /** The last change on record for this machine, and how far it got. */ last: Approval | null; track?: ReactNode;
  /** The alert this machine was last changed for has come back: said beside that change, before the same is asked again. */ relapse?: string | null;
  /** A change of this machine stands above for review: no second one is asked for meanwhile, and what was set stays set. */ reviewing?: boolean;
  /** Another machine's review is open: that one holds the one filled button. */ aside?: boolean;
  /** Another change is awaiting its machine's reply: this one can be set meanwhile, and asked for after that. */ waiting?: boolean;
  onReview: (value: number | boolean, note: string) => void;
}) {
  const calibrates = d.capability?.action === "recalibrate_air_temperature_sensor";
  const percent = d.capability?.valueType === "percentage";
  // The pump's only action is one irrigation that stops by itself; while it runs, the panel counts it down.
  const oneShot = d.capability?.mcpAction === "start_irrigation_cycle";
  const reported = d.effectiveValue ?? d.reportedValue ?? null;
  const irrigating = oneShot && reported === true;
  const cycle = d.executionScope === "simulator_only" ? SIMULATED_IRRIGATION_SECONDS : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!irrigating) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [irrigating]);
  // Only a cycle the farmer started has a known start; a scheduled one just says it is running.
  const started = irrigating && d.mode === "manual" && d.feedbackAt ? Date.parse(d.feedbackAt) : NaN;
  const left = cycle && Number.isFinite(started) ? Math.max(0, cycle - Math.round((Math.max(now, Date.now()) - started) / 1000)) : null;

  // Nothing is chosen until someone chooses it: a machine at 12% starts at 12, not at the nearest step.
  const [picked, setPicked] = useState<number | boolean | null>(null);
  const [note, setNote] = useState("");
  // The machine was set to something else while a value or a reason stood here: said, and what was chosen is kept.
  const [meanwhile, setMeanwhile] = useState(false);
  const wasAsked = useRef(d.desiredValue), sentOff = useRef<number | boolean | null>(null);
  useEffect(() => {
    if (wasAsked.current === d.desiredValue) return;
    wasAsked.current = d.desiredValue;
    if (sentOff.current !== null && sentOff.current === d.desiredValue) { sentOff.current = null; setPicked(null); setNote(""); setMeanwhile(false); }
    else setMeanwhile(picked !== null || note !== "");
  }, [d.desiredValue]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (v: number | boolean) => { setPicked(v); setMeanwhile(false); };
  // The slider says its own value; only the buttons beside it need the value read out.
  const [onBar, setOnBar] = useState(false);
  const dragging = useRef(false);
  const min = d.capability?.minimum ?? 0, max = d.capability?.maximum ?? 100, step = d.capability?.step ?? 1, bigStep = Math.max(step, 5);
  const nowPercent = percent ? deviceLevel(d).percent : null;
  const asked = typeof d.desiredValue === "number" && d.desiredValue >= min && d.desiredValue <= max ? Math.round(d.desiredValue) : nowPercent ?? min;
  const wanted = typeof picked === "number" ? picked : asked;
  const choice = typeof picked === "boolean" ? picked : typeof reported === "boolean" ? reported : null;
  const same = calibrates || oneShot ? false : percent ? wanted === asked : choice === null || choice === reported;
  const slide = (raw: number) => {
    // An arrow key moves the bar by one; the machine takes only whole steps, so it goes to the next of them.
    pick(!dragging.current && Math.abs(raw - wanted) <= 1 && raw !== wanted ? nextStep(wanted, raw > wanted ? 1 : -1, min, max, step) : normalizeRangeValue(raw, min, max, step));
  };
  const said = (v: string | number | boolean | null | undefined) => (v === null || v === undefined || v === "" ? L("보고 없음", "No report") : stateWord(d.target, v));
  // Figures lean inward toward the ends, so "now 100" stays inside the column; the tick keeps to its value.
  const place = (v: number) => ({ "--at": (v - min) / Math.max(1, max - min) }) as CSSProperties;
  const ended = last ? changeResult(last) : null;

  return (
    <article className="con-dev">
      <dl className="con-dev-now">
        {!reviewing && deviceDoes(d.target) && <div><dt>{L("하는 일", "What it does")}</dt><dd>{deviceDoes(d.target)}</dd></div>}
        {calibrates
          ? <div><dt>{L("재는 곳", "Measured for")}</dt><dd>{d.zoneId ? L(`${zone} 전체`, `All of ${zone}`) : L("구역 연결 확인 필요", "Check zone link")}</dd></div>
          : <div><dt>{L("운전", "Mode")}</dt><dd>{modeText(d)}</dd></div>}
        {!calibrates && !reviewing && <div><dt>{L("닿는 베드", "Beds it reaches")}</dt><dd>{bedCount ? L(`${beds} (${bedCount}개)`, `${beds} (${bedCount})`) : d.zoneId ? L("없음", "None") : L("구역 연결 확인 필요", "Check zone link")}</dd></div>}
        {last?.createdAtIso && ended && (
          <div>
            <dt>{calibrates ? L("마지막 재보정", "Last recalibration") : L("마지막 변경", "Last change")}</dt>
            <dd>{shortStamp(last.createdAtIso)}{calibrates ? "" : ` ${stateWord(last.target, askedValue(last))}`}, <span className={ended.tone === "attention" ? "is-attention" : undefined}>{L(ended.word, ended.word.toLowerCase())}</span></dd>
          </div>
        )}
        {relapse && <div><dt>{L("재발", "Recurrence")}</dt><dd className="is-attention">{relapse}</dd></div>}
      </dl>
      {/* The steps are the last change's; once another value is picked, that one is over. */}
      {picked === null && track}
      {progress && <p className={`con-dev-progress is-${progress.state}`} role="status">{progressText(progress)}{progress.state === "differs" ? L(". 장치 보고값이며 고장 판정은 아닙니다.", ". This is the device's own report, not a fault verdict.") : ""}</p>}

      {!d.controllable || !d.capability ? (
        <p className="con-dev-word">{L("상태 조회만 가능한 설비입니다.", "This equipment is read-only.")}</p>
      ) : reviewing ? null : (
        <>
          {hold && <div className="con-hold" role="status"><b>{L("지금은 바꿀 수 없습니다", "Changes are on hold")}</b><span>{hold}</span>{holdAct}</div>}
          {calibrates ? (
            <p className="con-dev-word">{L("온도 센서 재보정 작업을 요청합니다.", "Requests a temperature sensor recalibration.")}</p>
          ) : oneShot ? (
            <p className="con-dev-word">
              {irrigating
                ? left === 0 ? L("2분이 지났습니다. 멈췄다는 장치 보고를 기다립니다.", "Two minutes are over. Waiting for the pump to report it has stopped.")
                : left !== null ? L(`관수 중, 약 ${span(left)} 남음`, `Irrigating, about ${span(left)} left`) : L("관수 중", "Irrigating")
                : cycle ? L(`관수 1회는 약 ${cycle / 60}분이며 끝나면 스스로 멈춥니다.`, `One irrigation runs for about ${cycle / 60} min and stops by itself.`) : L("관수 1회는 끝나면 스스로 멈춥니다.", "One irrigation stops by itself.")}
            </p>
          ) : percent ? (
            <div className="con-dev-range">
              <div className="con-dev-range-head">
                <span><small>{L("바꿀 값", "Set to")}</small><output aria-live={onBar ? "off" : "polite"}><b>{wanted}%</b></output></span>
                {/* At an end a button says so but stays: switched off, it would drop the keyboard that pressed it. */}
                <div>
                  <button type="button" className="con-btn" aria-label={L("바꿀 값 내리기", "Lower the value")} disabled={!!hold} aria-disabled={wanted <= min || undefined} onClick={() => { if (wanted > min) pick(nextStep(wanted, -1, min, max, bigStep)); }}>−</button>
                  <button type="button" className="con-btn" aria-label={L("바꿀 값 올리기", "Raise the value")} disabled={!!hold} aria-disabled={wanted >= max || undefined} onClick={() => { if (wanted < max) pick(nextStep(wanted, 1, min, max, bigStep)); }}>+</button>
                </div>
              </div>
              <input
                type="range" aria-label={L(`${deviceName(d.target, d.label)} 바꿀 값`, `${deviceName(d.target, d.label)}, set to`)} aria-valuetext={`${wanted}%`} min={min} max={max} step={1} value={wanted} disabled={!!hold}
                onPointerDown={() => { dragging.current = true; }} onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} onFocus={() => setOnBar(true)} onBlur={() => { dragging.current = false; setOnBar(false); }}
                onChange={(e) => slide(Number(e.target.value))}
              />
              <div className="con-dev-scale" aria-hidden="true">
                {[min, (min + max) / 2, max].map((v) => (nowPercent !== null && Math.abs(v - nowPercent) < (max - min) * 0.16 ? null : <span key={v} style={place(v)}>{Math.round(v)}</span>))}
                {nowPercent !== null && <span className="is-now" style={place(nowPercent)}>{stale ? L(`마지막 ${nowPercent}`, `last ${nowPercent}`) : L(`지금 ${nowPercent}`, `now ${nowPercent}`)}</span>}
              </div>
            </div>
          ) : (
            <div className="con-seg con-dev-switch" role="group" aria-label={L(`${deviceName(d.target, d.label)} 바꿀 상태`, `${deviceName(d.target, d.label)}, set to`)}>
              {[false, true].map((v) => (
                <button key={String(v)} type="button" aria-pressed={choice === v} disabled={!!hold} onClick={() => pick(v)}>
                  {v ? L("가동", "Run") : L("정지", "Stop")}{reported === v && <small>{stale ? L("마지막", "last") : L("지금", "now")}</small>}
                </button>
              ))}
            </div>
          )}
          {meanwhile && <p className="con-dev-progress" role="status">{(() => { const w = said(d.desiredValue); return L(`고르는 사이 이 설비가 ${w}${josa(w, "으로", "로")} 바뀌었습니다. 고른 값과 이유는 그대로 두었습니다.`, `This device was changed to ${w} meanwhile. The value and the reason you entered are kept.`); })()}</p>}
          {!hold && (
            <label className="con-dev-note">{L("이유 (선택)", "Reason (optional)")}<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
          )}
          <button type="button" className={aside ? "con-btn" : "fm-primary"} data-go disabled={!!hold || same} aria-disabled={waiting || undefined} onClick={() => { if (waiting) return; const value = calibrates ? true : oneShot ? !irrigating : percent ? wanted : choice === true; sentOff.current = value; onReview(value, note); }}>
            {waiting && !hold && !same ? L("다른 변경의 응답을 기다리는 중", "Waiting for another change's reply")
              : same && !hold ? (percent && nowPercent !== null && nowPercent !== asked ? L("이미 요청한 값", "Already requested") : L("지금 상태와 같음", "Same as now"))
              : calibrates ? L("재보정 내용 확인", "Review recalibration")
              : oneShot ? (irrigating ? L("관수 멈춤 내용 확인", "Review stopping irrigation") : L("관수 1회 내용 확인", "Review one irrigation"))
              : L("변경 내용 확인", "Review change")}
          </button>
        </>
      )}
      <details className="con-dev-report">
        <summary>{L("장치 보고", "Device report")}</summary>
        <dl className="con-dev-now">
          <div><dt>{L("요청", "Requested")}</dt><dd>{said(d.desiredValue)}</dd></div>
          <div><dt>{L("보고", "Reported")}</dt><dd>{said(d.reportedValue)}</dd></div>
          <div><dt>{L("실제 출력", "Actual output")}</dt><dd>{said(d.effectiveValue)}</dd></div>
          <div><dt>{L("보고 시각", "Reported at")}</dt><dd>{d.feedbackAt ? shortStamp(d.feedbackAt) : L("보고 없음", "No report")}</dd></div>
        </dl>
      </details>
    </article>
  );
}
