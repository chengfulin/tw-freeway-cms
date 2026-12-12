/**
 * US7 收藏常用路段（T108）：AC-18、AC-19、AC-20、AC-P21、AC-P30、AC-S4、AC-S5（常用路段部分）、AC-S7；
 * FR-024（從常用路段進入後修改查詢還原）、FR-051 改名／刪除、FR-052（雙向、錯誤狀態仍可收藏）、FR-053、FR-054。
 * 收藏以 __FIXTURE__ storage 預設組（MemoryStorage，0／1／10 筆；state corrupt／unavailable／quota）製造；
 * AC-S4 拆為 (a) 不可用／額度不足 → 儲存失敗；(b) 整體無法解析 → 收藏成功覆蓋（偏離 D-9）。
 * 刪除確認後焦點移到下一筆名稱或列表標題（審查 R3）。
 * MemoryStorage 只存在單一頁面載入內，跨頁流程一律以 app 內導覽（不 page.goto）。
 * AC-S7 部分毀損以真實 localStorage（不設 __FIXTURE__）預寫 3 筆、其中 1 筆無法解析。
 */
import type { Page } from '@playwright/test'
import { expect, peekStorage, setFixture, test } from './helpers/fixture'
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

const RESULT_REGIONS = ['result-header', 'banners', 'result-grid', 'category-tags', 'broadcast', 'mile-strip', 'events', 'other-messages', 'foot']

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
    await expect(favBtn(page)).toBeDisabled()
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
    await expect(favBtn(page)).toBeDisabled()
    await expect(page.locator('[data-region="fav-hint"]')).toHaveText('常用路段已達 10 筆上限，請先刪除')
    expect(await regionSequence(page)).toEqual(['app-root', 'result-header', 'fav-hint', ...RESULT_REGIONS.slice(1)])
  })

  test('AC-19 10 favorites but current route already saved: 已收藏, no fav-hint', async ({ page }) => {
    await setFixture(page, { storage: { favorites: '10' } })
    await openResult(page, ROUTE_3S)
    await expect(favBtn(page)).toHaveText('已收藏')
    await expect(favBtn(page)).toBeDisabled()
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
    await expect(favBtn(page)).toBeDisabled()
    await expect(page.locator('[data-region="broadcast"] p.bc-sum')).toContainText(
      '國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店有障礙。20 到 22K 木柵施工封閉。',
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
    await expect(favBtn(page)).toBeDisabled()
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
    // 審查 R3：焦點移到下一筆（原第 3 筆「回家」）的名稱按鈕
    await expect(favMain(page, '回家')).toBeFocused()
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
    await expect(page.locator('[data-region="events"] article')).toHaveCount(3)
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
    await expect(page.locator('[data-region="events"] article')).toHaveCount(3)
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
