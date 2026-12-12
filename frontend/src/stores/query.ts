/**
 * queryStore（data-model §3.2 HomeForm）：首頁表單狀態與「← 修改查詢」還原。
 * - `tab`、`mode`（交流道／里程；里程欄位由 US4 T090 擴充）、交流道欄位 `ic`、`lastQuery`。
 * - 換國道清空起迄、保留雙向（FR-023）；起迄未齊／相同時不可查詢並給引導文字（FR-022）。
 * - 方向顯示「方向：—」／「方向：北向」／「方向：雙向」（FR-061）。
 * - `resetForRouteQuery(highway)`：「改用路段查詢」重設（FR-035，供 US2 使用）。
 * 交流道里程取自 masterDataStore（FR-002）。
 */
import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef } from 'vue'
import { useMasterDataStore } from './masterData'
import { inferDirection, type IcRouteQuery, type RouteQuery } from '@/domain/route'
import { directionLabel } from '@/domain/format'
import type { Direction, Highway, HighwayId } from '@/domain/types'

export type HomeTab = 'route' | 'ahead'
export type QueryMode = 'ic' | 'km'

export interface IcForm {
  highway: HighwayId | ''
  from: string
  to: string
  both: boolean
}

export const IC_HINT = {
  noHighway: '請先選擇國道',
  noEndpoints: '請選擇起點與終點交流道',
  same: '起點與終點需選不同交流道',
} as const

export const useQueryStore = defineStore('query', () => {
  const master = useMasterDataStore()
  const tab = ref<HomeTab>('route')
  const mode = ref<QueryMode>('ic')
  const ic = reactive<IcForm>({ highway: '', from: '', to: '', both: false })
  const lastQuery = shallowRef<RouteQuery | null>(null)

  const icHighway = computed<Highway | undefined>(() => (ic.highway ? master.highway(ic.highway) : undefined))

  /** 起迄推定的方向（FR-020）；未選齊或相同為 null。 */
  const icDirection = computed<Direction | null>(() => (icHighway.value ? inferDirection(icHighway.value, ic.from, ic.to) : null))

  /** 「方向：—」「方向：北向」「方向：雙向」（FR-061）。 */
  const icDirectionText = computed(() => {
    if (ic.highway && ic.both) return '方向：雙向'
    return `方向：${icDirection.value ? directionLabel(icDirection.value) : '—'}`
  })

  /** 查詢按鈕下方引導文字；可查詢時為空字串（FR-022）。 */
  const icHint = computed(() => {
    if (!ic.highway) return IC_HINT.noHighway
    if (!ic.from || !ic.to) return IC_HINT.noEndpoints
    if (ic.from === ic.to) return IC_HINT.same
    return ''
  })
  /** 引導文字是否為警示（起迄相同）。 */
  const icHintWarn = computed(() => icHint.value === IC_HINT.same)

  /** 可查詢時的查詢條件；否則 null。 */
  const icQuery = computed<IcRouteQuery | null>(() => {
    if (!ic.highway || icHint.value || !icDirection.value) return null
    return { mode: 'ic', highway: ic.highway, from: ic.from, to: ic.to, both: ic.both }
  })

  function setTab(t: HomeTab): void {
    tab.value = t
  }

  function setMode(m: QueryMode): void {
    mode.value = m
  }

  /** 換國道：清空起迄，保留雙向（FR-023）。 */
  function setIcHighway(hw: HighwayId | ''): void {
    if (hw === ic.highway) return
    ic.highway = hw
    ic.from = ''
    ic.to = ''
  }

  function setIcFrom(name: string): void {
    ic.from = name
  }

  function setIcTo(name: string): void {
    ic.to = name
  }

  function setIcBoth(v: boolean): void {
    ic.both = v
  }

  /** 記錄本次查詢條件（結果頁進入時呼叫，含從常用路段或網址進入）。 */
  function setLastQuery(q: RouteQuery | null): void {
    lastQuery.value = q
  }

  /** 按「查詢」：回傳查詢條件並記為 lastQuery；不可查詢時回 null。 */
  function submitIc(): IcRouteQuery | null {
    const q = icQuery.value
    if (q) lastQuery.value = { ...q }
    return q
  }

  /** 以查詢條件還原首頁表單（FR-024）。里程欄位的還原由 US4 擴充。 */
  function restoreQuery(q: RouteQuery): void {
    tab.value = 'route'
    if (q.mode === 'ic') {
      mode.value = 'ic'
      ic.highway = q.highway
      ic.from = q.from
      ic.to = q.to
      ic.both = q.both
    } else {
      mode.value = 'km'
    }
  }

  /** 「← 修改查詢」：還原 lastQuery；無則回 false。 */
  function restoreLastQuery(): boolean {
    if (!lastQuery.value) return false
    restoreQuery(lastQuery.value)
    return true
  }

  /**
   * 「改用路段查詢」（FR-035）：切到路段分頁的交流道子模式、起迄清空、取消雙向；
   * 已判定出國道則預先帶入，否則國道為空。
   */
  function resetForRouteQuery(highway: HighwayId | null = null): void {
    tab.value = 'route'
    mode.value = 'ic'
    ic.highway = highway ?? ''
    ic.from = ''
    ic.to = ''
    ic.both = false
  }

  return {
    tab,
    mode,
    ic,
    lastQuery,
    icHighway,
    icDirection,
    icDirectionText,
    icHint,
    icHintWarn,
    icQuery,
    setTab,
    setMode,
    setIcHighway,
    setIcFrom,
    setIcTo,
    setIcBoth,
    setLastQuery,
    submitIc,
    restoreQuery,
    restoreLastQuery,
    resetForRouteQuery,
  }
})

export type QueryStore = ReturnType<typeof useQueryStore>
