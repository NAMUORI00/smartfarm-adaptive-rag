import { useCallback, useEffect, useRef, useState } from "react";
import {
  getDashboard,
  getDashboardSnapshot,
  getApprovals,
  getAudit,
  getOperationCases,
  getCultivationStrategies,
  getAdvisorSessions,
  getAdvisorSession,
  createAdvisorSession,
  askAdvisor,
  recheckAdvisor,
} from "../api";
import { farmRequest } from "../farm-spatial";
import { lastRead } from "../reads";
import { getLang, L } from "./i18n.ts";
import { notifyOn } from "./notify.ts";
import { joinLines } from "./snapshot-lines";
import type { FarmLayout, CropCycle, FarmSelection } from "../farm-spatial";
import { withReads } from "./console/record-state.ts";
import type { ReadState } from "./console/record-state";
import type {
  DashboardSnapshot,
  Approval,
  AuditEvent,
  OperationCase,
  CultivationStrategies,
  AdvisorTurn,
  FarmId,
} from "../types";

/** What a read is for. Each keeps its own failure, so a reading that arrives does not hide a list that did not. */
type Read = "live" | "full" | "records";
/** The farm's other lists, each with a state of its own: one that did not come must not make the next read as empty. */
type Lists = Record<"cases" | "changes" | "answers" | "ranges", ReadState>;
/** The layout and the crops are asked without a limit of their own; a server that hangs must not hold the page for good. */
const PATIENCE_MS = 10_000;
/** An answer is on the server before the list that holds it is read: the list is asked for again after each of these. */
const LIST_AGAIN_MS = [1_000, 2_000, 4_000];
/** Past readings that did not come are asked for this often on the fast tick; after that they wait for the next full read. */
const LINE_TRIES = 3;

/** What a failed read says. The request helper's own line is about a change whose answer was lost; a read is simply made again. */
const readFault = (e: unknown) =>
  e instanceof Error && /[가-힣]/.test(e.message) && !/같은 요청/.test(e.message) ? e.message : L("일부 자료를 받지 못했습니다. 곧 다시 받습니다.", "Some of the farm's data did not arrive. It is asked for again shortly.");

