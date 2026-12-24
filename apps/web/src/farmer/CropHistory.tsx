import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { CropCycle } from "../farm-spatial";
import { shortStamp, stamp as formatSensorUpdateTime } from "./time-format";
import { Field, RecordForm } from "./console/WorkForm";
import type { SaveEnd } from "./console/work-form";
import { WorkTime } from "./CultivationForm";
import { L } from "./i18n";

type CropEvent = NonNullable<CropCycle["events"]>[number];

/**
 * Every record of a cycle, latest first, with a way to correct one or to end
 * the cycle. A correction is a new record that points at the old one; the old
 * one stays.
 */
export function CropHistory({ cycle, title, busy, said, onWrite }: { cycle: CropCycle; title?: string; busy: boolean; /** What came back from the last save made here. */ said?: ReactNode; onWrite: (value: Record<string, unknown>) => Promise<SaveEnd> }) {
  const [target, setTarget] = useState<CropEvent | null>(null);
  const [ending, setEnding] = useState(false);
  // The form takes the place of the button that opened it: the keyboard goes in with it and comes back out.
  const root = useRef<HTMLDetailsElement>(null), from = useRef<string | null>(null);
  const opened = target?.id ?? (ending ? "end" : null);
  useEffect(() => {
    const was = from.current;
    from.current = opened;
    const el = opened ? root.current?.querySelector<HTMLElement>("form :is(select, input)") : was ? root.current?.querySelector<HTMLElement>(`[data-opens="${CSS.escape(was)}"]`) ?? root.current?.querySelector("summary") : null;
    el?.focus();
  }, [opened]);
  const kind = target?.effective_kind ?? target?.kind ?? "closure";
  const events = cycle.events ?? [];
  async function submit(data: FormData) {
    const s = (k: string) => String(data.get(k) ?? "");
    const end = await onWrite({
      request_id: crypto.randomUUID(), revision: cycle.revision ?? 0, kind: target ? "correction" : "closure", corrects: target?.id ?? null,
      occurred_at: new Date(s("at") + ":00+09:00").toISOString(), note: s("note"),
      ...(kind === "closure" ? { reason: s("reason") } : kind === "harvest" ? { weight_kg: Number(s("weight")), removed_count: Number(s("removed")) } : { growth_percent: Number(s("growth")) }),
    });
    // Without an answer it is asked about at the top of the tab; a form left open would write it a second time.
    if (end !== "refused") { setTarget(null); setEnding(false); }
  }
  const kinds: Record<string, string> = { harvest: L("수확", "Harvest"), observation: L("자람 정도", "Growth"), closure: L("재배 종료", "Cycle ended"), correction: L("정정", "Correction") };
  const figure = (e: CropEvent) => {
    const k = e.effective_kind ?? e.kind;
    return k === "harvest" ? `${e.weight_kg ?? "-"}kg` : k === "observation" ? `${e.growth_percent ?? "-"}%` : "";
  };
  const form = (
    <RecordForm className="con-form is-inset" key={target?.id ?? "closure"} busy={busy} onSend={(data) => void submit(data)}>
      <h4>{target ? L(`${shortStamp(target.occurred_at)} ${kinds[kind] ?? ""} 기록 정정`, `Correct the ${(kinds[kind] ?? "").toLowerCase()} of ${shortStamp(target.occurred_at)}`) : L("재배 종료", "End the cycle")}</h4>
      {kind === "closure" ? (
        <Field label={L("종료 이유", "Why it ends")} note={L("수확량 없이 재배를 마칩니다.", "The cycle ends without a harvest weight.")}>
          <select name="reason" defaultValue={target?.reason ?? "discarded"}>
            <option value="discarded">{L("폐기", "Discarded")}</option>
            <option value="dead">{L("고사", "Dead")}</option>
            <option value="stopped">{L("재배 중단", "Cultivation stopped")}</option>
          </select>
        </Field>
      ) : kind === "harvest" ? (
        <div className="con-form-pair">
          <Field label={L("수확한 무게", "Weight harvested")} unit="kg"><input name="weight" type="number" inputMode="decimal" min="0.001" step="0.001" required defaultValue={target?.weight_kg} /></Field>
          <Field label={L("재배를 마친 포기", "Number finished")} unit={L("포기", "plants")}><input name="removed" type="number" inputMode="numeric" min="0" max={cycle.remaining_count + (target?.removed_count ?? 0)} required defaultValue={target?.removed_count} /></Field>
        </div>
      ) : (
        <Field label={L("자람 정도", "Growth")} unit="%"><input name="growth" type="number" inputMode="numeric" min="0" max="100" required defaultValue={target?.growth_percent} /></Field>
      )}
      <WorkTime value={target?.occurred_at} />
      <Field label={L("이유", "Reason")}><input name="note" required maxLength={2000} /></Field>
      <div className="con-form-acts">
        <button className="fm-primary" aria-disabled={busy || undefined}>{target ? L("정정 기록 저장", "Save correction") : L("재배 종료 저장", "Save cycle end")}</button>
        <button type="button" className="con-btn" onClick={() => { setTarget(null); setEnding(false); }}>{L("취소", "Cancel")}</button>
      </div>
      {said}
    </RecordForm>
  );
  return (
    <details className="con-fold" ref={root}>
      <summary>{title ?? (events.length ? L(`모든 기록 ${events.length}건, 정정과 종료`, `All records (${events.length}), corrections, ending`) : L("재배 종료", "End the cycle"))}</summary>
      {events.length > 0 && (
        <ul className="con-form-events">
          {[...events].reverse().map((event) => (
            <li key={event.id}>
              <span><b>{kinds[event.kind] ?? L("기록", "Record")}{figure(event) ? ` ${figure(event)}` : ""}</b><small title={L(`저장 ${formatSensorUpdateTime(event.recorded_at)}`, `Saved ${formatSensorUpdateTime(event.recorded_at)}`)}>{formatSensorUpdateTime(event.occurred_at)}{event.note ? `, ${event.note}` : ""}</small></span>
              {!events.some((e) => e.corrects === event.id) && target?.id !== event.id && <button type="button" className="con-btn" data-opens={event.id} onClick={() => { setEnding(false); setTarget(event); }}>{L("정정", "Correct")}</button>}
              {target?.id === event.id && form}
            </li>
          ))}
        </ul>
      )}
      <p className="con-form-hint">{events.length ? L("정정해도 처음 기록은 남습니다.", "The first record stays when it is corrected.") : cycle.status === "growing" ? L("아직 적은 기록이 없습니다.", "Nothing has been recorded yet.") : L("적은 기록이 없습니다.", "Nothing was recorded.")}</p>
      {cycle.status === "growing" && !ending && <button type="button" className="con-btn" data-opens="end" onClick={() => { setTarget(null); setEnding(true); }}>{L("고사, 폐기, 중단으로 재배 종료", "End the cycle: dead, discarded or stopped")}</button>}
      {ending && !target && form}
      {!opened && said}
    </details>
  );
}
