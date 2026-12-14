import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { createMemoryHistory } from 'vue-router'
import { FakeApi } from '../fakes/fakeApi'
import { FakeClock } from '@/services/fakes/fakeClock'
import { FakeGeolocation, type GeoFixture } from '@/services/fakes/fakeGeolocation'
import type { GeoFix, GeolocationPort } from '@/services/ports'
import { resetServices, setServices } from '@/services/registry'
import { useLocateStore } from '@/stores/locate'
import { positionText } from '@/domain/ahead'
import {
  ACCURACY_LIMIT_M,
  FIX_INTERVAL_MS,
  FIX_TIMEOUT_MS,
  MIN_DISPLACEMENT_KM,
  OFF_ROAD_M,
  type LocateState,
} from '@/domain/locateMachine'
import { createAppRouter, ROUTE_NAMES } from '@/router'
import { useMasterDataStore } from '@/stores/masterData'

// T068：定位狀態機主流程與例外（data-model §3.4；FR-030、FR-034、FR-036、FR-037、FR-059；AC-S9）

class HangingGeolocation implements GeolocationPort {
  calls = 0
  isSupported(): boolean {
    return true
  }
  getCurrentPosition(): Promise<GeoFix> {
    this.calls++
    return new Promise(() => {})
  }
}

let api: FakeApi
let clock: FakeClock

beforeEach(() => {
  setActivePinia(createPinia())
  api = new FakeApi()
  clock = new FakeClock()
  setServices({ api, clock })
})
afterEach(() => resetServices())

function useGeo(cfg: GeoFixture): FakeGeolocation {
  const geo = new FakeGeolocation({ scenario: 'A', ...cfg })
  setServices({ geolocation: geo })
  return geo
}

async function tick(ms: number) {
  clock.advance(ms)
  await flushPromises()
}

function kind(s: LocateState): string {
  return s.kind === 'acquiring' ? `acquiring:${s.step}` : s.kind
}

/** 記錄狀態序列（含中間的 acquiring）。 */
function trace(store: ReturnType<typeof useLocateStore>): string[] {
  const seen: string[] = []
  store.$subscribe(() => {
    const k = kind(store.state)
    if (seen[seen.length - 1] !== k) seen.push(k)
  }, { flush: 'sync' })
  return seen
}

function posText(store: ReturnType<typeof useLocateStore>): string {
  const s = store.state
  if (s.kind !== 'located') throw new Error(`not located: ${s.kind}`)
  const hw = useMasterDataStore().highway(s.pos.highway)
  if (!hw) throw new Error('no highway')
  return positionText(s.pos, hw)
}

describe('constants (research R-7)', () => {
  it('timeout 10 s, interval 6 s, displacement 0.1 km, off-road 150 m, accuracy 150 m', () => {
    expect(FIX_TIMEOUT_MS).toBe(10_000)
    expect(FIX_INTERVAL_MS).toBe(6_000)
    expect(MIN_DISPLACEMENT_KM).toBe(0.1)
    expect(OFF_ROAD_M).toBe(150)
    expect(ACCURACY_LIMIT_M).toBe(150)
  })
})

