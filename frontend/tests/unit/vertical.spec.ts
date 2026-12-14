import { describe, expect, it } from 'vitest'
import type { ZoneEvent } from '@/domain/route'
import {
  arrowOf,
  sideOf,
  tOf,
  verticalLayout,
  verticalNodes,
  type IntervalRow,
  type NodeRow,
  type Part,
  type Side,
  type VerticalInput,
  type VerticalItem,
  type VerticalView,
} from '@/domain/vertical'
import type { Category, Direction, Highway, HighwayId, HighwaysResponse, Level, StatusResponse } from '@/domain/types'
import { loadSnapshot } from '../fakes/fakeApi'

// T009：縱向示意檢視模型（data-model §2～§3；FR-001、FR-014～FR-019、FR-023、G-1、G-5）
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
/** 合成國道：交流道名稱 `I{km}`（國 1 才有 elevatedRanges） */
const syn = (kms: number[], elevatedRanges: Highway['elevatedRanges'] = [], id: HighwayId = '1'): Highway => ({
  id,
  label: `國道 ${id} 號`,
  shortLabel: `國 ${id}`,
  directions: id === '2' ? ['E', 'W'] : ['N', 'S'],
  incDirection: id === '2' ? 'E' : 'S',
  minKm: 0,
  maxKm: 400,
  interchanges: kms.map((km) => ({ name: `I${km}`, km })),
  elevatedRanges,
})

const part = (a: number, b: number): Part => ({ kmFrom: a, kmTo: b, nearFrom: null, nearTo: null })
function item(id: string, category: Category, dir: Direction, parts: [number, number][], level: Level = null): VerticalItem {
  const ps = parts.map(([a, b]) => part(a, b))
  const event: ZoneEvent = {
    id, category, highway: '1', direction: dir, level,
    kmFrom: ps[0]!.kmFrom, kmTo: ps[ps.length - 1]!.kmTo, nearFrom: null, nearTo: null,
    segments: ps, summary: '', sources: [], zoneDirection: dir,
  }
  return { event, dir, parts: ps }
}
function input(o: Pick<VerticalInput, 'hw' | 'axis' | 'lanes'> & Partial<VerticalInput>): VerticalInput {
  return { items: [], emptyByDir: {}, foldOpen: new Set(), fresh: new Set(), narrowDual: false, ...o }
}
const nodeRows = (v: VerticalView) => v.rows.filter((r): r is NodeRow => r.kind === 'node')
const intervals = (v: VerticalView) => v.rows.filter((r): r is IntervalRow => r.kind === 'interval')
const cards = (v: VerticalView, side: Side) => intervals(v).flatMap((r) => r.cards[side])
const names = (v: VerticalView) => nodeRows(v).map((r) => r.node.name)

/** 由 api-snapshot 組出某方向主範圍的 items（各段與 [lo, hi] 相交者，同 route.ts 取捨） */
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

describe('座標與側（data-model §2，FR-014）', () => {
  it('tOf：國 1／3／5 取里程，國 2 取負；0K 不出現 -0', () => {
    expect(tOf('1', 31.2)).toBe(31.2)
    expect(tOf('5', 54.2)).toBe(54.2)
    expect(tOf('2', 9.2)).toBe(-9.2)
    expect(Object.is(tOf('2', 0), 0)).toBe(true)
  })
  it('0.1K 整數化比較：0.1+0.2 與 0.3 同一座標', () => {
    expect(tOf('1', 0.1 + 0.2)).toBe(tOf('1', 0.3))
    expect(tOf('2', 0.1 + 0.2)).toBe(tOf('2', 0.3))
  })
  it('sideOf：南向／西向在左，北向／東向在右', () => {
    expect(['S', 'W', 'N', 'E'].map((d) => sideOf(d as Direction))).toEqual(['L', 'L', 'R', 'R'])
  })
  it('arrowOf：北／東 ↑、南／西 ↓', () => {
    expect(['N', 'E', 'S', 'W'].map((d) => arrowOf(d as Direction))).toEqual(['↑', '↑', '↓', '↓'])
  })
})

