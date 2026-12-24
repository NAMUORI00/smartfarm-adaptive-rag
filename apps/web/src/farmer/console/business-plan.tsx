import { useState } from "react";
import type { ReactNode } from "react";
import type { CropCycle } from "../../farm-spatial";
import { L, term } from "../i18n";
import { AskAdvisor } from "./ask-advisor";
import type { Desk } from "./Business";
import {
  aboutWon, costName, evenPrice, inUnits, moneyMonths, monthlyCosts, NO_SHIFT, perKgCost, powerUse, priceOf, runsOut, shifted, tierMoney, tiersToCarry, UNIT, unitText, wonSpan, YEAR, yearKg, yearOf,
} from "./farm-money";
import type { MoneyMonth, MonthlyCost, MonthlyId, PartMoney, Shift, TierMoney } from "./farm-money";
import { addMonths, addRange, cutInterval, isRepeat, kgRange, monthOf, monthText, partKey, plantWeight, sayPart, usualPlants, weightSamples } from "./crop-forecast";
import type { ForecastRow, GuideMonths } from "./crop-forecast";
import type { CropRow } from "./crop-rows";
import { deviceName } from "./device-words";
import { MonthAxis } from "./month-axis";
import { NumberField } from "./number-field";
import { labelWidth } from "./plan-geometry";
import { ticks } from "./readings";
import type { ConsoleGo } from "./types";

const SIDE = 1080, sideWidth = 360, MOST = 100_000_000_000;

