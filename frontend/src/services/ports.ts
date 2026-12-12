/**
 * 外部依賴 port（research R-6）：API、定位、語音、storage、時鐘。
 * stores／composables 只依賴這些介面；瀏覽器實作在 adapters/，測試替身在 fakes/（非 production）與 tests/fakes/。
 */
import type { GeometryResponse, HighwayId, HighwaysResponse, StatusResponse } from '@/domain/types'

/* ---------------- API ---------------- */

export type FetchFailureKind = 'http' | 'network' | 'parse'

/**
 * 取數失敗（FR-055）：非 2xx（含 429、503）、網路錯誤、回應無法解析一律轉為此錯誤，
 * 呼叫端不區分原因（從未取得 → 錯誤狀態；已有資料 → 更新失敗）。
 */
export class FetchFailed extends Error {
  readonly kind: FetchFailureKind
  readonly status: number | null
  constructor(kind: FetchFailureKind, status: number | null = null, message?: string) {
    super(message ?? `fetch failed (${kind}${status === null ? '' : ` ${status}`})`)
    this.name = 'FetchFailed'
    this.kind = kind
    this.status = status
  }
}

export interface ApiPort {
  getHighways(): Promise<HighwaysResponse>
  getStatus(highway: HighwayId): Promise<StatusResponse>
  getGeometry(): Promise<GeometryResponse>
}

/* ---------------- 定位 ---------------- */

export interface GeoFix {
  lat: number
  lon: number
  /** 水平精度（公尺） */
  accuracy: number
  /** 方位角（度）；null／NaN 表示無 */
  heading: number | null
  /** 速度（m/s）；null 表示無 */
  speed: number | null
  /** 取得時間（epoch ms） */
  timestamp: number
}

/** 定位錯誤碼（W3C GeolocationPositionError 1/2/3＋不支援）。 */
export type GeoErrorCode = 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED'

export class GeoError extends Error {
  readonly code: GeoErrorCode
  constructor(code: GeoErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'GeoError'
    this.code = code
  }
}

export interface GeolocationPort {
  isSupported(): boolean
  /** 單次取位；失敗以 GeoError reject。signal abort 時 reject（呼叫端應忽略結果）。 */
  getCurrentPosition(signal?: AbortSignal): Promise<GeoFix>
}

/** 方位角可用條件：heading 非 null／NaN 且 speed 非 null 且 > 0（research R-7）。 */
export function hasUsableHeading(fix: GeoFix): boolean {
  return fix.heading !== null && !Number.isNaN(fix.heading) && fix.speed !== null && fix.speed > 0
}

/* ---------------- 語音 ---------------- */

export interface SpeechPort {
  isSupported(): boolean
  /** 唸出文字；結束（含被取消或錯誤）時呼叫 onEnd。 */
  speak(text: string, onEnd?: () => void): void
  cancel(): void
}

/* ---------------- storage ---------------- */

/** localStorage 子集。不可用時 getItem／setItem 會丟錯（SecurityError、QuotaExceededError）。 */
export interface StoragePort {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/* ---------------- 時鐘 ---------------- */

export type TimerHandle = number

export interface ClockPort {
  now(): Date
  setTimeout(fn: () => void, ms: number): TimerHandle
  clearTimeout(handle: TimerHandle): void
}
