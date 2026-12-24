import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent } from "react";
import { farmRequest } from "../farm-spatial";
import type { FarmId } from "../types";
import { whyNot } from "./console/desk-words";
import { L } from "./i18n";
import "./console/operating.css";

const PATH = "/v1/demo/runtime";
/** How long a reply is waited for, and how often the line on top of the screens asks again. */
const PATIENCE_MS = 10_000;
const REREAD_MS = 60_000;

type Action = "start" | "resume" | "pause" | "stop";
/** Where an action leaves the farm: what tells whether one whose reply was lost went through. */
const LEADS_TO: Record<Action, string> = { start: "running", resume: "running", pause: "paused", stop: "stopped" };

/** What the server says. `none`: it runs no operation, as a field gateway. `lost`: it has not answered yet when asked. */
type Operation = { got: "waiting" | "none" | "lost" } | { got: "status"; status: string };
const WAITING: Operation = { got: "waiting" };

/** Kept once per farm, so what the settings change shows on top of every screen. */
const known = new Map<FarmId, Operation>();
const watching = new Set<() => void>();
let asked = 0;

function keep(farmId: FarmId, operation: Operation) {
  known.set(farmId, operation);
  watching.forEach((changed) => changed());
}
function watch(changed: () => void) {
  watching.add(changed);
  return () => { watching.delete(changed); };
}
const refusal = (error: unknown) => (error as { status?: number }).status;

/** Asks how the operation stands. A reply overtaken by a newer one is dropped, and one that never comes leaves what was known. */
async function read(farmId: FarmId): Promise<string | null> {
  const turn = (asked += 1);
  try {
    const { status } = await farmRequest<{ status: string }>(farmId, PATH, undefined, AbortSignal.timeout(PATIENCE_MS));
    if (turn === asked) keep(farmId, { got: "status", status });
    return status;
  } catch (error) {
    if (turn === asked && known.get(farmId)?.got !== "status") keep(farmId, { got: refusal(error) === 404 ? "none" : "lost" });
    return null;
  }
}

