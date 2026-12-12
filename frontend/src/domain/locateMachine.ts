/**
 * 定位狀態機（data-model §3.4；FR-030、FR-034～FR-038、FR-057～FR-059、FR-062；research R-7、R-8）。
 * 純函式：狀態型別、常數、取位結果判讀與轉換。取位、計時、折線載入等副作用由 stores/locate.ts 執行。
 */
import { ageMin } from './format'
import { directionFromDisplacement, directionFromHeading } from './direction'
import { isOverlap, locate, locateOnFreeway, nearestInterchangeName } from './geometry'
import type { Position } from './ahead'
import type { Direction, Highway, HighwayId, Polyline } from './types'

export type { Position } from './ahead'

/* ---------------- 常數（research R-7；程式常數，非環境設定） ---------------- */

/** 單次取位逾時（ms，FR-037） */
export const FIX_TIMEOUT_MS = 10_000
/** 兩次取位間隔（ms，FR-030：5–10 s） */
export const FIX_INTERVAL_MS = 6_000
/** 精度門檻（m）：accuracy > 150 視為位置暫時無法取得 */
export const ACCURACY_LIMIT_M = 150
export { MIN_DISPLACEMENT_KM } from './direction'
export { OFF_ROAD_M } from './geometry'
/** 初次定位判不出方向時，第一次之後最多再取幾次（自動再取一次仍不足 → pickDirection，FR-034） */
export const DIRECTION_RETRIES = 2

/* ---------------- 狀態 ---------------- */

export type LocateState =
  | { kind: 'idle' }
  | { kind: 'geometryError' }
  | { kind: 'acquiring'; step: 'position' | 'direction' }
  | { kind: 'denied' }
  | { kind: 'unsupported' }
  | { kind: 'unavailable' }
  | { kind: 'offRoad' }
  | { kind: 'pickDirection'; highway: HighwayId; km: number }
  | LocatedState

export interface LocatedState {
  kind: 'located'
  pos: Position
  /** 上次成功（有效、在國道上）定位的時間 */
  lastFixAt: Date
  /** 結果頁重新定位失敗起點；null＝無定位失敗標示 */
  locFailedSince: Date | null
  /** 有效定位連續離道次數（FR-038(b)） */
  offRoadStreak: 0 | 1
}

export const IDLE: LocateState = { kind: 'idle' }

/** 可按「開始定位／重新定位」的狀態（data-model §3.4）。 */
export function canStart(s: LocateState): boolean {
  return s.kind === 'idle' || s.kind === 'denied' || s.kind === 'unavailable' || s.kind === 'offRoad'
}

/* ---------------- 位置 ---------------- */

/** 由國道、方向、里程組出 Position（最近交流道、重疊段）。 */
export function makePosition(hw: Highway, direction: Direction, km: number): Position {
  return {
    highway: hw.id,
    direction,
    km,
    nearName: nearestInterchangeName(hw.interchanges, km),
    overlap: isOverlap(hw.id, km, hw.elevatedRanges),
  }
}

/* ---------------- 取位結果判讀 ---------------- */

/** 一次取位（與 services/ports 的 GeoFix 同形；domain 不依賴 services）。 */
export interface GeoFix {
  lat: number
  lon: number
  accuracy: number
  heading: number | null
  speed: number | null
}

export type GeoErrorCode = 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED'

/** 方位角可用：heading 非 null／NaN 且 speed 非 null 且 > 0（research R-7）。 */
export function hasUsableHeading(fix: GeoFix): boolean {
  return fix.heading !== null && !Number.isNaN(fix.heading) && fix.speed !== null && fix.speed > 0
}

/** 一次取位的原始結果（store 以 GeolocationPort＋逾時取得）。 */
export type FixResult = { kind: 'fix'; fix: GeoFix } | { kind: 'error'; code: GeoErrorCode }

export interface OnRoadFix {
  kind: 'onRoad'
  fix: GeoFix
  highway: HighwayId
  km: number
  /** 該處折線的里程遞增方向方位角 */
  bearing: number
}

/**
 * 取位判讀：
 * - denied：PERMISSION_DENIED；unsupported：不支援
 * - invalid：逾時、取不到、accuracy > 150 m（暫時性失敗）
 * - offRoad：有效定位但距主線 > 150 m
 * - onRoad：有效且在國道上
 */
export type FixAssessment = { kind: 'denied' } | { kind: 'unsupported' } | { kind: 'invalid' } | { kind: 'offRoad' } | OnRoadFix

export function assessFix(r: FixResult, lines: readonly Polyline[]): FixAssessment {
  if (r.kind === 'error') {
    if (r.code === 'PERMISSION_DENIED') return { kind: 'denied' }
    if (r.code === 'UNSUPPORTED') return { kind: 'unsupported' }
    return { kind: 'invalid' }
  }
  const fix = r.fix
  if (!(fix.accuracy <= ACCURACY_LIMIT_M)) return { kind: 'invalid' }
  const m = locateOnFreeway(lines, fix.lat, fix.lon)
  if (!m) return { kind: 'offRoad' }
  return { kind: 'onRoad', fix, highway: m.highway, km: m.km, bearing: m.bearing }
}

export interface LatLon {
  lat: number
  lon: number
}

/**
 * 判定方向：有可用方位角且方位差 ≤ 60°／≥ 120° → 依方位角；否則以與 prev（上一個有效定位）
 * 在同國道上的投影里程差（≥ 0.1 km）判定；都判不出 → null。
 */
