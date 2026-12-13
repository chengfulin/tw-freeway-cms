/**
 * 前方路況檢視模型（data-model §3.8 `aheadView`、`ahead distance`）。純函式，無執行期依賴。
 * - 距離移植 `cmd_ahead.ahead_dist`：0＝位於此段內（含端點），負＝已通過；近／遠端先四捨五入到 0.1 km（Prototype r1）。
 * - 主範圍：涵蓋目前位置或前方 N km 內（FR-031、FR-032）；依類別顯示順序 CATS、再由近到遠。
 * - 更前方：查詢距離外、前方 20 km 內，**先套篩選**再取最近一件（FR-031、FR-043）。
 * - 其他看板訊息：前方 0–N km、無所屬事件者（FR-031）。
 * - 已通過：身後 0–3 km（不含目前位置）的看板訊息，含事件來源原文；API 只出五類，宣導與旅行時間不列（D-6）。
 * - 國 1 平面／高架兩層事件都列（FR-003）；API direction＝null 的事件與訊息兩向都列。
 * - 前方模式的顯示字串（位置、距離、看板位置）放在此檔，不改共用 format.ts。
 */
import { CATS } from './categoryMeta'
import { directionLabel, formatKmFixed, levelLabel, num1, round1, segmentsOf } from './format'
import { isOverlap } from './geometry'
import { isIncreasing } from './direction'
import { countByCategory, emptyKind, filterByCategory, nearestBeyond, type ZoneEmpty } from './filter'
import type { StripSegmentModel, StripTick, ZoneEvent } from './route'
import type { AheadSummaryInput, SummaryEvent } from './summary'
import type { ApiEvent, BoardMessage, Category, Direction, Highway, HighwayId, Snapshot } from './types'

/** 更前方的搜尋範圍（km）。 */
export const AHEAD_LOOKAHEAD_KM = 20
/** 已通過的範圍（km）。 */
export const PASSED_KM = 3

/** 目前位置（data-model §3.4 Position）。 */
export interface Position {
  highway: HighwayId
  direction: Direction
  km: number
  /** 最近交流道（無則空字串） */
  nearName: string
  /** 平面／高架重疊段（FR-060） */
  overlap: boolean
}

/** 事件相對目前位置的前方距離（km，0.1 精度）：位於此段內（含端點）為 0、已通過為負。sign：里程遞增方向 1，否則 −1。 */
export function aheadDist(kmFrom: number, kmTo: number, km: number, sign: 1 | -1): number {
  const a = round1((kmFrom - km) * sign)
  const b = round1((kmTo - km) * sign)
  const near = Math.min(a, b)
  const far = Math.max(a, b)
  return far < 0 ? far : Math.max(near, 0)
}

/** 位於其中的那一段（「你正位於…」只念這段，002 R-07）。 */
export interface InsideSegment {
  kmFrom: number
  kmTo: number
  nearFrom: string | null
  nearTo: string | null
}

/**
 * 多段事件的前方距離（002 R-07）：位於任一段內（含端點）為 0；否則為到前方最近一段的距離；
 * 全部段都已通過時為負（最近通過的那段）。單段事件同 aheadDist。
 */
export function eventAheadDist(e: ApiEvent, km: number, sign: 1 | -1): { distance: number; inside: InsideSegment | null } {
  let ahead = Infinity
  let passed = -Infinity
  const segs: readonly InsideSegment[] = e.segments?.length
    ? e.segments
    : [{ kmFrom: e.kmFrom, kmTo: e.kmTo, nearFrom: e.nearFrom, nearTo: e.nearTo }]
  for (const g of segs) {
    const d = aheadDist(g.kmFrom, g.kmTo, km, sign)
    if (d === 0) return { distance: 0, inside: { kmFrom: g.kmFrom, kmTo: g.kmTo, nearFrom: g.nearFrom, nearTo: g.nearTo } }
    if (d > 0) ahead = Math.min(ahead, d)
    else passed = Math.max(passed, d)
  }
  return { distance: ahead !== Infinity ? ahead : passed, inside: null }
}

export interface AheadEvent extends ZoneEvent {
  /** 前方距離（km，0.1 精度）；0＝位於此段內 */
  distance: number
  inside: boolean
  /** 位於其中的那一段（inside 時）；多段事件「你正位於…」只念這段 */
  insideSegment: InsideSegment | null
}

