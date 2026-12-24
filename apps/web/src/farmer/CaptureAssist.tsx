import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { CropCycle, FarmLayout } from "../farm-spatial";
import type { FarmId } from "../types";
import { parseRecord } from "./assist-api";
import type { RecordDraft } from "./assist-api";
import { draftLacks, readFailure } from "./console/work-form";
import type { SaveEnd } from "./console/work-form";
import { SaveNote } from "./console/WorkForm";
import { FarmIcon } from "./FarmIcon";
import { getLang, L, place } from "./i18n";
import { RefNote } from "./RefNote";

type Recognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
};
function recognitionClass(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
/** Whether this browser can take voice input at all. */
export const voiceSupported = () => typeof window !== "undefined" && recognitionClass() !== null;

/** What went wrong with the microphone, in words the farmer can act on (null: stopped on purpose). */
function voiceError(code: string | undefined): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return L("마이크 사용이 허용되지 않았습니다. 주소창의 사이트 권한에서 마이크를 허용하세요.", "Microphone access is blocked. Allow the microphone in the site permissions.");
    case "no-speech":
      return L("말소리를 듣지 못했습니다. 마이크 단추를 누르고 다시 말해 주세요.", "No speech was heard. Tap the microphone and speak again.");
    case "audio-capture":
      return L("마이크를 찾지 못했습니다.", "No microphone was found.");
    case "network":
      return L("음성 인식 서비스에 연결하지 못했습니다.", "Could not reach the speech recognition service.");
    case "language-not-supported":
      return L("이 브라우저는 이 언어의 음성 인식을 지원하지 않습니다.", "This browser cannot recognize speech in this language.");
    default:
      return L("음성을 알아듣지 못했습니다. 다시 시도해 주세요.", "The speech could not be recognized. Try again.");
  }
}

/**
 * A microphone button: the browser's speech recognition fills the text field.
 * Hidden where the browser has none; a refused microphone or silence is said
 * through `onError` (an empty string clears it).
 */
export function VoiceButton({ onText, onError, label }: { onText: (text: string) => void; onError?: (message: string) => void; label?: string }) {
  const [listening, setListening] = useState(false);
  const ref = useRef<Recognition | null>(null);
  const Rec = typeof window !== "undefined" ? recognitionClass() : null;
  useEffect(() => () => ref.current?.stop(), []);
  if (!Rec) return null;
  function toggle() {
    if (listening) { ref.current?.stop(); return; }
    const rec = new Rec!();
    rec.lang = getLang() === "en" ? "en-US" : "ko-KR";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => { const t = e.results[0]?.[0]?.transcript ?? ""; if (t) { onError?.(""); onText(t); } };
    rec.onend = () => setListening(false);
    rec.onerror = (e) => { setListening(false); const message = voiceError(e.error); if (message) onError?.(message); };
    ref.current = rec;
    try {
      rec.start();
      setListening(true);
      onError?.("");
    } catch {
      setListening(false);
      onError?.(voiceError(undefined) ?? "");
    }
  }
  return (
    <button type="button" className={`fm-voice ${listening ? "is-on" : ""}`} aria-pressed={listening} onClick={toggle} aria-label={listening ? L("음성 입력 멈춤", "Stop voice input") : label ?? L("말로 입력", "Speak")} title={listening ? L("듣는 중… 누르면 멈춤", "Listening… tap to stop") : label ?? L("말로 입력", "Speak")}>
      <FarmIcon name="mic" />
    </button>
  );
}

/**
 * A sentence becomes the draft of a record, which the farmer checks before it
 * is saved. The draft is made on the server by a local parser, or by the AI
 * where the farm has agreed to that. Nothing is saved without a press.
 */