describe('main flow (FR-030, FR-034)', () => {
  it('starts idle and does not request position before start', () => {
    const geo = useGeo({})
    const store = useLocateStore()
    expect(store.state.kind).toBe('idle')
    expect(geo.calls).toBe(0)
  })

  it('with heading: one fix → located (AC-06)', async () => {
    const geo = useGeo({ heading: true })
    const store = useLocateStore()
    const seen = trace(store)
    await store.start()
    expect(store.state.kind).toBe('located')
    expect(geo.calls).toBe(1)
    expect(posText(store)).toBe('國 3 南向 約 31.2K（安坑附近）')
    expect(seen).toEqual(['acquiring:position', 'located'])
  })

  it('without heading: acquiring(direction), second fix after 6 s (AC-P17)', async () => {
    const geo = useGeo({})
    const store = useLocateStore()
    const seen = trace(store)
    void store.start()
    await flushPromises()
    expect(kind(store.state)).toBe('acquiring:direction')
    expect(geo.calls).toBe(1)
    await tick(FIX_INTERVAL_MS - 1)
    expect(geo.calls).toBe(1)
    await tick(1)
    expect(geo.calls).toBe(2)
    expect(store.state.kind).toBe('located')
    expect(posText(store)).toBe('國 3 南向 約 31.2K（安坑附近）')
    expect(seen).toEqual(['acquiring:position', 'acquiring:direction', 'located'])
  })

  // 003 T030（Setup 審查 R1）：v7 情境 J、K 座標鎖定——bearing 判向（一次取位）與 fix1→fix2 位移判向（兩次取位）
  // J：國 1 北向 約 106.4K（頭份附近，里程遞減方向）；K：國 2 東向 約 9.2K（機場系統附近，里程遞增方向）
  for (const [scenario, text] of [
    ['J', '國 1 北向 約 106.4K（頭份附近）'],
    ['K', '國 2 東向 約 9.2K（機場系統附近）'],
  ] as const) {
    it(`scenario ${scenario} with heading: bearing decides direction → ${text}`, async () => {
      const geo = useGeo({ scenario, heading: true })
      const store = useLocateStore()
      await store.start()
      expect(store.state.kind).toBe('located')
      expect(geo.calls).toBe(1)
      expect(posText(store)).toBe(text)
    })

    it(`scenario ${scenario} without heading: fix1 → fix2 displacement decides direction → ${text}`, async () => {
      const geo = useGeo({ scenario })
      const store = useLocateStore()
      void store.start()
      await flushPromises()
      expect(kind(store.state)).toBe('acquiring:direction')
      await tick(FIX_INTERVAL_MS)
      expect(geo.calls).toBe(2)
      expect(store.state.kind).toBe('located')
      expect(posText(store)).toBe(text)
    })
  }

  it('insufficient displacement retries once more, then succeeds', async () => {
    const geo = useGeo({ steps: [{ kind: 'along', dkm: 0 }, { kind: 'along', dkm: 0.05 }, { kind: 'along', dkm: 0.15 }] })
    const store = useLocateStore()
    void store.start()
    await flushPromises()
    await tick(FIX_INTERVAL_MS)
    expect(kind(store.state)).toBe('acquiring:direction')
    await tick(FIX_INTERVAL_MS)
    expect(geo.calls).toBe(3)
    expect(store.state.kind).toBe('located')
  })

  it('still insufficient after the automatic retry → pickDirection; pick → located (AC-P13)', async () => {
    const geo = useGeo({ steps: [{ kind: 'along', dkm: 0 }, { kind: 'along', dkm: 0.03 }, { kind: 'along', dkm: 0.05 }] })
    const store = useLocateStore()
    void store.start()
    await flushPromises()
    await tick(FIX_INTERVAL_MS)
    await tick(FIX_INTERVAL_MS)
    expect(geo.calls).toBe(3)
    const s = store.state
    expect(s.kind).toBe('pickDirection')
    if (s.kind !== 'pickDirection') return
    expect(s.highway).toBe('3')
    expect(s.km).toBeCloseTo(31.25, 1)
    expect(store.determinedHighway).toBe('3')
    store.pickDirection('S')
    expect(store.state.kind).toBe('located')
    expect(posText(store)).toBe('國 3 南向 約 31.3K（安坑附近）')
    await tick(FIX_INTERVAL_MS * 3)
    expect(geo.calls).toBe(3)
  })

  it('unsupported goes directly to unsupported (no acquiring, no geometry load)', () => {
    useGeo({ mode: 'unsupported' })
    const store = useLocateStore()
    const seen = trace(store)
    void store.start()
    expect(store.state.kind).toBe('unsupported')
    expect(seen).toEqual(['unsupported'])
    expect(api.count('geometry')).toBe(0)
  })

  it('denied passes through acquiring(position) first (AC-07)', async () => {
    useGeo({ mode: 'denied' })
    const store = useLocateStore()
    const seen = trace(store)
    await store.start()
    expect(seen).toEqual(['acquiring:position', 'denied'])
  })

  it('off road passes through acquiring(position) first (AC-P8)', async () => {
    useGeo({ steps: [{ kind: 'offRoad' }] })
    const store = useLocateStore()
    const seen = trace(store)
    await store.start()
    expect(seen).toEqual(['acquiring:position', 'offRoad'])
  })

  it('re-locate from denied / offRoad runs the full flow (AC-P7, AC-P10)', async () => {
    const geo = useGeo({ mode: 'denied' })
    const store = useLocateStore()
    await store.start()
    expect(store.state.kind).toBe('denied')
    geo.setSteps([{ kind: 'offRoad' }])
    await store.start()
    expect(store.state.kind).toBe('offRoad')
    geo.setSteps([{ kind: 'along', scenario: 'I', dkm: 0, heading: true }])
    await store.start()
    expect(posText(store)).toBe('國 3 南向 約 40.0K（土城附近）')
  })

  it('re-locate from denied when browser becomes unsupported → unsupported (AC-P11)', async () => {
    useGeo({ mode: 'denied' })
    const store = useLocateStore()
    await store.start()
    useGeo({ mode: 'unsupported' })
    void store.start()
    expect(store.state.kind).toBe('unsupported')
    await store.start()
    expect(store.state.kind).toBe('unsupported')
  })

  it('start is ignored while acquiring or located', async () => {
    const geo = useGeo({ heading: true })
    const store = useLocateStore()
    await store.start()
    await store.start()
    expect(geo.calls).toBe(1)
  })
})

