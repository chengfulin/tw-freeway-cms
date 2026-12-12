/**
 * 唯一的 fetch 出口（research R-6）：相對路徑 /api/v1，同源。
 * 非 2xx（含 429、503）、網路錯誤、JSON 解析失敗一律轉為 FetchFailed（FR-055）。
 */
import type { GeometryResponse, HighwayId, HighwaysResponse, StatusResponse } from '@/domain/types'
import { FetchFailed, type ApiPort } from './ports'

export const API_BASE = '/api/v1'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export function createApiClient(fetchImpl: FetchLike = (i, init) => fetch(i, init), base = API_BASE): ApiPort {
  async function getJson<T>(path: string): Promise<T> {
    let res: Response
    try {
      res = await fetchImpl(`${base}${path}`, { headers: { Accept: 'application/json' } })
    } catch (e) {
      throw new FetchFailed('network', null, e instanceof Error ? e.message : undefined)
    }
    if (!res.ok) throw new FetchFailed('http', res.status)
    try {
      return (await res.json()) as T
    } catch {
      throw new FetchFailed('parse', res.status)
    }
  }

  return {
    getHighways: () => getJson<HighwaysResponse>('/highways'),
    getStatus: (highway: HighwayId) => getJson<StatusResponse>(`/highways/${encodeURIComponent(highway)}/status`),
    getGeometry: () => getJson<GeometryResponse>('/geometry'),
  }
}
