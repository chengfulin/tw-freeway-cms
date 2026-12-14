import { describe, expect, it } from 'vitest'
import type { ZoneEvent } from '@/domain/route'
import {
  FOLD_MIN,
  foldText,
  verticalLayout,
  type FoldRow,
  type IntervalRow,
  type NodeRow,
  type Part,
  type VerticalInput,
  type VerticalItem,
  type VerticalView,
} from '@/domain/vertical'
import type { Category, Direction, Highway, HighwayId, HighwaysResponse, StatusResponse } from '@/domain/types'
import { loadSnapshot } from '../fakes/fakeApi'

// T010：摺疊與逐段相鄰（data-model §3.4；FR-017、G-1、G-5；S3-14、S3-17）
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
const syn = (kms: number[]): Highway => ({
  id: '3', label: '國道 3 號', shortLabel: '國 3', directions: ['N', 'S'], incDirection: 'S',
  minKm: 0, maxKm: 400, interchanges: kms.map((km) => ({ name: `I${km}`, km })), elevatedRanges: [],
})
const part = (a: number, b: number): Part => ({ kmFrom: a, kmTo: b, nearFrom: null, nearTo: null })
function item(id: string, category: Category, dir: Direction, parts: [number, number][]): VerticalItem {
  const ps = parts.map(([a, b]) => part(a, b))
  const event: ZoneEvent = {
    id, category, highway: '3', direction: dir, level: null,
    kmFrom: ps[0]!.kmFrom, kmTo: ps[ps.length - 1]!.kmTo, nearFrom: null, nearTo: null,
    segments: ps, summary: '', sources: [], zoneDirection: dir,
  }
  return { event, dir, parts: ps }
}
function input(o: Pick<VerticalInput, 'hw' | 'axis' | 'lanes'> & Partial<VerticalInput>): VerticalInput {
  return { items: [], emptyByDir: {}, foldOpen: new Set(), fresh: new Set(), narrowDual: false, ...o }
}
function fixtureItems(id: HighwayId, dir: Direction, lo: number, hi: number, skip: Category[] = []): VerticalItem[] {
  const st = loadSnapshot<StatusResponse>(`status-${id}`)
  return st.events
    .filter((e) => (e.direction === null || e.direction === dir) && !skip.includes(e.category))
    .map((e) => ({
      event: { ...e, zoneDirection: dir },
      dir,
      parts: e.segments
        .filter((s) => Math.min(s.kmFrom, s.kmTo) <= hi && Math.max(s.kmFrom, s.kmTo) >= lo)
        .map((s) => ({ kmFrom: s.kmFrom, kmTo: s.kmTo, nearFrom: s.nearFrom, nearTo: s.nearTo })),
    }))
    .filter((x) => x.parts.length > 0)
}
const folds = (v: VerticalView) => v.rows.filter((r): r is FoldRow => r.kind === 'fold')
const shown = (v: VerticalView) => v.rows.filter((r): r is NodeRow => r.kind === 'node').map((r) => r.node.name)
/** 列序摘要：節點名稱或「⋯n」 */
const outline = (v: VerticalView) => v.rows.filter((r) => r.kind !== 'interval').map((r) => (r.kind === 'fold' ? `⋯${r.count}` : r.node.name))

