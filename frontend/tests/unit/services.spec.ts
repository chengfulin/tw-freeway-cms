import { describe, expect, it, vi } from 'vitest'
import { API_TIMEOUT_MS, createApiClient } from '@/services/apiClient'
import { FetchFailed, GeoError, hasUsableHeading } from '@/services/ports'
import { browserGeolocation } from '@/services/adapters/geolocation'
import { FakeClock } from '@/services/fakes/fakeClock'
import { FakeSpeech } from '@/services/fakes/fakeSpeech'
import { FakeGeolocation } from '@/services/fakes/fakeGeolocation'
import { createFixtureStorage, FAVORITES_KEY } from '@/services/fakes/memoryStorage'
import { installFixtureServices } from '@/services/fakes/fixtureBootstrap'
import { resetServices, services } from '@/services/registry'

// T038／T039／T040：apiClient（FR-055）、adapter 參數（R-7）、替身
describe('apiClient (FR-055)', () => {
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  it('uses relative /api/v1 paths', async () => {
    const urls: string[] = []
    const api = createApiClient((u) => {
      urls.push(u)
      return ok({ highway: '1' })
    })
    await api.getStatus('1')
    await api.getHighways()
    await api.getGeometry()
    expect(urls).toEqual(['/api/v1/highways/1/status', '/api/v1/highways', '/api/v1/geometry'])
  })
  it.each([429, 503, 500, 404])('non-2xx %i -> FetchFailed', async (status) => {
    const api = createApiClient(() => Promise.resolve(new Response('{}', { status })))
    await expect(api.getStatus('1')).rejects.toMatchObject({ name: 'FetchFailed', kind: 'http', status })
  })
  it('network error and bad JSON -> FetchFailed', async () => {
    await expect(createApiClient(() => Promise.reject(new TypeError('net'))).getHighways()).rejects.toBeInstanceOf(FetchFailed)
    await expect(createApiClient(() => Promise.resolve(new Response('<html>', { status: 200 }))).getHighways()).rejects.toMatchObject({
      kind: 'parse',
    })
  })
})

describe('apiClient timeout (FR-055)', () => {
  it('aborts a hung request after the timeout (real time) and rejects with FetchFailed', async () => {
    let signal: AbortSignal | undefined
    const hang = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        signal = init?.signal ?? undefined
        signal?.addEventListener('abort', () => rej(signal?.reason))
      })
    const started = Date.now()
    await expect(createApiClient(hang, '/api/v1', { timeoutMs: 50 }).getStatus('1')).rejects.toMatchObject({
      name: 'FetchFailed',
      kind: 'network',
      message: 'timeout',
    })
    expect(signal?.aborted).toBe(true)
    expect(Date.now() - started).toBeGreaterThanOrEqual(40)
  })
  it('timeout is not triggered by fake timers jumping ahead (E2E clock fast-forward)', async () => {
    vi.useFakeTimers()
    try {
      let resolve!: (r: Response) => void
      const slow = () => new Promise<Response>((r) => (resolve = r))
      const p = createApiClient(slow, '/api/v1', { timeoutMs: 1000 }).getHighways()
      await vi.advanceTimersByTimeAsync(60_000)
      resolve(new Response('{"highways":[]}', { status: 200 }))
      await expect(p).resolves.toEqual({ highways: [] })
    } finally {
      vi.useRealTimers()
    }
  })
  it('timeout while reading the body is a network timeout, not a parse error', async () => {
    const stalledBody = (_u: string, init?: RequestInit) => {
      const body = new ReadableStream({
        start(c) {
          init?.signal?.addEventListener('abort', () => c.error(init.signal?.reason))
        },
      })
      return Promise.resolve(new Response(body, { status: 200 }))
    }
    await expect(createApiClient(stalledBody, '/api/v1', { timeoutMs: 50 }).getHighways()).rejects.toMatchObject({
      kind: 'network',
      message: 'timeout',
    })
  })
  it('has a default timeout of API_TIMEOUT_MS', () => {
    expect(API_TIMEOUT_MS).toBe(20_000)
  })
})

