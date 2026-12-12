/**
 * 結果頁更新週期（S3／S4 共用；data-model §3.3「計時擁有者」）——**60 s 計時的唯一擁有者**。
 * - 初次載入成功後每 60 s 自動更新；每次更新完成（含手動、含失敗）後重新起算（FR-012）。
 * - loading／error／updating 時觸發一律忽略、不計嘗試（由 resultStore／狀態機判定，FR-013）；
 *   error 不排程自動更新、只能 retry（FR-014）。
 * - 離開結果頁（元件 unmount／effect scope dispose）或 stop() 清除計時（FR-059）。
 * - beforeFetch 掛點：S4 注入重新定位，自動與手動都先執行（FR-033、research R-8 #2）。
 * - onUpdated 回報觸發來源 auto／manual 與新事件，供 US6 自動播報判斷（FR-048）。
 */
import { getCurrentScope, onScopeDispose } from 'vue'
import { services } from '@/services/registry'
import type { ClockPort, TimerHandle } from '@/services/ports'
import type { HighwayId } from '@/domain/types'
import type { ResultEffect, TriggerSource } from '@/domain/resultMachine'
import { useResultStore, type FetchOutcome, type ResultStore } from '@/stores/result'

export const UPDATE_INTERVAL_MS = 60_000

export interface UpdateResult {
  source: TriggerSource
  ok: boolean
  newEventIds: string[]
}

export interface UpdateCycleOptions {
  /** 要取的國道（null 時不載入） */
  highway: () => HighwayId | null
  /** 更新觸發被接受後、取數前執行（S4 重新定位）；失敗不阻擋取數 */
  beforeFetch?: (source: TriggerSource) => unknown
  /** 每次自動／手動更新完成時呼叫 */
  onUpdated?: (r: UpdateResult) => void
  intervalMs?: number
  store?: ResultStore
  clock?: ClockPort
}

export function useUpdateCycle(opts: UpdateCycleOptions) {
  const store = opts.store ?? useResultStore()
  const interval = opts.intervalMs ?? UPDATE_INTERVAL_MS
  const clock = (): ClockPort => opts.clock ?? services().clock
  let timer: TimerHandle | null = null
  let timerClock: ClockPort | null = null
  let active = false

  function clearTimer(): void {
    if (timer !== null && timerClock) timerClock.clearTimeout(timer)
    timer = null
    timerClock = null
  }

  function schedule(): void {
    clearTimer()
    if (!active) return
    const c = clock()
    timerClock = c
    timer = c.setTimeout(() => {
      timer = null
      timerClock = null
      void refresh('auto')
    }, interval)
  }

  function apply(effects: ResultEffect[]): void {
    if (!active) return
    for (const e of effects) {
      if (e.type === 'restartTimer') schedule()
      else if (e.type === 'clearTimer') clearTimer()
    }
  }

  function finish(o: FetchOutcome | null): void {
    if (!o) return
    apply(o.effects)
  }

  /** 進入結果頁／重新查詢：載入並開始週期。 */
  async function start(): Promise<void> {
    const hw = opts.highway()
    if (!hw) return
    active = true
    clearTimer()
    finish(await store.load(hw))
  }

  /** 錯誤狀態「重試」。 */
  async function retry(): Promise<void> {
    active = true
    finish(await store.retry())
  }

  /** 手動「重新整理」（或計時到期的自動更新）。被忽略時回 false。 */
  async function refresh(source: TriggerSource = 'manual'): Promise<boolean> {
    if (!active) return false
    const o = await store.trigger(source, {
      onAccepted: clearTimer,
      beforeFetch: opts.beforeFetch ? () => opts.beforeFetch?.(source) : undefined,
    })
    if (!o) return false
    finish(o)
    if (active) opts.onUpdated?.({ source, ok: o.ok, newEventIds: o.newEventIds })
    return true
  }

  /** 離開結果頁：清除計時、之後的完成不再排程。 */
  function stop(): void {
    active = false
    clearTimer()
  }

  if (getCurrentScope()) onScopeDispose(stop)

  return { start, retry, refresh, stop, isActive: () => active }
}

export type UpdateCycle = ReturnType<typeof useUpdateCycle>
