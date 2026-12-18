/**
 * 路段查詢檢視模型（data-model §3.1、§3.8 `routeView`）。純函式，無執行期依賴。
 * - 方向由起迄里程先後推定（FR-020）：終點里程較大＝里程遞增方向（incDirection），否則反向。
 * - 範圍＝起迄里程 [lo, hi]（含端點）；事件與範圍重疊即列入；API direction＝null 的事件兩向都列（FR-021）。
 * - 事件排序：類別顯示順序 CATS（FR-010，非播報順序 PRI），同類依行進方向由近到遠。
 * - 國 1 平面／高架兩層事件皆列（FR-003）；其他看板訊息只列範圍內、無所屬事件者，依行進方向排列。
 * - 輸出可轉為 summary.ts 的 RouteSummaryInput（routeSummaryInput）；事件清單（events）保留類別序供播報（003 FR-032）。
 * - 縱向示意（003）：輸出 axis／lanes／items／emptyByDir 交 vertical.ts `verticalLayout`；卡片欄排序在 vertical.ts。
 */
import { CATS } from './categoryMeta'
import { countByCategory, emptyKind, filterByCategory, type ZoneEmpty } from './filter'
import type { RouteSpan, RouteSummaryInput, SummaryEvent } from './summary'
import { directionLabel, num1, round1, segmentsOf } from './format'
import type { ApiEvent, BoardMessage, Category, Direction, EventSegment, Highway, HighwayId, Snapshot } from './types'
import { HIGHWAY_IDS } from './types'
import type { Part, VerticalAxis, VerticalItem } from './vertical'

/* ---------------- 查詢條件（data-model §3.1） ---------------- */

export interface IcRouteQuery {
  mode: 'ic'
  highway: HighwayId
  from: string
  to: string
  both: boolean
}

export interface KmRouteQuery {
  mode: 'km'
  highway: HighwayId
  direction: Direction
  /** 一位小數 */
  a: number
  b: number
}

export type RouteQuery = IcRouteQuery | KmRouteQuery

export function interchangeKm(hw: Highway, name: string): number | null {
  const ic = hw.interchanges.find((x) => x.name === name)
  return ic ? ic.km : null
}

export function otherDirection(hw: Highway, d: Direction): Direction {
  return hw.directions[0] === d ? hw.directions[1] : hw.directions[0]
}

/** 起迄先後推定方向（FR-020）；起迄缺、相同或不在主資料時為 null。 */
export function inferDirection(hw: Highway, from: string, to: string): Direction | null {
  if (!from || !to || from === to) return null
  const a = interchangeKm(hw, from)
  const b = interchangeKm(hw, to)
  if (a === null || b === null || a === b) return null
  return b > a ? hw.incDirection : otherDirection(hw, hw.incDirection)
}

/** 查詢條件文案：「國 1 北向 頭份→新竹」「國 1 雙向 頭份↔新竹」「國 5 南向 15–30K」（FR-039、FR-050）。 */
export function routeLabel(hw: Highway, q: RouteQuery): string {
  if (q.mode === 'km') {
    const lo = Math.min(q.a, q.b)
    const hi = Math.max(q.a, q.b)
    return `${hw.shortLabel} ${directionLabel(q.direction)} ${num1(lo)}–${num1(hi)}K`
  }
  if (q.both) return `${hw.shortLabel} 雙向 ${q.from}↔${q.to}`
  const d = inferDirection(hw, q.from, q.to)
  return `${hw.shortLabel} ${d ? directionLabel(d) : ''} ${q.from}→${q.to}`
}

/** 交流道查詢在主資料下是否有效（起迄都在該國道、且不同，FR-022）。 */
export function isValidIcQuery(hw: Highway, q: IcRouteQuery): boolean {
  return q.highway === hw.id && inferDirection(hw, q.from, q.to) !== null
}

type ParamValue = string | null | undefined | (string | null)[]

function one(v: ParamValue): string {
  if (Array.isArray(v)) return v[0] ?? ''
  return v ?? ''
}

/** 里程查詢在主資料下是否有效（國道相符、方向屬該國道、a≠b、皆在 [minKm, maxKm]；FR-025～FR-029）。 */
export function isValidKmQuery(hw: Highway, q: KmRouteQuery): boolean {
  const inRange = (x: number) => Number.isFinite(x) && x >= hw.minKm && x <= hw.maxKm
  return q.highway === hw.id && hw.directions.includes(q.direction) && q.a !== q.b && inRange(q.a) && inRange(q.b)
}

/** 依 mode 分派的主資料檢核（結果頁進入時使用）。 */
export function isValidRouteQuery(hw: Highway, q: RouteQuery): boolean {
  return q.mode === 'km' ? isValidKmQuery(hw, q) : isValidIcQuery(hw, q)
}

