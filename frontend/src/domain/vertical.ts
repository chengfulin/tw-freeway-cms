/**
 * 縱向示意檢視模型（003 data-model §2～§3，research R-3）。純函式，無執行期依賴。
 * - 固定地理方位（FR-014）：座標 t 小者在上；國 1／3／5 t＝里程，國 2 t＝−里程。里程一律以 0.1K 整數化後比較。
 * - 節點：交流道查詢含起迄交流道（fixed）；里程查詢為兩個里程端點＋其間交流道（FR-023）；前方為目前位置＋前方 N 公里＋其間交流道（G-5）。
 * - 事件卡插在色段上緣所在區間，左右兩欄各自依 (上緣, 類別序, 層別, id) 排序（FR-001、FR-019）；多段卡依 G-1。
 * - 連續 FOLD_MIN 個以上無事件交流道摺疊（FR-017）；事件相鄰逐段計（G-1）；有無事件依篩選後 items 判斷。
 */
import { CATS } from './categoryMeta'
import { ROUTE_EMPTY_TEXT, type ZoneEmpty } from './filter'
import { directionLabel, num1, round1, tenths } from './format'
import { nearestInterchange } from './km'
import type { ZoneEvent } from './route'
import type { Direction, Highway, HighwayId, Level } from './types'

/** 連續幾個無事件交流道才摺疊（FR-017） */
export const FOLD_MIN = 3

/* ---------------- 座標與側（data-model §2） ---------------- */

/** 畫面由上到下的順序值；小者在上 */
export type T = number
export type Side = 'L' | 'R'

/** 里程 → 座標（0.1K 整數化；國 2 取負，0K 不出現 -0） */
export function tOf(hw: HighwayId, km: number): T {
  const r = round1(km)
  return (hw === '2' ? -r : r) || 0
}

/** 南向／國 2 西向在左，北向／國 2 東向在右（FR-014、FR-019） */
export function sideOf(d: Direction): Side {
  return d === 'S' || d === 'W' ? 'L' : 'R'
}

/** 方向小標箭頭：北／東 ↑，南／西 ↓ */
export function arrowOf(d: Direction): '↑' | '↓' {
  return d === 'N' || d === 'E' ? '↑' : '↓'
}

/* ---------------- 輸入（data-model §3.1） ---------------- */

/** 事件實際畫出的一段（002 R-07 各段；呼叫端已去掉整段在範圍外與前方模式已通過者，此處再截斷到軸範圍） */
export interface Part {
  kmFrom: number
  kmTo: number
  nearFrom: string | null
  nearTo: string | null
}

export interface VerticalItem {
  event: ZoneEvent
  dir: Direction
  parts: Part[]
}

export type VerticalAxis =
  | { kind: 'ic'; lo: number; hi: number }
  | { kind: 'km'; lo: number; hi: number }
  | { kind: 'ahead'; meKm: number; endKm: number; aheadKm: number; dir: Direction }

export interface VerticalInput {
  hw: Highway
  axis: VerticalAxis
  /** 單向 1 個、雙向 2 個 */
  lanes: Direction[]
  /** 篩選後顯示的事件 */
  items: VerticalItem[]
  /** 各方向主範圍空狀態（route／ahead 已算好的 ZoneEmpty），供方向小標列（§3.5 表） */
  emptyByDir: Partial<Record<Direction, ZoneEmpty>>
  /** 使用者已展開的交流道名稱 */
  foldOpen: ReadonlySet<string>
  /** 新事件 id */
  fresh: ReadonlySet<string>
  /** < 960px 且雙向 → 子車道不標「平／高」（FR-018） */
  narrowDual: boolean
}

/* ---------------- 輸出（data-model §3.2～§3.5） ---------------- */

export type VNode =
  | { kind: 'ic'; name: string; km: number; sub: `${string}K`; fixed: boolean; t: T }
  | { kind: 'end'; name: string; km: number; sub: string; t: T }
  | { kind: 'me'; name: '目前位置'; km: number; sub: string; t: T }