export interface AheadMessage {
  message: BoardMessage
  /** 前方 (+) 或身後 (+，已通過) 的距離（km，0.1 精度） */
  distance: number
}

export interface AheadView {
  highway: HighwayId
  shortLabel: string
  direction: Direction
  inc: boolean
  km: number
  aheadKm: number
  overlap: boolean
  /** 示意條左端（目前位置）與右端（前方 N km）里程 */
  startKm: number
  endKm: number
  ticks: StripTick[]
  /** 篩選後主範圍事件的色段 */
  segments: StripSegmentModel[]
  /** 主範圍全部事件（未篩選），CATS、再由近到遠 */
  events: AheadEvent[]
  /** 篩選後主範圍事件（事件卡） */
  visible: AheadEvent[]
  /** 更前方最近一件（已篩選）；無則 null（整區隱藏） */
  beyond: AheadEvent | null
  /** 其他看板訊息（前方 0–N km、無所屬事件），由近到遠 */
  messages: BoardMessage[]
  /** 已通過（身後 0–3 km），由近到遠 */
  passed: AheadMessage[]
  /** 各類別件數：只計主範圍（FR-043） */
  counts: Record<Category, number>
  empty: ZoneEmpty
}

const inDirection = (d: Direction | null, dir: Direction) => d === null || d === dir

/** 前方結果檢視模型（FR-031、FR-032、FR-043、FR-060）。 */
export function aheadView(snap: Snapshot, pos: Position, aheadKm: number, selected: ReadonlySet<Category>, hw: Highway): AheadView {
  const inc = isIncreasing(pos.highway, pos.direction)
  const sign: 1 | -1 = inc ? 1 : -1
  const km = pos.km
  const startKm = km
  const endKm = km + sign * aheadKm
  const frac = (x: number) => Math.min(1, Math.max(0, ((x - km) * sign) / aheadKm))

  const candidates = snap.events
    .filter((e) => e.highway === pos.highway && inDirection(e.direction, pos.direction))
    .map((e) => {
      const { distance, inside } = eventAheadDist(e, km, sign)
      const ev: AheadEvent = { ...e, zoneDirection: pos.direction, distance, inside: distance === 0, insideSegment: inside }
      return ev
    })
  const byOrder = (a: AheadEvent, b: AheadEvent) => CATS.indexOf(a.category) - CATS.indexOf(b.category) || a.distance - b.distance
  const events = candidates.filter((e) => e.distance >= 0 && e.distance <= aheadKm).sort(byOrder)
  const visible = filterByCategory(events, selected)
  const beyond = nearestBeyond(candidates, selected, aheadKm, AHEAD_LOOKAHEAD_KM)

  const msgs = snap.messages
    .filter((m) => inDirection(m.direction, pos.direction))
    .map((m) => ({ message: m, ahead: round1((m.km - km) * sign) }))
  const messages = msgs
    .filter((x) => x.message.eventId === null && x.ahead >= 0 && x.ahead <= aheadKm)
    .sort((a, b) => a.ahead - b.ahead)
    .map((x) => x.message)
  const passed = msgs
    .map((x) => ({ message: x.message, distance: round1(-x.ahead) }))
    .filter((x) => x.distance > 0 && x.distance <= PASSED_KM)
    .sort((a, b) => a.distance - b.distance)

  // 002 R-07：只畫各段（段間空白不畫）；只畫落在目前位置～前方 N km 內的段
  const segments = visible.flatMap((e) =>
    segmentsOf(e)
      .map((g, part) => ({ g, part, d: aheadDist(g.kmFrom, g.kmTo, km, sign) }))
      .filter((x) => x.d >= 0 && x.d <= aheadKm)
      .map(({ g, part }) => {
        const f1 = frac(g.kmFrom)
        const f2 = frac(g.kmTo)
        return { event: e, part, l: Math.min(f1, f2), r: Math.max(f1, f2) }
      }),
  )
  const ticks = hw.interchanges
    .map((x) => ({ name: x.name, km: x.km, f: ((x.km - km) * sign) / aheadKm }))
    .filter((t) => t.f > 0.001 && t.f <= 1.001)
    .map((t) => ({ ...t, f: Math.min(1, t.f) }))
    .sort((a, b) => a.f - b.f)

  const counts = countByCategory(events)
  const empty: ZoneEmpty = emptyKind(events, selected)

  return {
    highway: pos.highway,
    shortLabel: hw.shortLabel,
    direction: pos.direction,
    inc,
    km,
    aheadKm,
    overlap: isOverlap(pos.highway, km, hw.elevatedRanges),
    startKm,
    endKm,
    ticks,
    segments,
    events,
    visible,
    beyond,
    messages,
    passed,
    counts,
    empty,
  }
}

