/**
 * 結果頁更新週期（S3／S4 共用；data-model §3.3「計時擁有者」）——**60 s 計時的唯一擁有者**。
 * - 初次載入成功後每 60 s 自動更新；每次更新完成（含手動、含失敗）後重新起算（FR-012）。
 * - loading／error／updating 時觸發一律忽略、不計嘗試（由 resultStore／狀態機判定，FR-013）；
 *   error 不排程自動更新、只能 retry（FR-014）。
 * - 離開結果頁（元件 unmount／effect scope dispose）或 stop() 清除計時（FR-059）。
 * - beforeFetch 掛點：S4 注入重新定位，自動與手動都先執行（FR-033、research R-8 #2）。
 * - onUpdated 回報觸發來源 auto／manual 與新事件，供 US6 自動播報判斷（FR-048）。
 * - beforeApply 掛點（003 T046，FR-022）：自動／手動更新取數完成、套用新資料（或失敗狀態）**之前**呼叫，
 *   view 於此 capture 捲動錨點、於 onUpdated restore；初次載入、重試、離開後遲到的結果不呼叫。
 * - `now`：只讀的「現在」，在資料時間分鐘數變動的時刻（dataTime＋整數分鐘）刷新，讓頁首「n 分鐘前」與
 *   更新失敗橫幅的 n 逐分遞增（FR-011、AC-P19、AC-P22）；與取數排程無關，stop()／離開結果頁時一併清除。
 *   view 與 store 不自建計時器，一律讀此值。
 */
import { computed, getCurrentScope, onScopeDispose, shallowRef, type ComputedRef } from 'vue'
import { services } from '@/services/registry'
import type { ClockPort, TimerHandle } from '@/services/ports'
import type { HighwayId } from '@/domain/types'
import type { ResultEffect, TriggerSource } from '@/domain/resultMachine'
import { useResultStore, type FetchOutcome, type ResultStore } from '@/stores/result'

export const UPDATE_INTERVAL_MS = 60_000
const MINUTE_MS = 60_000

/** 距下一次「資料時間分鐘數」變動的毫秒數（以 base＋整數分鐘為邊界；恰在邊界時為一整分鐘）。 */
export function msToNextMinute(now: Date, base: Date): number {
  const r = (((now.getTime() - base.getTime()) % MINUTE_MS) + MINUTE_MS) % MINUTE_MS
  return MINUTE_MS - r
}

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
  /** 自動／手動更新取數完成、套用到畫面資料之前呼叫（捲動錨點 capture） */
  beforeApply?: (source: TriggerSource) => void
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
  const nowRef = shallowRef<Date>(clock().now())
  let tick: TimerHandle | null = null
  let tickClock: ClockPort | null = null

  function clearTick(): void {
    if (tick !== null && tickClock) tickClock.clearTimeout(tick)
    tick = null
    tickClock = null
  }

  /** 刷新 now，並排到下一個分鐘邊界（資料就緒時以資料時間對齊，否則以現在對齊）。 */
  function scheduleTick(): void {
    clearTick()
    const c = clock()
    const t = c.now()
    nowRef.value = t
    if (!active) return
    const s = store.state
    const base = s.kind === 'ready' ? s.data.dataTime : t
    tickClock = c
    tick = c.setTimeout(() => {
      tick = null
      tickClock = null
      scheduleTick()
    }, msToNextMinute(t, base))
  }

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
    scheduleTick()
  }

  /** 進入結果頁／重新查詢：載入並開始週期。 */
  async function start(): Promise<void> {
    const hw = opts.highway()
    if (!hw) return
    active = true
    clearTimer()
    const p = store.load(hw)
    scheduleTick()
    finish(await p)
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
      beforeApply: () => {
        if (active) opts.beforeApply?.(source)
      },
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
    clearTick()
  }

  if (getCurrentScope()) onScopeDispose(stop)

  /** 只讀的「現在」：逐分刷新（見檔頭）；view 以此重算資料時間分鐘數與橫幅 n。 */
  const now: ComputedRef<Date> = computed(() => nowRef.value)

  return { start, retry, refresh, stop, isActive: () => active, now }
}

export type UpdateCycle = ReturnType<typeof useUpdateCycle>
