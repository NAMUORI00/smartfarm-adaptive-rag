import "./crops.css";
import "./forecast.css";
import "./business.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { FarmIcon } from "../FarmIcon";
import { getLang, L, term } from "../i18n";
import { stamp } from "../time-format";
import { booksCsv, exampleBooks, isBlank, mergeBooks, parseBooks } from "./farm-money";
import type { Books } from "./farm-money";
import { BooksView } from "./business-books";
import { OrdersView } from "./business-orders";
import { PlanView } from "./business-plan";
import { fileName } from "./book-csv";
import { SaveList } from "./book-save";
import { useChoice, useGuideMonths } from "./crop-choice";
import { forecastRows, partKey, partsOf } from "./crop-forecast";
import type { ForecastChoice } from "./crop-forecast";
import { cropRows } from "./crop-rows";
import type { ConsoleScreenProps } from "./types";
import { useBooks } from "./use-books";
import { useBox } from "./use-box";

/**
 * The farm as a business: what the coming year leaves, what was sold and
 * spent, and what is promised to whom. The harvest comes from the crop
 * screen's own forecast; every won comes from the farmer (farm-money.ts) and
 * stays on this device.
 */
const VIEWS = ["plan", "books", "orders"] as const;
type BusinessView = (typeof VIEWS)[number];

export type Desk = {
  books: Books;
  change: (make: (now: Books) => Books) => void;
  choice: Record<string, ForecastChoice>;
  setChoice: (part: string, change: ForecastChoice) => void;
};

/** A file's text, whichever way a spreadsheet saved it: UTF-8, or the older Korean encoding. */
async function fileText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("euc-kr").decode(bytes); }
}