describe('FR-037: timeout, unavailable, poor accuracy → unavailable', () => {
  it('single fix times out after 10 s', async () => {
    const geo = new HangingGeolocation()
    setServices({ geolocation: geo })
    const store = useLocateStore()
    void store.start()
    await flushPromises()
    expect(kind(store.state)).toBe('acquiring:position')
    await tick(FIX_TIMEOUT_MS - 1)
    expect(kind(store.state)).toBe('acquiring:position')
    await tick(1)
    expect(store.state.kind).toBe('unavailable')
    expect(geo.calls).toBe(1)
  })

  it('TIMEOUT / POSITION_UNAVAILABLE errors', async () => {
    for (const mode of ['timeout', 'unavailable'] as const) {
      setActivePinia(createPinia())
      useGeo({ mode })
      const store = useLocateStore()
      const seen = trace(store)
      await store.start()
      expect(seen).toEqual(['acquiring:position', 'unavailable'])
    }
  })

  it('initial accuracy > 150 m', async () => {
    useGeo({ mode: 'poorAccuracy' })
    const store = useLocateStore()
    await store.start()
    expect(store.state.kind).toBe('unavailable')
  })

  it('accuracy exactly 150 m is valid', async () => {
    useGeo({ steps: [{ kind: 'along', dkm: 0, accuracy: 150, heading: true }] })
    const store = useLocateStore()
    await store.start()
    expect(store.state.kind).toBe('located')
  })

  it('the 6 s interval is not counted in the 10 s timeout', async () => {
    const geo = useGeo({})
    const store = useLocateStore()
    void store.start()
    await flushPromises()
    await tick(FIX_INTERVAL_MS)
    expect(geo.calls).toBe(2)
    expect(store.state.kind).toBe('located')
  })
})

describe('FR-036 / FR-059: leaving or ending returns to idle and cancels', () => {
  it('reset while waiting for the second fix: never auto-enters located (AC-P9, AC-P16)', async () => {
    const geo = useGeo({})
    const store = useLocateStore()
    void store.start()
    await flushPromises()
    expect(kind(store.state)).toBe('acquiring:direction')
    store.reset()
    expect(store.state.kind).toBe('idle')
    await tick(FIX_INTERVAL_MS * 2)
    expect(store.state.kind).toBe('idle')
    expect(geo.calls).toBe(1)
    expect(clock.pendingTimers()).toBe(0)
  })

  it('reset during a pending fix: timeout never fires', async () => {
    setServices({ geolocation: new HangingGeolocation() })
    const store = useLocateStore()
    void store.start()
    await flushPromises()
    store.reset()
    await tick(FIX_TIMEOUT_MS * 2)
    expect(store.state.kind).toBe('idle')
  })

  it('reset from exception screens and from located (← 結束前方路況)', async () => {
    useGeo({ mode: 'unsupported' })
    const store = useLocateStore()
    await store.start()
    store.reset()
    expect(store.state.kind).toBe('idle')
    useGeo({ heading: true })
    await store.start()
    expect(store.state.kind).toBe('located')
    store.reset()
    expect(store.state.kind).toBe('idle')
    expect(store.position).toBeNull()
  })

  it('reset during an in-flight relocate discards its result', async () => {
    const geo = useGeo({ heading: true })
    const store = useLocateStore()
    await store.start()
    setServices({ geolocation: new HangingGeolocation() })
    const p = store.relocate()
    store.reset()
    await tick(FIX_TIMEOUT_MS)
    expect(store.state.kind).toBe('idle')
    void p
    expect(geo.calls).toBe(1)
  })
})

describe('AC-S9: standing still on the result page keeps direction', () => {
  it('relocate with < 100 m displacement and no heading keeps 南向, no pickDirection', async () => {
    const geo = useGeo({ heading: true })
    const store = useLocateStore()
    await store.start()
    geo.setSteps([{ kind: 'along', dkm: 0.03 }])
    await tick(60_000)
    const r = await store.relocate()
    expect(r.state.kind).toBe('located')
    expect(r.effects).toEqual([])
    const s = store.state
    if (s.kind !== 'located') throw new Error(s.kind)
    expect(s.pos.direction).toBe('S')
    expect(s.pos.km).toBeCloseTo(31.23, 2)
    expect(s.lastFixAt).toEqual(clock.now())
  })

  it('relocate outside located is a no-op', async () => {
    const geo = useGeo({})
    const store = useLocateStore()
    const r = await store.relocate()
    expect(r).toEqual({ state: { kind: 'idle' }, effects: [] })
    expect(geo.calls).toBe(0)
  })
})

describe('route guard for /ahead/result', () => {
  it('only located may enter', async () => {
    useGeo({ heading: true })
    const store = useLocateStore()
    const router = createAppRouter(createMemoryHistory())
    await router.push('/ahead/result')
    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.ahead)
    await store.start()
    await router.push('/ahead/result')
    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.aheadResult)
  })
})
