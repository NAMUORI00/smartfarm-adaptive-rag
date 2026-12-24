import { useEffect, useRef, useState } from "react";
import type { Farm } from "../types";
import { farmRequest } from "../farm-spatial";
import type { FarmSelection, CropCycle, FarmLayout } from "../farm-spatial";
import { shortStamp, stamp as formatSensorUpdateTime } from "./time-format";
import { AiMark } from "./AiBrief";
import { SpeakRecord } from "./CaptureAssist";
import { CropHistory } from "./CropHistory";
import { isRecord, kept, readBack, visit } from "./storage";
import { bedNo, L, place, term } from "./i18n";
import { Field, RecordForm, SaveNote } from "./console/WorkForm";
import { harvestDateFaults, isWrite, saveFailure, writeWords } from "./console/work-form";
import type { RecordWrite, SaveEnd } from "./console/work-form";
import { unreadText } from "./console/record-state";
import type { ReadState } from "./console/record-state";
import { replyKind } from "./console/work-reply";

/** Days until the harvest window opens at which the harvest form stands open by itself. */
const HARVEST_NEAR_DAYS = 7;

/**
 * The records of one tier: what was harvested, how far the plants have grown,
 * corrections and the end of a cycle, or the registration of a new one. A
 * write whose answer never came is kept and sent again under the same request
 * number, so nothing is written twice.
 */
