/**
 * 座標 → 國道里程（research R-3、R-5；移植舊 freeway_cms.py 的 dist_m／project／locate，差分測試把關）。
 * 純函式，座標不出瀏覽器（FR-007）。另含 150 m 離道判定、最近交流道（near_places 規則）與平面／高架重疊判定（FR-060）。
 */
import type { HighwayId, Interchange, Polyline } from './types'

/** 距主線超過此距離（公尺）判定不在國道上（FR-034、HO Q10）。 */
export const OFF_ROAD_M = 150

/** 錨點間隔超過此里程（km）不內插（舊 project）。 */
const MAX_ANCHOR_GAP_KM = 5
/** 同國道兩層折線皆在此距離內時列入 levels（舊 locate 的 _levels）。 */
const LEVEL_NEAR_M = 100
const EARTH_R_M = 6371000
const KY = 110540

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
/** Python 的 % 語意（結果與除數同號）。 */
const pmod = (a: number, n: number) => ((a % n) + n) % n

/** 兩點近似距離（公尺；舊 dist_m）。 */
export function distM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const x = rad(lon2 - lon1) * Math.cos(rad((lat1 + lat2) / 2))
  const y = rad(lat2 - lat1)
  return Math.hypot(x, y) * EARTH_R_M
}

export interface ProjectResult {
  /** 離折線距離（公尺）；無可內插線段時為 Infinity */
  offsetM: number
  /** 內插里程（km） */
  km: number
  /** 該處里程遞增方向的方位角（度，0–360） */
  bearing: number
}

/** 投影到單條折線（舊 project）。 */
export function project(line: Polyline, lat: number, lon: number): ProjectResult {
  let best: ProjectResult = { offsetM: Infinity, km: 0, bearing: 0 }
  const kx = 111320 * Math.cos(rad(lat))
  const pts = line.points
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as [number, number, number]
    const b = pts[i + 1] as [number, number, number]
    if (b[0] - a[0] > MAX_ANCHOR_GAP_KM) continue
    const ax = (a[2] - lon) * kx
    const ay = (a[1] - lat) * KY
    const bx = (b[2] - lon) * kx
    const by = (b[1] - lat) * KY
    const dx = bx - ax
    const dy = by - ay
    const seg2 = dx * dx + dy * dy
    const t = seg2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / seg2))
    const d = Math.hypot(ax + t * dx, ay + t * dy)
    if (d < best.offsetM) best = { offsetM: d, km: a[0] + t * (b[0] - a[0]), bearing: pmod(deg(Math.atan2(dx, dy)), 360) }
  }
  return best
}

export interface LocateMatch {
  highway: HighwayId
  km: number
  offsetM: number
  /** 最近折線該處的里程遞增方向方位角 */
  bearing: number
  /** 100 m 內的折線層別（false＝平面、true＝高架），已排序 */
  levels: boolean[]
}

/** 每條國道回傳最接近的一個匹配，依距離排序（舊 locate）。highway 給定時只看該國道。 */
export function locate(lines: readonly Polyline[], lat: number, lon: number, highway?: HighwayId): LocateMatch[] {
  const byRoad = new Map<HighwayId, { m: LocateMatch; levels: Set<boolean> }>()
  for (const line of lines) {
    if (highway && line.highway !== highway) continue
    const p = project(line, lat, lon)
    const cur = byRoad.get(line.highway)
    if (!cur || p.offsetM < cur.m.offsetM) {
      const levels = new Set(cur ? cur.levels : [])
      byRoad.set(line.highway, {
        m: { highway: line.highway, km: p.km, offsetM: p.offsetM, bearing: p.bearing, levels: [] },
        levels,
      })
    }
    if (p.offsetM < LEVEL_NEAR_M) byRoad.get(line.highway)?.levels.add(line.elevated)
  }
  return [...byRoad.values()]
    .map(({ m, levels }) => ({ ...m, levels: [...levels].sort((a, b) => Number(a) - Number(b)) }))
    .sort((a, b) => a.offsetM - b.offsetM)
}

/** 距主線是否超過 150 m。 */
export function isOffRoad(offsetM: number): boolean {
  return offsetM > OFF_ROAD_M
}

/** 最接近的國道匹配；距主線 > 150 m（不在國道上）時 null。 */
export function locateOnFreeway(lines: readonly Polyline[], lat: number, lon: number, highway?: HighwayId): LocateMatch | null {
  const best = locate(lines, lat, lon, highway)[0]
  return best && !isOffRoad(best.offsetM) ? best : null
}

const NOT_NEAR_NAME = /轉接道|高架/

/** 里程對應的最近交流道名稱（舊 near_places：排除轉接道、高架；同距取先出現者）；無則空字串。 */
export function nearestInterchangeName(interchanges: readonly Interchange[], km: number): string {
  let best: Interchange | null = null
  for (const x of interchanges) {
    if (NOT_NEAR_NAME.test(x.name)) continue
    if (!best || Math.abs(x.km - km) < Math.abs(best.km - km)) best = x
  }
  return best ? best.name : ''
}

/** 平面／高架重疊段（FR-060、research R-7）：國 1 且里程落在 elevatedRanges 內（含端點）。 */
export function isOverlap(highway: HighwayId, km: number, elevatedRanges: readonly { fromKm: number; toKm: number }[]): boolean {
  if (highway !== '1') return false
  return elevatedRanges.some((r) => km >= Math.min(r.fromKm, r.toKm) && km <= Math.max(r.fromKm, r.toKm))
}
