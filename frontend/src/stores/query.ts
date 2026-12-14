/**
 * queryStore（data-model §3.2 HomeForm）：首頁表單狀態與「← 修改查詢」還原。
 * - `tab`、`mode`（交流道／里程）、交流道欄位 `ic`、里程欄位 `km`（含 touchedA/B，FR-027）、`lastQuery`。
 * - 換國道清空起迄、保留雙向（FR-023）；起迄未齊／相同時不可查詢並給引導文字（FR-022）。
 * - 里程：換國道清空方向、里程與 touched（FR-025）；引導文字與範圍檢核見 domain/km.ts（FR-025～FR-029）。
 * - 方向顯示「方向：—」／「方向：北向」／「方向：雙向」（FR-061）。
 * - `resetForRouteQuery(highway)`：「改用路段查詢」重設（001 FR-035，供 US2 使用）；只重設交流道子模式，
 *   里程子模式的國道、方向、里程與 touched 不變（003 FR-004，data-model §6）。
 * 交流道里程取自 masterDataStore（FR-002）。
 */
import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef } from 'vue'
import { useMasterDataStore } from './masterData'
import { inferDirection, type IcRouteQuery, type KmRouteQuery, type RouteQuery } from '@/domain/route'
import {
  emptyKmForm,
  kmDirectionOptions,
  kmFieldHelp,
  kmFormFromQuery,
  kmHint as kmHintOf,
  kmHintWarn as kmHintWarnOf,
  kmQuery as kmQueryOf,
  sanitizeKm,
  type KmForm,
} from '@/domain/km'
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
  const km = reactive<KmForm>(emptyKmForm())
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

  /* ---------------- 里程子模式（FR-025～FR-029） ---------------- */

  const kmHighway = computed<Highway | undefined>(() => (km.highway ? master.highway(km.highway) : undefined))
  const kmDirections = computed(() => kmDirectionOptions(kmHighway.value))
  const kmHint = computed(() => kmHintOf(kmHighway.value, km))
  const kmHintWarn = computed(() => kmHintWarnOf(kmHint.value))
  const kmQuery = computed<KmRouteQuery | null>(() => kmQueryOf(kmHighway.value, km))
  /** 欄位說明：最近交流道或（離開欄位後）範圍錯誤 */
  const kmHelpA = computed(() => kmFieldHelp(kmHighway.value, km.a, km.touchedA))
  const kmHelpB = computed(() => kmFieldHelp(kmHighway.value, km.b, km.touchedB))

  function resetKm(highway: HighwayId | '' = ''): void {
    Object.assign(km, emptyKmForm(highway))
  }

  /** 換國道：清空方向、起迄里程與 touched（FR-025）。 */
  function setKmHighway(hw: HighwayId | ''): void {
    if (hw === km.highway) return
    resetKm(hw)
  }

  function setKmDirection(d: Direction | ''): void {
    km.direction = d
  }

  /** 輸入里程：即時 sanitize（FR-026）。 */
  function setKmA(raw: string): void {
    km.a = sanitizeKm(raw)
  }

  function setKmB(raw: string): void {
    km.b = sanitizeKm(raw)
  }

  /** 離開欄位：之後才顯示紅框與範圍文字（FR-027）。 */
  function touchKm(field: 'a' | 'b'): void {
    if (field === 'a') km.touchedA = true
    else km.touchedB = true
  }

  /** 按「查詢」（里程）：回傳查詢條件並記為 lastQuery；不可查詢時回 null。 */
  function submitKm(): KmRouteQuery | null {
    const q = kmQuery.value
    if (q) lastQuery.value = { ...q }
    return q
  }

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

  /** 以查詢條件還原首頁表單（FR-024；交流道與里程子模式）。 */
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
      Object.assign(km, kmFormFromQuery(q))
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
   * 已判定出國道則預先帶入，否則國道為空。里程子模式（國道、方向、起迄、touched）不變——
   * 兩子模式各自保存國道，此動作不視為里程子模式的換國道（003 FR-004，data-model §6）。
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
    km,
    lastQuery,
    icHighway,
    icDirection,
    icDirectionText,
    icHint,
    icHintWarn,
    icQuery,
    kmHighway,
    kmDirections,
    kmHint,
    kmHintWarn,
    kmQuery,
    kmHelpA,
    kmHelpB,
    setKmHighway,
    setKmDirection,
    setKmA,
    setKmB,
    touchKm,
    submitKm,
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
