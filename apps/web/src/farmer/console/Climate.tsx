import "./climate.css";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { getLang, josa, L, place } from "../i18n";
import { deviceShortLabel } from "../stage-cues";
import { shortStamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { SaveList } from "./book-save";
import { WaitButton } from "./camera-parts";
import { rightRoom } from "./charts";
import { BLANK, drawable, ReadingChart } from "./climate-charts";
import { alertSpans, eventLanes, happenings, notesFor, noteText } from "./climate-events";
import { EventLanes, EventWords } from "./climate-lanes";
import { ReadingList, ReadingStrip } from "./climate-list";
import {
  axisEnd, climateCsv, climateTracks, coveredText, csvMissing, csvName, cut, firstChoice, MAX_CHOSEN, offeredHours, onlyZone, pastWords, plotHeight, readAddress, recordEnds, tableRows, toggleKey, writeAddress,
} from "./climate-model";
import type { ClimateAddress, Track, ZoneTrack } from "./climate-model";
import { ClimateTable, tableWidth } from "./climate-table";
import { incidents } from "./incidents";
import { LOG_FROM, LOG_KINDS } from "./log-rows";
import type { LogKind } from "./log-rows";
import { leftOpen, useReturn } from "./plant-return";
import { nameRoom, spacingOf, zoneSlot } from "./readings";
import { unreadList } from "./record-state";
import type { ConsoleScreenProps } from "./types";

const HOUR = 3600_000;

/** What scrolls here: the charts and the list beside each other, or on a phone the whole screen. */
const scrollers = (view: HTMLElement | null) => [view, view?.querySelector(".con-climate-main") ?? null, view?.querySelector(".con-climate-scroll") ?? null];

/** One choice of a few, named for a screen reader. */
function Choice<T extends string>({ name, value, options, onPick }: { name: string; value: T; options: { id: T; label: string }[]; onPick: (id: T) => void }) {
  return (
    <div className="con-seg" role="group" aria-label={name}>
      {options.map((o) => <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onPick(o.id)}>{o.label}</button>)}
    </div>
  );
}

/** Size of a box that may arrive late, followed as it changes. */
function useSize<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  return [setEl, size] as const;
}

/**
 * The climate of the house over the last hours. The list at the left holds
 * every reading; up to three stand at the right on one clock, with what was
 * done and what was reported under them on the same clock. The choice, the
 * period and the zone live in the address.
 */
