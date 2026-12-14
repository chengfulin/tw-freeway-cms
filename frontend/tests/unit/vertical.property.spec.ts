import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { CATS } from '@/domain/categoryMeta'
import type { ZoneEvent } from '@/domain/route'
import {
  FOLD_MIN,
  sideOf,
  tOf,
  verticalLayout,
  type FoldRow,
  type IntervalRow,
  type NodeRow,
  type Part,
  type VerticalAxis,
  type VerticalInput,
  type VerticalItem,
  type VerticalView,
  type VItem,
} from '@/domain/vertical'
import type { Category, Direction, Highway, HighwayId, HighwaysResponse, Level } from '@/domain/types'
import { loadSnapshot } from '../fakes/fakeApi'

// T011：data-model §3.6 性質 1～7（國 1／2／3／5、單向／雙向、ic／km／ahead、多段與截斷）
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => highways.find((x) => x.id === id)!
const r1 = (x: number) => Math.round(x * 10) / 10
const tenth = (lo: number, hi: number) => fc.integer({ min: Math.round(lo * 10), max: Math.round(hi * 10) }).map((n) => n / 10)

interface Case {
  input: VerticalInput
  lo: number
  hi: number
}

function axisArb(h: Highway): fc.Arbitrary<{ axis: VerticalAxis; lanes: Direction[] }> {
  const n = h.interchanges.length
  const lanesArb = fc.constantFrom<Direction[]>([h.directions[0]], [h.directions[1]], [h.directions[0], h.directions[1]])
  const ic = fc
    .tuple(fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 0, max: n - 1 }), lanesArb)
    .filter(([a, b]) => h.interchanges[a]!.km !== h.interchanges[b]!.km)
    .map(([a, b, lanes]) => {
      const x = h.interchanges[a]!.km
      const y = h.interchanges[b]!.km
      return { axis: { kind: 'ic', lo: Math.min(x, y), hi: Math.max(x, y) } as VerticalAxis, lanes }
    })
  // 里程查詢限縮在 80 公里內，避免國 1／3 整條國道
  const km = fc
    .tuple(tenth(h.minKm, h.maxKm - 0.1), tenth(0.1, 80), lanesArb.map((l) => [l[0]!]))
    .map(([a, d, lanes]) => ({ axis: { kind: 'km', lo: a, hi: Math.min(r1(a + d), h.maxKm) } as VerticalAxis, lanes }))
  const ahead = fc
    .tuple(tenth(h.minKm, h.maxKm), fc.constantFrom(1, 3, 5, 10), fc.constantFrom(...h.directions))
    .map(([me, aheadKm, dir]) => {
      const sign = dir === h.incDirection ? 1 : -1
      return { axis: { kind: 'ahead', meKm: me, endKm: r1(me + sign * aheadKm), aheadKm, dir } as VerticalAxis, lanes: [dir] }
    })
  return fc.oneof(ic, km, ahead)
}

const range = (a: VerticalAxis): [number, number] =>
  a.kind === 'ahead' ? [Math.min(a.meKm, a.endKm), Math.max(a.meKm, a.endKm)] : [a.lo, a.hi]

/** 各段：在軸範圍兩側各延伸 30% 內隨機（模擬截斷）；至少一段與軸相交（呼叫端取捨後才傳入） */
function itemsArb(lo: number, hi: number, lanes: Direction[]): fc.Arbitrary<VerticalItem[]> {
  const span = hi - lo
  const kmIn = (f0: number, f1: number) => fc.double({ min: f0, max: f1, noNaN: true }).map((f) => r1(lo + f * span))
  const partArb = fc.tuple(kmIn(-0.3, 1.3), fc.oneof(fc.constant(0), tenth(0, Math.max(0.1, span / 2))), fc.boolean()).map(([a, len, rev]): Part => {
    const b = r1(a + len)
    return rev ? { kmFrom: b, kmTo: a, nearFrom: null, nearTo: null } : { kmFrom: a, kmTo: b, nearFrom: null, nearTo: null }
  })
  const inside = (p: Part) => Math.min(p.kmFrom, p.kmTo) <= hi && Math.max(p.kmFrom, p.kmTo) >= lo
  const one = fc.record({
    dir: fc.constantFrom(...lanes),
    category: fc.constantFrom<Category>(...CATS),
    level: fc.constantFrom<Level>(null, 'surface', 'elevated'),
    parts: fc.array(partArb, { minLength: 1, maxLength: 3 }),
    anchor: kmIn(0, 1),
  })
  return fc.array(one, { maxLength: 8 }).map((xs) =>
    xs.map((x, i): VerticalItem => {
      let parts = x.parts.filter(inside)
      if (!parts.length) parts = [{ kmFrom: x.anchor, kmTo: x.anchor, nearFrom: null, nearTo: null }]
      const event: ZoneEvent = {
        id: `e${i}`, category: x.category, highway: '1', direction: x.dir, level: x.level,
        kmFrom: parts[0]!.kmFrom, kmTo: parts[parts.length - 1]!.kmTo, nearFrom: null, nearTo: null,
        segments: parts, summary: '', sources: [], zoneDirection: x.dir,
      }
      return { event, dir: x.dir, parts }
    }),
  )
}