export interface VItem {
  event: ZoneEvent
  dir: Direction
  side: Side
  level: Level
  /**
   * 版面層別（色段橫向位置與 slot 分組用）：同 level，但 level 為 null 且與同側高架項里程重疊
   * （或與這類 null 項相連重疊）者為 'surface'——畫在左半，避免被高架右半蓋住而點不到（FR-018、FR-021）。
   * 層別字、aria、排序仍依 level。
   */
  laneLevel: Level
  /** 全部 pieces 的最小／最大 t */
  ta: T
  tb: T
  /** 各段（截斷後） */
  pieces: { ta: T; tb: T }[]
  /** 卡片所在區間列索引 j（節點 j 與 j+1 之間） */
  row: number
  slot: number
  slots: number
  fresh: boolean
}

export interface LanePiece {
  item: VItem
  /** 本列內比例（0–1） */
  top: number
  height: number
  dot: boolean
  label: '平' | '高' | null
}

export interface LanePaint {
  /** 平面／高架子車道在本列的比例範圍（依 hw.elevatedRanges 逐段取交集） */
  split: { from: number; to: number }[]
  pieces: LanePiece[]
}

export interface NodeRow {
  kind: 'node'
  node: VNode
  anchor: `n-${string}`
  /** 前方模式 me 節點的車輛標記側 */
  car: Side | null
  /** 節點列車道：跨越此節點的色段畫滿高 */
  lanes: Record<Side, LanePaint | null>
}

export interface FoldRow {
  kind: 'fold'
  count: number
  loKm: number
  hiKm: number
  names: string[]
  anchor: `f-${string}`
}

export interface IntervalRow {
  kind: 'interval'
  t0: T
  t1: T
  /** 鄰接摺疊列 */
  dashed: boolean
  overlapLabel: string | null
  /** null＝該側無車道（單向另一側留空，FR-015） */
  lanes: Record<Side, LanePaint | null>
  cards: Record<Side, VItem[]>
}

export type VRow = NodeRow | FoldRow | IntervalRow

export interface DirCell {
  side: Side
  dir: Direction
  /** 「南向 ↓」 */
  label: string
  sub: string | null
}

export interface VerticalView {
  mode: 'l' | 'r' | 'd'
  /** 依 L、R 順序 */
  dirCells: DirCell[]
  /** 五類全取消（FR-031） */
  noneSelected: boolean
  rows: VRow[]
}

/** 「⋯ 6 個交流道（49.3–91.2K）」 */
export function foldText(f: Pick<FoldRow, 'count' | 'loKm' | 'hiKm'>): string {
  return `⋯ ${f.count} 個交流道（${num1(f.loKm)}–${num1(f.hiKm)}K）`
}

/** 「平面／高架重疊（11.7–69.3K）」 */
function overlapText(fromKm: number, toKm: number): string {
  const a = round1(Math.min(fromKm, toKm)).toFixed(1)
  const b = round1(Math.max(fromKm, toKm)).toFixed(1)
  return `平面／高架重疊（${a}–${b}K）`
}

/* ---------------- 節點（§3.2） ---------------- */

function axisRange(axis: VerticalAxis): [number, number] {
  if (axis.kind === 'ahead') return [Math.min(axis.meKm, axis.endKm), Math.max(axis.meKm, axis.endKm)]
  return [axis.lo, axis.hi]
}

/** 軸上節點，依 t 升冪（由上到下）。 */
export function verticalNodes(hw: Highway, axis: VerticalAxis): VNode[] {
  const [lo, hi] = axisRange(axis)
  const L = tenths(lo)
  const H = tenths(hi)
  const ic = (strict: boolean): VNode[] =>
    hw.interchanges
      .filter((x) => (strict ? tenths(x.km) > L && tenths(x.km) < H : tenths(x.km) >= L && tenths(x.km) <= H))
      .map((x) => ({
        kind: 'ic' as const,
        name: x.name,
        km: x.km,
        sub: `${num1(x.km)}K` as const,
        fixed: !strict && (tenths(x.km) === L || tenths(x.km) === H),
        t: tOf(hw.id, x.km),
      }))
  let nodes: VNode[]
  if (axis.kind === 'ic') nodes = ic(false)
  else if (axis.kind === 'km') {
    const end = (km: number): VNode => {
      const near = nearestInterchange(hw, km)
      return { kind: 'end', name: `${num1(km)}K`, km, sub: near ? `（近${near}）` : '', t: tOf(hw.id, km) }
    }
    nodes = [...ic(true), end(lo), end(hi)]
  } else {
    nodes = [
      ...ic(true),
      { kind: 'me', name: '目前位置', km: axis.meKm, sub: `約 ${round1(axis.meKm).toFixed(1)}K`, t: tOf(hw.id, axis.meKm) },
      { kind: 'end', name: `前方 ${axis.aheadKm} 公里`, km: axis.endKm, sub: `約 ${num1(axis.endKm)}K`, t: tOf(hw.id, axis.endKm) },
    ]
  }
  return nodes.sort((a, b) => a.t - b.t)
}