const H = syn([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
const IC = { kind: 'ic', lo: 0, hi: 100 } as const

describe('摺疊門檻與文案（FR-017）', () => {
  it('門檻為 3；文案「⋯ {count} 個交流道（{loKm}–{hiKm}K）」', () => {
    expect(FOLD_MIN).toBe(3)
    expect(foldText({ count: 6, loKm: 49.3, hiKm: 91.2 })).toBe('⋯ 6 個交流道（49.3–91.2K）')
  })
  it('連續 3 個才摺，2 個不摺；起迄 fixed 不摺且不計數', () => {
    // 0(f) 10 20 30 40(f)：中間 3 個 → 摺
    const v3 = verticalLayout(input({ hw: H, axis: { kind: 'ic', lo: 0, hi: 40 }, lanes: ['S'] }))
    expect(outline(v3)).toEqual(['I0', '⋯3', 'I40'])
    expect(folds(v3)[0]).toMatchObject({ count: 3, loKm: 10, hiKm: 30, names: ['I10', 'I20', 'I30'], anchor: 'f-I10' })
    // 0(f) 10 20 30(f)：中間 2 個 → 不摺
    const v2 = verticalLayout(input({ hw: H, axis: { kind: 'ic', lo: 0, hi: 30 }, lanes: ['S'] }))
    expect(folds(v2)).toEqual([])
  })
  it('摺疊列取代節點列與其間區間列；鄰接摺疊列的區間列 dashed', () => {
    const v = verticalLayout(input({ hw: H, axis: { kind: 'ic', lo: 0, hi: 40 }, lanes: ['S'] }))
    expect(v.rows.map((r) => (r.kind === 'interval' ? (r.dashed ? 'i-' : 'i') : r.kind))).toEqual(['node', 'i-', 'fold', 'i-', 'node'])
    const iv = v.rows.filter((r): r is IntervalRow => r.kind === 'interval')
    expect(iv.map((r) => [r.t0, r.t1])).toEqual([[0, 10], [30, 40]])
  })
  it('km 端點 end 與前方 me／end 不摺且不計數（FR-023、G-5）', () => {
    const km = verticalLayout(input({ hw: H, axis: { kind: 'km', lo: 5, hi: 45 }, lanes: ['S'] }))
    expect(outline(km)).toEqual(['5K', '⋯4', '45K'])
    const ah = verticalLayout(input({ hw: H, axis: { kind: 'ahead', meKm: 5, endKm: 15, aheadKm: 10, dir: 'S' }, lanes: ['S'] }))
    expect(outline(ah)).toEqual(['目前位置', 'I10', '前方 10 公里'])
    const ah2 = verticalLayout(input({ hw: H, axis: { kind: 'ahead', meKm: 45, endKm: 5, aheadKm: 10, dir: 'N' }, lanes: ['N'] }))
    expect(outline(ah2)).toEqual(['前方 10 公里', '⋯4', '目前位置'])
  })
})

describe('事件相鄰（FR-017）', () => {
  it('[iu, il]：上緣上方最近、下緣下方最近與其間節點', () => {
    const v = verticalLayout(input({ hw: H, axis: IC, lanes: ['S'], items: [item('a', 'congestion', 'S', [[42, 57]])] }))
    expect(outline(v)).toEqual(['I0', '⋯3', 'I40', 'I50', 'I60', '⋯3', 'I100'])
  })
  it('上下緣恰在交流道上即為該交流道', () => {
    const v = verticalLayout(input({ hw: H, axis: IC, lanes: ['S'], items: [item('a', 'work', 'S', [[40, 60]])] }))
    expect(outline(v)).toEqual(['I0', '⋯3', 'I40', 'I50', 'I60', '⋯3', 'I100'])
    const p = verticalLayout(input({ hw: H, axis: IC, lanes: ['S'], items: [item('p', 'accident', 'S', [[50, 50]])] }))
    expect(outline(p)).toEqual(['I0', '⋯4', 'I50', '⋯4', 'I100'])
  })
})

describe('多段卡逐段相鄰（G-1）', () => {
  it('段間不屬事件範圍：兩段各自相鄰，段間 ≥3 照摺', () => {
    const v = verticalLayout(input({ hw: H, axis: IC, lanes: ['S'], items: [item('m', 'congestion', 'S', [[12, 15], [82, 85]])] }))
    expect(outline(v)).toEqual(['I0', 'I10', 'I20', '⋯5', 'I80', 'I90', 'I100'])
    // 卡片只出現一次，ta＝最上方一段上緣
    const cards = v.rows.filter((r): r is IntervalRow => r.kind === 'interval').flatMap((r) => r.cards.L)
    expect(cards.map((c) => [c.event.id, c.ta, c.tb])).toEqual([['m', 12, 85]])
  })
  it('段間扣除相鄰後不足 3 個不摺', () => {
    const v = verticalLayout(input({ hw: H, axis: IC, lanes: ['S'], items: [item('m', 'congestion', 'S', [[12, 15], [45, 48]])] }))
    expect(outline(v)).toEqual(['I0', 'I10', 'I20', 'I30', 'I40', 'I50', '⋯4', 'I100'])
  })
  it('國 5 南向 0–54.2K：坪林、頭城皆相鄰，段間無摺疊列（US3 情境 17）', () => {
    const v = verticalLayout(input({ hw: hw('5'), axis: { kind: 'km', lo: 0, hi: 54.2 }, lanes: ['S'], items: fixtureItems('5', 'S', 0, 54.2) }))
    expect(shown(v)).toEqual(['0K', '石碇', '坪林', '頭城', '宜蘭', '羅東', '54.2K'])
    expect(folds(v)).toEqual([])
  })
  it('多段卡 ta＝截斷後實際畫出最上方一段上緣（國 5 南向 16–28K 為 16K）', () => {
    const v = verticalLayout(input({ hw: hw('5'), axis: { kind: 'km', lo: 16, hi: 28 }, lanes: ['S'], items: fixtureItems('5', 'S', 16, 28) }))
    const jam = v.rows.filter((r): r is IntervalRow => r.kind === 'interval').flatMap((r) => r.cards.L).find((c) => c.event.category === 'congestion')!
    expect(jam.ta).toBe(16)
  })
  it('已通過（不在 parts）或整段在軸外的段不畫、不參與相鄰', () => {
    // 前方 南向 45K、10 公里；第一段 12–15K 已通過（呼叫端不列），第二段 52–53K；另含一段整段在軸外的 90–95K
    const ah = { kind: 'ahead', meKm: 45, endKm: 55, aheadKm: 10, dir: 'S' } as const
    const v = verticalLayout(input({ hw: H, axis: ah, lanes: ['S'], items: [item('m', 'congestion', 'S', [[52, 53], [90, 95]])] }))
    const c = v.rows.filter((r): r is IntervalRow => r.kind === 'interval').flatMap((r) => r.cards.L)
    expect(c.map((x) => [x.ta, x.tb, x.pieces])).toEqual([[52, 53, [{ ta: 52, tb: 53 }]]])
    const H2 = syn([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
    const wide = verticalLayout(input({ hw: H2, axis: IC, lanes: ['S'], items: [item('m', 'congestion', 'S', [[52, 53]])] }))
    expect(outline(wide)).toEqual(['I0', '⋯4', 'I50', 'I60', '⋯3', 'I100'])
  })
})

describe('依篩選後 items、展開狀態（FR-017、S3-14、S3-17、S3-18）', () => {
  const axis = { kind: 'ic', lo: 10.5, hi: 41.6 } as const
  it('國 1 南向汐止→林口：全選無摺疊；取消壅塞後摺 5 個（S3-14）', () => {
    const all = verticalLayout(input({ hw: hw('1'), axis, lanes: ['S'], items: fixtureItems('1', 'S', 10.5, 41.6) }))
    expect(folds(all)).toEqual([])
    const noJam = verticalLayout(input({ hw: hw('1'), axis, lanes: ['S'], items: fixtureItems('1', 'S', 10.5, 41.6, ['congestion']) }))
    expect(folds(noJam).map((f) => [f.count, foldText(f)])).toEqual([[5, '⋯ 5 個交流道（11.7–25.4K）']])
  })
  it('國 1 南向汐止→新竹：「⋯ 6 個交流道（49.3–91.2K）」（S3-17）', () => {
    const v = verticalLayout(input({ hw: hw('1'), axis: { kind: 'ic', lo: 10.5, hi: 95.6 }, lanes: ['S'], items: fixtureItems('1', 'S', 10.5, 95.6) }))
    expect(folds(v).map(foldText)).toEqual(['⋯ 6 個交流道（49.3–91.2K）'])
    expect(folds(v)[0]!.names).toEqual(['桃園', '機場系統', '中壢', '楊梅', '湖口', '竹北'])
  })
  it('foldOpen 中的名稱不摺；展開全部 names 後該摺疊列消失（S3-18）', () => {
    const items = fixtureItems('1', 'S', 10.5, 95.6)
    const base = { hw: hw('1'), axis: { kind: 'ic', lo: 10.5, hi: 95.6 }, lanes: ['S'], items } as const
    const f = folds(verticalLayout(input({ ...base, lanes: ['S'] })))[0]!
    const open = verticalLayout(input({ ...base, lanes: ['S'], foldOpen: new Set(f.names) }))
    expect(folds(open)).toEqual([])
    expect(shown(open)).toEqual(expect.arrayContaining(f.names))
    // 只展開其中一個（如上次更新前已展開）：剩下兩段各 < 3 或 ≥ 3 依門檻
    const one = verticalLayout(input({ ...base, lanes: ['S'], foldOpen: new Set(['中壢']) }))
    expect(folds(one).map((x) => x.names)).toEqual([['楊梅', '湖口', '竹北']])
  })
})
