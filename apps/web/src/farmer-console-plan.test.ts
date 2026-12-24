import assert from 'node:assert/strict'
import test from 'node:test'
import { aisleWalk, cardPlace, clearSpot, fitting, gridOf, labelWidth, neighbour, planGeometry, roomNames, walkLanes } from './farmer/console/plan-geometry.ts'
import { setLang } from './farmer/i18n.ts'

const beds = Array.from({ length: 18 }, (_, i) => ({ id: `bed-${i + 1}`, position: { x: (i % 6) * 3.1 - 7.75, y: 0, z: Math.floor(i / 6) * 4.5 - 4.5 } })) as never[]

test('the bed grid follows the beds own positions', () => {
  const g = gridOf({ beds })
  assert.equal(g.cols, 6)
  assert.equal(g.rows, 3)
  assert.deepEqual(g.cell.get('bed-10'), { col: 3, row: 1 })
})

test('the drawing never leaves its box when the box is large enough', () => {
  for (const [w, h] of [[880, 480], [1040, 460], [1000, 520], [1520, 696], [2080, 1056]]) {
    const g = planGeometry(w, h, 6, 3)
    assert.equal(g.rooms, 'right', `${w}`)
    assert.equal(g.w, w); assert.equal(g.h, h)
    assert.ok(g.house.x + g.house.w + g.side + g.room.w <= w, `${w}x${h}`)
    assert.ok(g.house.y >= 57 && g.house.y + g.house.h + 57 <= h, `${w}x${h}`)
    assert.ok(g.room.h * 2 <= g.house.h, `rooms ${g.room.h} in ${g.house.h}`)
  }
})

test('a narrow box puts the plant rooms under the house', () => {
  const g = planGeometry(664, 620, 6, 3)
  assert.equal(g.rooms, 'below')
  assert.ok(g.cellW >= 80)
  assert.ok(g.house.y + g.house.h + 57 + g.room.h <= g.h)
})

test('a box too small for the smallest rack grows instead of shrinking the words', () => {
  const g = planGeometry(420, 300, 6, 3)
  assert.ok(g.w > 420 && g.h > 300)
  assert.equal(g.cellW, 70)
})

test('with the chat open beside the briefing the house still fits its column', () => {
  for (const w of [540, 566, 640]) assert.equal(planGeometry(w, 480, 6, 3).w, w, `${w}`)
})

test('more room gives more words', () => {
  assert.equal(planGeometry(1520, 696, 6, 3).detail, 'full')
  assert.equal(planGeometry(1040, 516, 6, 3).detail, 'tiers')
  assert.equal(planGeometry(664, 640, 6, 3).detail, 'tiers')
  assert.equal(planGeometry(620, 620, 6, 3).detail, 'small')
})

test('the longest wording that fits is taken', () => {
  assert.ok(labelWidth('선발 계통 17포기', 13) > labelWidth('달마 24포기', 13))
  assert.equal(fitting(['선발 계통 17포기', '선발 계통', '17포기'], 60, 13), '선발 계통')
  assert.equal(fitting(['선발 계통 17포기'], 10, 13), '')
})

test('arrow keys go to the nearest item in that direction', () => {
  const items = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }, { id: 'c', x: 0, y: 100 }, { id: 'd', x: 100, y: 100 }]
  assert.equal(neighbour(items, items[0], 'ArrowRight')?.id, 'b')
  assert.equal(neighbour(items, items[0], 'ArrowDown')?.id, 'c')
  assert.equal(neighbour(items, items[3], 'ArrowLeft')?.id, 'c')
  assert.equal(neighbour(items, items[0], 'ArrowUp'), null)
})

test('the card stands beside what it is about and whole inside what is on screen', () => {
  const view = { left: 0, top: 0, right: 1040, bottom: 460 }, card = { w: 280, h: 240 }
  const inside = (p: { left: number; top: number }, v = view) => p.left >= v.left && p.top >= v.top && p.left + card.w <= v.right && p.top + card.h <= v.bottom
  const over = (p: { left: number; top: number }, b: typeof view) => p.left < b.right && p.left + card.w > b.left && p.top < b.bottom && p.top + card.h > b.top
  const bed = { left: 200, top: 80, right: 300, bottom: 170 }
  assert.deepEqual(cardPlace(bed, card, view), { left: 310, top: 80 })
  // At the right edge it goes to the left of it, at the foot it moves up.
  const far = { left: 840, top: 400, right: 1020, bottom: 440 }
  assert.deepEqual(cardPlace(far, card, view), { left: 550, top: 212 })
  for (const at of [bed, far, { left: 0, top: 0, right: 40, bottom: 40 }, { left: 1000, top: 0, right: 1040, bottom: 60 }]) {
    const p = cardPlace(at, card, view)
    assert.ok(inside(p) && !over(p, at), JSON.stringify({ at, p }))
  }
  // Scrolled half way down, "on screen" starts where the window does.
  const low = { left: 0, top: 300, right: 1040, bottom: 700 }
  assert.ok(inside(cardPlace({ left: 200, top: 280, right: 300, bottom: 370 }, card, low), low))
  // No room at either side: under it, or over it.
  const wide = { left: 100, top: 20, right: 940, bottom: 60 }
  assert.deepEqual(cardPlace(wide, card, view), { left: 100, top: 70 })
  assert.deepEqual(cardPlace({ ...wide, top: 400, bottom: 440 }, card, view), { left: 100, top: 150 })
})

