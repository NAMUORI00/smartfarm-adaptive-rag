import assert from 'node:assert/strict'
import test from 'node:test'
import { synchronizeTelemetryLatest } from './dashboard-trends.ts'
import type { Metric, TelemetryPoint } from './types.ts'

const point: TelemetryPoint = {
  time: '10:00', temperature: 17.5, humidity: 63, co2: 560, ec: 2.1,
  rootZoneTemperature: 16.0, substrateMoisture: 59.2, irrigationFlow: 0, irrigationPressure: 0.15,
  ppfd: 430, supplyPh: 6.2, drainEc: 2.3,
}

function metric(key: string, value: string, zoneId: string, observedAt: string | null = null): Metric {
  return {
    key, value, zoneId, observedAt, label: key, unit: '', delta: '', trend: 'steady', tone: 'mint', icon: 'cloud', status: 'normal',
  }
}

test('updates the trend endpoint only from the explicitly selected zone metrics', () => {
  const recorded = { ...point, time: '2026-12-22T01:00:00.000Z' }
  const updated = synchronizeTelemetryLatest([recorded], [
    metric('root_zone_temperature_c', '16.4', 'zone-b', '2026-12-22T01:05:10.000Z'),
    metric('substrate_moisture_pct', '61.7', 'zone-b', '2026-12-22T01:05:12.000Z'),
    metric('air_temperature_c', '17.9', 'zone-b', '2026-12-22T01:05:12.000Z'),
  ])
  assert.equal(updated.length, 2)
  assert.deepEqual(updated[0], recorded, 'what was recorded stays')
  assert.equal(updated[1].time, '2026-12-22T01:05:12.000Z')
  assert.equal(updated[1].rootZoneTemperature, 16.4)
  assert.equal(updated[1].substrateMoisture, 61.7)
  assert.equal(updated[1].temperature, 17.9)
  assert.ok(Number.isNaN(updated[1].ec), 'a reading that did not come is a gap, not the last one again')
})

test('does not turn missing, stale, or bad sensor readings into a false trend endpoint', () => {
  const rawLatest = { ...point, time: '10:10', rootZoneTemperature: 15.8, temperature: 17.7 }
  const missingRoot = { ...metric('root_zone_temperature_c', '0', 'zone-a'), quality: 'missing' as const }
  const staleTemperature = { ...metric('air_temperature_c', '99', 'zone-a'), quality: 'stale' as const }
  const updated = synchronizeTelemetryLatest([point, rawLatest], [missingRoot, staleTemperature])

  assert.equal(updated.at(-1)?.rootZoneTemperature, 15.8)
  assert.equal(updated.at(-1)?.temperature, 17.7)
})

test('a recorded value is never written over by the one shown now', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 22, 1, minute)).toISOString()
  const record = [{ ...point, time: at(0), temperature: 20 }, { ...point, time: at(5), temperature: 21 }]
  const now = (minute: number | null) => synchronizeTelemetryLatest(record, [metric('air_temperature_c', '18.0', 'zone-a', minute === null ? null : at(minute))])
  assert.deepEqual(now(7).map((p) => p.temperature), [20, 21, 18])
  assert.equal(now(7).at(-1)?.time, at(7))
  for (const known of [5, 3, null]) assert.deepEqual(now(known), record, 'not later, or not known when: the record stands')
  const soon = (value: string) => synchronizeTelemetryLatest(record, [metric('air_temperature_c', value, 'zone-a', new Date(Date.parse(at(5)) + 1_000).toISOString())])
  assert.deepEqual(soon('21.0'), record, 'the same value a second later is not a second row')
  assert.deepEqual(soon('20.5').map((p) => p.temperature), [20, 21, 20.5])
  assert.deepEqual(synchronizeTelemetryLatest([], [metric('air_temperature_c', '18.0', 'zone-a', at(7))]), [])
  const apart = synchronizeTelemetryLatest(record, [metric('air_temperature_c', '18.0', 'zone-a', at(6)), metric('co2_ppm', '600', 'zone-a', at(9))])
  assert.deepEqual(apart.map((p) => p.time), [at(0), at(5), at(6), at(9)], 'read at two times: each keeps its own')
})
