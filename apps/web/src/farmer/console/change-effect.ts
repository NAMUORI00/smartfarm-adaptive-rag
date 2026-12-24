import type { Approval } from "../../types";

/**
 * What a change of a machine did, read from the record. A machine is often
 * changed again soon after, so a reading counts for a change only while the
 * machine stood as that change left it: one taken after the next change says
 * nothing about this one, however late it is.
 */

type Change = Pick<Approval, "id" | "target" | "zoneId" | "status" | "executionStatus" | "createdAtIso" | "executedAt">;

/** When a change reached its machine, or when it was asked for if it never did. */
export const changedAt = (p: Pick<Change, "createdAtIso" | "executedAt">): string | null => p.executedAt ?? p.createdAtIso ?? null;
/** One refused, waiting or failed moved nothing. */
export const reached = (p: Pick<Change, "status" | "executionStatus">) => p.status === "approved" && p.executionStatus === "applied_to_simulator";

/** When the machine was seen to have taken the change: its own reply, or, without one, when the command went out. */
export const appliedAt = (a: { executedAt?: string | null; verification?: { checkedAt?: string | null } | null }): string | null => a.verification?.checkedAt ?? a.executedAt ?? null;

/** The machine's changes on either side of this one: how it stood before began at `from`, how this one left it ended at `until`. Null where none is on record. */
export type Stretch = { from: string | null; until: string | null };
export function stretchOf<T extends Change>(p: T, approvals: readonly T[]): Stretch {
  const at = Date.parse(changedAt(p) ?? "");
  const times = approvals.filter((a) => a.id !== p.id && a.target === p.target && a.zoneId === p.zoneId && reached(a)).map(changedAt)
    .filter((t): t is string => Number.isFinite(Date.parse(t ?? ""))).sort((a, b) => Date.parse(a) - Date.parse(b));
  return { from: times.filter((t) => Date.parse(t) < at).pop() ?? null, until: times.find((t) => Date.parse(t) > at) ?? null };
}

/** The earlier of two moments, where either may be missing. */
export const earlier = (a: string | null, b: string | null) => (a && b ? (Date.parse(a) <= Date.parse(b) ? a : b) : a ?? b);

export type EffectPoint = { t: number; v: number };
export type Effect = { /** Every reading compared, in order. */ points: EffectPoint[]; /** The average before, and of how many readings. */ before: { v: number; n: number }; /** The last reading before the next change. */ after: EffectPoint };
/** The readings within an hour and a half on either side of a change, inside its stretch; null when one side has none. */
export function effectOf(record: readonly EffectPoint[], at: string, { from, until }: Stretch = { from: null, until: null }, reach = 90 * 60_000): Effect | null {
  const t0 = Date.parse(at), start = Math.max(t0 - reach, from ? Date.parse(from) : -Infinity), end = until ? Date.parse(until) : Infinity;
  const points = record.filter((p) => Number.isFinite(p.v) && p.t >= start && p.t <= t0 + reach && p.t < end).sort((a, b) => a.t - b.t);
  const before = points.filter((p) => p.t < t0), after = points.filter((p) => p.t >= t0);
  if (!before.length || !after.length) return null;
  return { points, before: { v: before.reduce((sum, p) => sum + p.v, 0) / before.length, n: before.length }, after: after[after.length - 1] };
}
