/**
 * 結果頁事件卡的共用狀態（US3 T087；FR-017、FR-039、FR-040）——RouteResultView 與 AheadResultView 共用。
 *
 * - expanded：展開中的事件 id。篩選、距離切換不影響；資料更新後只保留仍存在的事件（S3-22）。
 * - fresh：自動更新新出現的事件（底色提示，FR-017），取自 resultStore.freshIds。
 * - flash：點示意條色段 → 展開並高亮對應卡；seq 遞增讓同一張卡再點也重播。
 *   zone 為選用的分區鍵（路段雙向時為方向），高亮只限該區的同 id 卡；前方模式不分區。
 * - bannerText：資料狀態橫幅文案（FR-011／FR-042）。
 *
 * 捲動目標由呼叫端以 cardSelector 決定（各頁 DOM 結構不同），composable 只在 nextTick 後查詢 root 內的元素。
 */
import { computed, nextTick, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { retainIds, toggleId, withId } from '@/domain/eventDiff'
import type { BannerInfo } from '@/domain/resultMachine'
import type { ApiEvent } from '@/domain/types'

export interface UseEventCardsOptions {
  /** 目前顯示的資料事件（ready 時為 data.events，否則 null）；變動時丟棄已消失事件的展開狀態 */
  events: () => readonly Pick<ApiEvent, 'id'>[] | null
  /** 自動更新新出現的事件 id */
  freshIds: () => readonly string[]
  /** 高亮後要捲動到的卡片 selector（於 root 內查詢）；id 已 CSS.escape */
  cardSelector: (escapedId: string, zone: string | undefined) => string
}

export interface EventCards {
  expanded: ShallowRef<Set<string>>
  fresh: ComputedRef<Set<string>>
  /** 結果頁根元素（template ref），供捲動查詢 */
  root: Ref<HTMLElement | null>
  toggle: (id: string) => void
  /** 點色段：展開＋高亮＋捲動到卡片 */
  select: (id: string, zone?: string) => Promise<void>
  /** EventCard 的 flashKey：不是目前高亮的卡回 0 */
  flashKey: (id: string, zone?: string) => number
  /** 重新進入查詢時清空展開與高亮 */
  reset: () => void
}

export function bannerText(b: BannerInfo): string {
  return b.tone === 'fail' ? `更新失敗，顯示 ${b.minutes} 分鐘前的資料` : '資料可能過舊'
}

export function useEventCards(opts: UseEventCardsOptions): EventCards {
  const expanded = shallowRef<Set<string>>(new Set())
  const flash = ref<{ id: string; zone: string | undefined; seq: number } | null>(null)
  let flashSeq = 0
  const root = ref<HTMLElement | null>(null)

  const fresh = computed(() => new Set(opts.freshIds()))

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
    const card = root.value?.querySelector<HTMLElement>(opts.cardSelector(CSS.escape(id), zone))
    card?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }

  function flashKey(id: string, zone?: string): number {
    const f = flash.value
    return f && f.id === id && f.zone === zone ? f.seq : 0
  }

  function reset(): void {
    expanded.value = new Set()
    flash.value = null
  }

  return { expanded, fresh, root, toggle, select, flashKey, reset }
}