/** What the coming twelve months bring, cost and leave, and what would move that. */
export function PlanView({ desk, rows, list, parts, cycles, now, width, go, months, devices, tiers, unread }: {
  desk: Desk; rows: CropRow[]; list: ForecastRow[]; parts: string[]; cycles: CropCycle[]; now: number; width: number; go: Pick<ConsoleGo, "ask" | "section">;
  months: Record<string, GuideMonths | null>; devices: readonly { target: string; label: string }[]; tiers: number; unread: boolean;
}) {
  const { books, choice } = desk;
  const money: PartMoney[] = parts.map((part) => ({ part, rows: list.filter((r) => partKey(r.row.part) === part), price: priceOf(part, choice[part], books.entries, now)?.won ?? null })).filter((p) => p.rows.length > 0);
  const costs = monthlyCosts(books, devices, now), known = costs.filter((c) => c.won !== null), fixed = known.reduce((n, c) => n + c.won!, 0), pack = perKgCost(books);
  const base = { fixed, perKg: pack?.won ?? 0, cash: books.plan.cash ?? 0, now }, year = moneyMonths(money, base), sum = yearOf(year);
  const priced = money.some((p) => p.price !== null && p.rows.length > 0), costed = known.length > 0, both = priced && costed;
  const main = money.find((p) => !isRepeat(p.part)) ?? money[0], even = main && costed ? evenPrice(main.part, money, base) : null, out = books.plan.cash !== undefined ? runsOut(year) : null;
  const beside = width >= SIDE, wide = beside ? width - sideWidth : width;

  // What the year does not hold, said once and with its reason.
  const last = addMonths(`${monthOf(now)}-01`, YEAR - 1).slice(0, 7), of = (p: PartMoney, n: number) => L(`${sayPart(p.part)} ${n}단`, `${n} ${n === 1 ? "tier" : "tiers"} of ${term(p.part)}`);
  const without = money.flatMap((p): string[] => {
    if (p.price === null) return priced ? [L(`${sayPart(p.part)}: 파는 값이 없어 넣지 않았습니다.`, `${sayPart(p.part)}: left out, there is no price.`)] : [];
    const undated = p.rows.filter((r) => r.kg && !r.month), later = p.rows.filter((r) => r.month && r.month > last);
    const once = undated.reduce((n, r) => ({ low: n.low + r.kg!.low * p.price!, mid: 0, high: n.high + r.kg!.high * p.price! }), { low: 0, mid: 0, high: 0 });
    return [
      ...(undated.length ? [L(`${of(p, undated.length)}: 언제 거둘지 몰라 넣지 않았습니다. 한 번 거두면 ${wonSpan(once)}입니다.`, `${of(p, undated.length)}: left out, there is no date. One harvest brings ${wonSpan(once)}.`)] : []),
      ...(later.length ? [L(`${of(p, later.length)}: 1년 뒤에 거두어 넣지 않았습니다.`, `${of(p, later.length)}: left out, the harvest is more than a year away.`)] : []),
    ];
  });

  const inputs = <Inputs desk={desk} parts={parts} costs={costs} fixed={fixed} pack={pack} devices={devices} now={now} />;
  const biggest = [...known].sort((a, b) => b.won! - a.won!)[0]?.id;
  const ask = <AskAdvisor title={L("드는 돈 줄이는 방법", "Ways to spend less")} text={L("재배 자료에서 수확량과 품질을 지키며 줄일 수 있는 일을 찾습니다. 적은 금액은 보내지 않습니다.", "The advisor looks in the growing guides for what can be cut without losing yield or quality. Your amounts are not sent.")} question={saveQuestion(biggest)} onAsk={(q) => go.ask(q)} />;

  return (
    <div className={`con-fc ${beside ? "is-beside" : ""}`} style={beside ? { gridTemplateColumns: `minmax(0, 1fr) ${sideWidth}px` } : undefined}>
      <div className="con-fc-main">
        <section className="con-fc-sum" aria-label={L("앞으로 1년", "The next twelve months")}>
          <dl>
            <div className="is-lead">
              <dt>{L("앞으로 1년에 남는 돈", "Left over the next 12 months")}</dt>
              <dd className={both && sum.net.mid < 0 ? "is-loss" : undefined}>{both ? <b>{wonSpan(sum.net)}</b> : <span className="con-biz-none">{!priced && !costed ? L("값을 적으면 셈합니다", "Enter figures to see it") : priced ? L("드는 돈을 적으면 셈합니다", "Enter your costs to see it") : L("파는 값을 적으면 셈합니다", "Enter a price to see it")}</span>}</dd>
              {both && sum.net.low !== sum.net.high && <dd className="is-note">{L(`수확이 보통이면 ${aboutWon(sum.net.mid)}`, `${aboutWon(sum.net.mid)} with a usual harvest`)}</dd>}
            </div>
            {priced && <div><dt>{L("예상 수입", "Expected income")}</dt><dd><b>{wonSpan(sum.income)}</b></dd>{main && main.price !== null && <dd className="is-note">{sayPart(main.part)} {kgRange(yearKg(main, now))}</dd>}</div>}
            {costed && <div><dt>{L("드는 돈", "Costs")}</dt><dd><b>{aboutWon(sum.cost)}</b></dd><dd className="is-note">{L(`매달 ${aboutWon(fixed)}`, `${aboutWon(fixed)} a month`)}</dd></div>}
            {even !== null && even > 0 && main && (
              <div>
                <dt>{L("손해 보지 않는 값", "Price to break even")}</dt>
                <dd><b>{aboutWon(even)}</b></dd>
                <dd className="is-note">{L(`${sayPart(main.part)} 1 kg`, `for 1 kg of ${term(main.part)}`)}{main.price !== null && Math.abs(main.price - even) >= 1000 && `, ${main.price > even ? L(`지금 값이 ${aboutWon(main.price - even)} 높음`, `yours is ${aboutWon(main.price - even)} above`) : L(`지금 값이 ${aboutWon(even - main.price)} 낮음`, `yours is ${aboutWon(even - main.price)} below`)}`}</dd>
              </div>
            )}
            {both && books.plan.cash !== undefined && (
              <div>
                <dt>{L("운영비", "Money at hand")}</dt>
                <dd><b>{out ? L(`${monthText(out.month, now)}에 바닥남`, `Out in ${monthText(out.month, now)}`) : L("1년 버팀", "Lasts the year")}</b></dd>
                <dd className="is-note">{L(`지금 ${aboutWon(books.plan.cash)}`, `${aboutWon(books.plan.cash)} now`)}</dd>
              </div>
            )}
          </dl>
          {!beside && both && <p className="con-fc-from"><button type="button" className="con-link" onClick={() => { const at = document.getElementById("biz-inputs"); at?.scrollIntoView({ block: "start" }); at?.focus({ preventScroll: true }); }}>{L("셈에 쓰는 값 적기", "Enter the figures")}</button></p>}
        </section>
        {!beside && !both && inputs}
        {money.length === 0 && <section className="con-fc-part"><p className="con-fc-note">{unread ? L("재배 기록을 받지 못해 수입을 셈할 수 없습니다.", "The crop records did not arrive, so there is no income to reckon with.") : L("심은 작물이 없어 수입을 셈할 수 없습니다.", "Nothing is planted, so there is no income to reckon with.")}</p></section>}
        {!priced && money.length > 0 && (
          <section className="con-fc-part">
            <h3>{L("앞으로 1년에 팔 수 있는 양", "What there will be to sell this year")}</h3>
            <ul className="con-biz-pairs">
              {money.map((p) => {
                const kg = yearKg(p, now), dated = [...new Set(p.rows.filter((r) => r.month && r.month <= last && r.kg).map((r) => r.month!))].sort(), loose = p.rows.filter((r) => r.kg && !r.month);
                return (
                  <li key={p.part}><b>{sayPart(p.part)}</b><span>{kg.high > 0 ? kgRange(kg) : L("언제 거둘지 정해진 단이 없습니다.", "No tier has a date.")}</span>
                    <span className="is-note">{[dated.length > 0 && dated.map((m) => monthText(m, now)).join(", "), loose.length > 0 && L(`때를 모르는 ${loose.length}단은 한 번 거두면 ${kgRange(addRange(loose.map((r) => r.kg)))}`, `${loose.length} ${loose.length === 1 ? "tier" : "tiers"} without a date, ${kgRange(addRange(loose.map((r) => r.kg)))} a harvest`)].filter(Boolean).join(L(". ", ". "))}</span></li>
                );
              })}
            </ul>
            <p className="con-fc-note">{L("파는 값을 적으면 달마다 들어올 돈으로 바꾸어 보여 줍니다.", "Enter a price and this turns into the money of each month.")} <button type="button" className="con-link" onClick={() => go.section("crops", { v: "forecast" })}>{L("예상 수확량 보기", "See the forecast")}</button></p>
          </section>
        )}
        {(priced || costed) && (
          <section className="con-fc-part">
            <h3>{L("월별 수입과 드는 돈", "Income and costs by month")}</h3>
            <MoneyChart months={year} width={wide - (width < 600 ? 32 : 40)} now={now} costed={costed} />
            <MoneyTable months={year} now={now} narrow={wide < 560} cash={books.plan.cash !== undefined} />
            {without.length > 0 && <ul className="con-biz-without">{without.map((t) => <li key={t}>{t}</li>)}</ul>}
          </section>
        )}
        {both && <WhatIf money={money} base={base} />}
        {priced && <TierWorth money={money} rows={rows} cycles={cycles} desk={desk} months={months} fixed={fixed} perKg={base.perKg} tiers={tiers} />}
        {!beside && both && inputs}
        {!beside && ask}
      </div>
      {beside && <aside className="con-fc-side" aria-label={L("셈에 쓰는 값", "The figures used")}>{inputs}{ask}</aside>}
    </div>
  );
}

