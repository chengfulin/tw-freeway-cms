/**
 * 結果頁展開狀態 ResultUiState（003 T017；data-model §4；FR-017、FR-025、FR-026）
 * ——RouteResultView 與 AheadResultView 共用（0.2.0 useEventCards 擴充而來）。
 *
 * 保留／重設（data-model §4）：自動更新、手動重新整理（成功或失敗）、類別篩選、前方距離切換皆保留三項
 * （expandedCards 只去掉已消失事件）；重新查詢（按查詢、點常用路段、按重試）由呼叫端 reset()，
 * 離開結果頁時元件卸載、重新進入為初始狀態。
 *
 * - expandedCards：展開中的事件 id（示意旁與更前方共用）。資料更新後只保留仍存在的事件（S3-22）。
 * - foldOpen：使用者已展開的交流道名稱；點摺疊列以 openFold(names) 加入該列全部名稱，只增不減（無再摺回）。
 * - boardsOpen：其他看板訊息是否展開；0 則時區塊隱藏但值不變，再出現時沿用（FR-025）。
 * - highlighted：最近一次點色段的卡 id（高亮由 flashKey 控制播放）。
 * - fresh：自動更新新出現的事件（底色提示，FR-017），取自 resultStore.freshIds。
 * - flash：點示意條色段 → 展開並高亮對應卡；seq 遞增讓同一張卡再點也重播。
 *   zone 為選用的分區鍵，傳入時高亮只限該區的同 id 卡；003 結果頁一律不傳（雙向同 id 兩張卡皆展開並 flash，
 *   data-model「US3 實作決策」）。
 * - 捲動（003 T044，FR-021）：nextTick 後取 root 內符合 cardSelector 的卡，只對「第一張未完整在視窗內
 *   （rect.top < 0 或 rect.bottom > innerHeight）」的卡 scrollIntoView；全部已入鏡則不捲。
 * - bannerText：資料狀態橫幅文案（FR-011／FR-042）。
 *
 * 捲動目標由呼叫端以 cardSelector 決定（各頁 DOM 結構不同），composable 只在 nextTick 後查詢 root 內的元素。
 */
import { computed, nextTick, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { retainIds, toggleId, withId } from '@/domain/eventDiff'
import type { BannerInfo } from '@/domain/resultMachine'
import type { ApiEvent } from '@/domain/types'

export interface UseResultUiOptions {
  /** 目前顯示的資料事件（ready 時為 data.events，否則 null）；變動時丟棄已消失事件的展開狀態 */
  events: () => readonly Pick<ApiEvent, 'id'>[] | null
  /** 自動更新新出現的事件 id */
  freshIds: () => readonly string[]
  /** 高亮後要捲動到的卡片 selector（於 root 內查詢）；id 已 CSS.escape */
  cardSelector: (escapedId: string, zone: string | undefined) => string
}

export interface ResultUi {
  expandedCards: ShallowRef<Set<string>>
  foldOpen: ShallowRef<Set<string>>
  boardsOpen: Ref<boolean>
  highlighted: ComputedRef<string | null>
  fresh: ComputedRef<Set<string>>
  /** 結果頁根元素（template ref），供捲動查詢 */
  root: Ref<HTMLElement | null>
  toggle: (id: string) => void
  /** 點色段：展開＋高亮；卡片未完整在視窗內才捲動 */
  select: (id: string, zone?: string) => Promise<void>
  /** EventCard 的 flashKey：不是目前高亮的卡回 0 */
  flashKey: (id: string, zone?: string) => number
  /** 點摺疊列：加入該列全部交流道名稱 */
  openFold: (names: readonly string[]) => void
  /** 重新查詢（按查詢、點常用路段、按重試）：清空展開、摺疊、高亮，boardsOpen=false */
  reset: () => void
}

export function bannerText(b: BannerInfo): string {
  return b.tone === 'fail' ? `更新失敗，顯示 ${b.minutes} 分鐘前的資料` : '資料可能過舊'
}

/** 卡片未完整在視窗內（上緣在視窗上方或下緣超出視窗下緣）——FR-021 只在此時捲動 */
function notFullyInView(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect()
  return r.top < 0 || r.bottom > window.innerHeight
}

export function useResultUi(opts: UseResultUiOptions): ResultUi {
  const expanded = shallowRef<Set<string>>(new Set())
  const foldOpen = shallowRef<Set<string>>(new Set())
  const boardsOpen = ref(false)
  const flash = ref<{ id: string; zone: string | undefined; seq: number } | null>(null)
  let flashSeq = 0
  const root = ref<HTMLElement | null>(null)

  const fresh = computed(() => new Set(opts.freshIds()))
  const highlighted = computed(() => flash.value?.id ?? null)

  watch(opts.events, (events) => {
    if (events) expanded.value = retainIds(expanded.value, events)
  })

  function toggle(id: string): void {
    expanded.value = toggleId(expanded.value, id)
  }

  async function select(id: string, zone?: string): Promise<void> {
    expanded.value = withId(expanded.value, id)
    flash.value = { id, zone, seq: ++flashSeq }
    await nextTick()
    const cards = root.value?.querySelectorAll<HTMLElement>(opts.cardSelector(CSS.escape(id), zone)) ?? []
    const target = Array.from(cards).find(notFullyInView)
    target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }

  function flashKey(id: string, zone?: string): number {
    const f = flash.value
    return f && f.id === id && f.zone === zone ? f.seq : 0
  }

  function openFold(names: readonly string[]): void {
    if (names.every((n) => foldOpen.value.has(n))) return
    foldOpen.value = new Set([...foldOpen.value, ...names])
  }

  function reset(): void {
    expanded.value = new Set()
    foldOpen.value = new Set()
    boardsOpen.value = false
    flash.value = null
  }

  return { expandedCards: expanded, foldOpen, boardsOpen, highlighted, fresh, root, toggle, select, flashKey, openFold, reset }
}
