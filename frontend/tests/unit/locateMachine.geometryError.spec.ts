import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { FakeApi, type FailureKind } from '../fakes/fakeApi'
import { FakeClock } from '@/services/fakes/fakeClock'
import { FakeGeolocation } from '@/services/fakes/fakeGeolocation'
import { resetServices, setServices } from '@/services/registry'
import { useLocateStore } from '@/stores/locate'
import { useQueryStore } from '@/stores/query'
import { useMasterDataStore } from '@/stores/masterData'

// T072：FR-062 國道資料載入失敗 → geometryError；重試成功直接接續定位（AC-S10、D-7）

let api: FakeApi
let geo: FakeGeolocation

beforeEach(() => {
  setActivePinia(createPinia())
  api = new FakeApi()
  geo = new FakeGeolocation({ scenario: 'A', heading: true })
  setServices({ api, clock: new FakeClock(), geolocation: geo })
})
afterEach(() => resetServices())

describe('geometry load failure on start (FR-062)', () => {
  for (const kind of [503, 429, 'network'] as FailureKind[]) {
    it(`${kind} → geometryError; retry succeeds → located without pressing start again`, async () => {
      api.failNext('geometry', kind)
      const store = useLocateStore()
      await store.start()
      expect(store.state.kind).toBe('geometryError')
      expect(geo.calls).toBe(0)
      await store.retryGeometry()
      expect(api.count('geometry')).toBe(2)
      expect(store.state.kind).toBe('located')
      expect(geo.calls).toBe(1)
    })
  }

  it('retry passes through acquiring(position) before located', async () => {
    api.failNext('geometry', 503)
    geo = new FakeGeolocation({ scenario: 'A' })
    setServices({ geolocation: geo })
    const store = useLocateStore()
    await store.start()
    const p = store.retryGeometry()
    expect(store.state).toEqual({ kind: 'acquiring', step: 'position' })
    await flushPromises()
    expect(store.state).toEqual({ kind: 'acquiring', step: 'direction' })
    void p
  })

  it('retry failing again stays geometryError', async () => {
    api.failNext('geometry', 503, 2)
    const store = useLocateStore()
    await store.start()
    await store.retryGeometry()
    expect(store.state.kind).toBe('geometryError')
    expect(api.count('geometry')).toBe(2)
    expect(geo.calls).toBe(0)
  })

  it('highways master data failure also blocks locating (needed for 最近交流道 and overlap)', async () => {
    api.failNext('highways', 429)
    const store = useLocateStore()
    await store.start()
    expect(store.state.kind).toBe('geometryError')
    await store.retryGeometry()
    expect(store.state.kind).toBe('located')
  })

  it('retryGeometry is ignored outside geometryError', async () => {
    const store = useLocateStore()
    await store.retryGeometry()
    expect(store.state.kind).toBe('idle')
    expect(api.count('geometry')).toBe(0)
  })

  it('改用路段查詢 follows FR-035 (no determined highway) and returns to idle', async () => {
    api.failNext('geometry', 503)
    const query = useQueryStore()
    query.setTab('ahead')
    query.setIcHighway('1')
    query.setIcBoth(true)
    const store = useLocateStore()
    await store.start()
    store.switchToRouteQuery()
    expect(store.state.kind).toBe('idle')
    expect(query.tab).toBe('route')
    expect(query.mode).toBe('ic')
    expect({ ...query.ic }).toEqual({ highway: '', from: '', to: '', both: false })
  })

  it('tab click / leaving tab → idle (FR-036)', async () => {
    api.failNext('geometry', 503)
    const store = useLocateStore()
    await store.start()
    store.reset()
    expect(store.state.kind).toBe('idle')
  })

  it('reset while geometry is loading: never continues to locate', async () => {
    api.pause()
    const store = useLocateStore()
    const p = store.start()
    store.reset()
    api.release()
    await p
    await flushPromises()
    expect(store.state.kind).toBe('idle')
    expect(geo.calls).toBe(0)
  })

  it('after a successful load, start again does not reload geometry', async () => {
    const store = useLocateStore()
    await store.start()
    expect(store.state.kind).toBe('located')
    store.reset()
    await store.start()
    expect(store.state.kind).toBe('located')
    expect(api.count('geometry')).toBe(1)
    expect(api.count('highways')).toBe(1)
    expect(useMasterDataStore().geometryStatus).toBe('ready')
  })
})