const saveQuestion = (id: MonthlyId | undefined): string => {
  const what = id === "power" || id === "fuel" ? "냉방과 난방에 드는 비용" : id === "feed" ? "양액과 비료 비용" : id === "labor" ? "작업에 드는 시간" : "운영 비용";
  return `고추냉이 시설 재배에서 수확량과 품질을 지키면서 ${what}을 줄이는 방법을 재배 자료를 근거로 알려 주세요. 관측으로 확인한 사실과 추정을 구분해 주세요.`;
};

/* -------------------------------------------------------------- months */
/** The same two greens as the harvest they come from, and the month's costs as a line across. */
function MoneyChart({ months, width, now, costed }: { months: MoneyMonth[]; width: number; now: number; costed: boolean }) {
  const H = 162, TOP = 36, LEFT = 46, w = Math.max(240, width), band = (w - LEFT) / months.length, bar = Math.round(Math.max(8, Math.min(40, band * 0.56)));
  const most = Math.max(...months.map((m) => Math.max(m.income.high, m.cost)), UNIT()) / UNIT(), marks = ticks(0, most * 1.05, 3), top = Math.max(most * 1.05, marks.at(-1) ?? 0);
  const y = (won: number) => Math.round(TOP + (H - TOP) * (1 - won / UNIT() / top)), x = (i: number) => LEFT + band * i, some = months.some((m) => m.income.high > 0);
  const labels = months.map((m, i) => {
    if (!(m.income.high > 0)) return null;
    const text = `${inUnits(m.income.low)}~${inUnits(m.income.high)}`, half = labelWidth(text, 13) * 0.53 + 2, room = [i - 1, i + 1].every((j) => !months[j] || !(months[j].income.high > 0));
    return room || half * 2 < band ? { text, x: Math.min(w - half, Math.max(LEFT + half, x(i) + band / 2)) } : { text: inUnits(m.income.mid), x: x(i) + band / 2 };
  });
  const said = months.map((m) => L(`${monthText(m.month, now)} 수입 ${aboutWon(m.income.mid)}, 드는 돈 ${aboutWon(m.cost)}`, `${monthText(m.month, now)}: income ${aboutWon(m.income.mid)}, costs ${aboutWon(m.cost)}`)).join(". ");
  return (
    <div className="con-fc-months con-biz-chart">
      <svg width={w} height={H + 40} role="img" aria-label={said} focusable="false">
        {marks.map((v) => <g key={v}><line x1={LEFT} x2={w} y1={y(v * UNIT()) + 0.5} y2={y(v * UNIT()) + 0.5} className={v === 0 ? "con-fc-base" : "con-fc-grid"} />{v > 0 && <text x={LEFT - 6} y={y(v * UNIT()) + 5} textAnchor="end">{v.toLocaleString("en-US")}</text>}</g>)}
        <text x={0} y={12}>{unitText()}</text>
        {months.map((m, i) => m.income.high > 0 && (
          <g key={m.month}>
            <rect x={Math.round(x(i) + band / 2 - bar / 2)} y={y(m.income.high)} width={bar} height={Math.max(1, y(m.income.low) - y(m.income.high))} className="con-fc-may" />
            <rect x={Math.round(x(i) + band / 2 - bar / 2)} y={y(m.income.low)} width={bar} height={Math.max(1, y(0) - y(m.income.low))} className="con-fc-sure" />
          </g>
        ))}
        {costed && <path className="con-biz-cost" d={months.map((m, i) => `${i ? "L" : "M"}${Math.round(x(i))} ${y(m.cost) + 0.5}H${Math.round(x(i) + band)}`).join("")} />}
        {labels.map((l, i) => l && <text key={months[i].month} x={l.x} y={y(Math.max(months[i].income.high, costed ? months[i].cost : 0)) - 7} textAnchor="middle" className="con-fc-value">{l.text}</text>)}
        <MonthAxis months={months.map((m) => m.month)} on={(i) => months[i].income.high > 0} left={LEFT} band={band} width={w} y={H} />
      </svg>
      <p className="con-crops-key">
        {some && <span><i className="is-sure" aria-hidden="true" />{L("수입, 포기가 가벼울 때", "Income if plants are light")}</span>}
        {some && <span><i className="is-may" aria-hidden="true" />{L("무거울 때", "If heavy")}</span>}
        {costed && <span><i className="is-cost" aria-hidden="true" />{L("드는 돈", "Costs")}</span>}
      </p>
    </div>
  );
}

