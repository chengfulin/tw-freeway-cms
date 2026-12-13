import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { FakeApi, loadSnapshot } from '../fakes/fakeApi'
import { FakeClock } from '@/services/fakes/fakeClock'
import { FakeGeolocation, SCENARIO_POINTS } from '@/services/fakes/fakeGeolocation'
import { resetServices, setServices } from '@/services/registry'
import { useLocateStore } from '@/stores/locate'
import type { LocatedState } from '@/domain/locateMachine'
import type { GeometryResponse } from '@/domain/types'

// T070：FR-057 跨國道重判方向（R-8 #3：判不出 → pickDirection 並停止自動更新、重新定位與播報）

let geo: FakeGeolocation

beforeEach(() => {
  setActivePinia(createPinia())
  geo = new FakeGeolocation({ scenario: 'A', heading: true })
  setServices({ api: new FakeApi(), clock: new FakeClock(), geolocation: geo })
})
afterEach(() => resetServices())

function located(store: ReturnType<typeof useLocateStore>): LocatedState {
  const s = store.state
  if (s.kind !== 'located') throw new Error(`not located: ${s.kind}`)
  return s
}

/** 國 1 南向折線上里程 km 的座標（錨點線性內插）。 */
function onHighway1(km: number): { lat: number; lon: number } {
  const line = loadSnapshot<GeometryResponse>('geometry').lines.find((l) => l.highway === '1' && l.direction === 'S' && !l.elevated)
  if (!line) throw new Error('no line')
  for (let i = 0; i + 1 < line.points.length; i++) {
    const a = line.points[i] as [number, number, number]
    const b = line.points[i + 1] as [number, number, number]
    if (a[0] <= km && km <= b[0]) {
      const t = (km - a[0]) / (b[0] - a[0])
      return { lat: a[1] + t * (b[1] - a[1]), lon: a[2] + t * (b[2] - a[2]) }
    }
  }
  throw new Error('km out of range')
}

async function locatedOn3() {
  const store = useLocateStore()
  await store.start()
  expect(located(store).pos.highway).toBe('3')
  return store
}

describe('same highway keeps the determined direction', () => {
  it('heading pointing the other way does not flip direction', async () => {
    const store = await locatedOn3()
    const [lat, lon] = SCENARIO_POINTS.A.fix2
    geo.setSteps([{ kind: 'fix', lat, lon, heading: (SCENARIO_POINTS.A.bearing + 180) % 360, speed: 20 }])
    await store.relocate()
    expect(located(store).pos.direction).toBe('S')
  })
  it('moving backwards (km decreasing) keeps direction', async () => {
    const store = await locatedOn3()
    geo.setSteps([{ kind: 'along', dkm: -0.5 }])
    await store.relocate()
    expect(located(store).pos.direction).toBe('S')
    expect(located(store).pos.km).toBeCloseTo(30.7, 1)
  })
})

describe('another highway: re-judge direction', () => {
  it('with heading → by heading (國 1 南向, overlap)', async () => {
    const store = await locatedOn3()
    geo.setSteps([{ kind: 'along', scenario: 'D', dkm: 0, heading: true }])
    const r = await store.relocate()
    expect(r.effects).toEqual([])
    const s = located(store)
    expect(s.pos.highway).toBe('1')
    expect(s.pos.direction).toBe('S')
    expect(s.pos.nearName).toBe('五股')
    expect(s.pos.overlap).toBe(true)
    expect(s.offRoadStreak).toBe(0)
    expect(s.locFailedSince).toBeNull()
  })
  it('with heading opposite → 北向', async () => {
    const store = await locatedOn3()
    const [lat, lon] = SCENARIO_POINTS.D.fix1
    geo.setSteps([{ kind: 'fix', lat, lon, heading: (SCENARIO_POINTS.D.bearing + 180) % 360, speed: 20 }])
    await store.relocate()
    expect(located(store).pos.direction).toBe('N')
  })
  it('without heading → displacement from the previous valid fix (projected on the new highway)', async () => {
    // 上一個有效定位：國 3 情境 A（投影到國 1 約 29.5K）→ 國 1 34.5K：里程遞增 → 南向
    const store = await locatedOn3()
    geo.setSteps([{ kind: 'along', scenario: 'D', dkm: 0 }])
    await store.relocate()
    expect(located(store).pos.direction).toBe('S')
  })
  it('without heading, decreasing → 北向', async () => {
    // 上一個有效定位：國 3 情境 I（投影到國 1 約 37.5K）→ 國 1 34.5K
    geo.setSteps([{ kind: 'along', scenario: 'I', dkm: 0, heading: true }])
    const store = await locatedOn3()
    geo.setSteps([{ kind: 'along', scenario: 'D', dkm: 0 }])
    await store.relocate()
    expect(located(store).pos.direction).toBe('N')
  })
  it('undecidable → pickDirection with stopCycle; pick → located on the new highway', async () => {
    const store = await locatedOn3()
    // 國 1 上、與上一個有效定位（投影約 29.49K）里程差 < 0.1 km
    const p = onHighway1(29.5)
    geo.setSteps([{ kind: 'fix', lat: p.lat, lon: p.lon }])
    const r = await store.relocate()
    expect(r.effects).toEqual([{ type: 'stopCycle' }])
    const s = store.state
    expect(s.kind).toBe('pickDirection')
    if (s.kind !== 'pickDirection') return
    expect(s.highway).toBe('1')
    expect(s.km).toBeCloseTo(29.5, 1)
    expect(store.isLocated).toBe(false)
    expect(store.determinedHighway).toBe('1')
    // 已離開結果頁：之後的 relocate 不取位
    const calls = geo.calls
    await store.relocate()
    expect(geo.calls).toBe(calls)
    store.pickDirection('N')
    const l = located(store)
    expect(l.pos.highway).toBe('1')
    expect(l.pos.direction).toBe('N')
    expect(l.pos.overlap).toBe(true)
  })
})
