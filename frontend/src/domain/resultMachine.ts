/**
 * 結果資料狀態機（data-model §3.3；路段與前方共用）。純函式：只做狀態轉換、回傳效果，
 * **不持有任何計時器**——60 s 計時、手動重新整理、離開結果頁清除計時由 composables/useUpdateCycle.ts 負責。
 * FR-012～FR-015、FR-042、FR-055。
 */
import { diffNewEventIds } from './eventDiff'
import { ageMin } from './format'
import type { Snapshot } from './types'

export type ResultState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; data: Snapshot; updating: boolean; failedSince: Date | null }

export type ReadyState = Extract<ResultState, { kind: 'ready' }>

export type TriggerSource = 'auto' | 'manual'

export type ResultEvent =
  /** 查詢（進入結果頁、重新查詢） */
  | { type: 'load' }
  /** 錯誤狀態按「重試」（FR-014） */
  | { type: 'retry' }
  /** 自動或手動更新觸發 */
  | { type: 'trigger'; source: TriggerSource }
  /**
   * 取數成功。後端回 200 但 staleFromCache=true（本次 TDX 取數失敗、沿用舊快取）時帶 staleAt＝收到的時間：
   * 視同更新失敗（FR-015：沿用上次資料、資料時間不前進、標示更新失敗）；初次載入則顯示快取資料並標示。
   */
  | { type: 'succeeded'; data: Snapshot; staleAt?: Date | null }
  /** 取數失敗（429、503、網路，FR-055） */
  | { type: 'failed'; at: Date }

export type ResultEffect =
  | { type: 'fetch'; reason: 'load' | 'retry' | 'update'; source?: TriggerSource }
  /** 由 useUpdateCycle 重新起算 60 s */
  | { type: 'restartTimer' }
  /** 由 useUpdateCycle 清除計時（錯誤狀態不自動更新） */
  | { type: 'clearTimer' }

export interface Transition {
  state: ResultState
  effects: ResultEffect[]
  /** 是否算一次更新嘗試（被忽略的觸發不算，FR-013） */
  attempted: boolean
  /** 更新成功時新出現的事件 id（FR-017） */
  newEventIds: string[]
}

export const INITIAL_RESULT_STATE: ResultState = { kind: 'loading' }

/** 資料過舊門檻：now − dataTime > 10 分鐘（FR-011）。 */
export const STALE_AFTER_MS = 10 * 60_000

const none = (state: ResultState): Transition => ({ state, effects: [], attempted: false, newEventIds: [] })

export function transition(state: ResultState, event: ResultEvent): Transition {
  switch (event.type) {
    case 'load':
      return { state: { kind: 'loading' }, effects: [{ type: 'clearTimer' }, { type: 'fetch', reason: 'load' }], attempted: true, newEventIds: [] }

    case 'retry':
      if (state.kind !== 'error') return none(state)
      return { state: { kind: 'loading' }, effects: [{ type: 'fetch', reason: 'retry' }], attempted: true, newEventIds: [] }

    case 'trigger':
      if (state.kind !== 'ready' || state.updating) return none(state)
      return {
        state: { ...state, updating: true },
        effects: [{ type: 'fetch', reason: 'update', source: event.source }],
        attempted: true,
        newEventIds: [],
      }

    case 'succeeded':
      if (state.kind === 'loading') {
        return {
          state: { kind: 'ready', data: event.data, updating: false, failedSince: event.staleAt ?? null },
          effects: [{ type: 'restartTimer' }],
          attempted: false,
          newEventIds: [],
        }
      }
      if (state.kind === 'ready' && state.updating && event.staleAt) {
        return {
          state: { ...state, updating: false, failedSince: state.failedSince ?? event.staleAt },
          effects: [{ type: 'restartTimer' }],
          attempted: false,
          newEventIds: [],
        }
      }
      if (state.kind === 'ready' && state.updating) {
        return {
          state: { kind: 'ready', data: event.data, updating: false, failedSince: null },
          effects: [{ type: 'restartTimer' }],
          attempted: false,
          newEventIds: diffNewEventIds(state.data, event.data),
        }
      }
      return none(state)

    case 'failed':
      if (state.kind === 'loading') {
        return { state: { kind: 'error' }, effects: [{ type: 'clearTimer' }], attempted: false, newEventIds: [] }
      }
      if (state.kind === 'ready' && state.updating) {
        return {
          state: { ...state, updating: false, failedSince: state.failedSince ?? event.at },
          effects: [{ type: 'restartTimer' }],
          attempted: false,
          newEventIds: [],
        }
      }
      return none(state)
  }
}

/* ---------------- 衍生值（依 Clock） ---------------- */

/** 「更新失敗，顯示 n 分鐘前的資料」的 n；無失敗為 null。 */
export function failBanner(state: ResultState, now: Date): number | null {
  if (state.kind !== 'ready' || !state.failedSince) return null
  return ageMin(now, state.data.dataTime)
}

/** 資料可能過舊（只依資料時間，FR-011）。 */
export function isStale(state: ResultState, now: Date): boolean {
  if (state.kind !== 'ready') return false
  return now.getTime() - state.data.dataTime.getTime() > STALE_AFTER_MS
}

export interface BannerInfo {
  tone: 'fail' | 'warn'
  minutes: number
}

export type ResultDisplay =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; updating: boolean; ageMin: number; stale: boolean; banners: BannerInfo[]; data: Snapshot }

/**
 * 顯示優先序（FR-042）：錯誤 > 更新失敗／過舊（疊加標示，fail 在上）> 有／無事件。
 * 載入中顯示骨架；更新中保留現有畫面。
 */
export function resultDisplay(state: ResultState, now: Date): ResultDisplay {
  if (state.kind !== 'ready') return { kind: state.kind }
  const age = ageMin(now, state.data.dataTime)
  const stale = isStale(state, now)
  const banners: BannerInfo[] = []
  if (state.failedSince) banners.push({ tone: 'fail', minutes: age })
  if (stale) banners.push({ tone: 'warn', minutes: age })
  return { kind: 'ready', updating: state.updating, ageMin: age, stale, banners, data: state.data }
}