export function CropEditor({
  farm,
  selection,
  cycle,
  layout,
  cycles = [],
  allowRemote = false,
  read = "ready",
  onSave,
}: {
  farm: Farm;
  selection: FarmSelection;
  cycle: CropCycle | null;
  layout?: FarmLayout | null;
  cycles?: CropCycle[];
  /** Whether the farm lets the AI read a spoken sentence. */ allowRemote?: boolean;
  /** Whether the crop records have come. Before that nobody knows that this tier is free, so no new crop is offered for it. */ read?: ReadState;
  onSave: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    // The answer stands under the button that was pressed: `at` is that form.
    [said, setSaid] = useState<{ at: string; ok: boolean; text: string } | null>(null),
    lock = useRef(false),
    storageKey = `farmer.crop.${farm.id}.${selection.bedId}.${selection.tier}`;
  /** A save whose answer never came. */
  const [pending, setPending] = useState<RecordWrite | null>(() => readBack(kept.get(storageKey), isWrite));
  /** What was last saved, as it stood in the form. Its request number is new each time, so the farm cannot tell the same record sent again. */
  const saved = useRef("");
  const formRoot = useRef<HTMLDivElement>(null);
  const draftKey = `${storageKey}.draft.${cycle?.id ?? "new"}`;
  // Figures typed but not saved come back when the tier is opened again.
  useEffect(() => {
    const drafts = readBack(visit.get(draftKey), isRecord) ?? {};
    formRoot.current?.querySelectorAll<HTMLFormElement>("form[data-work]").forEach((form) => {
      const values = drafts[form.dataset.work ?? ""];
      if (!isRecord(values)) return;
      for (const field of Array.from(form.elements)) {
        const value = field instanceof HTMLInputElement && field.type !== "hidden" ? values[field.name] : null;
        if (typeof value === "string") (field as HTMLInputElement).value = value;
      }
    });
  }, [draftKey]);
  function saveDraft() {
    const drafts: Record<string, Record<string, string>> = {};
    formRoot.current?.querySelectorAll<HTMLFormElement>("form[data-work]").forEach((form) => {
      const values: Record<string, string> = {};
      for (const [key, value] of new FormData(form)) if (typeof value === "string" && key !== "at") values[key] = value;
      drafts[form.dataset.work ?? ""] = values;
    });
    visit.set(draftKey, JSON.stringify(drafts));
  }
  const [slots, setSlots] = useState([`${selection.bedId}:${selection.tier}`]);
  const unsure = useRef<HTMLElement>(null);
  // Each record that goes through starts the next one at "now" again.
  const [saves, setSaves] = useState(0);
  async function persist(write: RecordWrite, at: string): Promise<SaveEnd> {
    if (lock.current) return "refused";
    lock.current = true; setBusy(true); setSaid(null);
    // Kept before it is sent, so a page that closes meanwhile still knows what to ask about.
    kept.set(storageKey, JSON.stringify(write));
    const tell = (ok: boolean, text: string) => {
      kept.remove(storageKey); setPending(null); setSaid({ at, ok, text });
      // The question that was answered is gone from under the keyboard.
      if (at === "unsure") requestAnimationFrame(() => formRoot.current?.querySelector<HTMLElement>(".con-form-said")?.focus());
    };
    try {
      await farmRequest(farm.id, write.path, write.payload);
      visit.remove(draftKey); setSaves((n) => n + 1);
      // What was just weighed is on record; left standing it would be saved twice.
      if (write.payload.kind === "harvest") formRoot.current?.querySelector<HTMLFormElement>('form[data-work="harvest"]')?.reset();
      tell(true, L("기록을 저장했습니다.", "Record saved."));
      // It is on record whether or not the list can be read again.
      await onSave().catch(() => setSaid({ at, ok: true, text: L("기록을 저장했습니다. 목록은 다시 받지 못했습니다.", "Record saved. The list could not be loaded again.") }));
      return "saved";
    } catch (e) {
      if (replyKind(e) !== "unknown") { tell(false, saveFailure(e)); return "refused"; }
      setPending(write);
      requestAnimationFrame(() => unsure.current?.focus());
      return "unsure";
    } finally { lock.current = false; setBusy(false); }
  }
  async function submit(data: FormData, kind: "create" | "observations" | "harvests") {
    if (lock.current || pending) return;
    const written = JSON.stringify([kind, ...data]);
    if (saved.current === written) { setSaid({ at: kind, ok: true, text: L("이미 저장한 기록입니다. 새로 적으려면 값이나 시각을 바꾸세요.", "This record is saved already. Change a figure or the time to write a new one.") }); return; }
    const n = (k: string) => Number(data.get(k)),
      s = (k: string) => String(data.get(k) ?? "");
    try {
      let end: SaveEnd | null = null;
      if (kind === "create")
        end = await persist({path: "/v1/cultivation/batches", payload: {request_id: crypto.randomUUID(), cycles: slots.map((slot) => ({
          bed_id: slot.split(":")[0],
          tier: Number(slot.split(":")[1]),
          crop: s("crop"),
          cultivar: s("cultivar"),
          harvest_part: s("part"),
          planted_on: s("date"),
          initial_count: n("count"),
          planned_harvest_from: s("from") || null,
          planned_harvest_to: s("to") || null,
        }))}}, "create");
      else if (cycle) {
        end = await persist({path: `/v1/cultivation/cycles/${cycle.id}/events`, payload: {
          request_id: crypto.randomUUID(), revision: cycle.revision ?? 0,
          occurred_at: new Date(s("at") + ":00+09:00").toISOString(),
          kind: kind === "observations" ? "observation" : "harvest", note: s("note"),
          ...(kind === "observations" ? {growth_percent: n("growth")} : {removed_count: n("removed"), weight_kg: n("weight")}),
        }}, kind);
      }
      if (end === "saved") saved.current = written;
    } catch (e) {
      setSaid({ at: kind, ok: false, text: saveFailure(e) });
    }
  }
  const harvestSoon = !!cycle?.planned_harvest_from && (Date.parse(`${cycle.planned_harvest_from}T00:00:00+09:00`) - Date.now()) / 86400000 <= HARVEST_NEAR_DAYS;
  const shut = busy || !!pending;
  const note = (label: string) => (
    <details className="con-form-note"><summary>{L("메모 (선택)", "Note (optional)")}</summary><Field label={label}><input name="note" maxLength={500} /></Field></details>
  );
  const saidAt = (at: string) => <SaveNote said={said?.at === at ? said : null} />;
  const past = cycles.filter((c) => c.bed_id === selection.bedId && c.tier === selection.tier && c.status !== "growing");
  return (
    <div ref={formRoot} onChangeCapture={saveDraft}>
      <h3 id="farm-section-crop" className="con-sr">{L("재배와 수확", "Cultivation and harvest")}</h3>
      {pending && (
        <section className="con-unsure is-inset" role="alert" ref={unsure} tabIndex={-1}>
          <strong>{L("저장 결과를 확인하지 못했습니다", "A save was not confirmed")}</strong>
          <b>{writeWords(pending)}</b>
          <p>{L("새 기록을 쓰기 전에 이 기록이 저장됐는지 확인하세요.", "Before adding a new record, check whether this one was saved.")}</p>
          <button type="button" className="con-btn" aria-disabled={busy || undefined} onClick={() => void persist(pending, "unsure")}>{busy ? L("확인 중", "Checking") : L("저장 확인", "Check save")}</button>
        </section>
      )}
      {!pending && saidAt("unsure")}
      {/* The form it was sent from is gone once the tier has a crop. */}
      {cycle && saidAt("create")}
      {cycle ? (
        <>
          {/* Recording a harvest is the one thing this tab is for, so it stands open when the time is near. */}
          <details className="con-fold" open={harvestSoon || undefined}>
            <summary>{L("수확 기록하기", "Record harvest")}</summary>
            <RecordForm work="harvest" busy={shut} onSend={(data) => void submit(data, "harvests")}>
              <div className="con-form-pair">
                <Field label={L("수확한 무게", "Weight harvested")} unit="kg">
                  <input name="weight" type="number" inputMode="decimal" min="0.001" step="0.001" required aria-label={L("수확한 무게 (kg)", "Weight harvested (kg)")} />
                </Field>
                <Field label={L("재배를 마친 포기", "Number finished")} unit={L("포기", "plants")}>
                  <input name="removed" type="number" inputMode="numeric" min="0" max={cycle.remaining_count} defaultValue="0" required aria-label={L("재배를 마친 포기 수", "Number of plants finished")} />
                </Field>
              </div>
              <p className="con-form-hint">{L("잎만 따고 식물을 계속 키우면 0포기로 적습니다.", "If only leaves were picked and the plants keep growing, enter 0.")}</p>
              <WorkTime key={saves} />
              {note(L("메모", "Note"))}
              <button className="fm-primary" aria-disabled={shut || undefined}>{L("수확 기록 저장", "Save harvest")}</button>
              {saidAt("harvests")}
            </RecordForm>
          </details>
          <details className="con-fold">
            <summary>{L("자람 정도 기록", "Record growth")}</summary>
            <RecordForm work="observation" busy={shut} onSend={(data) => void submit(data, "observations")}>
              <Field label={L("눈으로 본 자람 정도", "Growth seen on site")} unit="%" note={L("다 자란 크기를 100%로 봅니다. 배치도와 3D의 작물 크기가 이 값을 따릅니다.", "Full size counts as 100%. The plants on the plan and in 3D follow this figure.")}>
                <input name="growth" type="number" inputMode="numeric" min="0" max="100" defaultValue={cycle.latest_observation?.growth_percent} required aria-label={L("눈으로 본 자람 정도 (%)", "Growth seen on site (%)")} />
              </Field>
              <WorkTime key={saves} />
              {note(L("메모", "Note"))}
              <button className="fm-primary" aria-disabled={shut || undefined}>{L("자람 정도 저장", "Save growth")}</button>
              {saidAt("observations")}
            </RecordForm>
          </details>
          {cycle.harvests.length > 0 && (
            <details className="con-fold">
              <summary>{L(`지난 수확 ${cycle.harvests.length}건`, `Past harvests (${cycle.harvests.length})`)}</summary>
              <dl className="con-form-past">
                {cycle.harvests.map((h, i) => (
                  <div key={i}><dt>{formatSensorUpdateTime(h.harvested_at)}</dt><dd><b>{h.weight_kg}kg</b>{h.removed_count > 0 ? L(`, ${h.removed_count}포기 마침`, `, ${h.removed_count} ${h.removed_count === 1 ? "plant" : "plants"} finished`) : ""}</dd></div>
                ))}
              </dl>
            </details>
          )}
          <CropHistory cycle={cycle} busy={shut} said={saidAt(cycle.id)} onWrite={(payload) => persist({path: `/v1/cultivation/cycles/${cycle.id}/events`, payload}, cycle.id)} />
        </>
      ) : read !== "ready" ? (
        <p className="con-panel-none" role="status">{unreadText("crops", read)}{read === "failed" && L(" 받은 뒤에 새 재배를 등록할 수 있습니다.", " A new crop can be registered once they are.")}</p>
      ) : (
        <RecordForm className="con-form is-new" work="create" busy={shut || !slots.length} rules={(data) => harvestDateFaults(String(data.get("date") ?? ""), String(data.get("from") ?? ""), String(data.get("to") ?? ""))} onSend={(data) => void submit(data, "create")}>
          <h4>{L("이 단에 새 재배 등록", "Register a new crop on this tier")}</h4>
          <div className="con-form-pair">
            <Field label={L("정식일", "Planting date")}><input name="date" type="date" required /></Field>
            <Field label={L("심은 포기", "Number planted")} unit={L("포기", "plants")}><input name="count" type="number" inputMode="numeric" min="1" step="1" required aria-label={L("심은 포기 수", "Number of plants set out")} /></Field>
          </div>
          <details className="con-form-note">
            <summary><span>{L("작물 정보", "Crop details")}</span><small>{[farm.crop, farm.cultivar].filter(Boolean).map((v) => term(v)).join(", ")}</small></summary>
            <Field label={L("작물", "Crop")}><input name="crop" defaultValue={farm.crop} required maxLength={100} /></Field>
            <Field label={L("품종", "Cultivar")}><input name="cultivar" defaultValue={farm.cultivar} maxLength={100} /></Field>
            <Field label={L("수확 부위", "Harvested part")}><input name="part" defaultValue="잎" required maxLength={50} /></Field>
          </details>
          <details className="con-form-note">
            <summary>{L("수확 예정 기간 (선택)", "Planned harvest (optional)")}</summary>
            <div className="con-form-pair">
              <Field label={L("시작", "From")}><input name="from" type="date" aria-label={L("수확 예정 시작", "Harvest from")} /></Field>
              <Field label={L("끝", "Until")}><input name="to" type="date" aria-label={L("수확 예정 종료", "Harvest until")} /></Field>
            </div>
          </details>
          <details className="con-form-note">
            <summary><span>{L("함께 등록할 자리", "Register other places too")}</span><small>{L(`${slots.length}곳`, `${slots.length}`)}</small></summary>
            <div className="con-form-slots">
              {layout?.beds.map((b) => (
                <fieldset key={b.id}>
                  <legend>{bedNo(b.label)}</legend>
                  {b.tiers.map((t) => {
                    const k = `${b.id}:${t.tier}`, occupied = cycles.some((c) => c.bed_id === b.id && c.tier === t.tier && c.status === "growing");
                    return (
                      <label key={k} title={occupied ? L("재배 중인 단", "Already growing") : undefined}>
                        <input type="checkbox" checked={slots.includes(k)} disabled={occupied} aria-label={L(`${b.label} ${t.tier}단${occupied ? ", 재배 중" : ""}`, `${place(b.label)}, tier ${t.tier}${occupied ? ", growing" : ""}`)} onChange={(e) => setSlots((v) => e.target.checked ? [...v, k] : v.filter((x) => x !== k))} />{t.tier}
                      </label>
                    );
                  })}
                </fieldset>
              ))}
            </div>
            <p className="con-form-hint">{L("숫자는 단이며, 재배 중인 단은 고를 수 없습니다.", "The figures are tiers; a tier already growing cannot be chosen.")}</p>
          </details>
          <button className="fm-primary" aria-disabled={shut || !slots.length || undefined}>{!slots.length ? L("등록할 자리를 고르세요", "Choose a place to register") : slots.length > 1 ? L(`${slots.length}곳에 재배 등록`, `Register on ${slots.length} places`) : L("재배 등록", "Register crop")}</button>
          {saidAt("create")}
        </RecordForm>
      )}
      {past.map((c) => (
        <CropHistory key={c.id} cycle={c} title={L(`지난 재배: ${term(c.crop)}, ${c.planted_on.replace(/-/g, ".")} 정식`, `Past cycle: ${term(c.crop)}, planted ${c.planted_on.replace(/-/g, ".")}`)} busy={shut} said={saidAt(c.id)} onWrite={(payload) => persist({path: `/v1/cultivation/cycles/${c.id}/events`, payload}, c.id)} />
      ))}
      {layout && read === "ready" && (
        <details className="con-fold">
          <summary><AiMark />{L("말로 기록", "Record by speaking")}</summary>
          <SpeakRecord
            farmId={farm.id} layout={layout} cycles={cycles} bedId={selection.bedId} tier={selection.tier} allowRemote={allowRemote}
            busy={shut} said={saidAt("speak")} onWrite={(cycleId, payload) => persist({path: `/v1/cultivation/cycles/${cycleId}/events`, payload}, "speak")}
          />
        </details>
      )}
    </div>
  );
}

/**
 * When the work was done: now, until someone says otherwise. The clock keeps
 * up while the form stays open, so a form opened in the morning does not put
 * the morning's time on an afternoon record.
 */
export function WorkTime({value}: {value?: string}) {
  const stamp = (v: Date) => new Date(v.getTime() + 9 * 3600000).toISOString().slice(0, 16);
  const [at, setAt] = useState(() => stamp(value ? new Date(value) : new Date()));
  const [set, setSet] = useState(!!value);
  useEffect(() => {
    if (set) return;
    const id = window.setInterval(() => setAt(stamp(new Date())), 20_000);
    return () => window.clearInterval(id);
  }, [set]);
  return (
    <details className="con-form-note con-form-time">
      <summary><span>{L("작업 시각", "Work time")}</span><small>{set ? shortStamp(at + ":00+09:00") : L(`지금, ${shortStamp(at + ":00+09:00")}`, `Now, ${shortStamp(at + ":00+09:00")}`)}</small></summary>
      <Field label={L("작업한 날짜와 시각", "Date and time of work")}><input name="at" type="datetime-local" required max={stamp(new Date())} value={at} onChange={(e) => { setSet(true); setAt(e.target.value); }} /></Field>
    </details>
  );
}
