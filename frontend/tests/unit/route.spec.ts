import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  inferDirection,
  isValidRouteQuery,
  routeLabel,
  routeQueryFromParams,
  routeQueryToParams,
  routeSummaryInput,
  routeView,
  type IcRouteQuery,
  type KmRouteQuery,
  type RouteView,
} from '@/domain/route'
import { composeSummary } from '@/domain/summary'
import { verticalLayout, type NodeRow, type VerticalView } from '@/domain/vertical'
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
// 003 T015：橫向示意刻度／色段（橫向示意刻度型別、StripSegmentModel）移除，改以 routeView 的縱向示意輸入經 verticalLayout 斷言等價內容
const layout = (v: RouteView): VerticalView =>
  verticalLayout({ hw: hw(v.highway), axis: v.axis!, lanes: v.lanes, items: v.items, emptyByDir: v.emptyByDir, foldOpen: new Set(), fresh: new Set(), narrowDual: false })
const nodes = (v: RouteView) => layout(v).rows.filter((r): r is NodeRow => r.kind === 'node').map((r) => r.node)
const allNodes = (v: RouteView) => {
  // 摺疊列不影響節點集合：把全部交流道名稱放進 foldOpen
  const all = new Set(hw(v.highway).interchanges.map((x) => x.name))
  return verticalLayout({ hw: hw(v.highway), axis: v.axis!, lanes: v.lanes, items: v.items, emptyByDir: v.emptyByDir, foldOpen: all, fresh: new Set(), narrowDual: false })
    .rows.filter((r): r is NodeRow => r.kind === 'node').map((r) => r.node)
}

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
  // 原 :72-76（橫向刻度依行進方向、兩端 f=0／1）→ 縱向節點依固定地理方位（國 1 上北下南），兩端為 fixed 起迄交流道
  it('vertical nodes include endpoints, geographic order', () => {
    expect(v.axis).toEqual({ kind: 'ic', lo: 95.6, hi: 110.4 })
    expect(nodes(v).map((n) => `${n.name} ${n.km}`)).toEqual(['新竹 95.6', '新竹系統 99.6', '頭份 110.4'])
    expect(nodes(v).map((n) => n.kind === 'ic' && n.fixed)).toEqual([true, false, true])
  })
  it('events sorted by category display order (CATS, not PRI)', () => {
    expect(z.events.map((e) => e.category)).toEqual(['accident', 'congestion', 'work'])
    expect(z.events.map((e) => e.id)).toEqual(['35786f6da116', '2c87c0f4f940', 'd42342cca21b'])
  })
  // 原 :81-86（橫向色段 work.l < acc.l、事故單點 l=r）→ 各段里程與縱向上緣（新竹 96K 在上、頭份 107K 在下）、事故單點 ta=tb
  it('vertical items carry in-range parts; accident is a point', () => {
    const it = (c: Category) => v.items.find((x) => x.event.category === c)!
    expect(it('work').parts.map((p) => [p.kmFrom, p.kmTo])).toEqual([[108, 107]])
    expect(it('accident').parts.map((p) => [p.kmFrom, p.kmTo])).toEqual([[96, 96]])
    const cards = layout(v).rows.flatMap((r) => (r.kind === 'interval' ? r.cards.R : []))
    const work = cards.find((x) => x.event.category === 'work')!
    const acc = cards.find((x) => x.event.category === 'accident')!
    expect(acc.ta).toBeLessThan(work.ta)
    expect(acc.ta).toBe(acc.tb)
    expect(v.items.every((x) => x.dir === 'N')).toBe(true)
  })
  it('other messages: in range, no event, travel order', () => {
    expect(z.messages.map((m) => m.km)).toEqual([105.0, 101.3])
  })
  it('counts and summary input match ui-contracts S3-02', () => {
    expect(v.counts).toEqual({ accident: 1, obstacle: 0, congestion: 1, work: 1, weather: 0 })
    expect(composeSummary(routeSummaryInput(v), { selectedCats: new Set(ALL), ageMin: 2, stale: false })).toBe(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹內側車道有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份外側車道封閉。',
    )
  })
})