test('a numbered mark takes the first place where it covers nothing', () => {
  const offers = [{ x: 100, y: 100 }, { x: 50, y: 100 }, { x: 0, y: 100 }]
  assert.equal(clearSpot(offers, []), offers[0])
  assert.equal(clearSpot(offers, [{ left: 95, top: 95, right: 130, bottom: 105 }]), offers[1])
  // Everything is taken: the place that covers least.
  assert.equal(clearSpot(offers, [{ left: 90, top: 90, right: 110, bottom: 110 }, { left: 40, top: 90, right: 60, bottom: 110 }, { left: -10, top: 90, right: -6, bottom: 110 }]), offers[2])
})

test('the walking line keeps to the aisles and never runs over a rack', () => {
  for (const [w, h] of [[540, 700], [620, 560], [840, 460], [1040, 482], [1520, 620], [2160, 900]]) {
    const g = planGeometry(w, h, 6, 3), lanes = walkLanes(g), { house, cellW, cellH, rackW, rackH } = g
    const racks = Array.from({ length: g.cols * g.rows }, (_, i) => {
      const left = house.x + (i % g.cols) * cellW + (cellW - rackW) / 2, top = house.y + Math.floor(i / g.cols) * cellH + 25
      return { left, top, right: left + rackW, bottom: top + rackH }
    })
    // Stops as the plan has them: in an aisle, beside a rack, over the wall at a corner, at the entrance.
    const stops = [
      { x: house.x + cellW * 2.4, y: house.y + cellH + 9.5 }, { x: house.x - 34, y: house.y - 22 }, { x: house.x + cellW * 4 + 25, y: house.y + cellH + 5 },
      { x: house.x + cellW * 4, y: house.y + cellH * 1.6 }, { x: house.x + cellW * 5 - 14, y: house.y + cellH + 12 }, { x: house.x + house.w + 30, y: house.y + house.h + 17 }, { x: house.x + 100, y: house.y + house.h + 15 },
    ]
    const line = aisleWalk(stops, lanes)
    assert.deepEqual(line[0], stops[0])
    assert.deepEqual(line.at(-1), stops.at(-1))
    let next = 0
    for (const p of line) if (next < stops.length && p.x === stops[next].x && p.y === stops[next].y) next += 1
    assert.equal(next, stops.length, 'every stop is on the line, in order')
    line.slice(1).forEach((b, i) => {
      const a = line[i]
      assert.ok(a.x === b.x || a.y === b.y, 'only along or across the house')
      const box = { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) }
      for (const r of racks) assert.ok(box.right <= r.left || box.left >= r.right || box.bottom <= r.top || box.top >= r.bottom, JSON.stringify({ w, h, a, b, r }))
    })
  }
})

test('the walking line takes the short way, and one stop draws nothing to walk', () => {
  const g = planGeometry(1040, 482, 6, 3), lanes = walkLanes(g)
  const length = (line: { x: number; y: number }[]) => line.slice(1).reduce((n, p, i) => n + Math.abs(p.x - line[i].x) + Math.abs(p.y - line[i].y), 0)
  const a = { x: lanes.gaps[1], y: lanes.aisles[1] }, b = { x: lanes.gaps[4], y: lanes.aisles[2] }
  // On crossings of the lanes the walk is as long as the two sides of the corner, and no longer.
  assert.equal(length(aisleWalk([a, b], lanes)), Math.abs(a.x - b.x) + Math.abs(a.y - b.y))
  assert.equal(length(aisleWalk([b, a], lanes)), Math.abs(a.x - b.x) + Math.abs(a.y - b.y))
  assert.deepEqual(aisleWalk([a], lanes), [a])
  assert.deepEqual(aisleWalk([], lanes), [])
  // Two stops at one place add no corner.
  assert.deepEqual(aisleWalk([a, a], lanes), [a])
})

test('the equipment rooms are named in one form, the longest that fits them all', () => {
  const rooms = (a: number, b: number) => [{ label: 'A구역', width: a }, { label: 'B구역', width: b }]
  assert.deepEqual(roomNames(rooms(200, 200)).map((r) => r.shown), ['A구역 설비실', 'B구역 설비실'])
  // One of them has less space: "6 manual" stands at its head.
  assert.deepEqual(roomNames(rooms(200, 50)).map((r) => r.shown), ['설비실', '설비실'])
  assert.deepEqual(roomNames(rooms(200, 50)).map((r) => r.said), ['A구역 설비실', 'B구역 설비실'])
  setLang('en')
  try {
    assert.deepEqual(roomNames(rooms(200, 200)).map((r) => r.shown), ['Zone A equipment room', 'Zone B equipment room'])
    assert.deepEqual(roomNames(rooms(200, 125)).map((r) => r.shown), ['Equipment room A', 'Equipment room B'])
    assert.deepEqual(roomNames(rooms(200, 10)).map((r) => [r.shown, r.said]), [['Room A', 'Equipment room A'], ['Room B', 'Equipment room B']])
  } finally { setLang('ko') }
  assert.deepEqual(roomNames([]), [])
})
