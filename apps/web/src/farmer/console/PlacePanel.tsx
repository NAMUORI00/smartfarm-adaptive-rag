import "./panel.css";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { CropCycle } from "../../farm-spatial";
import type { Alert, CultivationStrategyThreshold, DashboardSnapshot, Metric } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { L, place, term } from "../i18n";
import { metricPrecision } from "../sensor-links";
import { readingValue } from "../SensorReadings";
import { stamp } from "../time-format";
import { observationIssue } from "../workspace-state";
import { Spark } from "./charts";
import { harvestIsNear, harvestState } from "./harvest";
import { readingName } from "./climate-model";
import { aheadText, outlook } from "./outlook";
import { unreadWord } from "./record-state";
import type { ReadState } from "./record-state";
import { change, history, leadRows, reading, recordText } from "./readings";
import type { Reading } from "./readings";
import { endsAtReply } from "./work-change";
import { useAnswer } from "./work-press";

/**
 * The column beside the plan or the 3D stage while one place is open: a zone,
 * a bed's tier or a machine. These are its parts; what they do is wired in
 * FarmerWorkspace.
 */

/** Over a bed, a machine or, on a phone, a zone: where this is, each step back, and how it is drawn. */
export function PlaceBar({ trail, name, children }: { trail: { label: string; onGo: () => void }[]; name: string; children?: ReactNode }) {
  return (
    <div className="con-place">
      <nav aria-label={L("지금 위치", "Where this is")}>
        <ol>
          {/* A phone keeps the nearest step only, so the name after it has its room: the first one is in the bar at the bottom. */}
          {trail.map((step, i) => <li key={step.label} className={i > 0 && i === trail.length - 1 ? "is-near" : undefined}><button type="button" onClick={step.onGo}>{(i === 0 || i === trail.length - 1) && <FarmIcon name="back" />}{step.label}</button></li>)}
          <li aria-current="page"><h2>{name}</h2></li>
        </ol>
      </nav>
      {children && <div className="con-place-tools">{children}</div>}
    </div>
  );
}

export function PanelHead({ title, level = "h2", tone, state, note, line, lineTone = "ok", children }: {
  title: string; /** h2 on a zone; under the 3D stage the place line already carries the heading. */ level?: "h2" | "strong";
  tone: "ok" | "attention" | "danger" | "run" | "off"; state: string; note?: ReactNode;
  /** A second line that belongs to somewhere else, such as the zone's alert on a bed's head. */ line?: ReactNode; lineTone?: "ok" | "attention" | "danger"; children?: ReactNode;
}) {
  const Title = level;
  return (
    <header className="con-panel-head">
      <Title className="con-panel-title">{title}</Title>
      {children}
      <div>
        <p className="con-panel-state"><i className={`con-lamp is-${tone}`} aria-hidden="true" /><b className={tone === "danger" || tone === "attention" ? `is-${tone}` : undefined}>{state}</b>{note && <span>{note}</span>}</p>
        {line && <p className="con-panel-line"><i className={`con-lamp is-${lineTone}`} aria-hidden="true" />{line}</p>}
      </div>
    </header>
  );
}

/** The bed's four tiers in the order they stand, top first, each with what grows there. */
export function TierPicker({ bedLabel, tiers, cycles, read, selected, onPick }: {
  bedLabel: string; tiers: number[]; cycles: CropCycle[]; /** Whether the crop records have come: no tier is called empty before. */ read: ReadState; selected: number; onPick: (tier: number) => void;
}) {
  return (
    <div className="con-tiers" role="group" aria-label={L(`${bedLabel} 단 고르기`, `Choose a tier of ${place(bedLabel)}`)}>
      {[...tiers].sort((a, b) => b - a).map((tier) => {
        const c = cycles.find((v) => v.tier === tier && v.status === "growing");
        const due = c ? harvestState(c) : null;
        const crop = c ? L(`${term(c.cultivar || c.crop)} ${c.remaining_count}포기`, `${term(c.cultivar || c.crop)}, ${c.remaining_count} left`) : unreadWord(read) || L("빈 단", "Empty");
        return (
          <button key={tier} type="button" className={c ? "is-planted" : undefined} aria-pressed={selected === tier} onClick={() => onPick(tier)}>
            <b>{L(`${tier}단`, `Tier ${tier}`)}</b>
            <span>{crop}</span>
            {due && harvestIsNear(due) && <em className={`is-${due.tone}`}>{due.text}</em>}
          </button>
        );
      })}
    </div>
  );
}