describe('routeView same-category ordering (near to far)', () => {
  it('southbound increasing km; northbound decreasing km', () => {
    const base = loadSnapshot<StatusResponse>('status-1')
    const mk = (id: string, a: number, b: number) => ({
      ...base.events[0]!, id, category: 'congestion' as const, direction: null, kmFrom: a, kmTo: b,
      segments: [{ kmFrom: a, kmTo: b, nearFrom: null, nearTo: null }],
    })
    const s = snapshotFromStatus({ ...base, events: [mk('far', 104, 105), mk('near', 97, 98), mk('mid', 100, 101)], messages: [] })
    const south = routeView(s, ic('1', '新竹', '頭份'), new Set(ALL), hw('1')).zones[0]!
    const north = routeView(s, ic('1', '頭份', '新竹'), new Set(ALL), hw('1')).zones[0]!
    expect(south.events.map((e) => e.id)).toEqual(['near', 'mid', 'far'])
    expect(north.events.map((e) => e.id)).toEqual(['far', 'mid', 'near'])
  })
  it('range filter includes endpoints', () => {
    const base = loadSnapshot<StatusResponse>('status-1')
    const mk = (id: string, a: number, b: number) => ({
      ...base.events[0]!, id, direction: 'N' as const, kmFrom: a, kmTo: b,
      segments: [{ kmFrom: a, kmTo: b, nearFrom: null, nearTo: null }],
    })
    const s = snapshotFromStatus({ ...base, events: [mk('edge-hi', 110.4, 110.4), mk('edge-lo', 95.6, 95.6), mk('out', 94, 95.5), mk('cross', 112, 109)], messages: [] })
    const z = routeView(s, ic('1', '頭份', '新竹'), new Set(ALL), hw('1')).zones[0]!
    expect(z.events.map((e) => e.id).sort()).toEqual(['cross', 'edge-hi', 'edge-lo'])
  })
  it('direction=null events are listed in both zones', () => {
    const base = loadSnapshot<StatusResponse>('status-1')
    const e = {
      ...base.events.find((x) => x.category === 'accident')!, id: 'nodir', direction: null, kmFrom: 100, kmTo: 100,
      segments: [{ kmFrom: 100, kmTo: 100, nearFrom: null, nearTo: null }],
    }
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
    expect(v.zones[1]!.events.map((e) => e.id)).toEqual(['1cde5ec220c0'])
    expect(v.zones[1]!.messages).toEqual([])
    // 原 :145（南向區刻度 新竹→頭份）→ 雙向共用一條縱軸、左南右北（FR-014）
    expect(v.lanes).toEqual(['N', 'S'])
    expect(layout(v).mode).toBe('d')
    expect(nodes(v).map((n) => n.name)).toEqual(['新竹', '新竹系統', '頭份'])
    expect(v.counts.congestion).toBe(2)
  })
  it('summary matches S3-07', () => {
    expect(composeSummary(routeSummaryInput(v), { selectedCats: new Set(ALL), ageMin: 2, stale: false })).toBe(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹內側車道有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。',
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
    expect(f.items).toEqual([]) // 原 :179 zones[0].segments → 縱向示意 items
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
        const vab = view(ic('1', a, b))
        const vba = view(ic('1', b, a))
        const ab = vab.zones[0]!
        const ba = vba.zones[0]!
        const byDir = (v: RouteView, d: string) => v.zones.find((z) => z.direction === d)
        expect(byDir(both, ab.direction)).toEqual(ab)
        expect(byDir(both, ba.direction)).toEqual(ba)
        expect(byDir(swapped, ab.direction)).toEqual(ab)
        expect(byDir(swapped, ba.direction)).toEqual(ba)
        expect(ab.direction).not.toBe(ba.direction)
        // 原 :205（a→b 刻度為 b→a 的反序）→ 縱軸固定地理方位：兩者軸相同；雙向 items＝兩個單向 items 的聯集
        expect(vab.axis).toEqual(vba.axis)
        expect(both.axis).toEqual(vab.axis)
        const keyOf = (x: RouteView['items'][number]) => `${x.dir}/${x.event.id}/${JSON.stringify(x.parts)}`
        expect(both.items.map(keyOf).sort()).toEqual([...vab.items, ...vba.items].map(keyOf).sort())
      }),
    )
  })
})

// US1 審查 R2／US4 T093：里程查詢（KmRouteQuery）的 URL、檢核、zoneSpecs 與標題（UIC §0、FR-026、FR-027、FR-029）
const km = (highway: HighwayId, direction: KmRouteQuery['direction'], a: number, b: number): KmRouteQuery => ({ mode: 'km', highway, direction, a, b })

