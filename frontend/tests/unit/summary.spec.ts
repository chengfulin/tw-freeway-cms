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
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹內側車道有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份外側車道封閉。',
    )
  })
  it('S3-07 both directions / AC-P5', () => {
    expect(composeSummary(ROUTE_1_BOTH, ctx())).toBe(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹內側車道有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。',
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
    expect(composeSummary(ROUTE_COMMUTE, ctx())).toBe('國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店路肩有障礙。20 到 22K 木柵內側車道施工。')
  })
  it('S3-11 / AC-P23 filtered to nothing', () => {
    expect(composeSummary(ROUTE_COMMUTE, ctx({ selectedCats: without('obstacle', 'work') }))).toBe(
      '國 3 南向木柵到安坑，篩選的類別目前沒有狀況。',
    )
  })
  it('AC-P1 conclusion and event order with level before km', () => {
    expect(composeSummary(ROUTE_XIZHI_LINKOU, ctx())).toBe(
      '國 1 南向汐止到林口有事故、壅塞、障礙、施工封閉管制、天候。高架 30.5K 五股外側車道有事故。平面 23 到 27K 圓山到三重塞車。平面 35.2K 五股有障礙。',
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
      '前方 1 公里有事故。前方不到 1 公里，32K 安坑外側車道有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。',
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
      '前方 1 公里有障礙。前方不到 1 公里，平面 35.2K 五股有障礙。更前方，再 4 公里，高架 38 到 40K 林口內側車道封閉。',
    )
  })
  it('S4-12 scenario I (inside segment)', () => {
    expect(composeSummary(aheadInput('3', 40.0, 1), ctx())).toBe('前方 1 公里有壅塞。你正位於 39 到 41K 中和到土城的壅塞路段。')
  })
  it('AC-P18 inside accident segment at 32.0K', () => {
    expect(composeSummary(aheadInput('3', 32.0, 1), ctx())).toMatch(/^前方 1 公里有事故。你正位於 32K 安坑外側車道的事故路段。/)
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
      sources: [],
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
      sources: [],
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

// 009 CR-01：施工封閉管制類別依看板原文說封閉、管制或施工（R-01～R-04）。
describe('009 CR-01 work wording from board texts', () => {
  const work = (id: string, km: number, texts: string[], over: Partial<SummaryEvent> = {}): SummaryEvent => ({
    id,
    category: 'work',
    direction: 'S',
    level: null,
    kmFrom: km,
    kmTo: km + 2,
    nearFrom: id,
    nearTo: null,
    summary: '',
    sources: texts.map((text) => ({ text })),
    ...over,
  })
  const route = (events: SummaryEvent[]): RouteSummaryInput => ({
    mode: 'route',
    shortLabel: '國 1',
    zones: [{ direction: 'S', span: { kind: 'ic', from: '汐止', to: '林口' }, events }],
  })

  it('CR-01-1 construction-only boards -> 施工, no 封閉', () => {
    const s = composeSummary(route([work('汐止', 6, ['6 -12K內線移動施工請小心駕駛', '施工維護 6 -12K內線移動施工'])]), ctx())
    expect(s).toBe('國 1 南向汐止到林口有施工封閉管制。6 到 8K 汐止內線施工。')
  })
  it('CR-01-2 / CR-01-3 closure and control', () => {
    expect(composeSummary(route([work('頭份', 107, ['國1北向108-107K 外側車道施工封閉'])]), ctx())).toMatch(/107 到 109K 頭份外側車道封閉。$/)
    expect(composeSummary(route([work('五股', 29, ['前方29.5Ｋ主線 儀控號誌管制中'])]), ctx())).toMatch(/29 到 31K 五股管制。$/)
  })
  it('CR-01-4 split by wording: 封閉 sentence first, same wording joined with 、', () => {
    const s = composeSummary(route([work('甲', 6, ['施工']), work('乙', 10, ['車道封閉']), work('丙', 20, ['施工'])]), ctx())
    expect(s).toBe('國 1 南向汐止到林口有施工封閉管制。10 到 12K 乙封閉。6 到 8K 甲、20 到 22K 丙施工。')
  })
  it('R-02 order 封閉, 管制, 施工', () => {
    const s = composeSummary(route([work('甲', 6, ['施工']), work('乙', 10, ['管制']), work('丙', 20, ['封'])]), ctx())
    expect(s).toBe('國 1 南向汐止到林口有施工封閉管制。20 到 22K 丙封閉。10 到 12K 乙管制。6 到 8K 甲施工。')
  })
  it('CR-01-5 most severe wording across boards of one event', () => {
    expect(composeSummary(route([work('五股', 31, ['外側施工', '外側封閉'])]), ctx())).toMatch(/31 到 33K 五股外側封閉。$/)
  })
  it('CR-01-6 inside segment call follows wording', () => {
    const inside = (texts: string[]): AheadSummaryInput => ({ mode: 'ahead', aheadKm: 1, main: [work('五股', 31, texts, { distance: -0.5 })], beyond: null })
    expect(composeSummary(inside(['內線施工']), ctx())).toBe('前方 1 公里有施工封閉管制。你正位於 31 到 33K 五股內線的施工路段。')
    expect(composeSummary(inside(['外側車道封閉']), ctx())).toBe('前方 1 公里有施工封閉管制。你正位於 31 到 33K 五股外側車道的封閉路段。')
    expect(composeSummary(inside(['高乘載管制']), ctx())).toBe('前方 1 公里有施工封閉管制。你正位於 31 到 33K 五股的管制路段。')
  })
  it('CR-01-7 conclusion name, speak order and three-event limit unchanged', () => {
    const acc: SummaryEvent = { ...work('事', 1, []), category: 'accident' }
    const s = composeSummary(route([acc, work('甲', 6, ['施工']), work('乙', 10, ['封閉']), work('丙', 20, ['管制'])]), ctx())
    expect(s).toBe('國 1 南向汐止到林口有事故、施工封閉管制。1 到 3K 事有事故。10 到 12K 乙封閉。6 到 8K 甲施工。')
  })
  // 方向詞依基準以「類別」判斷是否雙向；分句後每句的事件仍各自帶方向詞
  it('both directions: direction words stay at sentence head', () => {
    const v: RouteSummaryInput = {
      mode: 'route',
      shortLabel: '國 1',
      zones: [
        { direction: 'N', span: { kind: 'ic', from: '林口', to: '汐止' }, events: [work('甲', 6, ['封閉'], { direction: 'N' }), work('乙', 8, ['施工'], { direction: 'N' })] },
        { direction: 'S', span: { kind: 'ic', from: '汐止', to: '林口' }, events: [work('丙', 20, ['封閉'])] },
      ],
    }
    expect(composeSummary(v, ctx())).toBe(
      '國 1 北向林口到汐止有施工封閉管制。國 1 南向汐止到林口有施工封閉管制。北向 6 到 8K 甲、南向 20 到 22K 丙封閉。北向 8 到 10K 乙施工。',
    )
  })
  it('CR-01-8 auto-speak new events use the same wording', () => {
    expect(composeNewEventsSummary([work('五股', 31, ['內線施工'], { distance: 0.5 })], 'ahead')).toBe('新狀況，前方不到 1 公里，31 到 33K 五股內線施工。')
    expect(composeNewEventsSummary([work('五股', 31, ['封'])], 'route')).toBe('新狀況，31 到 33K 五股封閉。')
  })
})

// 009 CR-02：施工封閉管制、事故、障礙三類事件說出看板原文的車道位置（R-05、R-06）。
describe('009 CR-02 lane words from board texts', () => {
  const ev = (category: Category, id: string, km: number, texts: string[], over: Partial<SummaryEvent> = {}): SummaryEvent => ({
    id,
    category,
    direction: 'S',
    level: null,
    kmFrom: km,
    kmTo: km,
    nearFrom: id,
    nearTo: null,
    summary: '',
    sources: texts.map((text) => ({ text })),
    ...over,
  })
  const route = (events: SummaryEvent[]): RouteSummaryInput => ({
    mode: 'route',
    shortLabel: '國 1',
    zones: [{ direction: 'S', span: { kind: 'ic', from: '汐止', to: '林口' }, events }],
  })

  it('CR-02-1 RPT-1: lane word after interchange names, before the verb', () => {
    const a = ev('work', 'A', 6, ['6 -12K內線移動施工請小心駕駛', '施工維護 6 -12K內線移動施工'], { kmTo: 12, nearFrom: '五堵', nearTo: '汐止系統' })
    const b = ev('work', 'B', 31, ['平面31-32K外側施工'], { kmTo: 32, nearFrom: '五股', level: 'surface' })
    expect(composeSummary(route([a, b]), ctx())).toBe('國 1 南向汐止到林口有施工封閉管制。6 到 12K 五堵到汐止系統內線、平面 31 到 32K 五股外側施工。')
  })
  it('CR-02-2 accident lane word once across three boards', () => {
    const e = ev('accident', '五股', 36.8, ['平面 36.8K 中2線 事故', '國1 平面南36.8K 中2 線事故', '交通事故 平面36.8K中2 線事故'], { level: 'surface' })
    expect(composeSummary(route([e]), ctx())).toBe('國 1 南向汐止到林口有事故。平面 36.8K 五股中 2 線有事故。')
  })
  it('CR-02-3 prototype E2, E12, E3', () => {
    expect(composeSummary(route([ev('accident', '新竹', 96, ['國1北向96K事故 佔用內側車道'])]), ctx())).toMatch(/96K 新竹內側車道有事故。$/)
    expect(composeSummary(route([ev('obstacle', '新店', 25.4, ['國3南向25.4K 故障車 佔用路肩'])]), ctx())).toMatch(/25.4K 新店路肩有障礙。$/)
    expect(composeSummary(route([ev('work', '頭份', 108, ['國1北向108-107K 外側車道施工封閉'], { kmTo: 107 })]), ctx())).toMatch(/108 到 107K 頭份外側車道封閉。$/)
  })
  it('CR-02-4 no lane word: sentence unchanged', () => {
    expect(composeSummary(route([ev('obstacle', '五股', 35.2, ['國1南向35.2K 散落物 注意'], { level: 'surface' })]), ctx())).toMatch(/平面 35.2K 五股有障礙。$/)
  })
  it('CR-02-5 congestion and weather never add lane words', () => {
    expect(composeSummary(route([ev('congestion', '五股', 30, ['外側車道壅塞'], { kmTo: 33 })]), ctx())).toMatch(/30 到 33K 五股塞車。$/)
    expect(composeSummary(route([ev('weather', '五股', 30, ['內線濃霧'], { summary: '濃霧' })]), ctx())).toMatch(/30K 五股濃霧。$/)
    const inside: AheadSummaryInput = { mode: 'ahead', aheadKm: 1, main: [ev('congestion', '五股', 30, ['外側車道壅塞'], { kmTo: 33, distance: -0.5 })], beyond: null }
    expect(composeSummary(inside, ctx())).toBe('前方 1 公里有壅塞。你正位於 30 到 33K 五股的壅塞路段。')
  })
  it('CR-02-6 different lane words joined with 及', () => {
    expect(composeSummary(route([ev('work', '五股', 31, ['內線施工', '外路肩施工'])]), ctx())).toMatch(/31K 五股內線及外路肩施工。$/)
  })
  it('CR-02-8 lane words as written; same word once, different spellings each said', () => {
    expect(composeSummary(route([ev('work', '五股', 31, ['外側施工', '外側封閉'])]), ctx())).toMatch(/31K 五股外側封閉。$/)
    expect(composeSummary(route([ev('work', '五股', 31, ['外側車道封閉'])]), ctx())).toMatch(/31K 五股外側車道封閉。$/)
    expect(composeSummary(route([ev('accident', '五股', 31, ['內側事故', '內線事故'])]), ctx())).toMatch(/31K 五股內側及內線有事故。$/)
  })
  it('CR-02-9 外側 2 車道 and 中外線', () => {
    expect(composeSummary(route([ev('work', '五股', 31, ['外側2車道封閉'])]), ctx())).toMatch(/31K 五股外側 2 車道封閉。$/)
    expect(composeSummary(route([ev('obstacle', '五股', 31, ['中外 線故障車'])]), ctx())).toMatch(/31K 五股中外線有障礙。$/)
  })
  it('lane word starting with a number keeps a space after the interchange name', () => {
    expect(composeSummary(route([ev('work', '五股', 31, ['2車道封閉'])]), ctx())).toMatch(/31K 五股 2 車道封閉。$/)
  })
  it('CR-02-7 inside segment: lane word before 的 X 路段', () => {
    const inside: AheadSummaryInput = {
      mode: 'ahead',
      aheadKm: 1,
      main: [ev('work', '五股', 31, ['平面31-32K外側施工'], { kmTo: 32, level: 'surface', distance: -0.5 })],
      beyond: null,
    }
    expect(composeSummary(inside, ctx())).toBe('前方 1 公里有施工封閉管制。你正位於 平面 31 到 32K 五股外側的施工路段。')
  })
  it('multi-segment event says the lane word once after interchange names', () => {
    const e = ev('work', '坪林', 15, ['內線施工'], { kmTo: 29.5, nearTo: '頭城', segments: [{ kmFrom: 15, kmTo: 17.5 }, { kmFrom: 26, kmTo: 29.5 }] })
    expect(composeSummary(route([e]), ctx())).toMatch(/15 到 17.5、26 到 29.5K 坪林到頭城內線施工。$/)
  })
  it('CR-02-12 remaining-lane note follows the verb after 「，」', () => {
    expect(composeSummary(route([ev('work', '乙', 31, ['施工 僅剩1車道通行'])]), ctx())).toMatch(/。31K 乙施工，僅剩 1 車道。$/)
    expect(composeSummary(route([ev('work', '乙', 31, ['外側封閉 僅開放內側車道'])]), ctx())).toMatch(/。31K 乙外側封閉，僅開放內側車道。$/)
    expect(composeSummary(route([ev('accident', '乙', 31, ['事故 僅剩1車道'])]), ctx())).toMatch(/。31K 乙有事故，僅剩 1 車道。$/)
    expect(composeSummary(route([ev('obstacle', '乙', 31, ['故障車 佔用外側 僅餘內側車道'])]), ctx())).toMatch(/。31K 乙外側有障礙，僅餘內側車道。$/)
  })
  it('CR-02-12 an event with a note forms its own sentence after the joined ones', () => {
    const a = ev('work', '甲', 6, ['施工'])
    const b = ev('work', '乙', 31, ['施工 僅剩1車道通行'])
    const c = ev('work', '丙', 40, ['內線施工'])
    expect(composeSummary(route([b, a]), ctx())).toBe('國 1 南向汐止到林口有施工封閉管制。6K 甲施工。31K 乙施工，僅剩 1 車道。')
    expect(composeSummary(route([a, b, c]), ctx())).toBe('國 1 南向汐止到林口有施工封閉管制。6K 甲、40K 丙內線施工。31K 乙施工，僅剩 1 車道。')
    const d = ev('work', '丁', 50, ['施工 僅開放路肩'])
    expect(composeSummary(route([b, a, d]), ctx())).toBe('國 1 南向汐止到林口有施工封閉管制。6K 甲施工。31K 乙施工，僅剩 1 車道。50K 丁施工，僅開放路肩。')
  })
  it('CR-02-12 inside segment and auto-speak append the note', () => {
    const inside: AheadSummaryInput = { mode: 'ahead', aheadKm: 1, main: [ev('work', '五股', 31, ['施工 僅剩1車道通行'], { distance: -0.5 })], beyond: null }
    expect(composeSummary(inside, ctx())).toBe('前方 1 公里有施工封閉管制。你正位於 31K 五股的施工路段，僅剩 1 車道。')
    expect(composeNewEventsSummary([ev('accident', '五股', 31, ['事故 僅剩1車道'], { distance: 3 })], 'ahead')).toBe('新狀況，再 3 公里，31K 五股有事故，僅剩 1 車道。')
  })
  it('CR-02-12 inside segment with both a lane word and a note', () => {
    const inside: AheadSummaryInput = { mode: 'ahead', aheadKm: 1, main: [ev('work', '五股', 31, ['外側施工 僅剩1車道'], { distance: -0.5 })], beyond: null }
    expect(composeSummary(inside, ctx())).toBe('前方 1 公里有施工封閉管制。你正位於 31K 五股外側的施工路段，僅剩 1 車道。')
  })
  it('CR-02-12 both directions: an event with a note keeps its direction word (DEC-5)', () => {
    const v: RouteSummaryInput = {
      mode: 'route',
      shortLabel: '國 1',
      zones: [
        { direction: 'N', span: { kind: 'ic', from: '林口', to: '汐止' }, events: [ev('work', '甲', 6, ['施工'], { direction: 'N' }), ev('work', '乙', 8, ['施工 僅剩1車道'], { direction: 'N' })] },
        { direction: 'S', span: { kind: 'ic', from: '汐止', to: '林口' }, events: [ev('work', '丙', 20, ['施工'])] },
      ],
    }
    expect(composeSummary(v, ctx())).toMatch(/北向 6K 甲、南向 20K 丙施工。北向 8K 乙施工，僅剩 1 車道。$/)
  })
  it('CR-02-12 congestion and weather never add the note', () => {
    expect(composeSummary(route([ev('congestion', '五股', 30, ['車多 僅剩1車道'], { kmTo: 33 })]), ctx())).toMatch(/30 到 33K 五股塞車。$/)
  })
  it('CR-02-13 / CR-02-14 directions and full-width digits', () => {
    expect(composeSummary(route([ev('work', '五股', 31, ['內側車道封閉 請靠外側行駛'])]), ctx())).toMatch(/31K 五股內側車道封閉。$/)
    expect(composeSummary(route([ev('accident', '五股', 31, ['事故 請勿行駛路肩'])]), ctx())).toMatch(/31K 五股有事故。$/)
    expect(composeSummary(route([ev('work', '五股', 31, ['外側２車道封閉'])]), ctx())).toMatch(/31K 五股外側 ２ 車道封閉。$/)
    expect(composeSummary(route([ev('accident', '五股', 31, ['中２線事故'])]), ctx())).toMatch(/31K 五股中 ２ 線有事故。$/)
    expect(composeSummary(route([ev('work', '五股', 31, ['２車道封閉'])]), ctx())).toMatch(/31K 五股 ２ 車道封閉。$/)
  })
  it('CR-02-15 no interchange name and a lane word starting with a number: one space only', () => {
    expect(composeSummary(route([ev('work', 'x', 31, ['2車道封閉'], { kmTo: 32, nearFrom: null })]), ctx())).toMatch(/。31 到 32K 2 車道封閉。$/)
    expect(composeSummary(route([ev('work', 'x', 31, ['２車道封閉'], { kmTo: 32, nearFrom: null })]), ctx())).toMatch(/。31 到 32K ２ 車道封閉。$/)
  })
  it('distance phrase stays at the head', () => {
    expect(composeNewEventsSummary([ev('accident', '五股', 31, ['外側事故'], { distance: 3 })], 'ahead')).toBe('新狀況，再 3 公里，31K 五股外側有事故。')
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
            sources: [],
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
