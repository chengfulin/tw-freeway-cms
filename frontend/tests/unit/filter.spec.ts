import { describe, expect, it } from 'vitest'
import { aheadView } from '@/domain/ahead'
import { countByCategory, emptyKind, filterByCategory, nearestBeyond, ROUTE_EMPTY_TEXT, zeroCounts } from '@/domain/filter'
import { makePosition } from '@/domain/locateMachine'
import { routeView, type RouteQuery } from '@/domain/route'
import { verticalLayout } from '@/domain/vertical'
import { snapshotFromStatus, type Category, type Highway, type HighwayId, type HighwaysResponse, type Snapshot } from '@/domain/types'
import { FakeApi, loadSnapshot } from '../fakes/fakeApi'

// T094：類別篩選（FR-041、FR-043、FR-044；S3-04、S3-08、S3-11、S3-12、S4-10、S4-11）
const ALL: Category[] = ['accident', 'obstacle', 'congestion', 'work', 'weather']
const without = (...cs: Category[]) => new Set<Category>(ALL.filter((c) => !cs.includes(c)))
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
function snap(highway: HighwayId, scenario?: 'D'): Snapshot {
  const api = new FakeApi()
  if (scenario) api.scenario = scenario
  return snapshotFromStatus(api.statusOf(highway))
}
const ic = (h: HighwayId, from: string, to: string, both = false): RouteQuery => ({ mode: 'ic', highway: h, from, to, both })
const route = (q: RouteQuery, selected: Set<Category> = new Set(ALL)) => routeView(snap(q.highway), q, selected, hw(q.highway))

const E8 = '963737612938' // 情境 D 國 1 南向 39–41K 天候
const WORK_D = '805a2b8612af' // 情境 D 國 1 高架南向 38–40K 施工封閉管制
const OBS_D = '29a82113f7cd' // 情境 D 國 1 南向 35.2K 障礙

describe('filter primitives', () => {
  const evs = [
    { id: 'a', category: 'accident' as const },
    { id: 'j1', category: 'congestion' as const },
    { id: 'j2', category: 'congestion' as const },
  ]
  it('counts per category ignore the filter; multiple groups are summed', () => {
    expect(zeroCounts()).toEqual({ accident: 0, obstacle: 0, congestion: 0, work: 0, weather: 0 })
    expect(Object.keys(zeroCounts())).toEqual(ALL)
    expect(countByCategory(evs)).toEqual({ accident: 1, obstacle: 0, congestion: 2, work: 0, weather: 0 })
    expect(countByCategory(evs, evs.slice(1))).toMatchObject({ accident: 1, congestion: 4 })
  })
  it('filterByCategory keeps order and drops unselected', () => {
    expect(filterByCategory(evs, without('congestion')).map((e) => e.id)).toEqual(['a'])
    expect(filterByCategory(evs, new Set(ALL)).map((e) => e.id)).toEqual(['a', 'j1', 'j2'])
  })
  it('emptyKind: noneSelected > noEvents > filtered', () => {
    expect(emptyKind([], new Set())).toBe('noneSelected')
    expect(emptyKind(evs, new Set())).toBe('noneSelected')
    expect(emptyKind([], new Set(ALL))).toBe('noEvents')
    expect(emptyKind(evs, new Set<Category>(['weather']))).toBe('filtered')
    expect(emptyKind(evs, new Set<Category>(['congestion']))).toBeNull()
  })
  it('nearestBeyond filters first, then takes the nearest in (after, within]', () => {
    const c = [
      { id: 'w', category: 'work' as const, distance: 3.5 },
      { id: 'x', category: 'weather' as const, distance: 4.5 },
      { id: 'in', category: 'accident' as const, distance: 1 },
      { id: 'far', category: 'accident' as const, distance: 20.1 },
    ]
    expect(nearestBeyond(c, new Set(ALL), 1, 20)?.id).toBe('w')
    expect(nearestBeyond(c, without('work'), 1, 20)?.id).toBe('x')
    expect(nearestBeyond(c, new Set<Category>(['accident']), 1, 20)).toBeNull()
  })
  it('route empty texts (ui-contracts §S3)', () => {
    expect(ROUTE_EMPTY_TEXT).toEqual({
      noEvents: '此範圍目前沒有狀況',
      filtered: '篩選的類別目前沒有狀況',
      noneSelected: '未選擇任何類別',
    })
  })
})

