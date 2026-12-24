import { useState } from "react";
import type { ReactNode } from "react";
import { L } from "../i18n";
import type { Desk } from "./Business";
import { aboutWon, checkOrders, farmDay, priceOf, squeezed } from "./farm-money";
import type { Order, OrderState } from "./farm-money";
import { buyerNames } from "./business-books";
import { EntryForm, OrderForm } from "./business-forms";
import { aboutKg, sayPart } from "./crop-forecast";
import type { ForecastRow } from "./crop-forecast";
import { shortPeriod } from "./crop-rows";
import { OrderNotes, OrderTiers, OrderVerdict } from "./order-answer";
import type { ConsoleGo } from "./types";

const SIDE = 1080, sideWidth = 360;
export const dueText = (days: number) => (days === 0 ? L("오늘", "Today") : days > 0 ? L(`D-${days}`, `In ${days} ${days === 1 ? "day" : "days"}`) : L(`${-days}일 지남`, `${-days} ${days === -1 ? "day" : "days"} late`));

/** What is promised to whom, the earliest first, each against the harvest that is left after the ones before it. */
export function OrdersView({ desk, list, parts, now, width, go }: { desk: Desk; list: ForecastRow[]; parts: string[]; now: number; width: number; go: Pick<ConsoleGo, "bed" | "section"> }) {
  const { books, change, choice } = desk, beside = width >= SIDE, wide = beside ? width - sideWidth : width, today = farmDay(now);
  const [doing, setDoing] = useState<{ id: string; what: "edit" | "done" } | null>(null), [gone, setGone] = useState<Order | null>(null), [said, setSaid] = useState("");
  const states = checkOrders(books.orders, list, now), names = buyerNames(desk), kg = books.orders.reduce((n, o) => n + o.kg, 0);
  const worth = books.orders.reduce((n, o) => n + (o.price ?? 0) * o.kg, 0), open = books.orders.filter((o) => !o.price).length, short = states.filter((s) => s.answer?.verdict === "short").length;
  const put = (o: Order) => { change((b) => ({ ...b, orders: b.orders.some((x) => x.id === o.id) ? b.orders.map((x) => (x.id === o.id ? o : x)) : [...b.orders, o] })); setGone(null); };
  const drop = (o: Order) => { change((b) => ({ ...b, orders: b.orders.filter((x) => x.id !== o.id) })); setDoing(null); setGone(o); };

  /** An order still being typed, set among the others: what it gets, and whom it would leave short. */
  const answer = (o: Order): ReactNode => {
    const others = books.orders.filter((x) => x.id !== o.id), mine = checkOrders([...others, o], list, now).find((s) => s.order.id === o.id)!, hurt = squeezed(others, o, list, now);
    if (!mine.answer) return <p>{L("이 부위는 예상 수확량이 없어 맞출 수 있는지 알 수 없습니다.", "Nothing is expected of this part, so whether it can be met is not known.")}</p>;
    return <><OrderVerdict a={mine.answer} want={o.kg} by={o.by} now={now} />{hurt.map((h) => <p key={h.id} className="con-biz-hurt">{L(`이것을 받으면 ${shortPeriod(h.by, h.by, now)} 납품 ${aboutKg(h.kg)} kg이 모자라게 됩니다.`, `Taking this leaves the ${aboutKg(h.kg)} kg due ${shortPeriod(h.by, h.by, now)} short.`)}</p>)}</>;
  };
  const form = (
    <section className="con-fc-part con-biz-write">
      <h3>{L("납품 약속 넣기", "Add a delivery")}</h3>
      <OrderForm start={null} parts={parts} names={names} now={now} text={L("넣기", "Add")} answer={answer} onSave={(o) => { put(o); setSaid(L("납품 예정에 넣었습니다.", "Added.")); }} />
      <p role="status" className={said ? "con-form-said" : "con-sr"}>{said}</p>
    </section>
  );

  const card = ({ order: o, days, answer: a }: OrderState) => {
    const busy = doing?.id === o.id ? doing.what : null, price = o.price ?? priceOf(o.part, choice[o.part], books.entries, now)?.won ?? null;
    return (
      <li key={o.id} className="con-biz-order">
        <header>
          <h4><b>{sayPart(o.part)} {aboutKg(o.kg)} kg</b>{o.note && <span>{o.note}</span>}</h4>
          <p><span>{shortPeriod(o.by, o.by, now)}</span><em className={`con-tag ${days < 0 ? "is-danger" : days <= 3 ? "is-attention" : "is-info"}`}>{dueText(days)}</em></p>
          <p className="is-worth">{o.price ? L(`받을 돈 ${aboutWon(o.price * o.kg)}`, `${aboutWon(o.price * o.kg)} due to you`) : L("값을 정하지 않음", "No price agreed")}</p>
        </header>
        {busy === "edit" ? <OrderForm start={o} parts={parts} names={names} now={now} text={L("고치기", "Save")} answer={answer} onSave={(x) => { put(x); setDoing(null); }} onCancel={() => setDoing(null)} />
          : busy === "done" ? (
            <>
              <p className="con-fc-note">{L("보낸 무게와 받은 돈을 확인하면 장부에 판매로 적고 여기서 뺍니다. 거둔 단은 수확 기록도 남겨야 예상 수확량에서 빠집니다.", "Check the weight and the amount. It goes into the books as a sale and leaves this list. Record the harvest too, or the forecast goes on counting those tiers.")}</p>
              <EntryForm start={{ id: o.id, kind: "sale", on: today, part: o.part, kg: o.kg, won: price ? Math.round(price * o.kg) : 0, note: o.note }} kinds={false} parts={parts} names={names} now={now} priceAt={() => price} text={L("장부에 적기", "Write it down")}
                onSave={(e) => { change((b) => ({ ...b, orders: b.orders.filter((x) => x.id !== o.id), entries: [...b.entries, e] })); setDoing(null); setGone(null); setSaid(L("장부에 판매로 적었습니다.", "Written down as a sale.")); }} onCancel={() => setDoing(null)} />
            </>
          ) : (
            <>
              <div className="con-fc-answer">
                {a ? <><OrderVerdict a={a} want={o.kg} by={o.by < today ? today : o.by} now={now} /><OrderTiers a={a} wide={wide >= 420} onBed={go.bed} /><OrderNotes a={a} now={now} /></> : <p>{L("이 부위는 예상 수확량이 없어 맞출 수 있는지 알 수 없습니다.", "Nothing is expected of this part, so whether it can be met is not known.")}</p>}
              </div>
              <div className="con-biz-acts">
                <button type="button" className="con-btn is-main" onClick={() => setDoing({ id: o.id, what: "done" })}>{L("납품 끝", "Delivered")}</button>
                <button type="button" className="con-btn" onClick={() => setDoing({ id: o.id, what: "edit" })}>{L("고치기", "Edit")}</button>
                <button type="button" className="con-btn" onClick={() => drop(o)}>{L("지우기", "Delete")}</button>
              </div>
            </>
          )}
      </li>
    );
  };
  return (
    <div className={`con-fc ${beside ? "is-beside" : ""}`} style={beside ? { gridTemplateColumns: `minmax(0, 1fr) ${sideWidth}px` } : undefined}>
      <div className="con-fc-main">
        {states.length > 0 && (
          <section className="con-fc-sum" aria-label={L("약속한 납품", "What is promised")}>
            <dl>
              <div className="is-lead"><dt>{L("약속한 납품", "Promised")}</dt><dd><b>{aboutKg(kg)} kg</b></dd><dd className="is-note">{L(`${states.length}건`, `${states.length} ${states.length === 1 ? "delivery" : "deliveries"}`)}{short > 0 && L(`, 모자람 ${short}건`, `, ${short} short`)}</dd></div>
              <div><dt>{L("다음 납품", "Next")}</dt><dd><b>{dueText(states[0].days)}</b></dd><dd className="is-note">{shortPeriod(states[0].order.by, states[0].order.by, now)}</dd></div>
              {worth > 0 && <div><dt>{L("받을 돈", "Due to you")}</dt><dd><b>{aboutWon(worth)}</b></dd>{open > 0 && <dd className="is-note">{L(`값을 정하지 않은 ${open}건은 뺐습니다`, `${open} without a price left out`)}</dd>}</div>}
            </dl>
          </section>
        )}
        {!beside && states.length === 0 && form}
        <section className="con-fc-part">
          <h3>{L("납품 예정", "Deliveries ahead")}{states.length > 1 && <span>{L("빠른 날부터 차례로 뺀 결과", "The earliest is served first")}</span>}</h3>
          {gone && <p className="con-biz-undo" role="status">{L(`${sayPart(gone.part)} ${aboutKg(gone.kg)} kg 납품을 지웠습니다.`, `${aboutKg(gone.kg)} kg of ${sayPart(gone.part).toLowerCase()} deleted.`)}<button type="button" className="con-link" onClick={() => put(gone)}>{L("되돌리기", "Undo")}</button></p>}
          {states.length === 0 ? <p className="con-fc-note">{L("약속한 납품이 없습니다. 넣어 두면 그날까지 거둘 수 있는 양과 견주고, 사흘 앞부터 첫 화면에서 알립니다.", "None yet. Each one is held against the harvest by its day, and comes up on the first screen three days ahead.")}</p> : <ul className="con-biz-orders">{states.map(card)}</ul>}
        </section>
        {!beside && states.length > 0 && form}
      </div>
      {beside && <aside className="con-fc-side" aria-label={L("납품 약속 넣기", "Add a delivery")}>{form}</aside>}
    </div>
  );
}
