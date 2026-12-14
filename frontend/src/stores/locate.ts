/**
 * locateStore（data-model §3.4；FR-030、FR-034～FR-038、FR-057～FR-059、FR-062）：
 * 包裝 domain/locateMachine 的定位狀態機，執行副作用——取位（GeolocationPort＋10 s 逾時）、6 s 間隔、
 * 「開始定位」時經 masterDataStore 載入折線與交流道主資料（失敗含 429 → geometryError）。
 * - 計時一律走 ClockPort；reset() 取消進行中的取位與等待，之後不會自行進入 located（FR-036、FR-059）。
 * - relocate()：前方結果頁更新週期的重新定位，供 useUpdateCycle 的 beforeFetch 掛上（T082；自動與手動皆同，R-8 #2）。
 *   與取資料互相獨立：取資料失敗時位置仍前進（FR-033）。
 * - 接上路由守衛：只有 located 時可進入 `/ahead/result`。
 */
import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { services } from '@/services/registry'
import { GeoError, type TimerHandle } from '@/services/ports'
import { setAheadResultGuard } from '@/router'
import {
  FIX_INTERVAL_MS,
  FIX_TIMEOUT_MS,
  IDLE,
  acquireStep,
  assessFix,
  canStart,
  determinedHighway as determinedHighwayOf,
  judgeDirection,
  locFailMinutes as locFailMinutesOf,
  locatedState,
  makePosition,
  pickTransition,
  relocateTransition,
  type FixResult,
  type LatLon,
  type LocateEffect,
  type LocateState,
  type Position,
} from '@/domain/locateMachine'
import type { Direction, HighwayId, Polyline } from '@/domain/types'
import { useMasterDataStore } from './masterData'
import { useQueryStore } from './query'

export interface RelocateResult {
  /** 重新定位後的狀態；非 located 表示已離開結果頁（denied／offRoad／pickDirection） */
  state: LocateState
  /** stopCycle：停止自動更新、重新定位與播報（FR-057、R-8 #3） */
  effects: LocateEffect[]
}