const DIRECTIONS: readonly string[] = ['N', 'S', 'E', 'W']
/** URL 里程：非負、至多一位小數 */
const KM_PARAM = /^\d+(\.\d)?$/

/**
 * `/route` 查詢參數 → 查詢條件；格式不符回 null（不驗主資料）。
 * - 交流道：`hw=1&from=頭份&to=新竹[&both=1]`
 * - 里程：`hw=5&dir=S&a=30&b=15`（UIC §0；有 from／to 時以交流道為準）
 */
export function routeQueryFromParams(params: Record<string, ParamValue>): RouteQuery | null {
  const hw = one(params.hw)
  if (!(HIGHWAY_IDS as readonly string[]).includes(hw)) return null
  const from = one(params.from).trim()
  const to = one(params.to).trim()
  if (!from && !to && (params.a !== undefined || params.b !== undefined || params.dir !== undefined)) {
    const dir = one(params.dir)
    const a = one(params.a).trim()
    const b = one(params.b).trim()
    if (!DIRECTIONS.includes(dir) || !KM_PARAM.test(a) || !KM_PARAM.test(b)) return null
    const na = round1(Number(a))
    const nb = round1(Number(b))
    if (na === nb) return null
    return { mode: 'km', highway: hw as HighwayId, direction: dir as Direction, a: na, b: nb }
  }
  if (!from || !to || from === to) return null
  return { mode: 'ic', highway: hw as HighwayId, from, to, both: one(params.both) === '1' }
}

/** 查詢條件 → `/route` 查詢參數。 */
export function routeQueryToParams(q: RouteQuery): Record<string, string> {
  if (q.mode === 'km') return { hw: q.highway, dir: q.direction, a: num1(q.a), b: num1(q.b) }
  const p: Record<string, string> = { hw: q.highway, from: q.from, to: q.to }
  if (q.both) p.both = '1'
  return p
}

/* ---------------- 檢視模型（data-model §3.8） ---------------- */

/** 區內事件：API 事件＋所屬區方向（API direction 為 null 時由區方向填入摘要用）。 */
export interface ZoneEvent extends ApiEvent {
  zoneDirection: Direction
}

/** 空狀態種類定義在 filter.ts，此處再匯出以相容既有引用。 */
export type { ZoneEmpty } from './filter'

export interface RouteZone {
  direction: Direction
  /** 行進方向是否為里程遞增 */
  inc: boolean
  lo: number
  hi: number
  /** 行進方向的起點／終點里程 */
  startKm: number
  endKm: number
  span: RouteSpan
  /** 主範圍全部事件（未篩選），依 CATS、再依行進方向由近到遠 */
  events: ZoneEvent[]
  /** 篩選後事件（事件卡與色段） */
  visible: ZoneEvent[]
  /** 其他看板訊息（範圍內、無所屬事件），依行進方向 */
  messages: BoardMessage[]
  empty: ZoneEmpty
}

export interface RouteView {
  highway: HighwayId
  shortLabel: string
  label: string
  both: boolean
  /** 單向 1 區；雙向 2 區（依國道方向順序，北／東在前） */
  zones: RouteZone[]
  /** 各類別件數：只計主範圍，雙向兩向合計（FR-043） */
  counts: Record<Category, number>
  /* ---- 縱向示意輸入（003 data-model §3.1；交 verticalLayout） ---- */
  /** 軸：交流道或里程查詢的 [lo, hi]；查詢在主資料下無效（無區）時為 null */
  axis: Extract<VerticalAxis, { kind: 'ic' | 'km' }> | null
  /** 車道方向（單向 1、雙向 2；同 zones 順序） */
  lanes: Direction[]
  /** 篩選後各區事件與其在查詢範圍內的各段（002 R-07） */
  items: VerticalItem[]
  /** 各方向空狀態（方向小標列） */
  emptyByDir: Partial<Record<Direction, ZoneEmpty>>
}

interface ZoneSpec {
  direction: Direction
  lo: number
  hi: number
  span: RouteSpan
}

function zoneSpecs(hw: Highway, q: RouteQuery): ZoneSpec[] {
  if (q.mode === 'km') {
    const lo = Math.min(q.a, q.b)
    const hi = Math.max(q.a, q.b)
    return [{ direction: q.direction, lo, hi, span: { kind: 'km', lo, hi } }]
  }
  const a = interchangeKm(hw, q.from)
  const b = interchangeKm(hw, q.to)
  const d1 = inferDirection(hw, q.from, q.to)
  if (a === null || b === null || d1 === null) return []
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  if (!q.both) return [{ direction: d1, lo, hi, span: { kind: 'ic', from: q.from, to: q.to } }]
  return hw.directions.map((d) => {
    const forward = d === d1
    return { direction: d, lo, hi, span: { kind: 'ic', from: forward ? q.from : q.to, to: forward ? q.to : q.from } }
  })
}

