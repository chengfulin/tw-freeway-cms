import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  composeNewEventsSummary,
  composeSummary,
  type AheadSummaryInput,
  type RouteSummaryInput,
  type SummaryContext,
  type SummaryEvent,
} from '@/domain/summary'
import type { Category, Direction, StatusResponse } from '@/domain/types'
import { loadSnapshot, lateEvent } from '../fakes/fakeApi'

// T047：composeSummary（FR-045～FR-047）；ui-contracts §S3／§S4「摘要文字範例」逐字相等。
// 輸入為手建、符合 routeView／aheadView 輸出形狀的檢視模型（事件取自 API 快照，依顯示順序排列）。
const ALL: Category[] = ['accident', 'obstacle', 'congestion', 'work', 'weather']
const CATS_ORDER = ALL
const ctx = (over: Partial<SummaryContext> = {}): SummaryContext => ({
  selectedCats: new Set(ALL),
  ageMin: 2,
  stale: false,
  ...over,
})
const without = (...cs: Category[]) => new Set(ALL.filter((c) => !cs.includes(c)))

function status(hw: '1' | '2' | '3' | '5'): StatusResponse {
  return loadSnapshot<StatusResponse>(`status-${hw}`)
}

/** 路段一區：方向相同或無方向、範圍重疊；依 CATS 再依行進順序排列。 */
function zoneEvents(hw: '1' | '2' | '3' | '5', dir: Direction, lo: number, hi: number, inc: boolean): SummaryEvent[] {
  return status(hw)
    .events.filter((e) => (e.direction === dir || e.direction === null) && Math.min(e.kmFrom, e.kmTo) <= hi && Math.max(e.kmFrom, e.kmTo) >= lo)
    .map((e) => ({ ...e, direction: dir }))
    .sort((a, b) => {
      const c = CATS_ORDER.indexOf(a.category) - CATS_ORDER.indexOf(b.category)
      const oa = inc ? Math.min(a.kmFrom, a.kmTo) : -Math.max(a.kmFrom, a.kmTo)
      const ob = inc ? Math.min(b.kmFrom, b.kmTo) : -Math.max(b.kmFrom, b.kmTo)
      return c || oa - ob
    })
}

/** 前方：里程遞增方向（本測試情境皆南向、遞增）；distance = r1(lo − pos)。 */
function aheadInput(hw: '1' | '3', pos: number, aheadKm: number, selected = new Set(ALL), removed: string[] = []): AheadSummaryInput {
  const r1 = (x: number) => Math.round(x * 10) / 10
  const evs = status(hw)
    .events.filter((e) => (e.direction === 'S' || e.direction === null) && !removed.includes(e.id))
    .map((e) => {
      const lo = Math.min(e.kmFrom, e.kmTo)
      const hi = Math.max(e.kmFrom, e.kmTo)
      return { ...e, direction: 'S' as Direction, distance: r1(lo - pos), far: r1(hi - pos) }
    })
  const main = evs
    .filter((e) => e.far >= 0 && e.distance <= aheadKm)
    .sort((a, b) => CATS_ORDER.indexOf(a.category) - CATS_ORDER.indexOf(b.category) || a.distance - b.distance)
  const beyondCands = evs.filter((e) => e.distance > aheadKm && e.distance <= 20 && selected.has(e.category))
  const beyond = beyondCands.reduce<SummaryEvent | null>((a, b) => (a && (a.distance ?? 0) <= (b.distance ?? 0) ? a : b), null)
  return { mode: 'ahead', aheadKm, main, beyond }
}

const ROUTE_1_N: RouteSummaryInput = {
  mode: 'route',
  shortLabel: '國 1',
  zones: [{ direction: 'N', span: { kind: 'ic', from: '頭份', to: '新竹' }, events: zoneEvents('1', 'N', 95.6, 110.4, false) }],
}
const ROUTE_1_BOTH: RouteSummaryInput = {
  mode: 'route',
  shortLabel: '國 1',
  zones: [
    { direction: 'N', span: { kind: 'ic', from: '頭份', to: '新竹' }, events: zoneEvents('1', 'N', 95.6, 110.4, false) },
    { direction: 'S', span: { kind: 'ic', from: '新竹', to: '頭份' }, events: zoneEvents('1', 'S', 95.6, 110.4, true) },
  ],
}
const ROUTE_COMMUTE: RouteSummaryInput = {
  mode: 'route',
  shortLabel: '國 3',
  zones: [{ direction: 'S', span: { kind: 'ic', from: '木柵', to: '安坑' }, events: zoneEvents('3', 'S', 20.7, 31.1, true) }],
}
const ROUTE_XIZHI_LINKOU: RouteSummaryInput = {
  mode: 'route',
  shortLabel: '國 1',
  zones: [{ direction: 'S', span: { kind: 'ic', from: '汐止', to: '林口' }, events: zoneEvents('1', 'S', 10.5, 41.6, true) }],
}
const ROUTE_2_EMPTY: RouteSummaryInput = {
  mode: 'route',
  shortLabel: '國 2',
  zones: [{ direction: 'E', span: { kind: 'ic', from: '機場端', to: '大竹' }, events: zoneEvents('2', 'E', 0, 4.9, true) }],
}