/* ---------------- 主函式 ---------------- */

const levelRank = (l: Level) => (l === 'elevated' ? 1 : 0)

function compareItems(a: VItem, b: VItem): number {
  return (
    a.ta - b.ta ||
    CATS.indexOf(a.event.category) - CATS.indexOf(b.event.category) ||
    levelRank(a.level) - levelRank(b.level) ||
    (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0)
  )
}

/** 同側同層互相重疊者並排（§3.3）；items 須已排序 */
function assignSlots(items: VItem[]): void {
  const groups = new Map<string, VItem[]>()
  for (const it of items) {
    const g = `${it.side}|${it.laneLevel ?? ''}`
    const list = groups.get(g)
    if (list) list.push(it)
    else groups.set(g, [it])
  }
  for (const list of groups.values()) {
    let cluster: VItem[] = []
    let ends: T[] = []
    let cend = -Infinity
    const close = () => {
      const k = cluster.reduce((m, x) => Math.max(m, x.slot + 1), 0)
      for (const x of cluster) x.slots = k
      cluster = []
      ends = []
    }
    for (const it of list) {
      if (it.ta > cend) close()
      let s = 0
      while (ends[s] !== undefined && it.ta <= ends[s]!) s++
      ends[s] = it.tb
      it.slot = s
      cluster.push(it)
      cend = Math.max(cend, it.tb)
    }
    close()
  }
}

// 含端點相接：與 assignSlots（ta <= ends[s]）同一慣例；單點色點落在高架端點時若不左移會與色段端部重疊
const touches = (a: VItem, b: VItem) => a.pieces.some((p) => b.pieces.some((q) => p.ta <= q.tb && q.ta <= p.tb))

/** 未分層項與同側高架項重疊時改佔左半（版面層別 surface）；與之相連重疊的未分層項一併左移（FR-018、FR-021） */
function assignLaneLevels(items: VItem[]): void {
  let moved = true
  while (moved) {
    moved = false
    for (const it of items) {
      if (it.laneLevel !== null) continue
      const hit = items.some(
        (o) => o !== it && o.side === it.side && (o.level === 'elevated' || (o.level === null && o.laneLevel === 'surface')) && touches(it, o),
      )
      if (hit) {
        it.laneLevel = 'surface'
        moved = true
      }
    }
  }
}

/** 第一個 node[j].t ≤ t < node[j+1].t 的 j；找不到為 n−2 */
function rowOf(nodes: readonly VNode[], t: T): number {
  for (let j = 0; j < nodes.length - 1; j++) if (nodes[j]!.t <= t && t < nodes[j + 1]!.t) return j
  return Math.max(0, nodes.length - 2)
}

/** elevatedRanges 的 t 範圍（上、下） */
function elevatedTs(hw: Highway): [T, T][] {
  return hw.elevatedRanges.map((r) => {
    const a = tOf(hw.id, r.fromKm)
    const b = tOf(hw.id, r.toKm)
    return [Math.min(a, b), Math.max(a, b)]
  })
}

/** 區間 [t0, t1] 與重疊段的比例交集；t0＝t1（節點列）時為點是否落在段內 */
function splitOf(ranges: readonly [T, T][], t0: T, t1: T): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  for (const [a, b] of ranges) {
    if (t1 === t0) {
      if (t0 >= a && t0 <= b) out.push({ from: 0, to: 1 })
      continue
    }
    const s = Math.max(t0, a)
    const e = Math.min(t1, b)
    if (e > s) out.push({ from: (s - t0) / (t1 - t0), to: (e - t0) / (t1 - t0) })
  }
  return out
}