const caseArb: fc.Arbitrary<Case> = fc.constantFrom<HighwayId>('1', '2', '3', '5').chain((id) => {
  const h = hw(id)
  return axisArb(h).chain(({ axis, lanes }) => {
    const [lo, hi] = range(axis)
    const names = h.interchanges.map((x) => x.name)
    return fc
      .tuple(itemsArb(lo, hi, lanes), fc.subarray(names), fc.boolean())
      .map(([items, open, narrow]): Case => ({
        lo,
        hi,
        input: {
          hw: h, axis, lanes, items, emptyByDir: {}, foldOpen: new Set(open), fresh: new Set(),
          narrowDual: narrow && lanes.length === 2,
        },
      }))
  })
})

const intervals = (v: VerticalView) => v.rows.filter((r): r is IntervalRow => r.kind === 'interval')
const folds = (v: VerticalView) => v.rows.filter((r): r is FoldRow => r.kind === 'fold')
const allCards = (v: VerticalView) => intervals(v).flatMap((r) => [...r.cards.L, ...r.cards.R])
const lvl = (l: Level) => (l === 'elevated' ? 1 : 0)
const key = (x: VItem) => [x.ta, CATS.indexOf(x.event.category), lvl(x.event.level)]
const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return 0
}

/** 由列重建節點序列（摺疊列展開回其名稱），附「是否被摺」 */
function sequence(c: Case, v: VerticalView) {
  const h = c.input.hw
  const out: { kind: string; name: string; fixed: boolean; t: number; folded: boolean }[] = []
  for (const r of v.rows) {
    if (r.kind === 'node') out.push({ kind: r.node.kind, name: r.node.name, fixed: r.node.kind === 'ic' && r.node.fixed, t: r.node.t, folded: false })
    else if (r.kind === 'fold')
      for (const n of r.names) out.push({ kind: 'ic', name: n, fixed: false, t: tOf(h.id, h.interchanges.find((x) => x.name === n)!.km), folded: true })
  }
  return out
}
/** 依 data-model §3.4 定義獨立重算相鄰 */
function adjacency(seq: { t: number }[], v: VerticalView): boolean[] {
  const n = seq.length
  const adj = seq.map(() => false)
  for (const it of allCards(v))
    for (const p of it.pieces) {
      let iu = 0
      let il = n - 1
      for (let i = 0; i < n; i++) if (seq[i]!.t <= p.ta) iu = i
      for (let i = n - 1; i >= 0; i--) if (seq[i]!.t >= p.tb) il = i
      for (let i = iu; i <= il; i++) adj[i] = true
    }
  return adj
}