describe('S3 route summaries (ui-contracts §S3)', () => {
  it('S3-02', () => {
    expect(composeSummary(ROUTE_1_N, ctx())).toBe(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份施工封閉。',
    )
  })
  it('S3-07 both directions / AC-P5', () => {
    expect(composeSummary(ROUTE_1_BOTH, ctx())).toBe(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。',
    )
  })
  it('S3-08 both directions, all categories off', () => {
    expect(composeSummary(ROUTE_1_BOTH, ctx({ selectedCats: new Set() }))).toBe(
      '國 1 北向頭份到新竹，篩選的類別目前沒有狀況。國 1 南向新竹到頭份，篩選的類別目前沒有狀況。',
    )
  })
  it('S3-09 no events, S3-15 with stale suffix', () => {
    expect(composeSummary(ROUTE_2_EMPTY, ctx())).toBe('國 2 東向機場端到大竹目前沒有狀況。')
    expect(composeSummary(ROUTE_2_EMPTY, ctx({ ageMin: 12, stale: true }))).toBe('國 2 東向機場端到大竹目前沒有狀況。這是 12 分鐘前的資料。')
  })
  it('S3-10 commute', () => {
    expect(composeSummary(ROUTE_COMMUTE, ctx())).toBe('國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店有障礙。20 到 22K 木柵施工封閉。')
  })
  it('S3-11 / AC-P23 filtered to nothing', () => {
    expect(composeSummary(ROUTE_COMMUTE, ctx({ selectedCats: without('obstacle', 'work') }))).toBe(
      '國 3 南向木柵到安坑，篩選的類別目前沒有狀況。',
    )
  })
  it('AC-P1 conclusion and event order with level before km', () => {
    expect(composeSummary(ROUTE_XIZHI_LINKOU, ctx())).toBe(
      '國 1 南向汐止到林口有事故、壅塞、障礙、施工封閉管制、天候。高架 30.5K 五股有事故。平面 23 到 27K 圓山到三重塞車。平面 35.2K 五股有障礙。',
    )
  })
  it('AC-P2 conclusions follow speak order with only selected categories', () => {
    expect(composeSummary(ROUTE_XIZHI_LINKOU, ctx({ selectedCats: without('accident') }))).toMatch(
      /^國 1 南向汐止到林口有壅塞、障礙、施工封閉管制、天候。/,
    )
    expect(composeSummary(ROUTE_XIZHI_LINKOU, ctx({ selectedCats: without('congestion') }))).toMatch(
      /^國 1 南向汐止到林口有事故、障礙、施工封閉管制、天候。/,
    )
  })
  it('AC-P22 stale suffix 11 minutes', () => {
    expect(composeSummary(ROUTE_1_N, ctx({ ageMin: 11, stale: true }))).toMatch(/這是 11 分鐘前的資料。$/)
  })
  it('km mode head uses spoken range', () => {
    const v: RouteSummaryInput = {
      mode: 'route',
      shortLabel: '國 5',
      zones: [{ direction: 'S', span: { kind: 'km', lo: 15, hi: 30 }, events: [] }],
    }
    expect(composeSummary(v, ctx())).toBe('國 5 南向 15 到 30K目前沒有狀況。')
  })
})

