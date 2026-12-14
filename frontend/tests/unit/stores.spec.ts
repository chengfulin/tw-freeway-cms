import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { FakeApi } from '../fakes/fakeApi'
import { resetServices, setServices } from '@/services/registry'
import { useMasterDataStore } from '@/stores/masterData'
import { usePrefsStore } from '@/stores/prefs'
import { useResultStore } from '@/stores/result'
import { FakeClock } from '@/services/fakes/fakeClock'

// T049／T050 基本行為（FR-002、FR-043、FR-048、data-model §3.5）
let api: FakeApi
beforeEach(() => {
  setActivePinia(createPinia())
  api = new FakeApi()
  setServices({ api })
})
afterEach(() => resetServices())

describe('masterData', () => {
  it('loads highways once and exposes lookup', async () => {
    const s = useMasterDataStore()
    expect(await s.loadHighways()).toBe(true)
    expect(s.highwaysStatus).toBe('ready')
    expect(s.highway('5')?.maxKm).toBe(54.2)
    await s.loadHighways()
    expect(api.count('highways')).toBe(1)
  })
  it('highways error (incl. 429) then retry', async () => {
    const s = useMasterDataStore()
    api.failNext('highways', 429)
    expect(await s.loadHighways()).toBe(false)
    expect(s.highwaysStatus).toBe('error')
    expect(await s.retryHighways()).toBe(true)
    expect(s.highwaysStatus).toBe('ready')
  })
  it('geometry is not loaded until requested; error then retry', async () => {
    const s = useMasterDataStore()
    await s.loadHighways()
    expect(api.count('geometry')).toBe(0)
    api.failNext('geometry', 503)
    expect(await s.loadGeometry()).toBe(false)
    expect(s.geometryStatus).toBe('error')
    expect(await s.retryGeometry()).toBe(true)
    expect(s.geometry?.lines.length).toBeGreaterThan(0)
  })
  it('concurrent loads share one request', async () => {
    const s = useMasterDataStore()
    await Promise.all([s.loadGeometry(), s.loadGeometry()])
    expect(api.count('geometry')).toBe(1)
  })
})

describe('masterData.reload (T050, FR-039, G-4)', () => {
  it('forces a refetch when ready; failure keeps highways and status', async () => {
    const s = useMasterDataStore()
    await s.loadHighways()
    const before = s.highways
    api.failNext('highways', 503)
    expect(await s.reload()).toBe(false)
    expect(api.count('highways')).toBe(2)
    expect(s.highwaysStatus).toBe('ready')
    expect(s.highways).toBe(before)
    expect(await s.reload()).toBe(true)
    expect(api.count('highways')).toBe(3)
    expect(s.highwaysStatus).toBe('ready')
  })
  it('behaves like loadHighways when not ready (error → ready)', async () => {
    const s = useMasterDataStore()
    api.failNext('highways', 503)
    expect(await s.reload()).toBe(false)
    expect(s.highwaysStatus).toBe('error')
    expect(await s.reload()).toBe(true)
    expect(s.highwaysStatus).toBe('ready')
  })
})

// T050：主資料取不到（FR-039、G-4，data-model §4、「US3 實作決策」）
describe('resultStore master data (T050)', () => {
  let clock: FakeClock
  beforeEach(() => {
    clock = new FakeClock()
    setServices({ api, clock })
  })

  it('loading: master data failure → error even if status succeeds', async () => {
    api.failAlwaysOn('highways', 503)
    const r = useResultStore()
    await r.load('1')
    expect(r.state.kind).toBe('error')
    expect(useMasterDataStore().highwaysStatus).toBe('error')
  })

  it('error: retry reloads master data before status; master failure keeps error', async () => {
    api.failAlwaysOn('status', 503)
    const r = useResultStore()
    const m = useMasterDataStore()
    await r.load('1')
    expect(r.state.kind).toBe('error')
    expect(api.count('highways')).toBe(1)
    api.recover().failAlwaysOn('highways', 503)
    expect(await r.retry()).not.toBeNull()
    expect(api.count('highways')).toBe(2)
    expect(r.state.kind).toBe('error')
    expect(m.highwaysStatus).toBe('ready')
    api.recover()
    await r.retry()
    expect(api.calls.slice(-2).map((c) => c.endpoint)).toEqual(['highways', 'status'])
    expect(r.state.kind).toBe('ready')
  })

  it('ready: manual refresh with master failure keeps last data, failedSince ??= now, no new events', async () => {
    const r = useResultStore()
    const m = useMasterDataStore()
    await r.load('1')
    expect(r.state.kind).toBe('ready')
    const prev = r.state.kind === 'ready' ? r.state.data : null
    const hwBefore = m.highways
    api.removeEvent(...(prev?.events.map((e) => e.id) ?? []))
    api.failAlwaysOn('highways', 503)
    const o = await r.trigger('manual')
    expect(o?.ok).toBe(false)
    expect(o?.newEventIds).toEqual([])
    expect(api.count('highways')).toBe(2)
    const st = r.state
    expect(st.kind).toBe('ready')
    if (st.kind !== 'ready') return
    expect(st.data).toBe(prev)
    expect(st.updating).toBe(false)
    expect(st.failedSince).toEqual(clock.now())
    expect(m.highwaysStatus).toBe('ready')
    expect(m.highways).toBe(hwBefore)
    // 再失敗一次：failedSince 不前移（??=）
    const first = st.failedSince
    clock.advance(60_000)
    await r.trigger('manual')
    expect(r.state.kind === 'ready' && r.state.failedSince).toEqual(first)
  })

  it('auto update does not refetch master data; manual refresh success refetches and applies', async () => {
    const r = useResultStore()
    await r.load('1')
    expect(api.count('highways')).toBe(1)
    await r.trigger('auto')
    expect(api.count('highways')).toBe(1)
    const o = await r.trigger('manual')
    expect(api.count('highways')).toBe(2)
    expect(o?.ok).toBe(true)
    expect(r.state.kind === 'ready' && r.state.failedSince).toBeNull()
  })
})

describe('prefs', () => {
  it('defaults', () => {
    const p = usePrefsStore()
    expect([...p.selectedCats]).toEqual(['accident', 'obstacle', 'congestion', 'work', 'weather'])
    expect(p.aheadKm).toBe(1)
    expect(p.autoSpeak).toBe(false)
  })
  it('toggle, select all, none selected', () => {
    const p = usePrefsStore()
    for (const c of ['accident', 'obstacle', 'congestion', 'work', 'weather'] as const) p.toggleCategory(c)
    expect(p.noneSelected).toBe(true)
    p.selectAll()
    expect(p.selectedCats.size).toBe(5)
    p.toggleCategory('work')
    expect(p.isSelected('work')).toBe(false)
    p.setAheadKm(3)
    p.setAutoSpeak(true)
    expect(p.aheadKm).toBe(3)
    expect(p.autoSpeak).toBe(true)
  })
})