describe('節點（data-model §3.2）', () => {
  it('ic：lo ≤ km ≤ hi，起迄 fixed，依 t 升冪（國 1 頭份→新竹）', () => {
    const ns = verticalNodes(hw('1'), { kind: 'ic', lo: 95.6, hi: 110.4 })
    expect(ns.map((n) => [n.kind, n.name, n.sub, n.kind === 'ic' && n.fixed])).toEqual([
      ['ic', '新竹', '95.6K', true],
      ['ic', '新竹系統', '99.6K', false],
      ['ic', '頭份', '110.4K', true],
    ])
  })
  it('國 2 上東下西：里程大者在上', () => {
    const ns = verticalNodes(hw('2'), { kind: 'ic', lo: 0, hi: 8.6 })
    expect(ns.map((n) => n.name)).toEqual(['機場系統', '大竹', '大園', '機場端'])
  })
  it('km：lo < km < hi 交流道＋兩個 end「{lo}K」「（近{最近交流道}）」（FR-023）', () => {
    expect(verticalNodes(hw('5'), { kind: 'km', lo: 15, hi: 30 }).map((n) => [n.kind, n.name, n.sub])).toEqual([
      ['end', '15K', '（近坪林）'],
      ['end', '30K', '（近頭城）'],
    ])
    expect(verticalNodes(hw('5'), { kind: 'km', lo: 10, hi: 20.5 }).map((n) => [n.kind, n.name, n.sub])).toEqual([
      ['end', '10K', '（近坪林）'],
      ['ic', '坪林', '14.9K'],
      ['end', '20.5K', '（近坪林）'],
    ])
    // 端點恰在交流道上：交流道不重複列（嚴格內含）
    expect(verticalNodes(hw('5'), { kind: 'km', lo: 14.9, hi: 30.3 }).map((n) => n.name)).toEqual(['14.9K', '30.3K'])
  })
  it('km 端點最近交流道等距取里程較小者（FR-007）', () => {
    const ns = verticalNodes(syn([10, 20]), { kind: 'km', lo: 15, hi: 18 })
    expect(ns[0]).toMatchObject({ kind: 'end', name: '15K', sub: '（近I10）' })
  })
  it('ahead：「目前位置／約 31.2K」＋「前方 1 公里／約 32.2K」，兩端之間才列交流道（G-5）', () => {
    const a = { kind: 'ahead', meKm: 31.2, endKm: 32.2, aheadKm: 1, dir: 'S' } as const
    expect(verticalNodes(hw('3'), a).map((n) => [n.kind, n.name, n.sub])).toEqual([
      ['me', '目前位置', '約 31.2K'],
      ['end', '前方 1 公里', '約 32.2K'],
    ])
    const a10 = { ...a, endKm: 41.2, aheadKm: 10 } as const
    expect(verticalNodes(hw('3'), a10).map((n) => n.name)).toEqual(['目前位置', '中和', '前方 10 公里'])
  })
  it('ahead 北向往上延伸：前方端點在上（情境 J 國 1 北向 106.4K）', () => {
    const ns = verticalNodes(hw('1'), { kind: 'ahead', meKm: 106.4, endKm: 105.4, aheadKm: 1, dir: 'N' })
    expect(ns.map((n) => n.name)).toEqual(['前方 1 公里', '目前位置'])
  })
  it('FR-016：系統交流道「汐止系統 11.7K」在示意上；以基隆端為起點時「基隆端 0K」為第一個節點', () => {
    const v = verticalLayout(input({ hw: hw('1'), axis: { kind: 'ic', lo: 10.5, hi: 41.6 }, lanes: ['S'], items: fixtureItems('1', 'S', 10.5, 41.6) }))
    const sys = nodeRows(v).find((r) => r.node.name === '汐止系統')
    expect(sys?.node.sub).toBe('11.7K')
    expect(names(v).slice(0, 2)).toEqual(['汐止', '汐止系統'])
    const k = verticalLayout(input({ hw: hw('1'), axis: { kind: 'ic', lo: 0, hi: 10.5 }, lanes: ['S'] }))
    expect(nodeRows(k)[0]?.node).toMatchObject({ name: '基隆端', sub: '0K', fixed: true })
  })
})