/** Tabs of the column. Arrow keys move between them, as in every tab list. */
export function PanelTabs<T extends string>({ label, tabs, tab, idOf, controls, onTab, dataTab = false }: {
  label: string; tabs: { id: T; text: string; count?: number }[]; tab: T; idOf: (id: T) => string; controls: (id: T) => string; onTab: (id: T) => void; dataTab?: boolean;
}) {
  return (
    <div className="con-tabs" role="tablist" aria-label={label} onKeyDown={(e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      const at = tabs.findIndex((t) => t.id === tab);
      const next = e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : tabs[(at + step + tabs.length) % tabs.length];
      onTab(next.id);
      requestAnimationFrame(() => document.getElementById(idOf(next.id))?.focus());
    }}>
      {tabs.map((t) => (
        <button key={t.id} type="button" id={idOf(t.id)} data-tab={dataTab ? t.id : undefined} role="tab" tabIndex={tab === t.id ? 0 : -1} aria-selected={tab === t.id} aria-controls={controls(t.id)} onClick={() => onTab(t.id)}>
          {t.text}{!!t.count && <em className="con-tabs-count">{t.count}</em>}
        </button>
      ))}
    </div>
  );
}

const qualityLabel = (q: NonNullable<Metric["quality"]>): string => ({
  good: L("양호", "Good"), suspect: L("의심", "Suspect"), bad: L("불량", "Bad"), stale: L("오래됨", "Stale"), missing: L("누락", "Missing"),
})[q];

/** What stands under a reading's name: its range and which side of it the value is on, or why the value is not judged. */
function verdict(r: Reading, issue: string, ranges: ReadState): string {
  const range = r.lower !== null && r.upper !== null ? L(`${r.lower}~${r.upper}`, `${r.lower} to ${r.upper}`) : r.lower !== null ? L(`${r.lower} 이상`, `${r.lower} or more`) : r.upper !== null ? L(`${r.upper} 이하`, `${r.upper} or less`) : "";
  if (r.state === "suspect") return L("센서 확인, 판단에 쓰지 않음", "Check sensor, not used");
  if (issue) return issue;
  if (r.state === "low") return L(`기준 ${range}보다 낮음`, `Below the range ${range}`);
  if (r.state === "high") return L(`기준 ${range}보다 높음`, `Above the range ${range}`);
  return range ? L(`기준 ${range} 안`, `In range ${range}`) : ranges !== "ready" ? L(`기준 ${unreadWord(ranges)}`, `Range ${unreadWord(ranges).toLowerCase()}`) : L("기준 없음", "No range set");
}

export type RelatedDevice = { key: string; label: string; onOpen: () => void };

/**
 * The zone's readings as a list: name, how it moved, the value, and what it
 * means against the farm's range. A row opens in place on when it was
 * received, what moves it, and what the growing guides say about it.
 */