describe('km URL params (UIC §0)', () => {
  it('parses /route?hw=5&dir=S&a=30&b=15 and round-trips', () => {
    const q = km('5', 'S', 30, 15)
    expect(routeQueryFromParams({ hw: '5', dir: 'S', a: '30', b: '15' })).toEqual(q)
    expect(routeQueryToParams(q)).toEqual({ hw: '5', dir: 'S', a: '30', b: '15' })
    expect(routeQueryFromParams(routeQueryToParams(km('5', 'N', 12.3, 0.5)))).toEqual(km('5', 'N', 12.3, 0.5))
  })
  it('rejects malformed km params', () => {
    expect(routeQueryFromParams({ hw: '5', dir: 'X', a: '30', b: '15' })).toBeNull()
    expect(routeQueryFromParams({ hw: '5', a: '30', b: '15' })).toBeNull()
    expect(routeQueryFromParams({ hw: '5', dir: 'S', a: '30' })).toBeNull()
    expect(routeQueryFromParams({ hw: '5', dir: 'S', a: '-1', b: '15' })).toBeNull()
    expect(routeQueryFromParams({ hw: '5', dir: 'S', a: '1.25', b: '15' })).toBeNull()
    expect(routeQueryFromParams({ hw: '5', dir: 'S', a: 'abc', b: '15' })).toBeNull()
    expect(routeQueryFromParams({ hw: '5', dir: 'S', a: '20', b: '20.0' })).toBeNull()
    expect(routeQueryFromParams({ hw: '4', dir: 'S', a: '1', b: '2' })).toBeNull()
  })
  it('property: any 0–999.9 tenths a≠b round-trip through URL params', () => {
    const tenth = fc.integer({ min: 0, max: 9999 }).map((n) => n / 10)
    fc.assert(
      fc.property(
        fc.constantFrom<HighwayId>('1', '2', '3', '5'),
        fc.constantFrom<KmRouteQuery['direction']>('N', 'S', 'E', 'W'),
        tenth,
        tenth,
        (h, d, a, b) => {
          fc.pre(a !== b)
          const q = km(h, d, a, b)
          expect(routeQueryFromParams(routeQueryToParams(q))).toEqual(q)
        },
      ),
    )
  })
  it('property: arbitrary a/b/dir strings give null or finite non-negative one-decimal km', () => {
    const str = fc.oneof(fc.string(), fc.stringMatching(/^-?\d{0,4}(\.\d{0,3})?$/), fc.constantFrom('NaN', 'Infinity', '1e3', ' 5', '0x1'))
    fc.assert(
      fc.property(str, str, fc.oneof(fc.string(), fc.constantFrom('N', 'S', 'E', 'W')), (a, b, dir) => {
        const q = routeQueryFromParams({ hw: '5', dir, a, b })
        if (q === null) return
        expect(q.mode).toBe('km')
        if (q.mode !== 'km') return
        for (const x of [q.a, q.b]) {
          expect(Number.isFinite(x)).toBe(true)
          expect(x).toBeGreaterThanOrEqual(0)
          expect(Math.round(x * 10) / 10).toBe(x)
        }
        expect(q.a).not.toBe(q.b)
        expect(['N', 'S', 'E', 'W']).toContain(q.direction)
      }),
    )
  })
  it('ic params still take precedence', () => {
    expect(routeQueryFromParams({ hw: '1', from: '頭份', to: '新竹', a: '1', b: '2' })).toEqual(ic('1', '頭份', '新竹'))
  })
})

describe('isValidRouteQuery dispatches by mode', () => {
  it('km: direction belongs to highway, a≠b, within [0, maxKm]', () => {
    expect(isValidRouteQuery(hw('5'), km('5', 'S', 30, 15))).toBe(true)
    expect(isValidRouteQuery(hw('5'), km('5', 'S', 0, 54.2))).toBe(true)
    expect(isValidRouteQuery(hw('5'), km('5', 'S', 60, 15))).toBe(false)
    expect(isValidRouteQuery(hw('5'), km('5', 'E', 30, 15))).toBe(false)
    expect(isValidRouteQuery(hw('5'), km('5', 'S', 15, 15))).toBe(false)
    expect(isValidRouteQuery(hw('2'), km('5', 'S', 1, 2))).toBe(false)
    expect(isValidRouteQuery(hw('2'), km('2', 'W', 1, 2))).toBe(true)
  })
  it('ic: unchanged', () => {
    expect(isValidRouteQuery(hw('1'), ic('1', '頭份', '新竹'))).toBe(true)
    expect(isValidRouteQuery(hw('1'), ic('1', '頭份', '木柵'))).toBe(false)
  })
})