describe('列、錨點與車輛標記（data-model §3.5）', () => {
  it('節點列與區間列交錯；錨點 n-<名稱>', () => {
    const v = verticalLayout(input({ hw: hw('1'), axis: { kind: 'ic', lo: 95.6, hi: 110.4 }, lanes: ['N'] }))
    expect(v.rows.map((r) => r.kind)).toEqual(['node', 'interval', 'node', 'interval', 'node'])
    expect(nodeRows(v).map((r) => r.anchor)).toEqual(['n-新竹', 'n-新竹系統', 'n-頭份'])
    expect(nodeRows(v).every((r) => r.car === null)).toBe(true)
  })
  it('前方模式車輛標記在 me 節點、所在側', () => {
    const v = verticalLayout(input({
      hw: hw('3'), axis: { kind: 'ahead', meKm: 31.2, endKm: 32.2, aheadKm: 1, dir: 'S' }, lanes: ['S'],
    }))
    expect(nodeRows(v).map((r) => [r.node.kind, r.car])).toEqual([
      ['me', 'L'],
      ['end', null],
    ])
  })
  it('mode 與車道：單向只畫該側，另一側 null（FR-015）；雙向 d', () => {
    const base = { hw: hw('2'), axis: { kind: 'ic', lo: 0, hi: 8.6 } } as const
    const e = verticalLayout(input({ ...base, lanes: ['E'] }))
    expect(e.mode).toBe('r')
    expect(intervals(e)[0]!.lanes.L).toBeNull()
    expect(intervals(e)[0]!.lanes.R).not.toBeNull()
    const w = verticalLayout(input({ ...base, lanes: ['W'] }))
    expect(w.mode).toBe('l')
    expect(intervals(w)[0]!.lanes.R).toBeNull()
    expect(verticalLayout(input({ ...base, lanes: ['E', 'W'] })).mode).toBe('d')
  })
})

