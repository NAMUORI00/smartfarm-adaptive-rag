import type { CropCycle } from "../farm-spatial";
import type { Approval, OperationCase } from "../types";
import type { PatrolEvent } from "../video-api";
import type { BriefAnchor, BriefItem } from "./ai-brief.ts";
import { farmDay } from "./formats.ts";
import { L, place } from "./i18n.ts";
import { incidents, openIncidents } from "./console/incidents.ts";
import { askedValue, changeResult, changeText, draftedByAi } from "./console/log-words.ts";


/** The last seven days in recorded counts: harvests, alerts (one fault once, as on the alarm desk), allowed changes. */
export function weekSummary(input: { cycles: Pick<CropCycle, "bed_id" | "harvests">[]; cases: OperationCase[]; approvals: Pick<Approval, "createdAtIso" | "status" | "executionStatus">[]; beds: { id: string; label: string }[]; now?: number }) {
  const now = input.now ?? Date.now();
  const from = now - 7 * 24 * 60 * 60 * 1000;
  const inWeek = (at?: string | null) => !!at && Number.isFinite(Date.parse(at)) && Date.parse(at) >= from && Date.parse(at) <= now;
  const byBed = new Map<string, { label: string; count: number; kg: number }>();
  let harvestKg = 0, harvestCount = 0;
  for (const c of input.cycles) {
    for (const h of c.harvests ?? []) {
      if (!inWeek(h.harvested_at)) continue;
      harvestKg += h.weight_kg ?? 0;
      harvestCount += 1;
      const label = place(input.beds.find((b) => b.id === c.bed_id)?.label ?? c.bed_id);
      const row = byBed.get(c.bed_id) ?? { label, count: 0, kg: 0 };
      row.count += 1; row.kg += h.weight_kg ?? 0;
      byBed.set(c.bed_id, row);
    }
  }
  const alerts = incidents([], input.cases).filter((i) => inWeek(i.openedAt));
  const controls = input.approvals.filter((a) => inWeek(a.createdAtIso) && a.status === "approved");
  return {
    from: farmDay(from),
    to: farmDay(now),
    harvestKg,
    harvestCount,
    harvestBeds: byBed.size,
    byBed: [...byBed.values()].sort((a, b) => b.kg - a.kg),
    alerts: alerts.length,
    cleared: alerts.filter((i) => !i.open).length,
    controls: controls.length,
    applied: controls.filter((a) => a.executionStatus === "applied_to_simulator").length,
  };
}

export type WeekChange = { id: string; at: string; where: string; text: string; result: string; by: string };

/** The week's device changes, the latest first: when, where, what was asked, how it ended and who asked. */
export function weekChanges(approvals: Pick<Approval, "id" | "createdAtIso" | "target" | "zoneId" | "device" | "requestedValue" | "status" | "executionStatus" | "origin" | "advisorRunId" | "verification">[], zoneLabel: (id: string) => string, now = Date.now()): WeekChange[] {
  const from = now - 7 * 24 * 60 * 60 * 1000;
  return approvals
    .filter((a) => !!a.createdAtIso && Date.parse(a.createdAtIso) >= from && Date.parse(a.createdAtIso) <= now)
    .sort((a, b) => Date.parse(b.createdAtIso!) - Date.parse(a.createdAtIso!))
    .map((a) => {
      const end = changeResult(a);
      return {
        id: a.id, at: a.createdAtIso!, where: a.zoneId ? place(zoneLabel(a.zoneId)) : L("농장 전체", "Whole farm"), text: changeText(a.target, askedValue(a), a.device), result: end.word,
        by: draftedByAi(a) ? L("AI 제안", "AI proposal") : L("작업자 직접", "By hand"),
      };
    });
}