function dirSub(input: VerticalInput, d: Direction, noneSelected: boolean): string | null {
  const empty = input.emptyByDir[d] ?? null
  const axis = input.axis
  if (axis.kind === 'ahead') {
    const head = `前方 ${axis.aheadKm} 公里內`
    if (noneSelected) return head
    if (empty === 'noEvents') return `${head}沒有狀況`
    if (empty === 'filtered') return `${head}，篩選的類別目前沒有狀況`
    return head
  }
  if (noneSelected) return null
  if (empty === 'noEvents') return ROUTE_EMPTY_TEXT.noEvents
  if (empty === 'filtered') return ROUTE_EMPTY_TEXT.filtered
  return null
}

/** 縱向示意檢視模型（FR-001、FR-014～FR-019、FR-023、FR-024、FR-031；G-1、G-5）。 */
export function verticalLayout(input: VerticalInput): VerticalView {
  const { hw, axis } = input
  const nodes = verticalNodes(hw, axis)
  const n = nodes.length
  const tA = n ? nodes[0]!.t : 0
  const tB = n ? nodes[n - 1]!.t : 0

  // 事件項目：各段換成 t 並截斷到軸範圍；整段在範圍外者去掉
  const items: VItem[] = []
  for (const x of input.items) {
    const pieces = x.parts
      .map((p) => {
        const a = tOf(hw.id, p.kmFrom)
        const b = tOf(hw.id, p.kmTo)
        return { ta: Math.max(Math.min(a, b), tA), tb: Math.min(Math.max(a, b), tB) }
      })
      .filter((p) => p.tb >= p.ta)
      .sort((p, q) => p.ta - q.ta || p.tb - q.tb)
    if (!pieces.length) continue
    const ta = pieces[0]!.ta
    const tb = pieces.reduce((m, p) => Math.max(m, p.tb), ta)
    items.push({
      event: x.event,
      dir: x.dir,
      side: sideOf(x.dir),
      level: x.event.level,
      laneLevel: x.event.level,
      ta,
      tb,
      pieces,
      row: rowOf(nodes, ta),
      slot: 0,
      slots: 1,
      fresh: input.fresh.has(x.event.id),
    })
  }
  items.sort(compareItems)
  assignLaneLevels(items)
  assignSlots(items)

  // 事件相鄰（逐段，§3.4）
  const adjacent = nodes.map(() => false)
  for (const it of items)
    for (const p of it.pieces) {
      let iu = 0
      let il = n - 1
      for (let i = 0; i < n; i++) if (nodes[i]!.t <= p.ta) iu = i
      for (let i = n - 1; i >= 0; i--) if (nodes[i]!.t >= p.tb) il = i
      for (let i = iu; i <= il; i++) adjacent[i] = true
    }
  const candidate = nodes.map((nd, i) => nd.kind === 'ic' && !nd.fixed && !adjacent[i] && !input.foldOpen.has(nd.name))
  /** 每個節點所屬摺疊群組的起點索引；-1＝不摺 */
  const group = nodes.map(() => -1)
  const foldAt = new Map<number, FoldRow>()
  for (let i = 0; i < n; ) {
    if (!candidate[i]) {
      i++
      continue
    }
    let j = i
    while (j + 1 < n && candidate[j + 1]) j++
    if (j - i + 1 >= FOLD_MIN) {
      const members = nodes.slice(i, j + 1)
      for (let q = i; q <= j; q++) group[q] = i
      const kms = members.map((m) => m.km)
      foldAt.set(i, {
        kind: 'fold',
        count: members.length,
        loKm: Math.min(...kms),
        hiKm: Math.max(...kms),
        names: members.map((m) => m.name),
        anchor: `f-${members[0]!.name}`,
      })
    }
    i = j + 1
  }

  const sides = new Set(input.lanes.map(sideOf))
  const narrow = input.narrowDual
  const label = (it: VItem): '平' | '高' | null =>
    narrow ? null : it.level === 'surface' ? '平' : it.level === 'elevated' ? '高' : null
  const ranges = elevatedTs(hw)

  const nodeLanes = (t: T): Record<Side, LanePaint | null> => {
    const paint = (side: Side): LanePaint | null => {
      if (!sides.has(side)) return null
      const pieces: LanePiece[] = []
      for (const it of items) {
        if (it.side !== side) continue
        if (it.pieces.some((p) => p.ta < t && t < p.tb)) pieces.push({ item: it, top: 0, height: 1, dot: false, label: label(it) })
      }
      return { split: splitOf(ranges, t, t), pieces }
    }
    return { L: paint('L'), R: paint('R') }
  }

  const intervalLanes = (r: number, t0: T, t1: T, dashed: boolean): Record<Side, LanePaint | null> => {
    const span = t1 - t0
    const paint = (side: Side): LanePaint | null => {
      if (!sides.has(side)) return null
      const pieces: LanePiece[] = []
      for (const it of items) {
        if (it.side !== side) continue
        for (const p of it.pieces) {
          if (p.ta === p.tb) {
            if (rowOf(nodes, p.ta) === r && span > 0) pieces.push({ item: it, top: (p.ta - t0) / span, height: 0, dot: true, label: label(it) })
            continue
          }
          const s = Math.max(p.ta, t0)
          const e = Math.min(p.tb, t1)
          if (e > s && span > 0) pieces.push({ item: it, top: (s - t0) / span, height: (e - s) / span, dot: false, label: label(it) })
        }
      }
      return { split: dashed || span <= 0 ? [] : splitOf(ranges, t0, t1), pieces }
    }
    return { L: paint('L'), R: paint('R') }
  }

  const carSide: Side | null = axis.kind === 'ahead' ? sideOf(axis.dir) : null
  const rows: VRow[] = []
  const intervalIdx: number[] = []
  for (let r = 0; r < n; r++) {
    const nd = nodes[r]!
    const g = group[r]!
    if (g >= 0) {
      if (g === r) rows.push(foldAt.get(r)!)
    } else {
      rows.push({ kind: 'node', node: nd, anchor: `n-${nd.name}`, car: nd.kind === 'me' ? carSide : null, lanes: nodeLanes(nd.t) })
    }
    if (r < n - 1) {
      const g1 = group[r + 1]!
      if (g >= 0 && g1 === g) continue
      const dashed = g >= 0 || g1 >= 0
      const t0 = nd.t
      const t1 = nodes[r + 1]!.t
      const here = items.filter((it) => it.row === r)
      intervalIdx.push(rows.length)
      rows.push({
        kind: 'interval',
        t0,
        t1,
        dashed,
        overlapLabel: null,
        lanes: intervalLanes(r, t0, t1, dashed),
        cards: { L: here.filter((it) => it.side === 'L'), R: here.filter((it) => it.side === 'R') },
      })
    }
  }

  // 重疊標籤：每段 elevatedRanges 各在其第一個相交的非虛線區間出一個（D-5）
  hw.elevatedRanges.forEach((range, k) => {
    const [a, b] = ranges[k]!
    const hits = intervalIdx
      .map((i) => rows[i] as IntervalRow)
      .filter((row) => !row.dashed && Math.min(row.t1, b) > Math.max(row.t0, a))
    const target = hits.find((row) => row.overlapLabel === null) ?? hits[0]
    if (!target) return
    const text = overlapText(range.fromKm, range.toKm)
    target.overlapLabel = target.overlapLabel === null ? text : `${target.overlapLabel}、${text}`
  })

  const noneSelected = input.lanes.some((d) => input.emptyByDir[d] === 'noneSelected')
  const dirCells: DirCell[] = [...input.lanes]
    .sort((a, b) => (sideOf(a) === 'L' ? 0 : 1) - (sideOf(b) === 'L' ? 0 : 1))
    .map((d) => ({ side: sideOf(d), dir: d, label: `${directionLabel(d)} ${arrowOf(d)}`, sub: dirSub(input, d, noneSelected) }))

  const mode: VerticalView['mode'] = sides.has('L') && sides.has('R') ? 'd' : sides.has('L') ? 'l' : 'r'
  return { mode, dirCells, noneSelected, rows }
}
