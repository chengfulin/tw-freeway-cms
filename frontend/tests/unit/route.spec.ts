import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  inferDirection,
  routeLabel,
  routeQueryFromParams,
  routeQueryToParams,
  routeSummaryInput,
  routeView,
  type IcRouteQuery,
  type RouteView,
} from '@/domain/route'
import { composeSummary } from '@/domain/summary'
import { snapshotFromStatus, type Category, type Highway, type HighwaysResponse, type HighwayId, type StatusResponse } from '@/domain/types'
import { loadSnapshot } from '../fakes/fakeApi'

// T055：routeView（data-model §3.8；FR-003、FR-010、FR-020、FR-021、FR-041、FR-043）
const ALL: Category[] = ['accident', 'obstacle', 'congestion', 'work', 'weather']
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
const snap = (id: HighwayId) => snapshotFromStatus(loadSnapshot<StatusResponse>(`status-${id}`))
const ic = (highway: HighwayId, from: string, to: string, both = false): IcRouteQuery => ({ mode: 'ic', highway, from, to, both })
const view = (q: IcRouteQuery, selected: Set<Category> = new Set(ALL)): RouteView => routeView(snap(q.highway), q, selected, hw(q.highway))

describe('direction inference (FR-020)', () => {
  it('國 1 頭份→新竹 is northbound; reverse is southbound', () => {
    expect(inferDirection(hw('1'), '頭份', '新竹')).toBe('N')
    expect(inferDirection(hw('1'), '新竹', '頭份')).toBe('S')
  })
  it('國 2 uses E/W', () => {
    expect(inferDirection(hw('2'), '機場端', '大竹')).toBe('E')
    expect(inferDirection(hw('2'), '大竹', '機場端')).toBe('W')
  })
  it('missing or equal endpoints give null', () => {
    expect(inferDirection(hw('1'), '新竹', '新竹')).toBeNull()
    expect(inferDirection(hw('1'), '', '新竹')).toBeNull()
    expect(inferDirection(hw('1'), '不存在', '新竹')).toBeNull()
  })
  it('labels', () => {
    expect(routeLabel(hw('1'), ic('1', '頭份', '新竹'))).toBe('國 1 北向 頭份→新竹')
    expect(routeLabel(hw('1'), ic('1', '頭份', '新竹', true))).toBe('國 1 雙向 頭份↔新竹')
  })
})

describe('URL params', () => {
  it('round-trips ic queries', () => {
    const q = ic('1', '頭份', '新竹', true)
    expect(routeQueryFromParams(routeQueryToParams(q))).toEqual(q)
    expect(routeQueryToParams(ic('1', '頭份', '新竹'))).toEqual({ hw: '1', from: '頭份', to: '新竹' })
  })
  it('rejects bad params', () => {
    expect(routeQueryFromParams({ hw: '4', from: 'a', to: 'b' })).toBeNull()
    expect(routeQueryFromParams({ hw: '1', from: '新竹', to: '新竹' })).toBeNull()
    expect(routeQueryFromParams({ hw: '1', from: '新竹' })).toBeNull()
  })
})

describe('routeView 國 1 頭份→新竹 (S3-02)', () => {
  const v = view(ic('1', '頭份', '新竹'))
  const z = v.zones[0]!
  it('one northbound zone over [95.6, 110.4]', () => {
    expect(v.zones).toHaveLength(1)
    expect(v.label).toBe('國 1 北向 頭份→新竹')
    expect(z).toMatchObject({ direction: 'N', inc: false, lo: 95.6, hi: 110.4, startKm: 110.4, endKm: 95.6 })
  })
  it('ticks include endpoints, ordered by travel direction', () => {
    expect(z.ticks.map((t) => `${t.name} ${t.km}`)).toEqual(['頭份 110.4', '新竹系統 99.6', '新竹 95.6'])
    expect(z.ticks[0]!.f).toBe(0)
    expect(z.ticks[2]!.f).toBe(1)
  })
  it('events sorted by category display order (CATS, not PRI)', () => {
    expect(z.events.map((e) => e.category)).toEqual(['accident', 'congestion', 'work'])
    expect(z.events.map((e) => e.id)).toEqual(['55a039b87da2', 'b2182c402691', '5ba7a074b4ff'])
  })
  it('segments follow travel direction (left = 頭份)', () => {
    const work = z.segments.find((s) => s.event.category === 'work')!
    const acc = z.segments.find((s) => s.event.category === 'accident')!
    expect(work.l).toBeLessThan(acc.l)
    expect(acc.l).toBe(acc.r)
  })
  it('other messages: in range, no event, travel order', () => {
    expect(z.messages.map((m) => m.km)).toEqual([105.0, 101.3])
  })
  it('counts and summary input match ui-contracts S3-02', () => {
    expect(v.counts).toEqual({ accident: 1, obstacle: 0, congestion: 1, work: 1, weather: 0 })
    expect(composeSummary(routeSummaryInput(v), { selectedCats: new Set(ALL), ageMin: 2, stale: false })).toBe(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份施工封閉。',
    )
  })
})