export function useFarmRuntime(farmId: FarmId) {
  const [selection, setSelection] = useState<FarmSelection | null>(null);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [layout, setLayout] = useState<FarmLayout | null>(null),
    [cycles, setCycles] = useState<CropCycle[]>([]),
    // An empty list means "nothing planted" only once it has been read.
    [cyclesState, setCyclesState] = useState<"loading" | "ready" | "failed">("loading"),
    // The layout can be missing while the readings go on arriving.
    [layoutState, setLayoutState] = useState<"loading" | "ready" | "failed">("loading");
  const [approvals, setApprovals] = useState<Approval[]>([]),
    [audit, setAudit] = useState<AuditEvent[]>([]),
    [cases, setCases] = useState<OperationCase[]>([]),
    // The same for the farm's records: "none" is said only after they were read.
    [recordsState, setRecordsState] = useState<"loading" | "ready" | "failed">("loading"),
    // And for the past ten hours of readings, which can fail while the readings of now go on arriving.
    [trendsState, setTrendsState] = useState<"loading" | "ready" | "failed">("loading"),
    [lists, setLists] = useState<Lists>({ cases: "loading", changes: "loading", answers: "loading", ranges: "loading" });
  const [strategies, setStrategies] = useState<CultivationStrategies | null>(
      null,
    ),
    [turns, setTurns] = useState<AdvisorTurn[]>([]),
    [unreadAnswer, setUnreadAnswer] = useState(false);
  const [faults, setFaults] = useState<Partial<Record<Read, string>>>({}),
    [connected, setConnected] = useState(false),
    [busy, setBusy] = useState(false);
  const session = useRef<string | null>(null),
    sessionTask = useRef<Promise<string> | null>(null);
  const live = useRef(true),
    jobs = useRef(new Map<string, Promise<void>>());
  const retries = useRef(new Map<string, {count:number; after:number}>());
  // Until the layout and one full read have both landed, something is not drawn: keep trying on the fast tick.
  const have = useRef({ layout: false, readings: false });
  const firstTry = useRef(0), lineMisses = useRef(0);
  const [leave] = useState(lastRead);
  const asking = useRef(false);
  // The crops and the answers have no quick read of their own: one that has never come is asked for within seconds.
  const missed = useRef(new Set<"crops" | "answers">()), came = useRef(new Set<"crops" | "answers">());
  const landed = useCallback((which: "crops" | "answers", ok: boolean) => {
    if (ok) { came.current.add(which); missed.current.delete(which); } else if (!came.current.has(which)) missed.current.add(which);
  }, []);
  const fault = useCallback((read: Read, text: string) => {
    if (live.current) setFaults((now) => ((now[read] ?? "") === text ? now : { ...now, [read]: text }));
  }, []);
  /** One read of a kind at a time. `anew`, after a change: a read of its own, and what left before the change is not shown any more. */
  const single = useCallback((key: Read, task: (latest: () => boolean) => Promise<void>, anew = false): Promise<void> => {
    const existing = jobs.current.get(key);
    if (existing && !anew) return existing;
    const last = leave(key), latest = () => live.current && last();
    // The live read speaks for itself: one late reply is not yet worth a word.
    const job: Promise<void> = task(latest).then(()=>{if (!latest()) return; retries.current.delete(key); if (key !== "live") fault(key, "");})
      .catch((e) => {
        if (!latest()) return;
        const count=(retries.current.get(key)?.count??0)+1;
        retries.current.set(key,{count,after:Date.now()+Math.min(30000,2000*2**Math.min(count,4))});
        // One miss among reads that work is made good by the next. Before anything has come, the first is said at once.
        if (key !== "live" && (count >= 2 || !have.current.readings))
          fault(key, readFault(e));
      })
      .finally(() => { if (jobs.current.get(key) === job) jobs.current.delete(key); });
    jobs.current.set(key, job);
    return job;
  }, [fault, leave]);
  const refreshCrops = useCallback(async () => {
    const last = leave("crops"), latest = () => live.current && last();
    try {
      const r = await farmRequest<{ cycles: CropCycle[] }>(
        farmId,
        "/v1/cultivation/cycles",
        undefined,
        AbortSignal.timeout(PATIENCE_MS),
      );
      if (!Array.isArray(r?.cycles)) throw new Error("cycles");
      landed("crops", true);
      // The same list again is the same list: what is drawn from it is not made anew.
      if (latest()) { setCycles((old) => (JSON.stringify(old) === JSON.stringify(r.cycles) ? old : r.cycles)); setCyclesState("ready"); }
    } catch (e) {
      landed("crops", false);
      if (latest()) setCyclesState((s) => (s === "ready" ? s : "failed"));
      throw e;
    }
  }, [farmId, landed, leave]);
  const refreshHistory = useCallback(async () => {
    const latest = leave("turns");
    try {
      const sessions = await getAdvisorSessions(farmId);
      if (sessions[0]) session.current = sessions[0].id;
      if (session.current) {
        const s = await getAdvisorSession(farmId, session.current);
        if (live.current && latest()) { setTurns(s.turns); setUnreadAnswer(false); }
      }
      landed("answers", true);
      if (live.current) setLists((now) => withReads(now, { answers: true }));
    } catch (e) {
      landed("answers", false);
      if (live.current) setLists((now) => withReads(now, { answers: false }));
      throw e;
    }
  }, [farmId, landed, leave]);
  // One slow reply (the API busy with a long answer) is not a lost farm:
  // the badge turns only after two misses in a row, about four seconds.
  const liveMisses = useRef(0);
  const refreshLive = useCallback(
    (anew = false) =>
      single("live", async (latest) => {
        const r = await getDashboardSnapshot(farmId);
        if (!latest()) return;
        const ok = r.state === "connected" && r.data?.dataOrigin === "telemetry_service";
        liveMisses.current = ok ? 0 : liveMisses.current + 1;
        if (ok || liveMisses.current >= 2) setConnected(ok);
        if (r.data && (ok || liveMisses.current >= 2)) setSnapshot((s) => (s ? { ...s, ...r.data } : null));
        if (ok) fault("live", "");
        else if (liveMisses.current >= 2) fault("live", r.error || L("측정값이 오지 않습니다. 마지막으로 받은 값을 보여 줍니다.", "No readings are arriving. The last ones received are shown."));
        if(r.state!=="connected") throw new Error(r.error??L("센서 연결을 확인하세요.", "Check the sensor connection."));
      }, anew),
    [farmId, single, fault],
  );
  const refreshRecords = useCallback(
    (anew = false) =>
      single("records", async (latest) => {
        const [p, a, c] = await Promise.all([
          getApprovals(farmId),
          getAudit(farmId),
          getOperationCases(farmId),
        ]);
        if (!latest()) return;
        if (p.state === "connected") setApprovals(p.data);
        if (a.state === "connected") setAudit(a.data);
        if (c.state === "connected") setCases(c.data);
        setLists((now) => withReads(now, { changes: p.state === "connected", cases: c.state === "connected" }));
        const failed = [p, a, c].find((r) => r.state !== "connected");
        setRecordsState((s) => (!failed ? "ready" : s === "ready" ? s : "failed"));
        if (failed) throw new Error(failed.error ?? L("운영 기록의 최근 상태를 확인하지 못했습니다.", "Could not load the latest operation records."));
      }, anew),
    [farmId, single],
  );
  const refresh = useCallback(
    () =>
      single("full", async () => {
        // The layout arrives in a tenth of a second; the plan is drawn from it at once
        // instead of waiting for ten hours of series behind the dashboard. When it does
        // not come, the readings, the alerts and the records are taken all the same.
        let noLayout: unknown = null;
        const layoutRead = farmRequest<FarmLayout>(farmId, "/v1/farm/layout", undefined, AbortSignal.timeout(PATIENCE_MS)).then(
          (l) => {
            if (![l?.beds, l?.zones, l?.devices].every(Array.isArray)) throw new Error("layout");
            have.current.layout = true;
            if (!live.current) return;
            setLayout((previous) => (JSON.stringify(previous) === JSON.stringify(l) ? previous : l));
            setLayoutState("ready");
          },
        ).catch((e) => {
          noLayout = e;
          if (live.current) setLayoutState((s) => (s === "ready" ? s : "failed"));
        });
        const [d, t] = await Promise.all([getDashboard(farmId), getCultivationStrategies(farmId)]);
        if (!live.current) return;
        // A read that failed leaves the farm's ranges as they were.
        if (t.data) setStrategies(t.data);
        setLists((now) => withReads(now, { ranges: !!t.data }));
        // The 2-second live read owns the connection badge, and this one goes by
        // the same: where the readings of now came from. Ten hours of series that
        // are late or missing do not make the farm disconnected.
        if (d.data) {
          const ok = d.data.dataMode !== "unavailable" && d.data.dataOrigin === "telemetry_service";
          setConnected(ok);
          // Back again: the live read goes on at its own pace instead of waiting out its last pause.
          if (ok) { liveMisses.current = 0; retries.current.delete("live"); fault("live", ""); }
        }
        if (d.data) {
          const next = d.data, lineless = d.lineless ?? [];
          setSnapshot((s) => joinLines(s, next, lineless));
          setTrendsState(lineless.length ? "failed" : "ready");
          lineMisses.current = lineless.length ? lineMisses.current + 1 : 0;
          have.current.readings = true;
        }
        const rest = await Promise.allSettled([refreshCrops(), refreshRecords(), refreshHistory(), layoutRead]);
        // The crops and the records are worth having without the readings, so those are missed only now, and said first.
        if (!d.data) throw new Error(d.error ?? L("측정값을 받지 못했습니다.", "The readings did not arrive."));
        // One that came before still holds: a greenhouse does not move.
        if (noLayout && !have.current.layout) throw noLayout;
        for (const r of rest) if (r.status === "rejected") throw r.reason;
      }),
    [farmId, single, fault, refreshCrops, refreshRecords, refreshHistory],
  );
  useEffect(() => {
    live.current = true;
    void refresh();
    const visible = () => document.visibilityState === "visible";
    let hiddenRead = 0;
    const fast = setInterval(() => {
      if (visible() && Date.now()>=(retries.current.get("live")?.after??0)) void refreshLive();
      // With browser notifications on, a tab in the background still reads the live state about once a
      // minute, so a new top item can be announced. The handling records come along: they say that an
      // alert cleared and opened again, where the live state alone looks like the same one standing.
      else if (!visible() && notifyOn() && Date.now() - hiddenRead >= 60_000 && Date.now() >= (retries.current.get("live")?.after ?? 0)) {
        hiddenRead = Date.now();
        void refreshLive();
        void refreshRecords();
      }
      // A first read that failed (the API restarting, a dropped request) is retried within seconds, not after 30.
      const due = !(have.current.layout && have.current.readings) || (lineMisses.current > 0 && lineMisses.current <= LINE_TRIES);
      if (visible() && due && Date.now() - firstTry.current >= 4000) { firstTry.current = Date.now(); void refresh(); }
      else if (visible() && missed.current.size && Date.now() - firstTry.current >= 4000) {
        firstTry.current = Date.now();
        if (missed.current.has("crops")) void refreshCrops().catch(() => undefined);
        if (missed.current.has("answers")) void refreshHistory().catch(() => undefined);
      }
    }, 2000);
    const records = setInterval(() => {
      if (visible() && Date.now()>=(retries.current.get("records")?.after??0)) void refreshRecords();
    }, 5000);
    const full = setInterval(() => {
      if (visible()) void refresh();
    }, 30000);
    const resume = () => {
      if (visible()) void refresh();
    };
    document.addEventListener("visibilitychange", resume);
    // The network came back: the farm is asked at once, not at the end of a pause.
    window.addEventListener("online", resume);
    return () => {
      live.current = false;
      clearInterval(fast);
      clearInterval(records);
      clearInterval(full);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [refresh, refreshLive, refreshRecords, refreshCrops, refreshHistory]);
  async function ensureSession() {
    if (session.current) return session.current;
    if (!sessionTask.current)
      sessionTask.current = createAdvisorSession(farmId, "우리 농장")
        .then((s) => (session.current = s.id))
        .finally(() => {
          sessionTask.current = null;
        });
    return sessionTask.current;
  }
  async function ask(
    question: string,
    selection: FarmSelection | null,
    /** null asks about the whole farm. */
    zoneId: string | null,
    cycleId?: string,
    sourceIds: string[] = [],
    videoAnalysisId?: string,
  ) {
    // Never in silence: whoever asks keeps the question and says that it has to wait.
    if (asking.current) throw new Error(L("앞의 답이 끝난 뒤에 물을 수 있습니다.", "You can ask once the answer before it is done."));
    asking.current = true;
    setBusy(true);
    try {
      const id = await ensureSession();
      await askAdvisor(
        farmId,
        question,
        sourceIds,
        true,
        id,
        crypto.randomUUID(),
        {
          bedId: selection?.bedId,
          tier: selection?.tier,
          cycleId,
          // A whole-farm question names no zones: the server refuses "all" with a zone list.
          selectedZoneIds: zoneId ? [zoneId] : [],
          zoneScopeMode: zoneId ? "focused" : "all",
          sourceSelectionMode: sourceIds.length ? "explicit" : "automatic",
          videoAnalysisId,
          answerLanguage: getLang(),
        },
      );
      await readAnswer();
    } finally {
      asking.current = false;
      setBusy(false);
    }
  }
  /** The answer is on the server from here on. Only the list is still to be read, and asking again would write a second one. */
  async function readAnswer() {
    for (const wait of LIST_AGAIN_MS) {
      try { await refreshHistory(); return; } catch { await new Promise((done) => setTimeout(done, wait)); }
    }
    await refreshHistory().catch(() => {
      // From here the fast tick goes on asking for the list.
      missed.current.add("answers"); setUnreadAnswer(true);
      throw Object.assign(new Error(L("답은 저장됐습니다. 상담 목록을 곧 다시 받습니다.", "The answer is saved. The list is read again shortly.")), { saved: true });
    });
  }
  async function recheck(responseId: string) {
    if (!session.current || asking.current) return;
    asking.current = true;
    setBusy(true);
    try {
      await recheckAdvisor(farmId, session.current, responseId);
      await readAnswer();
    } finally {
      asking.current = false;
      setBusy(false);
    }
  }
  return {
    farmId,
    selection,
    setSelection,
    snapshot,
    layout,
    layoutState,
    cycles,
    cyclesState,
    lists,
    approvals,
    audit,
    cases,
    strategies,
    turns,
    /** An answer is saved on the server and has not been read from there yet. */
    unreadAnswer,
    recordsState,
    /** "failed" while the last ten hours did not come; what had come before stays in the snapshot. */
    trendsState,
    // The first thing to say: the readings, then the rest of a full read, then the records.
    error: faults.live || faults.full || faults.records || "",
    /** The farm itself was asked and did not answer; a list of records that did not come is not that. */
    unreached: !!(faults.live || faults.full),
    connected,
    busy,
    refresh,
    // A screen asks for these after it changed something, so they never share a read that left before.
    refreshLive: () => refreshLive(true),
    /** Whether the newest read of a kind came. A single miss is not yet a fault, but someone who has just asked is told. */
    came: (read: "live" | "full") => !retries.current.has(read),
    refreshRecords: () => refreshRecords(true),
    refreshCrops,
    refreshHistory,
    ask,
    recheck,
  };
}
export type FarmRuntime = ReturnType<typeof useFarmRuntime>;