describe('verticalLayout 性質（data-model §3.6）', () => {
  it('1. 每件恰在一個 cards[sideOf(dir)]', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const v = verticalLayout(c.input)
        const ids = allCards(v).map((x) => x.event.id)
        expect([...ids].sort()).toEqual(c.input.items.map((x) => x.event.id).sort())
        for (const r of intervals(v)) for (const s of ['L', 'R'] as const) for (const x of r.cards[s]) expect(sideOf(x.dir)).toBe(s)
      }),
    )
  })

  it('2. 同欄跨列 (ta, 類別序, 層別) 非遞減', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const v = verticalLayout(c.input)
        for (const s of ['L', 'R'] as const) {
          const col = intervals(v).flatMap((r) => r.cards[s])
          for (let i = 1; i < col.length; i++) expect(cmp(key(col[i - 1]!), key(col[i]!))).toBeLessThanOrEqual(0)
        }
      }),
    )
  })

  it('3. 摺疊列成員皆可摺、count ≥ 3；未摺候選連續段 < 3', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const v = verticalLayout(c.input)
        for (const f of folds(v)) {
          expect(f.count).toBeGreaterThanOrEqual(FOLD_MIN)
          expect(f.names).toHaveLength(f.count)
        }
        const seq = sequence(c, v)
        const adj = adjacency(seq, v)
        const cand = seq.map((x, i) => x.kind === 'ic' && !x.fixed && !adj[i] && !c.input.foldOpen.has(x.name))
        seq.forEach((x, i) => {
          if (x.folded) expect(cand[i]).toBe(true)
        })
        // 極大候選連續段：≥3 全摺，<3 全不摺
        for (let i = 0; i < seq.length; ) {
          if (!cand[i]) {
            i++
            continue
          }
          let j = i
          while (j + 1 < seq.length && cand[j + 1]) j++
          const run = seq.slice(i, j + 1)
          if (run.length >= FOLD_MIN) expect(run.every((x) => x.folded)).toBe(true)
          else expect(run.some((x) => x.folded)).toBe(false)
          i = j + 1
        }
      }),
    )
  })

  it('4. 點摺疊列（foldOpen 只增）後摺疊列數不增', () => {
    fc.assert(
      fc.property(caseArb, fc.array(fc.nat(), { maxLength: 3 }), (c, picks) => {
        const v = verticalLayout(c.input)
        const fs = folds(v)
        const open = new Set(c.input.foldOpen)
        for (const p of picks) if (fs.length) for (const n of fs[p % fs.length]!.names) open.add(n)
        const v2 = verticalLayout({ ...c.input, foldOpen: open })
        expect(folds(v2).length).toBeLessThanOrEqual(fs.length)
      }),
    )
  })

  it('5. 國 2 節點里程由上到下遞減；國 1／3／5 遞增', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const v = verticalLayout(c.input)
        const kms = v.rows.flatMap((r) => (r.kind === 'node' ? [r.node.km] : r.kind === 'fold' ? (c.input.hw.id === '2' ? [r.hiKm, r.loKm] : [r.loKm, r.hiKm]) : []))
        const ord = c.input.hw.id === '2' ? kms.map((x) => -x) : kms
        for (let i = 1; i < ord.length; i++) expect(r1(ord[i]!)).toBeGreaterThanOrEqual(r1(ord[i - 1]!))
        const ts = v.rows.filter((r): r is NodeRow => r.kind === 'node').map((r) => r.node.t)
        for (let i = 1; i < ts.length; i++) expect(ts[i]!).toBeGreaterThan(ts[i - 1]!)
      }),
    )
  })

  it('6. ta＝最上方畫出段的上緣（截斷後）且不小於軸上端', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const v = verticalLayout(c.input)
        const id = c.input.hw.id
        const top = Math.min(tOf(id, c.lo), tOf(id, c.hi))
        const bot = Math.max(tOf(id, c.lo), tOf(id, c.hi))
        for (const x of allCards(v)) {
          const src = c.input.items.find((i) => i.event.id === x.event.id)!
          const tas = src.parts
            .map((p) => {
              const a = Math.min(tOf(id, p.kmFrom), tOf(id, p.kmTo))
              const b = Math.max(tOf(id, p.kmFrom), tOf(id, p.kmTo))
              return [Math.max(a, top), Math.min(b, bot)] as const
            })
            .filter(([a, b]) => b >= a)
            .map(([a]) => a)
          expect(x.ta).toBe(Math.min(...tas))
          expect(x.ta).toBeGreaterThanOrEqual(top)
          expect(x.pieces.length).toBe(tas.length)
        }
      }),
    )
  })

  it('7. AC-U3：同側 ta 與類別相同 → 平面（含未分層）在高架之前', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const v = verticalLayout(c.input)
        for (const s of ['L', 'R'] as const) {
          const col = intervals(v).flatMap((r) => r.cards[s])
          col.forEach((a, i) =>
            col.slice(i + 1).forEach((b) => {
              if (a.ta === b.ta && a.event.category === b.event.category) expect(lvl(a.event.level)).toBeLessThanOrEqual(lvl(b.event.level))
            }),
          )
        }
      }),
    )
  })
})
