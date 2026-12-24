import assert from 'node:assert/strict'
import test from 'node:test'
import { formatRoute, isConsoleHash, isLostHash, parseRoute, VIEWS } from './farmer/console/route.ts'

test('the address shared before still opens the overview', () => {
  assert.deepEqual(parseRoute('#dashboard'), { view: 'map', place: null, params: {} })
  assert.equal(formatRoute({ view: 'map' }), '#dashboard')
})

test('only console addresses are console addresses', () => {
  assert.equal(isConsoleHash('#dashboard/log'), true)
  assert.equal(isConsoleHash('#dashboard?x=1'), true)
  assert.equal(isConsoleHash('#dashboards'), false)
  assert.equal(isConsoleHash(''), false)
  assert.equal(parseRoute('#study-1'), null)
})

test('a view, its settings and an unknown view', () => {
  assert.deepEqual(parseRoute('#dashboard/climate?m=air_temperature_c,supply_ec_ds_m&h=6'), { view: 'climate', place: null, params: { m: 'air_temperature_c,supply_ec_ds_m', h: '6' } })
  assert.deepEqual(parseRoute('#dashboard/nowhere?h=6'), { view: 'map', place: null, params: {} })
  assert.deepEqual(parseRoute('#dashboard?v=3d'), { view: 'map', place: null, params: { v: '3d' } })
})

test('only a screen the console does not have is a lost address', () => {
  for (const hash of ['#dashboard/nowhere', '#dashboard/trend?h=6', '#dashboard/Climate']) assert.equal(isLostHash(hash), true, hash)
  for (const hash of ['#dashboard', '#dashboard/', '#dashboard?v=3d', '#dashboard/zone/zone-a', '#dashboard/bed/bed-99/1', '#dashboard/device/zone-a:none', '#study-1', '', ...VIEWS.map((v) => `#dashboard/${v}`)]) assert.equal(isLostHash(hash), false, hash)
})

test('places keep their identity both ways', () => {
  for (const hash of ['#dashboard/zone/zone-a', '#dashboard/bed/bed-02/3', '#dashboard/device/zone-a:heater', '#dashboard/equipment/zone-b:root_zone_chiller', '#dashboard/log?k=control']) {
    const route = parseRoute(hash)!
    assert.equal(formatRoute(route), hash)
  }
  assert.deepEqual(parseRoute('#dashboard/bed/bed-02/zero')?.place, { kind: 'bed', bedId: 'bed-02', tier: 1 })
})

test('empty settings are left out and odd characters survive', () => {
  assert.equal(formatRoute({ view: 'log', params: { k: 'alert', q: '', z: null } }), '#dashboard/log?k=alert')
  const hash = formatRoute({ view: 'log', params: { q: '온도 & 습도 50%' } })
  assert.equal(parseRoute(hash)?.params.q, '온도 & 습도 50%')
})
