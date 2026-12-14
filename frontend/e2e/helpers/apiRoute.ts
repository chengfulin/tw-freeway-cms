/**
 * 以 page.route 攔截／改寫 /api/v1/*（T054；research R-6）：資料狀態（更新失敗、從未取得、429、
 * 網路中斷、恢復、新增／解除事件）一律由此製造，後端不設可變全域狀態。
 */
import type { Page, Route } from '@playwright/test'
import type { ApiEvent, BoardMessage, StatusResponse } from '../../src/domain/types'

export type Failure = 503 | 429 | 'network'

/** 常用路徑比對 */
export const API = {
  status: /\/api\/v1\/highways\/[^/]+\/status(\?.*)?$/,
  highways: /\/api\/v1\/highways(\?.*)?$/,
  geometry: /\/api\/v1\/geometry(\?.*)?$/,
  any: /\/api\/v1\//,
} as const

interface FailRule {
  match: RegExp
  failure: Failure
  /** 剩餘次數；Infinity＝持續 */
  remaining: number
}

const ERROR_BODY: Record<503 | 429, { code: string; message: string }> = {
  503: { code: 'UPSTREAM_UNAVAILABLE', message: '上游資料暫時無法取得' },
  429: { code: 'RATE_LIMITED', message: '請求過於頻繁' },
}

/** 測試結束（page／context 關閉）時仍在途的攔截會丟這類錯誤；不影響斷言，直接忽略。 */
const TEARDOWN_ERROR = /Test ended|Target page, context or browser has been closed|Target closed|Request context disposed|Response has been disposed/i

function ignoreTeardown(err: unknown): void {
  if (err instanceof Error && TEARDOWN_ERROR.test(err.message)) return
  throw err
}

export class ApiRoute {
  /** 經過攔截的 API 請求路徑（含被改寫與失敗者） */
  readonly requests: string[] = []
  private fails: FailRule[] = []
  private statusTransforms: ((r: StatusResponse) => StatusResponse)[] = []

  private constructor(private readonly page: Page) {}

  /** 在 page 上安裝攔截（須在 page.goto 前）。 */
  static async install(page: Page): Promise<ApiRoute> {
    const r = new ApiRoute(page)
    await page.route(API.any, (route) => r.handle(route).catch(ignoreTeardown))
    return r
  }

  /** 接下來 n 次符合的請求失敗（預設 status、503、1 次）。 */
  failNext(match: RegExp = API.status, failure: Failure = 503, times = 1): this {
    this.fails.push({ match, failure, remaining: times })
    return this
  }

  /** 符合的請求持續失敗，直到 recover()。用於「從未取得」時在 goto 前設定。 */
  failAlways(match: RegExp = API.status, failure: Failure = 503): this {
    this.fails.push({ match, failure, remaining: Infinity })
    return this
  }

  /** 從未取得資料：status 首請求起即失敗。 */
  neverSucceeds(failure: Failure = 503): this {
    return this.failAlways(API.status, failure)
  }

  /** 解除全部失敗設定。 */
  recover(match?: RegExp): this {
    this.fails = match ? this.fails.filter((f) => f.match.source !== match.source) : []
    return this
  }

  /** 改寫 status 真實回應（持續有效，直到 clearRewrites()）。 */
  rewriteStatus(fn: (r: StatusResponse) => StatusResponse): this {
    this.statusTransforms.push(fn)
    return this
  }

  clearRewrites(): this {
    this.statusTransforms = []
    return this
  }

  /** 於真實回應加入事件（及其來源訊息）。 */
  addEvent(event: ApiEvent, messages: BoardMessage[] = []): this {
    return this.rewriteStatus((r) =>
      r.highway === event.highway ? { ...r, events: [...r.events, event], messages: [...r.messages, ...messages] } : r,
    )
  }

  /** 自真實回應移除事件（事件解除）；predicate 為事件 id 或條件。 */
  removeEvents(pred: string | ((e: ApiEvent) => boolean)): this {
    const test = typeof pred === 'string' ? (e: ApiEvent) => e.id === pred : pred
    return this.rewriteStatus((r) => {
      const gone = new Set(r.events.filter(test).map((e) => e.id))
      return {
        ...r,
        events: r.events.filter((e) => !gone.has(e.id)),
        messages: r.messages.filter((m) => m.eventId === null || !gone.has(m.eventId)),
      }
    })
  }

  /** 解除攔截。 */
  async uninstall(): Promise<void> {
    await this.page.unroute(API.any)
  }

  private async handle(route: Route): Promise<void> {
    const url = route.request().url()
    this.requests.push(new URL(url).pathname)
    const rule = this.fails.find((f) => f.remaining > 0 && f.match.test(url))
    if (rule) {
      rule.remaining -= 1
      if (rule.failure === 'network') {
        await route.abort('failed')
        return
      }
      await route.fulfill({
        status: rule.failure,
        contentType: 'application/json',
        headers: rule.failure === 429 ? { 'Retry-After': '60' } : {},
        body: JSON.stringify(ERROR_BODY[rule.failure]),
      })
      return
    }
    if (API.status.test(url) && this.statusTransforms.length) {
      const res = await route.fetch()
      if (!res.ok()) {
        await route.fulfill({ response: res })
        return
      }
      let body = (await res.json()) as StatusResponse
      for (const t of this.statusTransforms) body = t(body)
      await route.fulfill({ response: res, json: body })
      return
    }
    await route.fallback()
  }
}
