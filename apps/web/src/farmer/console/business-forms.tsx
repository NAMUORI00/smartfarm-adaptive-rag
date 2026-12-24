import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { L } from "../i18n";
import { COSTS, costName, day, exactWon, farmDay, newId } from "./farm-money";
import type { CostId, Entry, Order } from "./farm-money";
import { partKey, sayPart } from "./crop-forecast";
import { NumberField } from "./number-field";

const MOST_KG = 1_000_000, MOST_WON = 100_000_000_000;
/** What can be chosen: the parts of this farm, and the two every wasabi farm has. */
export const partChoices = (parts: readonly string[]) => [...new Set([...parts, "근경", "잎"].map(partKey))];

function Parts({ parts, value, onValue, label }: { parts: readonly string[]; value: string; onValue: (v: string) => void; label: string }) {
  const id = useId();
  return (
    <label className="con-form-field" htmlFor={id}><span>{label}</span>
      <select id={id} value={value} onChange={(e) => onValue(e.target.value)}>{partChoices([...parts, value]).map((p) => <option key={p} value={p}>{sayPart(p)}</option>)}</select>
    </label>
  );
}
function Day({ label, value, onValue, min, max }: { label: string; value: string; onValue: (v: string) => void; min?: string; max?: string }) {
  const id = useId();
  return <label className="con-form-field" htmlFor={id}><span>{label}</span><input id={id} type="date" min={min} max={max} value={value} onChange={(e) => onValue(e.target.value)} /></label>;
}
function Note({ label, value, onValue, names = [] }: { label: string; value: string; onValue: (v: string) => void; /** Names used before, offered while typing. */ names?: readonly string[] }) {
  const id = useId();
  return (
    <label className="con-form-field" htmlFor={id}><span>{label}</span>
      <input id={id} type="text" maxLength={200} autoComplete="off" list={names.length ? `${id}-names` : undefined} value={value} onChange={(e) => onValue(e.target.value)} />
      {names.length > 0 && <datalist id={`${id}-names`}>{names.map((n) => <option key={n} value={n} />)}</datalist>}
    </label>
  );
}
/** The button under a form, and beside it the way out when it was opened over something. */
function Acts({ text, lacks, tried, onCancel }: { text: string; lacks: string; tried: boolean; onCancel?: () => void }) {
  return (
    <>
      {tried && lacks && <p role="alert" className="con-form-hint con-biz-lacks">{lacks}</p>}
      <div className={onCancel ? "con-form-acts" : undefined}>
        <button type="submit" className="fm-primary" aria-disabled={!!lacks || undefined}>{text}</button>
        {onCancel && <button type="button" className="con-btn" onClick={onCancel}>{L("취소", "Cancel")}</button>}
      </div>
    </>
  );
}

