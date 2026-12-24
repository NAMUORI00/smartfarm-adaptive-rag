import type { DashboardSnapshot } from "../types";

type Lines = Pick<DashboardSnapshot, "generatedAt" | "zones" | "telemetry" | "telemetryByZone">;

/**
 * A full read laid over what is shown. It carries ten hours of past readings
 * and is slower than the quick read, so it must not put back older values of
 * now; and a zone whose past did not come (`lineless`) keeps the one it had.
 */
export function joinLines<T extends Lines>(shown: T | null, next: T, lineless: readonly string[]): T {
  const had = Object.fromEntries(lineless.flatMap((id) => (shown?.telemetryByZone[id] ? [[id, shown.telemetryByZone[id]]] : [])));
  const now = shown && Date.parse(shown.generatedAt) > Date.parse(next.generatedAt) ? shown : next;
  return {
    ...now, telemetryByZone: { ...had, ...next.telemetryByZone },
    telemetry: lineless.includes(next.zones[0] ?? "zone-a") ? shown?.telemetry ?? [] : next.telemetry,
  };
}
