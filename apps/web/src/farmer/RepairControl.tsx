import { useEffect, useRef, useState } from "react";
import { farmRequest } from "../farm-spatial";
import type { FarmId } from "../types";
import { SaveNote } from "./console/WorkForm";
import { saveFailure } from "./console/work-form";
import { useAnswer } from "./console/work-press";
import { recordRepair } from "./console/work-repair";
import { L } from "./i18n";
import { kept } from "./storage";

/**
 * After a machine fault: the record that someone went, looked and fixed it.
 * Shown only while the machine reports a fault or a record's answer is still
 * missing; that request is then asked about again under the same number.
 */
export function RepairControl({ farmId, instanceId, fault, onChanged }: { farmId: FarmId; instanceId: string; fault: boolean; onChanged: () => Promise<void> }) {
  const key = `farmer.repair.${farmId}.${instanceId}`;
  const [pending, setPending] = useState(() => kept.get(key)), [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null), [still, setStill] = useState(false);
  // What was pressed goes away with the answer: the keyboard goes to the question, back to its button, or to what came of it.
  const root = useRef<HTMLElement>(null), next = useRef("");
  useEffect(() => {
    if (next.current) root.current?.querySelector<HTMLElement>(next.current)?.focus();
    next.current = "";
  });
  const ask = (v: boolean) => { next.current = "button"; setSaid(null); setOpen(v); };
  async function repair() {
    if (busy) return;
    setBusy(true); setSaid(null);
    const id = pending ?? crypto.randomUUID();
    kept.set(key, id);
    const end = await recordRepair(!!pending,
      () => farmRequest<{ request_status?: string }>(farmId, `/v1/demo/runtime?request_id=${encodeURIComponent(id)}`),
      () => farmRequest(farmId, "/v1/demo/runtime", { action: "repair", instance_id: instanceId, request_id: id }));
    if (end.kind === "unknown") {
      setPending(id); setOpen(false); setStill(end.asked);
      next.current = "button";
    } else {
      // Recorded or refused, there is nothing to ask about later.
      kept.remove(key);
      setPending(null);
      if (end.kind === "recorded") setOpen(false);
      setSaid(end.kind === "recorded"
        ? { ok: true, text: L("점검과 복구를 기록했습니다. 출력과 값이 돌아오는지는 계속 확인하세요.", "Inspection and repair recorded. Keep checking that the output and the readings recover.") }
        : { ok: false, text: L(`기록하지 않았습니다. ${saveFailure(end.error)}`, `Not recorded. ${saveFailure(end.error)}`) });
      next.current = ".con-form-said";
    }
    if (end.kind === "recorded") await onChanged().catch(() => undefined);
    setBusy(false);
  }
  /** The farm may never tell: without a way out the note would stand here for good. */
  const giveUp = useAnswer(`${still}|${busy}`, () => {
    if (busy) return;
    kept.remove(key); setPending(null); setStill(false);
    setSaid({ ok: false, text: L("이 기록의 결과는 더 찾지 않습니다. 저장됐는지는 모르는 채로 남습니다.", "This record is no longer looked for. Whether it was saved stays unknown.") });
    next.current = ".con-form-said";
  });
  const done = useAnswer(open, () => void repair());
  if (!fault && !pending && !said) return null;
  return (
    <section className="con-repair" ref={root} aria-label={L("점검과 복구 기록", "Inspection and repair record")}>
      <SaveNote said={said} />
      {pending ? (
        <div className="con-hold" role="alert">
          <b>{L("점검 기록이 저장됐는지 모릅니다", "The repair record is not confirmed")}</b>
          <span>{still ? L("다시 물었지만 결과를 받지 못해 아직 모릅니다. 요청 번호는 그대로 두었으니 잠시 뒤 다시 확인하세요.", "Asked again, but no result came, so it is still not known. The request number is kept; check again shortly.") : L("응답을 받지 못했습니다. 같은 요청의 결과를 다시 확인하세요.", "No reply arrived. Check the result of the same request again.")}</span>
          <div>
            <button type="button" className="con-btn" aria-disabled={busy} onClick={() => void repair()}>{busy ? L("확인 중", "Checking") : L("결과 다시 확인", "Check the result again")}</button>
            {still && <button type="button" className="con-btn" aria-disabled={busy} {...giveUp}>{L("결과 그만 찾기", "Stop looking for the result")}</button>}
          </div>
        </div>
      ) : fault && (
        <div className="con-hold">
          <b>{L("장치가 이상을 보고했습니다", "The device reports a fault")}</b>
          {open ? (
            <>
              <span>{L("현장에서 점검하고 고쳤으면 기록합니다. 경보는 값이 돌아온 뒤에 풀립니다.", "Record this once it has been inspected and repaired on site. The alert clears after the readings recover.")}</span>
              <div>
                <button type="button" className="con-btn" aria-disabled={busy} {...done}>{busy ? L("기록하는 중", "Recording") : L("복구 완료 기록", "Record repair complete")}</button>
                <button type="button" className="con-btn" aria-disabled={busy} onClick={() => { if (!busy) ask(false); }}>{L("취소", "Cancel")}</button>
              </div>
            </>
          ) : <button type="button" className="con-btn" onClick={() => ask(true)}>{L("점검과 복구 기록", "Record inspection and repair")}</button>}
        </div>
      )}
    </section>
  );
}
