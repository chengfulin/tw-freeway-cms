/**
 * FR-007 前端無憑證（T116）：走完 US1（交流道查詢）、US2（定位前方路況）、US4（里程查詢）主要流程，記錄頁面發出的全部請求：
 * - 主機皆為同源（FastAPI 同源提供 SPA 與 /api/v1）；
 * - 無 `Authorization` 標頭；
 * - 無任何請求帶座標參數（lat／lon；FR-033 投影在前端）；
 * - 全部回應 body 與 header 不含 TDX 主機、OAuth 欄位名、TDX_、Bearer，及環境中 TDX_CLIENT_ID／TDX_CLIENT_SECRET 的值。
 * 建置產物靜態掃描另見 `scripts/check-dist-secrets.mjs`（接在 `npm run lint`）。
 */
import type { Page, Request, Response } from '@playwright/test'
import { expect, setFixture, test, useScenario } from './helpers/fixture'

const FORBIDDEN = ['tdx.transportdata.tw', 'client_secret', 'client_id', 'TDX_', 'Bearer']
const SECRET_VALUES = ['TDX_CLIENT_ID', 'TDX_CLIENT_SECRET']
  .map((k) => process.env[k])
  .filter((v): v is string => typeof v === 'string' && v.trim().length >= 4)
const COORD_KEYS = /^(lat|lon|lng|latitude|longitude)$/i

interface Recorded {
  requests: { url: string; headers: Record<string, string>; postData: string | null }[]
  responses: Promise<{ url: string; headers: Record<string, string>; body: string }>[]
}

function record(page: Page): Recorded {
  const rec: Recorded = { requests: [], responses: [] }
  page.on('request', (req: Request) => {
    rec.requests.push({ url: req.url(), headers: req.headers(), postData: req.postData() })
  })
  page.on('response', (res: Response) => {
    rec.responses.push(
      (async () => {
        const body = await res.body().then(
          (b) => b.toString('utf8'),
          () => '',
        )
        return { url: res.url(), headers: await res.allHeaders(), body }
      })(),
    )
  })
  return rec
}

async function assertClean(rec: Recorded, baseURL: string): Promise<void> {
  const origin = new URL(baseURL).origin
  expect(rec.requests.length).toBeGreaterThan(0)
  for (const r of rec.requests) {
    const u = new URL(r.url)
    expect(u.origin, `request host: ${r.url}`).toBe(origin)
    expect(Object.keys(r.headers).map((h) => h.toLowerCase()), `Authorization on ${r.url}`).not.toContain('authorization')
    const keys = [...u.searchParams.keys()]
    expect(keys.filter((k) => COORD_KEYS.test(k)), `coordinate params on ${r.url}`).toEqual([])
    if (r.postData) expect(r.postData, `coordinates in body of ${r.url}`).not.toMatch(/"(lat|lon|lng|latitude|longitude)"\s*:/i)
  }
  const responses = await Promise.all(rec.responses)
  expect(responses.length).toBeGreaterThan(0)
  for (const res of responses) {
    const headerText = Object.entries(res.headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n')
    for (const needle of [...FORBIDDEN, ...SECRET_VALUES]) {
      const label = SECRET_VALUES.includes(needle) ? '<TDX credential value>' : needle
      expect(headerText.includes(needle), `${label} in response headers of ${res.url}`).toBe(false)
      expect(res.body.includes(needle), `${label} in response body of ${res.url}`).toBe(false)
    }
  }
}

test('US1 / US4 route queries: same-origin, no Authorization, no credentials in responses', async ({ page, baseURL }) => {
  const rec = record(page)
  await setFixture(page, { storage: { favorites: '1' } })
  // US1 交流道查詢
  await page.goto('/')
  await page.getByLabel('國道', { exact: true }).selectOption({ label: '國道 1 號' })
  await page.getByLabel('起點交流道').selectOption({ label: '頭份' })
  await page.getByLabel('終點交流道').selectOption({ label: '新竹' })
  await page.getByRole('button', { name: '查詢', exact: true }).click()
  // 0.2.0 no-credentials.spec.ts:76、:78 → 003 縱向示意（卡片在 vertical-map 內，R-8 補登）
  await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3)
  await page.locator('[data-region="result-header"]').getByRole('button', { name: '重新整理' }).click()
  await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3)
  // US4 里程查詢
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await page.getByRole('group', { name: '查詢方式' }).getByRole('button', { name: '里程' }).click()
  const km = page.locator('[data-region="km-form"]')
  await km.getByLabel('國道', { exact: true }).selectOption({ label: '國道 5 號' })
  await km.getByRole('group', { name: '方向' }).getByLabel('南向').check()
  await page.getByLabel('起點里程').fill('30')
  await page.getByLabel('終點里程').fill('15')
  await km.getByRole('button', { name: '查詢', exact: true }).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 5 南向 15–30K')
  // 0.2.0 no-credentials.spec.ts:89 → 003：卡片在 vertical-map 內；v7 fixture 新增 E18（國 5 南向 26K 障礙，T003），2→3（同 us4.spec.ts「001 AC-P28」）
  await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3) // 002 CR-03：E14＋E15 合併＋E18
  expect(rec.requests.some((r) => r.url.includes('/api/v1/highways/1/status'))).toBe(true)
  expect(rec.requests.some((r) => r.url.includes('/api/v1/highways/5/status'))).toBe(true)
  await assertClean(rec, baseURL ?? '')
})

test('US2 ahead (geolocation): no coordinates sent, same-origin, no credentials', async ({ page, baseURL }) => {
  const rec = record(page)
  await setFixture(page, { geolocation: { scenario: 'A', steps: [{ kind: 'along', scenario: 'A', dkm: 0, heading: true }] } })
  await useScenario(page, 'A')
  await page.goto('/ahead')
  await page.getByRole('button', { name: '開始定位' }).click()
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  await page.locator('[data-region="result-header"]').getByRole('button', { name: '重新整理' }).click()
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
  expect(rec.requests.some((r) => r.url.includes('/api/v1/geometry'))).toBe(true)
  expect(rec.requests.some((r) => r.url.includes('/api/v1/highways/3/status'))).toBe(true)
  await assertClean(rec, baseURL ?? '')
})
