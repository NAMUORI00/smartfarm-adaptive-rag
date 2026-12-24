import { L } from "../i18n";
import { aboutKg, monthText } from "./crop-forecast";
import type { OrderAnswer } from "./crop-forecast";
import { cropText, shortPeriod, spotText } from "./crop-rows";

/** Whether an order can be met, said first and in one word, with the figure it rests on. */
export function OrderVerdict({ a, want, by, now }: { a: OrderAnswer; want: number; by: string; now: number }) {
  const day = shortPeriod(by, by, now);
  return (
    <p className={`con-fc-verdict is-${a.verdict}`}>
      <strong>{verdictWord(a.verdict)}</strong>
      <span>{a.verdict === "enough" ? L(`포기가 가벼워도 ${day}까지 ${aboutKg(a.kg.low)} kg은 나옵니다.`, `Even light plants give ${aboutKg(a.kg.low)} kg by ${day}.`)
        : a.verdict === "tight" ? L(`보통이면 ${aboutKg(a.kg.mid)} kg이지만, 가벼우면 ${aboutKg(want - a.kg.low)} kg 모자랍니다.`, `Usual plants give ${aboutKg(a.kg.mid)} kg, light ones leave you ${aboutKg(want - a.kg.low)} kg short.`)
        : a.ready.length ? L(`${day}까지 보통 ${aboutKg(a.kg.mid)} kg이라 ${aboutKg(a.missing)} kg이 빕니다.`, `Usually ${aboutKg(a.kg.mid)} kg by ${day}, ${aboutKg(a.missing)} kg short.`)
        : L(`${day}까지 거둘 단이 없습니다.`, `No tier is ready by ${day}.`)}
      {a.held > 0 && ` ${L(`먼저 약속한 ${aboutKg(a.held)} kg은 뺐습니다.`, `The ${aboutKg(a.held)} kg promised before is taken off.`)}`}</span>
    </p>
  );
}
export const verdictWord = (v: OrderAnswer["verdict"]) => (v === "enough" ? L("맞출 수 있습니다", "Yes") : v === "tight" ? L("빠듯합니다", "It will be tight") : L("모자랍니다", "Not enough"));

/** The tiers an order would be harvested from, the soonest first. */
export function OrderTiers({ a, wide, onBed }: { a: OrderAnswer; wide: boolean; onBed: (bedId: string, tier: number) => void }) {
  if (!a.use.length) return null;
  return (
    <>
      <h4>{L("거둘 단", "Tiers to harvest")}<span>{L(`보통 ${aboutKg(a.useKg.mid)} kg`, `${aboutKg(a.useKg.mid)} kg if usual`)}</span></h4>
      <ul>{a.use.map((r) => <li key={r.row.id}><button type="button" className="con-crops-spot" data-spot={`order ${r.row.id}`} onClick={() => onBed(r.row.bedId, r.row.tier)}><span><b>{spotText(r.row)}</b>{wide && cropText(r.row)}</span><span>{aboutKg(r.kg!.mid)} kg</span></button></li>)}</ul>
    </>
  );
}

/** What else is worth knowing: a later day that would do, and tiers whose date nobody knows. */
export function OrderNotes({ a, now }: { a: OrderAnswer; now: number }) {
  const later = a.later && (a.later.basis === "guide" ? monthText(a.later.from.slice(0, 7), now) : shortPeriod(a.later.from, a.later.from, now));
  return (
    <>
      {later && <p>{L(`${later}까지 늦추면 지금 심은 것으로 맞출 수 있습니다.`, `Put off to ${later}, what is planted now would cover it.`)}</p>}
      {a.undated > 0 && <p>{L("수확 시기를 모르는 단이 있으니 잎이 찼는지 보고 정하세요.", "Some of these have no date. See whether the leaves are ready first.")}</p>}
    </>
  );
}
