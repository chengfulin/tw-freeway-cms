import { describe, expect, it } from 'vitest'
import { isOverlap } from '@/domain/geometry'
import { aheadView } from '@/domain/ahead'
import { makePosition } from '@/domain/locateMachine'
import { snapshotFromStatus, type Category, type Highway, type HighwayId, type HighwaysResponse, type StatusResponse } from '@/domain/types'
import { loadSnapshot } from '../fakes/fakeApi'

// T067：FR-060 平面／高架重疊註記（research R-7：國 1 且里程落在 elevatedRanges 內；端點含入）
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
const ranges = hw('1').elevatedRanges
const ALL = new Set<Category>(['accident', 'obstacle', 'congestion', 'work', 'weather'])

describe('isOverlap (FR-060)', () => {
  it('fixture ranges are 汐五／五楊 11.7–69.3K', () => {
    expect(ranges).toEqual([{ fromKm: 11.7, toKm: 69.3 }])
  })
  it('國 1 within range → true (scenario D 34.5K)', () => {
    expect(isOverlap('1', 34.5, ranges)).toBe(true)
    expect(isOverlap('1', 30, ranges)).toBe(true)
  })
  it('endpoints included', () => {
    expect(isOverlap('1', 11.7, ranges)).toBe(true)
    expect(isOverlap('1', 69.3, ranges)).toBe(true)
  })
  it('outside range → false', () => {
    expect(isOverlap('1', 11.6, ranges)).toBe(false)
    expect(isOverlap('1', 69.4, ranges)).toBe(false)
    expect(isOverlap('1', 100, ranges)).toBe(false)
  })
  it('non-國 1 → false even with ranges', () => {
    expect(isOverlap('3', 31.2, ranges)).toBe(false)
    expect(isOverlap('5', 30, ranges)).toBe(false)
    expect(isOverlap('2', 15, [{ fromKm: 0, toKm: 20 }])).toBe(false)
  })
  it('position and view carry overlap regardless of events', () => {
    const pos = makePosition(hw('1'), 'S', 34.5)
    expect(pos.overlap).toBe(true)
    expect(makePosition(hw('1'), 'S', 100).overlap).toBe(false)
    expect(makePosition(hw('3'), 'S', 31.2).overlap).toBe(false)
    const full = snapshotFromStatus(loadSnapshot<StatusResponse>('status-1-scnD'))
    const empty = { ...full, events: [], messages: [] }
    for (const km of [34.5, 100]) {
      const p = makePosition(hw('1'), 'S', km)
      expect(aheadView(full, p, 1, ALL, hw('1')).overlap).toBe(aheadView(empty, p, 1, ALL, hw('1')).overlap)
    }
    expect(aheadView(empty, pos, 1, ALL, hw('1')).overlap).toBe(true)
  })
})
