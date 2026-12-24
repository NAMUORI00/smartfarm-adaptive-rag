import type { Actuator, DashboardSnapshot } from "../../types";
import { controlHold } from "../control-gate.ts";
import type { ControlHold } from "../control-gate";
import { L, term } from "../i18n.ts";

/**
 * What stands in the way of a change to one machine, in the order the server
 * would refuse it; null when nothing does. The form, the review and the sending
 * itself all ask here, so nothing leaves past what the screen says.
 */
export type Gate = { why: "line" | "absent" | "silent" | "closed" | "unplaced" } | { why: "hold"; hold: ControlHold };

export function changeGate(d: Actuator | null, snapshot: Pick<DashboardSnapshot, "operationalControlAllowed" | "metrics" | "alerts">, connected: boolean, now = Date.now()): Gate | null {
  if (!connected) return { why: "line" };
  // A proposal can outlive its machine's report: nothing is known then of how it stands or of what holds it back.
  if (!d) return { why: "absent" };
  if (d.health === "offline") return { why: "silent" };
  if (!snapshot.operationalControlAllowed) return { why: "closed" };
  if (!d.zoneId) return { why: "unplaced" };
  if (d.capability?.action === "recalibrate_air_temperature_sensor") return null;
  // The server's pause during a room-temperature sensor alert, else only the readings this machine moves (control-gate.ts).
  // An alert without a zone counts for zone A, as the server counts it.
  const hold = controlHold(d.target, snapshot.metrics.filter((m) => m.zoneId === d.zoneId), snapshot.alerts.filter((a) => (a.zoneId ?? "zone-a") === d.zoneId), connected, now);
  return hold && { why: "hold", hold };
}

/** Why it cannot be changed now, and what opens it again. */
export function gateText(gate: Gate, zone: string): string {
  switch (gate.why) {
    case "line": return L("값을 받지 못하고 있습니다. 다시 받으면 바꿀 수 있습니다.", "No readings are arriving. It opens again once they do.");
    case "absent": return L("이 설비의 보고가 없어 바꿀 수 없습니다.", "Nothing is reported for this device, so it cannot be changed.");
    case "silent": return L("설비가 응답하지 않습니다. 연결을 먼저 확인하세요.", "The device is not responding. Check its connection first.");
    case "closed": return L("현재 입력 상태에서는 조절을 허용하지 않습니다.", "Adjustment is not allowed in the current input mode.");
    case "unplaced": return L("설비가 어느 구역에 연결됐는지 확인하세요.", "Check which zone this equipment belongs to.");
    case "hold": {
      const { metric, issue, zoneWide } = gate.hold;
      if (zoneWide) return L(`재배실 온도 센서 경보가 풀리면 다시 바꿀 수 있습니다. 그동안 ${zone}에서는 온도 센서 재보정만 할 수 있습니다.`, `Equipment here can be changed again once the room temperature sensor alert clears. Until then only that sensor can be recalibrated in ${zone}.`);
      return metric ? L(`${zone} ${metric.label} 값이 '${issue}' 상태입니다. 센서를 점검하면 다시 열립니다.`, `${zone} ${term(metric.label)}: ${issue}. It opens again once the sensor is checked.`)
        : L(`${zone}에서 받은 측정값이 없습니다.`, `No readings from ${zone}.`);
    }
  }
}