describe('routeView filtering (AC-13, FR-043)', () => {
  const q = ic('1', '頭份', '新竹', true)
  it('unselected category removed from strip and cards, counts kept (S3-04)', () => {
    const v = route(q, without('congestion'))
    expect(v.counts).toEqual({ accident: 1, obstacle: 0, congestion: 2, work: 1, weather: 0 })
    expect(v.zones[0]!.visible.map((e) => e.category)).toEqual(['accident', 'work'])
    // 原 :79、:81 以 zones[i].segments 斷言；003 示意改輸出 v.items，依 dir 篩出各區
    const itemsOf = (i: number) => v.items.filter((it) => it.dir === v.zones[i]!.direction)
    expect(itemsOf(0).map((it) => it.event.category)).toEqual(['accident', 'work']) // 原 :79
    expect(v.zones[1]!.visible).toEqual([])
    expect(itemsOf(1)).toEqual([]) // 原 :81
  })
  it('both directions: each zone judged separately (FR-041, FR-044)', () => {
    const v = route(q, without('congestion'))
    expect(v.zones.map((z) => z.empty)).toEqual([null, 'filtered'])
    expect(route(q, new Set()).zones.map((z) => z.empty)).toEqual(['noneSelected', 'noneSelected'])
    expect(route(q, new Set<Category>(['weather'])).zones.map((z) => z.empty)).toEqual(['filtered', 'filtered'])
  })
  it('counts only main range (FR-043): one-way excludes the other direction', () => {
    expect(route(ic('1', '頭份', '新竹')).counts.congestion).toBe(1)
  })
  it('commute 國 3 木柵→安坑 (AC-P23): filtered vs none selected vs no events', () => {
    const c = ic('3', '木柵', '安坑')
    expect(route(c).zones[0]!.empty).toBeNull()
    expect(route(c, without('obstacle', 'work')).zones[0]!.empty).toBe('filtered')
    expect(route(c, new Set()).zones[0]!.empty).toBe('noneSelected')
    expect(route(ic('2', '機場端', '大竹')).zones[0]!.empty).toBe('noEvents')
  })
})

describe('aheadView filtering (情境 D 國 1 南向 34.5K；S4-10、S4-11)', () => {
  const s = snap('1', 'D')
  const h = hw('1')
  const v = (selected: Set<Category>) => aheadView(s, makePosition(h, 'S', 34.5), 1, selected, h)
  it('beyond is nearest after filtering: work → E8 weather when work is unselected (S4-10)', () => {
    expect(v(new Set(ALL)).beyond?.id).toBe(WORK_D)
    expect(v(without('work')).beyond?.id).toBe(E8)
    expect(v(without('work', 'weather')).beyond).toBeNull()
  })
  it('counts only main range; beyond not counted', () => {
    expect(v(new Set(ALL)).counts).toEqual({ accident: 0, obstacle: 1, congestion: 0, work: 0, weather: 0 })
    expect(v(without('obstacle')).counts.obstacle).toBe(1)
  })
  it('filtered main area text (S4-11) and none selected', () => {
    const f = v(without('obstacle'))
    expect(f.events.map((e) => e.id)).toEqual([OBS_D])
    expect(f.visible).toEqual([])
    expect(f.empty).toBe('filtered')
    // 原 :121、:126 aheadEmptyText 斷言：函式已移除（003 US5，無呼叫端；文案改由方向小標列 dirSub 輸出），
    // 等價文案由 tests/unit/vertical.spec.ts:322-326「前方：四種情形」與本檔「direction bar sub」案例守住
    expect(f.beyond?.id).toBe(WORK_D)
    const n = v(new Set())
    expect(n.empty).toBe('noneSelected')
    expect(n.beyond).toBeNull()
  })
})

