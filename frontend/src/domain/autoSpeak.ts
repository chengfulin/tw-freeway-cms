/**
 * 自動播報（FR-048）：挑選要唸的新事件、組「新狀況，…」句，並管理摘要文字的「新狀況」狀態。
 * - 只取**主範圍**（路段：各區主範圍；前方：前方 N 公里內，不含「更前方」）且**篩選中類別**的新事件。
 * - 觸發來源 manual（手動「重新整理」）一律不唸；auto 才唸（AC-16、AC-17、AC-P25）。
 * - 句子沿用 summary.ts 的事件句（composeNewEventsSummary），本檔不另組句。
 * - 自動播報觸發時摘要文字改為「新狀況，…」，直到下次更新或篩選、距離變更（nextAnnounce）。
 */
import { composeNewEventsSummary, type SummaryEvent, type SummaryInput } from './summary'
import type { Category } from './types'
import type { TriggerSource } from './resultMachine'

/** 主範圍事件（路段：各區合併；前方：main，不含 beyond）。 */
function mainEvents(input: SummaryInput): SummaryEvent[] {
  return input.mode === 'route' ? input.zones.flatMap((z) => z.events) : input.main
}

/**
 * 要自動唸出的新事件（FR-048）：主範圍內、篩選中類別、且屬本次新出現者；manual 觸發回空陣列。
 * 順序沿用 input 的顯示順序（組句時再依播報順序分組）。
 */
export function newEventsForAutoSpeak(
  input: SummaryInput,
  newEventIds: readonly string[],
  selectedCats: ReadonlySet<Category>,
  source: TriggerSource,
): SummaryEvent[] {
  if (source !== 'auto' || !newEventIds.length) return []
  const ids = new Set(newEventIds)
  return mainEvents(input).filter((e) => ids.has(e.id) && selectedCats.has(e.category))
}

export interface AutoSpeakTrigger {
  source: TriggerSource
  newEventIds: readonly string[]
}

/** 自動播報句；不需播報（manual、無符合事件）時為 null。 */
export function autoSpeakText(input: SummaryInput, trigger: AutoSpeakTrigger, selectedCats: ReadonlySet<Category>): string | null {
  const list = newEventsForAutoSpeak(input, trigger.newEventIds, selectedCats, trigger.source)
  return list.length ? composeNewEventsSummary(list, input.mode) : null
}

/** 影響「新狀況」摘要的事件：更新完成（帶本次自動播報句或 null）、篩選變更、距離變更。 */
export type AnnounceEvent = { type: 'updated'; text: string | null } | { type: 'filterChanged' } | { type: 'distanceChanged' }

/**
 * 「新狀況，…」摘要狀態（不依賴前值）：更新完成時換成本次句子（無則清除）；篩選或距離變更時清除。
 * 失敗的更新（ok=false，text 為 null）同樣清除——FR-048「直到下次更新」，失敗也算一次更新。
 */
export function nextAnnounce(ev: AnnounceEvent): string | null {
  return ev.type === 'updated' ? ev.text : null
}

/** 畫面摘要：有「新狀況」句時顯示該句，否則為一般摘要（composeSummary）。 */
export function displayedSummary(base: string, announce: string | null): string {
  return announce ?? base
}
