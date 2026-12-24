import type { CropCycle, FarmLayout } from "../../farm-spatial";
import type { Approval, DashboardSnapshot, OperationCase } from "../../types";
import { L, term } from "../i18n.ts";
import { shortStamp } from "../time-format.ts";
import { latestObservedAt } from "../workspace-state.ts";
import { cropRows, cropTotals } from "./crop-rows.ts";
import { incidents, openIncidents } from "./incidents.ts";
import { deviceView, tally } from "./schematic.ts";

/**
 * "This farm now", the line of figures under the system's name. Everything in
 * it is counted by the rules the console itself counts by, so the introduction
 * and the dashboard never say two different numbers. A figure that has not
 * arrived is null and is never shown as a zero.
 */
export type FarmNow = {
  farm: string;
  /** How the readings are coming in, in the words of the dashboard's bar, and the time of the newest one. */
  line: { state: "ok" | "wait" | "down"; text: string; at: string | null };
  crops: { planted: number; tiers: number } | null;
  machines: { running: number; total: number } | null;
  /** Faults that are still open: alerts of one fault count once. */
  alerts: { count: number; tone: "danger" | "attention" | "none" } | null;
};

export function farmNow(input: {
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  /** The farm was asked and did not answer. */
  unreached: boolean;
  /** The public demo: the readings are a recording played back, and are never called live. */
  replay: boolean;
  layout: FarmLayout | null;
  cycles: CropCycle[];
  cyclesState: "loading" | "ready" | "failed";
  cases: readonly OperationCase[];
  approvals: readonly Approval[];
  now?: number;
}): FarmNow {
  const { snapshot, connected, unreached, replay, layout, cycles, cyclesState, cases, approvals, now = Date.now() } = input;
  const waiting = !snapshot && !unreached;
  const views = (snapshot?.actuators ?? []).map((d) => deviceView(d, { metrics: snapshot!.metrics, alerts: snapshot!.alerts, approvals, now }));
  const count = tally(views);
  const open = snapshot ? openIncidents(incidents(snapshot.alerts, cases)) : [];
  const grown = layout && cyclesState === "ready" ? cropTotals(layout, cropRows(layout, cycles, now)) : null;
  return {
    farm: term(layout?.farm?.name ?? layout?.name) || L("우리 농장", "Our farm"),
    line: {
      state: connected && !replay ? "ok" : waiting || connected ? "wait" : "down",
      text: connected ? (replay ? L("기록 재생", "Replay") : L("정상 수신", "Receiving")) : waiting ? L("연결 중", "Connecting") : L("수신 끊김", "Disconnected"),
      at: snapshot ? shortStamp(latestObservedAt(snapshot.metrics), new Date(now)) : null,
    },
    crops: grown && { planted: grown.planted, tiers: grown.tiers },
    machines: views.length ? { running: count.running, total: count.total } : null,
    alerts: snapshot ? { count: open.length, tone: !open.length ? "none" : open.some((i) => i.severity === "critical") ? "danger" : "attention" } : null,
  };
}