/** Alerts that still stand, whenever they began. A quiet week can still stand under an old alert. */
export function standingAlerts(cases: OperationCase[]): { count: number; since: string | null } {
  const open = openIncidents(incidents([], cases));
  return { count: open.length, since: open.map((i) => i.openedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null };
}

export type WorkStop = { id: string; item: BriefItem; anchor: BriefAnchor | null; urgent: boolean };

type Ground = { zones: readonly { id: string; label: string }[]; beds: readonly { id: string; label: string }[] };
/** Where a piece of work is: its bed, else its zone. */
export function workPlace({ zones, beds }: Ground, { anchor }: BriefItem): string {
  if (!anchor) return "";
  const bed = anchor.kind === "bed" || anchor.kind === "camera" ? beds.find((b) => b.id === anchor.bedId) : undefined;
  return place(bed?.label ?? zones.find((z) => z.id === anchor.zoneId)?.label ?? anchor.zoneId);
}
/** Work read as work, "A구역 센서 점검": also what a tick keeps, for when the item has left the list. */
export function workText(ground: Ground, item: BriefItem): string {
  const where = workPlace(ground, item);
  return where ? L(`${where} ${item.todo}`, `${where}: ${item.todo}`) : item.todo;
}

/** A spot on the house's grid of beds. A bed fills one cell; a camera hangs where the plan draws it. */
type Spot = { col: number; row: number };

/**
 * Today's work in walking order: urgent items first, then zone by zone, each
 * time to the nearest stop not yet visited, the plant room last. Only the
 * brief's own items; nothing is added that the records do not show. Weather is
 * no place to walk to: it stands in its own three-day table under the list.
 */
export function workPlan(items: BriefItem[], beds: { id: string; zone_id: string; position: { x: number; z: number } }[], zoneOrder: string[], cameras: readonly (Spot & { id: string })[] = []): WorkStop[] {
  const along = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const cols = along(beds.map((b) => b.position.x)), rows = along(beds.map((b) => b.position.z));
  // Devices and zone-wide items have no spot of their own: they come after the zone's beds and cameras.
  const spotOf = (a: BriefAnchor | null): Spot | null => {
    const camera = a?.kind === "camera" ? cameras.find((c) => c.id === a.cameraId) : undefined;
    if (camera) return camera;
    const bed = a && "bedId" in a ? beds.find((b) => b.id === a.bedId) : undefined;
    return bed ? { col: cols.indexOf(bed.position.x) + 0.5, row: rows.indexOf(bed.position.z) + 0.5 } : null;
  };
  const stops = items
    .filter((i) => i.go !== "reconnect" && i.ref !== "weather" && i.ref !== "outlook")
    .map((i) => ({ stop: { id: i.id, item: i, anchor: i.anchor, urgent: i.tone === "danger" }, spot: spotOf(i.anchor) }))
    // Row by row to begin with, so that of two equally near stops the one on the left is taken first.
    .sort((a, b) => (a.spot?.row ?? 1e3) - (b.spot?.row ?? 1e3) || (a.spot?.col ?? 0) - (b.spot?.col ?? 0) || Number(a.stop.anchor?.kind === "device") - Number(b.stop.anchor?.kind === "device"));
  const zoneOf = (s: WorkStop) => zoneOrder.find((id) => id === s.anchor?.zoneId) ?? null;
  const walked: WorkStop[] = [];
  let at: Spot = { col: 0, row: 0 };
  const away = (spot: Spot | null) => (spot ? Math.hypot(spot.col - at.col, spot.row - at.row) : Infinity);
  for (const urgent of [true, false]) {
    for (const zoneId of [...zoneOrder, null]) {
      const left = stops.filter(({ stop }) => stop.urgent === urgent && zoneOf(stop) === zoneId);
      while (left.length) {
        const next = left.reduce((best, s) => (away(s.spot) < away(best.spot) ? s : best));
        left.splice(left.indexOf(next), 1);
        at = next.spot ?? at;
        walked.push(next.stop);
      }
    }
  }
  return walked;
}

type Closing = Pick<PatrolEvent, "status" | "outcome" | "history" | "created_at">;
export const closedAt = (e: Closing): string => e.history?.at(-1)?.at ?? e.created_at;
/** Closed by a person who went and dealt with it, or knew who it was. One the camera had wrong was no work. */
export const dealtWith = (e: Closing): boolean => e.status === "resolved" && (e.outcome === "handled" || e.outcome === "authorized");
/** Camera findings dealt with between two moments: work done, though nobody ticked it. The briefing's item of the same finding was `camera-event:<id>`. */
export const cameraWorkDone = <E extends Closing>(events: readonly E[], from: number, now: number): E[] =>
  events.filter((e) => dealtWith(e) && Date.parse(closedAt(e)) >= from && Date.parse(closedAt(e)) <= now);

export type WorkGroup = { zoneId: string | null; stops: { stop: WorkStop; n: number }[] };

/** The job's number for the day, whatever its place in the walk. A job without one is counted from the top. */
export const stopNumber = (stop: WorkStop, at: number) => stop.item.no ?? at + 1;

/**
 * The walk in stretches: stops that follow each other in one zone stand under
 * one heading, each with its own number. A zone visited twice is named twice,
 * because that is how it is walked.
 */
export function workGroups(stops: readonly WorkStop[], done: readonly string[] = []): WorkGroup[] {
  const groups: WorkGroup[] = [];
  stops.forEach((stop, i) => {
    if (done.includes(stop.id)) return;
    const zoneId = stop.anchor?.zoneId ?? null;
    const last = groups[groups.length - 1];
    if (last && last.zoneId === zoneId) last.stops.push({ stop, n: stopNumber(stop, i) });
    else groups.push({ zoneId, stops: [{ stop, n: stopNumber(stop, i) }] });
  });
  return groups;
}