describe('S4 ahead summaries (ui-contracts §S4)', () => {
  it('S4-01 scenario A', () => {
    expect(composeSummary(aheadInput('3', 31.2, 1), ctx())).toBe(
      '前方 1 公里有事故。前方不到 1 公里，32K 安坑有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。',
    )
  })
  it('AC-P6 openings for 1, 10, 3 km', () => {
    expect(composeSummary(aheadInput('3', 31.2, 1), ctx())).toMatch(/^前方 1 公里有事故。/)
    expect(composeSummary(aheadInput('3', 31.2, 10), ctx())).toMatch(/^前方 10 公里有事故、壅塞。/)
    expect(composeSummary(aheadInput('3', 31.2, 3), ctx())).toMatch(/^前方 3 公里有事故。/)
  })
  it('S4-07 scenario B (accident removed)', () => {
    const accId = status('3').events.find((e) => e.category === 'accident')!.id
    expect(composeSummary(aheadInput('3', 31.2, 1, new Set(ALL), [accId]), ctx())).toBe(
      '前方 1 公里內沒有狀況。更前方，再 8 公里，39 到 41K 中和到土城塞車。',
    )
  })
  it('S4-08 scenario C', () => {
    expect(composeSummary(aheadInput('3', 43.0, 1), ctx())).toBe('前方 1 公里內沒有狀況。')
  })
  it('S4-09 scenario D (levels)', () => {
    expect(composeSummary(aheadInput('1', 34.5, 1), ctx())).toBe(
      '前方 1 公里有障礙。前方不到 1 公里，平面 35.2K 五股有障礙。更前方，再 4 公里，高架 38 到 40K 林口施工封閉。',
    )
  })
  it('S4-12 scenario I (inside segment)', () => {
    expect(composeSummary(aheadInput('3', 40.0, 1), ctx())).toBe('前方 1 公里有壅塞。你正位於 39 到 41K 中和到土城的壅塞路段。')
  })
  it('AC-P18 inside accident segment at 32.0K', () => {
    expect(composeSummary(aheadInput('3', 32.0, 1), ctx())).toMatch(/^前方 1 公里有事故。你正位於 32K 安坑的事故路段。/)
  })
  it('filtered main range', () => {
    expect(composeSummary(aheadInput('3', 31.2, 1, without('accident')), ctx({ selectedCats: without('accident') }))).toBe(
      '前方 1 公里內，篩選的類別目前沒有狀況。更前方，再 8 公里，39 到 41K 中和到土城塞車。',
    )
  })
  it('weather inside segment named by board content; weather sentence uses summary', () => {
    const fog: SummaryEvent = {
      id: 'w',
      category: 'weather',
      direction: 'S',
      level: null,
      kmFrom: 10,
      kmTo: 12,
      nearFrom: '甲',
      nearTo: '乙',
      summary: '濃霧',
      distance: -0.5,
    }
    const v: AheadSummaryInput = { mode: 'ahead', aheadKm: 1, main: [fog], beyond: null }
    expect(composeSummary(v, ctx())).toBe('前方 1 公里有天候。你正位於 10 到 12K 甲到乙的濃霧路段。')
    const v2: AheadSummaryInput = { mode: 'ahead', aheadKm: 3, main: [{ ...fog, distance: 2 }], beyond: null }
    expect(composeSummary(v2, ctx())).toBe('前方 3 公里有天候。再 2 公里，10 到 12K 甲到乙濃霧。')
  })
  it('inside-segment sentence counts toward the three events', () => {
    const mk = (id: string, category: Category, distance: number, km: number): SummaryEvent => ({
      id,
      category,
      direction: 'S',
      level: null,
      kmFrom: km,
      kmTo: km,
      nearFrom: id,
      nearTo: null,
      summary: '',
      distance,
    })
    const v: AheadSummaryInput = {
      mode: 'ahead',
      aheadKm: 10,
      main: [mk('A1', 'accident', 2, 12), mk('A2', 'accident', 3, 13), mk('O1', 'obstacle', 0, 10), mk('J1', 'congestion', 4, 14)],
      beyond: null,
    }
    expect(composeSummary(v, ctx())).toBe(
      '前方 10 公里有事故、壅塞、障礙。你正位於 10K O1的障礙路段。再 2 公里，12K A1、再 3 公里，13K A2有事故。',
    )
  })
})

describe('auto-speak announcement (AC-P24)', () => {
  it('composes 新狀況 sentence for ahead mode', () => {
    const n1 = lateEvent()
    const e: SummaryEvent = { ...n1, direction: 'S', distance: Math.round((32.3 - 31.6) * 10) / 10 }
    expect(composeNewEventsSummary([e], 'ahead')).toBe('新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。')
  })
})

describe('properties', () => {
  const catArb = fc.constantFrom<Category>(...ALL)
  it('only selected categories are spoken and at most 3 event names (excluding beyond)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ category: catArb, distance: fc.integer({ min: -2, max: 10 }) }), { minLength: 0, maxLength: 8 }),
        fc.subarray(ALL),
        (raw, sel) => {
          const main: SummaryEvent[] = raw.map((r, i) => ({
            id: `e${i}`,
            category: r.category,
            direction: 'S',
            level: null,
            kmFrom: 100 + i,
            kmTo: 100 + i,
            nearFrom: `地${i}點`,
            nearTo: null,
            summary: '天候',
            distance: r.distance,
          }))
          const selected = new Set(sel)
          const s = composeSummary({ mode: 'ahead', aheadKm: 10, main, beyond: null }, ctx({ selectedCats: selected }))
          const spoken = main.filter((e) => s.includes(`地${e.id.slice(1)}點`))
          expect(spoken.every((e) => selected.has(e.category))).toBe(true)
          expect(spoken.length).toBeLessThanOrEqual(3)
          const onCount = main.filter((e) => selected.has(e.category)).length
          expect(spoken.length).toBe(Math.min(3, onCount))
        },
      ),
    )
  })
})