describe('插卡區間、排序、並排（data-model §3.3，FR-001、FR-019、AC-U3）', () => {
  const h = syn([10, 20, 30, 40])
  const axis = { kind: 'ic', lo: 10, hi: 40 } as const
  it('row：node[j].t ≤ ta < node[j+1].t；ta 等於最後節點時 n−2', () => {
    const v = verticalLayout(input({
      hw: h, axis, lanes: ['S'],
      items: [item('a', 'work', 'S', [[10, 12]]), item('b', 'work', 'S', [[25, 25]]), item('c', 'work', 'S', [[40, 40]]), item('d', 'work', 'S', [[30, 33]])],
    }))
    const rowOf = Object.fromEntries(cards(v, 'L').map((x) => [x.event.id, x.row]))
    expect(rowOf).toEqual({ a: 0, b: 1, d: 2, c: 2 })
    expect(intervals(v).map((r) => r.cards.L.map((x) => x.event.id))).toEqual([['a'], ['b'], ['d', 'c']])
  })
  it('卡片欄排序：ta → 類別序 → 平面先於高架 → id；兩欄各自', () => {
    const v = verticalLayout(input({
      hw: h, axis, lanes: ['S', 'N'],
      items: [
        item('z-cong', 'congestion', 'S', [[12, 14]]),
        item('acc-el', 'accident', 'S', [[12, 12]], 'elevated'),
        item('acc-sf', 'accident', 'S', [[12, 12]], 'surface'),
        item('obs', 'obstacle', 'S', [[11, 11]]),
        item('b-work', 'work', 'S', [[12, 13]]),
        item('a-work', 'work', 'S', [[12, 13]]),
        item('north', 'weather', 'N', [[10, 10]]),
      ],
    }))
    expect(cards(v, 'L').map((x) => x.event.id)).toEqual(['obs', 'acc-sf', 'acc-el', 'z-cong', 'a-work', 'b-work'])
    expect(cards(v, 'R').map((x) => x.event.id)).toEqual(['north'])
    expect(cards(v, 'L').every((x) => x.side === 'L')).toBe(true)
  })
  it('AC-U3：同側 ta 與類別相同時平面在前（未分層 null 視同平面）', () => {
    const v = verticalLayout(input({
      hw: h, axis, lanes: ['S'],
      items: [item('e', 'congestion', 'S', [[22, 24]], 'elevated'), item('s', 'congestion', 'S', [[22, 23]], 'surface')],
    }))
    expect(cards(v, 'L').map((x) => x.event.id)).toEqual(['s', 'e'])
  })
  it('slot：同側同層互相重疊者並排；不重疊或不同層各自 1 欄', () => {
    const v = verticalLayout(input({
      hw: h, axis, lanes: ['S'],
      items: [
        item('a', 'congestion', 'S', [[11, 15]], 'surface'),
        item('b', 'work', 'S', [[13, 18]], 'surface'),
        item('c', 'work', 'S', [[19, 22]], 'surface'),
        item('d', 'accident', 'S', [[12, 12]], 'elevated'),
      ],
    }))
    const s = Object.fromEntries(cards(v, 'L').map((x) => [x.event.id, [x.slot, x.slots]]))
    expect(s).toEqual({ a: [0, 2], b: [1, 2], c: [0, 1], d: [0, 1] })
  })
  it('fresh 標記新事件', () => {
    const v = verticalLayout(input({ hw: h, axis, lanes: ['S'], items: [item('n1', 'work', 'S', [[12, 13]])], fresh: new Set(['n1']) }))
    expect(cards(v, 'L')[0]!.fresh).toBe(true)
  })
})

describe('多段卡截斷（G-1）', () => {
  it('國 5 南向 16–28K：壅塞卡以截斷後 16K 為上緣；只有一張', () => {
    const items = fixtureItems('5', 'S', 16, 28)
    const v = verticalLayout(input({ hw: hw('5'), axis: { kind: 'km', lo: 16, hi: 28 }, lanes: ['S'], items }))
    const jam = cards(v, 'L').filter((x) => x.event.category === 'congestion')
    expect(jam).toHaveLength(1)
    expect([jam[0]!.ta, jam[0]!.tb]).toEqual([16, 28])
    expect(jam[0]!.pieces).toEqual([{ ta: 16, tb: 17.5 }, { ta: 26, tb: 28 }])
  })
  it('國 5 南向 15–30K：壅塞卡插在 15K 旁（第一個區間）、兩段色段、只有兩個端點節點', () => {
    const v = verticalLayout(input({ hw: hw('5'), axis: { kind: 'km', lo: 15, hi: 30 }, lanes: ['S'], items: fixtureItems('5', 'S', 15, 30) }))
    expect(names(v)).toEqual(['15K', '30K'])
    expect(cards(v, 'L').map((x) => x.event.category)).toEqual(['congestion', 'accident', 'obstacle'])
    const segs = intervals(v)[0]!.lanes.L!.pieces.filter((p) => p.item.event.category === 'congestion')
    expect(segs.map((p) => [p.top, p.height])).toEqual([
      [0, 2.5 / 15],
      [11 / 15, 3.5 / 15],
    ])
  })
})

