import "./panel.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import type { CropCycle, FarmBed, FarmSelection } from "../../farm-spatial";
import type { Actuator, ControlDraft, CultivationStrategyThreshold, Farm, Metric } from "../../types";
import { actuatorForControl } from "../../operator-ui";
import { AiBrief, AiMark } from "../AiBrief";
import { farmWords } from "../ai-brief";
import type { BriefItem } from "../ai-brief";
import { BedCamera } from "../CameraFeeds";
import type { CameraFeed } from "../../video-api";
import { ControlPreviewBox, EffectChart, seriesForTarget } from "../ControlAssist";
import { CropEditor } from "../CultivationForm";
import type { DeviceProgress } from "../device-progress";
import type { ReaderTarget } from "../DocReader";
import { FarmIcon } from "../FarmIcon";
import { HarvestTimeline } from "../HarvestTimeline";
import { bedNo, L, josa, place, term } from "../i18n";
import { ModuleTag } from "../ModuleTag";
import type { PendingControl as Pending } from "../pending-controls";
import { replaying } from "../replaying";
import { HistoryBrowser } from "../HistoryBrowser";
import { HarvestGuideBox, MetricReferenceBox } from "../ReferenceAssist";
import { RepairControl } from "../RepairControl";
import { BalancePanel } from "../SensorReadings";
import { keyReadings, metricPrecision, readingCounts, readingCountsText, relatedDeviceTargets } from "../sensor-links";
import { deviceIcon, deviceLevel, deviceShortLabel } from "../stage-cues";
import { kept } from "../storage";
import { shortStamp } from "../time-format";
import type { AdviceState } from "../useAlertAdvice";
import type { FarmRuntime } from "../useFarmRuntime";
import { deviceRevision, latestObservedAt, manualDraft, plannedHarvests, selectionKey } from "../workspace-state";
import { deviceStateText as deviceWords, placedWhat, reasonParts } from "./brief-lines";
import { askedValue, capital, changeResult, changeText, stateWord } from "./log-words";
import { CaseCard } from "./CaseCard";
import { stretchOf } from "./change-effect";
import { choiceKey, expectedKg, isRepeat, kgRange, partKey, readChoice, weightText } from "./crop-forecast";
import { cropRows, plantedText, shortPeriod } from "./crop-rows";
import { incidents, metricName, openIncidents, recurrence, recurrenceText } from "./incidents";
import { DeviceChange } from "./DeviceChange";
import { deviceName, lastChange } from "./device-words";
import { canCheck } from "./field-check";
import { FieldCheck } from "./FieldCheck";
import { byHarvest, harvestIsNear, harvestPhrase, harvestState } from "./harvest";
import { bedRanges, ChangeTrack, ConfirmChange, PanelHead, PanelTabs, ReadingList, TierPicker } from "./PlacePanel";
import { readingsOf } from "./log-detail";
import { history, sensorInDoubt } from "./readings";
import { unreadText, unreadWord } from "./record-state";
import type { ConsoleGo } from "./types";
import { changedSince, changeNote, changeStep, demoLine, NO_REASON, reasonText } from "./work-change";
import { changeGate, gateText } from "./work-gate";
import { machineText, unwellText } from "./work-health";
import { pastChange } from "./work-past";

export type PanelTab = "state" | "devices" | "crop" | "records";

/** Read at render time so a language change takes effect. */
const tabText = (id: PanelTab) =>
  id === "state" ? L("상태", "Status") : id === "devices" ? L("설비", "Equipment") : id === "crop" ? L("재배와 수확", "Crops") : L("기록", "Records");

/** Changes on record shown before the rest is asked for. */
const CHANGES_SHOWN = 5;
/** Why a machine cannot be changed now (work-gate.ts), and the way out. `wide` holds back every machine of the zone. */
type Hold = { text: string; act?: ReactNode; wide?: { text: string } };

/**
 * The column beside the plan or the 3D stage: everything about the one zone,
 * bed or machine that is open. Four tabs: how it is, what can be changed, what
 * grows there, and what was done.
 */
