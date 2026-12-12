import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { FakeApi } from '../fakes/fakeApi'
import { resetServices, setServices } from '@/services/registry'
import { useMasterDataStore } from '@/stores/masterData'
import { usePrefsStore } from '@/stores/prefs'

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