/** One line of the books: something sold, or something paid for. An amount left to it is weight × price, until one is typed. */
export function EntryForm({ start, parts, names, now, priceAt, kinds = true, text, onSave, onCancel, children }: {
  start: Entry | null; parts: readonly string[]; names: readonly string[]; now: number;
  /** What a kilogram brings, where that is known. */ priceAt: (part: string) => number | null;
  /** Whether it can be either of the two. */ kinds?: boolean;
  text: string; onSave: (e: Entry) => void; onCancel?: () => void; children?: ReactNode;
}) {
  const today = farmDay(now), sold = start?.kind === "sale" ? start : null, paid = start?.kind === "cost" ? start : null;
  const [kind, setKind] = useState<Entry["kind"]>(start?.kind ?? "sale"), [on, setOn] = useState(start?.on ?? today), [note, setNote] = useState(start?.note ?? "");
  const [part, setPart] = useState(sold?.part ?? partChoices(parts)[0]), [kg, setKg] = useState(sold?.kg), [item, setItem] = useState<CostId>(paid?.item ?? "power");
  // An amount of 0 in what was handed over stands for "not agreed yet": it is asked for.
  const [typed, setTyped] = useState<{ won: number | undefined; key: string } | null>(start && start.won > 0 ? { won: start.won, key: "start" } : null);
  const [tried, setTried] = useState(false), first = useRef<HTMLInputElement>(null), fresh = useRef(false), [round, setRound] = useState(0);
  const price = priceAt(part), reckoned = kind === "sale" && kg && price ? Math.round(kg * price) : undefined, won = typed ? typed.won : reckoned;
  const lacks = !day(on) || on > today ? L("오늘이나 그 앞의 날짜를 고르세요.", "Choose today or an earlier day.") : kind === "sale" && !kg ? L("무게를 적으세요.", "Enter the weight.") : won === undefined ? L("금액을 적으세요.", "Enter the amount.") : "";
  // One after another: when a line is in, the next begins where the hands are.
  useEffect(() => { if (fresh.current) { fresh.current = false; first.current?.focus(); } }, [round]);
  function save(e: FormEvent) {
    e.preventDefault();
    if (lacks || won === undefined) { setTried(true); return; }
    const id = start?.id ?? newId();
    onSave(kind === "sale" ? { id, kind, on, part, kg: kg!, won, note: note.trim() } : { id, kind, on, item, won, note: note.trim() });
    if (!start) { fresh.current = true; setTried(false); setKg(undefined); setTyped(null); setNote(""); setRound((n) => n + 1); }
  }
  return (
    <form className="con-form" noValidate onSubmit={save}>
      {kinds && (
        <div className="con-seg con-biz-kind" role="group" aria-label={L("적을 것", "What to enter")}>
          <button type="button" aria-pressed={kind === "sale"} onClick={() => { setKind("sale"); setTried(false); }}>{L("판매", "Sale")}</button>
          <button type="button" aria-pressed={kind === "cost"} onClick={() => { setKind("cost"); setTried(false); }}>{L("지출", "Cost")}</button>
        </div>
      )}
      <div className="con-form-pair">
        <Day label={L("날짜", "Date")} value={on} max={today} onValue={setOn} />
        {kind === "sale" ? <Parts label={L("판 것", "Sold")} parts={parts} value={part} onValue={setPart} /> : <Items value={item} onValue={setItem} />}
      </div>
      <div className="con-form-pair">
        {kind === "sale" && <NumberField key={`kg${round}`} ref={first} label={L("무게", "Weight")} unit="kg" most={MOST_KG} value={kg} onValue={setKg} />}
        <NumberField key={`won${round}${kind}${typed ? typed.key : reckoned ?? ""}`} ref={kind === "cost" ? first : undefined} zero label={kind === "sale" ? L("받은 돈", "Received") : L("낸 돈", "Paid")} unit={L("원", "₩")} most={MOST_WON} value={won}
          onValue={(v) => setTyped((t) => ({ won: v, key: t?.key ?? String(reckoned ?? "") }))} />
        {kind === "cost" && <Note label={L("메모", "Note")} value={note} onValue={setNote} />}
      </div>
      {kind === "sale" && won !== undefined && !!kg && <p className="con-form-hint">{!typed && reckoned !== undefined ? L(`적어 둔 1 kg 값 ${exactWon(price!)}으로 셈했습니다. 다르면 고치세요.`, `Reckoned at your ${exactWon(price!)} a kilogram. Change it if it differs.`) : L(`1 kg에 ${exactWon(won / kg)}입니다.`, `${exactWon(won / kg)} a kilogram.`)}</p>}
      {kind === "sale" && <Note label={L("거래처", "Buyer")} value={note} onValue={setNote} names={names} />}
      {children}
      <Acts text={text} lacks={lacks} tried={tried} onCancel={onCancel} />
    </form>
  );
}
function Items({ value, onValue }: { value: CostId; onValue: (v: CostId) => void }) {
  const id = useId();
  return (
    <label className="con-form-field" htmlFor={id}><span>{L("쓴 곳", "Spent on")}</span>
      <select id={id} value={value} onChange={(e) => onValue(e.target.value as CostId)}>{COSTS.map((c) => <option key={c} value={c}>{costName(c)}</option>)}</select>
    </label>
  );
}

/** A delivery that was promised. `answer` says, while it is typed, whether it can be met. */
export function OrderForm({ start, parts, names, now, text, answer, onSave, onCancel }: {
  start: Order | null; parts: readonly string[]; names: readonly string[]; now: number; text: string;
  answer: (o: Order) => ReactNode; onSave: (o: Order) => void; onCancel?: () => void;
}) {
  const today = farmDay(now), [part, setPart] = useState(start?.part ?? partChoices(parts)[0]), [kg, setKg] = useState(start?.kg), [by, setBy] = useState(start?.by ?? ""), [price, setPrice] = useState(start?.price), [note, setNote] = useState(start?.note ?? "");
  const [tried, setTried] = useState(false), [round, setRound] = useState(0), [id] = useState(() => start?.id ?? "draft");
  const lacks = !kg ? L("무게를 적으세요.", "Enter the weight.") : !day(by) || (by < today && by !== start?.by) ? L("오늘이나 그 뒤의 날짜를 고르세요.", "Choose today or a later day.") : "";
  const made: Order | null = lacks ? null : { id, part, kg: kg!, by, ...(price && { price }), note: note.trim() };
  function save(e: FormEvent) {
    e.preventDefault();
    if (!made) { setTried(true); return; }
    onSave(start ? made : { ...made, id: newId() });
    if (!start) { setTried(false); setKg(undefined); setBy(""); setPrice(undefined); setNote(""); setRound((n) => n + 1); }
  }
  return (
    <form className="con-form" noValidate onSubmit={save}>
      <div className="con-form-pair">
        <Parts label={L("보낼 것", "To deliver")} parts={parts} value={part} onValue={setPart} />
        <NumberField key={`kg${round}`} label={L("무게", "Weight")} unit="kg" most={MOST_KG} value={kg} onValue={setKg} />
      </div>
      <div className="con-form-pair">
        <Day label={L("내는 날", "Due")} value={by} min={start && start.by < today ? start.by : today} onValue={setBy} />
        <NumberField key={`price${round}`} label={L("1 kg 값", "Price for 1 kg")} unit={L("원", "₩")} most={MOST_WON} value={price} placeholder={L("미정이면 비움", "If agreed")} onValue={setPrice} />
      </div>
      <Note label={L("거래처", "Buyer")} value={note} onValue={setNote} names={names} />
      {made && <div role="status" className="con-fc-answer con-biz-answer">{answer(made)}</div>}
      <Acts text={text} lacks={lacks} tried={tried} onCancel={onCancel} />
    </form>
  );
}
