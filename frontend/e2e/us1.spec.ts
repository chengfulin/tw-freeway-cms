/**
 * US1 以交流道起迄查詢路段路況（T057）：AC-01、AC-02、AC-03、AC-P4、AC-P27、AC-S5（查詢區部分）。
 * 跑在 FastAPI（APP_ENV=test TDX_MODE=fixture）＋dist-test；時鐘替身起點 08:45（台北）。
 * AC-S5「常用路段列表可用」由 US7 T108 驗。
 */
import type { Page } from '@playwright/test'
import { expect, setFixture, test } from './helpers/fixture'
import { API, ApiRoute } from './helpers/apiRoute'
import { childRegions, regionSequence } from './helpers/regions'

const hwSelect = (page: Page) => page.getByLabel('國道', { exact: true })
const fromSelect = (page: Page) => page.getByLabel('起點交流道')
const toSelect = (page: Page) => page.getByLabel('終點交流道')
const queryBtn = (page: Page) => page.getByRole('button', { name: '查詢', exact: true })
const icForm = (page: Page) => page.locator('[data-region="ic-form"]')

async function pick(page: Page, hw: string, from: string, to: string): Promise<void> {
  await hwSelect(page).selectOption({ label: hw })
  await fromSelect(page).selectOption({ label: from })
  await toSelect(page).selectOption({ label: to })
}

test.beforeEach(async ({ page }) => {
  await setFixture(page, {})
})

test('S1-01 default: region order, guidance, query disabled', async ({ page }) => {
  await page.goto('/')
  await expect(queryBtn(page)).toBeVisible()
  expect(await childRegions(page)).toEqual(['app-header', 'home-tabs', 'mode-switch', 'ic-form', 'favorites'])
  const modes = page.getByRole('group', { name: '查詢方式' })
  await expect(modes.getByRole('button', { name: '交流道' })).toHaveAttribute('aria-pressed', 'true')
  await expect(modes.getByRole('button', { name: '里程' })).toHaveAttribute('aria-pressed', 'false')
  await expect(hwSelect(page).locator('option')).toHaveText(['請選擇國道', '國道 1 號', '國道 2 號', '國道 3 號', '國道 5 號'])
  await expect(fromSelect(page)).toBeDisabled()
  await expect(fromSelect(page).locator('option').first()).toHaveText('請先選國道')
  await expect(icForm(page)).toContainText('方向：—')
  await expect(queryBtn(page)).toBeDisabled()
  await expect(icForm(page).locator('.hint')).toHaveText('請先選擇國道')
  await hwSelect(page).selectOption({ label: '國道 1 號' })
  await expect(icForm(page).locator('.hint')).toHaveText('請選擇起點與終點交流道')
  await expect(fromSelect(page).locator('option').first()).toHaveText('請選擇起點')
  // 只列該國道交流道並依里程排序（FR-002、FR-020）
  const names = await fromSelect(page).locator('option').allTextContents()
  expect(names.slice(1, 4)).toEqual(['基隆端', '汐止', '汐止系統'])
  expect(names).not.toContain('木柵')
})