export const useLocateStore = defineStore('locate', () => {
  const master = useMasterDataStore()
  const state = shallowRef<LocateState>(IDLE)
  /** 取消用世代：reset／新的開始定位會遞增，舊流程的結果一律丟棄 */
  let generation = 0
  let controller: AbortController | null = null
  const timers = new Set<TimerHandle>()
  /** 上一個有效（accuracy ≤ 150 m、在國道上）定位與其時間 */
  let lastValid: LatLon | null = null
  let lastFixAt: Date | null = null
  let relocating: Promise<RelocateResult> | null = null

  setAheadResultGuard(() => state.value.kind === 'located')

  const isLocated = computed(() => state.value.kind === 'located')
  const position = computed<Position | null>(() => (state.value.kind === 'located' ? state.value.pos : null))
  /** 已判定出的國道（「改用路段查詢」預先帶入，FR-035） */
  const determinedHighway = computed<HighwayId | null>(() => determinedHighwayOf(state.value))

  const lines = (): Polyline[] => master.geometry?.lines ?? []

  function cancelPending(): void {
    generation++
    controller?.abort()
    controller = null
    const { clock } = services()
    for (const t of timers) clock.clearTimeout(t)
    timers.clear()
    relocating = null
  }

  /** 回到未定位：點／離開「前方路況」分頁、「← 結束前方路況」（FR-036、FR-059）。 */
  function reset(): void {
    cancelPending()
    state.value = IDLE
    lastValid = null
    lastFixAt = null
  }

  /** 等待 ms；被取消時永不 resolve（呼叫端以世代檢查）。 */
  function wait(ms: number): Promise<void> {
    const { clock } = services()
    return new Promise((resolve) => {
      const h = clock.setTimeout(() => {
        timers.delete(h)
        resolve()
      }, ms)
      timers.add(h)
    })
  }

  /** 單次取位，10 s 逾時（FR-037）。 */
  function acquireFix(): Promise<FixResult> {
    const { geolocation, clock } = services()
    if (!geolocation.isSupported()) return Promise.resolve({ kind: 'error', code: 'UNSUPPORTED' })
    const c = new AbortController()
    controller = c
    return new Promise<FixResult>((resolve) => {
      let settled = false
      let h: TimerHandle | null = null
      const finish = (r: FixResult) => {
        if (settled) return
        settled = true
        if (h !== null) {
          clock.clearTimeout(h)
          timers.delete(h)
        }
        if (controller === c) controller = null
        resolve(r)
      }
      h = clock.setTimeout(() => {
        c.abort()
        finish({ kind: 'error', code: 'TIMEOUT' })
      }, FIX_TIMEOUT_MS)
      timers.add(h)
      geolocation.getCurrentPosition(c.signal).then(
        (fix) => finish({ kind: 'fix', fix }),
        (e: unknown) => finish({ kind: 'error', code: e instanceof GeoError ? e.code : 'POSITION_UNAVAILABLE' }),
      )
    })
  }

  /** 確保折線與交流道主資料已載入；失敗（含 429）→ geometryError（FR-062）。 */
  async function ensureMasterData(gen: number): Promise<boolean> {
    const ready = master.geometryStatus === 'ready' && master.highwaysStatus === 'ready'
    const ok = ready || (await Promise.all([master.loadHighways(), master.loadGeometry()])).every(Boolean)
    if (gen !== generation) return false
    if (!ok) state.value = { kind: 'geometryError' }
    return ok
  }

  /** 初次定位流程：acquiring(position) → [acquiring(direction)，6 s 後再取，最多再取 2 次] → located／例外。 */
  async function runAcquire(gen: number): Promise<void> {
    state.value = { kind: 'acquiring', step: 'position' }
    let anchor: LatLon | null = null
    for (let attempt = 0; ; attempt++) {
      if (attempt > 0) {
        await wait(FIX_INTERVAL_MS)
        if (gen !== generation) return
      }
      const r = await acquireFix()
      if (gen !== generation) return
      const ls = lines()
      const a = assessFix(r, ls)
      if (a.kind === 'onRoad') {
        lastValid = { lat: a.fix.lat, lon: a.fix.lon }
        lastFixAt = services().clock.now()
      }
      const step = acquireStep(a, attempt, anchor, ls)
      if (step.type === 'state') {
        state.value = step.state
        return
      }
      if (step.type === 'located') {
        const hw = master.highway(step.highway)
        const pos: Position = hw
          ? makePosition(hw, step.direction, step.km)
          : { highway: step.highway, direction: step.direction, km: step.km, nearName: '', overlap: false }
        state.value = locatedState(pos, lastFixAt ?? services().clock.now())
        return
      }
      anchor ??= { lat: step.fix.lat, lon: step.fix.lon }
      state.value = { kind: 'acquiring', step: 'direction' }
    }
  }

  /** 「開始定位」／「重新定位」：不支援直接 unsupported；先載入國道資料，再走定位流程（FR-034、FR-062）。 */
  async function start(): Promise<void> {
    if (!canStart(state.value)) return
    cancelPending()
    const gen = generation
    if (!services().geolocation.isSupported()) {
      state.value = { kind: 'unsupported' }
      return
    }
    state.value = { kind: 'acquiring', step: 'position' }
    if (!(await ensureMasterData(gen))) return
    await runAcquire(gen)
  }

  /** geometryError 的「重試」：重新載入，成功直接接續定位流程（不需再按「開始定位」，FR-062）。 */
  async function retryGeometry(): Promise<void> {
    if (state.value.kind !== 'geometryError') return
    cancelPending()
    const gen = generation
    state.value = { kind: 'acquiring', step: 'position' }
    if (!(await ensureMasterData(gen))) return
    await runAcquire(gen)
  }

  /** 選方向畫面點方向 → located（FR-034、FR-057）。 */
  function pickDirection(d: Direction): void {
    const s = state.value
    if (s.kind !== 'pickDirection') return
    cancelPending()
    state.value = pickTransition(s, d, master.highway(s.highway), lastFixAt ?? services().clock.now())
  }

  /**
   * 前方結果頁更新週期的重新定位（FR-033、FR-038、FR-057；R-8）。只在 located 時取位；
   * 同時多次呼叫共用同一次取位。回傳後的狀態與效果（離開結果頁時含 stopCycle）。
   */
  function relocate(): Promise<RelocateResult> {
    if (state.value.kind !== 'located') return Promise.resolve({ state: state.value, effects: [] })
    if (relocating) return relocating
    const gen = generation
    const p: Promise<RelocateResult> = (async () => {
      const r = await acquireFix()
      const s = state.value
      if (gen !== generation || s.kind !== 'located') return { state: s, effects: [] }
      const ls = lines()
      const a = assessFix(r, ls)
      const now = services().clock.now()
      const judged = a.kind === 'onRoad' && a.highway !== s.pos.highway ? judgeDirection(a, lastValid, ls) : null
      const t = relocateTransition(s, a, { now, judged, highwayOf: (id) => master.highway(id) })
      if (a.kind === 'onRoad') {
        lastValid = { lat: a.fix.lat, lon: a.fix.lon }
        lastFixAt = now
      }
      state.value = t.state
      return { state: t.state, effects: t.effects }
    })().finally(() => {
      if (relocating === p) relocating = null
    })
    relocating = p
    return p
  }

  /** 「定位失敗，顯示 n 分鐘前的位置」的 n（FR-058）；無標示時 null。 */
  function locFailMinutes(now: Date = services().clock.now()): number | null {
    return locFailMinutesOf(state.value, now)
  }

  /** 「改用路段查詢」（FR-035）：重設首頁交流道子模式（已判定國道則帶入；里程子模式不變，003 FR-004）並回未定位。導向 `/` 由 view 處理。 */
  function switchToRouteQuery(): void {
    useQueryStore().resetForRouteQuery(determinedHighway.value)
    reset()
  }

  return {
    state,
    isLocated,
    position,
    determinedHighway,
    start,
    retryGeometry,
    pickDirection,
    relocate,
    reset,
    locFailMinutes,
    switchToRouteQuery,
  }
})

export type LocateStore = ReturnType<typeof useLocateStore>
