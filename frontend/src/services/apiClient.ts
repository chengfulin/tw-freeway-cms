/**
 * 唯一的 fetch 出口（research R-6）：相對路徑 /api/v1，同源。
 * 非 2xx（含 429、503）、網路錯誤、逾時、JSON 解析失敗一律轉為 FetchFailed（FR-055）。
 * 逾時（API_TIMEOUT_MS）以 AbortSignal.timeout 中止：行動網路半開連線時不會永遠卡在 updating
 * （useUpdateCycle 在 updating 時忽略所有觸發，FR-013），而是進入更新失敗標示。
 */
import type { GeometryResponse, HighwayId, HighwaysResponse, StatusResponse } from '@/domain/types'
import { FetchFailed, type ApiPort } from './ports'

export const API_BASE = '/api/v1'
/**
 * 須大於後端 TDX 取數逾時（TDX_HTTP_TIMEOUT_SEC，預設 10 s）＋Cloud Run 冷啟動；
 * 調大 TDX_HTTP_TIMEOUT_SEC 時須同步檢視此值，否則前端會先放棄、把可成功的請求當成失敗。
 */
export const API_TIMEOUT_MS = 20_000

export interface ApiClientOptions {
  timeoutMs?: number
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export function createApiClient(
  fetchImpl: FetchLike = (i, init) => fetch(i, init),
  base = API_BASE,
  { timeoutMs = API_TIMEOUT_MS }: ApiClientOptions = {},
): ApiPort {
  async function getJson<T>(path: string): Promise<T> {
    // AbortSignal.timeout 依實際經過時間計時，不受假時鐘（E2E clock、vitest fake timers）快轉影響
    const signal = AbortSignal.timeout(timeoutMs)
    let res: Response
    try {
      res = await fetchImpl(`${base}${path}`, { headers: { Accept: 'application/json' }, signal })
    } catch (e) {
      throw new FetchFailed('network', null, signal.aborted ? 'timeout' : e instanceof Error ? e.message : undefined)
    }
    if (!res.ok) throw new FetchFailed('http', res.status)
    try {
      return (await res.json()) as T
    } catch {
      if (signal.aborted) throw new FetchFailed('network', res.status, 'timeout')
      throw new FetchFailed('parse', res.status)
    }
  }

  return {
    getHighways: () => getJson<HighwaysResponse>('/highways'),
    getStatus: (highway: HighwayId) => getJson<StatusResponse>(`/highways/${encodeURIComponent(highway)}/status`),
    getGeometry: () => getJson<GeometryResponse>('/geometry'),
  }
}
