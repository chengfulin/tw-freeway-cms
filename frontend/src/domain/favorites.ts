/**
 * 收藏（常用路段）純函式（data-model §3.1、§3.6；FR-050～FR-053、G-4）。無執行期依賴。
 * - 同一筆判定（FR-052）：ic 雙向 {from,to} 無序相等；ic 非雙向有序相等；km 的 highway、direction 相等且 {a,b} 無序相等。
 * - 預設名稱／條件文案重用 route.ts `routeLabel`（FR-050）。主資料（Highway）取不到時降級（FR-054，常用路段列表仍可用）：
 *   國道簡稱改以「國 <id>」；ic 雙向與里程查詢可純由查詢條件算出完整文案；ic 非雙向的方向需交流道里程，省略方向
 *   （如「國 3 木柵→安坑」）。
 * - 讀取：整體無法解析 → 0 筆；items 個別不通過 schema 者丟棄，保留其餘前 10 筆（FR-053、AC-S7）。
 * - schema 版本（003 FR-038）：無版本欄位視為第 0 版，依 `MIGRATIONS` 遷移到 `FAVORITES_VERSION`；高於現行視同無法解析。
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

/** 結果頁收藏按鈕狀態：saved＝已收藏（aria-disabled，可聚焦，003 FR-037）；full＝滿 10 筆（disabled＋fav-hint）；ok＝可收藏。 */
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

/** 單筆 schema 驗證、id 去重，保留前 10 筆（001 FR-053、D-9）。 */
function collectFavorites(items: readonly unknown[]): Favorite[] {
  const out: Favorite[] = []
  const ids = new Set<string>()
  for (const it of items) {
    const f = parseFavorite(it)
    if (!f || ids.has(f.id)) continue
    ids.add(f.id)
    out.push(f)
    if (out.length >= FAVORITES_MAX) break
  }
  return out
}

/**
 * 第 0 版（無版本欄位）→ 第 1 版（data-model §5）：`name` 去前後空白（空或 > 20 字由 parseFavorite 判壞筆）；
 * 缺 `id` 補 `fav-<序號>`（序號＝原陣列位置 +1）；缺 `createdAt` 補遷移當下時間（`now`，由呼叫端自注入時鐘取得）。非物件原樣留給 parseFavorite 丟棄。
 */
function migrateV0toV1(items: unknown[], now: Date): unknown[] {
  const createdAt = now.toISOString()
  return items.map((it, i) => {
    if (!isObj(it)) return it
    return {
      ...it,
      id: isNonEmptyString(it.id) ? it.id : `fav-${i + 1}`,
      name: typeof it.name === 'string' ? it.name.trim() : it.name,
      createdAt: typeof it.createdAt === 'string' ? it.createdAt : createdAt,
    }
  })
}

/** 版本遷移表：`MIGRATIONS[v]` 把第 v 版 items 轉為第 v+1 版（FR-038）。 */
export const MIGRATIONS: Record<number, (items: unknown[], now: Date) => unknown[]> = {
  0: migrateV0toV1,
}

const UNPARSEABLE = (): { items: Favorite[]; migrated: boolean } => ({ items: [], migrated: false })

/**
 * 讀取 localStorage 原始值並依版本遷移（FR-038；data-model §5）。皆不拋錯：
 * - `null`、`JSON.parse` 失敗、`version` 非整數／負數／高於現行、無 `items` 陣列 → 整體無法解析：0 筆、`migrated=false`（不回寫）。
 * - 陣列、或物件無 `version` 有 `items` → 第 0 版；`version` 介於 0 與現行之間 → 該版；依序遷移到現行，`migrated=true`（呼叫端回寫）。
 * - `version === FAVORITES_VERSION` → 直接解析（0.2.0 實際格式，不回寫）。
 * 之後逐筆驗證：壞筆與重複 id 丟棄，保留其餘前 10 筆（001 FR-053、D-9）。
 * `now`：遷移補 `createdAt` 用的時間；store 傳注入時鐘 `services().clock.now()`。
 */
export function parseFavoritesVersioned(raw: string | null, now: Date = new Date()): { items: Favorite[]; migrated: boolean } {
  if (raw === null) return UNPARSEABLE()
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return UNPARSEABLE()
  }
  let version: number
  let items: unknown[]
  if (Array.isArray(data)) {
    version = 0
    items = data
  } else if (isObj(data) && Array.isArray(data.items)) {
    if (!('version' in data)) version = 0
    else if (typeof data.version === 'number' && Number.isInteger(data.version) && data.version >= 0) version = data.version
    else return UNPARSEABLE()
    items = data.items
  } else {
    return UNPARSEABLE()
  }
  if (version > FAVORITES_VERSION) return UNPARSEABLE()
  const migrated = version < FAVORITES_VERSION
  for (let v = version; v < FAVORITES_VERSION; v++) {
    const step = MIGRATIONS[v]
    if (!step) return UNPARSEABLE()
    items = step(items, now)
  }
  return { items: collectFavorites(items), migrated }
}

/** 讀取 localStorage 原始值（FR-053；保留 0.2.0 簽名）：同 `parseFavoritesVersioned(raw).items`。 */
export function parseFavorites(raw: string | null): Favorite[] {
  return parseFavoritesVersioned(raw).items
}

export function serializeFavorites(items: readonly Favorite[]): string {
  return JSON.stringify({ version: FAVORITES_VERSION, items })
}
