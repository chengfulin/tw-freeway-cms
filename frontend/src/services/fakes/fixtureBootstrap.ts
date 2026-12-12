/**
 * 非 production 的替身注入（research R-6、R-11）：讀 window.__FIXTURE__（或 `?fixture=1` 的預設值），
 * 只替換定位、時鐘、語音、storage；API 一律走真實 apiClient（資料狀態由 E2E page.route 製造）。
 * 並在 window.__fixtureControls 暴露控制介面，供 Playwright 推進時鐘、讀語音紀錄、改定位腳本。
 * 本模組只經 main.ts 的 `if (__FIXTURE_ENABLED__)` 動態載入，production build 不含。
 */
import { setServices } from '../registry'
import { FakeClock, FIXTURE_CLOCK_START } from './fakeClock'
import { FakeGeolocation, type GeoFixture, type GeoStep } from './fakeGeolocation'
import { FakeSpeech, type SpeechLogEntry } from './fakeSpeech'
import { createFixtureStorage, type MemoryStorage, type StorageFixture } from './memoryStorage'

export interface FixtureConfig {
  geolocation?: GeoFixture
  clock?: { start?: string }
  speech?: { supported?: boolean }
  storage?: StorageFixture
}

export interface FixtureControls {
  clock: { advance(ms: number): void; now(): string; set(t: string): void }
  speech: { log(): SpeechLogEntry[]; finish(): void; speaking(): boolean }
  geolocation: { setSteps(steps: GeoStep[]): void; pushSteps(...steps: GeoStep[]): void; revoke(): void; calls(): number }
  storage: { peek(key: string): string | null }
}

declare global {
  interface Window {
    __FIXTURE__?: FixtureConfig
    __fixtureControls?: FixtureControls
  }
}

export interface InstalledFixture {
  clock: FakeClock
  speech: FakeSpeech
  geolocation: FakeGeolocation
  storage: MemoryStorage
  controls: FixtureControls
}

export function installFixtureServices(cfg: FixtureConfig = {}, target: Window | undefined = globalThis.window): InstalledFixture {
  const clock = new FakeClock(cfg.clock?.start ?? FIXTURE_CLOCK_START)
  const speech = new FakeSpeech(cfg.speech?.supported ?? true)
  const geolocation = new FakeGeolocation(cfg.geolocation ?? {})
  const storage = createFixtureStorage(cfg.storage ?? {})
  setServices({ clock, speech, geolocation, storage })
  const controls: FixtureControls = {
    clock: { advance: (ms) => clock.advance(ms), now: () => clock.now().toISOString(), set: (t) => clock.set(t) },
    speech: { log: () => [...speech.log], finish: () => speech.finish(), speaking: () => speech.speaking },
    geolocation: {
      setSteps: (s) => geolocation.setSteps(s),
      pushSteps: (...s) => geolocation.pushSteps(...s),
      revoke: () => geolocation.revoke(),
      calls: () => geolocation.calls,
    },
    storage: { peek: (k) => storage.peek(k) },
  }
  if (target) target.__fixtureControls = controls
  return { clock, speech, geolocation, storage, controls }
}

/** 是否應注入替身：`?fixture=1` 或已設 window.__FIXTURE__。 */
export function wantsFixture(w: Window): boolean {
  return new URLSearchParams(w.location.search).get('fixture') === '1' || w.__FIXTURE__ !== undefined
}
