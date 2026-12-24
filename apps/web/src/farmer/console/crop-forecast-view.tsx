import "./forecast.css";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CropCycle } from "../../farm-spatial";
import type { FarmId } from "../../types";
import { AiMark } from "../AiBrief";
import { harvestGuide } from "../assist-api";
import { FarmIcon } from "../FarmIcon";
import { getLang, L, term } from "../i18n";
import { replaying } from "../replaying";
import { kept, isRecord, readBack, visit } from "../storage";
import { useRecordedQuestions } from "./chat-demo";
import {
  aboutKg, addMonths, addRange, canHarvestNow, choiceKey, fillOrder, forecastMonths, forecastQuestion, forecastRows, guidePeriod, guideWeight, GUIDE_WEIGHT, isRepeat, kgRange, monthOf, monthText, partKey, partsOf, plantingPlan, plantWeight, rangeText,
  readChoice, recordedWeight, timingText, usualPlants, weightSamples, weightText, wonRange,
} from "./crop-forecast";
import type { ForecastChoice, ForecastMonth, ForecastRow, GuideMonths, Range, WeightBasis } from "./crop-forecast";
import { cropText, shortPeriod, spotText } from "./crop-rows";
import type { CropRow } from "./crop-rows";
import { HarvestWord, placesText } from "./crop-summary";
import type { CropGo } from "./crop-summary";
import { labelWidth } from "./plan-geometry";
import { ticks } from "./readings";
import { seasonWork } from "./season-work";
import type { ConsoleGo } from "./types";

/**
 * What the crops will give: how much and when, tier by tier and month by
 * month, whether an order can be met with it, and the work of the season that
 * moves it. Every figure is a range with what it rests on beside it
 * (crop-forecast.ts); the advisor explains them on request and never makes
 * them.
 */
const SIDE = 1080, TABLE = 720;
const sideWidth = 348;

/** What the farmer set for this farm, kept on this device. */
function useChoice(farmId: string) {
  const key = choiceKey(farmId);
  const [held, setHeld] = useState(() => ({ key, of: readChoice(kept.get(key)) }));
  const of = held.key === key ? held.of : readChoice(kept.get(key));
  const set = (part: string, change: ForecastChoice) => {
    const next = { ...of, [part]: { ...of[part], ...change } };
    kept.set(key, JSON.stringify(next));
    setHeld({ key, of: next });
  };
  return [of, set] as const;
}

