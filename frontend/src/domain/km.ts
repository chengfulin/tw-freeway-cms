/**
 * 里程子模式（data-model §3.1 km RouteQuery、§3.2 HomeForm km 欄位；FR-025～FR-029）。純函式，無執行期依賴。
 * - `sanitizeKm`：只接受數字與小數點、輸入當下即截到小數一位（FR-026）。
 * - 範圍 [minKm, maxKm]（主資料；國 5 為 0–54.2，FR-027）；超出時欄位錯誤文字在離開欄位（touched）後才顯示，
 *   查詢按鈕則在輸入當下即不可按。
 * - 最近交流道對照（FR-028）。
 * - 引導文字依序：請先選擇國道 → 請選擇方向 → 請填入起點與終點里程 → 里程超出範圍，請修正 → 起迄里程需不同（FR-025、FR-027、FR-029）。
 */
import { directionLabel, num1, round1 } from './format'
import type { KmRouteQuery } from './route'
import type { Direction, Highway, HighwayId } from './types'

export interface KmForm {
  highway: HighwayId | ''
  direction: Direction | ''
  /** 輸入框字串（已 sanitize） */
  a: string
  b: string
  /** 離開欄位後才顯示紅框與範圍文字（FR-027） */
  touchedA: boolean
  touchedB: boolean
}

export const KM_HINT = {
  noHighway: '請先選擇國道',
  noDirection: '請選擇方向',
  noEndpoints: '請填入起點與終點里程',
  outOfRange: '里程超出範圍，請修正',
  same: '起迄里程需不同',
} as const

/** 輸入框最長字元數（同 Prototype）。 */
const MAX_LEN = 7

export function emptyKmForm(highway: HighwayId | '' = ''): KmForm {
  return { highway, direction: '', a: '', b: '', touchedA: false, touchedB: false }
}

/** 只留數字與第一個小數點，小數只留一位（12.345 → 12.3、1a2 → 12、1.2.3 → 1.2）。 */
export function sanitizeKm(raw: string): string {
  let v = raw.replace(/[^\d.]/g, '')
  const i = v.indexOf('.')
  if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, 1)
  return v.slice(0, MAX_LEN)
}

/** 輸入框字串 → 里程；空字串或只有小數點為 null。 */
export function parseKm(s: string): number | null {
  if (s === '' || s === '.') return null
  const n = Number.parseFloat(s)
  return Number.isNaN(n) ? null : round1(n)
}

export function kmInRange(hw: Highway, km: number): boolean {
  return km >= hw.minKm && km <= hw.maxKm
}

/** 「超出國道 5 號里程範圍（0–54.2K）」（FR-027；範圍由主資料動態產生）。 */
export function kmRangeError(hw: Highway): string {
  return `超出${hw.label}里程範圍（${num1(hw.minKm)}–${num1(hw.maxKm)}K）`
}

/** 里程 → 0.1 公里整數（避免浮點相減使等距判斷失準，如 |14.9−22.6| ≠ |30.3−22.6|）。 */
const tenths = (km: number): number => Math.round(km * 10)

/**
 * 最近的交流道名稱（001 FR-028、003 FR-007）：以 0.1 公里整數比絕對距離；候選含系統交流道與國道端點；
 * 等距取里程較小者（升冪＋嚴格 `<`）。無交流道為 null。
 */
export function nearestInterchange(hw: Highway, km: number): string | null {
  const t = tenths(km)
  let best: string | null = null
  let bestD = Infinity
  for (const x of [...hw.interchanges].sort((p, q) => p.km - q.km)) {
    const d = Math.abs(tenths(x.km) - t)
    if (d < bestD) {
      bestD = d
      best = x.name
    }
  }
  return best
}

export interface KmFieldHelp {
  text: string
  /** 紅框＋錯誤文字 */
  bad: boolean
}

/** 欄位下方說明：範圍內為「最近交流道：坪林」；超出且已離開欄位為範圍錯誤；其餘空白。 */
export function kmFieldHelp(hw: Highway | undefined, value: string, touched: boolean): KmFieldHelp {
  const v = parseKm(value)
  if (!hw || v === null) return { text: '', bad: false }
  if (!kmInRange(hw, v)) return touched ? { text: kmRangeError(hw), bad: true } : { text: '', bad: false }
  const name = nearestInterchange(hw, v)
  return { text: name ? `最近交流道：${name}` : '', bad: false }
}

/** 方向選項（FR-025）：依國道主資料，國 2 為東向／西向，其餘北向／南向；未選國道時以北向／南向佔位。 */
export function kmDirectionOptions(hw: Highway | undefined): { value: Direction; label: string }[] {
  const dirs: Direction[] = hw ? [...hw.directions] : ['N', 'S']
  return dirs.map((d) => ({ value: d, label: directionLabel(d) }))
}

/** 查詢按鈕下方引導文字；可查詢時為空字串。 */
export function kmHint(hw: Highway | undefined, f: KmForm): string {
  if (!f.highway || !hw) return KM_HINT.noHighway
  if (!f.direction || !hw.directions.includes(f.direction)) return KM_HINT.noDirection
  const a = parseKm(f.a)
  const b = parseKm(f.b)
  if (a === null || b === null) return KM_HINT.noEndpoints
  if (!kmInRange(hw, a) || !kmInRange(hw, b)) return KM_HINT.outOfRange
  if (a === b) return KM_HINT.same
  return ''
}

/** 引導文字是否為警示（超出範圍、起迄相同）。 */
export function kmHintWarn(hint: string): boolean {
  return hint === KM_HINT.outOfRange || hint === KM_HINT.same
}

/** 可查詢時的里程查詢條件（一位小數，保留輸入的起迄順序）；否則 null。 */
export function kmQuery(hw: Highway | undefined, f: KmForm): KmRouteQuery | null {
  if (!hw || kmHint(hw, f) || !f.highway || !f.direction) return null
  const a = parseKm(f.a)
  const b = parseKm(f.b)
  if (a === null || b === null) return null
  return { mode: 'km', highway: f.highway, direction: f.direction, a, b }
}

/** 由查詢條件還原表單（FR-024；touched 歸零）。 */
export function kmFormFromQuery(q: KmRouteQuery): KmForm {
  return { highway: q.highway, direction: q.direction, a: num1(q.a), b: num1(q.b), touchedA: false, touchedB: false }
}
