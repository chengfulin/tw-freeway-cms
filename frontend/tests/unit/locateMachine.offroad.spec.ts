import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { FakeApi } from '../fakes/fakeApi'
import { FakeClock } from '@/services/fakes/fakeClock'
import { FakeGeolocation } from '@/services/fakes/fakeGeolocation'
import { resetServices, setServices } from '@/services/registry'
import { useLocateStore } from '@/stores/locate'
import { relocateTransition, type LocatedState } from '@/domain/locateMachine'

// T069：FR-038(b) 離道計數（R-8 #1：中間夾無效定位不重置也不計入）；權限撤銷 → denied

let clock: FakeClock
let geo: FakeGeolocation

beforeEach(() => {
  setActivePinia(createPinia())
  clock = new FakeClock()
  geo = new FakeGeolocation({ scenario: 'A', heading: true })
  setServices({ api: new FakeApi(), clock, geolocation: geo })
})
afterEach(() => resetServices())

function located(store: ReturnType<typeof useLocateStore>): LocatedState {
  const s = store.state
  if (s.kind !== 'located') throw new Error(`not located: ${s.kind}`)
  return s
}

async function setup() {
  const store = useLocateStore()
  await store.start()
  const t0 = clock.now()
  clock.advance(60_000)
  await flushPromises()
  return { store, t0 }
}

describe('offRoadStreak (FR-038 b)', () => {
  it('first valid off-road fix: stay, streak 1, locFailedSince = lastFixAt', async () => {
    const { store, t0 } = await setup()
    geo.setSteps([{ kind: 'offRoad' }])
    const r = await store.relocate()
    expect(r.effects).toEqual([])
    const s = located(store)
    expect(s.offRoadStreak).toBe(1)
    expect(s.locFailedSince).toEqual(t0)
    expect(s.lastFixAt).toEqual(t0)
    expect(s.pos.km).toBeCloseTo(31.2, 1)
  })

  it('second consecutive valid off-road fix → offRoad (leave result page, AC-S3)', async () => {
    const { store } = await setup()
    geo.setSteps([{ kind: 'offRoad' }])
    await store.relocate()
    const r = await store.relocate()
    expect(store.state.kind).toBe('offRoad')
    expect(r.state.kind).toBe('offRoad')
    expect(r.effects).toEqual([{ type: 'stopCycle' }])
    expect(store.isLocated).toBe(false)
  })

  it('invalid fixes in between neither reset nor count (R-8 #1)', async () => {
    const { store, t0 } = await setup()
    geo.setSteps([
      { kind: 'offRoad' },
      { kind: 'error', code: 'TIMEOUT' },
      { kind: 'along', dkm: 0.5, accuracy: 500 },
      { kind: 'error', code: 'POSITION_UNAVAILABLE' },
      { kind: 'offRoad' },
    ])
    await store.relocate()
    expect(located(store).offRoadStreak).toBe(1)
    for (let i = 0; i < 3; i++) {
      await store.relocate()
      const s = located(store)
      expect(s.offRoadStreak).toBe(1)
      expect(s.locFailedSince).toEqual(t0)
      expect(s.pos.km).toBeCloseTo(31.2, 1)
    }
    await store.relocate()
    expect(store.state.kind).toBe('offRoad')
  })

  it('valid on-road fix resets streak and removes the marker', async () => {
    const { store } = await setup()
    geo.setSteps([{ kind: 'offRoad' }, { kind: 'along', dkm: 0.4 }, { kind: 'offRoad' }])
    await store.relocate()
    await store.relocate()
    let s = located(store)
    expect(s.offRoadStreak).toBe(0)
    expect(s.locFailedSince).toBeNull()
    expect(s.lastFixAt).toEqual(clock.now())
    expect(s.pos.km).toBeCloseTo(31.6, 1)
    await store.relocate()
    s = located(store)
    expect(s.offRoadStreak).toBe(1)
  })

  it('invalid fix alone does not start the streak', async () => {
    const { store } = await setup()
    geo.setSteps([{ kind: 'error', code: 'TIMEOUT' }, { kind: 'offRoad' }])
    await store.relocate()
    expect(located(store).offRoadStreak).toBe(0)
    expect(located(store).locFailedSince).not.toBeNull()
    await store.relocate()
    expect(located(store).offRoadStreak).toBe(1)
  })
})

describe('permission revoked (FR-038 b)', () => {
  it('PERMISSION_DENIED → denied with stopCycle', async () => {
    const { store } = await setup()
    geo.revoke()
    const r = await store.relocate()
    expect(store.state.kind).toBe('denied')
    expect(r.effects).toEqual([{ type: 'stopCycle' }])
  })
})

describe('pure transition', () => {
  const base: LocatedState = {
    kind: 'located',
    pos: { highway: '3', direction: 'S', km: 31.2, nearName: '安坑', overlap: false },
    lastFixAt: new Date('2026-12-12T00:45:00Z'),
    locFailedSince: null,
    offRoadStreak: 0,
  }
  const ctx = { now: new Date('2026-12-12T00:46:00Z'), judged: null, highwayOf: () => undefined }
  it('invalid keeps existing locFailedSince', () => {
    const since = new Date('2026-12-12T00:40:00Z')
    const t = relocateTransition({ ...base, locFailedSince: since }, { kind: 'invalid' }, ctx)
    expect(t.state).toEqual({ ...base, locFailedSince: since })
  })
  it('off road at streak 1 leaves', () => {
    expect(relocateTransition({ ...base, offRoadStreak: 1 }, { kind: 'offRoad' }, ctx).state).toEqual({ kind: 'offRoad' })
  })
})
