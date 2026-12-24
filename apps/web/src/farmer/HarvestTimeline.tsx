import "./console/forms.css";
import type { CropCycle } from "../farm-spatial";
import { harvestState } from "./console/harvest";
import { L, term } from "./i18n";

/** "12.05", with the year when it is not this one: a wasabi bed may have been planted two years ago. */
const day = (d: string, now: number) => {
  const [y, m, dd] = d.split("-");
  return y === String(new Date(now + 9 * 3600000).getUTCFullYear()) ? `${m}.${dd}` : `${y}.${m}.${dd}`;
};

/**
 * Planting to harvest as one bar: where today sits, and the registered harvest
 * window, from registered dates only. What the tier may give stands under it
 * with what that rests on (console/crop-forecast.ts).
 */
export function HarvestTimeline({ cycle, expect = null, now = Date.now() }: { cycle: CropCycle; expect?: { label: string; amount: string; basis: string; onOpen: () => void } | null; now?: number }) {
  const start = Date.parse(`${cycle.planted_on}T00:00:00+09:00`);
  const from = cycle.planned_harvest_from ? Date.parse(`${cycle.planned_harvest_from}T00:00:00+09:00`) : null;
  const to = cycle.planned_harvest_to ? Date.parse(`${cycle.planned_harvest_to}T00:00:00+09:00`) : from;
  const state = harvestState(cycle, now);
  const what = [term(cycle.crop), term(cycle.harvest_part), L(`남은 ${cycle.remaining_count}포기`, `${cycle.remaining_count} ${cycle.remaining_count === 1 ? "plant" : "plants"} left`)].filter(Boolean).join(", ");
  const expected = expect && (
    <div className="con-harvest-expect">
      <span>{expect.label}</span><b>{expect.amount}</b>
      <p>{expect.basis}</p>
      <button type="button" className="con-link" data-spot="forecast" onClick={expect.onOpen}>{L("예상 보기", "See the forecast")}</button>
    </div>
  );
  if (!Number.isFinite(start) || from === null || to === null || !Number.isFinite(from)) {
    return (
      <section className="con-harvest">
        <h3>{state.text}</h3>
        <p>{L(`${day(cycle.planted_on, now)} 정식`, `Planted ${day(cycle.planted_on, now)}`)}. {what}</p>
        {expected}
      </section>
    );
  }
  const planned = `${day(cycle.planned_harvest_from!, now)}${cycle.planned_harvest_to ? L(`~${day(cycle.planned_harvest_to, now)}`, ` to ${day(cycle.planned_harvest_to, now)}`) : ""}`;
  const last = to + 86400000;
  // A little room past the later of today and the window, so neither sits on the edge.
  const end = Math.max(last, now) + (Math.max(last, now) - start) * 0.04;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - start) / Math.max(end - start, 1)) * 100));
  const grown = Math.floor((now - start) / 86400000);
  return (
    <section className={`con-harvest is-${state.phase}`}>
      {/* How near the harvest is, the head and the tier already say. */}
      <h3>{L("정식에서 수확까지", "Planting to harvest")}</h3>
      <div className="con-harvest-bar" role="img" aria-label={L(`${day(cycle.planted_on, now)} 정식, 오늘 ${grown}일째, 수확 예정 ${planned}`, `Planted ${day(cycle.planted_on, now)}, day ${grown} today, harvest planned ${planned}`)}>
        <i className="is-grown" style={{ width: `${pct(now)}%` }} />
        <i className="is-window" style={{ left: `${pct(from)}%`, width: `${Math.max(pct(last) - pct(from), 1.5)}%` }} />
        <i className="is-today" style={{ left: `${pct(now)}%` }} />
      </div>
      <dl>
        <div><dt>{L("정식", "Planted")}</dt><dd>{day(cycle.planted_on, now)}</dd></div>
        <div><dt>{L("오늘", "Today")}</dt><dd>{L(`${grown}일째`, `day ${grown}`)}</dd></div>
        <div><dt><i aria-hidden="true" />{L("수확 예정", "Harvest")}</dt><dd>{planned}</dd></div>
      </dl>
      <p>{what}</p>
      {expected}
    </section>
  );
}