const evLo = (e: ApiEvent) => Math.min(e.kmFrom, e.kmTo)
const evHi = (e: ApiEvent) => Math.max(e.kmFrom, e.kmTo)
/** 一段里程與查詢範圍相交（含端點；002 R-07 任一段相交即列入） */
const intersects = (seg: EventSegment, lo: number, hi: number) =>
  Math.min(seg.kmFrom, seg.kmTo) <= hi && Math.max(seg.kmFrom, seg.kmTo) >= lo

/**
 * 各段取捨（002 R-07）：每張卡只保留 shown 為真的各段，段間空白不列；一段都不剩的事件不列。
 * 輸出為縱向示意的事件項目（verticalLayout 再截斷到軸範圍）。路段／里程模式與前方模式共用。
 */
export function stripSegments(events: readonly ZoneEvent[], shown: (seg: EventSegment) => boolean): VerticalItem[] {
  return events.flatMap((event) => {
    const parts: Part[] = segmentsOf<EventSegment>(event)
      .filter(shown)
      .map((seg) => ({ kmFrom: seg.kmFrom, kmTo: seg.kmTo, nearFrom: seg.nearFrom, nearTo: seg.nearTo }))
    return parts.length ? [{ event, dir: event.zoneDirection, parts }] : []
  })
}

function inDirection(d: Direction | null, zoneDir: Direction): boolean {
  return d === null || d === zoneDir
}

function buildZone(hw: Highway, snap: Snapshot, spec: ZoneSpec, selected: ReadonlySet<Category>): RouteZone {
  const { direction, lo, hi } = spec
  const inc = direction === hw.incDirection
  const startKm = inc ? lo : hi
  const endKm = inc ? hi : lo
  /** 行進方向上，事件起點距範圍起點的距離（由近到遠） */
  const ord = (e: ApiEvent) => (inc ? evLo(e) - lo : hi - evHi(e))

  const events: ZoneEvent[] = snap.events
    .filter((e) => e.highway === hw.id && inDirection(e.direction, direction) && segmentsOf(e).some((seg) => intersects(seg, lo, hi)))
    .map((e) => ({ ...e, zoneDirection: direction }))
    .sort((a, b) => CATS.indexOf(a.category) - CATS.indexOf(b.category) || ord(a) - ord(b))

  const visible = filterByCategory(events, selected)
  const messages = snap.messages
    .filter((m) => m.eventId === null && inDirection(m.direction, direction) && m.km >= lo && m.km <= hi)
    .sort((a, b) => (inc ? a.km - b.km : b.km - a.km))

  const empty: ZoneEmpty = emptyKind(events, selected)

  return { direction, inc, lo, hi, startKm, endKm, span: spec.span, events, visible, messages, empty }
}

/** 路段結果檢視模型（FR-010、FR-020、FR-021、FR-039～FR-044）。 */
export function routeView(snap: Snapshot, q: RouteQuery, selected: ReadonlySet<Category>, hw: Highway): RouteView {
  const zones = zoneSpecs(hw, q).map((s) => buildZone(hw, snap, s, selected))
  const counts = countByCategory(...zones.map((z) => z.events))
  const z0 = zones[0]
  return {
    highway: hw.id,
    shortLabel: hw.shortLabel,
    label: routeLabel(hw, q),
    both: q.mode === 'ic' && q.both,
    zones,
    counts,
    axis: z0 ? { kind: q.mode, lo: z0.lo, hi: z0.hi } : null,
    lanes: zones.map((z) => z.direction),
    // 002 R-07：只列與查詢範圍相交的各段
    items: zones.flatMap((z) => stripSegments(z.visible, (seg) => intersects(seg, z.lo, z.hi))),
    emptyByDir: Object.fromEntries(zones.map((z) => [z.direction, z.empty])),
  }
}

function toSummaryEvent(e: ZoneEvent): SummaryEvent {
  return {
    id: e.id,
    category: e.category,
    direction: e.zoneDirection,
    level: e.level,
    kmFrom: e.kmFrom,
    kmTo: e.kmTo,
    nearFrom: e.nearFrom,
    nearTo: e.nearTo,
    segments: e.segments,
    summary: e.summary,
    sources: e.sources,
  }
}

/** routeView → 摘要組句輸入（summary.ts `composeSummary`；events 為主範圍全部、未篩選）。 */
export function routeSummaryInput(view: RouteView): RouteSummaryInput {
  return {
    mode: 'route',
    shortLabel: view.shortLabel,
    zones: view.zones.map((z) => ({ direction: z.direction, span: z.span, events: z.events.map(toSummaryEvent) })),
  }
}