/** The operation as last told. Whoever follows it asks again now and then: another screen may have stopped it. */
function useOperation(farmId: FarmId, follow: boolean): Operation {
  useEffect(() => {
    void read(farmId);
    if (!follow) return;
    const again = () => { if (!document.hidden && known.get(farmId)?.got !== "none") void read(farmId); };
    const timer = window.setInterval(again, REREAD_MS);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [farmId, follow]);
  return useSyncExternalStore(watch, () => known.get(farmId) ?? WAITING);
}

function statusWord(status: string): string {
  if (status === "running") return L("운영 중", "running");
  if (status === "paused") return L("일시정지", "paused");
  if (status === "stopped") return L("종료됨", "stopped");
  return L("준비 중", "getting ready");
}

/** Paused or stopped on purpose, for a screen that only shows: readings that stand still then are no fault. */
export function useHalted(farmId: FarmId): "paused" | "stopped" | null {
  const operation = useOperation(farmId, true), status = operation.got === "status" ? operation.status : null;
  return status === "paused" || status === "stopped" ? status : null;
}

/**
 * Runs and stops the farm's operation, on a server that has one. On top of
 * every screen (`compact`) it stays away while the farm is running, and
 * otherwise says how it stands beside the one button that starts it again. In
 * the settings it always says how it stands, pauses and resumes it, and asks
 * once more before stopping it. A field gateway has no such operation, and
 * shows nothing.
 */
export function OperatingPanel({ farmId, compact = false }: { farmId: FarmId; compact?: boolean }) {
  const operation = useOperation(farmId, compact);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [said, setSaid] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const stateRef = useRef<HTMLParagraphElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  // Set while a press is on its way: its button may leave with the state it changes, and the whole line with it.
  const around = useRef<HTMLElement | null>(null);
  const warning = useId();
  useEffect(() => {
    if (busy || !around.current) return;
    const next = stateRef.current ?? around.current;
    around.current = null;
    if (document.activeElement === document.body) next.focus();
  }, [busy]);
  function begin() {
    around.current = box.current?.closest<HTMLElement>("[tabindex]") ?? box.current;
    setBusy(true);
    setSaid("");
  }

  async function change(action: Action) {
    if (busy) return;
    begin();
    try {
      const { status } = await farmRequest<{ status: string }>(farmId, PATH, { action }, AbortSignal.timeout(PATIENCE_MS));
      asked += 1;
      keep(farmId, { got: "status", status });
    } catch (error) {
      const status = await read(farmId);
      // A refusal is said in the server's words. A reply lost on the way may still have done its work: the state tells.
      if (refusal(error) !== undefined) setSaid(whyNot(error));
      else if (status === null) setSaid(L("연결이 끊겨 처리됐는지 확인하지 못했습니다.", "The connection dropped, so it is not known whether this went through."));
      else if (status !== LEADS_TO[action]) setSaid(L("요청이 전해지지 않았습니다. 다시 누르세요.", "The request did not arrive. Press again."));
    }
    setStopping(false);
    setBusy(false);
  }
  async function retry() {
    if (busy) return;
    begin();
    await read(farmId);
    setBusy(false);
  }
  function keepRunning() {
    setStopping(false);
    requestAnimationFrame(() => stopRef.current?.focus());
  }

  if (operation.got === "none") return null;
  if (compact) {
    if (operation.got !== "status" || operation.status === "running") return null;
    const stopped = operation.status === "stopped", halted = stopped || operation.status === "paused";
    return (
      <div className="con-stale con-op" role="group" aria-label={L("농장 운영", "Farm operation")} ref={box}>
        <p role="status" tabIndex={-1} ref={stateRef}>
          <b>{busy ? L("처리 중", "Working") : L(`농장 운영 ${statusWord(operation.status)}`, `Farm operation ${statusWord(operation.status)}`)}</b>
          {halted && <span>{L("새 기록과 측정값이 멈춰 있습니다.", "No new records or readings are coming in.")}</span>}
        </p>
        <button type="button" className="con-btn" aria-disabled={busy || undefined} onClick={() => void change(stopped ? "start" : "resume")}>{stopped ? L("운영 시작", "Start operation") : L("운영 재개", "Resume operation")}</button>
        {said && <p className="con-op-said" role="alert">{said}</p>}
      </div>
    );
  }

  if (operation.got !== "status") {
    const lost = operation.got === "lost";
    return (
      <div className="con-op-manage" ref={box}>
        <p className="con-op-state" role="status" tabIndex={-1} ref={stateRef}>
          {lost && !busy ? L("상태를 받지 못했습니다.", "The state did not arrive.") : L("상태를 받는 중", "Asking for the state")}
        </p>
        {lost && <button type="button" className="con-btn" aria-disabled={busy || undefined} onClick={() => void retry()}>{L("다시 받기", "Try again")}</button>}
      </div>
    );
  }
  const { status } = operation, running = status === "running", stopped = status === "stopped";
  const leave = (e: KeyboardEvent) => { if (stopping && e.key === "Escape") { e.stopPropagation(); keepRunning(); } };
  return (
    <div className="con-op-manage" ref={box} onKeyDown={leave}>
      <p className="con-op-state" role="status" tabIndex={-1} ref={stateRef}>
        {busy ? L("처리 중", "Working") : <>{L("현재", "Now")} <strong>{statusWord(status)}</strong></>}
      </p>
      {stopped ? (
        <button type="button" className="con-btn is-main" aria-disabled={busy || undefined} onClick={() => void change("start")}>{L("운영 시작", "Start operation")}</button>
      ) : stopping ? (
        <div className="con-op-acts">
          <button type="button" className="con-btn is-stop" aria-disabled={busy || undefined} onClick={() => void change("stop")}>{L("종료 확인", "Confirm stop")}</button>
          <button type="button" className="con-btn" autoFocus aria-describedby={warning} onClick={keepRunning}>{L("취소", "Cancel")}</button>
        </div>
      ) : (
        <div className="con-op-acts">
          <button type="button" className="con-btn" aria-disabled={busy || undefined} onClick={() => void change(running ? "pause" : "resume")}>{running ? L("운영 일시정지", "Pause operation") : L("운영 재개", "Resume operation")}</button>
          <button type="button" className="con-btn" ref={stopRef} aria-disabled={busy || undefined} onClick={() => { if (!busy) { setSaid(""); setStopping(true); } }}>{L("운영 종료", "Stop operation")}</button>
        </div>
      )}
      {stopping && !stopped && <p className="con-op-note" id={warning}>{L("운영을 종료할까요? 지금까지의 기록은 남습니다.", "Stop the operation? Records so far are kept.")}</p>}
      {said && <p className="con-op-note" role="alert">{said}</p>}
    </div>
  );
}