export function WorkPanel({
  runtime: r, farm, hidden, stage, tab, visited, onTab, panelRef, selection, bed, cycle, zoneId, title, zoneTone, zoneStatus, metrics, thresholds, zoneLabel,
  brief, advice, onBrief, onAsk, onReview, onReader, feed, prevBed, nextBed, onSelect,
  deviceKey, deviceFocus, onDevice, progress, sensorSuspect, deviceStateText,
  allReadings, onAllReadings, expandedReading, onExpandReading,
  pending, executing, message, unconfirmed, onResume, onAllow, onAgain, onCancel, onGiveUp, onError,
  notice, nudge, privateRemote, go, onClose,
}: {
  runtime: FarmRuntime; farm: Farm; hidden: boolean; stage: "overview" | "zone" | "bed" | "device";
  tab: PanelTab; /** Tabs opened so far: the heavier ones are built when first asked for. */ visited: readonly (string | null)[]; onTab: (tab: PanelTab) => void; panelRef: RefObject<HTMLDivElement | null>;
  selection: FarmSelection | null; bed: FarmBed | null; cycle: CropCycle | null; zoneId: string | null; title: string;
  zoneTone: "ok" | "attention" | "danger"; zoneStatus: string; metrics: Metric[]; thresholds: CultivationStrategyThreshold[];
  zoneLabel: (id?: string | null) => string;
  brief: BriefItem[]; advice: Record<string, AdviceState>; onBrief: (item: BriefItem) => void; onAsk: (item: BriefItem) => void;
  onReview: (draft: ControlDraft) => void; onReader: (target: ReaderTarget) => void; feed: CameraFeed | undefined;
  prevBed: FarmBed | null; nextBed: FarmBed | null; onSelect: (selection: FarmSelection, zoomTier?: boolean) => void;
  /** The machine on the stage, and the one a link asked to open (`zone:target#nonce`). */ deviceKey: string | null; deviceFocus: string | null; onDevice: (key: string) => void;
  progress: Record<string, DeviceProgress>; sensorSuspect: (zoneId?: string | null) => boolean; deviceStateText: (d: Actuator) => string;
  allReadings: boolean; onAllReadings: (all: boolean) => void; expandedReading: string | null; onExpandReading: (key: string | null) => void;
  pending: Pending | null; executing: boolean; message: string; unconfirmed: Pending[]; onResume: (p: Pending) => void; /** The filled button of the box: allows the change, or looks for the result of one without an answer. */ onAllow: () => void; /** Puts the same question again, from the state now. */ onAgain: () => void; onCancel: () => void; /** Stops looking for a result that may never come. */ onGiveUp: () => void;
  onError: (message: string) => void;
  notice: ReactNode; nudge: ReactNode; privateRemote: boolean; go: ConsoleGo;
  /** Puts the column away; given where nothing else on screen leads back. */ onClose?: () => void;
}) {
  const snapshot = r.snapshot;
  const keyOf = (d: Pick<Actuator, "zoneId" | "target" | "key">) => `${d.zoneId}:${d.target ?? d.key}`;
  const devices = (snapshot?.actuators ?? []).filter((d) => !zoneId || !d.zoneId || d.zoneId === zoneId);
  const stageDevice = stage === "device" ? devices.find((d) => keyOf(d) === deviceKey) ?? null : null;
  const suspect = (d: Actuator) => d.target === "air_temperature_sensor_reset" && sensorSuspect(d.zoneId);
  const tabs: PanelTab[] = stage === "device" ? ["state", "devices", "records"] : ["state", "devices", "crop", "records"];

  /** The beds a machine reaches, as "10~18번". */
  const reach = (d: Pick<Actuator, "key" | "zoneId">) => {
    const ids = r.layout?.devices.find((x) => x.key === d.key && x.zone_id === d.zoneId)?.affected_bed_ids ?? [];
    return { ids, count: ids.length, text: bedRanges(ids.map((id) => r.layout?.beds.find((b) => b.id === id)?.label ?? "")) };
  };
  // The sensors in doubt here, each with the alert that raised it: what a person can go and check.
  const everything = useMemo(() => incidents(snapshot?.alerts ?? [], r.cases), [snapshot?.alerts, r.cases]);
  const doubts = useMemo(() => openIncidents(everything).filter(canCheck), [everything]);
  /** An alert without a zone counts for zone A, as the server counts it. */
  const doubtOf = (metric: string, zone: string | null | undefined) => doubts.find((i) => i.metric === metric && (i.zoneId ?? "zone-a") === zone) ?? null;
  const roomDoubt = (zone: string | null | undefined) => doubtOf("air_temperature_c", zone);
  const relapseOf = (zone: string | null | undefined) => { const i = roomDoubt(zone), again = i && recurrence(i, everything); return again?.action?.target === "air_temperature_sensor_reset" ? recurrenceText(again) : null; };
  const sensorDevice = devices.find((d) => d.target === "air_temperature_sensor_reset");
  const openReading = (m: Metric) => {
    const row = `${m.key}:${m.zoneId}`;
    onTab("state");
    onExpandReading(row);
    requestAnimationFrame(() => document.getElementById(`fm-reading-${row}`)?.scrollIntoView({ block: "nearest" }));
  };
  const holdOf = (d: Actuator): Hold | null => {
    const gate = snapshot && changeGate(d, snapshot, r.connected);
    if (!gate) return null;
    const text = gateText(gate, zoneLabel(d.zoneId));
    if (gate.why === "line") return {
      text,
      // The notice over the panel has the same button while it stands.
      act: notice ? undefined : <button type="button" className="con-link" onClick={() => void r.refresh()}>{L("다시 받기", "Try again")}</button>,
      wide: { text: L("값을 받지 못하고 있습니다.", "No readings are arriving.") },
    };
    if (gate.why !== "hold") return { text };
    const { metric, zoneWide } = gate.hold;
    if (zoneWide) return {
      text,
      act: sensorDevice && sensorDevice !== d ? <button type="button" className="con-link" onClick={() => onDevice(keyOf(sensorDevice))}>{L("온도 센서 점검으로", "Go to the temperature sensor")}</button> : undefined,
      wide: { text: L("재배실 온도 센서 경보 때문입니다.", "The room temperature sensor has an alert.") },
    };
    return { text, act: metric && <button type="button" className="con-link" onClick={() => openReading(metric)}>{L(`${metric.label} 보기`, `See ${term(metric.label)}`)}</button> };
  };
  const zoneHold = devices.map(holdOf).find((h) => h?.wide) ?? null;

  const isAsked = (d: Actuator) => !!pending && pending.draft.target === d.target && pending.draft.zoneId === d.zoneId;
  /** Where the review was asked for: the machine, and how far the column stood. */
  const asker = useRef<{ key: string; tops: number[] } | null>(null);
  const scrollers = () => [panelRef.current, panelRef.current?.closest<HTMLElement>(".con-panel") ?? null];
  const change = (d: Actuator, listed = false) => {
    const at = reach(d), hold = holdOf(d), asked = isAsked(d);
    const recent = lastChange(r.approvals, d.target, d.zoneId);
    // Where this machine's own change stands; another machine's recovery is not shown here, and one under review says it in its own box.
    const step = asked ? 0 : changeStep(recent);
    // A sensor in doubt is looked at first: the check comes before the recalibration it may make needless.
    const doubt = d.target === "air_temperature_sensor_reset" ? roomDoubt(d.zoneId) : null;
    return (
      <div data-change={keyOf(d)}>
        <RepairControl farmId={r.farmId} instanceId={keyOf(d)} fault={d.health === "fault"} onChanged={r.refresh} />
        {doubt && !asked && <FieldCheck key={doubt.id} farmId={r.farmId} incident={doubt} metric={snapshot?.metrics.find((x) => x.key === "air_temperature_c" && x.zoneId === d.zoneId) ?? null} before={null} />}
        <DeviceChange
          key={d.key}
          device={d}
          zone={zoneLabel(d.zoneId)}
          beds={at.text}
          bedCount={at.count}
          stale={!r.connected || d.health === "offline"}
          progress={progress[d.key]}
          hold={hold && (listed && hold.wide ? hold.wide.text : hold.text)}
          holdAct={hold?.act}
          last={recent}
          relapse={d.target === "air_temperature_sensor_reset" ? relapseOf(d.zoneId) : null}
          track={step > 0 && <ChangeTrack step={step} outcome={recent?.verification?.outcome} />}
          reviewing={asked}
          aside={!!pending && !asked}
          waiting={executing && !asked}
          onReview={(v, note) => {
            asker.current = { key: keyOf(d), tops: scrollers().map((el) => el?.scrollTop ?? 0) };
            try { onReview({ ...manualDraft(d, v), rationale: note.trim() || NO_REASON }); } catch (e) { onError(e instanceof Error ? e.message : String(e)); }
          }}
        />
      </div>
    );
  };

  // The review closed. Called off, the machine it came from is where it was, ready for another value; done or refused, the answer stands at the top.
  const reviewed = useRef(pending);
  useEffect(() => {
    const was = reviewed.current;
    reviewed.current = pending;
    const body = panelRef.current;
    if (!was || pending || !body) return;
    const from = asker.current;
    asker.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const go = from && !message ? body.querySelector<HTMLElement>(`[data-change="${CSS.escape(from.key)}"] [data-go]`) : null;
    go?.focus({ preventScroll: true });
    if (go && document.activeElement === go) scrollers().forEach((el, i) => el?.scrollTo({ top: from!.tops[i] }));
    else body.focus({ preventScroll: true });
  }, [pending, message]); // eslint-disable-line react-hooks/exhaustive-deps

  // A review belongs to the place it was opened at. Walking on to where that machine is not puts it away; a request without an answer stays in the list of those.
  const spot = `${zoneId}|${stageDevice ? keyOf(stageDevice) : ""}`;
  const reviewSpot = useRef({ id: "", spot: "" });
  useEffect(() => {
    if (!pending) return;
    if (reviewSpot.current.id !== pending.requestId) { reviewSpot.current = { id: pending.requestId, spot }; return; }
    const here = pending.draft.zoneId === zoneId && (!stageDevice || isAsked(stageDevice));
    if (reviewSpot.current.spot !== spot && !here && !executing) onCancel();
  }, [pending, spot, executing]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasRange = (key: string) => thresholds.some((t) => t.metric === key);
  const readings = (list: Metric[], first: Metric[], named = true) => (
    <ReadingList
      named={named}
      metrics={list}
      first={first}
      snapshot={snapshot}
      thresholds={thresholds}
      ranges={r.lists.ranges}
      connected={r.connected}
      zoneLabel={zoneLabel}
      expanded={expandedReading}
      onToggle={onExpandReading}
      all={allReadings}
      onAll={onAllReadings}
      devicesOf={(m) => relatedDeviceTargets(m.key)
        .map((target) => actuatorForControl(snapshot?.actuators ?? [], target, m.zoneId ?? zoneId))
        .filter((d): d is NonNullable<typeof d> => Boolean(d))
        .map((d) => ({ key: keyOf(d), label: deviceShortLabel(d.target, d.label), onOpen: () => onDevice(keyOf(d)) }))}
      extraOf={(m, ranged) => {
        // The room-temperature sensor has a place of its own among the machines, with this check in it.
        const doubt = m.key === "air_temperature_c" && sensorDevice ? null : doubtOf(m.key, m.zoneId);
        return (
          <>
            {doubt && <FieldCheck key={doubt.id} farmId={r.farmId} incident={doubt} metric={m} before={recurrence(doubt, everything)} />}
            <MetricReferenceBox farmId={r.farmId} metricKey={m.key} hasFarmRange={ranged} onOpen={onReader} />
          </>
        );
      }}
      onChart={(m) => go.section("climate", { m: m.key })}
    />
  );

  const harvest = cycle ? harvestState(cycle) : null;
  // What the tier may give, reckoned as on the forecast of the crop screen.
  const part = cycle ? partKey(cycle.harvest_part) : "", expected = cycle && expectedKg(cycle, r.cycles, readChoice(kept.get(choiceKey(r.farmId))));
  const expect = expected && {
    label: isRepeat(part) ? L("한 번 딸 때 예상", "Expected at one cut") : L("예상 수확량", "Expected harvest"), amount: kgRange(expected.kg), basis: weightText(expected.weight, part),
    onOpen: () => go.section("crops", { v: "forecast", p: part }),
  };
  // A machine that is not well is said here too, even before an alert says so.
  const downText = unwellText(devices.map((d) => ({ name: deviceShortLabel(d.target, d.label), health: d.health })));
  const zoneFlag = zoneTone !== "ok" || !!downText, zoneSaid = zoneTone === "ok" && downText ? downText : zoneStatus;
  const zoneMark = zoneTone === "ok" && downText ? "attention" as const : zoneTone;
  const shut = onClose && <button type="button" className="con-btn is-icon con-panel-shut" aria-label={L("닫기", "Close")} title={L("닫기", "Close")} onClick={onClose}><FarmIcon name="close" /></button>;
  const head = stageDevice ? (() => {
    const level = deviceLevel(stageDevice), bad = (!!stageDevice.health && stageDevice.health !== "normal") || suspect(stageDevice);
    return (
      <PanelHead
        title={deviceName(stageDevice.target, stageDevice.label)}
        level="strong"
        tone={bad ? "attention" : level.on && r.connected ? "run" : "off"}
        state={suspect(stageDevice) ? L("센서 확인", "Check sensor") : machineText(stageDevice.health, stageDevice.target === "air_temperature_sensor_reset" ? r.connected ? L("수신 중", "Receiving") : L("수신 끊김", "Disconnected") : capital(deviceWords(stageDevice)))}
        note={r.connected ? zoneLabel(stageDevice.zoneId) : L(`${zoneLabel(stageDevice.zoneId)}, 마지막 보고`, `${zoneLabel(stageDevice.zoneId)}, last report`)}
      >{shut}</PanelHead>
    );
  })() : bed ? (
    <PanelHead
      title={title}
      level="strong"
      tone={harvest?.tone === "warn" ? "attention" : cycle ? "ok" : "off"}
      state={cycle ? term(cycle.cultivar || cycle.crop) : r.cyclesState === "ready" ? L("빈 단", "Empty tier") : L(`재배 기록 ${unreadWord(r.cyclesState)}`, `Crop records ${unreadWord(r.cyclesState).toLowerCase()}`)}
      note={cycle ? <>{L(`남은 ${cycle.remaining_count}포기`, `${cycle.remaining_count} plants left`)}{harvest && harvestIsNear(harvest) && <>{", "}<b className={harvest.tone === "warn" ? "is-attention" : undefined}>{harvestPhrase(harvest)}</b></>}{tab === "state" && (harvest?.phase === "now" || harvest?.phase === "past") && <>{" "}<button type="button" className="con-link" onClick={() => onTab("crop")}>{L("수확 기록", "Record harvest")}</button></>}</> : null}
      line={zoneFlag ? <button type="button" className="con-link" onClick={() => zoneId && go.zone(zoneId)}>{L(`${zoneLabel(zoneId)} 공용: ${zoneSaid}`, `Shared in ${zoneLabel(zoneId)}: ${zoneSaid}`)}</button> : null}
      lineTone={zoneMark}
    >
      {selection && (
        <div className="con-panel-nav" role="group" aria-label={L("이웃 베드", "Neighboring beds")}>
          <button type="button" className="con-btn" aria-disabled={!prevBed || undefined} aria-label={prevBed ? L(`이전: ${prevBed.label}`, `Previous: ${place(prevBed.label)}`) : L("이전 베드 없음", "No previous bed")} onClick={() => prevBed && onSelect({ bedId: prevBed.id, tier: selection.tier })}><FarmIcon name="chevron" />{prevBed ? bedNo(prevBed.label) : ""}</button>
          <button type="button" className="con-btn" aria-disabled={!nextBed || undefined} aria-label={nextBed ? L(`다음: ${nextBed.label}`, `Next: ${place(nextBed.label)}`) : L("다음 베드 없음", "No next bed")} onClick={() => nextBed && onSelect({ bedId: nextBed.id, tier: selection.tier })}>{nextBed ? bedNo(nextBed.label) : ""}<FarmIcon name="chevron" /></button>
        </div>
      )}
    </PanelHead>
  ) : (
    <PanelHead title={title} tone={zoneMark} state={zoneFlag ? zoneSaid : L("경보 없음", "No alerts")} note={(() => { const n = r.layout?.beds.filter((b) => b.zone_id === zoneId).length ?? 0; return n ? L(`베드 ${n}개, 설비 ${devices.length}대`, `${n} beds, ${devices.length} devices`) : null; })()}>{shut}</PanelHead>
  );

  /** The record of what a machine moves, for its last change. A sensor in doubt counts up to where the doubt began. */
  const pastReadings = ({ target, zoneId: zone }: ControlDraft) => readingsOf(target).flatMap((key) => {
    const m = snapshot?.metrics.find((x) => x.key === key && x.zoneId === zone);
    if (!m || !zone) return [];
    const samples = history(snapshot, zone, key), doubt = sensorInDoubt(m, snapshot?.alerts);
    return [{ name: metricName(key) ?? term(m.label), unit: m.unit === "%" || m.unit === "°C" ? m.unit : m.unit && m.unit !== "pH" ? ` ${m.unit}` : "", digits: metricPrecision(key), samples, doubtSince: doubt ? openIncidents(everything).find((i) => i.kind === "sensor_health" && i.zoneId === zone && i.metric === key)?.openedAt ?? samples[0]?.time ?? null : null }];
  });
  /** The change under review, against the machine as it is now. */
  const review = (() => {
    if (!pending) return null;
    const { draft } = pending, d = actuatorForControl(snapshot?.actuators ?? [], draft.target, draft.zoneId);
    const sensor = draft.target === "air_temperature_sensor_reset", once = d?.capability?.mcpAction === "start_irrigation_cycle";
    const gate = snapshot && changeGate(d, snapshot, r.connected);
    const at = d ? reach(d) : null, planted = !sensor && at?.count && r.layout && r.cyclesState === "ready" ? plantedText(cropRows(r.layout, r.cycles), at.ids) || L("없음", "None") : null;
    const last = lastChange(r.approvals, draft.target, draft.zoneId), relapse = sensor ? relapseOf(draft.zoneId) : null;
    const before = sensor ? (sensorSuspect(draft.zoneId) ? L("센서 확인", "Check sensor") : r.connected ? L("수신 중", "Receiving") : L("수신 끊김", "Disconnected"))
      : d ? capital(deviceWords(d)) : draft.beforeState === null || draft.beforeState === undefined ? L("보고 없음", "No report") : capital(stateWord(draft.target, draft.beforeState));
    const after = once && draft.value === true ? L("관수 1회", "One irrigation") : capital(stateWord(draft.target, draft.value));
    return {
      device: deviceName(draft.target, d?.label ?? L("설비", "Equipment")), zone: zoneLabel(draft.zoneId), before, after,
      facts: [
        ...(sensor ? [] : [{ name: L("닿는 베드", "Beds it reaches"), text: !at ? L("범위 확인 필요", "To be confirmed") : at.count ? L(`${at.text} (${at.count}개)`, `${at.text} (${at.count})`) : L("없음", "None") }]),
        ...(planted ? [{ name: L("그 베드의 작물", "Growing there"), text: planted }] : []),
        ...(sensor && last?.createdAtIso ? [{ name: L("마지막 재보정", "Last recalibration"), text: `${shortStamp(last.createdAtIso)}, ${L(changeResult(last).word, changeResult(last).word.toLowerCase())}` }] : []),
        // Without an answer it is not known which change was the last.
        ...(!sensor && last && !pending.uncertain ? [{ name: L("마지막 변경", "Last change"), ...pastChange(last, r.approvals, pastReadings(draft)) }] : []),
        ...(!last && !pending.uncertain && r.recordsState !== "ready" ? [{ name: L("마지막 변경", "Last change"), text: r.recordsState === "failed" ? L("받지 못함", "Not received") : L("받는 중", "Loading") }] : []),
        ...(relapse ? [{ name: L("재발", "Recurrence"), text: relapse }] : []),
        { name: L("이유", "Reason"), text: reasonText(farmWords(draft.rationale, zoneLabel)) },
      ],
      moved: snapshot && !pending.uncertain ? changedSince(pending.revision, deviceRevision(d, snapshot), draft.target) : [],
      // A result can be looked for while the zone is on hold: nothing is sent for that.
      blocked: !r.connected ? L("값을 받지 못하고 있습니다. 다시 받으면 이어서 할 수 있습니다.", "No readings are arriving. You can go on once they do.")
        : pending.uncertain ? null : gate && gateText(gate, zoneLabel(draft.zoneId)),
      // One on record without an answer is allowed again to have it ended, even where the machine already stands as asked.
      already: !sensor && !once && before === after && !unconfirmed.some((p) => p.requestId === pending.requestId),
      stale: !r.connected || d?.health === "offline",
    };
  })();
  const related = stageDevice ? metrics.filter((m) => relatedDeviceTargets(m.key).includes(stageDevice.target as never) || (stageDevice.target === "air_temperature_sensor_reset" && m.key === "air_temperature_c")) : [];
  const stageName = stageDevice ? deviceName(stageDevice.target, stageDevice.label) : "", relatedTitle = L(`${stageName}${josa(stageName, "과", "와")} 관련된 값`, "Related readings");
  const here = brief.filter((i) => i.anchor && i.anchor.zoneId === zoneId && (i.anchor.kind !== "bed" || i.anchor.bedId === bed?.id) && (i.anchor.kind !== "camera" || !i.anchor.bedId || i.anchor.bedId === bed?.id));
  const grown = zoneId ? r.cycles.filter((c) => r.layout?.beds.find((b) => b.id === c.bed_id)?.zone_id === zoneId) : r.cycles;
  const planned = plannedHarvests(grown).map((c) => ({ c, s: harvestState(c) })).sort((a, b) => byHarvest(a.s, b.s));
  const undated = grown.filter((c) => c.status === "growing" && !c.planned_harvest_from);
  const scheduleOf = zoneId ? L(`${zoneLabel(zoneId)} 수확 일정`, `${zoneLabel(zoneId)} harvest schedule`) : L("농장 수확 일정", "Farm harvest schedule");
  const bedName = (id: string) => place(r.layout?.beds.find((b) => b.id === id)?.label ?? "");
  const cropRow = (c: CropCycle, text: string, dates: string, tone?: string) => (
    <button key={c.id} type="button" className="con-line" onClick={() => go.harvest(c.bed_id, c.tier)}>
      <span><b>{L(`${bedName(c.bed_id)} ${c.tier}단`, `${bedName(c.bed_id)}, tier ${c.tier}`)}</b><small>{L(`${term(c.cultivar || c.crop)}, 남은 ${c.remaining_count}포기`, `${term(c.cultivar || c.crop)}, ${c.remaining_count} left`)}</small></span>
      <span className="is-end"><b className={tone === "warn" ? "is-attention" : undefined}>{text}</b><small>{dates}</small></span>
    </button>
  );
  const [allChanges, setAllChanges] = useState(false);
  const changes = r.approvals.filter((a) => (!zoneId || a.zoneId === zoneId) && (!stageDevice || a.target === stageDevice.target));
  /** One card per fault, as everywhere else: a sensor that set off two rules is one thing to deal with. */
  const faults = incidents([], r.cases.filter((c) => !zoneId || !c.zoneId || c.zoneId === zoneId));
  const standing = faults.filter((i) => i.open), over = faults.filter((i) => !i.open);

  return (
    <aside className="con-panel" aria-label={L("농장 작업 패널", "Farm work panel")} hidden={hidden}>
      {head}
      {bed && selection && (
        <TierPicker bedLabel={bed.label} tiers={bed.tiers.map((t) => t.tier)} cycles={r.cycles.filter((c) => c.bed_id === bed.id)} read={r.cyclesState} selected={selection.tier} onPick={(tier) => onSelect({ bedId: bed.id, tier }, true)} />
      )}
      <PanelTabs label={L("작업 단계", "Work steps")} tabs={tabs.map((id) => ({ id, text: tabText(id) }))} tab={tab} idOf={(id) => `tab-${id}`} controls={(id) => `panel-${id}`} onTab={onTab} dataTab />
      <div className="con-panel-body" ref={panelRef} tabIndex={-1}>
        {notice}
        {!pending && unconfirmed.length > 0 && (
          <section className="con-unsure" aria-label={L("변경 결과 확인 필요", "Change results to check")}>
            <strong>{L(`결과를 아직 모르는 변경 ${unconfirmed.length}건`, `${unconfirmed.length} change${unconfirmed.length === 1 ? "" : "s"} with no result yet`)}</strong>
            {unconfirmed.map((p) => {
              const name = actuatorForControl(snapshot?.actuators ?? [], p.draft.target, p.draft.zoneId)?.label;
              return <button key={p.requestId} type="button" className="con-btn" onClick={() => onResume(p)}>{L(`${zoneLabel(p.draft.zoneId)} ${name ?? "설비"} 결과 확인`, `Check result: ${name ? term(name) : "Equipment"}, ${zoneLabel(p.draft.zoneId)}`)}</button>;
            })}
          </section>
        )}
        {review && pending && (
          <ConfirmChange
            key={`${pending.requestId}:${pending.round ?? 0}`}
            title={L("변경 내용 확인", "Review change")}
            {...review}
            track={<ChangeTrack step={executing || pending.uncertain ? 3 : 1} told />}
            uncertain={!!pending.uncertain}
            busy={executing}
            // Refused at the press for what now stands under it as well: said once.
            message={message === review.blocked ? "" : message}
            demo={replaying() ? demoLine() : null}
            preview={!pending.uncertain && <ControlPreviewBox farmId={r.farmId} draft={pending.draft} connected={r.connected} metrics={(snapshot?.metrics ?? []).filter((m) => m.zoneId === pending.draft.zoneId)} doubtful={(m) => sensorInDoubt(m, snapshot?.alerts)} />}
            tag={<ModuleTag id="gate" live={pending.uncertain ? L("응답을 받지 못한 요청입니다. 처리 기록에서 같은 요청 번호를 찾아 결과를 보이고, 없으면 다시 묻습니다. 스스로 다시 보내지 않습니다.", "This request got no reply. Its number is looked up in the records and the result shown; if it is not there, you are asked again. It is never sent again by itself.") : L("'변경 허용'을 누르는 순간 장치와 경보 상태를 다시 읽고, 이 화면을 연 뒤 달라졌으면 실행하지 않습니다.", "Pressing 'Allow change' rereads device and alert status. If anything changed since this screen opened, nothing runs.")} />}
            onAllow={onAllow}
            onAgain={onAgain}
            onCancel={onCancel}
            onGiveUp={pending.uncertain && pending.refused ? onGiveUp : undefined}
          />
        )}

        <section role="tabpanel" id="panel-state" aria-labelledby="tab-state" hidden={tab !== "state"}>
          {here.length > 0 && (
            <AiBrief compact title={L("AI 판단", "AI judgment")} items={here.slice(0, 2)} advice={advice} active={null} watched="" onHover={() => undefined} onGo={onBrief} onAsk={onAsk} onDraft={onReview} zoneLabel={zoneLabel} onOpenSources={onReader} />
          )}
          {feed && <BedCamera farmId={r.farmId} feed={feed} onOpen={() => go.camera(feed.id)} />}
          <h3 className="con-panel-h">{stageDevice ? related.length ? relatedTitle : L("같은 구역 측정값", "Readings in this zone") : L("측정값", "Readings")}{metrics.length > 0 && <small>{r.connected ? unreadText("ranges", r.lists.ranges) || readingCountsText(readingCounts(related.length ? related : metrics, hasRange)) : L(`${shortStamp(latestObservedAt(metrics))}에 받은 마지막 값`, `Last received ${shortStamp(latestObservedAt(metrics))}`)}</small>}</h3>
          {readings(metrics, related.length ? related : keyReadings(metrics))}
          {metrics.length > 0 && <p className="con-panel-note">{zoneId ? L(`${zoneLabel(zoneId)}이 함께 쓰는 센서 값이며, 베드마다 잰 값이 아닙니다.`, `Sensors shared by ${zoneLabel(zoneId)}; not measured per bed.`) : L("농장 전체 값입니다.", "Values for the whole farm.")}</p>}
          <BalancePanel indicator={snapshot?.derivedIndicators.find((i) => i.zoneId === zoneId)} zoneMetrics={metrics.map((m) => (sensorInDoubt(m, snapshot?.alerts) ? { ...m, quality: "suspect" } : m))} connected={r.connected} />
        </section>

        <section role="tabpanel" id="panel-devices" aria-labelledby="tab-devices" hidden={tab !== "devices"}>
          {visited.includes("devices") && (
            <>
              {stageDevice && <div className="con-dev-stage" data-focused>{change(stageDevice)}</div>}
              {stageDevice && related.length > 0 && (
                <>
                  <h3 className="con-panel-h">{relatedTitle}</h3>
                  {readings(related, related, false)}
                </>
              )}
              <h3 className="con-panel-h">{stageDevice ? L("같은 구역 다른 설비", "Other equipment in this zone") : L(`${zoneLabel(zoneId)} 설비`, `Equipment in ${zoneLabel(zoneId)}`)}</h3>
              {bed && !stageDevice && <p className="con-panel-note is-top">{L(`${zoneLabel(zoneId)}이 함께 쓰는 설비입니다. 바꾸면 닿는 베드가 모두 바뀝니다.`, `Shared by ${zoneLabel(zoneId)}. A change affects every bed it reaches.`)}</p>}
              {!stageDevice && zoneHold && <div className="con-hold is-zone" role="status"><b>{L("지금은 바꿀 수 없습니다", "Changes are on hold")}</b><span>{zoneHold.text}</span>{zoneHold.act}</div>}
              <div className="con-devs">
                {devices.filter((d) => d !== stageDevice).map((d) => {
                  const key = keyOf(d), focused = deviceFocus?.startsWith(`${key}#`) ?? false;
                  const level = deviceLevel(d), warn = (!!d.health && d.health !== "normal") || suspect(d);
                  return (
                    <details key={focused ? deviceFocus! : key} data-focused={focused || undefined} open={focused || undefined}>
                      <summary>
                        <i className={level.on && d.target !== "air_temperature_sensor_reset" ? "is-on" : undefined}><FarmIcon name={deviceIcon(d.target)} /></i>
                        <span>{deviceShortLabel(d.target, d.label)}</span>
                        <em className={warn ? "is-warn" : undefined}>{deviceStateText(d)}</em>
                        <FarmIcon name="chevron" />
                      </summary>
                      {change(d, true)}
                    </details>
                  );
                })}
              </div>
              {!snapshot?.actuators.length && <p className="con-panel-none">{L("연결된 설비 정보를 기다리고 있습니다.", "Waiting for connected equipment information.")}</p>}
            </>
          )}
        </section>

        {stage !== "device" && (
          <section role="tabpanel" id="panel-crop" aria-labelledby="tab-crop" hidden={tab !== "crop"}>
            {visited.includes("crop") && (
              <>
                {cycle && <HarvestTimeline cycle={cycle} expect={expect} />}
                {selection ? (
                  <CropEditor key={selectionKey(selection)} farm={farm} selection={selection} cycle={cycle} layout={r.layout} cycles={r.cycles} allowRemote={privateRemote} read={r.cyclesState} onSave={r.refreshCrops} />
                ) : (
                  <p className="con-panel-none">{L("베드와 단을 고르면 재배와 수확을 기록할 수 있습니다.", "Choose a bed and tier to record crops and harvests.")}</p>
                )}
                {cycle && <HarvestGuideBox key={cycle.id} farmId={r.farmId} cycleId={cycle.id} onOpen={onReader} />}
                <details className="con-fold" open={!selection || undefined}>
                  <summary>{r.cyclesState === "ready" ? L(`${scheduleOf} ${planned.length}건${undated.length ? `, 예정일 없음 ${undated.length}건` : ""}`, `${scheduleOf}: ${planned.length} dated${undated.length ? `, ${undated.length} with no date` : ""}`) : scheduleOf}</summary>
                  <div className="con-lines">
                    {planned.map(({ c, s }) => cropRow(c, s.text, shortPeriod(c.planned_harvest_from ?? null, c.planned_harvest_to ?? null), s.tone))}
                    {undated.map((c) => cropRow(c, L("예정일 없음", "No date"), ""))}
                  </div>
                  {!planned.length && !undated.length && <p className="con-panel-none">{unreadText("crops", r.cyclesState) || L("재배 중인 단이 없습니다.", "Nothing is growing.")}</p>}
                  <button type="button" className="con-link" onClick={() => go.section("crops", { v: "schedule" })}>{L("재배 화면에서 보기", "See the crop screen")}</button>
                </details>
              </>
            )}
          </section>
        )}

        <section role="tabpanel" id="panel-records" aria-labelledby="tab-records" hidden={tab !== "records"}>
          {visited.includes("records") && (
            <>
              <h3 className="con-panel-h">{bed || stageDevice ? L(`${zoneLabel(zoneId)} 경보 처리`, `Alert handling in ${zoneLabel(zoneId)}`) : L("경보 처리", "Alert handling")}</h3>
              {standing.map((i) => <CaseCard key={i.id} incident={i} farmId={r.farmId} />)}
              {over.length > 0 && (
                <details className="con-fold" open={!standing.length || undefined}>
                  <summary>{L(`풀린 경보 ${over.length}건`, `Cleared alerts (${over.length})`)}</summary>
                  {over.map((i) => <CaseCard key={i.id} incident={i} farmId={r.farmId} />)}
                </details>
              )}
              {!faults.length && <p className="con-panel-none">{unreadText("cases", r.lists.cases) || L("경보 처리 기록이 없습니다.", "No alert handling records.")}</p>}
              <h3 className="con-panel-h">{stageDevice ? L("이 설비의 변경", "Changes to this device") : bed ? L(`${zoneLabel(zoneId)} 설비 변경`, `Equipment changes in ${zoneLabel(zoneId)}`) : L("설비 변경", "Equipment changes")}</h3>
              <div className="con-lines">
                {(allChanges ? changes : changes.slice(0, CHANGES_SHOWN)).map((a) => {
                  const when = a.executedAt ?? a.createdAtIso;
                  const ended = changeResult(a);
                  const series = a.executionStatus === "applied_to_simulator" && when && a.zoneId ? seriesForTarget(a.target) : null;
                  // That it was applied is the row's own last word; anything else has more to say.
                  const more = changeNote(a);
                  return (
                    <details key={a.id} className="con-fold is-change">
                      <summary>
                        <span><b>{changeText(a.target, askedValue(a), a.device)}</b><small>{a.createdAtIso ? shortStamp(a.createdAtIso) : a.createdAt}{!zoneId && a.zoneId ? `, ${zoneLabel(a.zoneId)}` : ""}</small></span>
                        <em className={ended.tone === "attention" || ended.tone === "danger" ? "is-warn" : undefined}>{ended.word}</em>
                      </summary>
                      {more && <p className="con-panel-note">{more}</p>}
                      {series && <EffectChart points={snapshot?.telemetryByZone[a.zoneId!] ?? []} at={when!} series={series} stretch={stretchOf(a, r.approvals)} />}
                      {!more && !series && <p className="con-panel-note">{L("이 변경 앞뒤로 비교할 값이 없습니다.", "No readings to compare around this change.")}</p>}
                    </details>
                  );
                })}
              </div>
              {changes.length > CHANGES_SHOWN && <button type="button" className="con-panel-more" aria-expanded={allChanges} onClick={() => setAllChanges((v) => !v)}>{allChanges ? L("줄이기", "Show fewer") : L(`나머지 변경 ${changes.length - CHANGES_SHOWN}건`, `${changes.length - CHANGES_SHOWN} more changes`)}</button>}
              {!changes.length && <p className="con-panel-none">{unreadText("changes", r.lists.changes) || L("설비 변경 기록이 없습니다.", "No equipment changes on record.")}</p>}
              <button type="button" className="con-link" onClick={() => go.section("log", zoneId ? { z: zoneId } : {})}>{L("기록 화면에서 모두 보기", "See everything in the log")}</button>
              <StoredRecords runtime={r} />
            </>
          )}
        </section>
      </div>
      {/* Below what is being read, so nothing moves when it comes; a review is not interrupted. */}
      {!pending && nudge}
    </aside>
  );
}

/** Every stored record of work, found by kind, place and day. Read when it is first opened. */
function StoredRecords({ runtime: r }: { runtime: FarmRuntime }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="con-fold" onToggle={(e) => { if (e.currentTarget.open) setOpened(true); }}>
      <summary>{L("작업 기록 찾기", "Find work records")}</summary>
      {opened && <HistoryBrowser key={r.farmId} farmId={r.farmId} layout={r.layout} />}
    </details>
  );
}

/** The AI's one word about something urgent somewhere else, under the open panel. */
export function NudgeNote({ item, zoneLabel, onGo, onAsk, onClose }: { item: BriefItem; zoneLabel: (id: string) => string; onGo: () => void; onAsk?: () => void; onClose: () => void }) {
  return (
    <div className={`con-nudge is-${item.tone}`} role="status">
      <p><strong><AiMark />{placedWhat(item, zoneLabel)}</strong><span>{reasonParts(item.why).lead}</span></p>
      <button type="button" className="con-nudge-close" aria-label={L("알림 닫기", "Dismiss")} onClick={onClose}><FarmIcon name="close" /></button>
      <div>
        <button type="button" className="con-btn" onClick={onGo}>{item.todo}</button>
        {onAsk && <button type="button" className="con-btn" onClick={onAsk}>{L("AI에게 묻기", "Ask AI")}</button>}
      </div>
    </div>
  );
}
