/**
 * 跨瀏覽器冒煙（T118；SC-002、SC-006 自動冒煙部分）：全部測試標 @smoke，chromium、webkit、pixel7、iphone14 四個
 * project 皆跑（playwright.config.ts 的 grep）。主要流程：
 * - US1 交流道查詢頭份→新竹；US4 里程查詢國 5 南向 15–30K；US2 情境 A 開始定位到前方結果；US7 收藏後從首頁重查。
 * SC-002：先打一次 status 預熱共用快取，再量測「按下查詢（或點收藏）到結果內容（events 或空狀態）呈現」≤ 2 s。
 * 行動裝置模擬僅為冒煙；FR-019／SC-006 手機驗收以 T121 實機清單為準。
 * 003 T077 改寫（E2E 改寫守則、research R-8）：`[data-region="events"]` 已移除，事件卡改在縱向示意內；
 * 類別優先序排列改為縱向欄位排序（依上緣里程）。改寫處以「0.2.0 smoke.spec.ts:<行號>」註解標原行號。
 * SC-004 的 @smoke 案例在 scroll-anchor.spec.ts（category filter folds interchanges above the anchor），同樣於
 * webkit／pixel7／iphone14 project 執行。
 * 007 CR-01（R-01、R-02）：首頁兩個分頁與兩種結果頁皆可見資料來源字樣；結果頁的來源行在 foot 之後（DOM 順序）。
 */
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, setFixture, test, useScenario } from './helpers/fixture'

const LIMIT_MS = 2_000

async function warm(request: APIRequestContext, highways: string[]): Promise<void> {
  for (const hw of highways) expect((await request.get(`/api/v1/highways/${hw}/status`)).status()).toBe(200)
}

/** 動作到結果內容（縱向示意）可見的耗時。 */
async function timeToResult(page: Page, action: () => Promise<void>): Promise<number> {
  const t0 = Date.now()
  await action()
  // 0.2.0 smoke.spec.ts:21 events 區塊 → v7 縱向示意（事件卡與空狀態皆在示意／方向小標列，ui-contracts §3.1）
  await expect(page.locator('[data-region="vertical-map"]').first()).toBeVisible({ timeout: 10_000 })
  return Date.now() - t0
}

const SOURCE_TEXT = '資料來源：交通部運輸資料流通服務平臺（TDX）'

/** 007 CR-01：來源行逐字可見（首頁在 <main> 之後）。 */
async function expectSourceVisible(page: Page): Promise<void> {
  await expect(page.getByText(SOURCE_TEXT, { exact: true })).toBeVisible()
}

