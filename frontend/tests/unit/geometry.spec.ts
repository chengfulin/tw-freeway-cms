import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  OFF_ROAD_M,
  distM,
  isOffRoad,
  locate,
  locateOnFreeway,
  nearestInterchangeName,
  project,
} from '@/domain/geometry'
import { makePosition } from '@/domain/locateMachine'
import { positionText } from '@/domain/ahead'
import type { Direction, Highway, HighwayId, HighwaysResponse, Polyline } from '@/domain/types'
import { loadSnapshot } from '../fakes/fakeApi'
import expected from './fixtures/legacy_geometry_expected.json'

// T064：project／locate 對舊工具 freeway_cms.py 的差分（research R-3、R-5；缺期望檔即 import 失敗、不 skip）

interface LegacyLine {
  road: string
  elevated: boolean
  dir: string
  pts: [number, number, number][]
}
interface LegacyLocate {
  road: string
  km: number
  offset_m: number
  _bearing: number
  _levels: boolean[]
}
interface LegacyCase {
  id: string
  lat: number
  lon: number
  locate: LegacyLocate[]
  locate_road_filter: Record<string, LegacyLocate[]>
  project: { line: number; result: [number, number, number] }[]
}

const legacy = expected as unknown as { lines: LegacyLine[]; cases: LegacyCase[] }
const lines: Polyline[] = legacy.lines.map((l) => ({
  highway: l.road as HighwayId,
  direction: l.dir as Direction,
  elevated: l.elevated,
  points: l.pts,
}))
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
const caseOf = (id: string): LegacyCase => {
  const c = legacy.cases.find((x) => x.id === id)
  if (!c) throw new Error(`no case ${id}`)
  return c
}

function expectSameLocate(actual: ReturnType<typeof locate>, want: LegacyLocate[]) {
  expect(actual.map((r) => r.highway)).toEqual(want.map((r) => r.road))
  actual.forEach((r, i) => {
    const w = want[i] as LegacyLocate
    expect(r.km).toBeCloseTo(w.km, 6)
    expect(r.offsetM).toBeCloseTo(w.offset_m, 4)
    expect(r.bearing).toBeCloseTo(w._bearing, 6)
    expect(r.levels).toEqual(w._levels)
  })
}

describe('legacy differential: project (research R-3)', () => {
  it('fixture has cases', () => {
    expect(legacy.cases.length).toBeGreaterThan(30)
    expect(legacy.lines.length).toBe(10)
  })
  for (const c of legacy.cases) {
    it(`project ${c.id}`, () => {
      for (const p of c.project) {
        const r = project(lines[p.line] as Polyline, c.lat, c.lon)
        expect(r.offsetM).toBeCloseTo(p.result[0], 4)
        expect(r.km).toBeCloseTo(p.result[1], 6)
        expect(r.bearing).toBeCloseTo(p.result[2], 6)
      }
    })
  }
})

describe('legacy differential: locate (research R-3)', () => {
  for (const c of legacy.cases) {
    it(`locate ${c.id}`, () => {
      expectSameLocate(locate(lines, c.lat, c.lon), c.locate)
      for (const [road, want] of Object.entries(c.locate_road_filter)) {
        expectSameLocate(locate(lines, c.lat, c.lon, road as HighwayId), want)
      }
    })
  }
})

describe('off-road threshold 150 m (FR-034, HO Q10)', () => {
  it('constant', () => {
    expect(OFF_ROAD_M).toBe(150)
    expect(isOffRoad(150)).toBe(false)
    expect(isOffRoad(150.01)).toBe(true)
  })
  it('scenario off-road points (~200 m) and far points are off road', () => {
    for (const id of ['SCN:A:off200', 'SCN:C:off200', 'SCN:D:off200', 'SCN:I:off200', 'OFF:3:43.0:1000', 'FAR:taipei101']) {
      const c = caseOf(id)
      expect(locateOnFreeway(lines, c.lat, c.lon), id).toBeNull()
    }
  })
  it('scenario positions are on road', () => {
    const c = caseOf('SCN:A:fix1')
    const m = locateOnFreeway(lines, c.lat, c.lon)
    expect(m?.highway).toBe('3')
    expect(m?.offsetM).toBeLessThan(OFF_ROAD_M)
  })
})

describe('scenario positions (AC-06, AC-P10)', () => {
  function posTextOf(id: string, dir: Direction): string {
    const c = caseOf(id)
    const m = locateOnFreeway(lines, c.lat, c.lon)
    if (!m) throw new Error('off road')
    const h = hw(m.highway)
    return positionText(makePosition(h, dir, m.km), h)
  }
  it('scenario A → 國 3 約 31.2K（安坑附近）', () => {
    expect(posTextOf('SCN:A:fix1', 'S')).toBe('國 3 南向 約 31.2K（安坑附近）')
  })
  it('scenario I → 約 40.0K（土城附近）', () => {
    expect(posTextOf('SCN:I:fix1', 'S')).toBe('國 3 南向 約 40.0K（土城附近）')
  })
  it('nearest interchange excludes 轉接道／高架 names (near_places)', () => {
    const ics = [
      { name: '五股轉接道', km: 33.0 },
      { name: '五股', km: 33.3 },
      { name: '高架起點', km: 12.0 },
      { name: '汐止', km: 10.5 },
    ]
    expect(nearestInterchangeName(ics, 33.0)).toBe('五股')
    expect(nearestInterchangeName(ics, 12.0)).toBe('汐止')
    expect(nearestInterchangeName([], 1)).toBe('')
  })
})

describe('property: points on a polyline project at ~0 m (fast-check)', () => {
  it('any point on any anchor segment (gap ≤ 5 km)', () => {
    const segs: { line: Polyline; i: number }[] = []
    lines.forEach((line) => {
      for (let i = 0; i + 1 < line.points.length; i++) {
        const a = line.points[i] as [number, number, number]
        const b = line.points[i + 1] as [number, number, number]
        if (b[0] - a[0] <= 5) segs.push({ line, i })
      }
    })
    fc.assert(
      fc.property(fc.integer({ min: 0, max: segs.length - 1 }), fc.double({ min: 0, max: 1, noNaN: true }), (si, t) => {
        const { line, i } = segs[si] as { line: Polyline; i: number }
        const a = line.points[i] as [number, number, number]
        const b = line.points[i + 1] as [number, number, number]
        const lat = a[1] + t * (b[1] - a[1])
        const lon = a[2] + t * (b[2] - a[2])
        const r = project(line, lat, lon)
        expect(r.offsetM).toBeLessThan(0.01)
        expect(r.km).toBeGreaterThanOrEqual(a[0] - 1e-6)
        expect(r.km).toBeLessThanOrEqual(b[0] + 1e-6)
      }),
    )
  })
  it('distM is symmetric and zero on identical points', () => {
    expect(distM(25, 121, 25, 121)).toBe(0)
    expect(distM(25, 121, 25.001, 121.001)).toBeCloseTo(distM(25.001, 121.001, 25, 121), 9)
  })
})