export function ReadingList({ named = true, metrics, first, snapshot, thresholds, ranges, connected, zoneLabel, expanded, onToggle, all, onAll, devicesOf, extraOf, onChart }: {
  /** Its rows carry the ids a cue or a machine's hold jumps to; a second list on the same page leaves them off. */ named?: boolean;
  metrics: Metric[]; /** Rows shown before "all". */ first: Metric[]; snapshot: DashboardSnapshot | null; thresholds: CultivationStrategyThreshold[]; /** Whether the farm's ranges have come. */ ranges: ReadState; connected: boolean;
  zoneLabel: (zoneId?: string | null) => string;
  expanded: string | null; onToggle: (rowKey: string | null) => void; all: boolean; onAll: (all: boolean) => void;
  devicesOf: (metric: Metric) => RelatedDevice[]; extraOf?: (metric: Metric, ranged: boolean) => ReactNode; onChart: (metric: Metric) => void;
}) {
  const alerts: Alert[] = snapshot?.alerts ?? [];
  const rows = metrics.map((m) => ({ m, r: reading(m, thresholds, alerts, connected), issue: observationIssue(m, connected) }));
  // With the link down every row is old at once; that is said once, over the list, not in each of them.
  const asks = (x: (typeof rows)[number]) => x.r.state === "suspect" || x.r.state === "low" || x.r.state === "high" || (connected && !!x.issue);
  const { lead, rest } = leadRows(rows, { first: (x) => first.includes(x.m), asks });
  const shown = all ? [...lead, ...rest] : lead;
  if (!rows.length) return <p className="con-panel-none">{L("아직 받은 값이 없습니다.", "No readings received yet.")}</p>;
  return (
    <section className="con-rds" aria-label={L("측정값", "Readings")}>
      <ul>
        {shown.map(({ m, r, issue }) => {
          const rowKey = `${m.key}:${m.zoneId}`;
          const open = expanded === rowKey;
          const points = m.zoneId ? history(snapshot, m.zoneId, m.key) : [];
          const digits = metricPrecision(m.key);
          const value = readingValue(m).text;
          const said = verdict(r, issue, ranges);
          const hour = change(points);
          const devices = open ? devicesOf(m) : [];
          const ahead = open && connected && !issue && r.state !== "suspect" ? outlook(points, r.lower, r.upper, digits) : null;
          return (
            <li key={rowKey} id={named ? `fm-reading-${rowKey}` : undefined} className={`con-rd is-${asks({ m, r, issue }) ? "asks" : r.state} ${open ? "is-open" : ""}`}>
              <button type="button" aria-expanded={open} onClick={() => onToggle(open ? null : rowKey)}>
                <span className="con-rd-name"><b>{readingName(m.key, m.label)}</b><small>{said}</small></span>
                {r.state === "suspect" ? <span className="con-rd-gap" /> : <Spark points={points} width={64} lower={r.lower} upper={r.upper} digits={digits} />}
                <span className={`con-rd-value ${r.state === "suspect" ? "is-doubt" : ""}`}>{r.state === "suspect" && <small>{L("수신", "reads")}</small>}<b>{value}</b><small>{m.unit === "pH" ? "" : m.unit}</small></span>
                <FarmIcon name="chevron" />
              </button>
              {open && (
                <div className="con-rd-more">
                  <dl>
                    <div><dt>{L("한 시간 변화", "Over an hour")}</dt><dd>{r.state === "suspect" ? L("센서 확인 뒤 표시", "After the sensor check") : hour === null ? L("기록 부족", "Record too short") : Math.abs(hour) < 10 ** -digits / 2 ? L("변화 없음", "No change") : `${hour > 0 ? "+" : "−"}${Math.abs(hour).toFixed(digits)} ${m.unit}`}</dd></div>
                    {ahead && <div><dt>{L("지금 추세면", "At this rate")}</dt><dd>{L(`${aheadText(ahead.hours)} 뒤 ${ahead.bound === "upper" ? "상한" : "하한"} ${ahead.limit.toFixed(digits)} ${m.unit}`, `${ahead.bound === "upper" ? "upper" : "lower"} limit of ${ahead.limit.toFixed(digits)} ${m.unit} in ${aheadText(ahead.hours)}`)}</dd></div>}
                    <div><dt>{L("기록", "Record")}</dt><dd>{recordText(points)}</dd></div>
                    <div><dt>{L("수신 시각", "Received")}</dt><dd>{stamp(m.observedAt ?? null)}</dd></div>
                    <div><dt>{L("센서 품질", "Sensor quality")}</dt><dd>{m.quality ? qualityLabel(m.quality) : L("미보고", "Not reported")}</dd></div>
                    <div><dt>{L("재는 곳", "Measured for")}</dt><dd>{m.zoneId ? L(`${zoneLabel(m.zoneId)} 전체`, `All of ${zoneLabel(m.zoneId)}`) : L("농장 전체", "The whole farm")}</dd></div>
                  </dl>
                  <div className="con-rd-acts">
                    <button type="button" className="con-btn" onClick={() => onChart(m)}><FarmIcon name="trend" />{L("그래프", "Chart")}</button>
                    {devices.map((d) => <button key={d.key} type="button" className="con-btn" onClick={d.onOpen}><FarmIcon name="controls" />{d.label}</button>)}
                  </div>
                  {extraOf?.(m, r.lower !== null || r.upper !== null)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {rest.length > 0 && <button type="button" className="con-panel-more" aria-expanded={all} onClick={() => onAll(!all)}>{all ? L("줄이기", "Show fewer") : L(`나머지 측정값 ${rest.length}개`, `${rest.length} more readings`)}</button>}
    </section>
  );
}

/** "10~18번": the beds a change reaches, as ranges of neighbours. */
export function bedRanges(labels: string[]): string {
  const numbers = labels.map((l) => Number(l.match(/\d+/)?.[0])).filter(Number.isFinite).sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const n of numbers) { const last = runs[runs.length - 1]; if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]); }
  return runs.map(([a, b]) => (a === b ? L(`${a}번`, `${a}`) : L(`${a}~${b}번`, `${a} to ${b}`))).join(", ");
}

/**
 * Where a change stands, as the five things that have to happen to it. The
 * machine's reply and the recovery of the readings are two of them: a change
 * the machine took stays on the last one, and only what is known is said. A
 * change that answers no alert is over with the machine's reply.
 */
export function ChangeTrack({ step, outcome = null, told = false }: { step: number; outcome?: string | null; /** The box around it says in words where it stands. */ told?: boolean }) {
  const names = [L("값 고르기", "Set"), L("내용 확인", "Review"), L("변경 허용", "Allow"), L("장치 응답", "Reply"), L("회복 확인", "Recovery")];
  const failed = outcome === "unrecovered", over = endsAtReply(outcome);
  const said = told ? ""
    : step >= names.length ? L("회복까지 확인했습니다.", "Recovery is confirmed.")
    : failed ? L("장치는 움직였지만 값이 아직 돌아오지 않았습니다.", "The device moved, but the readings have not recovered.")
    : outcome === "recovery_pending" ? L("장치는 움직였고 값이 돌아오는지 지켜보고 있습니다.", "The device moved. Watching whether the readings recover.")
    : over ? L("관련된 경보가 없어 회복 확인은 하지 않습니다.", "No alert is linked, so there is no recovery to confirm.")
    : step === 3 ? L("장치의 응답을 기다리고 있습니다.", "Waiting for the device to reply.")
    : "";
  return (
    <div className={`con-track ${failed ? "is-failed" : ""}`}>
      <ol aria-label={L("설비 변경 순서", "Steps of the change")}>
        {names.map((name, i) => <li key={name} className={i < step ? "is-done" : i === step && !over ? "is-now" : undefined} aria-current={i === step && !over ? "step" : undefined}>{name}{i < step && <span className="con-sr">{L(" 끝남", " done")}</span>}</li>)}
      </ol>
      {said && <p role="status">{said}</p>}
    </div>
  );
}

/**
 * The change as it will be made, before anyone allows it: what stands now,
 * what it becomes, and what belongs to the decision. When the machine or its
 * alerts moved while this was open, it says what moved and asks to be looked at
 * again. It takes the focus once, when it opens, and gives it back to what
 * opened it when that is still there; the panel finds the machine otherwise.
 * A question put again (`key`, in WorkPanel) opens anew, so its first press is
 * never the second half of the one before.
 */
export function ConfirmChange({ title, device, zone, before, after, facts, track, moved, blocked, already, stale, uncertain, busy, message, demo = null, preview, tag, onAllow, onAgain, onCancel, onGiveUp }: {
  title: string; device: string; zone: string; before: string; after: string;
  /** The beds it reaches, the reason. */ facts: { name: string; text: string; /** Under it, smaller. */ note?: string }[]; track: ReactNode;
  /** What is different since it was opened. */ moved: string[]; /** Why it cannot be allowed at this moment. */ blocked: string | null; /** The machine already is as asked. */ already: boolean;
  /** Nothing is arriving: "now" is what was reported last. */ stale: boolean;
  uncertain: boolean; busy: boolean; message: string; /** In a replay: that nothing leaves this page. */ demo?: string | null; preview?: ReactNode; tag?: ReactNode;
  onAllow: () => void; /** Opens the review afresh, from the state now. */ onAgain: () => void; onCancel: () => void; /** Only where looking again may never tell more. */ onGiveUp?: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // On a low screen the box can open below the fold.
    const take = () => { ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView({ block: "nearest" }); };
    take();
    // Opened along with its panel, whose tab asks for the keyboard in the same frame: the question comes first.
    const frame = requestAnimationFrame(take);
    return () => { cancelAnimationFrame(frame); if (from?.isConnected) from.focus({ preventScroll: true }); };
  }, []);
  const again = !uncertain && !busy && !blocked && moved.length > 0, stopped = !busy && blocked, same = already && !uncertain && !busy;
  const send = () => { if (!busy && !stopped && !same) onAllow(); }, allow = useAnswer(`${again}|${uncertain}`, send), giveUp = useAnswer(`${uncertain}|${busy}`, () => { if (!busy) onGiveUp?.(); });
  return (
    <section className="con-confirm" role="region" aria-label={title} tabIndex={-1} ref={ref}>
      {track}
      <h3>{uncertain ? L("결과를 아직 모릅니다", "The result is not known yet") : L("이 내용으로 바꿀까요?", "Make this change?")}</h3>
      <p className="con-confirm-what"><strong>{device}</strong><span>{zone}</span></p>
      <p className="con-confirm-change"><span><small>{stale ? L("마지막 보고", "Last report") : L("지금", "Now")}</small>{before}</span><FarmIcon name="chevron" /><span className="is-after"><small>{L("변경", "After")}</small>{after}</span></p>
      {again && (
        <div className="con-confirm-note" role="alert">
          <b>{L("확인하는 동안 달라졌습니다", "Something changed meanwhile")}</b>
          <ul>{moved.map((text) => <li key={text}>{text}</li>)}</ul>
        </div>
      )}
      <dl>
        {facts.map((f) => <div key={f.name}><dt>{f.name}</dt><dd>{f.text}{f.note && <small>{f.note}</small>}</dd></div>)}
        {preview}
      </dl>
      {tag}
      {message && <p className="con-confirm-note" role="alert">{message}</p>}
      {stopped && <p className="con-confirm-note" role="alert">{stopped}</p>}
      {demo && !uncertain && <p className="con-confirm-demo">{demo}</p>}
      <div className="con-confirm-acts">
        {again
          ? <button type="button" className="fm-primary" aria-disabled={already || undefined} onClick={() => { if (!already) onAgain(); }}>{already ? L("지금 상태와 같음", "Same as now") : L("달라진 상태로 다시 확인", "Review again as it is now")}</button>
          // While the reply is awaited the button keeps the focus, so a keyboard is not thrown back to the top of the page.
          // Looking for a result again sends nothing: that press always counts.
          : <button type="button" className="fm-primary" aria-disabled={busy || !!stopped || same || undefined} {...(uncertain ? { onClick: send } : allow)}>{busy ? (uncertain ? L("처리 기록 확인 중", "Looking in the records") : L("장치 응답 확인 중", "Waiting for the device")) : uncertain ? L("결과 다시 확인", "Check the result again") : same ? L("지금 상태와 같음", "Same as now") : L("변경 허용", "Allow change")}</button>}
        <button type="button" className="con-btn" disabled={busy} onClick={onCancel}>{uncertain ? L("나중에 확인", "Check later") : L("취소", "Cancel")}</button>
        {onGiveUp && <button type="button" className="con-btn is-row" aria-disabled={busy || undefined} {...giveUp}>{L("결과 그만 찾기", "Stop looking for the result")}</button>}
      </div>
    </section>
  );
}
