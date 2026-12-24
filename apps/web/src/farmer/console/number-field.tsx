import { useId, useState } from "react";
import type { ReactNode, Ref } from "react";
import { L } from "../i18n";

const read = (text: string) => Number(text.replace(/[,\s]/g, ""));

/** A number the farmer may leave empty. It counts as soon as it reads as one; thousands are set off once the field is left. */
export function NumberField({ label, unit, value, most, onValue, ref, zero = false, placeholder, note, row = false }: {
  label: ReactNode; unit: string; value: number | undefined; most: number; onValue: (v: number | undefined) => void; ref?: Ref<HTMLInputElement>;
  /** Nothing at all is an answer too: a cost of 0. */ zero?: boolean;
  placeholder?: string; /** What stands under the name: where the figure in use comes from. */ note?: ReactNode;
  /** Name and field on one line, for a list of them. */ row?: boolean;
}) {
  const say = (v: number | undefined) => (v === undefined ? "" : v.toLocaleString("en-US", { maximumFractionDigits: 3 }));
  const [text, setText] = useState(() => say(value)), id = useId();
  const fits = (v: number) => (zero ? v >= 0 : v > 0) && v <= most, bad = text.trim() !== "" && !fits(read(text));
  return (
    <label className={`con-form-field ${row ? "is-row" : ""}`} htmlFor={id}>
      <span>{label}{note && <small>{note}</small>}</span>
      <span className="con-form-unit"><input ref={ref} id={id} inputMode="decimal" autoComplete="off" value={text} placeholder={placeholder} aria-invalid={bad || undefined}
        onChange={(e) => { const t = e.target.value, v = read(t); setText(t); if (t.trim() === "") onValue(undefined); else if (fits(v)) onValue(v); }}
        onBlur={() => { if (text.trim() !== "" && !bad) setText(say(read(text))); }} /><i>{unit}</i></span>
      {bad && <small className="is-bad">{zero ? L("0이나 그보다 큰 숫자로 적으세요.", "Enter 0 or a larger number.") : L("0보다 큰 숫자로 적으세요.", "Enter a number above 0.")}</small>}
    </label>
  );
}
