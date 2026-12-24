import * as T from "three";
import { buildChiller } from "./chiller";
import type { Build, DeviceInput, DeviceModel, DevState, Palette, Place } from "./cues";
import { floorRing } from "./cues";
import { buildFan } from "./fan";
import { buildHeater } from "./heater";
import { boundsOf } from "./kit";
import { buildRoofVent, buildShade, buildSideVent } from "./openings-bench";
import { buildPump } from "./pump";
import { buildSensor } from "./sensor";

const BUILDERS: Record<string, Build> = {
  root_zone_chiller: buildChiller, irrigation_pump: buildPump, heater: buildHeater, ventilation_fan: buildFan,
  roof_vent: buildRoofVent, side_vent: buildSideVent, shade_curtain: buildShade, air_temperature_sensor_reset: buildSensor,
};
/** What a report says, in the words the models act on. */
export function stateOf(spec: DeviceInput): DevState {
  const level = Math.max(0, Math.min(1, (spec.percent ?? (spec.on ? 100 : 0)) / 100)), fault = spec.health === "fault";
  // A unit in fault stands still: what was asked of it is not what it does.
  const running = spec.on && !fault;
  return { spec, running, level: spec.target === "ventilation_fan" && !running ? 0 : level, fault, state: fault ? "fault" : spec.tone === "attention" || spec.progress === "differs" ? "attention" : spec.progress === "settling" ? "settling" : spec.on || spec.target === "air_temperature_sensor_reset" ? "on" : "off" };
}
/** One registered machine, alone. A kind this file does not know is drawn as a sensor, never as a machine it is not. */
export function buildDevice(target: string | null, o: { palette: Palette; place: Place; label: string }): DeviceModel {
  const built = (BUILDERS[target ?? ""] ?? buildSensor)(o), ring = floorRing(built.group, built.footprint);
  const camera = new T.PerspectiveCamera(), rest = { dt: 0, clock: 0, still: true, camera, px: 100 }, bounds = new T.Box3();
  // Measured both shut and wide open, so nothing leaves the frame as it moves.
  for (const percent of [0, 100]) { built.update(stateOf({ target, on: percent > 0, percent, tone: "ok" }), rest); bounds.union(boundsOf(built.group)); }
  if (built.body) bounds.copy(built.body);
  return { group: built.group, bounds, from: built.from ?? null, update(spec, tick) {
    // One that stopped answering is drawn as it last said, and stands still.
    const s = stateOf(spec), t = spec.health === "offline" ? { ...tick, dt: 0, still: true } : tick;
    built.update(s, t);
    ring(s.state, t);
  } };
}
