import type { Actuator } from "../../types";
import { L } from "../i18n.ts";

/**
 * How a machine is, in one phrase. One that failed or went silent is only
 * that; one that runs weakly still runs, so both are said, as on the plan.
 */
export function machineText(health: Actuator["health"], running: string): string {
  return health === "fault" ? L("점검", "Needs service") : health === "offline" ? L("응답 없음", "No response")
    : health === "degraded" ? `${running}, ${L("성능 저하", "degraded")}` : running;
}

/** The machines of a zone that are not well, for the line under its name: which one and how, or how many. Null when all are. */
export function unwellText(list: readonly { name: string; health: Actuator["health"] }[]): string | null {
  const unwell = list.filter((d) => d.health && d.health !== "normal");
  if (!unwell.length) return null;
  const [{ name, health }] = unwell;
  if (unwell.length === 1) return `${name} ${health === "fault" ? L("점검", "needs service") : health === "offline" ? L("응답 없음", "not responding") : L("성능 저하", "degraded")}`;
  return unwell.every((d) => d.health === "degraded") ? L(`설비 ${unwell.length}대 성능 저하`, `${unwell.length} devices degraded`) : L(`설비 ${unwell.length}대 점검`, `${unwell.length} devices need service`);
}
