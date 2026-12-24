import "./charts.css";
import "./equipment.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { bedTiers } from "../FarmPlan";
import { L, place } from "../i18n";
import { shortStamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { PlaceBar } from "./PlacePanel";
import { adrift, useReturn } from "./plant-return";
import { readingTable } from "./readings";
import type { Reading } from "./readings";
import { chosenZone, deviceView, filtered, filterOf, flowing, kindRows, onHold, SENSOR, TAG_KEY, tagViews, tally, waitingViews, wordsOf } from "./schematic";
import type { DeviceView, Filter } from "./schematic";
import { SchematicDrawing } from "./schematic-drawing";
import { SHEET } from "./schematic-geometry";
import type { TagId } from "./schematic-geometry";
import { NutrientLine } from "./schematic-line";
import { DeviceRows, PairTable, zoneBeds, ZoneLists } from "./schematic-table";
import type { ConsoleScreenProps } from "./types";

/** Heights the drawing is fitted between: the strip over it, and in the table under it a head and a row; on a desktop at least five rows stay in sight, on a tall screen all of them. */
const STRIP = 49, HEAD = 60, ROW = 45, LEAST = 408;
/** The tallest it gets. That grows with its width, so a big screen shows a bigger house and not a flatter one. */
const most = (width: number, alone: boolean) => Math.round(Math.max(alone ? 600 : 540, width * 0.42));
/** Width a zone's column needs for a machine's state, mode and last change on one row. */
const COLUMN = 425, NAMES = 146;

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox((now) => (now.w === el.clientWidth && now.h === el.clientHeight ? now : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, box] as const;
}

const itemAt = (id: string) => `[data-item="${CSS.escape(id)}"]`;
/** The button the keyboard is on, as something that can be found again after the screen has been drawn anew. */
function spotOf(el: Element | null): string | null {
  const at = el?.closest<HTMLElement | SVGElement>("[data-item], [data-device]");
  if (!at) return null;
  return at.dataset.item ? itemAt(at.dataset.item) : `.${at.classList[0]}[data-device="${CSS.escape(at.dataset.device!)}"]`;
}
/** A machine's plate on the drawing. */
const plateOf = (key: string) => itemAt(key.slice(key.indexOf(":") + 1));

/**
 * The farm's machines: one zone in section with everything on it moving as
 * reported, and under it both zones' machines in words. Pressing a machine
 * opens the same controls every other screen uses; nothing is changed here.
 */
export default function Equipment({ layout, snapshot, connected, connecting, thresholds, cycles, records, plantScales, approvals, progress, selectedDevice, narrow, params, setParams, go }: ConsoleScreenProps) {
  const [body, box] = useBox<HTMLDivElement>();
  const root = useRef<HTMLElement>(null);
  const alerts = snapshot?.alerts ?? [], metrics = snapshot?.metrics ?? [];
  /** Asked for, and nothing came. Until the first answer it is only on its way. */
  const failed = !snapshot && !connecting;
  const reports = snapshot?.actuators ?? [];
  const views = [
    ...reports.map((d) => deviceView(d, { metrics, alerts, approvals, progress: progress[d.key] })),
    ...waitingViews(layout, snapshot ? L("보고 없음", "No report") : failed ? L("받지 못함", "Not received") : "", snapshot ? { metrics, alerts, approvals } : undefined, reports),
  ];
  const count = tally(views), filter = filterOf(params.f), found = filtered(views, filter);
  const zoneIds = layout.zones.map((z) => z.id);
  const zoneId = chosenZone(zoneIds, { device: selectedDevice, asked: params.z, found: filter === "all" ? undefined : found, alerts, views });
  const zoneName = (id: string | null) => place(layout.zones.find((z) => z.id === id)?.label);
  const held = (id: string) => onHold(id, alerts);
  const at = latestObservedAt(metrics);

  const table = readingTable(snapshot, thresholds, connected);
  const tags = zoneId ? tagViews(table, zoneId) : {};
  const readings: Partial<Record<TagId, Reading>> = {};
  for (const id of Object.keys(tags) as TagId[]) readings[id] = table.get(`${zoneId}:${TAG_KEY[id]}`);
  const inZone = (id: string) => views.filter((v) => v.zoneId === id), here = zoneId ? inZone(zoneId) : [];
  /* Both zones are drawn to one shape: what the other would say takes its room here too, so switching between them moves nothing. */
  const others = zoneIds.filter((id) => id !== zoneId).map((id) => ({ devices: wordsOf(inZone(id)), tags: tagViews(table, id), bedsText: zoneBeds(layout, id) }));
  const flows = flowing(readings.flow?.metric, here.find((v) => v.target === "irrigation_pump"), connected);

  /*
   * A machine's controls open in the panel beside this screen, and its zone goes into the address, so the drawing stays
   * where it is when they are put away. However that is done, by the same press, the panel's own button or Escape, a
   * keyboard left without a place goes back to where they were opened from.
   */
  const opener = useRef<string | null>(null), was = useRef(selectedDevice);
  useEffect(() => {
    const before = was.current;
    was.current = selectedDevice;
    if (selectedDevice) { if (zoneId && params.z !== zoneId) setParams({ ...params, z: zoneId }); return; }
    if (!before) return;
    const from = opener.current ?? plateOf(before);
    opener.current = null;
    requestAnimationFrame(() => {
      if (!adrift()) return;
      const to = root.current?.querySelector<HTMLElement | SVGElement>(from) ?? root.current;
      to?.focus({ preventScroll: true });
      to?.scrollIntoView({ block: "nearest" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDevice]);
  const shut = () => go.section("equipment", zoneId ? { ...params, z: zoneId } : params);
  const pick = (v: DeviceView) => {
    if (v.key === selectedDevice) { shut(); return; }
    opener.current = spotOf(document.activeElement) ?? plateOf(v.key);
    setParams({ ...params, z: v.zoneId });
    go.controls(v.key);
  };
  const toZone = (id: string) => {
    // Another zone's machine cannot stay open over this zone's drawing.
    if (selectedDevice && !selectedDevice.startsWith(`${id}:`)) go.section("equipment", { ...params, z: id });
    else setParams({ ...params, z: id });
  };
  const toFilter = (f: Filter) => {
    const { f: _old, ...rest } = params;
    setParams(f === "all" ? rest : { ...rest, f });
    body.current?.scrollTo({ top: 0 });
  };
  /* A reading, a bed and the sensor's page belong to other screens; coming back finds the same place, focused and scrolled to. */
  const away = useReturn({ root, spot: () => spotOf(document.activeElement), parts: () => [body.current] });
  const read = (key: string) => away(() => go.reading(key, zoneId ?? zoneIds[0]));
  // On a phone the controls take the screen, and all that is left of this one is the way back.
  const covered = narrow && !!selectedDevice;

  const note = failed ? L(`${count.total}대, 상태 받지 못함`, `${count.total} registered, states not received`) : !snapshot ? L("설비 상태 받는 중", "Receiving equipment states")
    : !count.known ? L(`${count.total}대, 보고 없음`, `${count.total} registered, none reporting`)
    : L(`${count.total}대 가운데 가동 ${count.running}대, 수동 ${count.manual}대`, `${count.running} of ${count.total} running, ${count.manual} on manual`) + (count.silent ? L(`, 보고 없음 ${count.silent}대`, `, ${count.silent} not reporting`) : "");
  const pairs = box.w >= NAMES + COLUMN * zoneIds.length;
  const sensor = here.find((v) => v.target === SENSOR);
  /* The drawing takes what the words leave it: the whole table where the screen is tall enough, or its first rows; under a filter, the list above it. */
  const room = box.h - STRIP, kinds = kindRows(views, zoneIds).length;
  const words = filter !== "all" ? HEAD + ROW * found.length : room - (HEAD + ROW * kinds) >= 440 ? HEAD + ROW * kinds : HEAD + ROW * 5 + 7;
  const height = Math.max(LEAST, Math.min(most(Math.min(box.w, SHEET), filter !== "all"), room - words));

  return (
    <section ref={root} tabIndex={-1} className={`con-view con-equipment ${covered ? "is-covered" : ""}`} aria-label={L("설비", "Equipment")}>
      {covered ? (
        <PlaceBar trail={[{ label: L("설비", "Equipment"), onGo: shut }]} name={`${zoneName(zoneId)} ${views.find((v) => v.key === selectedDevice)?.name ?? ""}`.trim()} />
      ) : (
        <header className="con-head">
          <h2>{L("설비", "Equipment")}</h2>
          <p className="con-head-note">{note}</p>
          <div className="con-head-tools">
            {zoneIds.length > 1 && (
              <div className="con-seg" role="group" aria-label={L("구역", "Zone")}>
                {layout.zones.map((z) => <button key={z.id} type="button" aria-pressed={zoneId === z.id} onClick={() => toZone(z.id)}>{place(z.label)}</button>)}
              </div>
            )}
            <div className="con-seg" role="group" aria-label={L("거르기", "Filter")}>
              {([["all", L("전체", "All"), null], ["manual", L("수동", "Manual"), count.manual], ["check", L("확인 필요", "To check"), count.check]] as const).map(([f, text, n]) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => toFilter(f)}>{text}{n !== null && snapshot && <b className="con-equipment-count">{n}</b>}</button>
              ))}
            </div>
          </div>
        </header>
      )}
      <div ref={body} className={`con-body ${snapshot && !connected ? "is-stale" : ""}`} inert={covered}>
        {snapshot && !connected && <p className="con-stale" role="status"><b>{L("수신 끊김", "Disconnected")}</b>{L(`${shortStamp(at)}에 받은 값입니다.`, `Values received at ${shortStamp(at)}.`)}</p>}
        {failed && <p className="con-stale" role="status"><b>{L("수신 끊김", "Disconnected")}</b>{L("다시 연결되면 설비 상태가 나타납니다.", "Equipment states appear once reconnected.")}</p>}
        {filter !== "all" && (
          <section className={`con-equipment-found is-${filter}`} aria-labelledby="con-equipment-found">
            <h3 className="con-sub" id="con-equipment-found">
              {filter === "manual" ? L(`수동으로 남은 설비 ${found.length}대`, `${found.length} left on manual`) : L(`확인이 필요한 설비 ${found.length}대`, `${found.length} to check`)}
              {filter === "manual" && found.length > 1 && <small>{L("오래된 순서", "Longest first")}</small>}
              {filter === "manual" && found.length > 0 && <small className="con-equipment-fact">{L("예약 운전으로 되돌리는 조작은 아직 없습니다", "There is no control yet that returns a device to its schedule")}</small>}
            </h3>
            {found.length > 0 ? <DeviceRows views={found} zoneName={zoneName} withZone selected={selectedDevice} read={records.changes} onPick={pick} />
              : <p className="con-empty">{failed ? L("설비 상태를 받지 못했습니다.", "The equipment states did not arrive.") : !snapshot ? L("설비 상태를 받는 중입니다.", "Receiving equipment states.") : filter === "manual" ? L("수동으로 둔 설비가 없습니다.", "No device is on manual.") : L("확인이 필요한 설비가 없습니다.", "Nothing needs a check.")}<button type="button" className="con-link" onClick={() => toFilter("all")}>{L("전체 설비 보기", "Show all equipment")}</button></p>}
          </section>
        )}
        {zoneId && (
          <>
            <div className="con-equipment-strip">
              <h3>{zoneName(zoneId)}<span> {L("계통도", "schematic")}</span></h3>
              {held(zoneId) && (
                <div className="con-equipment-hold" role="status">
                  <i className="con-lamp is-warn" aria-hidden="true" />
                  <p><b>{L("조작 보류", "Changes on hold")}</b><span>{L(", 온도 센서 경보가 풀리면 가능", " until the sensor alert clears")}</span></p>
                  <button type="button" className="con-btn" data-item="check-sensor" onClick={() => away(() => go.device(sensor?.key ?? `${zoneId}:${SENSOR}`))}>{L("센서 점검", "Check sensor")}</button>
                </div>
              )}
              {/* What is left of the row: the time first, and the marks where there is room for them as well. */}
              <div className="con-equipment-aside">
                {at && connected && <span className="con-equipment-at">{L(`${shortStamp(at)} 기준`, `As of ${shortStamp(at)}`)}</span>}
                <ul className="con-equipment-key" aria-label={L("기호", "Key")}>
                  <li><i className="is-run" aria-hidden="true" />{L("가동, 열림", "Running, open")}</li><li><i aria-hidden="true" />{L("정지, 닫힘", "Stopped, closed")}</li><li><i className="is-check" aria-hidden="true" />{L("점검", "Needs service")}</li>
                </ul>
              </div>
            </div>
            <SchematicDrawing
              zoneName={zoneName(zoneId)}
              beds={layout.beds.filter((b) => b.zone_id === zoneId)}
              bedsText={zoneBeds(layout, zoneId)}
              cropsOf={(id) => bedTiers(cycles, id, plantScales)}
              views={here} tags={tags} readings={readings} others={others}
              flows={flows} connected={connected} selected={selectedDevice}
              height={height} target={narrow ? 48 : 40}
              line={<NutrientLine zoneName={zoneName(zoneId)} views={here} tags={tags} readings={readings} flows={flows} connected={connected} selected={selectedDevice} onDevice={pick} onReading={read} />}
              onDevice={pick} onReading={read} onBed={(id) => away(() => go.bed(id))}
            />
          </>
        )}
        {filter === "all" && box.w > 0 && (pairs
          ? <PairTable layout={layout} views={views} held={held} selected={selectedDevice} read={records.changes} onPick={pick} />
          : <ZoneLists layout={layout} views={views} first={zoneId} held={held} selected={selectedDevice} read={records.changes} onPick={pick} />)}
      </div>
    </section>
  );
}
