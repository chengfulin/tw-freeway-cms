/**
 * US7 收藏常用路段（T108）：AC-18、AC-19、AC-20、AC-P21、AC-P30、AC-S4、AC-S5（常用路段部分）、AC-S7；
 * FR-024（從常用路段進入後修改查詢還原）、FR-051 改名／刪除、FR-052（雙向、錯誤狀態仍可收藏）、FR-053、FR-054。
 * 收藏以 __FIXTURE__ storage 預設組（MemoryStorage，0／1／10 筆；state corrupt／unavailable／quota）製造；
 * AC-S4 拆為 (a) 不可用／額度不足 → 儲存失敗；(b) 整體無法解析 → 收藏成功覆蓋（偏離 D-9）。
 * 刪除確認後焦點落新的第一筆名稱或列表標題（003 FR-037，取代審查 R3）；「已收藏」為 aria-disabled 可聚焦（FR-037）。
 * v7 新增（T070）：AC-P16（里程起迄互換回歸）、AC-P17～AC-P24（P22～P24 另有鍵盤版）、US7 情境 13（schema 版本與遷移，FR-038）。
 * MemoryStorage 只存在單一頁面載入內，跨頁流程一律以 app 內導覽（不 page.goto）。
 * AC-S7 部分毀損以真實 localStorage（不設 __FIXTURE__）預寫 3 筆、其中 1 筆無法解析。
 */
import type { Page } from '@playwright/test'
import { advanceClock, expect, peekStorage, setFixture, test } from './helpers/fixture'
import { API, ApiRoute } from './helpers/apiRoute'
import { childRegions, regionSequence } from './helpers/regions'
import { favoritesPresetValue } from '../src/services/fakes/memoryStorage'

