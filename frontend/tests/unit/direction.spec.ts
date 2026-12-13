import { describe, expect, it } from 'vitest'
import {
  DEC_DIR,
  HEADING_DEC_MIN_DEG,
  HEADING_INC_MAX_DEG,
  INC_DIR,
  MIN_DISPLACEMENT_KM,
  bearingDiff,
  directionFromDisplacement,
  directionFromHeading,
} from '@/domain/direction'
import { locate } from '@/domain/geometry'
import type { Direction, HighwayId, Polyline } from '@/domain/types'
import expected from './fixtures/legacy_geometry_expected.json'

// T065：方向判定（FR-030；research R-3 g：方位差 ≤ 60° 遞增、≥ 120° 遞減，其餘視為無方位角；位移門檻 0.1 km）

describe('constants', () => {
  it('thresholds', () => {
    expect(HEADING_INC_MAX_DEG).toBe(60)
    expect(HEADING_DEC_MIN_DEG).toBe(120)
    expect(MIN_DISPLACEMENT_KM).toBe(0.1)
  })
  it('increasing-km directions (data-model §1 INC_DIR); 國 2 uses E/W', () => {
    expect(INC_DIR).toEqual({ '1': 'S', '2': 'E', '3': 'S', '5': 'S' })
    expect(DEC_DIR).toEqual({ '1': 'N', '2': 'W', '3': 'N', '5': 'N' })
  })
})

describe('heading vs polyline bearing', () => {
  it('bearingDiff wraps around 360', () => {
    expect(bearingDiff(350, 10)).toBeCloseTo(20)
    expect(bearingDiff(10, 350)).toBeCloseTo(20)
    expect(bearingDiff(0, 180)).toBeCloseTo(180)
    expect(bearingDiff(90, 90)).toBe(0)
  })
  it('≤ 60° → increasing direction', () => {
    expect(directionFromHeading('3', 207.9, 207.9)).toBe('S')
    expect(directionFromHeading('3', 207.9 + 60, 207.9)).toBe('S')
    expect(directionFromHeading('3', 207.9 - 60, 207.9)).toBe('S')
  })
  it('≥ 120° → decreasing direction', () => {
    expect(directionFromHeading('3', 27.9, 207.9)).toBe('N')
    expect(directionFromHeading('3', 207.9 + 120, 207.9)).toBe('N')
    expect(directionFromHeading('1', 10, 200)).toBe('N')
  })
  it('between 60° and 120° → treated as no heading (null)', () => {
    expect(directionFromHeading('3', 207.9 + 61, 207.9)).toBeNull()
    expect(directionFromHeading('3', 207.9 + 90, 207.9)).toBeNull()
    expect(directionFromHeading('3', 207.9 - 119, 207.9)).toBeNull()
  })
  it('國 2 is E/W', () => {
    expect(directionFromHeading('2', 100, 100)).toBe('E')
    expect(directionFromHeading('2', 280, 100)).toBe('W')
  })
})

describe('two-fix displacement (≥ 0.1 km)', () => {
  it('increasing km → INC, decreasing → DEC', () => {
    expect(directionFromDisplacement('3', 31.2, 31.35)).toBe('S')
    expect(directionFromDisplacement('3', 31.35, 31.2)).toBe('N')
    expect(directionFromDisplacement('5', 10, 9.9)).toBe('N')
  })
  it('exactly 0.1 km decides (float tolerant)', () => {
    expect(directionFromDisplacement('3', 31.2, 31.3)).toBe('S')
    expect(directionFromDisplacement('1', 0.3, 0.2)).toBe('N')
  })
  it('under 0.1 km cannot decide', () => {
    expect(directionFromDisplacement('3', 31.2, 31.25)).toBeNull()
    expect(directionFromDisplacement('3', 31.2, 31.2)).toBeNull()
    expect(directionFromDisplacement('3', 31.2, 31.11)).toBeNull()
  })
  it('國 2 is E/W', () => {
    expect(directionFromDisplacement('2', 9, 10)).toBe('E')
    expect(directionFromDisplacement('2', 10, 9)).toBe('W')
  })

  // 以差分期望檔的合成線形驗證：情境 fix1 → fix2（0.15 km）判得出、fix2_short（0.05 km）判不出
  const lines: Polyline[] = (expected as unknown as { lines: { road: string; dir: string; elevated: boolean; pts: [number, number, number][] }[] }).lines.map(
    (l) => ({ highway: l.road as HighwayId, direction: l.dir as Direction, elevated: l.elevated, points: l.pts }),
  )
  const pt = (id: string) => {
    const c = (expected as unknown as { cases: { id: string; lat: number; lon: number }[] }).cases.find((x) => x.id === id)
    if (!c) throw new Error(id)
    return c
  }
  const kmOn = (id: string, road: HighwayId) => {
    const p = pt(id)
    return (locate(lines, p.lat, p.lon, road)[0] as { km: number }).km
  }
  it('scenario A fix1 → fix2 is southbound; fix1 → fix2_short undecided', () => {
    expect(directionFromDisplacement('3', kmOn('SCN:A:fix1', '3'), kmOn('SCN:A:fix2', '3'))).toBe('S')
    expect(directionFromDisplacement('3', kmOn('SCN:A:fix1', '3'), kmOn('SCN:A:fix2_short', '3'))).toBeNull()
  })
  it('scenario A reverse order is northbound', () => {
    expect(directionFromDisplacement('3', kmOn('SCN:A:fix2', '3'), kmOn('SCN:A:fix1', '3'))).toBe('N')
  })
})
