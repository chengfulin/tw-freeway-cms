/**
 * 前後資料快照的事件差異與展開狀態（純函式；FR-017、FR-040、S3-22）。
 * - 新事件：以 Event.id 比對，前一份快照沒有的 id 即為新出現（初次載入不算）。
 * - 消失事件：直接自畫面移除、不保留歷史；展開狀態一併丟棄，之後同 id 再出現視為新事件、預設收合。
 * - 展開狀態以 Event.id 保存：跨自動／手動更新（事件仍在）與篩選（依快照全部事件、不依可見事件）保留。
 */
import type { Snapshot } from './types'

type HasId = { readonly id: string }

export interface EventDiff {
  /** next 有、prev 沒有（依 next 順序） */
  added: string[]
  /** prev 有、next 沒有（依 prev 順序） */
  removed: string[]
}

export function diffEvents(prev: readonly HasId[] | null, next: readonly HasId[]): EventDiff {
  if (!prev) return { added: [], removed: [] }
  const old = new Set(prev.map((e) => e.id))
  const now = new Set(next.map((e) => e.id))
  return {
    added: next.filter((e) => !old.has(e.id)).map((e) => e.id),
    removed: prev.filter((e) => !now.has(e.id)).map((e) => e.id),
  }
}

/** 更新後新出現的事件 id（FR-017）；prev 為 null（初次載入）時為空。 */
export function diffNewEventIds(prev: Pick<Snapshot, 'events'> | null, next: Pick<Snapshot, 'events'>): string[] {
  return diffEvents(prev ? prev.events : null, next.events).added
}

/** 切換展開（事件卡「展開原文」／「收合原文」）。 */
export function toggleId(set: ReadonlySet<string>, id: string): Set<string> {
  const out = new Set(set)
  if (out.has(id)) out.delete(id)
  else out.add(id)
  return out
}

/** 只展開（點示意條色段，FR-039）。 */
export function withId(set: ReadonlySet<string>, id: string): Set<string> {
  if (set.has(id)) return set as Set<string>
  const out = new Set(set)
  out.add(id)
  return out
}

/** 只保留仍存在於快照事件中的 id（消失事件不保留）；無變化時回傳原集合。 */
export function retainIds(set: ReadonlySet<string>, events: readonly HasId[]): Set<string> {
  const now = new Set(events.map((e) => e.id))
  let changed = false
  const out = new Set<string>()
  for (const id of set) {
    if (now.has(id)) out.add(id)
    else changed = true
  }
  return changed ? out : (set as Set<string>)
}