test('AC-01 國 1 頭份→新竹 northbound result (S1-02, S3-02)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '頭份', '新竹')
  await expect(icForm(page)).toContainText('方向：北向')
  await expect(icForm(page).locator('.hint')).toHaveText('')
  await queryBtn(page).click()
  await expect(page.locator('[data-region="foot"]')).toBeVisible()
  await expect(page).toHaveURL(/\/route\?hw=1&from=%E9%A0%AD%E4%BB%BD&to=%E6%96%B0%E7%AB%B9$/)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 北向 頭份→新竹')
  await expect(page.getByText('資料時間 08:43（2 分鐘前）')).toBeVisible()
  await expect(page.getByRole('button', { name: '← 修改查詢' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重新整理' })).toBeVisible()
  await expect(page.locator('[data-region="events"] article')).toHaveCount(3)
  expect(await regionSequence(page)).toEqual([
    'app-root',
    'result-header',
    'banners',
    'result-grid',
    'category-tags',
    'broadcast',
    'mile-strip',
    'events',
    'other-messages',
    'foot',
  ])
  const strip = page.locator('[data-region="mile-strip"]')
  await expect(strip).toContainText('里程示意條')
  await expect(strip).toContainText('行進方向 →')
  await expect(strip.locator('.lb')).toHaveText(['頭份110.4K', '新竹系統99.6K', '新竹95.6K'])
  await expect(strip.getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' })).toBeVisible()
  const cards = page.locator('[data-region="events"] article')
  await expect(cards.locator('.ev-cat')).toHaveText(['事故', '壅塞', '施工封閉管制'])
  await expect(cards.locator('.ev-pos')).toHaveText(['96K（新竹）', '106–100K（頭份–新竹系統）', '108–107K（頭份）'])
  await expect(cards.nth(1)).toContainText('3 面看板')
  await expect(cards.nth(1)).toContainText('車速 30 以下')
  await expect(cards.nth(1).getByRole('button', { name: '展開原文' })).toHaveAttribute('aria-expanded', 'false')
  const others = page.locator('[data-region="other-messages"]')
  await expect(others.getByRole('heading')).toHaveText('其他看板訊息')
  await expect(others.locator('li')).toHaveText(['國 1 北向 105.0K天雨路滑 減速慢行', '國 1 北向 101.3K新竹出口車多 請提早變換車道'])
  await expect(page.locator('[data-region="foot"]')).toHaveText('資料僅為看板顯示文字，無訊息不代表一定順暢')
})

test('AC-02 / AC-P27 same origin and destination cannot be queried (S1-03)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '新竹', '新竹')
  await expect(queryBtn(page)).toBeDisabled()
  await expect(icForm(page).locator('.hint')).toHaveText('起點與終點需選不同交流道')
  await expect(icForm(page)).toContainText('方向：—')
})

test('AC-03 both directions show northbound and southbound zones (S3-07)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '頭份', '新竹')
  await page.getByLabel('雙向').check()
  await expect(icForm(page)).toContainText('方向：雙向')
  await queryBtn(page).click()
  await expect(page).toHaveURL(/both=1/)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 雙向 頭份↔新竹')
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['北向頭份→新竹', '南向新竹→頭份'])
  const zones = page.locator('.zone')
  await expect(zones).toHaveCount(2)
  await expect(zones.nth(0).locator('[data-region="mile-strip"]')).toHaveCount(1)
  await expect(zones.nth(1).locator('[data-region="mile-strip"]')).toHaveCount(1)
  await expect(zones.nth(0).locator('.ev-cat')).toHaveText(['事故', '壅塞', '施工封閉管制'])
  await expect(zones.nth(1).locator('.ev-pos')).toHaveText(['99–102K（新竹系統）'])
  await expect(zones.nth(1).locator('[data-region="other-messages"]')).toHaveCount(0)
  await expect(page.locator('[data-region="result-grid"] > aside [data-region="mile-strip"]')).toHaveCount(0)
})

test('AC-P4 修改查詢 restores 國 1 汐止→林口 southbound (S3-06, S1-09)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '汐止', '林口')
  await queryBtn(page).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 南向 汐止→林口')
  // 平面／高架兩層都列（FR-003）
  const cards = page.locator('[data-region="events"] article')
  await expect(cards.locator('.lyr')).toHaveText(['高架', '平面', '平面', '高架', '平面'])
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(hwSelect(page)).toHaveValue('1')
  await expect(fromSelect(page)).toHaveValue('汐止')
  await expect(toSelect(page)).toHaveValue('林口')
  await expect(icForm(page)).toContainText('方向：南向')
  await expect(page.getByLabel('雙向')).not.toBeChecked()
  await expect(queryBtn(page)).toBeEnabled()
})

test('changing highway clears endpoints but keeps both (FR-023)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '頭份', '新竹')
  await page.getByLabel('雙向').check()
  await hwSelect(page).selectOption({ label: '國道 3 號' })
  await expect(fromSelect(page)).toHaveValue('')
  await expect(toSelect(page)).toHaveValue('')
  await expect(page.getByLabel('雙向')).toBeChecked()
  await expect(icForm(page).locator('.hint')).toHaveText('請選擇起點與終點交流道')
})

test('no events in range shows empty state (FR-041, S3-09)', async ({ page }) => {
  await page.goto('/route?hw=2&from=%E6%A9%9F%E5%A0%B4%E7%AB%AF&to=%E5%A4%A7%E7%AB%B9')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 2 東向 機場端→大竹')
  await expect(page.locator('[data-region="events"]')).toHaveText('此範圍目前沒有狀況')
})

test('AC-S5 master data failure: error + retry, query disabled, 前方路況 tab usable', async ({ page }) => {
  const api = await ApiRoute.install(page)
  api.failAlways(API.highways, 503)
  await page.goto('/')
  const err = page.locator('[data-region="master-error"]')
  await expect(err).toContainText('目前無法取得交流道資料')
  await expect(queryBtn(page)).toBeDisabled()
  await page.getByRole('tab', { name: '前方路況' }).click()
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(page.getByRole('tab', { name: '前方路況' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '路段查詢' }).click()
  await expect(err).toBeVisible()
  api.recover()
  await err.getByRole('button', { name: '重試' }).click()
  await expect(err).toHaveCount(0)
  await pick(page, '國道 1 號', '頭份', '新竹')
  await expect(queryBtn(page)).toBeEnabled()
  await queryBtn(page).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 北向 頭份→新竹')
})
