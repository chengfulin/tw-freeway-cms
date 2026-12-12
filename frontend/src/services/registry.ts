/**
 * 服務注入點：stores／composables 由此取得 ports。
 * 預設為瀏覽器 adapter＋真實 apiClient；main.ts 在非 production 的 fixture 模式以替身覆寫
 * 定位／時鐘／語音／storage（API 一律真實，research R-6）；Vitest 以 setServices 注入 FakeApi 等。
 */
import type { ApiPort, ClockPort, GeolocationPort, SpeechPort, StoragePort } from './ports'
import { createApiClient } from './apiClient'
import { browserGeolocation } from './adapters/geolocation'
import { browserSpeech } from './adapters/speech'
import { browserStorage } from './adapters/storage'
import { systemClock } from './adapters/clock'

export interface Services {
  api: ApiPort
  geolocation: GeolocationPort
  speech: SpeechPort
  storage: StoragePort
  clock: ClockPort
}

let current: Services | null = null

function defaults(): Services {
  return {
    api: createApiClient(),
    geolocation: browserGeolocation(),
    speech: browserSpeech(),
    storage: browserStorage(),
    clock: systemClock(),
  }
}

export function services(): Services {
  if (!current) current = defaults()
  return current
}

/** 覆寫部分或全部服務（未給的沿用目前值或預設）。 */
export function setServices(partial: Partial<Services>): Services {
  current = { ...services(), ...partial }
  return current
}

/** 測試用：回到預設。 */
export function resetServices(): void {
  current = null
}