describe('色段片段（data-model §3.5，FR-018）', () => {
  const h = syn([10, 20, 30])
  const axis = { kind: 'ic', lo: 10, hi: 30 } as const
  it('區間列 top／height；跨節點時節點列畫滿高；單點為 dot、在其 row', () => {
    const v = verticalLayout(input({
      hw: h, axis, lanes: ['S'],
      items: [item('j', 'congestion', 'S', [[12, 25]]), item('p', 'accident', 'S', [[15, 15]])],
    }))
    const [i0, i1] = intervals(v)
    const j0 = i0!.lanes.L!.pieces.find((p) => p.item.event.id === 'j')!
    expect([j0.top, j0.dot]).toEqual([0.2, false])
    expect(j0.height).toBeCloseTo(0.8)
    const j1 = i1!.lanes.L!.pieces.find((p) => p.item.event.id === 'j')!
    expect([j1.top, j1.height]).toEqual([0, 0.5])
    const mid = nodeRows(v)[1]!
    expect(mid.lanes.L!.pieces.map((p) => [p.item.event.id, p.top, p.height])).toEqual([['j', 0, 1]])
    expect(nodeRows(v)[0]!.lanes.L!.pieces).toEqual([])
    const dot = i0!.lanes.L!.pieces.find((p) => p.item.event.id === 'p')!
    expect([dot.dot, dot.top, dot.height]).toEqual([true, 0.5, 0])
    expect(i1!.lanes.L!.pieces.some((p) => p.item.event.id === 'p')).toBe(false)
  })
  // Polish（US5 審查 R1）：每件事件畫出的 `.vseg` 數＝各列各側 pieces 中屬於該事件者的總數（LaneTrack 逐 piece 渲染）。
  // 跨多個區間列的事件每列一段、跨過的節點列各一段；同列不重複（多段事件同時跨過同一節點也只畫一段）。
  it('每件事件的色段數：跨列事件逐列一段、節點列一段，同列不重複', () => {
    const h4 = syn([10, 20, 30, 40])
    const v = verticalLayout(input({
      hw: h4, axis: { kind: 'ic', lo: 10, hi: 40 }, lanes: ['S', 'N'],
      items: [
        item('span3', 'congestion', 'S', [[12, 35]]), // 區間 0、1、2＋節點 20、30 → 5
        item('edge', 'work', 'S', [[10, 30]]), // 起迄落在節點上：區間 0、1＋節點 20 → 3（端點節點不畫）
        item('multi', 'congestion', 'N', [[12, 22], [18, 25]]), // 兩段重疊跨節點 20：區間 0 兩段、區間 1 兩段＋節點 20 只一段 → 5
        item('gap', 'accident', 'N', [[12, 14], [32, 34]]), // 兩段不相鄰：區間 0、2 各一段 → 2
        item('dot', 'obstacle', 'S', [[25, 25]]), // 單點：只在其 row → 1
      ],
    }))
    // FoldRow 沒有車道；只有節點列與區間列會畫色段
    const painted = [...nodeRows(v), ...intervals(v)]
    expect(painted).toHaveLength(v.rows.length)
    const pieces = painted.flatMap((r) => (['L', 'R'] as const).flatMap((side) => r.lanes[side]?.pieces ?? []))
    const count = (id: string) => pieces.filter((p) => p.item.event.id === id).length
    expect(Object.fromEntries(['span3', 'edge', 'multi', 'gap', 'dot'].map((id) => [id, count(id)]))).toEqual({
      span3: 5, edge: 3, multi: 5, gap: 2, dot: 1,
    })
    // 事件只在其方向那一側
    expect(painted.flatMap((r) => r.lanes.R?.pieces ?? []).every((p) => p.item.dir === 'N')).toBe(true)
    // 同列同側同一件事件的片段不重複（top／height 互異）
    for (const r of painted) {
      for (const side of ['L', 'R'] as const) {
        const keys = (r.lanes[side]?.pieces ?? []).map((p) => `${p.item.event.id}@${String(p.top)}/${String(p.height)}`)
        expect(new Set(keys).size).toBe(keys.length)
      }
    }
  })
  it('層別字「平」「高」；未分層 null；narrowDual 時一律 null（FR-018）', () => {
    const items = [item('s', 'congestion', 'S', [[12, 14]], 'surface'), item('e', 'work', 'S', [[12, 14]], 'elevated'), item('n', 'weather', 'S', [[12, 14]])]
    const lab = (v: VerticalView) => intervals(v)[0]!.lanes.L!.pieces.map((p) => [p.item.event.id, p.label])
    expect(lab(verticalLayout(input({ hw: h, axis, lanes: ['S'], items })))).toEqual([['s', '平'], ['e', '高'], ['n', null]])
    expect(lab(verticalLayout(input({ hw: h, axis, lanes: ['S', 'N'], items, narrowDual: true })))).toEqual([['s', null], ['e', null], ['n', null]])
  })
})

