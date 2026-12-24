import { useEffect, useRef, useState } from "react";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { partName, saveFile } from "./book-csv";

/**
 * Saves what a screen lists as a file. The browser's own notice is easy to
 * miss, on a phone above all, so the button itself says for a moment how it
 * went, in the same place at every width, and the words are read out. A file
 * made without a list that was not received has that in its name, and what is
 * missing stays written under the button until it is put away.
 */
export function SaveList({ name, text, missing = "", disabled = false, title, short = false }: { name: () => string; text: () => string; /** What the file is made without, as a list with its state (unreadList); empty when it holds everything. */ missing?: string; disabled?: boolean; title?: string; /** "CSV" alone, in a head that has no room for more. */ short?: boolean }) {
  const [state, setState] = useState<"saved" | "failed" | null>(null);
  const [without, setWithout] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!state) return;
    const wait = window.setTimeout(() => setState(null), state === "saved" ? 4000 : 8000);
    return () => window.clearTimeout(wait);
  }, [state]);
  function save() {
    try { saveFile(missing ? partName(name()) : name(), text()); setState("saved"); setWithout(missing); } catch { setState("failed"); setWithout(""); }
  }
  return (
    <span className="con-save">
      <span role="status" className="con-sr">{state === "saved" ? (without ? "" : L("저장했습니다.", "Saved.")) : state === "failed" ? L("파일로 저장하지 못했습니다.", "Could not save the file.") : ""}</span>
      <button ref={button} type="button" className="con-btn" disabled={disabled} title={title} aria-label={short && state !== "failed" ? L("CSV 저장", "Save CSV") : undefined} onClick={save}><FarmIcon name={state === "saved" ? "check" : state === "failed" ? "warning" : "download"} />{state === "failed" ? L("저장 못 함", "Not saved") : short ? "CSV" : L("CSV 저장", "Save CSV")}</button>
      <span role="status">
        {without && (
          <span className="con-save-note">
            <span><b>{L("일부만 저장했습니다.", "Saved in part.")}</b>{" "}{L(`빠진 것: ${without}`, `Left out: ${without}`)}</span>
            <button type="button" className="con-link" onClick={() => { setWithout(""); button.current?.focus(); }}>{L("닫기", "Close")}</button>
          </span>
        )}
      </span>
    </span>
  );
}
