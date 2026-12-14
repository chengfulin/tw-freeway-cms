/**
 * masterDataStore（FR-002、FR-054、FR-062）：
 * - `/api/v1/highways`：交流道與里程主資料，loading／ready／error 可重試（S1 選單、S4 重疊段）。
 * - `/api/v1/geometry`：折線主資料，**只在開始定位時載入**（R-9），loading／ready／error 可重試
 *   （geometryError 狀態接入由 T079 locateStore 負責）。
 * 已 ready 的資料不重抓；同時多次呼叫共用同一個進行中的請求。
 * - `reload()`（003 T050，FR-039、G-4）：結果頁手動「重新整理」與錯誤狀態「重試」強制重抓交流道主資料；
 *   已 ready 時重抓失敗**不**改 `highwaysStatus`、**不**清 `highways`（首頁與 locateStore 依賴 loadHighways 語意）；
 *   尚未 ready 時等同 loadHighways()。
 */
import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { services } from '@/services/registry'
import type { GeometryResponse, Highway, HighwayId, HighwaysResponse } from '@/domain/types'

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export const useMasterDataStore = defineStore('masterData', () => {
  const highwaysStatus = shallowRef<LoadStatus>('idle')
  const highways = shallowRef<Highway[]>([])
  const geometryStatus = shallowRef<LoadStatus>('idle')
  const geometry = shallowRef<GeometryResponse | null>(null)
  let highwaysInFlight: Promise<boolean> | null = null
  let geometryInFlight: Promise<boolean> | null = null

  const byId = computed(() => new Map<HighwayId, Highway>(highways.value.map((h) => [h.id, h])))

  function highway(id: HighwayId): Highway | undefined {
    return byId.value.get(id)
  }

  /** 載入主資料；成功或已載入回 true，失敗（含 429）回 false 並進 error。 */
  function loadHighways(): Promise<boolean> {
    if (highwaysStatus.value === 'ready') return Promise.resolve(true)
    if (highwaysInFlight) return highwaysInFlight
    highwaysStatus.value = 'loading'
    highwaysInFlight = services()
      .api.getHighways()
      .then((res: HighwaysResponse) => {
        highways.value = res.highways
        highwaysStatus.value = 'ready'
        return true
      })
      .catch(() => {
        highwaysStatus.value = 'error'
        return false
      })
      .finally(() => {
        highwaysInFlight = null
      })
    return highwaysInFlight
  }

  /** 強制重抓交流道主資料（見檔頭）；成功回 true（更新 highways），失敗回 false（已 ready 時保留舊資料與狀態）。 */
  function reload(): Promise<boolean> {
    if (highwaysStatus.value !== 'ready') return loadHighways()
    if (highwaysInFlight) return highwaysInFlight
    highwaysInFlight = services()
      .api.getHighways()
      .then((res: HighwaysResponse) => {
        highways.value = res.highways
        return true
      })
      .catch(() => false)
      .finally(() => {
        highwaysInFlight = null
      })
    return highwaysInFlight
  }

  /** 開始定位時載入折線；成功或已載入回 true，失敗（含 429）回 false 並進 error。 */
  function loadGeometry(): Promise<boolean> {
    if (geometryStatus.value === 'ready') return Promise.resolve(true)
    if (geometryInFlight) return geometryInFlight
    geometryStatus.value = 'loading'
    geometryInFlight = services()
      .api.getGeometry()
      .then((res) => {
        geometry.value = res
        geometryStatus.value = 'ready'
        return true
      })
      .catch(() => {
        geometryStatus.value = 'error'
        return false
      })
      .finally(() => {
        geometryInFlight = null
      })
    return geometryInFlight
  }

  return {
    highwaysStatus,
    highways,
    geometryStatus,
    geometry,
    highway,
    loadHighways,
    retryHighways: loadHighways,
    reload,
    loadGeometry,
    retryGeometry: loadGeometry,
  }
})
