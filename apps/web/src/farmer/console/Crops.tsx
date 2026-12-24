import "./crops.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { count } from "../formats";
import { getLang, L, term } from "../i18n";
import { kept } from "../storage";
import { shortStamp, stamp } from "../time-format";
import { fileName } from "./book-csv";
import { SaveList } from "./book-save";
import { ALL_READ, unreadList } from "./record-state";
import { Racks } from "./crop-racks";
import { ForecastView } from "./crop-forecast-view";
import { addRange, canHarvestNow, choiceKey, forecastRows, isRepeat, kgRange, partKey, partsOf, readChoice } from "./crop-forecast";
import { closedCrops, cropCsv, cropRows, cropTotals, harvestLog } from "./crop-rows";
import { Schedule } from "./crop-schedule";
import { Agenda, Recent } from "./crop-summary";
import type { CropGo } from "./crop-summary";
import { CropTable } from "./crop-table";
import { adrift, useReturn } from "./plant-return";
import type { ConsoleScreenProps } from "./types";

/**
 * Every crop on the farm: the racks as they stand, the harvest schedule, what
 * they will give, and the ledger. All show the same records and the same
 * harvest state (harvest.ts); pressing a tier anywhere opens its bed, and a harvest that is
 * open or late has its record form one press away.
 */
const VIEWS = ["racks", "schedule", "forecast", "table"] as const;
type CropView = (typeof VIEWS)[number];
/** From this width the summary stands beside the racks; under it, below them; and on a phone what to harvest comes first. */
const BESIDE = 1320, NARROW = 600;
/** The summary's width: a tier, its crop and the record button stand on one line in either language. */
const sideOf = (lang: string) => (lang === "en" ? 336 : 320);

/** The box a view is drawn in. It is measured, not read from the window, because the advisor can take a part of the screen. */
function useBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox((now) => (now && now.w === el.clientWidth && now.h === el.clientHeight ? now : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, box] as const;
}

