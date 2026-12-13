import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { diffEvents, diffNewEventIds, retainIds, toggleId, withId } from '@/domain/eventDiff'
import type { ApiEvent, Category, Snapshot } from '@/domain/types'

// T083：FR-017（新事件以 Event.id diff）、S3-22（消失事件移除、不保留歷史）、FR-040（展開狀態以 id 保存，跨更新與篩選保留）
const DT = new Date('2026-12-12T08:43:00+08:00')

function ev(id: string, category: Category = 'congestion'): ApiEvent {
  return {
    id,
    category,
    highway: '1',
    direction: 'N',
    level: null,
    kmFrom: 106,
    kmTo: 100,
    nearFrom: '頭份',
    nearTo: '新竹系統',
    segments: [{ kmFrom: 106, kmTo: 100, nearFrom: '頭份', nearTo: '新竹系統' }],
    summary: '車速 30 以下',
    sources: [{ boardId: 'b', boardDirection: 'N', boardLevel: null, boardKm: 108.5, text: 't' }],
  }
}
function snap(ids: string[]): Snapshot {
  return { highway: '1', dataTime: DT, events: ids.map((id) => ev(id)), messages: [] }
}

describe('diffNewEventIds (FR-017)', () => {
  it('returns ids present in next but not in prev, in next order', () => {
    expect(diffNewEventIds(snap(['a']), snap(['a', 'b', 'c']))).toEqual(['b', 'c'])
    expect(diffNewEventIds(snap(['c', 'a']), snap(['b', 'a', 'd']))).toEqual(['b', 'd'])
  })
  it('initial load (no previous snapshot) marks nothing as new', () => {
    expect(diffNewEventIds(null, snap(['a', 'b']))).toEqual([])
  })
  it('same ids with changed content are not new', () => {
    const next = { ...snap(['a']), events: [{ ...ev('a'), summary: '車速 20 以下' }] }
    expect(diffNewEventIds(snap(['a']), next)).toEqual([])
  })
})

describe('diffEvents (S3-22)', () => {
  it('lists added and removed ids', () => {
    expect(diffEvents(snap(['a', 'b']).events, snap(['b', 'c']).events)).toEqual({ added: ['c'], removed: ['a'] })
  })
  it('no previous: nothing added or removed', () => {
    expect(diffEvents(null, snap(['a']).events)).toEqual({ added: [], removed: [] })
  })
  it('an event that disappears and comes back is new again (no history kept)', () => {
    const s1 = snap(['a', 'b'])
    const s2 = snap(['b'])
    const s3 = snap(['a', 'b'])
    expect(diffEvents(s1.events, s2.events).removed).toEqual(['a'])
    expect(diffNewEventIds(s2, s3)).toEqual(['a'])
  })
  it('property: added ∩ prev = ∅, removed ∩ next = ∅, prev − removed + added = next (as sets)', () => {
    const ids = fc.uniqueArray(fc.constantFrom<string>('a', 'b', 'c', 'd', 'e', 'f'), { maxLength: 6 })
    fc.assert(
      fc.property(ids, ids, (p, n) => {
        const { added, removed } = diffEvents(snap(p).events, snap(n).events)
        expect(added.every((x) => !p.includes(x))).toBe(true)
        expect(removed.every((x) => !n.includes(x))).toBe(true)
        const rebuilt = new Set([...p.filter((x) => !removed.includes(x)), ...added])
        expect([...rebuilt].sort()).toEqual([...n].sort())
      }),
    )
  })
})

describe('expanded state by Event.id (FR-040)', () => {
  it('toggleId opens then closes, without mutating input', () => {
    const s0 = new Set<string>()
    const s1 = toggleId(s0, 'a')
    expect([...s1]).toEqual(['a'])
    expect(s0.size).toBe(0)
    expect([...toggleId(s1, 'a')]).toEqual([])
  })
  it('withId only opens (strip segment select keeps the card open)', () => {
    const s1 = withId(new Set(['a']), 'a')
    expect([...s1]).toEqual(['a'])
    expect([...withId(s1, 'b')].sort()).toEqual(['a', 'b'])
  })
  it('kept across an update when the event still exists', () => {
    const open = new Set(['a', 'b'])
    expect([...retainIds(open, snap(['a', 'b', 'c']).events)].sort()).toEqual(['a', 'b'])
  })
  it('dropped when the event disappears; reappearing event starts collapsed (S3-22)', () => {
    const open = retainIds(new Set(['a', 'b']), snap(['b']).events)
    expect([...open]).toEqual(['b'])
    expect(retainIds(open, snap(['a', 'b']).events).has('a')).toBe(false)
  })
  it('kept across filtering: retention depends on snapshot events, not on visible ones', () => {
    // 篩選只影響可見事件；展開集合以快照全部事件保留（取消「壅塞」再選回，仍展開）
    const all = [ev('a', 'congestion'), ev('b', 'accident')]
    const open = new Set(['a'])
    const visibleAfterFilter = all.filter((e) => e.category !== 'congestion')
    expect(visibleAfterFilter.map((e) => e.id)).toEqual(['b'])
    expect(retainIds(open, all).has('a')).toBe(true)
  })
  it('returns the same set instance when nothing changes (no needless re-render)', () => {
    const open = new Set(['a'])
    expect(retainIds(open, snap(['a', 'b']).events)).toBe(open)
  })
})
