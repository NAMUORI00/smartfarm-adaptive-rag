import "./forms.css";
import { cloneElement, createContext, isValidElement, useContext, useId, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { holdsEnter, onePress } from "./press-once";
import { fieldFault } from "./work-form";

type Faults = Record<string, string>;
type Control = HTMLInputElement | HTMLSelectElement;

/** What has to be put right in the form a field stands in, by the field's name. */
const FormFaults = createContext<Faults>({});

/** A field of a record form: its name above, the field, its unit beside the figure, and what is wrong with it under it. */
export function Field({ label, unit, note, children }: { label: string; unit?: string; note?: string; children: ReactNode }) {
  const id = useId(), faults = useContext(FormFaults);
  const input = isValidElement(children) ? (children as ReactElement<{ name?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>) : null;
  const fault = input?.props.name ? faults[input.props.name] : undefined;
  const field = input && fault ? cloneElement(input, { "aria-invalid": true, "aria-describedby": id }) : children;
  return (
    <label className="con-form-field">
      <span>{label}</span>
      {unit ? <span className="con-form-unit">{field}<i>{unit}</i></span> : field}
      {fault && <small id={id} className="is-bad">{fault}</small>}
      {note && <small>{note}</small>}
    </label>
  );
}

const controls = (form: HTMLFormElement) => Array.from(form.elements).filter((el): el is Control => (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) && !!el.name);

function check(form: HTMLFormElement): Faults {
  const found: Faults = {};
  for (const el of controls(form)) {
    const v = el.validity;
    if (v.valid) continue;
    const box = el.closest(".con-form-field");
    found[el.name] = fieldFault({
      label: box?.querySelector("span")?.textContent ?? "", unit: box?.querySelector(".con-form-unit i")?.textContent ?? undefined,
      type: el.type, ...(el instanceof HTMLInputElement ? { min: el.min, max: el.max } : {}),
      missing: v.valueMissing, bad: v.badInput, under: v.rangeUnderflow, over: v.rangeOverflow, step: v.stepMismatch,
    }) || el.validationMessage;
  }
  return found;
}

/**
 * A form for one record. What is missing or out of range is said under its
 * field, in the screen's language; lines folded over such a field open, and the
 * first of them gets the keyboard.
 */
export function RecordForm({ className = "con-form", work, busy, rules, onSend, children }: {
  className?: string; /** Which work the form is for; what is typed is kept under it. */ work?: string; busy: boolean;
  /** What the fields must agree on between them. */ rules?: (data: FormData) => Faults;
  onSend: (data: FormData) => void; children: ReactNode;
}) {
  const [faults, setFaults] = useState<Faults>({});
  const [press] = useState(() => onePress());
  return (
    <FormFaults.Provider value={faults}>
      <form
        className={className} data-work={work} noValidate
        onKeyDown={(e) => { if (holdsEnter(e)) e.preventDefault(); }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!press("") || busy) return;
          const form = e.currentTarget, data = new FormData(form), found = { ...rules?.(data), ...check(form) };
          setFaults(found);
          const first = controls(form).find((el) => found[el.name]);
          if (!first) { onSend(data); return; }
          for (const el of controls(form)) if (found[el.name]) for (let fold = el.closest("details"); fold && form.contains(fold); fold = fold.parentElement?.closest("details") ?? null) fold.open = true;
          first.focus();
        }}
        onChange={(e) => {
          const name = (e.target as Partial<Control>).name;
          if (name && faults[name]) setFaults((was) => Object.fromEntries(Object.entries(was).filter(([key]) => key !== name)));
        }}
      >{children}</form>
    </FormFaults.Provider>
  );
}

/** What came back from a save: a plain line when it went through, an alert when it did not. */
export function SaveNote({ said }: { said: { ok: boolean; text: string } | null | undefined }) {
  return said ? <p className={`con-form-said ${said.ok ? "is-ok" : "is-bad"}`} role={said.ok ? "status" : "alert"} tabIndex={-1}>{said.text}</p> : null;
}
