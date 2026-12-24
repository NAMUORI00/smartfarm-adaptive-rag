import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { labelWidth } from './farmer/console/plan-geometry.ts'
import { change, domain, hourTicks, nameRoom, reading, sensorInDoubt, shortened, spread, ticks, zoneSlot } from './farmer/console/readings.ts'

const metric = (over = {}) => ({ key: 'air_temperature_c', label: '재배실 온도', value: '18.0', unit: '°C', delta: '', trend: 'steady', tone: 'mint', icon: 'thermometer', status: 'normal', quality: 'good', zoneId: 'zone-a', ...over }) as never
const range = [{ metric: 'air_temperature_c', lower: 6, upper: 20 }] as never[]
const at = (min: number, value: number) => ({ time: new Date(Date.UTC(2026, 9, 9, 0, min)).toISOString(), value })

test('a reading is judged only against the farm range it has', () => {
  assert.equal(reading(metric(), range).state, 'ok')
  assert.equal(reading(metric({ value: '4' }), range).state, 'low')
  assert.equal(reading(metric({ value: '21' }), range).state, 'high')
  assert.equal(reading(metric({ key: 'co2_ppm', value: '559' }), range).state, 'none')
  assert.equal(reading(metric({ key: 'co2_ppm', value: '559' }), range).gauge, null)
})

test('a sensor in doubt is never judged high or low', () => {
  const bad = metric({ value: '65', quality: 'bad' })
  assert.equal(reading(bad, range).state, 'suspect')
  assert.equal(reading(bad, range).gauge, null)
  const alert = [{ kind: 'sensor_health', zoneId: 'zone-a', status: 'new' }] as never[]
  assert.equal(sensorInDoubt(metric(), alert), true)
  assert.equal(sensorInDoubt(metric({ zoneId: 'zone-b' }), alert), false)
  assert.equal(sensorInDoubt(metric({ key: 'relative_humidity_pct' }), alert), false)
})

test('stopped readings say so before anything else but doubt', () => {
  assert.equal(reading(metric(), range, [], false).state, 'stale')
  assert.equal(reading(metric({ quality: 'stale' }), range).state, 'stale')
})

test('change over an hour needs an hour of record', () => {
  assert.equal(change([at(0, 16), at(30, 17), at(60, 18)]), 2)
  assert.equal(change([at(40, 17), at(60, 18)]), null)
  assert.equal(change([at(0, 16)]), null)
})

test('what a sensor read while it was in doubt is not the start of a change', () => {
  const samples = [at(0, 65), at(30, 65), at(40, 18), at(60, 18.2), at(100, 18.4)]
  assert.equal(change(samples.slice(0, 4))?.toFixed(1), '-46.8')
  assert.equal(change(samples.slice(0, 4), 3600_000, at(35, 0).time), null)
  assert.equal(change(samples, 3600_000, at(35, 0).time)?.toFixed(1), '0.4')
})

test('axis ranges and ticks', () => {
  const [lo, hi] = domain([560, 560], 0)
  assert.ok(lo < 560 && hi > 560 && hi - lo >= 11)
  assert.equal(domain([0, 0.0008], 1)[0], 0)
  assert.deepEqual(ticks(5, 21, 4), [5, 10, 15, 20])
  assert.deepEqual(ticks(1.5, 2.7, 4), [1.5, 2, 2.5])
  // Where a step of 50 leaves one lone tick the next finer one is 20, not 10: eight figures on a low chart ran together.
  assert.deepEqual(ticks(515, 590, 2), [520, 540, 560, 580])
  for (const [lo, hi] of [[14.9, 19.1], [554, 566], [65.5, 78.2], [0.3, 0.72], [-3, 9]]) for (const about of [2, 3, 4]) {
    const marks = ticks(lo, hi, about)
    assert.ok(marks.length >= 2 && marks.length <= 7, `${lo} to ${hi}, about ${about}: ${marks}`)
  }
  const t0 = Date.UTC(2026, 9, 9, 1, 27), t1 = Date.UTC(2026, 9, 9, 11, 18)
  const hours = hourTicks(t0, t1, 6)
  assert.ok(hours.length <= 6 && hours.every((t) => new Date(t + 9 * 3600_000).getUTCMinutes() === 0))
})

test('a column of zone names stays as it is for short names and takes two lines for long ones', () => {
  assert.equal(nameRoom(['A구역', 'B구역'], 16, 52, 128), 52)
  assert.equal(nameRoom([], 16, 52, 128), 52)
  const wide = (t: string) => labelWidth(t, 16) * 1.06
  // At a space where there is one, the longer half deciding; anywhere else a letter to spare on either line.
  assert.equal(nameRoom(['A구역', '동쪽 딸기 온실'], 16, 52, 128), wide('동쪽 딸기'))
  const solid = nameRoom(['북쪽육묘재배실이층동'], 16, 52, 128)
  assert.ok(solid >= wide('북쪽육묘재') && solid < wide('북쪽육묘재배실이층동'))
  assert.equal(nameRoom(['아주아주아주긴이름의구역하나더길게길게'], 16, 52, 128), 128)
})

test('the labels at the ends of the lines never touch, however many zones there are', () => {
  assert.deepEqual(spread([10, 80], 17), [10, 80])
  assert.deepEqual(spread([50, 50], 17), [41.5, 58.5], 'two on one height part evenly about it')
  assert.deepEqual(spread([50, 50, 50], 17), [33, 50, 67])
  assert.deepEqual(spread([10, 20, 60], 17), [6.5, 23.5, 60])
  for (const heights of [[40, 41, 42, 43], [0, 16, 32, 100], [5, 5, 30, 31, 31]]) {
    const at = spread(heights, 17)
    assert.ok(at.every((y, i) => !i || y - at[i - 1] >= 17 - 1e-9), `${heights}: ${at}`)
  }
  assert.deepEqual([0, 1, 2, 3].map(zoneSlot), [1, 2, 3, 4])
  assert.equal(shortened('A구역', 60, 13), 'A구역')
  const short = shortened('북쪽 육묘 재배실 이층', 60, 13)
  assert.ok(short.endsWith('…') && labelWidth(short, 13) <= 60)
})

test('the note under the worked-out values says what each is counted from', () => {
  // services/telemetry/app/derived_metrics.py: the light of now times the hours since 06:00, 12 at most; degrees above 18.
  const note = readFileSync(new URL('./farmer/SensorReadings.tsx', import.meta.url), 'utf8')
  for (const said of ['오늘 6시부터', '최대 12시간까지', '18 °C를 넘은', 'since 06:00 today, up to 12 hours', 'degrees above 18 °C']) assert.ok(note.includes(said), said)
})
