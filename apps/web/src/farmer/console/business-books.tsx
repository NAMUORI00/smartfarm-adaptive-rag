import { useMemo, useState } from "react";
import type { CropCycle } from "../../farm-spatial";
import { L } from "../i18n";
import type { Desk } from "./Business";
import { aboutWon, buyersOf, byMonth, costName, exactWon, farmDay, priceOf, soldAgainst, spentOn } from "./farm-money";
import type { Entry } from "./farm-money";
import { EntryForm } from "./business-forms";
import { aboutKg, monthText, sayPart } from "./crop-forecast";
import { shortPeriod } from "./crop-rows";
import type { ConsoleGo } from "./types";

const SIDE = 1080, sideWidth = 360;
type Shown = "all" | Entry["kind"];
const kilos = (kg: number) => `${kg.toLocaleString("en-US", { maximumFractionDigits: 3 })} kg`;
/** The names used before, the latest first. */
export const buyerNames = (desk: Desk) => [...new Set([...desk.books.orders.map((o) => o.note), ...[...desk.books.entries].reverse().flatMap((e) => (e.kind === "sale" ? [e.note] : []))].filter(Boolean))].slice(0, 30);

/** What was sold and spent, by month, and the form to write the next line with. */
export function BooksView({ desk, parts, cycles, now, width, go }: { desk: Desk; parts: string[]; cycles: CropCycle[]; now: number; width: number; go: Pick<ConsoleGo, "section"> }) {
  const { books, change, choice } = desk, beside = width >= SIDE, today = farmDay(now), year = today.slice(0, 4), here = today.slice(0, 7);
  const [shown, setShown] = useState<Shown>("all"), [editing, setEditing] = useState<string | null>(null), [gone, setGone] = useState<Entry | null>(null), [added, setAdded] = useState<string | null>(null), [open, setOpen] = useState(6);
  const months = useMemo(() => byMonth(books.entries.filter((e) => shown === "all" || e.kind === shown)), [books.entries, shown]);
  const sum = (from: string) => books.entries.filter((e) => e.on.startsWith(from)).reduce((n, e) => (e.kind === "sale" ? { ...n, sold: n.sold + e.won } : { ...n, spent: n.spent + e.won }), { sold: 0, spent: 0 });
  const month = sum(here), all = sum(year), names = buyerNames(desk), priceAt = (part: string) => priceOf(part, choice[part], books.entries, now)?.won ?? null;
  const against = useMemo(() => soldAgainst(books.entries, cycles.flatMap((c) => c.harvests.map((h) => ({ part: c.harvest_part, at: h.harvested_at, kg: h.weight_kg })))), [books.entries, cycles]);
  const buyers = buyersOf(books.entries, year), spent = spentOn(books.entries, year), most = Math.max(1, ...spent.map((s) => s.won));
  const what = (e: Entry) => (e.kind === "sale" ? `${sayPart(e.part)} ${kilos(e.kg)}` : costName(e.item));
  const put = (e: Entry) => { change((b) => ({ ...b, entries: b.entries.some((x) => x.id === e.id) ? b.entries.map((x) => (x.id === e.id ? e : x)) : [...b.entries, e] })); setGone(null); };

  const form = (
    <section className="con-fc-part con-biz-write">
      <h3>{L("장부에 적기", "Write it down")}</h3>
      <EntryForm start={null} parts={parts} names={names} now={now} priceAt={priceAt} text={L("적기", "Write")} onSave={(e) => { put(e); setAdded(`${what(e)}, ${exactWon(e.won)}`); }} />
      <p role="status" className={added ? "con-form-said" : "con-sr"}>{added && L(`적었습니다: ${added}`, `Written: ${added}`)}</p>
    </section>
  );
  const left = month.sold - month.spent, yearLeft = all.sold - all.spent;
  return (
    <div className={`con-fc ${beside ? "is-beside" : ""}`} style={beside ? { gridTemplateColumns: `minmax(0, 1fr) ${sideWidth}px` } : undefined}>
      <div className="con-fc-main">
        <section className="con-fc-sum" aria-label={L("이번 달과 올해", "This month and this year")}>
          <dl>
            <div className="is-lead"><dt>{L("이번 달에 남은 돈", "Left this month")}</dt><dd className={left < 0 ? "is-loss" : undefined}><b>{aboutWon(left)}</b></dd></div>
            <div><dt>{L("이번 달 판매", "Sold this month")}</dt><dd><b>{aboutWon(month.sold)}</b></dd></div>
            <div><dt>{L("이번 달 지출", "Spent this month")}</dt><dd><b>{aboutWon(month.spent)}</b></dd></div>
            <div><dt>{L(`${year}년에 남은 돈`, `Left in ${year}`)}</dt><dd className={yearLeft < 0 ? "is-loss" : undefined}><b>{aboutWon(yearLeft)}</b></dd><dd className="is-note">{L(`판매 ${aboutWon(all.sold)}, 지출 ${aboutWon(all.spent)}`, `${aboutWon(all.sold)} sold, ${aboutWon(all.spent)} spent`)}</dd></div>
          </dl>
        </section>
        {!beside && form}
        <section className="con-fc-part con-biz-book">
          <h3>{L("적은 것", "Entries")}<span>{L(`${books.entries.length}줄`, `${books.entries.length} ${books.entries.length === 1 ? "line" : "lines"}`)}</span>
            {books.entries.length > 0 && (
              <span className="con-seg" role="group" aria-label={L("거르기", "Filter")}>
                {(["all", "sale", "cost"] as const).map((k) => <button key={k} type="button" aria-pressed={shown === k} onClick={() => { setShown(k); setEditing(null); }}>{k === "all" ? L("모두", "All") : k === "sale" ? L("판매", "Sales") : L("지출", "Costs")}</button>)}
              </span>
            )}
          </h3>
          {gone && <p className="con-biz-undo" role="status">{L(`${what(gone)} 줄을 지웠습니다.`, `${what(gone)} deleted.`)}<button type="button" className="con-link" onClick={() => put(gone)}>{L("되돌리기", "Undo")}</button></p>}
          {!months.length && <p className="con-fc-note">{books.entries.length ? L("여기에 맞는 줄이 없습니다.", "Nothing of this kind.") : L("아직 적은 것이 없습니다. 판매나 지출을 적으면 달마다 모아 보여 줍니다.", "Nothing yet. Sales and costs are gathered here by month.")}</p>}
          {months.slice(0, open).map((m) => (
            <section key={m.month} className="con-biz-month" aria-label={monthText(m.month, now)}>
              <h4>{monthText(m.month, now)}<span>{shown !== "cost" && L(`판매 ${aboutWon(m.sold)}`, `${aboutWon(m.sold)} sold`)}{shown === "all" && ", "}{shown !== "sale" && L(`지출 ${aboutWon(m.spent)}`, `${aboutWon(m.spent)} spent`)}</span></h4>
              <ul>
                {m.entries.map((e) => (
                  <li key={e.id}>
                    {editing === e.id ? (
                      <div className="con-biz-edit">
                        <EntryForm start={e} kinds={false} parts={parts} names={names} now={now} priceAt={priceAt} text={L("고치기", "Save")} onSave={(x) => { put(x); setEditing(null); }} onCancel={() => setEditing(null)} />
                        <button type="button" className="con-link" onClick={() => { change((b) => ({ ...b, entries: b.entries.filter((x) => x.id !== e.id) })); setGone(e); setEditing(null); }}>{L("이 줄 지우기", "Delete this line")}</button>
                      </div>
                    ) : (
                      <button type="button" className="con-biz-line" aria-label={`${shortPeriod(e.on, e.on, now)} ${what(e)} ${exactWon(e.won)}, ${L("고치기", "edit")}`} onClick={() => setEditing(e.id)}>
                        <span>{shortPeriod(e.on, e.on, now)}</span><span><b>{what(e)}</b>{e.note && <small>{e.note}</small>}</span><span className={e.kind === "sale" ? "is-in" : undefined}>{e.kind === "sale" ? "+" : "-"}{exactWon(e.won)}</span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {months.length > open && <button type="button" className="con-btn" onClick={() => setOpen((n) => n + 12)}>{L("지난 달 더 보기", "Show earlier months")}</button>}
        </section>
        {spent.length > 1 && (
          <section className="con-fc-part">
            <h3>{L(`${year}년에 쓴 곳`, `Where ${year} went`)}</h3>
            <ul className="con-biz-shares">{spent.map((s) => <li key={s.item}><span>{costName(s.item)}</span><i aria-hidden="true"><i style={{ width: `${(s.won / most) * 100}%` }} /></i><b>{aboutWon(s.won)}</b><span>{Math.round((s.won / all.spent) * 100)}%</span></li>)}</ul>
          </section>
        )}
        {buyers.length > 0 && (
          <section className="con-fc-part">
            <h3>{L(`${year}년 거래처`, `Buyers in ${year}`)}</h3>
            <table className="con-table con-fc-table con-biz-buyers">
              <caption className="con-sr">{L("거래처마다 판 양과 받은 돈", "Weight and money by buyer")}</caption>
              <thead><tr><th scope="col">{L("거래처", "Buyer")}</th><th scope="col" className="is-num">{L("판 양", "Sold")}</th><th scope="col" className="is-num">{L("1 kg 평균", "Per kg")}</th><th scope="col" className="is-num">{L("받은 돈", "Received")}</th></tr></thead>
              <tbody>{buyers.map((b) => <tr key={`${b.name}/${b.part}`}><th scope="row">{b.name || L("이름 없음", "No name")}<small>{sayPart(b.part)}, {L(`${b.count}번`, `${b.count} ${b.count === 1 ? "time" : "times"}`)}</small></th><td className="is-num">{kilos(b.kg)}</td><td className="is-num">{aboutWon(b.won / b.kg)}</td><td className="is-num"><b>{aboutWon(b.won)}</b></td></tr>)}</tbody>
            </table>
          </section>
        )}
        {against && (
          <section className="con-fc-part">
            <h3>{L("거둔 양과 판 양", "Harvested and sold")}<span>{L(`${monthText(against.since, now)}부터`, `since ${monthText(against.since, now)}`)}</span></h3>
            <ul className="con-biz-pairs">
              {against.parts.map((p) => { const gap = p.harvested - p.sold; return (
                <li key={p.part}><b>{sayPart(p.part)}</b><span>{L(`거둠 ${aboutKg(p.harvested)} kg, 판매 ${aboutKg(p.sold)} kg`, `${aboutKg(p.harvested)} kg harvested, ${aboutKg(p.sold)} kg sold`)}</span>
                  <span className="is-note">{Math.abs(gap) < 0.005 ? L("서로 맞습니다.", "They match.") : gap > 0 ? L(`${aboutKg(gap)} kg은 판매로 적지 않았습니다. 남아 있거나, 버렸거나, 적지 않은 양입니다.`, `${aboutKg(gap)} kg is not down as sold: still here, thrown away, or not written.`) : L(`수확 기록보다 ${aboutKg(-gap)} kg 더 팔았습니다. 수확 기록이 빠졌는지 보세요.`, `${aboutKg(-gap)} kg more was sold than harvested. A harvest record may be missing.`)}</span></li>
              ); })}
            </ul>
            <button type="button" className="con-link" onClick={() => go.section("log", { k: "crop" })}>{L("수확 기록 보기", "See the harvest records")}</button>
          </section>
        )}
      </div>
      {beside && <aside className="con-fc-side" aria-label={L("장부에 적기", "Write it down")}>{form}</aside>}
    </div>
  );
}