export function judgeDirection(here: OnRoadFix, prev: LatLon | null, lines: readonly Polyline[]): Direction | null {
  if (hasUsableHeading(here.fix) && here.fix.heading !== null) {
    const d = directionFromHeading(here.highway, here.fix.heading, here.bearing)
    if (d) return d
  }
  if (!prev) return null
  const p = locate(lines, prev.lat, prev.lon, here.highway)[0]
  if (!p) return null
  return directionFromDisplacement(here.highway, p.km, here.km)
}

/* ---------------- 初次定位流程（FR-030、FR-034、FR-037） ---------------- */

/**
 * 初次定位的一步：
 * - state：轉入例外（denied／unsupported／unavailable／offRoad）或 pickDirection
 * - located：判定完成（由呼叫端以 makePosition 組位置）
 * - again：判不出方向，6 s 後再取一次（acquiring(direction)）
 */
export type AcquireStep =
  | { type: 'state'; state: LocateState }
  | { type: 'located'; highway: HighwayId; km: number; direction: Direction; fix: GeoFix }
  | { type: 'again'; highway: HighwayId; km: number; fix: GeoFix }

/**
 * @param attempt 第幾次取位（0＝第一次）
 * @param anchor 第一次有效定位（判位移用）；第一次取位時為 null
 */
export function acquireStep(a: FixAssessment, attempt: number, anchor: LatLon | null, lines: readonly Polyline[]): AcquireStep {
  switch (a.kind) {
    case 'denied':
      return { type: 'state', state: { kind: 'denied' } }
    case 'unsupported':
      return { type: 'state', state: { kind: 'unsupported' } }
    case 'invalid':
      return { type: 'state', state: { kind: 'unavailable' } }
    case 'offRoad':
      return { type: 'state', state: { kind: 'offRoad' } }
  }
  const direction = judgeDirection(a, anchor, lines)
  if (direction) return { type: 'located', highway: a.highway, km: a.km, direction, fix: a.fix }
  if (attempt >= DIRECTION_RETRIES) return { type: 'state', state: { kind: 'pickDirection', highway: a.highway, km: a.km } }
  return { type: 'again', highway: a.highway, km: a.km, fix: a.fix }
}

/** 進入前方結果頁的 located 狀態。 */
export function locatedState(pos: Position, at: Date): LocatedState {
  return { kind: 'located', pos, lastFixAt: at, locFailedSince: null, offRoadStreak: 0 }
}

/* ---------------- 結果頁重新定位（FR-033、FR-038、FR-057；R-8） ---------------- */

/** 離開結果頁時：停止自動更新、重新定位與播報（FR-057、FR-059、R-8 #3）。 */
export type LocateEffect = { type: 'stopCycle' }

export interface RelocateTransition {
  state: LocateState
  effects: LocateEffect[]
}

export interface RelocateContext {
  now: Date
  /** 跨國道時判出的方向（judgeDirection，以上一個有效定位為 prev）；同國道時不使用 */
  judged: Direction | null
  highwayOf: (id: HighwayId) => Highway | undefined
}

const STOP: LocateEffect[] = [{ type: 'stopCycle' }]

export function relocateTransition(s: LocatedState, a: FixAssessment, ctx: RelocateContext): RelocateTransition {
  switch (a.kind) {
    case 'denied':
      return { state: { kind: 'denied' }, effects: STOP }
    case 'unsupported':
    case 'invalid':
      // 暫時性失敗：沿用上次位置，加定位失敗標示；不改離道計數（R-8 #1）
      return { state: { ...s, locFailedSince: s.locFailedSince ?? s.lastFixAt }, effects: [] }
    case 'offRoad':
      if (s.offRoadStreak === 0) return { state: { ...s, offRoadStreak: 1, locFailedSince: s.locFailedSince ?? s.lastFixAt }, effects: [] }
      return { state: { kind: 'offRoad' }, effects: STOP }
  }
  const hw = ctx.highwayOf(a.highway)
  const sameHighway = a.highway === s.pos.highway
  const direction = sameHighway ? s.pos.direction : ctx.judged
  if (!direction) return { state: { kind: 'pickDirection', highway: a.highway, km: a.km }, effects: STOP }
  const pos: Position = hw ? makePosition(hw, direction, a.km) : { highway: a.highway, direction, km: a.km, nearName: '', overlap: false }
  return { state: locatedState(pos, ctx.now), effects: [] }
}

/** 選方向 → located（FR-034、FR-057）。 */
export function pickTransition(s: Extract<LocateState, { kind: 'pickDirection' }>, d: Direction, hw: Highway | undefined, lastFixAt: Date): LocatedState {
  const pos: Position = hw ? makePosition(hw, d, s.km) : { highway: s.highway, direction: d, km: s.km, nearName: '', overlap: false }
  return locatedState(pos, lastFixAt)
}

/* ---------------- 衍生值 ---------------- */

/** 「定位失敗，顯示 n 分鐘前的位置」的 n（FR-058）：自上次成功定位起算；無標示時 null。 */
export function locFailMinutes(s: LocateState, now: Date): number | null {
  if (s.kind !== 'located' || !s.locFailedSince) return null
  return ageMin(now, s.lastFixAt)
}

/** 已判定出的國道（「改用路段查詢」預先帶入，FR-035）。 */
export function determinedHighway(s: LocateState): HighwayId | null {
  if (s.kind === 'located') return s.pos.highway
  if (s.kind === 'pickDirection') return s.highway
  return null
}
