import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { FarmId } from "../../types";
import { AiMark } from "../AiBrief";
import { photoCheck } from "../assist-api";
import type { PhotoCheck } from "../assist-api";
import type { ReaderTarget } from "../DocReader";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { PassageSource } from "../ReferenceAssist";
import { RefNote } from "../RefNote";
import { foreign } from "./tongue";
import { confidenceWord, PHOTO_TYPES, photoFault, photoQuestion, photoRefusal } from "./chat-photo-text";
import { useSeconds } from "./chat-tools";

/**
 * Phone photos run to several megabytes; a 1600-pixel JPEG shows the leaves as
 * well, uploads quickly and stays under the server's limit. A browser that
 * cannot decode the file sends it as chosen.
 */
async function shrunk(file: File, max = 1600): Promise<File> {
  if (typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = scale === 1 && file.size <= 1_500_000 ? null : document.createElement("canvas");
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) { bitmap.close(); return file; }
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    ctx.fillStyle = "white"; // a clear part of a PNG would turn black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "photo"}.jpg`, { type: "image/jpeg" }) : file;
  } catch { return file; }
}

export type AskedPhoto = {
  file: File | null;
  url: string | null;
  /** The farmer agreed to send this very photo. */
  agreed: boolean;
  busy: boolean;
  result: PhotoCheck | null;
  error: string;
  pick: (file: File | null) => void;
  agree: (yes: boolean) => void;
  run: () => void;
};

/**
 * The photo being asked about. The panel keeps it, so going back to an answer
 * loses neither the photo nor what was read from it; another place starts over.
 * The server stores no photo, and neither does this browser.
 */
export function usePhoto(farmId: FarmId, zoneId: string | null, bedId: string | null): AskedPhoto {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PhotoCheck | null>(null);
  const [error, setError] = useState("");
  /** Counts what was sent; a reply about an earlier photo is dropped. */
  const sent = useRef(0);
  function pick(next: File | null) {
    sent.current += 1;
    const fault = next && photoFault(next);
    setFile(fault ? null : next); setAgreed(false); setBusy(false); setResult(null); setError(fault ?? "");
  }
  useEffect(() => {
    if (!file) { setUrl(null); return; }
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  useEffect(() => { pick(null); }, [farmId, zoneId, bedId]);
  async function run() {
    if (!file || !agreed || busy) return;
    const mine = ++sent.current;
    setBusy(true); setError(""); setResult(null);
    try {
      const read = await photoCheck(farmId, await shrunk(file), { zone_id: zoneId, bed_id: bedId });
      if (sent.current === mine) setResult(read);
    } catch (e) {
      if (sent.current === mine) setError(photoRefusal(e));
    } finally {
      if (sent.current === mine) setBusy(false);
    }
  }
  return { file, url, agreed, busy, result, error, pick, agree: setAgreed, run: () => void run() };
}

/** A button that opens the phone's camera or its photos. */
function Pick({ className, onPick, children }: { className: string; onPick: (file: File) => void; children: ReactNode }) {
  return (
    <label className={className}>
      {children}
      {/* Emptied after each choice, so the same photo can be chosen again. */}
      <input type="file" accept={PHOTO_TYPES.join(",")} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) onPick(file); }} />
    </label>
  );
}

/**
 * One photo, looked at by the AI after the farmer agrees to send it: what the
 * photo shows, what it cannot show, and the guides' sentences to check next.
 */