export default function Climate({ layout, snapshot, connected, connecting, trendsState, records, refresh, thresholds, approvals, cases, cameraRecords, events, narrow, params, setParams, go }: ConsoleScreenProps) {
  const lang = getLang();
  const zoneIds = useMemo(() => layout.zones.map((z) => z.id), [layout]);
  const tracks = useMemo(() => climateTracks(snapshot, thresholds, zoneIds, connected, trendsState), [snapshot, thresholds, zoneIds, connected, trendsState, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const { ends, end, offered, at } = useMemo(() => {
    const ends = recordEnds(tracks), end = axisEnd(snapshot?.generatedAt, ends?.last ?? null), offered = offeredHours(ends?.first ?? null, end);
    return { ends, end, offered, at: readAddress(params, tracks.map((t) => t.key), zoneIds, offered) };
  }, [tracks, snapshot, params, zoneIds]);

  // The screen's own choice is made once, when the record and the farm's ranges are in, and then stands: charts do not change under the reader's eyes.
  const best = useMemo(() => (ends && end ? firstChoice(tracks, end) : []), [tracks, ends, end]);
  const [own, setOwn] = useState<{ keys: string[]; ranged: boolean } | null>(null);
  if (best.length && (!own || (!own.ranged && thresholds.length > 0))) setOwn({ keys: best, ranged: thresholds.length > 0 });
  const [cursor, setCursor] = useState<number | null>(null);
  const [swapped, setSwapped] = useState<{ off: string; on: string } | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const [all, setAll] = useState(leftOpen);
  const [pane, size] = useSize<HTMLDivElement>();
  const view = useRef<HTMLElement>(null);

  const hours = at.hours ?? 10;
  const t1 = end ?? Date.now(), t0 = t1 - hours * HOUR;
  const chosen = useMemo(() => (ends ? at.keys ?? own?.keys ?? [] : []), [ends, at, own]);
  const differs = best.length !== chosen.length || best.some((k) => !chosen.includes(k));
  // A phone holds one chart at a time: the first of what the address asks for.
  const open = useMemo(() => (narrow ? chosen.slice(0, 1) : chosen), [narrow, chosen]);
  const shown = useMemo(() => cut(onlyZone(tracks, at.zone), t0, t1), [tracks, at.zone, t0, t1]);
  const charts = useMemo(() => shown.filter((t) => open.includes(t.key)), [shown, open]);
  const zones = useMemo(() => layout.zones.map((z, i) => ({ id: z.id, label: place(z.label), slot: zoneSlot(i) })).filter((z) => !at.zone || z.id === at.zone), [layout, at.zone, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => new Map(layout.zones.map((z) => [z.id, place(z.label)])), [layout, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const troubles = useMemo(() => incidents(snapshot?.alerts ?? [], cases), [snapshot, cases]);
  const { list, spans, lanes, marks } = useMemo(() => {
    const inZone = <T extends { zoneId: string | null }>(x: T) => !at.zone || !x.zoneId || x.zoneId === at.zone;
    const list = happenings({ events, approvals, camera: cameraRecords, zoneOfBed: (id) => layout.beds.find((b) => b.id === id)?.zone_id ?? null }, t0, t1).filter(inZone);
    const spans = alertSpans(troubles, events, t0, t1).filter(inZone);
    return {
      list, spans,
      lanes: eventLanes({ zones: zones.map((z) => ({ id: z.id, name: z.label })), machineName: (target) => deviceShortLabel(target, target), happenings: list, spans, approvals, actuators: snapshot?.actuators ?? [], t0, t1, records }),
      marks: list.filter((h) => h.kind === "control").map((h) => ({ id: h.id, at: new Date(h.at).toISOString(), label: h.text })),
    };
  }, [events, approvals, cameraRecords, layout, troubles, snapshot, records, zones, at.zone, t0, t1]);
  /** Since when a sensor has been in doubt. */
  const doubtSince = (key: string, zoneId: string) => troubles.find((i) => i.open && i.kind === "sensor_health" && i.zoneId === zoneId && i.metric === key)?.openedAt ?? null;

  /** Everything the reader sets is written to the address and read back from it. */
  const change = (next: Partial<ClimateAddress>) => setParams(writeAddress({ ...at, ...next }, offered));
  const toggle = (key: string) => {
    if (narrow) { setUnfolded(false); change({ keys: [key] }); view.current?.scrollTo({ top: 0 }); return; }
    const next = toggleKey(chosen, key, at.keys === null);
    const name = (k: string) => tracks.find((t) => t.key === k)?.name ?? k;
    setSwapped(next.dropped ? { off: name(next.dropped), on: name(key) } : null);
    change({ keys: next.keys });
  };
  // The list is drawn again only when a reading, the choice or the period changes, not with every step of the cursor.
  const act = useRef(toggle);
  act.current = toggle;
  const onToggle = useCallback((key: string) => act.current(key), []);
  const automatic = useRef(() => {});
  automatic.current = () => { setSwapped(null); setOwn(null); change({ keys: null }); };
  const onAutomatic = useCallback(() => automatic.current(), []);

  /* A record, a sensor and a reading belong to other screens; coming back finds the same place. */
  const away = useReturn({ root: view, parts: () => scrollers(view.current), open: all, spot: () => { const at = document.activeElement?.closest<HTMLElement>("[data-spot]"); return at ? `[data-spot="${CSS.escape(at.dataset.spot!)}"]` : null; } });
  const openRecord = (kind: LogKind, row: string) => away(() => go.section("log", events.some((r) => r.id === row) ? { k: kind, id: row } : { k: kind }));
  /** From a chart's head to where the matter is settled: the sensor in doubt, else the reading in its zone. */
  const openPlace = (track: Track, zone: ZoneTrack) => {
    const doubted = (key: string) => tracks.some((t) => t.key === key && t.zones.some((z) => z.zoneId === zone.zoneId && z.state === "suspect"));
    // A worked-out value waits for the one of its two sensors that is in doubt.
    const key = !track.derived ? track.key : doubted("relative_humidity_pct") && !doubted("air_temperature_c") ? "relative_humidity_pct" : "air_temperature_c";
    const sensor = `${zone.zoneId}:air_temperature_sensor_reset`;
    away(() => { if (key === "air_temperature_c" && doubted(key) && layout.devices.some((d) => d.key === sensor)) go.device(sensor); else go.reading(key, zone.zoneId); });
  };

  const rows = useMemo(() => tableRows(charts), [charts, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const notes = useMemo(() => notesFor(rows, list), [rows, list]);
  // Longer names than usual widen the list's zone columns and the charts' right margin, so no name lies over a value.
  const labels = layout.zones.map((z) => place(z.label));
  const listed = nameRoom(labels, 13, 45, 75), zoneCol = listed > 45 ? Math.ceil(listed) + 20 : 54;
  const room = rightRoom([...labels.map((l) => `${l} 00.00`), ...lanes.map((l) => l.name)]);

  const received = latestObservedAt(snapshot?.metrics ?? []);
  const every = Math.round(spacingOf(tracks.find((t) => t.zones.some((z) => z.samples.length > 2))?.zones.find((z) => z.samples.length > 2)?.samples ?? []) / 60_000);
  // Said of what is drawn: from the first value in the period, not from the period's own edge.
  const covers = coveredText(shown);
  const note = !covers ? null : narrow || !every ? L(`${covers} 기록`, covers) : L(`${every}분마다 기록, ${covers}`, `Every ${every} min, ${covers}`);
  const status = swapped ? L(`그래프에서 ${swapped.off}${josa(swapped.off, "을", "를")} 빼고 ${swapped.on}${josa(swapped.on, "을", "를")} 넣었습니다.`, `${swapped.on} replaced ${swapped.off} on the charts.`) : L(`그래프는 ${MAX_CHOSEN}개까지 함께 봅니다.`, `Up to ${MAX_CHOSEN} charts together.`);
  const blank = charts.filter((t) => !drawable(t)).length;
  const plot = narrow ? 240 : plotHeight(size.height - blank * BLANK, charts.length - blank, lanes.length);
  /** The hours stand under the last chart that has a line, and over the lanes when no such chart is right above them. */
  const lastDrawn = charts.reduce((last, t, i) => (drawable(t) ? i : last), -1);
  const waiting = !tracks.length;
  /** Asked for, and nothing came. Until the first answer it is only on its way. */
  const lost = !connected && !connecting;
  const table = at.view === "table" && !!ends;
  const past = lost ? null : pastWords(trendsState, !!ends);
  // On a phone the charts' own place is under the whole list of readings, so what is missing is said over it.
  const strip = !!past?.again && (!!ends || narrow);
  /** Asks again. When what it asked for comes, the button is gone, so the keyboard goes on from the screen's name. */
  const [asking, setAsking] = useState(false);
  const askAgain = async () => {
    setAsking(true);
    await refresh().catch(() => undefined);
    setAsking(false);
    requestAnimationFrame(() => { if (view.current && document.activeElement === document.body) view.current.querySelector("h2")?.focus({ preventScroll: true }); });
  };
  const again = past?.again && <WaitButton className="con-btn" waiting={asking} onClick={() => void askAgain()}>{asking ? L("받는 중", "Loading") : L("다시 받기", "Try again")}</WaitButton>;

  const readings = !waiting && (
    <ReadingList lang={lang} tracks={shown} zones={zones} chosen={open} t0={t0} t1={t1} hours={hours} status={narrow || !ends ? "" : status} onToggle={onToggle} onAutomatic={ends && differs && !narrow ? onAutomatic : null} />
  );

  // Without a past record there is nothing to draw, to list or to save.
  const look = ends && (
    <>
      <Choice name={L("보기", "View")} value={at.view} options={[{ id: "chart", label: L("그래프", "Charts") }, { id: "table", label: L("표", "Table") }]} onPick={(view) => change({ view })} />
      <SaveList name={() => csvName(rows[rows.length - 1].at, rows[0].at)} text={() => climateCsv(charts, rows, (id) => names.get(id) ?? id, notes.map(noteText))} missing={csvMissing(charts, records, (id) => names.get(id) ?? id)} short={narrow} disabled={!rows.length} title={rows.length ? undefined : L("저장할 값이 없습니다", "No values to save")} />
    </>
  );

  return (
    <section ref={view} className={`con-view con-climate ${lost ? "is-stale" : ""}`} style={{ "--zones": zones.length, "--zone-col": `${zoneCol}px`, "--lean": listed > 45 ? "0px" : "-6px" } as CSSProperties} aria-label={L("환경", "Climate")}>
      <header className="con-head">
        <div className="con-climate-heading">
          <h2 tabIndex={-1}>{L("환경", "Climate")}</h2>
          {note && <p className="con-head-note">{note}</p>}
        </div>
        {!waiting && (
          <>
            {narrow && look && <div className="con-head-tools">{look}</div>}
            <div className="con-head-tools">
              {offered.length > 0 && <Choice name={L("기간", "Period")} value={String(hours)} options={offered.map((h) => ({ id: String(h), label: L(`${h}시간`, `${h} h`) }))} onPick={(h) => change({ hours: Number(h) })} />}
              {layout.zones.length > 1 && <Choice name={L("구역", "Zone")} value={at.zone ?? ""} options={[{ id: "", label: L("모두", layout.zones.length > 2 ? "All" : "Both") }, ...layout.zones.map((z) => ({ id: z.id, label: place(z.label) }))]} onPick={(z) => change({ zone: z || null })} />}
              {!narrow && look}
            </div>
          </>
        )}
      </header>
      <div className="con-body con-climate-body">
        {lost && !waiting && <p className="con-stale" role="status"><b>{L("수신 끊김", "Disconnected")}</b>{L(`${shortStamp(received)}에 받은 값까지 보입니다.`, `Showing values received up to ${shortStamp(received)}.`)}</p>}
        {strip && past && <p className="con-stale" role="status"><b>{past.title}</b><span>{past.note}</span>{again}</p>}
        {waiting ? (
          <div className="con-empty" role="status">
            <strong>{snapshot ? L("받은 측정값이 없습니다", "No readings received") : lost ? L("측정값을 받지 못했습니다", "The readings did not arrive") : L("측정값 받는 중", "Receiving readings")}</strong>
            {lost && <span>{L("다시 연결되면 여기에 나타납니다.", "They appear here once the connection is back.")}</span>}
          </div>
        ) : (
          <>
            {narrow && ends ? (
              <>
                <ReadingStrip tracks={shown} chosen={open[0] ?? null} open={unfolded} onPick={toggle} onOpen={() => setUnfolded((v) => !v)} />
                {unfolded && readings}
              </>
            ) : readings}
            <div className="con-climate-main" ref={pane} {...(table && !narrow ? { tabIndex: 0, role: "region", "aria-label": L("시각별 측정값", "Readings by time") } : {})}>
              {table && charts.length > 0 ? <ClimateTable tracks={charts} rows={rows} notes={notes} names={names} doubtSince={doubtSince} between={size.width < tableWidth(charts.length * zones.length)} onOpen={openPlace} /> : (
                <>
                  {!ends ? past && !strip && <div className="con-empty" role="status"><strong>{past.title}</strong>{past.note && <span>{past.note}</span>}{again}</div>
                    : charts.length === 0 && <div className="con-empty"><strong>{L("고른 측정값이 없습니다", "No reading chosen")}</strong><span>{table ? L("목록에서 고르면 여기에 표가 나옵니다.", "Choose one from the list to see its values here.") : L("목록에서 고르면 여기에 그래프가 나옵니다.", "Choose one from the list to see its chart here.")}</span></div>}
                  {charts.map((t, i) => <ReadingChart key={t.key} track={t} names={names} t0={t0} t1={t1} height={plot} cursor={cursor} onCursor={setCursor} marks={marks} hours={i === lastDrawn} narrow={narrow} room={room} ranges={records.ranges} onOpen={openPlace} />)}
                  {!table && (
                    <>
                      <EventLanes lanes={lanes} t0={t0} t1={t1} cursor={cursor} onCursor={setCursor} hours={lastDrawn < 0 || lastDrawn < charts.length - 1} onOpen={openRecord} narrow={narrow} room={room} />
                      <EventWords items={list} spans={spans} t0={t0} count={narrow ? 6 : 12} all={all} unread={unreadList(records, LOG_KINDS.map((k) => LOG_FROM[k]))} onMore={() => setAll(true)} onCursor={setCursor} onOpen={openRecord} onAll={() => away(() => go.section("log"))} />
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