// Cloud Run 實測缺陷（FR-018、FR-021）：未分層（null）與同側高架色段里程重疊時，null 改佔左半（版面層別 surface），
// 與平面項共用左半 slot；層別字與排序仍依原 level。
describe('未分層與高架重疊的版面層別（FR-018、FR-021）', () => {
  const h = syn([5, 8, 11, 14], [{ fromKm: 12.08, toKm: 70.5 }])
  const axis = { kind: 'ic', lo: 5, hi: 14 } as const
  const all = (v: VerticalView) => intervals(v).flatMap((r) => [...r.cards.L, ...r.cards.R])
  const lay = (v: VerticalView) => Object.fromEntries(all(v).map((it) => [it.event.id, [it.laneLevel, it.slot, it.slots]]))
  it('null 與 elevated 重疊 → null 版面層別 surface；label 仍 null', () => {
    const v = verticalLayout(input({ hw: h, axis, lanes: ['N'], items: [item('n', 'congestion', 'N', [[11, 8]]), item('e', 'congestion', 'N', [[11, 8]], 'elevated')] }))
    expect(lay(v)).toEqual({ n: ['surface', 0, 1], e: ['elevated', 0, 1] })
    expect(intervals(v).flatMap((r) => r.lanes.R!.pieces).map((p) => [p.item.event.id, p.label])).toContainEqual(['n', null])
  })
  it('無重疊、或只與 surface 重疊 → 維持 null；與他側高架重疊不算', () => {
    const v = verticalLayout(input({
      hw: h, axis, lanes: ['N', 'S'],
      items: [item('n', 'congestion', 'N', [[11, 8]]), item('s', 'congestion', 'N', [[10, 9]], 'surface'), item('x', 'congestion', 'S', [[8, 11]], 'elevated')],
    }))
    expect(lay(v)).toEqual({ n: [null, 0, 1], s: ['surface', 0, 1], x: ['elevated', 0, 1] })
  })
  it('與左移 null 相連的 null 一併左移，並與平面項共用左半 slot', () => {
    const v = verticalLayout(input({
      hw: h, axis, lanes: ['N'],
      items: [
        item('e', 'congestion', 'N', [[11, 10]], 'elevated'),
        item('n1', 'congestion', 'N', [[11, 9]]),
        item('n2', 'accident', 'N', [[9.5, 6]]),
        item('s', 'work', 'N', [[7, 6]], 'surface'),
        item('far', 'weather', 'N', [[13, 13]]),
      ],
    }))
    const l = lay(v)
    expect(l['e']).toEqual(['elevated', 0, 1])
    expect(l['far']).toEqual([null, 0, 1])
    expect([l['n1']![0], l['n2']![0], l['s']![0]]).toEqual(['surface', 'surface', 'surface'])
    expect(new Set([l['n1']![1], l['n2']![1]]).size).toBe(2) // n1、n2 重疊 → 不同 slot
    expect(l['n2']![1]).not.toBe(l['s']![1]) // n2、s 重疊 → 不同 slot
  })
})

