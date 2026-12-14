/**
 * favoritesStore（data-model §3.6；FR-050～FR-053、G-4）：經 StoragePort 存於 localStorage
 * key `"freeway.favorites.v1"`，值 `{ version: 1, items: Favorite[] }`。
 * - 建立時讀取一次：storage 不可用（getItem 丟錯）或整體無法解析 → 0 筆；個別毀損者丟棄、保留其餘前 10 筆。
 * - 寫入（新增／改名／刪除）前先重讀 storage（多分頁：以最新 storage 為準再套用本次操作），寫入成功才改記憶體；
 *   寫入失敗（QuotaExceeded、SecurityError）不變更並回傳失敗（FR-053）。首頁掛載時 reload。
 * - 刪除需確認（FR-051）：askRemove → confirmRemove（確定才刪）／cancelRemove（取消不刪）。
 */
import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import {
  FAVORITES_MAX,
  countText as toCountText,
  favoriteState,
  findFavorite,
  isValidName,
  normalizeName,
  parseFavoritesVersioned,
  serializeFavorites,
  type Favorite,
  type FavoriteState,
} from '@/domain/favorites'
import type { RouteQuery } from '@/domain/route'
import { services } from '@/services/registry'

export const FAVORITES_STORAGE_KEY = 'freeway.favorites.v1'

type FailReason = 'invalidName' | 'full' | 'duplicate' | 'notFound' | 'writeFailed'

export type FavoriteWriteResult = { ok: true; item: Favorite } | { ok: false; reason: FailReason }

let seq = 0
function newId(now: Date): string {
  seq += 1
  return `fav-${now.getTime().toString(36)}-${seq.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 讀取並依版本遷移（003 FR-038）：storage 不可用 → 0 筆；舊版資料遷移後立即回寫 `{ version: 1, items }`，
 * 回寫失敗不致錯（下次讀取再遷移）；整體無法解析與高於現行版本不回寫、不覆蓋。初始化與 reload、寫入前重讀皆經此。
 */
function readItems(): Favorite[] {
  let raw: string | null
  try {
    raw = services().storage.getItem(FAVORITES_STORAGE_KEY)
  } catch {
    return []
  }
  const { items, migrated } = parseFavoritesVersioned(raw, services().clock.now())
  if (migrated) {
    try {
      services().storage.setItem(FAVORITES_STORAGE_KEY, serializeFavorites(items))
    } catch {
      // 回寫失敗不致錯：記憶體照用遷移結果，下次讀取再遷移
    }
  }
  return items
}

export const useFavoritesStore = defineStore('favorites', () => {
  const items = shallowRef<Favorite[]>(readItems())
  /** 等待確認刪除的收藏 id（FR-051）。 */
  const pendingRemovalId = shallowRef<string | null>(null)

  const count = computed(() => items.value.length)
  const isFull = computed(() => items.value.length >= FAVORITES_MAX)
  const isEmpty = computed(() => items.value.length === 0)
  const countText = computed(() => toCountText(items.value.length))
  const pendingRemoval = computed(() => items.value.find((f) => f.id === pendingRemovalId.value) ?? null)

  /** 重新自 storage 讀取。 */
  function reload(): void {
    items.value = readItems()
  }

  function byId(id: string): Favorite | undefined {
    return items.value.find((f) => f.id === id)
  }

  function stateOf(q: RouteQuery): FavoriteState {
    return favoriteState(items.value, q)
  }

  /**
   * 寫入：先重讀 storage（其他分頁可能已寫入，以最新 storage 為準），再套用本次操作並寫回；
   * 寫入成功才更新記憶體（FR-053）。apply 回傳失敗原因時不寫入。
   */
  function write(
    apply: (latest: Favorite[]) => { next: Favorite[]; item: Favorite } | FailReason,
  ): FavoriteWriteResult {
    const latest = readItems()
    const r = apply(latest)
    if (typeof r === 'string') {
      items.value = latest
      return { ok: false, reason: r }
    }
    try {
      services().storage.setItem(FAVORITES_STORAGE_KEY, serializeFavorites(r.next))
    } catch {
      return { ok: false, reason: 'writeFailed' }
    }
    items.value = r.next
    return { ok: true, item: r.item }
  }

  /** 新增收藏（FR-050、FR-052、FR-053）。 */
  function add(name: string, query: RouteQuery): FavoriteWriteResult {
    if (!isValidName(name)) return { ok: false, reason: 'invalidName' }
    return write((latest) => {
      if (findFavorite(latest, query)) return 'duplicate'
      if (latest.length >= FAVORITES_MAX) return 'full'
      const now = services().clock.now()
      const item: Favorite = { id: newId(now), name: normalizeName(name), query: { ...query }, createdAt: now.toISOString() }
      return { next: [...latest, item], item }
    })
  }

  /** 改名（FR-051）：同 1–20 字規則。 */
  function rename(id: string, name: string): FavoriteWriteResult {
    if (!isValidName(name)) return { ok: false, reason: 'invalidName' }
    return write((latest) => {
      const cur = latest.find((f) => f.id === id)
      if (!cur) return 'notFound'
      const item: Favorite = { ...cur, name: normalizeName(name) }
      return { next: latest.map((f) => (f.id === id ? item : f)), item }
    })
  }

  /** 要求刪除（開啟確認）。 */
  function askRemove(id: string): void {
    pendingRemovalId.value = byId(id) ? id : null
  }

  function cancelRemove(): void {
    pendingRemovalId.value = null
  }

  /** 確定刪除；寫入失敗時不刪、保持確認中並回傳失敗。 */
  function confirmRemove(): FavoriteWriteResult {
    const id = pendingRemovalId.value
    if (id === null) return { ok: false, reason: 'notFound' }
    const res = write((latest) => {
      const cur = latest.find((f) => f.id === id)
      if (!cur) return 'notFound'
      return { next: latest.filter((f) => f.id !== id), item: cur }
    })
    if (res.ok || res.reason === 'notFound') pendingRemovalId.value = null
    return res
  }

  return {
    items,
    count,
    isFull,
    isEmpty,
    countText,
    pendingRemovalId,
    pendingRemoval,
    reload,
    byId,
    stateOf,
    add,
    rename,
    askRemove,
    cancelRemove,
    confirmRemove,
  }
})
