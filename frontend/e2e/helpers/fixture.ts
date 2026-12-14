/**
 * E2E 替身與共用 test fixture（T054；research R-6、R-11）。
 * - window.__FIXTURE__ 只含定位／時鐘／語音／storage 替身設定（page.addInitScript，於 app 啟動前設定）。
 * - 定位情境看板以請求 header `X-Fixture-Scenario` 選擇（後端僅 APP_ENV=test 接受）。
 * - 共用 `test`：每個測試收集 console 的 CSP 訊息與 `securitypolicyviolation` 事件，結束時斷言無 CSP 違規。
 */
import { test as base, expect, type Page } from '@playwright/test'
import type { FixtureConfig } from '../../src/services/fakes/fixtureBootstrap'
import type { GeoStep, ScenarioId } from '../../src/services/fakes/fakeGeolocation'
import type { SpeechLogEntry } from '../../src/services/fakes/fakeSpeech'

export type { FixtureConfig, GeoStep, ScenarioId, SpeechLogEntry }

declare global {
  interface Window {
    __cspViolations?: string[]
  }
}

/** 設定 window.__FIXTURE__（須在 page.goto 前呼叫）。 */
export async function setFixture(page: Page, cfg: FixtureConfig = {}): Promise<void> {
  await page.addInitScript((c) => {
    window.__FIXTURE__ = c
  }, cfg)
}

/** 選定位情境看板（之後此 page 的全部請求都帶 X-Fixture-Scenario）。 */
export async function useScenario(page: Page, scenario: ScenarioId): Promise<void> {
  await page.setExtraHTTPHeaders({ 'X-Fixture-Scenario': scenario })
}

/** 推進 FakeClock（會執行到期的計時器，如 60 s 自動更新）。 */
export async function advanceClock(page: Page, ms: number): Promise<void> {
  await page.evaluate((m) => window.__fixtureControls?.clock.advance(m), ms)
}

export async function clockNow(page: Page): Promise<string | undefined> {
  return page.evaluate(() => window.__fixtureControls?.clock.now())
}

/** FakeSpeech 的 speak／cancel 紀錄。 */
export async function speechLog(page: Page): Promise<SpeechLogEntry[]> {
  return page.evaluate(() => window.__fixtureControls?.speech.log() ?? [])
}

/** 模擬目前播報唸完。 */
export async function finishSpeech(page: Page): Promise<void> {
  await page.evaluate(() => window.__fixtureControls?.speech.finish())
}

/** 等替身控制介面就緒（fixture bootstrap 可能晚於 load 事件，太早呼叫會被 `?.` 靜默略過）。 */
async function controlsReady(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__fixtureControls !== undefined)
}

/** 換定位腳本。 */
export async function setGeoSteps(page: Page, steps: GeoStep[]): Promise<void> {
  await controlsReady(page)
  await page.evaluate((s) => window.__fixtureControls?.geolocation.setSteps(s), steps)
}

/** 權限中途撤銷。 */
export async function revokeGeolocation(page: Page): Promise<void> {
  await controlsReady(page)
  await page.evaluate(() => window.__fixtureControls?.geolocation.revoke())
}

/** 讀替身 storage 原始值。 */
export async function peekStorage(page: Page, key: string): Promise<string | null> {
  return page.evaluate((k) => window.__fixtureControls?.storage.peek(k) ?? null, key)
}

const CSP_CONSOLE = /Content Security Policy|Refused to (load|execute|apply|connect|frame)/i

/** 共用 test：自動斷言無 CSP 違規（CSP 於真實 FastAPI 伺服下驗證）。 */
export const test = base.extend<{ cspGuard: void }>({
  cspGuard: [
    async ({ page }, use) => {
      const consoleHits: string[] = []
      page.on('console', (msg) => {
        if (CSP_CONSOLE.test(msg.text())) consoleHits.push(`console: ${msg.text()}`)
      })
      await page.addInitScript(() => {
        window.__cspViolations = []
        document.addEventListener('securitypolicyviolation', (e) => {
          window.__cspViolations?.push(`${e.violatedDirective} ${e.blockedURI}`)
        })
      })
      await use()
      // 測試結束時仍在途的 page.route 攔截（如 ApiRoute 改寫中的 route.fetch）不再等待、其錯誤一律忽略
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      const events = await page.evaluate(() => window.__cspViolations ?? []).catch(() => [] as string[])
      expect([...consoleHits, ...events], 'CSP violations').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
