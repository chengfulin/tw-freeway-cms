/**
 * 行進方向判定（FR-030；research R-3 g、R-7）。純函式。
 * - 有方位角：與折線（里程遞增方向）方位差 ≤ 60° 為里程遞增方向、≥ 120° 為遞減，其餘視為無方位角（null）。
 * - 無方位角：兩次定位投影里程差 ≥ 0.1 km 判方向，不足判不出（null）。
 */
import type { Direction, HighwayId } from './types'

/** 里程遞增方向（data-model §1 INC_DIR；移植舊檔）。 */
export const INC_DIR: Readonly<Record<HighwayId, Direction>> = { '1': 'S', '2': 'E', '3': 'S', '5': 'S' }
/** 里程遞減方向。 */
export const DEC_DIR: Readonly<Record<HighwayId, Direction>> = { '1': 'N', '2': 'W', '3': 'N', '5': 'N' }

export const HEADING_INC_MAX_DEG = 60
export const HEADING_DEC_MIN_DEG = 120
/** 方向判定位移門檻（km，投影里程差）。 */
export const MIN_DISPLACEMENT_KM = 0.1

/** 浮點容差：0.1 km 的位移在里程相減後可能略小於 0.1。 */
const EPS = 1e-9

/** 兩方位角的夾角（0–180 度）。 */
export function bearingDiff(a: number, b: number): number {
  const d = (((a - b + 180) % 360) + 360) % 360
  return Math.abs(d - 180)
}

/** 以方位角判定方向；夾角介於 60°–120° 視為無方位角（null）。 */
export function directionFromHeading(highway: HighwayId, heading: number, lineBearing: number): Direction | null {
  const diff = bearingDiff(heading, lineBearing)
  if (diff <= HEADING_INC_MAX_DEG + EPS) return INC_DIR[highway]
  if (diff >= HEADING_DEC_MIN_DEG - EPS) return DEC_DIR[highway]
  return null
}

/** 以兩次定位的投影里程差判定方向；位移 < 0.1 km 判不出（null）。 */
export function directionFromDisplacement(highway: HighwayId, prevKm: number, curKm: number): Direction | null {
  const delta = curKm - prevKm
  if (Math.abs(delta) < MIN_DISPLACEMENT_KM - EPS) return null
  return delta > 0 ? INC_DIR[highway] : DEC_DIR[highway]
}

/** 方向是否為里程遞增方向。 */
export function isIncreasing(highway: HighwayId, d: Direction): boolean {
  return INC_DIR[highway] === d
}