export function PhotoPane({ photo, farmConsent, busy, onOpenSettings, onOpenSource, onAsk }: {
  photo: AskedPhoto;
  /** The farm lets the outside AI read its own records; without it no photo leaves. */
  farmConsent: boolean;
  /** The advisor is writing an answer, so nothing can be asked yet. */
  busy: boolean;
  onOpenSettings: () => void;
  onOpenSource?: (target: ReaderTarget) => void;
  onAsk: (question: string) => void;
}) {
  const { file, url, agreed, result, error } = photo;
  const seconds = useSeconds(photo.busy ? url : null);
  const out = useRef<HTMLDivElement>(null);
  const question = result && photoQuestion(result);
  if (!farmConsent) {
    return (
      <div className="con-chat-photo">
        <p>{L("농장 사진은 농장 전용 자료입니다. 설정에서 '농장 전용 자료도 AI로 요약'을 켜야 AI가 사진을 볼 수 있습니다.", "Farm photos are farm-only records. The AI can look at one after 'Let the AI read farm-only records' is turned on in settings.")}</p>
        <button type="button" className="con-btn" onClick={onOpenSettings}>{L("설정 열기", "Open settings")}</button>
        <RefNote kind="photo" compact />
      </div>
    );
  }
  return (
    <div className="con-chat-photo">
      {file && url ? (
        <figure>
          <img src={url} alt={L(`고른 사진: ${file.name}`, `Chosen photo: ${file.name}`)} />
          <figcaption>
            <span title={file.name}>{file.name}</span>
            <Pick className="con-chat-textbtn" onPick={photo.pick}>{L("다른 사진", "Another photo")}</Pick>
          </figcaption>
        </figure>
      ) : (
        <Pick className="con-chat-photo-pick" onPick={photo.pick}><FarmIcon name="camera" /><b>{L("사진 찍기 또는 고르기", "Take or choose a photo")}</b></Pick>
      )}
      <div ref={out} tabIndex={-1}>
        {error && <p className="con-chat-failed" role="alert">{error}</p>}
        {file && !result && !photo.busy && (
          <>
            <label className="con-chat-photo-agree">
              <input type="checkbox" checked={agreed} onChange={(e) => photo.agree(e.target.checked)} />
              <span>{L("이 사진을 외부 AI로 보내는 데 동의합니다. 사진은 저장하지 않습니다.", "I agree to send this photo to an outside AI. The photo is not stored.")}</span>
            </label>
            {/* The button gives way to what the AI sees, so the focus waits there. */}
            <button type="button" className="fm-primary" disabled={!agreed} onClick={() => { photo.run(); out.current?.focus({ preventScroll: true }); }}>{L("AI로 확인", "Check with AI")}</button>
          </>
        )}
        {photo.busy && <div className="con-chat-working"><p><b>{L("AI가 사진을 보고 있습니다", "The AI is looking at the photo")}</b><span aria-hidden="true">{L(`${seconds}초`, `${seconds} s`)}</span></p><i aria-hidden="true" /></div>}
        {result && (
          <>
            {result.findings.length > 0 && (
              <section className="con-chat-part">
                <h4><AiMark />{L("사진에 보이는 것", "What the photo shows")}</h4>
                <ul className="con-chat-photo-seen">{result.findings.map((f) => <li key={f.text}><span lang={foreign(f.text)}>{f.text}</span><small>{confidenceWord(f.confidence)}</small></li>)}</ul>
              </section>
            )}
            {(result.abstentions.length > 0 || !result.findings.length) && (
              <section className="con-chat-part">
                <h4>{!result.findings.length && <AiMark />}{result.findings.length ? L("사진만으로 알 수 없는 것", "What a photo cannot tell") : L("판단 보류", "Undecided")}</h4>
                {result.abstentions.length
                  ? <dl>{result.abstentions.map((a) => <div key={a.question}><dt lang={foreign(a.question)}>{a.question}</dt><dd lang={foreign(a.reason)}>{a.reason}</dd></div>)}</dl>
                  : <p>{L("이 사진에서 확인할 것을 찾지 못했습니다.", "Nothing to report was found in this photo.")}</p>}
              </section>
            )}
            {result.passages.length > 0 && (
              <section className="con-chat-part">
                <h4>{L("재배 자료의 문장", "From the growing guides")}</h4>
                <div className="con-chat-guide"><ul>{result.passages.map((p, i) => <li key={p.source_id + p.sentence}><q lang="ko">{p.sentence}</q><PassageSource passages={result.passages} index={i} onOpen={onOpenSource} /></li>)}</ul></div>
              </section>
            )}
            {question && <button type="button" className="fm-primary" disabled={busy} onClick={() => onAsk(question)}>{L("AI에게 원인 묻기", "Ask AI why")}</button>}
          </>
        )}
      </div>
      <RefNote kind="photo" compact />
      <p className="con-sr" role="status">{photo.busy ? L("AI가 사진을 보고 있습니다.", "The AI is looking at the photo.") : result ? L("사진 확인이 끝났습니다.", "The photo has been checked.") : ""}</p>
    </div>
  );
}
