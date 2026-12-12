/**
 * E2E 骨架驗證（T054）：webServer（FastAPI＋dist-test）可啟動、SPA 與 /api/v1 同源、
 * __FIXTURE__ 替身注入、X-Fixture-Scenario 情境、page.route 改寫、CSP 無違規（共用 test 自動斷言）。
 */
import { advanceClock, clockNow, expect, setFixture, test, useScenario } from './helpers/fixture'
import { API, ApiRoute } from './helpers/apiRoute'
import { childRegions } from './helpers/regions'

test('serves the SPA shell and API from FastAPI', async ({ page, request }) => {
  const health = await request.get('/api/v1/health')
  expect(health.status()).toBe(200)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('國道即時路況')
  expect(await childRegions(page)).toEqual(['app-header', 'home-tabs', 'mode-switch', 'ic-form', 'favorites'])
  await expect(page.getByRole('tab', { name: '路段查詢' })).toHaveAttribute('aria-selected', 'true')
})

test('SPA fallback and /ahead/result guard', async ({ page }) => {
  await page.goto('/ahead/result')
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(page.getByRole('tab', { name: '前方路況' })).toHaveAttribute('aria-selected', 'true')
})

test('fixture controls are injected (clock starts 08:45 Taipei)', async ({ page }) => {
  await setFixture(page, { geolocation: { scenario: 'A' }, speech: { supported: true }, storage: { favorites: '1' } })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(await clockNow(page)).toBe('2026-12-12T00:45:00.000Z')
  await advanceClock(page, 60_000)
  expect(await clockNow(page)).toBe('2026-12-12T00:46:00.000Z')
})

test('scenario header selects scenario boards', async ({ page }) => {
  await useScenario(page, 'B')
  await page.goto('/')
  const texts = await page.evaluate(async () => {
    const r = await fetch('/api/v1/highways/3/status')
    const j = (await r.json()) as { messages: { text: string }[] }
    return j.messages.map((m) => m.text)
  })
  expect(texts).toContain('注意側風 減速慢行')
  expect(texts).not.toContain('注意車距 減速慢行')
})

test('page.route rewrites and fails /api/v1', async ({ page }) => {
  const api = await ApiRoute.install(page)
  api.failNext(API.status, 429).removeEvents((e) => e.category === 'accident')
  await page.goto('/')
  const results = await page.evaluate(async () => {
    const a = await fetch('/api/v1/highways/3/status')
    const b = await fetch('/api/v1/highways/3/status')
    const j = (await b.json()) as { events: { category: string }[] }
    return { first: a.status, second: b.status, cats: j.events.map((e) => e.category) }
  })
  expect(results.first).toBe(429)
  expect(results.second).toBe(200)
  expect(results.cats).not.toContain('accident')
  expect(api.requests.filter((p) => p.endsWith('/status'))).toHaveLength(2)
})
