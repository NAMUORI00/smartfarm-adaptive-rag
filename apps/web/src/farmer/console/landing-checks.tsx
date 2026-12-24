import { useEffect, useId, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import type { useFarmRuntime } from "../useFarmRuntime";
import type { FarmLayout } from "../../farm-spatial";
import type { Metric } from "../../types";
import { buildBrief } from "../ai-brief";
import type { BriefItem } from "../ai-brief";
import { answerReviewBaseline, answerReviewRun } from "../assist-api";
import { bedTiers, planZones } from "../FarmPlan";
import { crossPartners, gapText, pickControlCase, sensorPass } from "../flow-model";
import { FlowBoard } from "../FlowLanes";
import type { FlowFeed, FlowStep } from "../FlowLanes";
import { readable, reviewTally } from "../how-it-works";
import type { ReviewRun } from "../how-it-works";
import { backendText, L, place, prose, term } from "../i18n";
import { farmClock } from "../formats";
import { bandGauge, keyReadings } from "../sensor-links";
import { readingValue } from "../SensorReadings";
import { shortStamp, stamp } from "../time-format";
import { latestObservedAt } from "../workspace-state";
import { troubleText } from "./chat-answer";
import { appliedAt } from "./change-effect";
import { inKorean } from "./landing-ask";
import { rootZoneEntry, tidy } from "./landing-line";
import { changeText } from "./log-words";
import { gridOf } from "./plan-geometry";

type Runtime = ReturnType<typeof useFarmRuntime>;

// Server sentences read in the screen's language where they are known; the rest stays as written.
const said = (text: string) => tidy(readable(text.split("\n").map((line) => prose(line)).join("\n"), (iso) => stamp(iso)));

/** "16:49:20" in farm time: the reading's own time, to the second, to show it arrives every two seconds. */
function clockOf(iso: string | null | undefined): string {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? farmClock(t) : "-";
}

/** A reading on one line. A doubtful one stays, marked as left out. */
function Row({ m, doubt = false, mark }: { m: Metric; doubt?: boolean; mark?: string }) {
  return (
    <li className={doubt ? "is-doubt" : ""}>
      <span>{term(m.label)}{doubt && <small> {mark ?? L("센서 확인", "Check sensor")}</small>}</span>
      <b>{readingValue(m).text} <i>{m.unit}</i></b>
    </li>
  );
}

/** Study 3, readings that disagree: the doubtful value is left out, checked against its neighbours, and its place is pinned. */
export function SensorFlow({ runtime }: { runtime: Runtime }) {
  const { snapshot, layout, strategies, cycles, turns, connected } = runtime;
  const thresholds = strategies?.versions.find((v) => v.versionId === strategies.activeVersionId)?.thresholds ?? [];
  const metrics = snapshot?.metrics ?? [];
  const alerts = (snapshot?.alerts ?? []).filter((a) => a.status !== "resolved");
  const zoneLabel = (id?: string | null) => place(layout?.zones.find((z) => z.id === id)?.label ?? L("농장", "Farm"));
  // The console's own list of what to look at first. A stopped line comes first there; here the readings it last sent are judged as they were.
  const brief = buildBrief({ connected: true, alerts, metrics, thresholds, actuators: snapshot?.actuators ?? [], pending: [], cycles, beds: layout?.beds ?? [], zoneLabel, cameras: [], turns });
  const top = brief.find((i) => i.anchor && i.sources.includes("sensor")) ?? null;
  const zoneId = top?.anchor?.zoneId ?? alerts.find((a) => a.zoneId)?.zoneId ?? layout?.zones[0]?.id ?? "zone-a", zone = zoneLabel(zoneId);
  const hasRange = (key: string) => thresholds.some((t) => t.metric === key);
  const pass = sensorPass(metrics, zoneId, hasRange), zoneMetrics = metrics.filter((m) => m.zoneId === zoneId), shown = keyReadings(zoneMetrics);
  const doubt = pass.doubtful[0] ?? null, partners = doubt ? crossPartners(metrics, zoneId, doubt.key) : [];
  // The rule: the first key reading that passed the check and has a farm range.
  const gauged = shown.find((m) => !pass.doubtful.includes(m) && hasRange(m.key)) ?? null, range = gauged ? thresholds.find((t) => t.metric === gauged.key) ?? null : null;
  const gauge = gauged && range ? bandGauge(readingValue(gauged).number ?? Number.NaN, range.lower, range.upper) : null;
  const sensorItem = !!top && top.id.endsWith(":sensor"), left = pass.doubtful.length;
  // "All clear" only when it is: a reading outside its range may have raised no alert yet.
  const clear = !left && !pass.outside.length;
  const steps: FlowStep[] = [
    {
      id: "in", lane: "field", title: L(`${zone} 센서 측정`, `${zone} sensors`), wide: [1], mid: [1], out: snapshot && L(`값 ${pass.total}개`, `${pass.total} values`),
      body: <><ul className="con-land-rows is-pairs">{shown.map((m) => <Row key={m.key} m={m} doubt={pass.doubtful.includes(m)} />)}</ul>{pass.total > shown.length && <p className="con-land-note">{L(`이 밖에 ${pass.total - shown.length}개`, `and ${pass.total - shown.length} more`)}</p>}</>,
    },
    {
      id: "recv", lane: "server", title: L("2초마다 수신", "Received every 2 s"), wide: [2], mid: [2],
      body: <dl className="con-land-facts"><div><dt>{connected ? L("받은 시각", "Received at") : L("마지막 시각", "Last received")}</dt><dd>{clockOf(latestObservedAt(zoneMetrics))}</dd></div><div><dt>{L("센서 값", "Values")}</dt><dd>{L(`${pass.total}개`, `${pass.total}`)}</dd></div></dl>,
    },
    {
      id: "quality", lane: "server", title: L("품질 검사", "Quality check"), wide: [3], mid: [3], out: snapshot && L(`통과 ${pass.good}`, `${pass.good} passed`),
      body: (
        <>
          <span className="con-land-ticks" aria-hidden="true">{Array.from({ length: pass.total }, (_, i) => <i key={i} className={i >= pass.good ? "is-doubt" : ""} />)}</span>
          <p className="con-land-split"><span>{L("통과", "Passed")} <b>{pass.good}</b></span><span className={left ? "is-attention" : ""}>{L("의심", "Suspect")} <b>{left}</b></span></p>
          {doubt && <ul className="con-land-rows"><Row m={doubt} doubt mark={L("판단 제외", "Left out")} /></ul>}
        </>
      ),
    },
    {
      id: "range", lane: "server", title: L("기준 범위 비교", "Range check"), wide: [4], mid: [1, 1, 4], out: snapshot && L(`벗어남 ${pass.outside.length}`, `${pass.outside.length} outside`),
      body: (
        <>
          {gauged && gauge && range && (
            <div className={`con-land-range ${gauge.outside ? "is-outside" : ""}`}>
              <p><span>{term(gauged.label)}</span><b>{readingValue(gauged).text} <i>{gauged.unit}</i></b></p>
              <span aria-hidden="true"><i style={{ left: `${gauge.bandStart}%`, width: `${Math.max(2, gauge.bandEnd - gauge.bandStart)}%` }} /><b style={{ left: `${gauge.needle}%` }} /></span>
              <small>{L(`재배 기준 ${range.lower ?? "-"}~${range.upper ?? "-"}`, `Farm range ${range.lower ?? "-"} to ${range.upper ?? "-"}`)}</small>
            </div>
          )}
          <dl className="con-land-facts">
            <div><dt>{L("기준 안", "In range")}</dt><dd>{pass.inRange}</dd></div>
            <div><dt>{L("벗어남", "Out of range")}</dt><dd className={pass.outside.length ? "is-attention" : ""}>{pass.outside.length}</dd></div>
            <div><dt>{L("기준 없음", "No range")}</dt><dd>{pass.noRange}</dd></div>
          </dl>
        </>
      ),
    },
    {
      id: "judge", lane: "ai", title: sensorItem ? L("센서 교차 확인", "Cross-checking") : L("먼저 볼 곳 판단", "What to check first"), wide: [5], mid: [2, 1, 4], out: snapshot && (top ? L("먼저 볼 곳", "look here first") : clear ? L("이상 없음", "all clear") : L("경보 없음", "no alert")),
      body: top ? (
        <>
          <p className={`con-land-verdict is-${top.tone}`}>{L(`${zone} ${top.what}`, `${top.what}, ${zone}`)}</p>
          {sensorItem && partners.length > 0 && <><p className="con-land-sub">{L("같은 구역 다른 센서는 이상 없음", "Other sensors in the zone look normal")}</p><ul className="con-land-rows is-pairs">{partners.map((m) => <Row key={m.key} m={m} />)}</ul></>}
          <p className="con-land-note">{sensorItem ? L("이 값으로는 설비를 조작하지 않음", "No equipment is operated on this value") : top.todo}</p>
        </>
      ) : <p className="con-land-verdict">{clear ? L("이상 없음", "All clear") : L("풀리지 않은 경보 없음", "No open alert")}</p>,
    },
    { id: "plan", lane: "screen", title: L("배치도에 표시", "Marked on the plan"), wide: [6], mid: [3, 1, 4], body: layout && <SmallPlan runtime={runtime} layout={layout} item={top} rank={top ? brief.indexOf(top) + 1 : 0} zone={zone} /> },
  ];
  const lost = !snapshot && runtime.unreached;
  return (
    <FlowBoard
      title={L("센서 값이 서로 맞지 않을 때", "When sensors disagree")}
      old={!!snapshot && !connected}
      notice={lost ? <p className="con-land-said is-warn" role="status">{L("농장에 연결하지 못해 센서 값을 받지 못했습니다. 연결되면 이 순서로 채워집니다.", "The farm could not be reached, so no readings arrived. They fill these steps once it is connected.")}</p> : snapshot && !connected ? <p className="con-land-said is-warn" role="status">{L(`수신 끊김. 아래는 ${shortStamp(latestObservedAt(metrics))}에 받은 마지막 값입니다.`, `Disconnected. These are the last values, received at ${shortStamp(latestObservedAt(metrics))}.`)}</p> : null}
      steps={steps}
      bypass={left ? { label: L(`의심 ${left}`, `${left} suspect`), from: 3, to: 5, row: 2 } : null}
      columns={{ wide: [1.15, 1.05, 1.05, 1.15, 1.3, 1.3], mid: [1, 1, 1] }}
      resetKey={`${zoneId}:${left}:${top?.id ?? ""}`}
      state={snapshot ? "ready" : lost ? "none" : "wait"}
      waiting={L("센서 값 받는 중", "Receiving the readings")}
      hold={{ ko: [304, 562, 869, 1019, 1019], en: [334, 562, 869, 1019, 1111], wide: [8, 1], mid: [1, 0, 1, 0], down: [9, 2, 7, 9, 9, 15] }}
    />
  );
}

/** The dashboard's plan, small: the racks where they stand, the zones' plates, and the numbered mark at the place the judgement concerns. */
function SmallPlan({ runtime, layout, item, rank, zone }: { runtime: Runtime; layout: FarmLayout; item: BriefItem | null; rank: number; zone: string }) {
  const { cols, rows, cell } = gridOf(layout), zoneAt = new Map(layout.beds.map((b) => { const c = cell.get(b.id)!; return [`${c.col}:${c.row}`, b.zone_id]; }));
  const zones = planZones({ layout, snapshot: runtime.snapshot, connected: true });
  // Between two zones, the dash-dot line of the plan, laid over the cells at its own width.
  const border = [...zoneAt].map(([k, z]) => {
    const [c, r] = k.split(":").map(Number), right = zoneAt.get(`${c + 1}:${r}`), below = zoneAt.get(`${c}:${r + 1}`);
    return `${right && right !== z ? `M${c + 1} ${r}v1` : ""}${below && below !== z ? `M${c} ${r + 1}h1` : ""}`;
  }).join("");
  // A zone's thermometer hangs in the aisle under its second rack, as on the plan; anything on a bed is marked on the bed.
  const pin = () => {
    if (!item?.anchor) return null;
    if (item.anchor.kind === "bed") { const c = cell.get(item.anchor.bedId); return c ? { x: c.col + 0.5, y: c.row + 0.6 } : null; }
    const first = zoneAt.get("0:0") === item.anchor.zoneId;
    return { x: first ? 1.5 : cols - 1.5, y: first ? 1 : rows - 1 };
  };
  const at = pin();
  return (
    <figure className="con-land-plan" role="img" aria-label={item ? L(`배치도의 ${zone}에 번호 ${rank}`, `Number ${rank} on ${zone} of the plan`) : L("배치도에 표시할 곳 없음", "Nothing to mark on the plan")}>
      <div style={{ "--cols": cols, "--rows": rows } as CSSProperties} aria-hidden="true">
        {[...cell].map(([id, c]) => {
          const tiers = bedTiers(runtime.cycles, id);
          return <span key={id} style={{ gridArea: `${c.row + 1} / ${c.col + 1}` }} className={tiers.size ? "" : "is-empty"}>{[4, 3, 2, 1].map((t) => <i key={t} className={tiers.has(t) ? "is-crop" : ""} />)}</span>;
        })}
        {border && <svg viewBox={`0 0 ${cols} ${rows}`} preserveAspectRatio="none"><path d={border} vectorEffect="non-scaling-stroke" /></svg>}
        {zones.map(({ zone: z, mark }) => {
          const first = [...zoneAt].filter(([, id]) => id === z.id).map(([k]) => k.split(":").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
          return first && <p key={z.id} style={{ left: `${(first[0] / cols) * 100}%`, top: `${(first[1] / rows) * 100}%` }}>{place(z.label)}{mark?.count ? <b className={`is-${mark.tone}`}>{L(`경보 ${mark.count}`, mark.count === 1 ? "1 alert" : `${mark.count} alerts`)}</b> : null}</p>;
        })}
        {item && at && <em className={`is-${item.tone}`} style={{ left: `${(at.x / cols) * 100}%`, top: `${(at.y / rows) * 100}%` }}>{rank}</em>}
      </div>
    </figure>
  );
}

const UNIT_NAMES: Record<string, [string, string]> = { state: ["상태", "State"], action: ["행동", "Action"], evidence: ["근거", "Evidence"] };
const unitName = (id: string) => L(...(UNIT_NAMES[id] ?? [id, id]));

/** Study 3, readings that change after an answer: only the parts resting on the changed value are rewritten. */
export function ChangeFlow({ runtime }: { runtime: Runtime }) {
  const farmId = runtime.farmId, field = useId();
  const zoneLabel = (id: string) => place(runtime.layout?.zones.find((z) => z.id === id)?.label ?? id);
  const [baseline, setBaseline] = useState<string | null>(null);
  const [entry, setEntry] = useState(""), [told, setTold] = useState(false);
  const [run, setRun] = useState<ReviewRun | null>(null), [other, setOther] = useState<ReviewRun | null>(null);
  /** The value that could not be checked, and why. */
  const [failed, setFailed] = useState<{ value: number | null; why: string } | null>(null);
  const [busy, setBusy] = useState(false), [runs, setRuns] = useState(0);
  const { value, why } = rootZoneEntry(entry);
  async function execute(id: string, next: number) {
    setBusy(true); setFailed(null);
    try {
      const [same, elsewhere] = await Promise.all([
        answerReviewRun(farmId, { baseline_id: id, target_zone: "zone-a", changed_zone: "zone-a", temperature: next, sensor_status: "warning" }),
        answerReviewRun(farmId, { baseline_id: id, target_zone: "zone-a", changed_zone: "zone-b", temperature: next, sensor_status: "warning" }),
      ]);
      setRun(same); setOther(elsewhere); setRuns((n) => n + 1);
    } catch (e) {
      setFailed({ value: next, why: e instanceof Error ? e.message : String(e) });
    } finally { setBusy(false); }
  }
  async function start(alive: () => boolean = () => true) {
    setFailed(null);
    try {
      const b = await answerReviewBaseline(farmId);
      if (!alive()) return;
      const next = Math.round(Number(b.readings.find((r) => r.zone_id === "zone-a")?.value ?? 16) + 4);
      setBaseline(b.baseline_id); setEntry(String(next));
      await execute(b.baseline_id, next);
    } catch (e) {
      if (alive()) setFailed({ value: null, why: e instanceof Error ? e.message : String(e) });
    }
  }
  useEffect(() => {
    let on = true;
    void start(() => on);
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmId]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTold(true);
    if (baseline && value !== null && !busy) void execute(baseline, value);
  };
  const tally = run ? reviewTally(run) : null, units = run?.units ?? [];
  const before = run ? Number(run.previous_temperature.toFixed(1)) : null, after = run?.input.temperature ?? null;
  const parts = (n: number) => L(`부분 ${n}개`, n === 1 ? "1 part" : `${n} parts`);
  const steps: FlowStep[] = [
    {
      id: "ans", lane: "screen", title: L("저장된 답변", "A saved answer"), wide: [1, 1, 1, 2], mid: [1, 1, 1, 2], out: tally && parts(tally.total),
      body: (
        <>
          <p className="con-land-asked"><span>{L("질문", "Question")}</span>{L("현재 근권 온도 상태를 확인해줘", "Check the current root-zone temperature")}</p>
          <dl className="con-land-units">{units.map((u) => <div key={u.id}><dt>{unitName(u.id)}</dt><dd lang={inKorean(said(u.before))}>{said(u.before)}</dd></div>)}</dl>
        </>
      ),
    },
    {
      id: "deps", lane: "server", title: L("영향받는 부분 확인", "Finding the parts affected"), role: L("바뀐 값에 기대는 부분만 찾음", "Finds only the parts resting on it"), wide: [2], mid: [2], out: tally && parts(tally.rechecked),
      body: <ul className="con-land-rows">{units.map((u) => <li key={u.id}><span>{unitName(u.id)}</span>{u.rechecked ? <b>{L("다시 확인", "Recheck")}</b> : <em>{L("그대로", "Keep")}</em>}</li>)}</ul>,
    },
    {
      id: "rewrite", lane: "server", title: L("해당 부분만 수정", "Rewriting only those"), role: L("그 부분만 다시 작성", "Rewrites just those parts"), wide: [3, 1, 1, 2], mid: [1, 1, 4], out: tally && L(`수정 ${tally.rewritten}개`, `${tally.rewritten} rewritten`),
      body: (
        <dl className="con-land-units">
          {units.map((u) => (
            <div key={u.id}><dt>{unitName(u.id)}</dt><dd lang={u.text_changed ? inKorean(said(u.after)) : undefined}>{u.text_changed ? <><del>{said(u.before)}</del><ins>{said(u.after)}</ins></> : <em>{u.rechecked ? L("확인함, 문구 같음", "Checked, same words") : L("그대로", "Kept")}</em>}</dd></div>
          ))}
        </dl>
      ),
    },
    {
      id: "out", lane: "screen", title: L("갱신된 답변", "The updated answer"), wide: [4, 1, 1, 2], mid: [2, 1, 4],
      body: tally && (
        <>
          <p className="con-land-verdict">{L(`부분 ${tally.total}개 가운데 ${tally.rewritten}개만 수정`, `${tally.rewritten} of ${tally.total} parts rewritten`)}</p>
          {other && (
            <table className="con-land-compare">
              <thead><tr><th scope="col">{L("바뀐 값", "Changed")}</th><th scope="col">{zoneLabel("zone-a")}</th><th scope="col">{zoneLabel("zone-b")}</th></tr></thead>
              <tbody>{units.map((u) => <tr key={u.id}><th scope="row">{unitName(u.id)}</th>{[u, other.units.find((o) => o.id === u.id)].map((v, i) => <td key={i} className={v?.text_changed ? "is-on" : ""}>{v?.text_changed ? L("수정", "Rewritten") : L("그대로", "Kept")}</td>)}</tr>)}</tbody>
            </table>
          )}
        </>
      ),
    },
  ];
  const feeds: FlowFeed[] = [{
    id: "val", to: "deps", lane: "field", title: L("센서 값 변화", "A reading changes"), wide: [2, 1, 2], mid: [2, 1, 2], label: run && `${before} → ${after} °C`,
    body: (
      <>
        {run && <ul className="con-land-rows"><li><span>{L(`${zoneLabel("zone-a")} 근권 온도`, `Root-zone temp., ${zoneLabel("zone-a")}`)}</span><b>{before} <i>°C</i></b></li></ul>}
        {baseline && (
          <form className="con-land-entry-form" onSubmit={submit} noValidate>
            <label htmlFor={field}>{L("새 근권 온도", "New root-zone temp.")}</label>
            <span><input id={field} type="text" inputMode="decimal" autoComplete="off" value={entry} aria-invalid={told && !!why} aria-describedby={told && why ? `${field}-why` : undefined} onChange={(e) => { setEntry(e.target.value); setTold(false); }} onBlur={() => setTold(true)} /><i>°C</i></span>
            <button type="submit" className="con-btn" disabled={busy}>{busy ? L("확인 중", "Checking") : L("이 값으로 확인", "Check with this value")}</button>
            {told && why ? <p id={`${field}-why`} className="con-land-why" role="alert">{why}</p> : <p className="con-land-note">{L("예시로 바꾸는 값입니다. 농장 값은 그대로입니다.", "An example change; the farm's own reading stays as it is.")}</p>}
          </form>
        )}
      </>
    ),
  }];
  const why0 = failed ? troubleText(failed.why) : "", reason = !why0 || /[.!?]$/.test(why0) ? why0 : `${why0}.`;
  return (
    <FlowBoard
      title={L("답변 뒤 센서 값이 바뀔 때", "When readings change after an answer")}
      notice={failed && (
        <p className="con-land-said is-warn" role="status">
          {failed.value === null
            ? L(`최신 측정값을 복사하지 못해 실행하지 못했습니다. ${reason}`, `The latest readings could not be copied, so nothing ran. ${reason}`)
            : run
              ? L(`${failed.value} °C로는 확인하지 못했습니다. 아래는 ${after} °C로 확인한 앞의 결과입니다. ${reason}`, `Could not check ${failed.value} °C. Below is the earlier result for ${after} °C. ${reason}`)
              : L(`${failed.value} °C로 확인하지 못했습니다. ${reason}`, `Could not check ${failed.value} °C. ${reason}`)}
          {!baseline && <button type="button" className="con-btn" onClick={() => void start()}>{L("다시 실행", "Run again")}</button>}
        </p>
      )}
      steps={steps}
      feeds={feeds}
      columns={{ wide: [1.35, 1.35, 1.55, 1], mid: [1, 1] }}
      resetKey={run ? `${runs}:${after}` : "none"}
      state={run ? "ready" : failed ? "none" : "wait"}
      waiting={L("최신 측정값을 복사해 실행하는 중", "Copying the latest readings and running")}
      hold={{ ko: [430, 743, 885, 1055, 1160], en: [501, 806, 927, 1086, 1363], wide: [21, 26], mid: [21, 24, 32, 0], down: [18, 5, 15, 24, 14] }}
    />
  );
}

const OUTCOMES: Record<string, [string, string]> = {
  device_applied: ["장치에 반영", "Applied on the device"],
  resolved: ["반영, 경보 풀림", "Applied, alert cleared"],
  recovery_pending: ["반영, 회복 확인 중", "Applied, recovery pending"],
  unrecovered: ["반영, 회복 안 됨", "Applied, not recovered"],
  device_pending: ["장치 응답 대기", "Waiting for the device"],
  mismatch: ["요청과 다름", "Differs from the request"],
  unavailable: ["확인 불가", "Could not check"],
};

/** Study 3, operating equipment: only a change a person allows goes out, after the state is read again at that moment. */
export function ControlFlow({ runtime }: { runtime: Runtime }) {
  const picked = pickControlCase(runtime.cases), item = picked?.item, action = picked?.action;
  const zoneLabel = (id?: string | null) => place(runtime.layout?.zones.find((z) => z.id === id)?.label ?? L("농장", "Farm"));
  // Only the first sentence of the alert: the situation, not the advice after it.
  // Translated whole (the known sentences are matched in full), then cut to the first sentence.
  const situation = item ? backendText(item.title).split(/(?<=[.])\s+/)[0] : "", byRule = !!action?.aiJudgmentSummary;
  const plus = (from?: string | null, to?: string | null) => { const g = gapText(from, to); return g ? L(`${g} 뒤`, `${g} later`) : null; };
  const when = (iso?: string | null) => <p className="con-land-when">{shortStamp(iso)}</p>;
  const steps: FlowStep[] = [
    { id: "alert", lane: "server", title: L("경보 발생", "An alert"), wide: [1], mid: [1], body: item && <><p className="con-land-verdict is-danger" lang={inKorean(situation)}>{situation}</p>{when(item.openedAt)}<p className="con-land-note">{zoneLabel(item.zoneId)}</p></> },
    { id: "draft", lane: byRule ? "server" : "screen", title: L("조정안", "The proposed change"), wide: [2], mid: [2], out: L("변경 내용", "the change"), body: action && <><p className="con-land-verdict">{changeText(action.target, action.requestedValue)}</p>{when(action.createdAt)}<p className="con-land-note">{byRule ? L("경보에 맞춰 만든 조정안", "Drafted for the alert") : L("사람이 직접 고른 조작", "Chosen by a person")}</p></> },
    { id: "allow", lane: "screen", title: L("사람의 허용", "A person allows"), wide: [3], mid: [3], out: L("허용", "allowed"), body: action && <><p className="con-land-verdict">{L("허용", "Allowed")}</p>{when(action.approvedAt)}<p className="con-land-note">{L("허용하기 전에는 보내지 않음", "Nothing is sent before this")}</p></> },
    { id: "gate", lane: "server", title: L("허용 시점 상태 재확인", "State reread at approval"), role: L("그 순간 상태를 다시 읽고, 달라졌으면 멈춤", "Stops if the state has moved"), wide: [4], mid: [1, 1, 4], out: L("명령", "command"), body: action && <><p className="con-land-verdict">{L("상태 그대로, 명령 전송", "Unchanged, command sent")}</p>{when(action.executedAt)}</> },
    { id: "device", lane: "field", title: L("장치 반영", "The device applies"), wide: [5], mid: [2, 1, 4], out: L("측정값", "readings"), body: action && <><p className="con-land-verdict">{L(...(OUTCOMES[action.verification?.outcome ?? ""] ?? ["확인됨", "Confirmed"]))}</p>{when(appliedAt(action))}<p className="con-land-note">{plus(action.approvedAt, appliedAt(action)) && L(`허용 ${plus(action.approvedAt, appliedAt(action))}`, `${plus(action.approvedAt, appliedAt(action))}`)}</p></> },
    { id: "done", lane: "server", title: L("회복 확인과 기록", "Recovery and the record"), wide: [6], mid: [3, 1, 4], body: item && action && <><p className="con-land-verdict is-ok">{L("회복", "Recovered")}</p>{when(item.resolvedAt)}<p className="con-land-note">{plus(appliedAt(action), item.resolvedAt) && L(`반영 ${plus(appliedAt(action), item.resolvedAt)}`, `${plus(appliedAt(action), item.resolvedAt)}`)}</p></> },
  ];
  // "None" is said only once the records were read.
  const lost = !picked && (runtime.recordsState === "failed" || (runtime.unreached && runtime.recordsState !== "ready"));
  const state = picked ? "ready" : lost || runtime.recordsState === "ready" ? "none" : "wait";
  return (
    <FlowBoard
      title={L("설비를 조작할 때", "When equipment is operated")}
      notice={lost ? <p className="con-land-said is-warn" role="status">{L("농장에 연결하지 못해 조작 기록을 받지 못했습니다. 연결되면 이 순서로 채워집니다.", "The farm could not be reached, so the operation records did not arrive. They fill these steps once it is connected.")}</p>
        : state === "none" ? <p className="con-land-said" role="status">{L("아직 허용해서 회복까지 확인한 설비 조작 기록이 없습니다.", "No allowed change has been followed to recovery yet.")}</p> : null}
      steps={steps}
      columns={{ wide: [1.25, 1, 1, 1.25, 1, 1], mid: [1, 1, 1] }}
      resetKey={action?.proposalId ?? "none"}
      state={state}
      waiting={L("조작 기록 받는 중", "Receiving the operation records")}
      hold={{ ko: [200, 411, 720, 860, 860], en: [220, 411, 701, 860, 921], wide: [1, 0], mid: [1, 0, 1, 0], down: [7, 5, 5, 2, 5, 5] }}
    />
  );
}