/** 007 CR-01：首頁來源行位於 <main> 之後。 */
async function expectSourceAfterMain(page: Page): Promise<void> {
  await expectSourceVisible(page)
  const after = await page.getByText(SOURCE_TEXT, { exact: true }).evaluate((el) => {
    const main = document.querySelector('main')
    return main !== null && !main.contains(el) && (main.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  })
  expect(after, 'source note after <main>').toBe(true)
}

/** 007 CR-01（R-02）：結果頁來源行可見且在 [data-region="foot"] 之後。 */
async function expectSourceAfterFoot(page: Page): Promise<void> {
  await expectSourceVisible(page)
  const after = await page.getByText(SOURCE_TEXT, { exact: true }).evaluate((el) => {
    const foot = document.querySelector('[data-region="foot"]')
    return foot !== null && !foot.contains(el) && (foot.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  })
  expect(after, 'source note after foot').toBe(true)
}

async function pickIc(page: Page, hw: string, from: string, to: string): Promise<void> {
  await page.getByLabel('國道', { exact: true }).selectOption({ label: hw })
  await page.getByLabel('起點交流道').selectOption({ label: from })
  await page.getByLabel('終點交流道').selectOption({ label: to })
}

test.describe('cross-browser smoke @smoke', () => {
  test('US1 interchange query 頭份→新竹 within 2 s', async ({ page, request }) => {
    await warm(request, ['1'])
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    // 007 CR-01-1：首頁「路段查詢」分頁
    await expectSourceAfterMain(page)
    await pickIc(page, '國道 1 號', '頭份', '新竹')
    await expect(page.locator('[data-region="ic-form"]')).toContainText('方向：北向')
    const ms = await timeToResult(page, () => page.getByRole('button', { name: '查詢', exact: true }).click())
    expect(ms, 'SC-002 query → result (ms)').toBeLessThanOrEqual(LIMIT_MS)
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 北向 頭份→新竹')
    // 0.2.0 smoke.spec.ts:41 → v7 示意內事件卡
    await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3)
    await expect(page.locator('[data-region="foot"]')).toBeVisible()
    // 007 CR-01-3：路段結果頁
    await expectSourceAfterFoot(page)
  })

  test('US4 km query 國 5 南向 15–30K within 2 s', async ({ page, request }) => {
    await warm(request, ['5'])
    await setFixture(page, {})
    await page.goto('/?mode=km')
    const form = page.locator('[data-region="km-form"]')
    await form.getByLabel('國道', { exact: true }).selectOption({ label: '國道 5 號' })
    await form.getByRole('group', { name: '方向' }).getByLabel('南向').check()
    await page.getByLabel('起點里程').fill('30')
    await page.getByLabel('終點里程').fill('15')
    const ms = await timeToResult(page, () => form.getByRole('button', { name: '查詢', exact: true }).click())
    expect(ms, 'SC-002 query → result (ms)').toBeLessThanOrEqual(LIMIT_MS)
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 5 南向 15–30K')
    // 0.2.0 smoke.spec.ts:57 類別優先序 ['事故', '壅塞'] → v7 縱向欄位排序（上緣里程：壅塞 15K、事故 18.4K、障礙 26K；
    // 南向卡片在左欄；D-1 E14＋E15 合併為一張兩段壅塞卡；v7 fixture 新增 E18 障礙）
    await expect(page.locator('[data-region="vertical-map"] .vc.cl article.ev .ev-cat')).toHaveText(['壅塞', '事故', '障礙'])
  })

  test('US2 情境 A locate to ahead result', async ({ page, request }) => {
    await useScenario(page, 'A')
    await setFixture(page, { geolocation: { scenario: 'A', steps: [{ kind: 'along', scenario: 'A', dkm: 0, heading: true }] } })
    await warm(request, ['3'])
    await page.goto('/ahead')
    // 007 CR-01-2：首頁「前方路況」分頁（未定位）
    await expectSourceAfterMain(page)
    const ms = await timeToResult(page, () => page.getByRole('button', { name: '開始定位' }).click())
    // 含首次載入國道折線；仍以 SC-002 上限作為冒煙門檻
    expect(ms, 'start locating → result (ms)').toBeLessThanOrEqual(LIMIT_MS)
    await expect(page).toHaveURL(/\/ahead\/result$/)
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 3 南向 約 31.2K（安坑附近）')
    // 0.2.0 smoke.spec.ts:70 → v7 示意內事件卡
    await expect(page.locator('[data-region="vertical-map"] article.ev .dist')).toHaveText(['前方 0.8 公里'])
    await expect(page.locator('[data-region="ahead-beyond"] article .ev-cat')).toHaveText('壅塞')
    // 007 CR-01-4：前方結果頁
    await expectSourceAfterFoot(page)
  })

  test('US7 save favorite then re-query from home within 2 s', async ({ page, request }) => {
    await warm(request, ['1'])
    await setFixture(page, { storage: { favorites: '0' } })
    await page.goto('/')
    await pickIc(page, '國道 1 號', '頭份', '新竹')
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    const fav = page.locator('[data-region="result-header"]').getByRole('button', { name: /^(收藏|已收藏)$/ })
    await fav.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('名稱').fill('回新竹')
    await dialog.getByRole('button', { name: '儲存' }).click()
    await expect(fav).toHaveText('已收藏')
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    const item = page.locator('[data-region="favorites"] .fav-main').filter({ hasText: '回新竹' })
    await expect(item).toBeVisible()
    const ms = await timeToResult(page, () => item.click())
    expect(ms, 'SC-002 favorite → result (ms)').toBeLessThanOrEqual(LIMIT_MS)
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 北向 頭份→新竹')
    await expect(fav).toHaveText('已收藏')
    // 0.2.0 smoke.spec.ts:94 → v7 示意內事件卡
    await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3)
  })
})