const ROUTE_1N = `/route?hw=1&from=${encodeURIComponent('頭份')}&to=${encodeURIComponent('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const ROUTE_3S = `/route?hw=3&from=${encodeURIComponent('木柵')}&to=${encodeURIComponent('安坑')}`

const favPanel = (page: Page) => page.locator('[data-region="favorites"]')
const favNames = (page: Page) => favPanel(page).locator('.fav-main b')
const favLabels = (page: Page) => favPanel(page).locator('.fav-main small')
/** 常用路段名稱按鈕（button.fav-main，依名稱精確比對）。 */
const favMain = (page: Page, name: string) =>
  favPanel(page)
    .locator('.fav-main')
    .filter({ has: page.locator('b').getByText(name, { exact: true }) })
const favBtn = (page: Page) => page.locator('[data-region="result-header"]').getByRole('button', { name: /^(收藏|已收藏)$/ })
const nameDialog = (page: Page) => page.getByRole('dialog')
const nameInput = (page: Page) => nameDialog(page).getByLabel('名稱')
const saveBtn = (page: Page) => nameDialog(page).getByRole('button', { name: '儲存' })
const toast = (page: Page) => page.getByRole('status')
const title = (page: Page) => page.locator('[data-region="result-header"] h2')
const hwSelect = (page: Page) => page.getByLabel('國道', { exact: true })
const fromSelect = (page: Page) => page.getByLabel('起點交流道')
const toSelect = (page: Page) => page.getByLabel('終點交流道')

// 0.2.0 us7.spec.ts:38 → v7 區塊順序（ui-contracts §3.1：banners 無則不輸出；result-grid 內 result-left／result-right；
// 示意改 direction-bar＋vertical-map，事件卡在示意內、`events` 區已移除）。0.2.0 :79、:145 兩處整列比對沿用此常數，強度不變
const RESULT_REGIONS = [
  'result-header',
  'result-grid',
  'result-left',
  'category-tags',
  'broadcast',
  'result-right',
  'direction-bar',
  'vertical-map',
  'other-messages',
  'foot',
]

async function openResult(page: Page, url: string): Promise<void> {
  await page.goto(url)
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

test.describe('favorites from result page', () => {
  test('AC-18 save 國 1 北向頭份→新竹 as 回新竹, appears on home (S1-06, S5-01, S3-05, S1-10)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '0' } })
    await page.goto('/')
    // S1-06 無收藏
    await expect(favPanel(page).getByRole('heading', { name: '常用路段' })).toBeVisible()
    await expect(favPanel(page)).toContainText('0 / 10')
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
    await expect(favPanel(page)).toContainText('收藏存在本機瀏覽器')
    expect(await childRegions(page)).toEqual(['app-header', 'home-tabs', 'mode-switch', 'ic-form', 'favorites'])

    await hwSelect(page).selectOption({ label: '國道 1 號' })
    await fromSelect(page).selectOption({ label: '頭份' })
    await toSelect(page).selectOption({ label: '新竹' })
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(favBtn(page)).toHaveText('收藏')
    await expect(favBtn(page)).toBeEnabled()

    // S5-01 收藏對話框
    await favBtn(page).click()
    await expect(nameDialog(page)).toBeVisible()
    await expect(nameDialog(page).getByRole('heading')).toHaveText('收藏路段')
    await expect(nameDialog(page).locator('.cond')).toHaveText('國 1 北向 頭份→新竹')
    await expect(nameInput(page)).toHaveValue('國 1 北向 頭份→新竹')
    await expect(nameInput(page)).toHaveAttribute('maxlength', '20')
    await expect(nameInput(page)).toBeFocused()
    await nameInput(page).fill('回新竹')
    await saveBtn(page).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(toast(page)).toHaveText('已加入常用路段')
    // S3-05 已收藏
    await expect(favBtn(page)).toHaveText('已收藏')
    // 0.2.0 us7.spec.ts:78 → v7 已收藏為 aria-disabled、可聚焦（003 FR-037）
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
    expect(await regionSequence(page)).toEqual(['app-root', ...RESULT_REGIONS])

    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(favNames(page)).toHaveText(['回新竹'])
    await expect(favLabels(page)).toHaveText(['國 1 北向 頭份→新竹'])
    await expect(favPanel(page)).toContainText('1 / 10')
    await expect(favPanel(page).locator('.empty')).toHaveCount(0)
  })

  test('AC-P30 dialog: clear disables 儲存, empty Enter does not save, Esc and backdrop cancel (S5-02)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '0' } })
    await openResult(page, ROUTE_1N)
    await favBtn(page).click()
    await nameInput(page).fill('')
    await expect(saveBtn(page)).toBeDisabled()
    await nameInput(page).press('Enter')
    await expect(nameDialog(page)).toBeVisible()
    await nameInput(page).fill('   ')
    await expect(saveBtn(page)).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('收藏')
    await expect(favBtn(page)).toBeEnabled()

    // 點背景取消
    await favBtn(page).click()
    await expect(nameDialog(page)).toBeVisible()
    await page.locator('.dialog-overlay').click({ position: { x: 5, y: 5 } })
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('收藏')

    // maxlength 20：鍵入 25 字只留 20
    await favBtn(page).click()
    await nameInput(page).fill('')
    await nameInput(page).pressSequentially('一二三四五六七八九十一二三四五六七八九十一二三四五')
    await expect(nameInput(page)).toHaveValue('一二三四五六七八九十一二三四五六七八九十')

    // Enter 儲存
    await nameInput(page).fill('回新竹')
    await nameInput(page).press('Enter')
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('已收藏')
  })

  test('FR-050 both-direction default name 國 1 雙向 頭份↔新竹 (S5-05); swapped both query is same favorite (FR-052)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '0' } })
    await openResult(page, ROUTE_1B)
    await favBtn(page).click()
    await expect(nameInput(page)).toHaveValue('國 1 雙向 頭份↔新竹')
    await saveBtn(page).click()
    await expect(favBtn(page)).toHaveText('已收藏')
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(favLabels(page)).toHaveText(['國 1 雙向 頭份↔新竹'])
    // 一鍵重查仍為雙向
    await favMain(page, '國 1 雙向 頭份↔新竹').click()
    await expect(page).toHaveURL(/both=1/)
    await expect(title(page)).toHaveText('國 1 雙向 頭份↔新竹')
    await expect(favBtn(page)).toHaveText('已收藏')
  })

  test('AC-19 / AC-P30 10 favorites: 收藏 disabled with fav-hint (S3-20)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await openResult(page, ROUTE_1N)
    await expect(favBtn(page)).toHaveText('收藏')
    // 0.2.0 us7.spec.ts:143 維持：滿 10 筆且未收藏仍為原生不可按（003 FR-036，S3-39）
    await expect(favBtn(page)).toBeDisabled()
    await expect(page.locator('[data-region="fav-hint"]')).toHaveText('常用路段已達 10 筆上限，請先刪除')
    expect(await regionSequence(page)).toEqual(['app-root', 'result-header', 'fav-hint', ...RESULT_REGIONS.slice(1)])
  })

  test('AC-19 10 favorites but current route already saved: 已收藏, no fav-hint', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await openResult(page, ROUTE_3S)
    await expect(favBtn(page)).toHaveText('已收藏')
    // 0.2.0 us7.spec.ts:152 → v7 已收藏為 aria-disabled、可聚焦（003 FR-036 已收藏優先、FR-037）
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
    await expect(page.locator('[data-region="fav-hint"]')).toHaveCount(0)
  })

  test('FR-052 error state can still save (never fetched)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.neverSucceeds(503)
    await setFixture(page, { storage: { favorites: '0' } })
    await page.goto(ROUTE_1N)
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(favBtn(page)).toBeEnabled()
    await favBtn(page).click()
    await expect(nameInput(page)).toHaveValue('國 1 北向 頭份→新竹')
    await saveBtn(page).click()
    await expect(toast(page)).toHaveText('已加入常用路段')
    await expect(favBtn(page)).toHaveText('已收藏')
  })
})

test.describe('favorites on home', () => {
  test('AC-20 click 通勤 goes straight to result; FR-024 修改查詢 restores 國 3 木柵→安坑 (S1-10 list, S3-10)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    await expect(favPanel(page)).toContainText('1 / 10')
    await expect(favNames(page)).toHaveText(['通勤'])
    await expect(favLabels(page)).toHaveText(['國 3 南向 木柵→安坑'])
    await expect(favPanel(page).getByRole('button', { name: '改名：通勤' })).toBeVisible()
    await expect(favPanel(page).getByRole('button', { name: '刪除：通勤' })).toBeVisible()
    expect(await childRegions(page)).toEqual(['app-header', 'home-tabs', 'mode-switch', 'ic-form', 'favorites'])

    await favMain(page, '通勤').click()
    await expect(page).toHaveURL(/\/route\?hw=3&from=%E6%9C%A8%E6%9F%B5&to=%E5%AE%89%E5%9D%91$/)
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(title(page)).toHaveText('國 3 南向 木柵→安坑')
    await expect(favBtn(page)).toHaveText('已收藏')
    // 0.2.0 us7.spec.ts:187 → v7 已收藏為 aria-disabled、可聚焦（003 FR-037）
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
    await expect(page.locator('[data-region="broadcast"] p.bc-sum')).toContainText(
      '國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店路肩有障礙。20 到 22K 木柵內側車道施工。',
    )

    await page.getByRole('button', { name: '← 修改查詢' }).click()
    const modes = page.getByRole('group', { name: '查詢方式' })
    await expect(modes.getByRole('button', { name: '交流道' })).toHaveAttribute('aria-pressed', 'true')
    await expect(hwSelect(page)).toHaveValue('3')
    await expect(fromSelect(page)).toHaveValue('木柵')
    await expect(toSelect(page)).toHaveValue('安坑')
    await expect(page.locator('[data-region="ic-form"]')).toContainText('方向：南向')
  })

  test('FR-024 km favorite restores 里程 sub-mode', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    await favMain(page, '國 5 南向 15–30K').click()
    await expect(title(page)).toHaveText('國 5 南向 15–30K')
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(page).toHaveURL(/mode=km/)
    await expect(page.locator('[data-region="km-form"]')).toBeVisible()
    await expect(page.getByLabel('起點里程')).toHaveValue('15')
    await expect(page.getByLabel('終點里程')).toHaveValue('30')
  })

  test('AC-P21 favorite with never-fetched data: 已收藏, 資料時間 —, 重試 (S3-17)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.neverSucceeds(503)
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    await favMain(page, '通勤').click()
    await expect(title(page)).toHaveText('國 3 南向 木柵→安坑')
    await expect(page.locator('[data-region="result-header"] .dt')).toHaveText('資料時間 —')
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(page.getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('已收藏')
    // 0.2.0 us7.spec.ts:224 → v7 已收藏為 aria-disabled、可聚焦（003 FR-037）
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
  })

  test('FR-051 rename 通勤 → 上班 (S5-03); empty disables 儲存', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    await favPanel(page).getByRole('button', { name: '改名：通勤' }).click()
    await expect(nameDialog(page).getByRole('heading')).toHaveText('修改名稱')
    await expect(nameDialog(page).locator('.cond')).toHaveText('國 3 南向 木柵→安坑')
    await expect(nameInput(page)).toHaveValue('通勤')
    await nameInput(page).fill('')
    await expect(saveBtn(page)).toBeDisabled()
    await nameInput(page).fill('上班')
    await saveBtn(page).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favNames(page)).toHaveText(['上班'])
    await expect(favPanel(page)).toContainText('1 / 10')
    await expect(favPanel(page).getByRole('button', { name: '改名：上班' })).toBeVisible()
    // Esc 取消改名不變更
    await favPanel(page).getByRole('button', { name: '改名：上班' }).click()
    await nameInput(page).fill('別的')
    await page.keyboard.press('Escape')
    await expect(favNames(page)).toHaveText(['上班'])
  })

  test('FR-051 delete needs confirm: 取消 keeps, 刪除 removes; to 0 shows empty text (S5-04)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    await favPanel(page).getByRole('button', { name: '刪除：通勤' }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm.getByRole('heading')).toHaveText('確定刪除「通勤」？')
    await confirm.getByRole('button', { name: '取消' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveText(['通勤'])
    await expect(favPanel(page)).toContainText('1 / 10')

    await favPanel(page).getByRole('button', { name: '刪除：通勤' }).click()
    await expect(confirm.getByRole('button', { name: '刪除' })).toHaveClass(/btn--danger/)
    await confirm.getByRole('button', { name: '刪除' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveCount(0)
    // 審查 R3：最後一筆刪除後焦點落在列表標題（不是 body）
    await expect(favPanel(page).getByRole('heading', { name: '常用路段' })).toBeFocused()
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true)
    await expect(favPanel(page)).toContainText('0 / 10')
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
  })

  test('FR-051 delete from 10 decrements count; 收藏 enabled again', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    await expect(favPanel(page)).toContainText('10 / 10')
    await favPanel(page).getByRole('button', { name: '刪除：上班' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '刪除' }).click()
    await expect(favPanel(page)).toContainText('9 / 10')
    await expect(favNames(page)).toHaveCount(9)
    // 0.2.0 us7.spec.ts:280-281 → v7 刪除後焦點落新的第一筆主按鈕（003 FR-037，取代審查 R3 的「下一筆」）
    await expect(favMain(page, '通勤')).toBeFocused()
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true)
    await hwSelect(page).selectOption({ label: '國道 1 號' })
    await fromSelect(page).selectOption({ label: '頭份' })
    await toSelect(page).selectOption({ label: '新竹' })
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(favBtn(page)).toBeEnabled()
    await expect(page.locator('[data-region="fav-hint"]')).toHaveCount(0)
  })
})

test.describe('storage and master-data failures', () => {
  test('AC-S4(a) storage unavailable: empty list; save fails inside dialog; query still works', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1', state: 'unavailable' } })
    await page.goto('/')
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
    await expect(favPanel(page)).toContainText('0 / 10')
    await hwSelect(page).selectOption({ label: '國道 1 號' })
    await fromSelect(page).selectOption({ label: '頭份' })
    await toSelect(page).selectOption({ label: '新竹' })
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    // 0.2.0 us7.spec.ts:302 → v7 事件卡在縱向示意內（`[data-region="events"]` 已移除）
    await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3)
    await favBtn(page).click()
    await saveBtn(page).click()
    await expect(nameDialog(page)).toBeVisible()
    await expect(nameDialog(page)).toContainText('儲存失敗，請稍後再試')
    await nameDialog(page).getByRole('button', { name: '取消' }).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('收藏')
    await expect(toast(page)).toBeHidden()
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
  })

  test('AC-S4(a) quota exceeded: save fails, not added', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1', state: 'quota' } })
    await openResult(page, ROUTE_1N)
    await favBtn(page).click()
    await saveBtn(page).click()
    await expect(nameDialog(page)).toContainText('儲存失敗，請稍後再試')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(favNames(page)).toHaveText(['通勤'])
    await expect(favPanel(page)).toContainText('1 / 10')
  })

  // AC-S4 (b)／偏離 D-9：整體無法解析 → 視為 0 筆；收藏成功並覆蓋毀損資料
  test('AC-S4(b) D-9 corrupt data: empty list, query works, save succeeds and overwrites', async ({ page }) => {
    await setFixture(page, { storage: { state: 'corrupt' } })
    await page.goto('/')
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
    await expect(favPanel(page)).toContainText('0 / 10')
    await hwSelect(page).selectOption({ label: '國道 1 號' })
    await fromSelect(page).selectOption({ label: '頭份' })
    await toSelect(page).selectOption({ label: '新竹' })
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    // 0.2.0 us7.spec.ts:337 → v7 事件卡在縱向示意內（`[data-region="events"]` 已移除）
    await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3)
    await favBtn(page).click()
    await saveBtn(page).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(toast(page)).toHaveText('已加入常用路段')
    await expect(favBtn(page)).toHaveText('已收藏')
    const raw = JSON.parse((await peekStorage(page, 'freeway.favorites.v1')) ?? 'null') as { version: number; items: { name: string }[] }
    expect(raw.version).toBe(1)
    expect(raw.items.map((f) => f.name)).toEqual(['國 1 北向 頭份→新竹'])
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(favNames(page)).toHaveText(['國 1 北向 頭份→新竹'])
    await expect(favPanel(page)).toContainText('1 / 10')
  })

  test('AC-S7 3 stored favorites with 1 unparseable: lists 2, count 2 / 10', async ({ page }) => {
    const preset = JSON.parse(favoritesPresetValue('10')) as { items: unknown[] }
    const raw = JSON.stringify({ version: 1, items: [preset.items[0], { id: 'bad', name: 42, query: null }, preset.items[1]] })
    await page.addInitScript((v) => {
      window.localStorage.setItem('freeway.favorites.v1', v)
    }, raw)
    await page.goto('/')
    await expect(favNames(page)).toHaveText(['通勤', '上班'])
    await expect(favPanel(page)).toContainText('2 / 10')
  })

  test('AC-S5 master data unavailable: favorites list still shown and usable (FR-054)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.failAlways(API.highways, 503)
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    await expect(page.locator('[data-region="master-error"]')).toBeVisible()
    await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
    await expect(favPanel(page)).toContainText('1 / 10')
    await expect(favNames(page)).toHaveText(['通勤'])
    await expect(favLabels(page)).toHaveText(['國 3 木柵→安坑'])

    // 改名可用
    await favPanel(page).getByRole('button', { name: '改名：通勤' }).click()
    await expect(nameInput(page)).toHaveValue('通勤')
    await nameInput(page).fill('上工')
    await saveBtn(page).click()
    await expect(favNames(page)).toHaveText(['上工'])
    // 刪除可用（取消）
    await favPanel(page).getByRole('button', { name: '刪除：上工' }).click()
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
    await expect(favNames(page)).toHaveText(['上工'])
    // 名稱可點：直接進結果頁
    await favMain(page, '上工').click()
    await expect(page).toHaveURL(/\/route\?hw=3&from=/)
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
  })
})

/* ---------------- v7（003 US7，T070）---------------- */

const ROUTE_5S_FULL = `/route?hw=5&from=${encodeURIComponent('南港系統')}&to=${encodeURIComponent('坪林')}`
const favHeading = (page: Page) => favPanel(page).getByRole('heading', { name: '常用路段' })

test.describe('v7 favorites (FR-033～FR-037)', () => {
  test('AC-P17 all-blank disables 儲存; "  通勤  " trimmed, same name allowed, appended last (S5-03, S1-23)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await openResult(page, ROUTE_1N)
    await favBtn(page).click()
    await nameInput(page).fill('   ')
    await expect(saveBtn(page)).toBeDisabled()
    await nameInput(page).press('Enter')
    await expect(nameDialog(page)).toBeVisible()
    await nameInput(page).fill('  通勤  ')
    await expect(saveBtn(page)).toBeEnabled()
    await saveBtn(page).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(toast(page)).toHaveText('已加入常用路段')
    const raw = JSON.parse((await peekStorage(page, 'freeway.favorites.v1')) ?? 'null') as { version: number; items: { name: string }[] }
    expect(raw.version).toBe(1)
    expect(raw.items.map((f) => f.name)).toEqual(['通勤', '通勤'])
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(favNames(page)).toHaveText(['通勤', '通勤'])
    await expect(favLabels(page)).toHaveText(['國 3 南向 木柵→安坑', '國 1 北向 頭份→新竹'])
    await expect(favPanel(page)).toContainText('2 / 10')
  })

  test('AC-P18 Enter opens S5 with prefilled name; after save focus stays on 已收藏 (aria-disabled) (S5-01, S3-07)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '0' } })
    await openResult(page, ROUTE_1N)
    await favBtn(page).focus()
    await page.keyboard.press('Enter')
    await expect(nameDialog(page)).toBeVisible()
    await expect(nameDialog(page).getByRole('heading')).toHaveText('收藏路段')
    await expect(nameInput(page)).toBeFocused()
    await expect(nameInput(page)).toHaveValue('國 1 北向 頭份→新竹')
    await nameInput(page).press('Enter')
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('已收藏')
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
    await expect(favBtn(page)).toBeFocused()
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('已收藏')
    await expect(toast(page)).toHaveText('已加入常用路段')
  })

  test('AC-P19 已收藏: Enter / Space / click do nothing, no scroll; Shift+Tab then Tab refocuses; focus kept after auto update (S3-22)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await openResult(page, ROUTE_3S)
    await expect(favBtn(page)).toHaveText('已收藏')
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
    await favBtn(page).focus()
    await expect(favBtn(page)).toBeFocused()
    const y0 = await page.evaluate(() => window.scrollY)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Space')
    // Playwright 的可操作性檢查把 aria-disabled 視為不可按，以 force 送出真實滑鼠點擊
    await favBtn(page).click({ force: true })
    await expect(nameDialog(page)).toHaveCount(0)
    expect(await page.evaluate(() => window.scrollY)).toBe(y0)
    await expect(favBtn(page)).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(favBtn(page)).not.toBeFocused()
    await page.keyboard.press('Tab')
    await expect(favBtn(page)).toBeFocused()
    await advanceClock(page, 60_000)
    await expect(page.locator('[data-region="result-header"] .dt')).toHaveText('資料時間 08:43（3 分鐘前）')
    await expect(favBtn(page)).toBeFocused()
    await expect(favBtn(page)).toHaveText('已收藏')
  })

  test('AC-P20 open 收藏 then cancel: focus returns to 收藏', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '0' } })
    await openResult(page, ROUTE_1N)
    await favBtn(page).click()
    await expect(nameDialog(page)).toBeVisible()
    await nameDialog(page).getByRole('button', { name: '取消' }).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('收藏')
    await expect(favBtn(page)).toBeFocused()
    // Esc 取消同樣回到「收藏」
    await favBtn(page).click()
    await page.keyboard.press('Escape')
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toBeFocused()
  })

  test('AC-P21 10 favorites: saved one is focusable 已收藏; 國 5 南港系統→坪林 收藏 disabled with fav-hint (S1-18, S3-39)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    await expect(favPanel(page)).toContainText('10 / 10')
    await favMain(page, '通勤').click()
    await expect(title(page)).toHaveText('國 3 南向 木柵→安坑')
    await expect(favBtn(page)).toHaveText('已收藏')
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
    await favBtn(page).focus()
    await expect(favBtn(page)).toBeFocused()
    await expect(page.locator('[data-region="fav-hint"]')).toHaveCount(0)

    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await hwSelect(page).selectOption({ label: '國道 5 號' })
    await fromSelect(page).selectOption({ label: '南港系統' })
    await toSelect(page).selectOption({ label: '坪林' })
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page).toHaveURL((u) => `${u.pathname}${u.search}` === ROUTE_5S_FULL)
    await expect(title(page)).toHaveText('國 5 南向 南港系統→坪林')
    await expect(favBtn(page)).toHaveText('收藏')
    await expect(favBtn(page)).toBeDisabled()
    await expect(page.locator('[data-region="fav-hint"]')).toHaveText('常用路段已達 10 筆上限，請先刪除')
  })

  test('AC-P22 delete confirm: initial focus 取消; Esc and 取消 keep item and return focus to 刪除 (S5-05)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    const del = favPanel(page).getByRole('button', { name: '刪除：通勤' })
    const confirm = page.getByRole('alertdialog')
    await del.click()
    await expect(confirm.getByRole('heading')).toHaveText('確定刪除「通勤」？')
    await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveText(['通勤'])
    await expect(del).toBeFocused()
    await del.click()
    await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
    await confirm.getByRole('button', { name: '取消' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveText(['通勤'])
    await expect(favPanel(page)).toContainText('1 / 10')
    await expect(del).toBeFocused()
  })

  test('AC-P23 after delete focus lands on new first item (S1-17)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    await favPanel(page).getByRole('button', { name: '刪除：回家' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '刪除' }).click()
    await expect(favNames(page)).toHaveCount(9)
    await expect(favMain(page, '通勤')).toBeFocused()
    // 刪第一筆：焦點落新的第一筆「上班」
    await favPanel(page).getByRole('button', { name: '刪除：通勤' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '刪除' }).click()
    await expect(favNames(page)).toHaveCount(8)
    await expect(favMain(page, '上班')).toBeFocused()
  })

  test('AC-P23 deleting the only favorite focuses 常用路段 heading with tabindex -1 (S1-17)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    await favPanel(page).getByRole('button', { name: '刪除：通勤' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '刪除' }).click()
    await expect(favNames(page)).toHaveCount(0)
    await expect(favHeading(page)).toBeFocused()
    await expect(favHeading(page)).toHaveAttribute('tabindex', '-1')
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
  })

  test('AC-P24 rename opens with name fully selected; after save focus returns to same row rename button (S5-04)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    await favPanel(page).getByRole('button', { name: '改名：通勤' }).click()
    await expect(nameDialog(page).getByRole('heading')).toHaveText('修改名稱')
    await expect(nameInput(page)).toBeFocused()
    await expect(nameInput(page)).toHaveValue('通勤')
    const sel = await nameInput(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd, el.value.length])
    expect(sel).toEqual([0, 2, 2])
    await nameInput(page).fill('上班')
    await saveBtn(page).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favNames(page)).toHaveText(['上班'])
    await expect(favPanel(page).getByRole('button', { name: '改名：上班' })).toBeFocused()
  })
})

const kmForm = (page: Page) => page.locator('[data-region="km-form"]')

/** 以鍵盤從該列名稱按鈕 Tab 到指定的列內按鈕（列內順序：名稱 → 改名 → 刪除）。 */
async function tabToRowButton(page: Page, name: string, which: '改名' | '刪除'): Promise<void> {
  await favMain(page, name).focus()
  await page.keyboard.press('Tab')
  if (which === '刪除') await page.keyboard.press('Tab')
  await expect(favPanel(page).getByRole('button', { name: `${which}：${name}` })).toBeFocused()
}

test.describe('v7 favorites keyboard and regression (AC-P16, AC-P17, AC-P22～AC-P24)', () => {
  test('AC-P16 km 國 5 南向 30/15 saved, then 15/30 is the same favorite (已收藏, aria-disabled)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '0' } })
    await page.goto('/?mode=km')
    await kmForm(page).getByLabel('國道', { exact: true }).selectOption({ label: '國道 5 號' })
    await kmForm(page).getByRole('group', { name: '方向' }).getByLabel('南向').check()
    await page.getByLabel('起點里程').fill('30')
    await page.getByLabel('終點里程').fill('15')
    await kmForm(page).getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(favBtn(page)).toHaveText('收藏')
    await favBtn(page).click()
    await expect(nameInput(page)).toHaveValue('國 5 南向 15–30K')
    await expect(nameInput(page)).toHaveAttribute('maxlength', '20')
    await saveBtn(page).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favBtn(page)).toHaveText('已收藏')

    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(kmForm(page)).toBeVisible()
    await page.getByLabel('起點里程').fill('15')
    await page.getByLabel('終點里程').fill('30')
    await kmForm(page).getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page).toHaveURL(/a=15/)
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(favBtn(page)).toHaveText('已收藏')
    await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(favBtn(page)).not.toHaveAttribute('disabled')
    const raw = JSON.parse((await peekStorage(page, 'freeway.favorites.v1')) ?? 'null') as { items: unknown[] }
    expect(raw.items).toHaveLength(1)
  })

  test('AC-P17 rename dialog: all-blank disables 儲存 and Enter does not save; "  通勤  " trimmed, same name allowed (S5-03)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    await favPanel(page).getByRole('button', { name: '改名：上班' }).click()
    await expect(nameDialog(page).getByRole('heading')).toHaveText('修改名稱')
    await nameInput(page).fill('   ')
    await expect(saveBtn(page)).toBeDisabled()
    await nameInput(page).press('Enter')
    await expect(nameDialog(page)).toBeVisible()
    await expect(favNames(page).nth(1)).toHaveText('上班')
    await nameInput(page).fill('  通勤  ')
    await expect(saveBtn(page)).toBeEnabled()
    await saveBtn(page).click()
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favNames(page).nth(0)).toHaveText('通勤')
    await expect(favNames(page).nth(1)).toHaveText('通勤')
    await expect(favPanel(page)).toContainText('10 / 10')
    const raw = JSON.parse((await peekStorage(page, 'freeway.favorites.v1')) ?? 'null') as { items: { name: string }[] }
    expect(raw.items.map((f) => f.name).slice(0, 2)).toEqual(['通勤', '通勤'])
  })

  test('AC-P22 keyboard: Tab to row 2 刪除 + Enter, focus 取消; Esc and Enter on 取消 keep item, focus back to 刪除 (S5-05)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    const del = favPanel(page).getByRole('button', { name: '刪除：上班' })
    const confirm = page.getByRole('alertdialog')
    await tabToRowButton(page, '上班', '刪除')
    await page.keyboard.press('Enter')
    await expect(confirm.getByRole('heading')).toHaveText('確定刪除「上班」？')
    await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveCount(10)
    await expect(favNames(page).nth(1)).toHaveText('上班')
    await expect(del).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(confirm).toBeVisible()
    await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveCount(10)
    await expect(favNames(page).nth(1)).toHaveText('上班')
    await expect(favPanel(page)).toContainText('10 / 10')
    await expect(del).toBeFocused()
  })

  test('AC-P23 keyboard: Tab to 刪除 in confirm + Enter removes first of 10, focus lands on new first main button (S1-17)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    const confirm = page.getByRole('alertdialog')
    await tabToRowButton(page, '通勤', '刪除')
    await page.keyboard.press('Enter')
    await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(confirm.getByRole('button', { name: '刪除' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveCount(9)
    await expect(favNames(page).nth(0)).toHaveText('上班')
    await expect(favMain(page, '上班')).toBeFocused()
    await expect(favPanel(page)).toContainText('9 / 10')
  })

  test('AC-P23 keyboard: deleting the only favorite focuses 常用路段 heading (S1-17)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '1' } })
    await page.goto('/')
    const confirm = page.getByRole('alertdialog')
    await tabToRowButton(page, '通勤', '刪除')
    await page.keyboard.press('Enter')
    await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(confirm.getByRole('button', { name: '刪除' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirm).toHaveCount(0)
    await expect(favNames(page)).toHaveCount(0)
    await expect(favHeading(page)).toBeFocused()
    await expect(favHeading(page)).toHaveAttribute('tabindex', '-1')
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
  })

  test('AC-P24 keyboard: row 3 改名 Enter opens with name selected, type 測試 + Enter, focus back to 改名：測試 (S5-04)', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await page.goto('/')
    await tabToRowButton(page, '回家', '改名')
    await page.keyboard.press('Enter')
    await expect(nameDialog(page).getByRole('heading')).toHaveText('修改名稱')
    await expect(nameInput(page)).toBeFocused()
    await expect(nameInput(page)).toHaveValue('回家')
    const sel = await nameInput(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd, el.value.length])
    expect(sel).toEqual([0, 2, 2])
    // 全選狀態下直接鍵入即取代原名
    await page.keyboard.type('測試')
    await expect(nameInput(page)).toHaveValue('測試')
    await page.keyboard.press('Enter')
    await expect(nameDialog(page)).toHaveCount(0)
    await expect(favNames(page).nth(2)).toHaveText('測試')
    await expect(favNames(page)).toHaveCount(10)
    await expect(favPanel(page).getByRole('button', { name: '改名：測試' })).toBeFocused()
  })
})

test.describe('v7 favorites schema version (FR-038, US7 scenario 13)', () => {
  const KEY = 'freeway.favorites.v1'
  const preset = (JSON.parse(favoritesPresetValue('10')) as { items: unknown[] }).items

  /** 以真實 localStorage 預寫（不設 __FIXTURE__），並收集 console error／pageerror。 */
  async function seed(page: Page, raw: string): Promise<string[]> {
    const errors: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(
      ([k, v]) => {
        window.localStorage.setItem(k, v)
      },
      [KEY, raw] as const,
    )
    return errors
  }
  const readLs = (page: Page) => page.evaluate((k) => window.localStorage.getItem(k), KEY)

  test('0.2.0 version-1 data with 3 items: listed in order, one-click query, not rewritten', async ({ page }) => {
    const raw = JSON.stringify({ version: 1, items: preset.slice(0, 3) })
    const errors = await seed(page, raw)
    await page.goto('/')
    await expect(favNames(page)).toHaveText(['通勤', '上班', '回家'])
    await expect(favPanel(page)).toContainText('3 / 10')
    expect(await readLs(page)).toBe(raw)
    await favMain(page, '上班').click()
    await expect(page).toHaveURL(/\/route\?hw=1&from=%E6%B1%90%E6%AD%A2&to=%E4%BA%94%E8%82%A1$/)
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(favBtn(page)).toHaveText('已收藏')
    expect(errors).toEqual([])
  })

  test('array without version (version 0): 3 listed and storage gets version 1', async ({ page }) => {
    const errors = await seed(page, JSON.stringify(preset.slice(0, 3)))
    await page.goto('/')
    await expect(favNames(page)).toHaveText(['通勤', '上班', '回家'])
    await expect(favPanel(page)).toContainText('3 / 10')
    const stored = JSON.parse((await readLs(page)) ?? 'null') as { version: number; items: { name: string }[] }
    expect(stored.version).toBe(1)
    expect(stored.items.map((f) => f.name)).toEqual(['通勤', '上班', '回家'])
    expect(errors).toEqual([])
  })

  test('version 0 with 1 unparseable item: lists 2', async ({ page }) => {
    const errors = await seed(page, JSON.stringify([preset[0], { id: 'bad', name: 42, query: null }, preset[1]]))
    await page.goto('/')
    await expect(favNames(page)).toHaveText(['通勤', '上班'])
    await expect(favPanel(page)).toContainText('2 / 10')
    expect(errors).toEqual([])
  })

  test('version 2 (newer than current): 0 items, storage not overwritten', async ({ page }) => {
    const raw = JSON.stringify({ version: 2, items: preset.slice(0, 3) })
    const errors = await seed(page, raw)
    await page.goto('/')
    await expect(favPanel(page)).toContainText('0 / 10')
    await expect(favPanel(page).locator('.empty')).toHaveText('查詢路段後可按收藏')
    await expect(favNames(page)).toHaveCount(0)
    expect(await readLs(page)).toBe(raw)
    expect(errors).toEqual([])
  })
})
