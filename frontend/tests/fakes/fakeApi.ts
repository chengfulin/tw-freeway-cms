/**
 * FakeApi（只供 Vitest；不放 src/、不進任何 build）：回 /api/v1/* 形狀的 JSON，
 * 資料取自 tests/fixtures/api-snapshots（T037，後端 fixture 模式快照）。
 * 可設定：情境（status-<hw>-scn<X>.json）、失敗（503／429／網路，下一次或持續）、從未取得、
 * late 事件（N1，status-3-late.json）、移除事件、任意改寫回應、暫停回應（測 updating 守衛）。
 */
import { FetchFailed, type ApiPort } from '@/services/ports'
import type { ApiEvent, GeometryResponse, HighwayId, HighwaysResponse, StatusResponse } from '@/domain/types'

const files = import.meta.glob('../fixtures/api-snapshots/*.json', { eager: true, import: 'default' }) as Record<string, unknown>

function snapshot<T>(name: string): T {
  const v = files[`../fixtures/api-snapshots/${name}.json`]
  if (v === undefined) throw new Error(`api snapshot not found: ${name}`)
  return structuredClone(v) as T
}

export type Scenario = 'A' | 'B' | 'C' | 'D' | 'H' | 'I'
export type FailureKind = 503 | 429 | 'network'
export type Endpoint = 'highways' | 'status' | 'geometry'

export interface FakeApiCall {
  endpoint: Endpoint
  highway?: HighwayId
}

function toError(kind: FailureKind): FetchFailed {
  return kind === 'network' ? new FetchFailed('network') : new FetchFailed('http', kind)
}

export class FakeApi implements ApiPort {
  readonly calls: FakeApiCall[] = []
  scenario: Scenario | null = null
  /** 加入 late 事件（N1：國 3 南向 32.3–33.6K 壅塞） */
  includeLate = false
  private removedIds = new Set<string>()
  private failQueue: Partial<Record<Endpoint, FailureKind[]>> = {}
  private failAlways: Partial<Record<Endpoint, FailureKind>> = {}
  private transforms: ((r: StatusResponse) => StatusResponse)[] = []
  private paused = false
  private waiters: (() => void)[] = []

  /** 指定端點的呼叫次數 */
  count(endpoint?: Endpoint): number {
    return endpoint ? this.calls.filter((c) => c.endpoint === endpoint).length : this.calls.length
  }

  /** 接下來 n 次該端點失敗 */
  failNext(endpoint: Endpoint, kind: FailureKind = 503, n = 1): this {
    const q = (this.failQueue[endpoint] ??= [])
    for (let i = 0; i < n; i++) q.push(kind)
    return this
  }

  /** 該端點持續失敗（從未取得或持續更新失敗），直到 recover() */
  failAlwaysOn(endpoint: Endpoint, kind: FailureKind = 503): this {
    this.failAlways[endpoint] = kind
    return this
  }

  /** 解除全部失敗設定 */
  recover(): this {
    this.failQueue = {}
    this.failAlways = {}
    return this
  }

  /** 移除事件（事件解除）；messages 中對應 eventId 的來源一併移除 */
  removeEvent(...ids: string[]): this {
    ids.forEach((id) => this.removedIds.add(id))
    return this
  }

  restoreEvent(...ids: string[]): this {
    ids.forEach((id) => this.removedIds.delete(id))
    return this
  }

  /** 改寫 status 回應（新增事件、改 dataTime…） */
  transformStatus(fn: (r: StatusResponse) => StatusResponse): this {
    this.transforms.push(fn)
    return this
  }

  clearTransforms(): this {
    this.transforms = []
    return this
  }

  /** 暫停：之後的呼叫保持 pending，直到 release() */
  pause(): this {
    this.paused = true
    return this
  }

  release(): void {
    this.paused = false
    const w = this.waiters
    this.waiters = []
    w.forEach((f) => f())
  }

  async getHighways(): Promise<HighwaysResponse> {
    await this.gate({ endpoint: 'highways' })
    return snapshot<HighwaysResponse>('highways')
  }

  async getGeometry(): Promise<GeometryResponse> {
    await this.gate({ endpoint: 'geometry' })
    return snapshot<GeometryResponse>('geometry')
  }

  async getStatus(highway: HighwayId): Promise<StatusResponse> {
    await this.gate({ endpoint: 'status', highway })
    return this.statusOf(highway)
  }

  /** 不經失敗與暫停、直接取目前設定下的 status（測試組期望值用） */
  statusOf(highway: HighwayId): StatusResponse {
    let r: StatusResponse
    if (this.includeLate && highway === '3' && this.scenario === null) r = snapshot<StatusResponse>('status-3-late')
    else r = snapshot<StatusResponse>(this.scenario ? `status-${highway}-scn${this.scenario}` : `status-${highway}`)
    if (this.includeLate && highway === '3' && this.scenario !== null) {
      const late = snapshot<StatusResponse>('status-3-late')
      const base = snapshot<StatusResponse>('status-3')
      const baseIds = new Set(base.events.map((e) => e.id))
      const extra = late.events.filter((e) => !baseIds.has(e.id))
      const extraIds = new Set(extra.map((e) => e.id))
      r.events.push(...extra)
      r.messages.push(...late.messages.filter((m) => m.eventId !== null && extraIds.has(m.eventId)))
    }
    if (this.removedIds.size) {
      r.events = r.events.filter((e) => !this.removedIds.has(e.id))
      r.messages = r.messages.filter((m) => m.eventId === null || !this.removedIds.has(m.eventId))
    }
    for (const t of this.transforms) r = t(r)
    return r
  }

  private async gate(call: FakeApiCall): Promise<void> {
    this.calls.push(call)
    if (this.paused) await new Promise<void>((res) => this.waiters.push(res))
    const q = this.failQueue[call.endpoint]
    const queued = q?.shift()
    if (queued !== undefined) throw toError(queued)
    const always = this.failAlways[call.endpoint]
    if (always !== undefined) throw toError(always)
  }
}

/** 取 late 快照中的 N1 事件（國 3 南向 32.3–33.6K 壅塞） */
export function lateEvent(): ApiEvent {
  const late = snapshot<StatusResponse>('status-3-late')
  const base = new Set(snapshot<StatusResponse>('status-3').events.map((e) => e.id))
  const e = late.events.find((x) => !base.has(x.id))
  if (!e) throw new Error('late event not found')
  return e
}

export function loadSnapshot<T>(name: string): T {
  return snapshot<T>(name)
}