function MoneyTable({ months, now, narrow, cash }: { months: MoneyMonth[]; now: number; narrow: boolean; cash: boolean }) {
  const span = (low: number, high: number) => { const a = inUnits(low), b = inUnits(high); return a === b ? a : `${a}~${b}`; };
  const minus = (v: number) => <span className={v < 0 ? "is-loss" : undefined}>{inUnits(v)}</span>;
  return (
    <table className={`con-table con-fc-table con-biz-months ${narrow ? "is-narrow" : ""}`}>
      <caption>{L(`단위 ${unitText()}, 남는 돈은 수확이 보통일 때`, `In ${unitText()}. What is left takes a usual harvest`)}</caption>
      <thead><tr><th scope="col">{L("월", "Month")}</th><th scope="col" className="is-num">{L("수입", "Income")}</th><th scope="col" className="is-num">{L("드는 돈", "Costs")}</th><th scope="col" className="is-num">{L("남는 돈", "Left")}</th><th scope="col" className="is-num">{cash ? L("운영비 잔액", "At hand") : L("쌓인 돈", "So far")}</th></tr></thead>
      <tbody>
        {months.map((m) => (
          <tr key={m.month}><th scope="row">{monthText(m.month, now)}</th><td className="is-num">{m.income.high > 0 ? <b>{span(m.income.low, m.income.high)}</b> : 0}</td><td className="is-num">{inUnits(m.cost)}</td><td className="is-num">{minus(m.net.mid)}</td><td className="is-num">{minus(m.held.mid)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------------- what if */
/** Three things that move the year, each on a slide, and what is left with them. */
function WhatIf({ money, base }: { money: PartMoney[]; base: Parameters<typeof shifted>[1] }) {
  const [by, setBy] = useState<Shift>(NO_SHIFT);
  const left = (s: Shift) => yearOf(shifted(money, base, s)).net.mid, as = left(NO_SHIFT), then = left(by), moved = by.price !== 0 || by.yield !== 0 || by.cost !== 0;
  const names: Record<keyof Shift, string> = { price: L("파는 값", "Price"), yield: L("수확량", "Harvest"), cost: L("드는 돈", "Costs") };
  // The three moved by a tenth in the bad direction: which one the farm feels the most.
  const worst = (["price", "yield", "cost"] as const).map((k) => ({ k, won: left({ ...NO_SHIFT, [k]: k === "cost" ? 10 : -10 }) - as })).sort((a, b) => a.won - b.won)[0];
  const sign = (n: number) => (n > 0 ? `+${n}%` : `${n}%`);
  return (
    <section className="con-fc-part con-biz-if">
      <h3>{L("만약에", "What if")}</h3>
      <div>
        <div>
          {(["price", "yield", "cost"] as const).map((k) => (
            <label key={k}><span>{names[k]}</span><input type="range" min={-50} max={50} step={5} value={by[k]} aria-valuetext={sign(by[k])} onChange={(e) => setBy((s) => ({ ...s, [k]: Number(e.target.value) }))} /><output>{sign(by[k])}</output></label>
          ))}
        </div>
        <div role="status" className={`con-fc-verdict ${then < 0 ? "is-short" : ""}`}>
          <span>{moved ? L("이렇게 되면 1년에 남는 돈", "Left over the year then") : L("지금 값으로 1년에 남는 돈", "Left over the year as it is")}</span>
          <strong>{aboutWon(then)}</strong>
          {moved ? <span>{L(`지금 값으로는 ${aboutWon(as)}`, `${aboutWon(as)} as it is`)}</span> : <span>{L("막대를 움직이면 다시 셈합니다.", "Move a slide to reckon again.")}</span>}
        </div>
      </div>
      <p className="con-fc-note">
        {worst.k === "cost" ? L(`드는 돈이 10% 늘 때 가장 크게 줄어듭니다(${aboutWon(worst.won)}).`, `A tenth more in costs hurts the most (${aboutWon(worst.won)}).`)
          : L(`${names[worst.k]}이 10% 줄 때 가장 크게 줄어듭니다(${aboutWon(worst.won)}).`, `A tenth less in ${names[worst.k].toLowerCase()} hurts the most (${aboutWon(worst.won)}).`)}
        {moved && <button type="button" className="con-link" onClick={() => setBy(NO_SHIFT)}>{L("처음으로", "Reset")}</button>}
      </p>
    </section>
  );
}

/* ---------------------------------------------------------- a tier's worth */
/** What a tier of each part earns in the time it is taken up: what to put on the empty ones, and how many it takes to carry the costs. */
function TierWorth({ money, rows, cycles, desk, months, fixed, perKg, tiers }: { money: PartMoney[]; rows: CropRow[]; cycles: CropCycle[]; desk: Desk; months: Record<string, GuideMonths | null>; fixed: number; perKg: number; tiers: number }) {
  const samples = weightSamples(cycles);
  const all = money.flatMap((p) => {
    const t = tierMoney(p.part, { plants: usualPlants(cycles, p.part), weight: plantWeight(samples, { name: p.rows[0]?.row.name ?? "", part: p.part }, desk.choice[p.part]), price: p.price, perKg, months: months[p.part] ?? null, interval: cutInterval(cycles, p.part) });
    return t ? [t] : [];
  });
  if (!all.length) return null;
  const best = [...all].filter((t) => t.perMonth !== null).sort((a, b) => b.perMonth! - a.perMonth!)[0], need = tiersToCarry(fixed, best ?? null), planted = rows.filter((r) => best && partKey(r.part) === best.part).length;
  const time = (t: TierMoney) => (t.months === null ? L("두 번 거두면 셈합니다", "Reckoned once cut twice") : isRepeat(t.part) ? L(`${Math.round(t.months * 10) / 10}달마다`, `every ${Math.round(t.months * 10) / 10} months`) : L(`${Math.round(t.months)}달`, `${Math.round(t.months)} months`));
  return (
    <section className="con-fc-part con-biz-worth">
      <h3>{L("한 단이 벌어 주는 돈", "What one tier earns")}</h3>
      <table className="con-table con-fc-table">
        <caption className="con-sr">{L("부위마다 한 단의 수입과 걸리는 시간", "Income and time of one tier, by part")}</caption>
        <thead><tr><th scope="col">{L("부위", "Part")}</th><th scope="col">{L("한 번 거두면", "One harvest")}</th><th scope="col">{L("걸리는 시간", "Takes")}</th><th scope="col" className="is-num">{L("한 달로 나누면", "Per month")}</th></tr></thead>
        <tbody>{all.map((t) => <tr key={t.part}><th scope="row">{sayPart(t.part)}<small>{L(`${t.plants}포기`, `${t.plants} plants`)}</small></th><td>{wonSpan(t.won)}</td><td>{time(t)}</td><td className="is-num"><b>{t.perMonth === null ? "-" : aboutWon(t.perMonth)}</b></td></tr>)}</tbody>
      </table>
      {need !== null && best && (
        <p className="con-fc-note">
          {L(`매달 드는 돈을 ${sayPart(best.part)}으로 대려면 ${need}단을 이어서 길러야 합니다. 지금 ${planted}단이고, 빈 단은 ${tiers - rows.length}곳입니다.`, `It takes ${need} tiers of ${term(best.part)}, planted in turn, to carry the monthly costs. ${planted} are planted now and ${tiers - rows.length} are empty.`)}
          {need > tiers && ` ${L(`온실 전체 ${tiers}단으로는 모자라니 값이나 드는 돈을 바꾸어 보세요.`, `The house has ${tiers} in all, so the price or the costs would have to change.`)}`}
        </p>
      )}
    </section>
  );
}

/* -------------------------------------------------------------- figures */
function Inputs({ desk, parts, costs, fixed, pack, devices, now }: { desk: Desk; parts: string[]; costs: MonthlyCost[]; fixed: number; pack: ReturnType<typeof perKgCost>; devices: readonly { target: string; label: string }[]; now: number }) {
  const { books, change, choice, setChoice } = desk, plan = books.plan, won = L("원", "₩");
  const set = (more: Partial<Books2>) => change((b) => ({ ...b, plan: { ...b.plan, ...more } }));
  const from = (c: MonthlyCost): ReactNode => (c.basis === "books" ? L(`장부 ${c.months}달 평균`, `Average of ${c.months} ${c.months === 1 ? "month" : "months"} in the books`) : c.basis === "machines" ? L("설비로 어림한 값", "Reckoned from the machines") : null);
  const draws = powerUse(devices, plan), power = costs.find((c) => c.id === "power");
  return (
    <div id="biz-inputs" className="con-biz-inputs" tabIndex={-1}>
      <section className="con-fc-part">
        <h3>{L("파는 값", "Selling price")}<span>{L("1 kg에", "for 1 kg")}</span></h3>
        {parts.map((part) => {
          const sales = priceOf(part, undefined, books.entries, now);
          return <NumberField key={part} row label={sayPart(part)} unit={won} most={100_000_000} value={choice[part]?.price} placeholder={sales ? sales.won.toLocaleString("en-US") : undefined} note={!choice[part]?.price && sales ? L(`장부의 판매 ${sales.count}번 평균`, `Average of ${sales.count} ${sales.count === 1 ? "sale" : "sales"}`) : null} onValue={(price) => setChoice(part, { price })} />;
        })}
        {parts.length === 0 && <p className="con-fc-note">{L("심은 작물이 없습니다.", "Nothing is planted.")}</p>}
      </section>
      <section className="con-fc-part">
        <h3>{L("매달 드는 돈", "Costs every month")}<span>{fixed > 0 && L(`모두 ${aboutWon(fixed)}`, `${aboutWon(fixed)} in all`)}</span></h3>
        {costs.map((c) => (
          <NumberField key={c.id} row zero label={costName(c.id)} unit={won} most={MOST} value={plan.monthly[c.id]} placeholder={c.basis !== "own" && c.won !== null ? Math.round(c.won).toLocaleString("en-US") : undefined} note={from(c)}
            onValue={(v) => change((b) => { const { [c.id]: _was, ...rest } = b.plan.monthly; return { ...b, plan: { ...b.plan, monthly: v === undefined ? rest : { ...rest, [c.id]: v } } }; })} />
        ))}
        <p className="con-fc-note">{L("비워 두면 장부에 적은 지출의 평균을 씁니다.", "Left empty, the average of the costs in your books is used.")}</p>
        {draws.length > 0 && (
          <details className="con-form-note con-biz-power">
            <summary>{L("설비로 전기료 어림하기", "Reckon power from the machines")}</summary>
            <NumberField row label={L("전기 값", "Price of power")} note={L("고지서의 1 kWh 값", "1 kWh on your bill")} unit={won} most={100_000} value={plan.rate} onValue={(rate) => set({ rate })} />
            {draws.map((d) => {
              const name = deviceName(d.target, devices.find((x) => x.target === d.target)?.label ?? ""), m = plan.machines[d.target] ?? {};
              const put = (more: typeof m) => change((b) => ({ ...b, plan: { ...b.plan, machines: { ...b.plan.machines, [d.target]: { ...b.plan.machines[d.target], ...more } } } }));
              return (
                <fieldset key={d.target}>
                  <legend>{name}{d.count > 1 && <span>{L(`${d.count}대, 한 대의 값`, `${d.count}, figures for one`)}</span>}</legend>
                  <NumberField label={L("소비 전력", "Power")} unit="kW" most={10_000} value={m.kw} onValue={(kw) => put({ kw })} />
                  <NumberField zero label={L("하루 가동", "Runs a day")} unit={L("시간", "h")} most={24} value={m.hours} onValue={(hours) => put({ hours })} />
                  {d.kwh !== null && <p>{L(`한 달 ${Math.round(d.kwh).toLocaleString("en-US")} kWh`, `${Math.round(d.kwh).toLocaleString("en-US")} kWh a month`)}{d.won !== null && `, ${aboutWon(d.won)}`}</p>}
                </fieldset>
              );
            })}
            {draws.some((d) => d.won !== null) && <p className="con-biz-total"><b>{L("합계", "Total")}</b><b>{L(`한 달 ${aboutWon(draws.reduce((n, d) => n + (d.won ?? 0), 0))}`, `${aboutWon(draws.reduce((n, d) => n + (d.won ?? 0), 0))} a month`)}</b></p>}
            <p className="con-fc-note">{power?.basis === "own" || power?.basis === "books" ? L(`지금 셈에는 ${power.basis === "own" ? "위에 적은" : "장부의"} 전기 값을 씁니다. 여기 값은 견주어 볼 때 쓰세요.`, `The sums use the electricity ${power.basis === "own" ? "entered above" : "in your books"}. Use this one to compare.`) : L("소비 전력은 설비 명판에 있습니다. 기본요금은 들어 있지 않습니다.", "The power is on the machine's plate. The basic charge is not in here.")}</p>
          </details>
        )}
      </section>
      <section className="con-fc-part">
        <h3>{L("그 밖의 값", "Other figures")}</h3>
        <NumberField row zero label={costName("pack")} note={plan.perKg === undefined && pack ? L("1 kg에, 장부의 평균", "for 1 kg, from your books") : L("1 kg에", "for 1 kg")} unit={won} most={100_000_000} value={plan.perKg} placeholder={plan.perKg === undefined && pack ? Math.round(pack.won).toLocaleString("en-US") : undefined} onValue={(perKg) => set({ perKg })} />
        <NumberField row zero label={L("가진 운영비", "Money at hand")} note={L("언제 바닥나는지 봅니다", "Tells when it runs out")} unit={won} most={MOST} value={plan.cash} onValue={(cash) => set({ cash })} />
      </section>
    </div>
  );
}
type Books2 = Desk["books"]["plan"];