describe('平面／高架重疊（D-5、FR-018）', () => {
  it('國 1 汐止→林口：標籤在第一個相交的非虛線區間，範圍取 elevatedRanges；子車道 split', () => {
    const v = verticalLayout(input({ hw: hw('1'), axis: { kind: 'ic', lo: 10.5, hi: 41.6 }, lanes: ['S'], items: fixtureItems('1', 'S', 10.5, 41.6) }))
    const iv = intervals(v)
    const labeled = iv.filter((r) => r.overlapLabel !== null)
    expect(labeled.map((r) => r.overlapLabel)).toEqual(['平面／高架重疊（11.7–69.3K）'])
    expect(labeled[0]).toBe(iv[1]) // 汐止–汐止系統 只碰端點不算相交；汐止系統–東湖 為第一個
    expect(iv[0]!.lanes.L!.split).toEqual([])
    expect(iv[1]!.lanes.L!.split).toEqual([{ from: 0, to: 1 }])
  })
  it('多段 elevatedRanges 各自一個標籤；split 依段取交集', () => {
    const h = syn([0, 10, 20, 30, 40], [{ fromKm: 5, toKm: 8 }, { fromKm: 25, toKm: 40 }])
    const v = verticalLayout(input({ hw: h, axis: { kind: 'ic', lo: 0, hi: 40 }, lanes: ['S'], items: [item('a', 'work', 'S', [[0, 40]])] }))
    const iv = intervals(v)
    expect(iv.map((r) => r.overlapLabel)).toEqual(['平面／高架重疊（5.0–8.0K）', null, '平面／高架重疊（25.0–40.0K）', null])
    expect(iv[0]!.lanes.L!.split).toEqual([{ from: 0.5, to: 0.8 }])
    expect(iv[3]!.lanes.L!.split).toEqual([{ from: 0, to: 1 }])
    expect(nodeRows(v)[3]!.lanes.L!.split).toEqual([{ from: 0, to: 1 }])
    expect(nodeRows(v)[1]!.lanes.L!.split).toEqual([])
  })
})

describe('方向小標列與 noneSelected（data-model §3.5 表，FR-024、FR-031）', () => {
  const base = { hw: hw('1'), axis: { kind: 'ic', lo: 95.6, hi: 110.4 } } as const
  const subs = (v: VerticalView) => v.dirCells.map((c) => [c.label, c.sub])
  it('路段：依 L、R 順序；noEvents／filtered／有事件', () => {
    const v = verticalLayout(input({ ...base, lanes: ['N', 'S'], emptyByDir: { N: null, S: 'noEvents' } }))
    expect(subs(v)).toEqual([['南向 ↓', '此範圍目前沒有狀況'], ['北向 ↑', null]])
    expect(v.noneSelected).toBe(false)
    const f = verticalLayout(input({ ...base, lanes: ['N'], emptyByDir: { N: 'filtered' } }))
    expect(subs(f)).toEqual([['北向 ↑', '篩選的類別目前沒有狀況']])
  })
  it('路段 noneSelected：sub 皆 null、只一個 noneSelected 旗標', () => {
    const v = verticalLayout(input({ ...base, lanes: ['N', 'S'], emptyByDir: { N: 'noneSelected', S: 'noneSelected' } }))
    expect(v.noneSelected).toBe(true)
    expect(subs(v)).toEqual([['南向 ↓', null], ['北向 ↑', null]])
  })
  it('國 2：西向 ↓（左）｜東向 ↑（右）', () => {
    const v = verticalLayout(input({ hw: hw('2'), axis: { kind: 'ic', lo: 0, hi: 8.6 }, lanes: ['E', 'W'], emptyByDir: { E: 'noEvents', W: 'noEvents' } }))
    expect(v.dirCells.map((c) => [c.side, c.label])).toEqual([['L', '西向 ↓'], ['R', '東向 ↑']])
  })
  it('前方：四種情形', () => {
    const a = { hw: hw('3'), axis: { kind: 'ahead', meKm: 31.2, endKm: 32.2, aheadKm: 1, dir: 'S' }, lanes: ['S'] } as const
    const sub = (e: VerticalInput['emptyByDir']['S']) => verticalLayout(input({ ...a, lanes: ['S'], emptyByDir: { S: e } })).dirCells[0]!.sub
    expect(sub('noneSelected')).toBe('前方 1 公里內')
    expect(sub('noEvents')).toBe('前方 1 公里內沒有狀況')
    expect(sub('filtered')).toBe('前方 1 公里內，篩選的類別目前沒有狀況')
    expect(sub(null)).toBe('前方 1 公里內')
  })
})