describe('routeView 國 5 南向 15–30K (S3-21)', () => {
  const q = km('5', 'S', 30, 15)
  const v = routeView(snap('5'), q, new Set(ALL), hw('5'))
  it('label and single zone low→high', () => {
    expect(routeLabel(hw('5'), q)).toBe('國 5 南向 15–30K')
    expect(routeLabel(hw('5'), km('5', 'N', 12.3, 0.5))).toBe('國 5 北向 0.5–12.3K')
    expect(v.label).toBe('國 5 南向 15–30K')
    expect(v.both).toBe(false)
    expect(v.zones).toHaveLength(1)
    const z = v.zones[0]!
    expect([z.direction, z.lo, z.hi, z.inc, z.startKm, z.endKm]).toEqual(['S', 15, 30, true, 15, 30])
    expect(z.span).toEqual({ kind: 'km', lo: 15, hi: 30 })
  })
  // 003 T006：快照改由 v7 產生，v7 新增 E18（國 5 南向 26K 障礙「散落物」，S3-26「障礙 1」）→ 障礙 0→1（research R-8 具名登記）
  it('事故 1、障礙 1、壅塞 1 (AC-P28；002 CR-03 E14＋E15 同屬坪林~頭城區間合併；v7 E18)', () => {
    expect(v.counts).toEqual({ accident: 1, obstacle: 1, congestion: 1, work: 0, weather: 0 })
    expect(v.zones[0]!.visible.map((e) => e.category)).toEqual(['accident', 'obstacle', 'congestion'])
  })
  it('northbound zone runs from high to low km', () => {
    const z = routeView(snap('5'), km('5', 'N', 15, 30), new Set(ALL), hw('5')).zones[0]!
    expect([z.inc, z.startKm, z.endKm]).toEqual([false, 30, 15])
  })
  // 原 :307-310（北向刻度「30K 起」「15K 迄」）→ 縱軸固定地理方位、端點標最近交流道（FR-023），北向不翻轉
  it('northbound km axis keeps geographic order with nearest-interchange ends', () => {
    const vn = routeView(snap('5'), km('5', 'N', 15, 30), new Set(ALL), hw('5'))
    expect(vn.axis).toEqual({ kind: 'km', lo: 15, hi: 30 })
    expect(nodes(vn).map((n) => [n.kind, n.name, n.km, n.sub])).toEqual([
      ['end', '15K', 15, '（近坪林）'],
      ['end', '30K', 30, '（近頭城）'],
    ])
  })
  // 原 :312-317（「15K 起」「30K 迄」端點刻度）→ 縱軸端點「15K（近坪林）」「30K（近頭城）」（FR-023，S3-26）
  it('km axis end nodes 15K（近坪林）/ 30K（近頭城）', () => {
    expect(v.axis).toEqual({ kind: 'km', lo: 15, hi: 30 })
    expect(nodes(v).map((n) => [n.kind, n.name, n.km, n.sub])).toEqual([
      ['end', '15K', 15, '（近坪林）'],
      ['end', '30K', 30, '（近頭城）'],
    ])
  })
  it('end ticks coexist with interchanges inside the range', () => {
    const z = routeView(snap('5'), km('5', 'S', 10, 20.5), new Set(ALL), hw('5')).zones[0]!
    expect([z.lo, z.hi]).toEqual([10, 20.5])
    // 原 :320-325（刻度「10K 起／坪林／20.5K 迄」、坪林 f 比例）→ 縱軸節點（間距不依公里比例，FR-016）
    const vz = routeView(snap('5'), km('5', 'S', 10, 20.5), new Set(ALL), hw('5'))
    expect(allNodes(vz).map((n) => [n.kind, n.name, n.km])).toEqual([
      ['end', '10K', 10],
      ['ic', '坪林', 14.9],
      ['end', '20.5K', 20.5],
    ])
  })
  it('ic queries get no end ticks', () => {
    const z = routeView(snap('1'), ic('1', '頭份', '新竹'), new Set(ALL), hw('1')).zones[0]!
    expect(z.direction).toBe('N')
    // 原 :329-330（無「起／迄」刻度、依行進方向 頭份→新竹）→ 節點皆為交流道、依地理方位
    const vi = routeView(snap('1'), ic('1', '頭份', '新竹'), new Set(ALL), hw('1'))
    expect(allNodes(vi).every((n) => n.kind === 'ic')).toBe(true)
    expect(allNodes(vi).map((n) => n.name)).toEqual(['新竹', '新竹系統', '頭份'])
  })
  it('summary input carries the km span', () => {
    expect(routeSummaryInput(v).zones[0]!.span).toEqual({ kind: 'km', lo: 15, hi: 30 })
  })
})
