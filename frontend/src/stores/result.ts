/**
 * resultStore（Pinia；S3／S4 共用）：包裝 resultMachine 狀態與資料、執行取數效果。
 * **不持有任何計時器**：回傳狀態機效果（restartTimer／clearTimer），由 composables/useUpdateCycle.ts 執行。
 */
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { services } from '@/services/registry'
import { snapshotFromStatus, type HighwayId } from '@/domain/types'
import {
  INITIAL_RESULT_STATE,
  transition,
  type ResultEffect,
  type ResultEvent,
  type ResultState,
  type Transition,
  type TriggerSource,
} from '@/domain/resultMachine'

export interface FetchOutcome {
  ok: boolean
  effects: ResultEffect[]
  newEventIds: string[]
  source: TriggerSource | null
}

export interface TriggerOptions {
  /** 觸發被接受、取數前執行（S4 重新定位）；失敗不阻擋取數（FR-033） */
  beforeFetch?: () => unknown
  /** 觸發被接受的當下（尚未取數）呼叫 */
  onAccepted?: () => void
}

export const useResultStore = defineStore('result', () => {
  const state = shallowRef<ResultState>(INITIAL_RESULT_STATE)
  const highway = ref<HighwayId | null>(null)
  /** 被接受的更新嘗試次數（被忽略的觸發不計，FR-013） */
  const updateAttempts = ref(0)
  /** 最近一次更新新出現的事件 id（FR-017） */
  const freshIds = ref<string[]>([])
  /** 最近一次完成的觸發來源（auto／manual；初次載入與重試為 null） */
  const lastSource = ref<TriggerSource | null>(null)
  let generation = 0

  function dispatch(ev: ResultEvent): Transition {
    const t = transition(state.value, ev)
    state.value = t.state
    return t
  }

  async function runFetch(gen: number, source: TriggerSource | null): Promise<FetchOutcome | null> {
    const hw = highway.value
    const { api, clock } = services()
    let t: Transition
    let ok: boolean
    try {
      if (!hw) throw new Error('no highway')
      const res = await api.getStatus(hw)
      if (gen !== generation) return null
      // staleFromCache：後端本次向 TDX 取數失敗、回舊快取 → 對使用者而言是一次更新失敗（FR-015）
      t = dispatch({ type: 'succeeded', data: snapshotFromStatus(res), staleAt: res.staleFromCache ? clock.now() : null })
      ok = !res.staleFromCache
    } catch {
      if (gen !== generation) return null
      t = dispatch({ type: 'failed', at: clock.now() })
      ok = false
    }
    freshIds.value = t.newEventIds
    lastSource.value = source
    return { ok, effects: t.effects, newEventIds: t.newEventIds, source }
  }

  /** 查詢（進入結果頁）：→ loading 並取數。回傳完成時的效果；被新查詢取代時回 null。 */
  async function load(hw: HighwayId): Promise<FetchOutcome | null> {
    const gen = ++generation
    highway.value = hw
    freshIds.value = []
    const t = dispatch({ type: 'load' })
    const done = await runFetch(gen, null)
    return done && { ...done, effects: [...t.effects.filter((e) => e.type !== 'fetch'), ...done.effects] }
  }

  /** 錯誤狀態「重試」；其他狀態忽略（回 null）。 */
  async function retry(): Promise<FetchOutcome | null> {
    const t = dispatch({ type: 'retry' })
    if (!t.attempted) return null
    return runFetch(generation, null)
  }

  /** 自動／手動更新觸發；loading、error、updating 時忽略（回 null，不計嘗試）。 */
  async function trigger(source: TriggerSource, opts: TriggerOptions = {}): Promise<FetchOutcome | null> {
    const t = dispatch({ type: 'trigger', source })
    if (!t.attempted) return null
    updateAttempts.value++
    opts.onAccepted?.()
    const gen = generation
    if (opts.beforeFetch) {
      try {
        await opts.beforeFetch()
      } catch {
        /* 重新定位失敗不阻擋取資料（FR-033） */
      }
    }
    if (gen !== generation) return null
    return runFetch(gen, source)
  }

  /** 離開結果頁：丟棄狀態與進行中的結果。 */
  function reset(): void {
    generation++
    state.value = INITIAL_RESULT_STATE
    highway.value = null
    freshIds.value = []
    lastSource.value = null
    updateAttempts.value = 0
  }

  return { state, highway, updateAttempts, freshIds, lastSource, load, retry, trigger, reset }
})

export type ResultStore = ReturnType<typeof useResultStore>