const guides = new Map<string, Promise<GuideMonths | null>>();
/** The months the growing guides give for each part, asked for once: by a crop without a date where there is one, else by any of its part. */
function useGuideMonths(farmId: FarmId, cycles: readonly CropCycle[]): Record<string, GuideMonths | null> {
  const [months, setMonths] = useState<Record<string, GuideMonths | null>>({});
  const asks = useMemo(() => {
    const by = new Map<string, CropCycle>();
    for (const c of cycles) {
      const part = partKey(c.harvest_part), had = by.get(part);
      if (c.status !== "growing" || isRepeat(part)) continue;
      if (!had || (had.planned_harvest_from && !c.planned_harvest_from)) by.set(part, c);
    }
    return [...by].map(([part, c]) => ({ part, id: c.id }));
  }, [cycles]);
  const wanted = asks.map((a) => `${a.part}:${a.id}`).join("|");
  useEffect(() => {
    let live = true;
    for (const { part, id } of asks) {
      const key = `${farmId}:${id}`;
      // One that failed is asked for again the next time the screen opens.
      const ask = guides.get(key) ?? harvestGuide(farmId, id).then(guidePeriod).catch(() => { guides.delete(key); return null; });
      guides.set(key, ask);
      void ask.then((m) => { if (live) setMonths((was) => ({ ...was, [part]: m })); });
    }
    return () => { live = false; };
  }, [farmId, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  return months;
}

export function ForecastView({ farmId, rows, cycles, tiers, width, now, params, setParams, go, console: to }: {
  farmId: FarmId; rows: CropRow[]; cycles: CropCycle[]; /** Every tier of the farm, planted or not. */ tiers: number; width: number; now: number;
  params: Record<string, string>; setParams: (next: Record<string, string>) => void; go: CropGo; console: Pick<ConsoleGo, "ask" | "library">;
}) {
  const parts = partsOf(rows), part = parts.includes(params.p ?? "") ? params.p! : parts[0];
  const [choice, setChoice] = useChoice(farmId);
  const months = useGuideMonths(farmId, cycles);
  const [hot, setHot] = useState<string | null>(null);
  const list = useMemo(() => forecastRows(rows.filter((r) => partKey(r.part) === part), cycles, { choice, months, now }), [rows, cycles, part, choice, months, now]);
  const set = choice[part] ?? {}, price = set.price ?? 0;
  const total = addRange(list.map((r) => r.kg)), known = list.filter((r) => r.kg), dated = known.filter((r) => r.month);
  const ready = known.filter((r) => canHarvestNow(r, now)), next = dated.find((r) => !canHarvestNow(r, now));
  const samples = useMemo(() => weightSamples(cycles), [cycles]);
  const crop = { name: list[0]?.row.name ?? "", part };
  const weight = plantWeight(samples, crop, set), kinds = new Set(list.map((r) => r.weight?.basis === "records" ? `${r.weight.scope}:${r.weight.scope === "cultivar" ? r.row.name : ""}` : r.weight?.basis));
  const crops = [...new Set(cycles.filter((c) => c.status === "growing").map((c) => c.crop))];
  const beside = width >= SIDE, main = beside ? width - sideWidth : width, once = isRepeat(part);

  const basisText = kinds.size > 1 ? L("품종마다 이 농장의 수확 기록", "Each cultivar's own harvests on this farm") : weightText(weight, part);
  const settings = <Basis key={part} part={part} choice={set} onChoice={(c) => setChoice(part, c)} records={recordedWeight(samples, crop)?.count ?? 0} guide={!!guideWeight(part)} basis={weight?.basis ?? null} text={basisText} onSource={() => to.library(GUIDE_WEIGHT.document, GUIDE_WEIGHT.quote)} />;
  const order = <Order farmId={farmId} rows={list} part={part} width={beside ? sideWidth : width} now={now} go={go} plan={(kg) => plantingPlan(kg, weight, { perTier: usualPlants(cycles, part), free: tiers - rows.length, months: months[part] ?? null, now })} />;
  const season = <Season crops={crops} parts={parts} now={now} onSource={to.library} />;

  return (
    <div className={`con-fc ${beside ? "is-beside" : ""}`} style={beside ? { gridTemplateColumns: `minmax(0, 1fr) ${sideWidth}px` } : undefined}>
      <div className="con-fc-main">
        <section className="con-fc-sum" aria-label={L("예상 수확량", "Expected harvest")}>
          {parts.length > 1 && (
            <div className="con-seg" role="group" aria-label={L("수확 부위", "Harvested part")}>
              {parts.map((p) => <button key={p} aria-pressed={p === part} data-spot={`part ${p}`} onClick={() => { const { p: _p, ...rest } = params; setParams(p === parts[0] ? rest : { ...rest, p }); }}>{sayPart(p)}</button>)}
            </div>
          )}
          <dl>
            <div className="is-lead">
              <dt>{once ? L("한 번 딸 때 예상", "Expected at one cut") : L("지금 심은 것에서 예상", "Expected from what is planted")}</dt>
              <dd>{known.length ? <><b>{rangeText(total)}</b> kg</> : L("셈할 값 없음", "No figure yet")}</dd>
              {known.length > 0 && total.low !== total.high && <dd className="is-note">{L(`보통이면 ${aboutKg(total.mid)} kg`, `${aboutKg(total.mid)} kg if usual`)}</dd>}
            </div>
            {!once && (
              <div>
                <dt>{L("지금 거둘 수 있는 양", "Ready now")}</dt>
                <dd>{ready.length ? <><b>{rangeText(addRange(ready.map((r) => r.kg)))}</b> kg</> : L("없음", "None")}</dd>
                {ready.length > 0 && <dd className="is-note">{placesText(ready.length)}</dd>}
              </div>
            )}
            {next && (
              <div>
                <dt>{L("그다음 수확", "Next harvest")}</dt>
                <dd><b>{monthText(next.month!, now)}</b></dd>
                <dd className="is-note">{spotText(next.row)}</dd>
              </div>
            )}
            {price > 0 && known.length > 0 && (
              <div>
                <dt>{L("예상 금액", "Expected value")}</dt>
                <dd><b>{wonRange(total, price)}</b></dd>
                <dd className="is-note">{L(`kg당 ${price.toLocaleString("en-US")}원`, `at ₩${price.toLocaleString("en-US")} a kg`)}</dd>
              </div>
            )}
          </dl>
          {/* What the figures rest on stands right under them; where to change it is one press away. */}
          <p className="con-fc-from">{L("근거", "Based on")} <b>{basisText}</b><button type="button" className="con-link" data-spot="basis" onClick={() => { const at = document.getElementById("fc-basis"); at?.scrollIntoView({ block: "start" }); at?.focus({ preventScroll: true }); }}>{L("바꾸기", "Change")}</button></p>
        </section>
        {!beside && order}
        {dated.length > 0 && (
          <section className="con-fc-part">
            <h3>{L("월별 예상", "Month by month")}</h3>
            <Months months={forecastMonths(list, now)} width={main - (width < 600 ? 32 : 40)} now={now} hot={hot} onHot={setHot} />
          </section>
        )}
        <section className="con-fc-part">
          <h3>{L("단별 예상", "Tier by tier")}<span>{placesText(list.length)}</span></h3>
          <Tiers rows={list} width={main} now={now} price={price} hot={hot} onHot={setHot} go={go} />
          {/* What the sums take for granted, once, under the figures they concern. */}
          <p className="con-fc-note">{once
            ? L("지금 남은 포기를 한 번씩 딴 무게입니다.", "The weight of one cut from every plant that is left.")
            : L("지금 남은 포기를 모두 거둔다고 보고 셈했습니다. 죽거나 솎은 포기를 기록하면 그만큼 빠집니다.", "This takes it that every plant now left is harvested. Plants that die or are thinned come off once they are recorded.")}</p>
        </section>
        {settings}
      </div>
      <aside className="con-fc-side" aria-label={L("납품과 할 일", "Orders and work")}>
        {beside && order}
        {weight && known.length > 0 && <Explain key={part} question={forecastQuestion(part, crops[0] ?? L("고추냉이", "wasabi"), known, weight)} onAsk={(q) => to.ask(q)} />}
        {season}
      </aside>
    </div>
  );
}

const sayPart = (part: string) => { const t = term(part); return t.charAt(0).toUpperCase() + t.slice(1); };

/* ------------------------------------------------------------- months */
/** One bar a month: solid up to what light plants give, pale up to what heavy ones give, and a line at the usual. */
function Months({ months, width, now, hot, onHot }: { months: ForecastMonth[]; width: number; now: number; hot: string | null; onHot: (month: string | null) => void }) {
  const H = 156, TOP = 24, FOOT = 40, LEFT = 34, plotH = H - TOP;
  const most = Math.max(...months.map((m) => m.kg.high), 0.001), marks = ticks(0, most * 1.05, 3), top = Math.max(most * 1.05, marks.at(-1) ?? 0);
  const w = Math.max(240, width), band = (w - LEFT) / months.length, bar = Math.round(Math.max(8, Math.min(40, band * 0.56)));
  const y = (kg: number) => Math.round(TOP + plotH * (1 - kg / top));
  const english = getLang() === "en", names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const nameOf = (i: number) => (english ? names[Number(months[i].month.slice(5)) - 1] : `${Number(months[i].month.slice(5))}월`);
  const centre = (i: number) => LEFT + band * i + band / 2;
  // Names under the axis where there is room: the months with a harvest first, then each January, then the rest at even steps.
  const named = new Set<number>();
  const january = (i: number) => months[i].month.endsWith("-01"), step = Math.max(1, Math.ceil(38 / band)), all = months.map((_, i) => i);
  for (const i of [...all.filter((i) => months[i].tiers), ...all.filter(january), ...all.filter((i) => i % step === 0)]) {
    if ([...named].every((j) => Math.abs(centre(i) - centre(j)) >= (labelWidth(nameOf(i), 13) + labelWidth(nameOf(j), 13)) / 2 + 5)) named.add(i);
  }
  const years = all.filter((i) => january(i) || (i === 0 && !months.slice(1).some((m, j) => m.month.endsWith("-01") && centre(j + 1) - centre(0) < 38)));
  // The range over its bar; the usual amount alone where a neighbour's label or bar is in the way.
  const labels = new Map<number, { text: string; x: number }>(), taken: { x0: number; x1: number; y0: number; y1: number }[] = all.filter((i) => months[i].tiers).map((i) => ({ x0: centre(i) - bar / 2, x1: centre(i) + bar / 2, y0: y(months[i].kg.high), y1: H }));
  for (const i of all.filter((i) => months[i].tiers).sort((a, b) => months[b].kg.high - months[a].kg.high)) {
    for (const text of [rangeText(months[i].kg), L(`약 ${aboutKg(months[i].kg.mid)}`, `~${aboutKg(months[i].kg.mid)}`)]) {
      const half = labelWidth(text, 13) * 0.53 + 2, x = Math.min(w - half, Math.max(LEFT + half, centre(i))), y1 = y(months[i].kg.high) - 4, box = { x0: x - half - 3, x1: x + half + 3, y0: y1 - 14, y1 };
      if (taken.some((t) => t.x0 < box.x1 && box.x0 < t.x1 && t.y0 < box.y1 && box.y0 < t.y1)) continue;
      taken.push(box); labels.set(i, { text, x }); break;
    }
  }
  const said = months.filter((m) => m.tiers > 0).map((m) => `${monthText(m.month, now)} ${kgRange(m.kg)}`).join(", ");
  return (
    <div className="con-fc-months">
      <svg width={w} height={H + FOOT} role="img" aria-label={L(`월별 예상 수확량. ${said}`, `Expected harvest by month. ${said}`)} focusable="false" onPointerLeave={() => onHot(null)}>
        {marks.map((v) => <g key={v}><line x1={LEFT} x2={w} y1={y(v) + 0.5} y2={y(v) + 0.5} className={v === 0 ? "con-fc-base" : "con-fc-grid"} />{v > 0 && <text x={LEFT - 6} y={y(v) + 5} textAnchor="end">{v}</text>}</g>)}
        <text x={LEFT - 6} y={12} textAnchor="end">kg</text>
        {months.map((m, i) => {
          const x = LEFT + band * i, mid = centre(i), left = Math.round(mid - bar / 2), label = labels.get(i);
          return (
            <g key={m.month} className={hot === m.month ? "is-hot" : undefined}>
              {m.tiers > 0 && (
                <>
                  <rect x={left} y={y(m.kg.high)} width={bar} height={Math.max(1, y(m.kg.low) - y(m.kg.high))} className="con-fc-may" />
                  <rect x={left} y={y(m.kg.low)} width={bar} height={Math.max(1, y(0) - y(m.kg.low))} className="con-fc-sure" />
                  {m.kg.low !== m.kg.high && <line x1={left - 3} x2={left + bar + 3} y1={y(m.kg.mid) + 0.5} y2={y(m.kg.mid) + 0.5} className="con-fc-usual" />}
                  {label && <text x={label.x} y={y(m.kg.high) - 7} textAnchor="middle" className="con-fc-value">{label.text}</text>}
                </>
              )}
              {i > 0 && january(i) && <line x1={Math.round(x) + 0.5} x2={Math.round(x) + 0.5} y1={H + 22} y2={H + FOOT - 3} className="con-fc-base" />}
              {named.has(i) && <text x={Math.min(mid, w - labelWidth(nameOf(i), 13) * 0.53 - 1)} y={H + 17} textAnchor="middle" className={m.tiers ? "is-on" : undefined}>{nameOf(i)}</text>}
              {years.includes(i) && <text x={i ? Math.round(x) + 6 : mid} y={H + 34} textAnchor={i ? "start" : "middle"} className="is-year">{m.month.slice(0, 4)}</text>}
              {m.tiers > 0 && <rect x={x} y={0} width={band} height={H + FOOT} className="con-fc-hit" onPointerEnter={() => onHot(m.month)} />}
            </g>
          );
        })}
      </svg>
      {months.some((m) => m.kg.low !== m.kg.high) && (
        <p className="con-crops-key">
          <span><i className="is-sure" aria-hidden="true" />{L("포기가 가벼울 때", "If plants are light")}</span>
          <span><i className="is-usual" aria-hidden="true" />{L("보통", "Usual")}</span>
          <span><i className="is-may" aria-hidden="true" />{L("포기가 무거울 때", "If plants are heavy")}</span>
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- tiers */
/** When a tier is harvested: days where they are registered, months where only a guide speaks. */
function When({ r, now }: { r: ForecastRow; now: number }) {
  if (!r.when) return <><b>{L("시기 모름", "Not known")}</b><small>{isRepeat(r.row.part) ? L("두 번 거두면 간격으로 셈합니다", "Reckoned once it has been cut twice") : L("수확 예정일을 등록하면 셈합니다", "Reckoned once a date is registered")}</small></>;
  const { from, to, basis } = r.when, year = monthOf(now).slice(0, 4), month = (d: string) => (d.slice(0, 4) === year ? "" : `${d.slice(0, 4)}.`) + d.slice(5, 7);
  const text = basis === "guide" ? L(`${from.slice(0, 7).replace("-", ".")}~${from.slice(0, 4) === to.slice(0, 4) ? to.slice(5, 7) : to.slice(0, 7).replace("-", ".")}`, `${monthText(from.slice(0, 7), now)} to ${monthText(to.slice(0, 7), now)}`)
    : basis === "interval" ? L(`${shortPeriod(from, to, now)}쯤`, `about ${shortPeriod(from, to, now)}`) : shortPeriod(from, to, now) || month(from);
  return <><b>{text}{basis === "dates" && r.row.harvest.phase !== "before" && <HarvestWord state={r.row.harvest} brief />}</b><small>{timingText(r.when)}</small></>;
}

/** The range of one tier on the scale of the widest: the same two greens as the months. */
function Bar({ kg, most, width }: { kg: Range; most: number; width: number }) {
  const x = (v: number) => Math.round((v / most) * width);
  return (
    <svg className="con-fc-bar" width={width} height={16} aria-hidden="true" focusable="false">
      <rect x={0} y={4} width={Math.max(2, x(kg.high))} height={8} className="con-fc-may" />
      <rect x={0} y={4} width={Math.max(2, x(kg.low))} height={8} className="con-fc-sure" />
      {kg.low !== kg.high && <line x1={x(kg.mid) + 0.5} x2={x(kg.mid) + 0.5} y1={1} y2={15} className="con-fc-usual" />}
    </svg>
  );
}

function Tiers({ rows, width, now, price, hot, onHot, go }: { rows: ForecastRow[]; width: number; now: number; price: number; hot: string | null; onHot: (month: string | null) => void; go: CropGo }) {
  const most = Math.max(...rows.map((r) => r.kg?.high ?? 0), 0.001);
  const record = (r: ForecastRow) => canHarvestNow(r, now) && <button className="con-btn" data-spot={`record ${r.row.id}`} onClick={(e) => { e.stopPropagation(); go.harvest(r.row.bedId, r.row.tier); }} aria-label={L(`${spotText(r.row)} 수확 기록`, `Record harvest, ${spotText(r.row)}`)}>{L("수확 기록", "Record harvest")}</button>;
  const amount = (r: ForecastRow) => (r.kg ? <b>{kgRange(r.kg)}</b> : <span className="con-crops-plain">{L("한 번 거두어 적으면 셈합니다", "Reckoned once one harvest is recorded")}</span>);
  if (width < TABLE) return (
    <ul className="con-fc-cards">
      {rows.map((r) => (
        <li key={r.row.id}>
          <button data-spot={r.row.id} onClick={() => go.bed(r.row.bedId, r.row.tier)}>
            <span><b>{spotText(r.row)}</b><span>{cropText(r.row)}</span></span>
            <span className="con-fc-kg">{amount(r)}</span>
            {r.kg && <Bar kg={r.kg} most={most} width={width - 32} />}
          </button>
          <div><span className="con-fc-when"><When r={r} now={now} /></span>{price > 0 && r.kg && !canHarvestNow(r, now) && <span className="con-fc-won">{wonRange(r.kg, price)}</span>}{record(r)}</div>
        </li>
      ))}
    </ul>
  );
  const bar = Math.max(80, Math.min(240, width - 700));
  return (
    <table className="con-table con-fc-table">
      <caption className="con-sr">{L("단마다 언제 얼마나 거둘지", "When and how much each tier will give")}</caption>
      <thead><tr><th scope="col">{L("단", "Tier")}</th><th scope="col">{L("수확 시기", "When")}</th><th scope="col">{L("예상 수확량", "Expected harvest")}</th>{price > 0 && <th scope="col" className="is-num">{L("예상 금액", "Expected value")}</th>}<th scope="col"><span className="con-sr">{L("기록", "Record")}</span></th></tr></thead>
      <tbody onPointerLeave={() => onHot(null)}>
        {rows.map((r) => (
          <tr key={r.row.id} className={`is-link ${hot !== null && hot === r.month ? "is-hot" : ""}`} onPointerEnter={() => onHot(r.kg ? r.month : null)} onClick={() => go.bed(r.row.bedId, r.row.tier)}>
            <th scope="row"><button data-spot={r.row.id} onClick={(e) => { e.stopPropagation(); go.bed(r.row.bedId, r.row.tier); }}><b>{spotText(r.row)}</b><span>{cropText(r.row)}</span></button></th>
            <td className="con-fc-when"><When r={r} now={now} /></td>
            <td><span className="con-fc-amount">{r.kg && <Bar kg={r.kg} most={most} width={bar} />}{amount(r)}</span></td>
            {price > 0 && <td className="is-num">{r.kg && wonRange(r.kg, price)}</td>}
            <td className="con-fc-act">{record(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------------- figures */
/** What the sums rest on, and where the farmer puts in what they know better. */
function Basis({ part, choice, onChoice, records, guide, basis, text, onSource }: { part: string; choice: ForecastChoice; onChoice: (c: ForecastChoice) => void; records: number; guide: boolean; basis: WeightBasis | null; text: string; onSource: () => void }) {
  const own = choice.basis === "own", shown: WeightBasis | null = own ? "own" : basis;
  const options: { id: WeightBasis; name: string; off: boolean }[] = [
    { id: "records", name: L("이 농장 기록", "This farm"), off: !records },
    { id: "guide", name: L("재배 자료", "Growing guide"), off: !guide },
    { id: "own", name: L("직접 적기", "Your own"), off: false },
  ];
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="con-fc-part con-fc-basis" id="fc-basis" tabIndex={-1}>
      <h3>{L("셈에 쓴 값", "What the sums rest on")}</h3>
      <div>
        <div className="con-fc-choose">
          <span id="fc-weight">{L("포기당 무게", "Weight of one plant")}</span>
          <div className="con-seg" role="group" aria-labelledby="fc-weight">
            {options.map((o) => <button key={o.id} aria-pressed={shown === o.id} disabled={o.off} data-spot={`basis ${o.id}`} onClick={() => { onChoice({ basis: o.id }); if (o.id === "own") requestAnimationFrame(() => input.current?.focus()); }}>{o.name}</button>)}
          </div>
          {own && <NumberField ref={input} label={L("한 포기", "One plant")} unit="g" value={choice.grams} most={5000} onValue={(grams) => onChoice({ grams })} />}
          <p>{own && !choice.grams ? L("한 포기 무게를 적으면 이 값으로 셈합니다.", "Enter the weight of one plant to use it.") : text}</p>
          {records < 2 && <p>{L(`${sayPart(part)} 수확을 두 번 적으면 이 농장 값으로 바뀝니다.`, "After two harvests on record the farm's own figure takes over.")}</p>}
          {!guide && <p>{L(`재배 자료에는 ${sayPart(part)} 한 포기의 무게가 없습니다.`, `The growing guides give no weight for one plant's ${term(part)}.`)}</p>}
          {shown === "guide" && <button type="button" className="con-link" data-spot="grades" onClick={onSource}>{L("자료에서 보기", "See the guide")}</button>}
        </div>
        <div className="con-fc-choose">
          <NumberField label={L("kg당 값", "Price of 1 kg")} unit={L("원", "₩")} value={choice.price} most={100_000_000} onValue={(price) => onChoice({ price })} />
          <p>{L("파는 값을 적으면 예상 금액도 보여 줍니다. 이 기기에만 저장됩니다.", "Enter your selling price to see the expected value. It is kept on this device only.")}</p>
        </div>
      </div>
    </section>
  );
}

/** A number the farmer may leave empty. It counts as soon as it reads as one. */
function NumberField({ label, unit, value, most, onValue, ref }: { label: string; unit: string; value: number | undefined; most: number; onValue: (v: number | undefined) => void; ref?: React.Ref<HTMLInputElement> }) {
  const [text, setText] = useState(value ? String(value) : ""), id = useId();
  const n = Number(text.replace(/,/g, "")), bad = text !== "" && !(n > 0 && n <= most);
  return (
    <label className="con-form-field" htmlFor={id}>
      <span>{label}</span>
      <span className="con-form-unit"><input ref={ref} id={id} inputMode="decimal" autoComplete="off" value={text} aria-invalid={bad || undefined} onChange={(e) => { const t = e.target.value, v = Number(t.replace(/,/g, "")); setText(t); if (t.trim() === "") onValue(undefined); else if (v > 0 && v <= most) onValue(v); }} /><i>{unit}</i></span>
      {bad && <small className="is-bad">{L("0보다 큰 숫자로 적으세요.", "Enter a number above 0.")}</small>}
    </label>
  );
}

/* --------------------------------------------------------------- order */
type Asked = { kg: string; by: string };
const isAsked = (v: unknown): v is Asked => isRecord(v) && typeof v.kg === "string" && typeof v.by === "string";

/** "Can I take this order?": a weight and a day, answered with the tiers to harvest, or with what is missing and what planting it would take. */
function Order({ farmId, rows, part, width, now, go, plan }: { farmId: string; rows: ForecastRow[]; part: string; width: number; now: number; go: CropGo; plan: (kg: number) => ReturnType<typeof plantingPlan> }) {
  const key = `farmer.order.${farmId}`, today = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10), id = useId();
  const [asked, setAsked] = useState<Asked>(() => readBack(visit.get(key), isAsked) ?? { kg: "", by: addMonths(today, 1) });
  const set = (change: Partial<Asked>) => setAsked((was) => { const next = { ...was, ...change }; visit.set(key, JSON.stringify(next)); return next; });
  const want = Number(asked.kg.replace(/,/g, "")), ok = want > 0 && want <= 100_000 && /^\d{4}-\d{2}-\d{2}$/.test(asked.by) && asked.by >= today;
  const a = ok ? fillOrder(rows, want, asked.by) : null, planned = a && a.missing > 0 ? plan(a.missing) : null;
  const known = rows.some((r) => r.kg);
  const day = shortPeriod(asked.by, asked.by, now);
  const months = (d: string) => monthText(d.slice(0, 7), now);
  return (
    <section className="con-fc-part con-fc-order" aria-labelledby={`${id}-t`}>
      <h3 id={`${id}-t`}>{L("납품 맞추기", "Can I take this order?")}</h3>
      <div className="con-fc-ask">
        <label className="con-form-field" htmlFor={`${id}-kg`}>
          <span>{L(`필요한 ${sayPart(part)}`, `${sayPart(part)} wanted`)}</span>
          <span className="con-form-unit"><input id={`${id}-kg`} inputMode="decimal" autoComplete="off" placeholder="3" value={asked.kg} aria-invalid={(asked.kg !== "" && !(want > 0 && want <= 100_000)) || undefined} onChange={(e) => set({ kg: e.target.value })} /><i>kg</i></span>
        </label>
        <label className="con-form-field" htmlFor={`${id}-by`}>
          <span>{L("내는 날", "Due")}</span>
          <input id={`${id}-by`} type="date" min={today} value={asked.by} onChange={(e) => set({ by: e.target.value })} />
        </label>
      </div>
      <div role="status" className="con-fc-answer">
        {!known ? <p>{L("셈할 값이 없어 답할 수 없습니다. 수확을 한 번 적으면 셈합니다.", "There is no figure to answer with. One harvest on record is enough.")}</p>
          : !a ? <p>{asked.by && asked.by < today ? L("내는 날은 오늘이나 그 뒤로 고르세요.", "Choose today or a later day.") : L("필요한 양과 내는 날을 적으면 어느 단을 거두면 되는지 알려 줍니다.", "Enter a weight and a day to see which tiers to harvest.")}</p>
          : (
            <>
              <p className={`con-fc-verdict is-${a.verdict}`}>
                <strong>{a.verdict === "enough" ? L("맞출 수 있습니다", "Yes") : a.verdict === "tight" ? L("빠듯합니다", "It will be tight") : L("모자랍니다", "Not enough")}</strong>
                <span>{a.verdict === "enough" ? L(`포기가 가벼워도 ${day}까지 ${aboutKg(a.kg.low)} kg은 나옵니다.`, `Even light plants give ${aboutKg(a.kg.low)} kg by ${day}.`)
                  : a.verdict === "tight" ? L(`보통이면 ${aboutKg(a.kg.mid)} kg이지만, 가벼우면 ${aboutKg(want - a.kg.low)} kg 모자랍니다.`, `Usual plants give ${aboutKg(a.kg.mid)} kg, light ones leave you ${aboutKg(want - a.kg.low)} kg short.`)
                  : a.ready.length ? L(`${day}까지 보통 ${aboutKg(a.kg.mid)} kg이라 ${aboutKg(a.missing)} kg이 빕니다.`, `Usually ${aboutKg(a.kg.mid)} kg by ${day}, ${aboutKg(a.missing)} kg short.`)
                  : L(`${day}까지 거둘 단이 없습니다.`, `No tier is ready by ${day}.`)}</span>
              </p>
              {a.use.length > 0 && (
                <>
                  <h4>{L("거둘 단", "Tiers to harvest")}<span>{L(`보통 ${aboutKg(a.useKg.mid)} kg`, `${aboutKg(a.useKg.mid)} kg if usual`)}</span></h4>
                  <ul>{a.use.map((r) => <li key={r.row.id}><button className="con-crops-spot" data-spot={`order ${r.row.id}`} onClick={() => go.bed(r.row.bedId, r.row.tier)}><span><b>{spotText(r.row)}</b>{width >= 320 && cropText(r.row)}</span><span>{aboutKg(r.kg!.mid)} kg</span></button></li>)}</ul>
                </>
              )}
              {a.later && <p>{L(`${a.later.basis === "guide" ? `${months(a.later.from)}` : shortPeriod(a.later.from, a.later.from, now)}까지 늦추면 지금 심은 것으로 맞출 수 있습니다.`, `Put off to ${a.later.basis === "guide" ? months(a.later.from) : shortPeriod(a.later.from, a.later.from, now)}, what is planted now would cover it.`)}</p>}
              {a.undated > 0 && <p>{L("수확 시기를 모르는 단이 있으니 잎이 찼는지 보고 정하세요.", "Some of these have no date. See whether the leaves are ready first.")}</p>}
              {planned && (
                <>
                  <h4>{L("모자란 만큼 새로 심으려면", "To plant what is missing")}</h4>
                  <p>{L(`${planned.plants.toLocaleString("en-US")}포기, ${planned.tiers}단이 듭니다. 빈 단은 ${planned.free}곳입니다.`, `${planned.plants.toLocaleString("en-US")} plants on ${planned.tiers} ${planned.tiers === 1 ? "tier" : "tiers"}. ${planned.free} are empty.`)}
                    {planned.from && planned.to && ` ${L(`오늘 심으면 재배 자료 기준으로 ${months(planned.from)}~${months(planned.to)}에 거둡니다.`, `Planted today, the guide puts the harvest between ${months(planned.from)} and ${months(planned.to)}.`)}`}</p>
                </>
              )}
            </>
          )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- advisor */
/** The figures are the farm's; the advisor says what they mean and what moves them. A replayed farm holds the answers to a few questions only, and says so. */
function Explain({ question, onAsk }: { question: string; onAsk: (question: string) => void }) {
  const recorded = useRecordedQuestions();
  const mute = replaying() && !!recorded && !recorded.some((r) => r.question === question && r.lang === getLang());
  return (
    <section className="con-fc-part con-fc-explain">
      <h3><AiMark />{L("이 예상 풀이 듣기", "Have this explained")}</h3>
      <p>{L("위의 숫자를 그대로 넘겨, 무엇이 수확량을 늘리고 줄이는지 재배 자료에서 찾아 설명합니다.", "The figures above go with the question. The advisor looks in the growing guides for what raises and lowers the harvest.")}</p>
      <button type="button" className="con-btn" data-spot="explain" disabled={mute} onClick={() => onAsk(question)}><FarmIcon name="advisor" />{L("AI에게 묻기", "Ask AI")}</button>
      {mute && <p>{L("공개 데모에는 이 질문의 답이 녹화되어 있지 않습니다. 농장에 연결하면 답합니다.", "The public demo holds no recorded answer to this. Connected to a farm, it answers.")}</p>}
    </section>
  );
}

/* -------------------------------------------------------------- season */
function Season({ crops, parts, now, onSource }: { crops: string[]; parts: string[]; now: number; onSource: (document: string, quote: string) => void }) {
  const { now: here, next } = seasonWork(crops, parts, now);
  if (!here.length && !next) return null;
  const month = Number(monthOf(now).slice(5)), names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return (
    <section className="con-fc-part con-fc-season">
      <h3>{L(`${month}월에 할 일`, `Work for ${names[month - 1]}`)}</h3>
      <ul>
        {here.map((w) => (
          <li key={w.id}><b>{w.title()}</b><span>{w.why()}</span><button type="button" className="con-link" data-spot={`season ${w.id}`} onClick={() => onSource(w.source.document, w.source.quote)}>{L(`재배 자료 ${w.source.page}쪽`, `Growing guide, p. ${w.source.page}`)}</button></li>
        ))}
        {next && <li className="is-next"><b>{L(`${next.month}월에는 ${next.work.title()}`, `In ${names[next.month - 1]}: ${next.work.title()}`)}</b><span>{next.work.why()}</span><button type="button" className="con-link" data-spot={`season ${next.work.id}`} onClick={() => onSource(next.work.source.document, next.work.source.quote)}>{L(`재배 자료 ${next.work.source.page}쪽`, `Growing guide, p. ${next.work.source.page}`)}</button></li>}
      </ul>
    </section>
  );
}
