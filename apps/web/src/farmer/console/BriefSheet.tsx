import "./print.css";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { townName } from "../ai-brief";
import { getLang, L, term } from "../i18n";
import { shortStamp, stamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { forecastDays } from "./brief-lines";
import { countText, fitLines, noteOnPaper, periodText, printedLines, readingsNote, rowsWithin, zoneTable } from "./handover-record";
import type { HandoverRow, HandoverSection, HandoverSource } from "./handover-record";
import { capital } from "./log-words";
import { unreadWord } from "./record-state";
import type { ReadState } from "./record-state";
import { READOUT_KEYS } from "./Readouts";

/**
 * The sheets the console prints: the shift record and the weekly report, on one
 * A4 page each, black on white whatever the screen looks like. A sheet hangs
 * from the page itself, beside the console and not inside it, so the frame of
 * the console (its height, its scrolling columns, its colours) never reaches
 * the paper. On screen it is not shown.
 */
export function PrintSheet({ title, farmName, period, note, children }: { title: string; farmName?: string | null; period: string; note: string; children: ReactNode }) {
  useEffect(() => {
    // A saved PDF takes the page's title as its file name.
    let before = "";
    const start = () => { before = document.title; document.title = [title, period.slice(0, 10)].join(" "); };
    const end = () => { if (before) document.title = before; before = ""; };
    window.addEventListener("beforeprint", start);
    window.addEventListener("afterprint", end);
    return () => { window.removeEventListener("beforeprint", start); window.removeEventListener("afterprint", end); };
  }, [title, period]);
  return createPortal(
    <article className="con-print">
      <header>
        <h1>{title}</h1>
        <p>{period}</p>
        {farmName && <strong>{term(farmName)}</strong>}
        <p>{note}</p>
      </header>
      {children}
    </article>,
    document.body,
  );
}

/** What the sheet was made without. Whoever signs under it must not take a list that never came for an empty one. */
export const Missing = ({ note }: { note: string }) => (note ? <p className="con-print-note">{note}</p> : null);

/** Two boxes to sign by hand; nothing is stored of them. */
export function SignBoxes({ names }: { names: [string, string] }) {
  return (
    <div className="con-print-sign">
      {names.map((name) => <div key={name}><b>{name}</b><span>{L("이름", "Name")}</span><span>{L("시각", "Time")}</span><span>{L("서명", "Signature")}</span></div>)}
    </div>
  );
}

/** A box that takes what is left of the page: typed words, or room to write by hand. */
export function NoteBox({ title, text = "" }: { title: string; text?: string }) {
  return <section className="con-print-memo"><b>{title}</b><p>{text}</p></section>;
}

function Rows({ section, shown }: { section: HandoverSection; shown: number }) {
  const rows = section.rows.slice(0, shown), left = section.rows.length - rows.length;
  if (!section.rows.length) return <p>{section.unread || L("없음", "None")}</p>;
  return (
    <ul className={section.id === "manual" ? "is-pairs" : undefined}>
      {rows.map((r) => <li key={r.id}>{section.id === "left" && <i aria-hidden="true" />}<span>{lead(r)}<b>{r.text}</b>{r.example ? L(" (예시)", " (example)") : ""}{r.detail && `, ${r.detail}`}</span><em>{r.state}</em></li>)}
      {left > 0 && <li><span>{L(`외 ${countText(section.id, left)}${section.id === "manual" ? "는" : "은"} 인수인계 화면에 있습니다.`, `${left} more on the handover screen.`)}</span></li>}
      {section.lacks && <li><span>{capital(section.lacks)}</span></li>}
    </ul>
  );
}
const lead = (r: HandoverRow) => [r.at && shortStamp(r.at), r.mark].filter(Boolean).map((t) => `${t} `).join("");

/**
 * What one page holds beside its fixed parts (print.css): lines of text for the
 * lists, and how many letters a line, a part's name and the note's box take.
 */
const PAGE_LINES = 27, WEATHER_LINES = 3.5, LINE_PLACES = 44, NAME_PLACES = 9, NOTE_PLACES = 50, NOTE_LINES = 3, NOTE_MOST = 8;
/** Alerts are the last to be cut, and what is left to do comes next. */
const leastLines = (s: HandoverSection) => (s.id === "alerts" ? 5 : s.id === "left" || s.id === "checks" ? 3 : 1);

/** One shift on one page: how the zones stand, what is open and left, what was done, the weather, a note and two signatures. */
export function ShiftSheet({ source, sections, range, memo, missing, ranges }: { source: HandoverSource | null; sections: HandoverSection[]; range: { from: number; now: number }; memo: string; /** What the record was made without. */ missing: string; /** Whether the farm's ranges have come. */ ranges: ReadState }) {
  const values = source?.snapshot ? zoneTable(source, READOUT_KEYS) : null;
  const weather = source?.weather?.configured && source.weather.available ? source.weather : null;
  const days = source ? forecastDays(weather, source.thresholds) : [];
  const observed = source?.snapshot ? latestObservedAt(source.snapshot.metrics) : null;
  // Rows that run over a line, a long note and more than two zones all take their lines from the lists.
  const sizes = (s: HandoverSection) => s.rows.map((r) => printedLines(`${lead(r)}${r.text}${r.example ? L(" (예시)", " (example)") : ""}, ${r.detail}  ${r.state}`, LINE_PLACES));
  const lacks = (s: HandoverSection) => (s.lacks ? printedLines(s.lacks, LINE_PLACES) : 0);
  const lines = (s: HandoverSection) => (s.id === "manual" ? Math.ceil(s.rows.length / 2) : sizes(s).reduce((n, size) => n + size, lacks(s)));
  const note = noteOnPaper(memo, NOTE_PLACES, NOTE_MOST);
  const names = sections.map((s) => printedLines(s.title, NAME_PLACES) + (s.rows.length ? 1 : 0));
  const taken = (days.length ? WEATHER_LINES : 0) + (missing ? printedLines(missing, NOTE_PLACES) + 0.5 : 0) + Math.max(0, printedLines(note, NOTE_PLACES) - NOTE_LINES) + Math.max(0, (values?.rows.length ?? 0) - 2) * 1.3 + (getLang() === "en" ? 1 : 0);
  const fitted = fitLines(sections.map(lines), PAGE_LINES - taken, names, sections.map(leastLines));
  const shown = sections.map((s, i) => (s.id === "manual" ? fitted[i] * 2 : rowsWithin(sizes(s), fitted[i] - lacks(s))));
  const printed = stamp(new Date(range.now).toISOString()).slice(11);
  return (
    <PrintSheet title={L("교대 인수인계", "Shift handover")} farmName={source?.farmName} period={periodText(range)} note={L(`${printed} 인쇄`, `Printed ${printed}`)}>
      <Missing note={missing} />
      {values && values.columns.length > 0 && (
        <table className="con-print-values">
          <caption>{L("구역 값", "Zone readings")} <small>{readingsNote(source, observed) || L(`${shortStamp(observed)} 기준`, `as of ${shortStamp(observed)}`)}</small></caption>
          <thead><tr><td />{values.columns.map((c) => <th key={c.key} scope="col">{c.label}{c.unit && c.unit !== "pH" ? <small> {c.unit}</small> : null}</th>)}</tr></thead>
          <tbody>
            {values.rows.map((r) => <tr key={r.zone}><th scope="row">{r.zone}</th>{r.cells.map((c, i) => <td key={values.columns[i].key}>{c.text}{c.note && <small> {c.note}</small>}</td>)}</tr>)}
            <tr className="is-range"><th scope="row">{L("재배 기준", "Range")}</th>{ranges === "ready" ? values.columns.map((c) => <td key={c.key}>{c.range || "-"}</td>) : <td colSpan={values.columns.length}>{unreadWord(ranges)}</td>}</tr>
          </tbody>
        </table>
      )}
      {source && !source.snapshot && <p className="con-print-note">{readingsNote(source, null)}</p>}
      <table className="con-print-list">
        <tbody>
          {sections.map((s, i) => <tr key={s.id}><th scope="row">{s.title}{s.rows.length > 0 && <small>{countText(s.id, s.rows.length)}</small>}</th><td><Rows section={s} shown={shown[i]} /></td></tr>)}
          {weather && days.length > 0 && (
            <tr>
              <th scope="row">{L("날씨", "Weather")}<small>{L(`${weather.label}, 바깥 예보`, `${townName(weather.label)}, forecast`)}</small></th>
              <td>
                <ul className="is-days">
                  {days.map((d) => (
                    <li key={d.day}>
                      <b>{d.day}</b>
                      {([[L("최고", "High"), d.high], [L("최저", "Low"), d.low], [L("비", "Rain"), d.rain]] as const).map(([name, cell]) => <span key={name}>{name} {cell.text}{cell.mark && <small> {cell.mark}</small>}</span>)}
                    </li>
                  ))}
                </ul>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <NoteBox title={L("메모", "Note")} text={note} />
      <SignBoxes names={[L("인계자", "Handed over by"), L("인수자", "Received by")]} />
    </PrintSheet>
  );
}
