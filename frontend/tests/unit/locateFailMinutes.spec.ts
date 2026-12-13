import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { FakeApi } from '../fakes/fakeApi'
import { FakeClock } from '@/services/fakes/fakeClock'
import { FakeGeolocation } from '@/services/fakes/fakeGeolocation'
import { resetServices, setServices } from '@/services/registry'
import { useLocateStore } from '@/stores/locate'
import { useResultStore } from '@/stores/result'
import { useUpdateCycle, UPDATE_INTERVAL_MS } from '@/composables/useUpdateCycle'
import { locFailMinutes, type LocatedState } from '@/domain/locateMachine'
import { locFailBannerText } from '@/domain/ahead'

// T071：FR-058 定位失敗 n＝floor((now − lastFixAt)/60s)；手動重新整理也重新定位（R-8 #2）；FR-033 取資料失敗位置仍前進

let api: FakeApi
let clock: FakeClock
let geo: FakeGeolocation

beforeEach(() => {
  setActivePinia(createPinia())
  api = new FakeApi()
  api.scenario = 'A'
  clock = new FakeClock()
  geo = new FakeGeolocation({ scenario: 'A', heading: true })
  setServices({ api, clock, geolocation: geo })
})
afterEach(() => resetServices())

async function tick(ms: number) {
  clock.advance(ms)
  await flushPromises()
}

function km(store: ReturnType<typeof useLocateStore>): number {
  const s = store.state
  if (s.kind !== 'located') throw new Error(s.kind)
  return s.pos.km
}

describe('pure locFailMinutes', () => {
  const t0 = new Date('2026-12-12T00:45:00Z')
  const s: LocatedState = {
    kind: 'located',
    pos: { highway: '3', direction: 'S', km: 31.2, nearName: '安坑', overlap: false },
    lastFixAt: t0,
    locFailedSince: t0,
    offRoadStreak: 0,
  }
  const at = (ms: number) => new Date(t0.getTime() + ms)
  it('null without the marker or outside located', () => {
    expect(locFailMinutes({ ...s, locFailedSince: null }, at(600_000))).toBeNull()
    expect(locFailMinutes({ kind: 'idle' }, at(0))).toBeNull()
  })
  it('floor of minutes since last fix; < 1 min is 0; increases with time', () => {
    expect(locFailMinutes(s, at(0))).toBe(0)
    expect(locFailMinutes(s, at(59_999))).toBe(0)
    expect(locFailMinutes(s, at(60_000))).toBe(1)
    expect(locFailMinutes(s, at(125_000))).toBe(2)
    expect(locFailMinutes(s, at(11 * 60_000))).toBe(11)
  })
  it('banner text', () => {
    expect(locFailBannerText(0)).toBe('定位失敗，顯示 0 分鐘前的位置')
  })
})

describe('store: n counts from the last successful fix', () => {
  it('increments over time and disappears on next success (AC-S2)', async () => {
    const store = useLocateStore()
    await store.start()
    await tick(60_000)
    geo.setSteps([{ kind: 'error', code: 'TIMEOUT' }])
    await store.relocate()
    expect(store.locFailMinutes()).toBe(1)
    await tick(60_000)
    expect(store.locFailMinutes()).toBe(2)
    geo.setSteps([{ kind: 'along', dkm: 0.3, accuracy: 300 }])
    await store.relocate()
    expect(store.locFailMinutes()).toBe(2)
    expect(km(store)).toBeCloseTo(31.2, 1)
    geo.setSteps([{ kind: 'along', dkm: 0.4 }])
    await store.relocate()
    expect(store.locFailMinutes()).toBeNull()
    expect(km(store)).toBeCloseTo(31.6, 1)
  })
})

describe('update cycle wiring (T082 beforeFetch; R-8 #2, FR-033)', () => {
  function cycle(store: ReturnType<typeof useLocateStore>) {
    return useUpdateCycle({ highway: () => '3', beforeFetch: () => store.relocate() })
  }

  it('manual refresh also relocates; temporary failure < 1 min after last fix shows n = 0', async () => {
    const store = useLocateStore()
    await store.start()
    const c = cycle(store)
    await c.start()
    expect(geo.calls).toBe(1)
    await tick(30_000)
    geo.setSteps([{ kind: 'error', code: 'POSITION_UNAVAILABLE' }])
    expect(await c.refresh('manual')).toBe(true)
    await flushPromises()
    expect(geo.calls).toBe(2)
    expect(store.locFailMinutes()).toBe(0)
    c.stop()
  })

  it('auto update relocates every 60 s; position advances even when data fetch fails', async () => {
    const store = useLocateStore()
    await store.start()
    const c = cycle(store)
    await c.start()
    geo.setSteps([{ kind: 'along', dkm: 0.2 }])
    api.failNext('status', 503)
    await tick(UPDATE_INTERVAL_MS)
    expect(geo.calls).toBe(2)
    expect(km(store)).toBeCloseTo(31.4, 1)
    const rs = useResultStore().state
    expect(rs.kind === 'ready' && rs.failedSince !== null).toBe(true)
    c.stop()
  })
})