export function SpeakRecord({ farmId, layout, cycles, bedId, tier, allowRemote, busy, said, onWrite }: {
  farmId: FarmId; layout: FarmLayout; cycles: CropCycle[]; bedId: string; tier: number; allowRemote: boolean;
  /** A save is on its way, or one is still without an answer. */ busy: boolean;
  /** What came back from the last save made here. */ said?: ReactNode;
  onWrite: (cycleId: string, payload: Record<string, unknown>) => Promise<SaveEnd>;
}) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<(RecordDraft & { /** The words it was read from. */ sentence: string }) | null>(null);
  const [reading, setReading] = useState(false);
  const [trouble, setTrouble] = useState("");
  /** The answer to a save is about the draft it came from: gone with the next one. */
  const [told, setTold] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const focus = (to: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(to)?.focus());
  const d = draft?.draft;
  const bed = layout.beds.find((b) => b.id === (d?.bed_id ?? bedId));
  const cycle = d ? cycles.find((c) => c.bed_id === (d.bed_id ?? bedId) && c.tier === (d.tier ?? tier) && c.status === "growing") : undefined;
  const lacks = draft && draftLacks(draft);
  async function makeDraft() {
    const sentence = text.trim();
    if (reading || busy || !sentence) return;
    setReading(true); setTrouble(""); setTold(false);
    try {
      setDraft({ ...await parseRecord(farmId, { text: sentence, bed_id: bedId, tier, allow_remote: allowRemote }), sentence });
      // It is looked at before anything is saved.
      focus("[role=group]");
    } catch (e) {
      setDraft(null); setTrouble(readFailure(e, L("초안을 만들지 못했습니다.", "Could not make a draft.")));
    } finally { setReading(false); }
  }
  async function save() {
    if (!d || !cycle || busy) return;
    setTold(true);
    const end = await onWrite(cycle.id, {
      request_id: crypto.randomUUID(), revision: cycle.revision ?? 0, occurred_at: new Date().toISOString(),
      kind: d.kind, note: d.note ?? draft.sentence,
      ...(d.kind === "observation" ? { growth_percent: d.growth_percent } : { removed_count: d.removed_count ?? 0, weight_kg: d.weight_kg ?? 0 }),
    });
    if (end === "refused") return;
    setDraft(null); setText("");
    if (end === "saved") focus(".con-form-said");
  }
  const kind = d?.kind === "harvest" ? L("수확", "Harvest") : d?.kind === "observation" ? L("자람 정도", "Growth") : L("기록 종류를 읽지 못함", "Kind of record unclear");
  const spot = [bed ? place(bed.label) : L("베드를 읽지 못함", "bed unclear"), d?.tier ? L(`${d.tier}단`, `tier ${d.tier}`) : ""].filter(Boolean).join(L(" ", ", "));
  return (
    <div className="con-speak" ref={root}>
      <form onSubmit={(e) => { e.preventDefault(); void makeDraft(); }}>
        <Say value={text} onText={setText} onError={setTrouble} />
        <button className="con-btn" disabled={!text.trim()} aria-disabled={reading || busy || undefined}>{reading ? L("읽는 중", "Reading") : L("초안 만들기", "Make a draft")}</button>
      </form>
      {d && (
        <div className="con-form is-inset" role="group" tabIndex={-1} aria-label={L("기록 초안", "Record draft")}>
          <h4>{kind}, {spot}</h4>
          {d.kind && (
            <dl className="con-form-past">
              {d.kind === "harvest" ? (
                <>
                  <div><dt>{L("수확한 무게", "Weight harvested")}</dt><dd><b>{d.weight_kg ?? "-"} kg</b></dd></div>
                  <div><dt>{L("재배를 마친 포기", "Plants finished")}</dt><dd><b>{L(`${d.removed_count ?? 0}포기`, `${d.removed_count ?? 0}`)}</b></dd></div>
                </>
              ) : <div><dt>{L("눈으로 본 자람 정도", "Growth seen on site")}</dt><dd><b>{d.growth_percent ?? "-"}%</b></dd></div>}
            </dl>
          )}
          {lacks && <p className="con-form-said is-bad">{lacks}</p>}
          {!cycle && <p className="con-form-said is-bad">{L("이 자리에 재배 중인 작물이 없어 저장할 수 없습니다.", "Nothing is growing there, so this cannot be saved.")}</p>}
          <p className="con-form-hint">{draft.parser === "llm" ? L("AI가 문장을 읽어 만든 초안입니다.", "Draft made by the AI from your sentence.") : L("문장에서 숫자와 베드를 읽어 만든 초안입니다.", "Draft read from the numbers and bed in your sentence.")}</p>
          <div className="con-form-acts">
            <button type="button" className="fm-primary" disabled={!cycle || !d.kind || draft.missing.length > 0} aria-disabled={busy || undefined} onClick={() => void save()}>{L("기록 저장", "Save record")}</button>
            <button type="button" className="con-btn" onClick={() => { setDraft(null); setTold(false); focus("form > button"); }}>{L("취소", "Cancel")}</button>
          </div>
        </div>
      )}
      {trouble ? <SaveNote said={{ ok: false, text: trouble }} /> : told && said}
      <RefNote kind="voice" compact />
    </div>
  );
}

/** One line to type or say a record into, with the microphone inside the field. */
function Say({ value, onText, onError }: { value: string; onText: (text: string) => void; onError: (message: string) => void }) {
  return (
    <label className="con-form-field">
      <span>{L("한 문장으로 적거나 말하세요", "Say or type it in one sentence")}</span>
      <span className="con-speak-field">
        <input value={value} maxLength={300} onChange={(e) => onText(e.target.value)} placeholder={L("3번 베드 1단 잎 0.5kg 땄어", "Harvested 0.5 kg of leaves on bed 3, tier 1")} />
        <VoiceButton onText={onText} onError={onError} label={L("말로 기록", "Record by speaking")} />
      </span>
    </label>
  );
}