describe('geolocation adapter (R-7)', () => {
  it('passes timeout 10000, maximumAge 0, high accuracy and maps errors', async () => {
    let seen: PositionOptions | undefined
    const geo = {
      getCurrentPosition: (_s: PositionCallback, e: PositionErrorCallback, o?: PositionOptions) => {
        seen = o
        e?.({ code: 3, message: 't', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError)
      },
    } as unknown as Geolocation
    await expect(browserGeolocation(geo).getCurrentPosition()).rejects.toMatchObject({ code: 'TIMEOUT' })
    expect(seen).toEqual({ timeout: 10000, maximumAge: 0, enableHighAccuracy: true })
  })
  it('unsupported', async () => {
    const g = browserGeolocation(undefined)
    expect(g.isSupported()).toBe(false)
    await expect(g.getCurrentPosition()).rejects.toBeInstanceOf(GeoError)
  })
  it('usable heading requires heading and speed > 0', () => {
    const base = { lat: 0, lon: 0, accuracy: 5, timestamp: 0 }
    expect(hasUsableHeading({ ...base, heading: 200, speed: 10 })).toBe(true)
    expect(hasUsableHeading({ ...base, heading: 200, speed: 0 })).toBe(false)
    expect(hasUsableHeading({ ...base, heading: null, speed: 10 })).toBe(false)
    expect(hasUsableHeading({ ...base, heading: NaN, speed: 10 })).toBe(false)
  })
})

describe('fakes', () => {
  it('FakeClock runs due timers in order', () => {
    const c = new FakeClock()
    expect(c.now().toISOString()).toBe('2026-12-12T00:45:00.000Z')
    const log: number[] = []
    c.setTimeout(() => log.push(2), 2000)
    const h = c.setTimeout(() => log.push(9), 1500)
    c.setTimeout(() => {
      log.push(1)
      c.setTimeout(() => log.push(3), 1500)
    }, 1000)
    c.clearTimeout(h)
    c.advance(3000)
    expect(log).toEqual([1, 2, 3])
  })
  it('FakeSpeech records speak and cancel', () => {
    const s = new FakeSpeech()
    let ended = 0
    s.speak('a', () => ended++)
    s.cancel()
    expect(s.log).toEqual([{ type: 'speak', text: 'a' }, { type: 'cancel' }])
    expect(ended).toBe(1)
    const ns = new FakeSpeech(false)
    expect(ns.isSupported()).toBe(false)
  })
  it('FakeGeolocation scenarios and failure modes', async () => {
    const g = new FakeGeolocation({ scenario: 'A' })
    const f1 = await g.getCurrentPosition()
    const f2 = await g.getCurrentPosition()
    // 預設腳本：情境位置後方 0.15 km → 情境位置（第二次取位落在 31.2K，quickstart #5）
    expect(f1.lat).toBeCloseTo(2 * 24.938072807390157 - 24.93687111907714, 9)
    expect(f2.lat).toBeCloseTo(24.938072807390157, 9)
    expect(f1.heading).toBeNull()
    const h = await new FakeGeolocation({ scenario: 'D', heading: true }).getCurrentPosition()
    expect(hasUsableHeading(h)).toBe(true)
    await expect(new FakeGeolocation({ mode: 'denied' }).getCurrentPosition()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' })
    await expect(new FakeGeolocation({ mode: 'timeout' }).getCurrentPosition()).rejects.toMatchObject({ code: 'TIMEOUT' })
    expect(new FakeGeolocation({ mode: 'unsupported' }).isSupported()).toBe(false)
    expect((await new FakeGeolocation({ mode: 'poorAccuracy' }).getCurrentPosition()).accuracy).toBeGreaterThan(150)
    const r = new FakeGeolocation({ revokeAfter: 1 })
    await r.getCurrentPosition()
    await expect(r.getCurrentPosition()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' })
  })
  it('MemoryStorage presets and states', () => {
    const s10 = createFixtureStorage({ favorites: '10' })
    expect(JSON.parse(s10.getItem(FAVORITES_KEY)!).items).toHaveLength(10)
    expect(createFixtureStorage({ favorites: '0' }).getItem(FAVORITES_KEY)).toBeNull()
    expect(() => JSON.parse(createFixtureStorage({ state: 'corrupt' }).getItem(FAVORITES_KEY)!)).toThrow()
    expect(() => createFixtureStorage({ state: 'unavailable' }).getItem(FAVORITES_KEY)).toThrow()
    expect(() => createFixtureStorage({ state: 'quota' }).setItem('k', 'v')).toThrow(/Quota/)
  })
  it('installFixtureServices replaces only geolocation, clock, speech and storage', () => {
    resetServices()
    const apiBefore = services().api
    const fx = installFixtureServices({ speech: { supported: false } }, window)
    expect(services().api).toBe(apiBefore)
    expect(services().clock).toBe(fx.clock)
    expect(services().speech.isSupported()).toBe(false)
    window.__fixtureControls!.clock.advance(60_000)
    expect(window.__fixtureControls!.clock.now()).toBe('2026-12-12T00:46:00.000Z')
    resetServices()
  })
})
