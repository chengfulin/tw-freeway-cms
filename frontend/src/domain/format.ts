/**
 * 顯示格式純函式（FR-009、FR-011、FR-018）。時間一律以台灣時區（Asia/Taipei，UTC+8、無日光節約）呈現。
 */
import type { Direction, Level } from './types'

const DIRECTION_LABEL: Readonly<Record<Direction, string>> = { N: '北向', S: '南向', E: '東向', W: '西向' }

export function directionLabel(d: Direction): string {
  return DIRECTION_LABEL[d]
}

export function levelLabel(l: Level): string {
  if (l === 'surface') return '平面'
  if (l === 'elevated') return '高架'
  return ''
}

/** 四捨五入到 0.1。 */
export function round1(x: number): number {
  return Math.round(x * 10) / 10
}

/** 四捨五入到 0.1 並去掉多餘的 0（96 → "96"、31.25 → "31.3"）。 */
export function num1(x: number): string {
  return String(round1(x))
}

/** 「31.2K」「96K」 */
export function formatKm(x: number): string {
  return `${num1(x)}K`
}

/** 固定一位小數：「105.0K」（看板位置、目前位置）。 */
export function formatKmFixed(x: number): string {
  return `${round1(x).toFixed(1)}K`
}

/** 依行進順序的里程起迄：「106–100K」；起迄相同時單點「32K」。 */
export function formatKmRange(from: number, to: number): string {
  if (round1(from) === round1(to)) return formatKm(from)
  return `${num1(from)}–${num1(to)}K`
}

/** 去重後的最近交流道名稱（依起迄順序）。 */
export function nearNames(e: { nearFrom: string | null; nearTo: string | null }): string[] {
  const out: string[] = []
  for (const n of [e.nearFrom, e.nearTo]) if (n && !out.includes(n)) out.push(n)
  return out
}

/** 事件位置「里程起迄＋最近交流道」，例「31–34K（安坑–中和）」（FR-018）。 */
export function formatPosition(e: { kmFrom: number; kmTo: number; nearFrom: string | null; nearTo: string | null }): string {
  const names = nearNames(e)
  const range = formatKmRange(e.kmFrom, e.kmTo)
  return names.length ? `${range}（${names.join('–')}）` : range
}

const MINUTE_MS = 60_000
const TAIPEI_OFFSET_MS = 8 * 60 * MINUTE_MS

/** ageMin = floor((now − dataTime)/60s)，不足 1 分鐘（含負值）為 0。 */
export function ageMin(now: Date, dataTime: Date): number {
  return Math.max(0, Math.floor((now.getTime() - dataTime.getTime()) / MINUTE_MS))
}

/** 「08:43」（Asia/Taipei）。 */
export function formatClockTaipei(t: Date): string {
  const d = new Date(t.getTime() + TAIPEI_OFFSET_MS)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

/** 頁首資料時間（不含「資料時間 」前綴）：「08:43（2 分鐘前）」；從未取得為「—」（FR-011）。 */
export function dataTimeText(dataTime: Date | null, now: Date): string {
  if (!dataTime) return '—'
  return `${formatClockTaipei(dataTime)}（${ageMin(now, dataTime)} 分鐘前）`
}