export default function Business({ farmId, layout, cycles, cyclesState, params, setParams, go }: ConsoleScreenProps) {
  const [ref, box] = useBox();
  const view: BusinessView = (VIEWS as readonly string[]).includes(params.v ?? "") ? (params.v as BusinessView) : "plan";
  const real = useBooks(farmId), [realChoice, setRealChoice] = useChoice(farmId), months = useGuideMonths(farmId, cycles);
  const day = stamp(new Date().toISOString()).slice(0, 10), lang = getLang();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => Date.now(), [day, cycles, real.books]);
  const rows = useMemo(() => cropRows(layout, cycles, now), [layout, cycles, now, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  // "zone-a:heater": the kind of machine stands after its zone.
  const machines = useMemo(() => (layout.devices ?? []).map((d) => ({ target: d.key.split(":").at(-1)!, label: d.label })), [layout]);
  const grown = useMemo(() => partsOf(rows), [rows]);

  // Tried on with made-up figures: in memory only, and it says so above every view.
  const [example, setExample] = useState<{ books: Books; choice: Record<string, ForecastChoice> } | null>(null);
  const desk: Desk = example
    ? { books: example.books, choice: example.choice, change: (make) => setExample((e) => e && { ...e, books: make(e.books) }), setChoice: (part, c) => setExample((e) => e && { ...e, choice: { ...e.choice, [part]: { ...e.choice[part], ...c } } }) }
    : { books: real.books, choice: realChoice, change: real.change, setChoice: setRealChoice };
  const blank = isBlank(real.books) && !Object.values(realChoice).some((c) => c.price);

  const list = useMemo(() => forecastRows(rows, cycles, { choice: desk.choice, months, now }), [rows, cycles, desk.choice, months, now]);
  // What is grown now, and what was sold or promised before and is not grown any more.
  const parts = useMemo(() => [...new Set([...grown, ...desk.books.entries.flatMap((e) => (e.kind === "sale" ? [e.part] : [])), ...desk.books.orders.map((o) => o.part)])], [grown, desk.books]);

  const file = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => { ref.current?.scrollTo(0, 0); setSaid(null); }, [view, ref]);
  async function load(f: File) {
    const known = Object.fromEntries(["근경", "잎", ...parts].map((p) => [term(p).toLowerCase(), partKey(p)]));
    const read = await fileText(f).then((t) => parseBooks(t, known)).catch(() => null);
    if (!read) { setSaid({ bad: true, text: L("장부 파일이 아닙니다. 이 화면에서 CSV로 저장한 파일을 고르세요.", "This is not a books file. Choose one saved as CSV from this screen.") }); return; }
    const { added } = mergeBooks(desk.books.entries, read.entries), same = read.entries.length - added;
    desk.change((b) => ({ ...b, entries: mergeBooks(b.entries, read.entries).entries }));
    setSaid({ bad: read.bad.length > 0, text: [
      L(`${added}줄을 더했습니다.`, `${added} ${added === 1 ? "line" : "lines"} added.`), same > 0 && L(`이미 있는 ${same}줄은 넘어갔습니다.`, `${same} already there.`),
      read.bad.length > 0 && L(`읽지 못한 줄: ${read.bad.slice(0, 8).join(", ")}${read.bad.length > 8 ? " 등" : ""}`, `Lines not read: ${read.bad.slice(0, 8).join(", ")}${read.bad.length > 8 ? " and more" : ""}`),
    ].filter(Boolean).join(" ") });
  }

  const names: Record<BusinessView, string> = { plan: L("손익", "Profit"), books: L("장부", "Books"), orders: L("납품", "Orders") };
  const width = box?.w ?? 0;
  const common = { desk, rows, list, parts, cycles, now, width, go };
  return (
    <section className="con-view con-biz" aria-label={L("경영", "Business")}>
      <header className="con-head">
        <h2>{L("경영", "Business")}</h2>
        <p className="con-head-note">{L("적은 금액은 이 기기에만 저장됩니다", "What you enter is kept on this device only")}</p>
        <div className="con-head-tools">
          <div className="con-seg" role="group" aria-label={L("보기", "View")}>
            {VIEWS.map((v) => <button key={v} aria-pressed={view === v} onClick={() => setParams(v === "plan" ? {} : { v })}>{names[v]}</button>)}
          </div>
          {view === "books" && (
            <>
              <input ref={file} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void load(f); }} />
              <button type="button" className="con-btn" onClick={() => file.current?.click()}>{!(width > 0 && width < 480) && <FarmIcon name="file" />}{L("불러오기", "Open file")}</button>
              <SaveList name={() => fileName([L("장부", "books"), example && L("예시", "example")])} text={() => booksCsv(desk.books.entries, term)} disabled={!desk.books.entries.length} short={width > 0 && width < 480} />
            </>
          )}
        </div>
      </header>
      <div className="con-body" ref={ref}>
        {example && (
          <p className="con-stale" role="status"><b>{L("예시 값", "Example")}</b><span>{L("지어낸 금액입니다. 시세가 아니며 저장되지 않습니다.", "These amounts are made up. They are no market prices and are not kept.")}</span><button type="button" className="con-link" onClick={() => setExample(null)}>{L("내 값으로 시작", "Start with mine")}</button></p>
        )}
        {!example && !real.safe && <p className="con-stale" role="alert"><b>{L("저장 안 됨", "Not kept")}</b>{L("이 브라우저가 저장을 막았습니다. 창을 닫으면 사라지니 장부를 CSV로 저장하세요.", "This browser refused to keep it. Save the books as CSV before closing the window.")}</p>}
        {said && <p className={`con-stale ${said.bad ? "" : "is-plain"}`} role="status">{said.text}<button type="button" className="con-link" onClick={() => setSaid(null)}>{L("닫기", "Close")}</button></p>}
        {!example && blank && (
          <div className="con-biz-start">
            {view !== "plan" ? <p>{L("처음이면 예시 값으로 먼저 둘러보세요.", "New here? Look around with example figures first.")}</p> : <p><b>{L("파는 값과 드는 돈을 적으면 손익을 셈합니다.", "Enter what you sell for and what it costs to see what is left.")}</b><span>{L("수확량은 재배 화면의 예상을 그대로 씁니다.", "The harvest comes from the crop screen's own forecast.")}</span></p>}
            {grown.length > 0 && <button type="button" className="con-btn" onClick={() => setExample(exampleBooks(grown, now))}>{L("예시 값으로 보기", "Try it with example figures")}</button>}
          </div>
        )}
        {box && (cyclesState === "loading" && cycles.length === 0 ? <p className="con-empty" role="status">{L("재배 기록을 받는 중입니다.", "Loading crop records.")}</p>
          : view === "books" ? <BooksView key={example ? "ex" : "my"} {...common} />
          : view === "orders" ? <OrdersView key={example ? "ex" : "my"} {...common} />
          : <PlanView key={example ? "ex" : "my"} {...common} months={months} devices={machines} tiers={layout.beds.reduce((n, b) => n + b.tiers.length, 0)} unread={cyclesState === "failed"} />)}
      </div>
    </section>
  );
}
