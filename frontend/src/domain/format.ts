/**
 * 顯示格式純函式（FR-009、FR-011、FR-018）。時間一律以台灣時區（Asia/Taipei，UTC+8、無日光節約）呈現。
 */
import type { BannerInfo } from './resultMachine'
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

/** 里程 → 0.1 公里整數（比較、等距判斷用，避免浮點相減失準，如 |14.9−22.6| ≠ |30.3−22.6|）。 */
export function tenths(km: number): number {
  return Math.round(km * 10)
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

type Ranged = { kmFrom: number; kmTo: number }

/** 事件的各段里程（002 R-07）；無 segments 時以事件本身（整體起迄）為一段。 */
export function segmentsOf<T extends Ranged>(e: T & { segments?: readonly T[] }): readonly T[] {
  return e.segments && e.segments.length ? e.segments : [e]
}

/**
 * 事件位置「里程起迄＋最近交流道」，例「31–34K（安坑–中和）」（FR-018）；
 * 多段時各段以「、」相連：「15–17.5K、26–29.5K（坪林–頭城）」（002 R-07）。
 */
export function formatPosition(e: Ranged & { nearFrom: string | null; nearTo: string | null; segments?: readonly Ranged[] }): string {
  const names = nearNames(e)
  const range = segmentsOf<Ranged>(e).map((seg) => formatKmRange(seg.kmFrom, seg.kmTo)).join('、')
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

/** 資料狀態橫幅文案（FR-011／FR-042）：fail「更新失敗，顯示 n 分鐘前的資料」、warn「資料可能過舊」 */
export function bannerText(b: BannerInfo): string {
  return b.tone === 'fail' ? `更新失敗，顯示 ${b.minutes} 分鐘前的資料` : '資料可能過舊'
}