describe('routeView same-category ordering (near to far)', () => {
  it('southbound increasing km; northbound decreasing km', () => {
    const base = loadSnapshot<StatusResponse>('status-1')
    const mk = (id: string, a: number, b: number) => ({ ...base.events[0]!, id, category: 'congestion' as const, direction: null, kmFrom: a, kmTo: b })
    const s = snapshotFromStatus({ ...base, events: [mk('far', 104, 105), mk('near', 97, 98), mk('mid', 100, 101)], messages: [] })
    const south = routeView(s, ic('1', '新竹', '頭份'), new Set(ALL), hw('1')).zones[0]!
    const north = routeView(s, ic('1', '頭份', '新竹'), new Set(ALL), hw('1')).zones[0]!
    expect(south.events.map((e) => e.id)).toEqual(['near', 'mid', 'far'])
    expect(north.events.map((e) => e.id)).toEqual(['far', 'mid', 'near'])
  })
  it('range filter includes endpoints', () => {
    const base = loadSnapshot<StatusResponse>('status-1')
    const mk = (id: string, a: number, b: number) => ({ ...base.events[0]!, id, direction: 'N' as const, kmFrom: a, kmTo: b })
    const s = snapshotFromStatus({ ...base, events: [mk('edge-hi', 110.4, 110.4), mk('edge-lo', 95.6, 95.6), mk('out', 94, 95.5), mk('cross', 112, 109)], messages: [] })
    const z = routeView(s, ic('1', '頭份', '新竹'), new Set(ALL), hw('1')).zones[0]!
    expect(z.events.map((e) => e.id).sort()).toEqual(['cross', 'edge-hi', 'edge-lo'])
  })
  it('direction=null events are listed in both zones', () => {
    const base = loadSnapshot<StatusResponse>('status-1')
    const e = { ...base.events[0]!, id: 'nodir', direction: null, kmFrom: 100, kmTo: 100 }
    const s = snapshotFromStatus({ ...base, events: [e], messages: [] })
    const v = routeView(s, ic('1', '頭份', '新竹', true), new Set(ALL), hw('1'))
    expect(v.zones.map((z) => z.events.map((x) => `${x.id}/${x.zoneDirection}`))).toEqual([['nodir/N'], ['nodir/S']])
    expect(v.counts.accident).toBe(2)
  })
})

describe('routeView both directions (FR-021, S3-07)', () => {
  const v = view(ic('1', '頭份', '新竹', true))
  it('two zones, each computed on its own', () => {
    expect(v.label).toBe('國 1 雙向 頭份↔新竹')
    expect(v.zones.map((z) => [z.direction, z.span])).toEqual([
      ['N', { kind: 'ic', from: '頭份', to: '新竹' }],
      ['S', { kind: 'ic', from: '新竹', to: '頭份' }],
    ])
    expect(v.zones[0]!.events.map((e) => e.category)).toEqual(['accident', 'congestion', 'work'])
    expect(v.zones[1]!.events.map((e) => e.id)).toEqual(['fe74ca628b20'])
    expect(v.zones[1]!.messages).toEqual([])
    expect(v.zones[1]!.ticks.map((t) => t.name)).toEqual(['新竹', '新竹系統', '頭份'])
    expect(v.counts.congestion).toBe(2)
  })
  it('summary matches S3-07', () => {
    expect(composeSummary(routeSummaryInput(v), { selectedCats: new Set(ALL), ageMin: 2, stale: false })).toBe(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。',
    )
  })
})

describe('國 1 汐止→林口 lists surface and elevated (FR-003, S3-06)', () => {
  it('both levels present', () => {
    const z = view(ic('1', '汐止', '林口')).zones[0]!
    expect(z.direction).toBe('S')
    expect(z.events.map((e) => `${e.category}/${e.level ?? '-'}`)).toEqual([
      'accident/elevated',
      'obstacle/surface',
      'congestion/surface',
      'work/elevated',
      'weather/surface',
    ])
    expect(z.messages.map((m) => m.text)).toEqual(['林口出口 車多'])
  })
})

describe('filtering and empty kinds (FR-041, FR-044)', () => {
  it('no events in range', () => {
    const z = view(ic('2', '機場端', '大竹')).zones[0]!
    expect(z.empty).toBe('noEvents')
  })
  it('filtered and none selected; counts ignore filter', () => {
    const q = ic('1', '頭份', '新竹')
    const f = view(q, new Set<Category>(['weather']))
    expect(f.zones[0]!.empty).toBe('filtered')
    expect(f.zones[0]!.segments).toEqual([])
    expect(f.counts.accident).toBe(1)
    expect(view(q, new Set()).zones[0]!.empty).toBe('noneSelected')
    const some = view(q, new Set<Category>(['work'])).zones[0]!
    expect(some.empty).toBeNull()
    expect(some.visible.map((e) => e.category)).toEqual(['work'])
  })
})

describe('property: swapping endpoints swaps the two zones', () => {
  it('single a→b / b→a equal the two zones of a↔b', () => {
    const h = hw('1')
    const names = h.interchanges.map((x) => x.name)
    fc.assert(
      fc.property(fc.constantFrom(...names), fc.constantFrom(...names), (a, b) => {
        fc.pre(a !== b)
        const both = view(ic('1', a, b, true))
        const swapped = view(ic('1', b, a, true))
        const ab = view(ic('1', a, b)).zones[0]!
        const ba = view(ic('1', b, a)).zones[0]!
        const byDir = (v: RouteView, d: string) => v.zones.find((z) => z.direction === d)
        expect(byDir(both, ab.direction)).toEqual(ab)
        expect(byDir(both, ba.direction)).toEqual(ba)
        expect(byDir(swapped, ab.direction)).toEqual(ab)
        expect(byDir(swapped, ba.direction)).toEqual(ba)
        expect(ab.direction).not.toBe(ba.direction)
        expect(ab.ticks.map((t) => t.name)).toEqual([...ba.ticks.map((t) => t.name)].reverse())
      }),
    )
  })
})
