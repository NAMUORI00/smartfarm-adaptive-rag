import type { Actuator } from "../../types";
import { L } from "../i18n.ts";
import { deviceShortLabel } from "../stage-cues.ts";
import { daysBetween } from "./day-count.ts";

/**
 * What a machine is called wherever it is named by itself: the title of its
 * panel, the card that asks before a change, the briefing, the search. It is
 * the name in the tables; the sensor has its whole name, since "온도 센서"
 * alone is only for a narrow list.
 */
export const deviceName = (target: string | null | undefined, sent: string): string =>
  target === "air_temperature_sensor_reset" ? L("재배실 온도 센서", "Room temperature sensor") : deviceShortLabel(target, sent);

/** What it does, in one line, for somebody who meets the short name first. Null for a machine this screen does not know. */
export function deviceDoes(target: string | null | undefined): string | null {
  switch (target) {
    case "root_zone_chiller": return L("뿌리 쪽 물을 식힘", "Cools the water at the roots");
    case "heater": return L("재배실 공기를 데움", "Warms the room air");
    case "irrigation_pump": return L("양액을 베드로 보냄", "Sends nutrient solution to the beds");
    case "ventilation_fan": return L("재배실 공기를 바꿈", "Changes the room air");
    case "roof_vent": return L("지붕 창으로 더운 공기를 내보냄", "Lets warm air out through the roof");
    case "side_vent": return L("옆 창으로 바깥 공기를 들임", "Lets outside air in at the side");
    case "shade_curtain": return L("햇빛을 가림", "Blocks sunlight");
    case "air_temperature_sensor_reset": return L("재배실 온도를 잼", "Measures the room temperature");
    default: return null;
  }
}

/** Machines among what is registered: the thermometer is listed with them for its recalibration, and is not one. */
export const machineCount = (list: readonly Pick<Actuator, "target">[]) => list.filter((d) => d.target !== "air_temperature_sensor_reset").length;

/** Left running by hand. The temperature sensor's recalibration is reported as manual too; nobody left that running. */
export const leftManual = (d: Pick<Actuator, "mode" | "target">) => d.mode === "manual" && d.target !== "air_temperature_sensor_reset";

/** Days a manual machine's value has stood, by the farm's calendar: a change at 23:45 was made yesterday at 00:03. Null when it is not manual or the time is unknown. */
export function manualDays(d: Pick<Actuator, "mode" | "feedbackAt">, now = Date.now()): number | null {
  if (d.mode !== "manual" || !d.feedbackAt) return null;
  const at = Date.parse(d.feedbackAt);
  return Number.isFinite(at) ? daysBetween(at, now) : null;
}

/**
 * How a machine is being run. A manual one says how long its value has stood:
 * the report's time is that of the last change, not of the switch to manual,
 * so that is all it can say. The farm keeps no rule for how long is too long,
 * so the days are printed and not coloured.
 */
export function modeText(d: Pick<Actuator, "mode" | "feedbackAt">, now = Date.now()): string {
  if (d.mode === "manual") {
    const days = manualDays(d, now);
    return days === null ? L("수동", "Manual")
      : days === 0 ? L("수동, 오늘 바꿈", "Manual, set today")
      : days === 1 ? L("수동, 어제 바꿈", "Manual, set yesterday")
      : L(`수동, ${days}일째 그대로`, `Manual, unchanged for ${days} days`);
  }
  if (d.mode === "off") return L("정지", "Off");
  if (d.mode === "assisted") return L("예약, AI 보조", "Scheduled, AI assisted");
  return d.mode === "scheduled" ? L("예약", "Scheduled") : L("보고 없음", "Not reported");
}

/** The last recorded change of one machine, newest first; `at` is when it was asked. */
export function lastChange<T extends { target: string | null; zoneId?: string | null; createdAtIso?: string }>(approvals: readonly T[], target: string | null | undefined, zoneId: string | null | undefined): T | null {
  return approvals
    .filter((a) => a.target === target && a.zoneId === zoneId && a.createdAtIso)
    .sort((a, b) => Date.parse(b.createdAtIso!) - Date.parse(a.createdAtIso!))[0] ?? null;
}
