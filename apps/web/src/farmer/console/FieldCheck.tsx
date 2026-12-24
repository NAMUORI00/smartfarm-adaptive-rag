import "./field-check.css";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FarmId, Metric } from "../../types";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import { CHECK_PARTS, checkId, checksText, doneText, gapText, meterValue, newCheck, parseChecks, partText, saveCheck, watchChecks } from "./field-check";
import type { CheckPart, FieldCheck as Check } from "./field-check";
import { recurrenceText } from "./incidents";
import type { Incident, Recurrence } from "./incidents";

/** Everything noted on this device for this farm, drawn again whenever a line is written, in this window or another. */
export function useFieldChecks(farmId: FarmId): Check[] {
  const stored = useSyncExternalStore(watchChecks, () => checksText(farmId), () => "");
  return useMemo(() => parseChecks(stored), [stored]);
}

/**
 * The check a person makes at the sensor, before asking for a recalibration:
 * a handheld meter's reading, then the body, the place, the wiring and the
 * link. Every press is written down at once; there is nothing to send.
 */
export function FieldCheck({ farmId, incident, metric, before }: {
  farmId: FarmId; incident: Incident; /** The doubted reading as it stands. */ metric: Metric | null; /** The same alert before this one. */ before: Recurrence | null;
}) {
  const id = checkId(incident), all = useFieldChecks(farmId), saved = all.find((c) => c.id === id) ?? null;
  const check = saved ?? newCheck(incident);
  const unit = metric?.unit ?? "", sensor = Number(metric?.value), label = useId();
  const [typed, setTyped] = useState(() => (saved?.hand === null || saved?.hand === undefined ? "" : String(saved.hand)));
  const [memo, setMemo] = useState(saved?.memo ?? "");
  const [lost, setLost] = useState(false), [cleared, setCleared] = useState<Check | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Another window wrote to the same check: its figure and note replace the ones here, unless they are being typed.
  useEffect(() => {
    if (document.activeElement !== field.current) setTyped((now) => (meterValue(now, check.metric) === check.hand ? now : check.hand === null ? "" : String(check.hand)));
    setMemo((now) => (now.trim() === check.memo.trim() ? now : check.memo));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved?.at]);

  const write = (next: Partial<Check>) => {
    setCleared(null);
    setLost(!saveCheck(farmId, { ...check, ...next, at: new Date().toISOString() }));
  };
  const value = meterValue(typed, check.metric), wrong = !!typed.trim() && value === null;
  function type(next: string) {
    setTyped(next);
    const v = meterValue(next, check.metric);
    if (v !== check.hand) write({ hand: v, sensor: v === null || !Number.isFinite(sensor) ? null : sensor });
  }
  const mark = (part: CheckPart, result: "ok" | "bad") => {
    const parts = { ...check.parts };
    if (parts[part] === result) delete parts[part]; else parts[part] = result;
    write({ parts });
  };
  const wipe = () => { const was = saved; write({ hand: null, sensor: null, parts: {}, memo: "" }); setTyped(""); setMemo(""); setCleared(was); };
  const bringBack = () => { if (!cleared) return; setLost(!saveCheck(farmId, cleared)); setTyped(cleared.hand === null ? "" : String(cleared.hand)); setMemo(cleared.memo); setCleared(null); };

  return (
    <section className="con-check" aria-labelledby={`${label}h`}>
      <h3 className="con-panel-h" id={`${label}h`}>{L("현장 점검", "On-site check")}<small>{doneText(saved)}</small></h3>
      {before && <p className="con-check-past">{L(`지난 경보: ${recurrenceText(before)}`, `Last time: ${recurrenceText(before)}`)}</p>}
      <div className="con-check-row">
        <label htmlFor={`${label}v`}><b>{L("휴대용 측정기", "Handheld meter")}</b><small>{L("센서 옆에서 잰 값", "Measured beside the sensor")}</small></label>
        <span className="con-form-unit"><input ref={field} id={`${label}v`} inputMode="decimal" autoComplete="off" value={typed} aria-invalid={wrong || undefined} aria-describedby={`${label}g`} onChange={(e) => type(e.target.value)} /><i>{unit}</i></span>
        <p id={`${label}g`} role="status" className={wrong ? "is-wrong" : undefined}>{wrong ? L("측정기에 보이는 숫자로 적어 주세요.", "Write the figure the meter shows.") : gapText(check, unit)}</p>
      </div>
      {CHECK_PARTS.map((part) => {
        const { name, look } = partText(part), now = check.parts[part];
        return (
          <div key={part} className="con-check-row" role="group" aria-labelledby={`${label}${part}`}>
            <span id={`${label}${part}`}><b>{name}</b><small>{look}</small></span>
            <span className="con-seg">
              <button type="button" aria-pressed={now === "ok"} onClick={() => mark(part, "ok")}>{L("이상 없음", "Fine")}</button>
              <button type="button" className="is-bad" aria-pressed={now === "bad"} onClick={() => mark(part, "bad")}>{L("이상 있음", "Problem")}</button>
            </span>
          </div>
        );
      })}
      <label className="con-check-memo">{L("메모 (선택)", "Note (optional)")}<input value={memo} maxLength={200} onChange={(e) => { setMemo(e.target.value); write({ memo: e.target.value }); }} /></label>
      <p className="con-check-foot" role="status">
        <span>{lost ? L("이 브라우저가 저장을 막고 있어 창을 닫으면 지워집니다.", "This browser is not keeping data: it is lost when the window closes.")
          : cleared ? L("적은 것을 지웠습니다.", "Cleared.")
          : saved ? L(`${shortStamp(saved.at)}에 적음. 이 기기에 남고 인수인계에 실립니다. 경보는 풀리지 않습니다.`, `Noted ${shortStamp(saved.at)}. Kept on this device and carried into the handover. It does not clear the alert.`)
          : L("누르는 대로 이 기기에 남고 인수인계에 실립니다. 경보는 풀리지 않습니다.", "Kept on this device as you press, and carried into the handover. It does not clear the alert.")}</span>
        {cleared ? <button type="button" className="con-link" onClick={bringBack}>{L("되돌리기", "Undo")}</button> : saved && <button type="button" className="con-link" onClick={wipe}>{L("모두 지우기", "Clear all")}</button>}
      </p>
    </section>
  );
}
