import type { Metric, TelemetryPoint } from './types.ts'

type TelemetryField = keyof Omit<TelemetryPoint, 'time'>
const metricFields: Array<[string, TelemetryField]> = [
  ['air_temperature_c', 'temperature'],
  ['relative_humidity_pct', 'humidity'],
  ['co2_ppm', 'co2'],
  ['supply_ec_ds_m', 'ec'],
  ['root_zone_temperature_c', 'rootZoneTemperature'],
  ['substrate_moisture_pct', 'substrateMoisture'],
  ['irrigation_flow_l_min', 'irrigationFlow'],
  ['irrigation_pressure_bar', 'irrigationPressure'],
  ['ppfd_umol_m2_s', 'ppfd'],
  ['supply_ph', 'supplyPh'],
  ['drain_ec_ds_m', 'drainEc'],
  ['drain_ph', 'drainPh'],
  ['tank_level_pct', 'tankLevel'],
  ['pump_current_a', 'pumpCurrent'],
]

const MINUTE_MS = 60_000

/**
 * A zone's recorded line, going on to the values shown now. What was recorded
 * is never changed: a value read later than the last record is a point of its
 * own at the time it was read, and one that is not later, or whose time is not
 * known, adds nothing, nor does one read within a minute of it that says the
 * same. Values read within one minute share a point, whose other fields say
 * nothing (NaN, as a gap in the record does).
 */
export function synchronizeTelemetryLatest(points: TelemetryPoint[], metrics: Metric[]) {
  const end = points.at(-1), recorded = Date.parse(end?.time ?? '')
  if (!Number.isFinite(recorded)) return points
  const later = metricFields
    .flatMap(([key, field]) => metrics
      .filter((metric) => metric.key === key && metric.quality !== 'bad' && metric.quality !== 'stale' && metric.quality !== 'missing')
      .map((metric) => ({ field, value: Number.parseFloat(metric.value), at: Date.parse(metric.observedAt ?? '') })))
    .filter(({ field, value, at }) => Number.isFinite(value) && at > recorded && (at - recorded >= MINUTE_MS || value !== end?.[field]))
    .sort((a, b) => a.at - b.at)
  const added: Array<{ from: number; point: TelemetryPoint }> = []
  for (const { field, value, at } of later) {
    let last = added.at(-1)
    if (!last || at - last.from >= MINUTE_MS) {
      last = { from: at, point: { ...(Object.fromEntries(metricFields.map(([, name]) => [name, Number.NaN])) as Omit<TelemetryPoint, 'time'>), time: '' } }
      added.push(last)
    }
    last.point[field] = value
    last.point.time = new Date(at).toISOString()
  }
  return [...points, ...added.map(({ point }) => point)]
}