export default function Crops({ farmId, layout, snapshot, connected, cycles, cyclesState, plantScales, params, setParams, go }: ConsoleScreenProps) {
  const [ref, box] = useBox();
  const view: CropView = (VIEWS as readonly string[]).includes(params.v ?? "") ? (params.v as CropView) : "racks";

  // A view left for another stands as it was when it comes back, scrolled and with the keyboard on the same button; a new one
  // begins at its top. A link that leads to one part of another view brings that part up, with the keyboard on it.
  const root = useRef<HTMLElement>(null), part = useRef<string | null>(null);
  const left = useRef<Partial<Record<CropView, { top: number; spot: string | null }>>>({});
  const spot = () => { const at = document.activeElement?.closest<HTMLElement>("[data-spot]"); return at ? `[data-spot="${at.dataset.spot}"]` : null; };
  const show = (next: CropView, more: Record<string, string> = {}, to: string | null = null) => {
    left.current[view] = { top: ref.current?.scrollTop ?? 0, spot: spot() };
    part.current = to;
    setParams(next === "racks" ? more : { v: next, ...more });
  };
  useLayoutEffect(() => {
    const was = left.current[view];
    ref.current?.scrollTo(0, was?.top ?? 0);
    if (was?.spot && adrift()) root.current?.querySelector<HTMLElement>(was.spot)?.focus({ preventScroll: true });
  }, [view, ref]);
  useEffect(() => {
    const at = part.current && ref.current?.querySelector<HTMLElement>(`[data-part="${part.current}"]`);
    if (!at) return;
    part.current = null;
    at.scrollIntoView({ block: "start" });
    at.querySelector<HTMLElement>("summary, button:not([tabindex='-1'])")?.focus({ preventScroll: true });
  });

  const away = useReturn({ root, spot, parts: () => [ref.current] });
  const out: CropGo = { bed: (...at) => away(() => go.bed(...at)), harvest: (...at) => away(() => go.harvest(...at)) };

  // Dates turn at midnight in farm time, and words with the language; nothing else here changes on its own.
  const day = stamp(new Date().toISOString()).slice(0, 10), lang = getLang();
  const { now, rows, closed, log, totals } = useMemo(() => {
    const now = Date.now(), rows = cropRows(layout, cycles, now);
    return { now, rows, closed: closedCrops(layout, cycles), log: harvestLog(layout, cycles), totals: cropTotals(layout, rows) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, cycles, day, lang]);

  // On their way, not received, or truly none: three things a farmer must not take for one another.
  const pending = cycles.length === 0, waiting = pending && cyclesState === "loading", failed = pending && cyclesState === "failed";

  const note = waiting ? L("재배 기록을 받는 중입니다", "Loading crop records")
    : failed ? L("재배 기록을 받지 못했습니다", "The crop records did not arrive")
    : pending ? L("등록한 재배 기록이 없습니다", "No crops on record")
    : L(`${totals.tiers}단 가운데 ${totals.planted}단 재배, 남은 ${count(totals.plants)}포기`, `${totals.planted} of ${totals.tiers} tiers planted, ${count(totals.plants)} plants left`);
  // Four views in one row: on a phone their names are as short as they can be.
  const tight = !!box && box.w < NARROW;
  const names: Record<CropView, string> = { racks: L("재배대", "Racks"), schedule: L("수확 일정", tight ? "Schedule" : "Harvest schedule"), forecast: L(tight ? "예상" : "예상 수확량", "Forecast"), table: L("표", "Table") };
  const stale = !connected && !!snapshot;
  const beside = !!box && box.w >= BESIDE;
  // Where the list of harvests is not on screen at once, the head says how many wait and leads to them.
  const due = rows.filter((r) => r.harvest.phase === "past" || r.harvest.phase === "now").length, late = rows.some((r) => r.harvest.phase === "past");
  const lead = due > 0 && !!box && box.w >= NARROW && (view === "table" || (view === "racks" && !beside));
  // The part that is harvested once and for all: how much of it is ready, or else how much stands in the racks.
  const main = partsOf(rows).find((p) => !isRepeat(p)), choice = readChoice(kept.get(choiceKey(farmId)));
  const standing = main ? forecastRows(rows.filter((r) => partKey(r.part) === main), cycles, { choice, now }).filter((r) => r.kg) : [], ready = standing.filter((r) => canHarvestNow(r, now));
  const expect = main && standing.length > 0 ? {
    label: ready.length ? L(`지금 거둘 수 있는 ${main}`, `${main && term(main)} ready now`.replace(/^./, (c) => c.toUpperCase())) : L(`심은 ${main}에서 예상`, `Expected ${term(main)}`),
    amount: kgRange(addRange((ready.length ? ready : standing).map((r) => r.kg))), onOpen: () => show("forecast", { p: main }),
  } : null;
  const agenda = <Agenda rows={rows} expect={expect} now={now} waiting={waiting} unknown={failed} go={out} onSchedule={(group) => show("schedule", {}, group)} />;
  const recent = (wide: boolean) => <Recent log={log} now={now} waiting={waiting} unknown={failed} wide={wide} onAll={() => show("table", { open: "log" }, "log")} />;

  return (
    <section className={`con-view con-crops ${stale ? "is-stale" : ""}`} ref={root} aria-label={L("재배", "Crops")}>
      <header className="con-head">
        <h2>{L("재배", "Crops")}</h2>
        <p className="con-head-note">{note}</p>
        {lead && <button className="con-link con-crops-due" data-spot="due" onClick={() => show("schedule", {}, late ? "past" : "now")}>{L(`지금 수확할 단 ${due}곳`, `${due} ${due === 1 ? "tier" : "tiers"} to harvest now`)}</button>}
        <div className="con-head-tools">
          <div className="con-seg" role="group" aria-label={L("보기", "View")}>
            {VIEWS.map((v) => <button key={v} aria-pressed={view === v} onClick={() => show(v)}>{names[v]}</button>)}
          </div>
          <SaveList name={() => fileName([L("재배", "crops")])} text={() => cropCsv(rows, closed, forecastRows(rows, cycles, { choice, now }))} missing={unreadList({ ...ALL_READ, crops: cyclesState }, ["crops"])} disabled={pending} />
        </div>
      </header>
      <div className="con-body" ref={ref}>
        {stale && <p className="con-stale" role="status"><b>{L("수신 끊김", "Disconnected")}</b>{L(`${shortStamp(snapshot.updatedAt)}까지 받은 기록입니다.`, `Records received up to ${shortStamp(snapshot.updatedAt)}.`)}</p>}
        {box && view === "racks" && (
          <div className={`con-crops-split ${beside ? "is-beside" : ""}`} style={beside ? { gridTemplateColumns: `minmax(0, 1fr) ${sideOf(lang)}px` } : undefined}>
            {box.w < NARROW && rows.length > 0 && agenda}
            <Racks layout={layout} rows={rows} scales={plantScales} width={beside ? box.w - sideOf(lang) : box.w} height={box.h - (stale ? 45 : 0)} read={cyclesState} unknown={pending} go={out} />
            <aside aria-label={L("수확 요약", "Harvest summary")}>
              {(box.w >= NARROW || rows.length === 0) && agenda}
              {recent(false)}
            </aside>
          </div>
        )}
        {box && view === "schedule" && (
          rows.length > 0
            ? <><Schedule rows={rows} width={box.w} now={now} go={out} />{recent(box.w >= NARROW)}</>
            : <Nothing waiting={waiting} failed={failed} onRacks={() => show("racks", {}, "racks")} />
        )}
        {box && view === "forecast" && (
          rows.length > 0
            ? <ForecastView farmId={farmId} rows={rows} cycles={cycles} tiers={totals.tiers} width={box.w} now={now} params={params} setParams={setParams} go={out} console={go} />
            : <Nothing waiting={waiting} failed={failed} onRacks={() => show("racks", {}, "racks")} />
        )}
        {box && view === "table" && (
          cycles.length > 0
            ? <CropTable rows={rows} closed={closed} log={log} width={box.w} params={params} setParams={setParams} go={out} />
            : <Nothing waiting={waiting} failed={failed} onRacks={() => show("racks", {}, "racks")} />
        )}
      </div>
    </section>
  );
}

function Nothing({ waiting, failed, onRacks }: { waiting: boolean; failed: boolean; onRacks: () => void }) {
  return (
    <div className="con-empty" role="status">
      <strong>{waiting ? L("재배 기록을 받는 중입니다.", "Loading crop records.") : failed ? L("재배 기록을 받지 못했습니다.", "The crop records did not arrive.") : L("등록한 재배 기록이 없습니다.", "No crops on record.")}</strong>
      {!waiting && !failed && <><span>{L("재배대에서 빈 단을 누르면 심은 작물을 등록할 수 있습니다.", "Press an empty tier on the racks to register what was planted.")}</span><button className="con-btn" onClick={onRacks}>{L("재배대 보기", "See the racks")}</button></>}
    </div>
  );
}
