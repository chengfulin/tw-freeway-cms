/**
 * 類別篩選（data-model §3.5 selectedCats、§3.8；FR-041、FR-043、FR-044）。純函式，無執行期依賴。
 * - 件數只計主範圍事件、不受篩選影響；雙向查詢由呼叫端把兩區事件一併傳入即為兩向合計（FR-043）。
 * - 未選類別的事件從示意條與事件卡移除（filterByCategory）。
 * - 前方「更前方」：先篩選、再取查詢距離外且在搜尋範圍內最近的一件；篩選後無事件回 null（隱藏該區）。
 * - 空狀態種類：全取消 → noneSelected；主範圍無事件 → noEvents；有事件但全屬未選類別 → filtered（各區分別判斷）。
 */
import { CATS } from './categoryMeta'
import type { Category } from './types'

/** 空狀態種類（FR-041、FR-044）；有可見事件時 null。 */
export type ZoneEmpty = 'noneSelected' | 'noEvents' | 'filtered' | null

type Categorized = { category: Category }

/** 五類皆 0 的件數表（依 CATS 順序）。 */
export function zeroCounts(): Record<Category, number> {
  return Object.fromEntries(CATS.map((c) => [c, 0])) as Record<Category, number>
}

/** 各類別件數（不受篩選影響）；傳入多區事件即為合計。 */
export function countByCategory(...groups: readonly (readonly Categorized[])[]): Record<Category, number> {
  const counts = zeroCounts()
  for (const g of groups) for (const e of g) counts[e.category]++
  return counts
}

/** 只留篩選中類別的事件（保持原順序）。 */
export function filterByCategory<T extends Categorized>(events: readonly T[], selected: ReadonlySet<Category>): T[] {
  return events.filter((e) => selected.has(e.category))
}

/** 單區空狀態種類：全取消優先，其次主範圍無事件，再其次篩選後無事件。 */
export function emptyKind(events: readonly Categorized[], selected: ReadonlySet<Category>): ZoneEmpty {
  if (selected.size === 0) return 'noneSelected'
  if (!events.length) return 'noEvents'
  if (!events.some((e) => selected.has(e.category))) return 'filtered'
  return null
}

/**
 * 更前方（FR-031、FR-043）：先篩選，再取 distance ∈ (afterKm, withinKm] 最近一件；
 * 同距離（0.1 公里整數化後相等）取類別優先序（CATS 順序）高者（003 AC-U4），再同則取先出現者。
 * 無符合事件回 null（呼叫端隱藏整區）。
 */
export function nearestBeyond<T extends Categorized & { distance: number }>(
  candidates: readonly T[],
  selected: ReadonlySet<Category>,
  afterKm: number,
  withinKm: number,
): T | null {
  const tenth = (km: number) => Math.round(km * 10)
  let best: T | null = null
  for (const e of candidates) {
    if (e.distance > afterKm && e.distance <= withinKm && selected.has(e.category)) {
      if (!best) {
        best = e
        continue
      }
      const d = tenth(e.distance) - tenth(best.distance)
      if (d < 0 || (d === 0 && CATS.indexOf(e.category) < CATS.indexOf(best.category))) best = e
    }
  }
  return best
}

/** 路段模式空狀態文案（ui-contracts §S3 `events（空）`）；noneSelected 由呼叫端另附「全選」。 */
export const ROUTE_EMPTY_TEXT: Readonly<Record<Exclude<ZoneEmpty, null>, string>> = {
  noEvents: '此範圍目前沒有狀況',
  filtered: '篩選的類別目前沒有狀況',
  noneSelected: '未選擇任何類別',
}
