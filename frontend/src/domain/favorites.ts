/**
 * 收藏（常用路段）純函式（data-model §3.1、§3.6；FR-050～FR-053、G-4）。無執行期依賴。
 * - 同一筆判定（FR-052）：ic 雙向 {from,to} 無序相等；ic 非雙向有序相等；km 的 highway、direction 相等且 {a,b} 無序相等。
 * - 預設名稱／條件文案重用 route.ts `routeLabel`（FR-050）。主資料（Highway）取不到時降級（FR-054，常用路段列表仍可用）：
 *   國道簡稱改以「國 <id>」；ic 雙向與里程查詢可純由查詢條件算出完整文案；ic 非雙向的方向需交流道里程，省略方向
 *   （如「國 3 木柵→安坑」）。
 * - 讀取：整體無法解析 → 0 筆；items 個別不通過 schema 者丟棄，保留其餘前 10 筆（FR-053、AC-S7）。
 */
import { directionLabel, num1 } from './format'
import { routeLabel, type RouteQuery } from './route'
import { HIGHWAY_IDS, type Highway } from './types'

export const FAVORITES_MAX = 10
export const FAVORITE_NAME_MAX = 20
export const FAVORITES_VERSION = 1

export const FAVORITES_EMPTY_TEXT = '查詢路段後可按收藏'
export const FAVORITES_FULL_TEXT = '常用路段已達 10 筆上限，請先刪除'
export const FAVORITE_SAVED_TOAST = '已加入常用路段'
export const FAVORITE_SAVE_FAILED_TEXT = '儲存失敗，請稍後再試'

export interface Favorite {
  id: string
  /** 1–20 字（trim 後） */
  name: string
  query: RouteQuery
  createdAt: string
}

/** 結果頁收藏按鈕狀態：saved＝已收藏（disabled）；full＝滿 10 筆（disabled＋fav-hint）；ok＝可收藏。 */
export type FavoriteState = 'ok' | 'saved' | 'full'

function unorderedEq<T>(a1: T, b1: T, a2: T, b2: T): boolean {
  return (a1 === a2 && b1 === b2) || (a1 === b2 && b1 === a2)
}

/** 同一筆判定（FR-052）。 */
export function sameQuery(x: RouteQuery, y: RouteQuery): boolean {
  if (x.highway !== y.highway) return false
  if (x.mode === 'ic' && y.mode === 'ic') {
    if (x.both !== y.both) return false
    return x.both ? unorderedEq(x.from, x.to, y.from, y.to) : x.from === y.from && x.to === y.to
  }
  if (x.mode === 'km' && y.mode === 'km') {
    return x.direction === y.direction && unorderedEq(x.a, x.b, y.a, y.b)
  }
  return false
}

export function findFavorite(items: readonly Favorite[], q: RouteQuery): Favorite | undefined {
  return items.find((f) => sameQuery(f.query, q))
}

export function favoriteState(items: readonly Favorite[], q: RouteQuery): FavoriteState {
  if (findFavorite(items, q)) return 'saved'
  return items.length >= FAVORITES_MAX ? 'full' : 'ok'
}

/**
 * 查詢條件文案（＝預設名稱，FR-050）：有主資料時即 routeLabel；無主資料時降級（見檔頭）。
 */
export function favoriteLabel(q: RouteQuery, hw?: Highway): string {
  if (hw && hw.id === q.highway) return routeLabel(hw, q)
  const short = `國 ${q.highway}`
  if (q.mode === 'km') {
    return `${short} ${directionLabel(q.direction)} ${num1(Math.min(q.a, q.b))}–${num1(Math.max(q.a, q.b))}K`
  }
  if (q.both) return `${short} 雙向 ${q.from}↔${q.to}`
  return `${short} ${q.from}→${q.to}`
}

/** 預設名稱（FR-050）：同條件文案，超過 20 字時截斷。 */
export function defaultFavoriteName(q: RouteQuery, hw?: Highway): string {
  return favoriteLabel(q, hw).slice(0, FAVORITE_NAME_MAX)
}

/** 名稱正規化：去頭尾空白。 */
export function normalizeName(name: string): string {
  return name.trim()
}

/** 名稱驗證：trim 後 1–20 字。 */
export function isValidName(name: string): boolean {
  const n = normalizeName(name)
  return n.length >= 1 && n.length <= FAVORITE_NAME_MAX
}

export function countText(n: number): string {
  return `${n} / ${FAVORITES_MAX}`
}

/* ---------------- schema（G-4） ---------------- */

const DIRECTIONS: readonly string[] = ['N', 'S', 'E', 'W']

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function isNonEmptyString(x: unknown): x is string {
  return typeof x === 'string' && x.trim().length > 0
}

function isKm(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x) && x >= 0
}

/** RouteQuery schema（不驗主資料）；通過時回傳只含已知欄位的新物件。 */
export function parseRouteQuery(x: unknown): RouteQuery | null {
  if (!isObj(x)) return null
  if (typeof x.highway !== 'string' || !(HIGHWAY_IDS as readonly string[]).includes(x.highway)) return null
  const highway = x.highway as RouteQuery['highway']
  if (x.mode === 'ic') {
    if (!isNonEmptyString(x.from) || !isNonEmptyString(x.to) || x.from === x.to || typeof x.both !== 'boolean') return null
    return { mode: 'ic', highway, from: x.from, to: x.to, both: x.both }
  }
  if (x.mode === 'km') {
    if (typeof x.direction !== 'string' || !DIRECTIONS.includes(x.direction)) return null
    if (!isKm(x.a) || !isKm(x.b) || x.a === x.b) return null
    return { mode: 'km', highway, direction: x.direction as 'N' | 'S' | 'E' | 'W', a: x.a, b: x.b }
  }
  return null
}

/** 單筆收藏 schema；不通過回 null。 */
export function parseFavorite(x: unknown): Favorite | null {
  if (!isObj(x)) return null
  if (!isNonEmptyString(x.id) || typeof x.name !== 'string' || !isValidName(x.name)) return null
  if (typeof x.createdAt !== 'string') return null
  const query = parseRouteQuery(x.query)
  if (!query) return null
  return { id: x.id, name: normalizeName(x.name), query, createdAt: x.createdAt }
}

/**
 * 讀取 localStorage 原始值（FR-053）：null、整體 JSON 解析失敗或外層形狀不符 → []；
 * items 個別不通過 schema 者丟棄（id 重複者只留第一筆），保留其餘前 10 筆。
 */
export function parseFavorites(raw: string | null): Favorite[] {
  if (raw === null) return []
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return []
  }
  if (!isObj(data) || !Array.isArray(data.items)) return []
  const out: Favorite[] = []
  const ids = new Set<string>()
  for (const it of data.items) {
    const f = parseFavorite(it)
    if (!f || ids.has(f.id)) continue
    ids.add(f.id)
    out.push(f)
    if (out.length >= FAVORITES_MAX) break
  }
  return out
}

export function serializeFavorites(items: readonly Favorite[]): string {
  return JSON.stringify({ version: FAVORITES_VERSION, items })
}