function toSummaryEvent(e: AheadEvent): SummaryEvent {
  const base: SummaryEvent = {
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
    distance: e.distance,
  }
  // 002 R-07：位於某段內時，「你正位於…」只念該段與該段的最近交流道
  return e.insideSegment ? { ...base, ...e.insideSegment, segments: undefined } : base
}

/** aheadView → 摘要組句輸入（summary.ts `composeSummary`；main 為主範圍全部、未篩選；beyond 已篩選）。 */
export function aheadSummaryInput(view: AheadView): AheadSummaryInput {
  return {
    mode: 'ahead',
    aheadKm: view.aheadKm,
    main: view.events.map(toSummaryEvent),
    beyond: view.beyond ? toSummaryEvent(view.beyond) : null,
  }
}

/* ---------------- 前方模式顯示字串（ui-contracts §S2、§S4） ---------------- */

/** 「國 3 南向 約 31.2K（安坑附近）」（FR-030）；無最近交流道時省略括號。 */
export function positionText(pos: Position, hw: Pick<Highway, 'shortLabel'>): string {
  const base = `${hw.shortLabel} ${directionLabel(pos.direction)} 約 ${formatKmFixed(pos.km)}`
  return pos.nearName ? `${base}（${pos.nearName}附近）` : base
}

/** 事件距離：「位於此段內」／「前方 0.8 公里」。 */
export function aheadDistanceText(distance: number): string {
  return distance <= 0 ? '位於此段內' : `前方 ${num1(distance)} 公里`
}

/** 已通過距離：「0.2 公里前」。 */
export function passedDistanceText(distance: number): string {
  return `${num1(distance)} 公里前`
}

/** 看板位置：「國 3 南向 31.0K」；高架看板「國 1 高架南向 28.0K」。 */
export function boardPositionText(shortLabel: string, m: Pick<BoardMessage, 'direction' | 'level' | 'km'>): string {
  const layer = m.level === 'elevated' ? levelLabel(m.level) : ''
  const dir = m.direction ? `${layer}${directionLabel(m.direction)}` : layer
  return [shortLabel, dir, formatKmFixed(m.km)].filter(Boolean).join(' ')
}

/** 示意條端點：「目前位置 31.2K」。 */
export function currentKmText(km: number): string {
  return `目前位置 ${formatKmFixed(km)}`
}

/** 示意條端點：「前方 1 公里 32.2K」。 */
export function aheadEndText(aheadKm: number, endKm: number): string {
  return `前方 ${aheadKm} 公里 ${num1(endKm)}K`
}

/** 主區小標：「前方 1 公里內」。 */
export function mainHeadingText(aheadKm: number): string {
  return `前方 ${aheadKm} 公里內`
}

/** 主區空狀態（FR-041、FR-044）；noneSelected 由呼叫端顯示「未選擇任何類別」＋「全選」。 */
export function aheadEmptyText(view: Pick<AheadView, 'aheadKm' | 'empty'>): string {
  if (view.empty === 'noEvents') return `前方 ${view.aheadKm} 公里內沒有狀況`
  if (view.empty === 'filtered') return `前方 ${view.aheadKm} 公里內，篩選的類別目前沒有狀況`
  if (view.empty === 'noneSelected') return '未選擇任何類別'
  return ''
}

/** 選方向畫面：「已定位在國 3 約 31.2K，但無法判定行進方向，請選擇：」（UIC §S2）。 */
export function pickDirectionText(hw: Pick<Highway, 'shortLabel'>, km: number): string {
  return `已定位在${hw.shortLabel} 約 ${formatKmFixed(km)}，但無法判定行進方向，請選擇：`
}

/** 定位失敗標示：「定位失敗，顯示 n 分鐘前的位置」（D-2、FR-058）。 */
export function locFailBannerText(n: number): string {
  return `定位失敗，顯示 ${n} 分鐘前的位置`
}