// 003 T058：AC-U4（更前方同距離取類別優先序高者）
describe('nearestBeyond tie-break by category priority (AC-U4)', () => {
  it('same distance: higher category priority (CATS order) wins regardless of input order', () => {
    const c = [
      { id: 'wx', category: 'weather' as const, distance: 3.5 },
      { id: 'wk', category: 'work' as const, distance: 3.5 },
      { id: 'ob', category: 'obstacle' as const, distance: 3.5 },
    ]
    expect(nearestBeyond(c, new Set(ALL), 1, 20)?.id).toBe('ob')
    expect(nearestBeyond([...c].reverse(), new Set(ALL), 1, 20)?.id).toBe('ob')
    expect(nearestBeyond(c, without('obstacle'), 1, 20)?.id).toBe('wk')
  })
  it('compares at 0.1 km resolution (floating point noise is a tie)', () => {
    const c = [
      { id: 'jam', category: 'congestion' as const, distance: 0.1 + 0.2 + 2.9 }, // 3.2000000000000006
      { id: 'acc', category: 'accident' as const, distance: 3.2 },
    ]
    expect(nearestBeyond(c, new Set(ALL), 1, 20)?.id).toBe('acc')
  })
  it('nearer still wins over priority', () => {
    const c = [
      { id: 'acc', category: 'accident' as const, distance: 3.6 },
      { id: 'wx', category: 'weather' as const, distance: 3.5 },
    ]
    expect(nearestBeyond(c, new Set(ALL), 1, 20)?.id).toBe('wx')
  })
})

// 003 T058：方向小標列判斷輸入（主範圍無事件／有事件但全屬未選／noneSelected；FR-024、FR-031，data-model §3.5）
describe('direction bar sub from route/ahead emptyByDir', () => {
  const cells = (v: ReturnType<typeof routeView> | ReturnType<typeof aheadView>, h: Highway) =>
    verticalLayout({ hw: h, axis: v.axis!, lanes: v.lanes, items: v.items, emptyByDir: v.emptyByDir, foldOpen: new Set(), fresh: new Set(), narrowDual: false })
  const subs = (v: ReturnType<typeof routeView>, h: Highway) => cells(v, h).dirCells.map((c) => [c.label, c.sub])
  it('route both directions: only accident selected → south filtered, north has events (S3-10)', () => {
    const q = ic('1', '頭份', '新竹', true)
    const v = route(q, new Set<Category>(['accident']))
    expect(v.emptyByDir).toEqual({ N: null, S: 'filtered' })
    expect(subs(v, hw('1'))).toEqual([['南向 ↓', '篩選的類別目前沒有狀況'], ['北向 ↑', null]])
  })
  it('route main range without events → 此範圍目前沒有狀況', () => {
    const v = route(ic('2', '機場端', '大竹'))
    expect(v.zones[0]!.empty).toBe('noEvents')
    expect(cells(v, hw('2')).dirCells.map((c) => c.sub)).toEqual(['此範圍目前沒有狀況'])
  })
  it('route noneSelected: one flag, no per-direction text (S3-11)', () => {
    const v = route(ic('1', '頭份', '新竹', true), new Set())
    const m = cells(v, hw('1'))
    expect(m.noneSelected).toBe(true)
    expect(m.dirCells.map((c) => c.sub)).toEqual([null, null])
  })
  it('ahead: filtered / noneSelected (S4-13, S4-14)', () => {
    const s = snap('1', 'D')
    const h = hw('1')
    const a = (sel: Set<Category>) => aheadView(s, makePosition(h, 'S', 34.5), 1, sel, h)
    expect(cells(a(without('obstacle')), h).dirCells.map((c) => c.sub)).toEqual(['前方 1 公里內，篩選的類別目前沒有狀況'])
    expect(cells(a(new Set(ALL)), h).dirCells.map((c) => c.sub)).toEqual(['前方 1 公里內'])
    const n = cells(a(new Set()), h)
    expect(n.noneSelected).toBe(true)
    expect(n.dirCells.map((c) => c.sub)).toEqual(['前方 1 公里內'])
  })
})
