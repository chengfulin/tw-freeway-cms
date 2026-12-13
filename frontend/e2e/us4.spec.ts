/**
 * US4 以里程範圍查詢路段路況（T089）：AC-04、AC-05、AC-P28、AC-P29。
 * 跑在 FastAPI（APP_ENV=test TDX_MODE=fixture）＋dist-test；國 5 里程範圍以主資料為準（0–54.2K）。
 */
import type { Page } from '@playwright/test'
import { expect, setFixture, test } from './helpers/fixture'
import { childRegions } from './helpers/regions'

const kmForm = (page: Page) => page.locator('[data-region="km-form"]')
const hwSelect = (page: Page) => kmForm(page).getByLabel('國道', { exact: true })
const dirGroup = (page: Page) => kmForm(page).getByRole('group', { name: '方向' })
const kmA = (page: Page) => page.getByLabel('起點里程')
const kmB = (page: Page) => page.getByLabel('終點里程')
const queryBtn = (page: Page) => kmForm(page).getByRole('button', { name: '查詢', exact: true })
const hint = (page: Page) => kmForm(page).locator('.hint')
const helpA = (page: Page) => kmForm(page).locator('.help').nth(0)
const helpB = (page: Page) => kmForm(page).locator('.help').nth(1)
const RANGE_ERR = '超出國道 5 號里程範圍（0–54.2K）'

async function pick5South(page: Page): Promise<void> {
  await hwSelect(page).selectOption({ label: '國道 5 號' })
  await dirGroup(page).getByLabel('南向').check()
}

test.beforeEach(async ({ page }) => {
  await setFixture(page, {})
})

test('/?mode=km deep link opens km sub-mode; switching modes syncs the URL', async ({ page }) => {
  await page.goto('/?mode=km')
  await expect(kmForm(page)).toBeVisible()
  expect(await childRegions(page)).toEqual(['app-header', 'home-tabs', 'mode-switch', 'km-form', 'favorites'])
  const modes = page.getByRole('group', { name: '查詢方式' })
  await expect(modes.getByRole('button', { name: '里程' })).toHaveAttribute('aria-pressed', 'true')
  await expect(hint(page)).toHaveText('請先選擇國道')
  await expect(kmA(page)).toBeDisabled()
  await expect(kmA(page)).toHaveAttribute('placeholder', '例如 15')
  await expect(kmB(page)).toHaveAttribute('placeholder', '例如 30')
  await expect(queryBtn(page)).toBeDisabled()
  await modes.getByRole('button', { name: '交流道' }).click()
  await expect(page.locator('[data-region="ic-form"]')).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  await modes.getByRole('button', { name: '里程' }).click()
  await expect(page).toHaveURL(/\/\?mode=km$/)
})

test('AC-04 國 5 南向 30 與 15 → 15–30K (S3-21)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).fill('30')
  await kmB(page).fill('15')
  await expect(hint(page)).toHaveText('')
  await queryBtn(page).click()
  await expect(page).toHaveURL(/\/route\?hw=5&dir=S&a=30&b=15$/)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 5 南向 15–30K')
  await expect(page.locator('[data-region="foot"]')).toBeVisible()
  await expect(page.locator('[data-region="events"] article .ev-cat')).toHaveText(['事故', '壅塞']) // 002 CR-03：E14＋E15 合併
  // 示意條兩端點刻度「15K／起」「30K／迄」（S3-21；範圍內無交流道）
  const strip = page.locator('[data-region="mile-strip"]')
  await expect(strip.locator('.lb')).toHaveText(['15K起', '30K迄'])
  await expect(strip.locator('.tk')).toHaveCount(2)
  await expect(strip.getByRole('button')).toHaveCount(3) // 002 R-07：事故 1＋合併壅塞卡兩段
  await expect(page.locator('[data-region="events"] article').filter({ hasText: '壅塞' })).toContainText(
    '15–17.5K、26–29.5K（坪林–頭城）',
  )
})

test('km URL is validated against master data (out of range → home)', async ({ page }) => {
  await page.goto('/route?hw=5&dir=S&a=60&b=15')
  await expect(page).toHaveURL(/\/$/)
})

test('AC-05 out-of-range shows error after leaving the field; query disabled (S1-04)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmB(page).fill('15')
  await kmA(page).fill('60')
  // 輸入當下：查詢即不可按，但尚未出紅框
  await expect(queryBtn(page)).toBeDisabled()
  await expect(helpA(page)).toHaveText('')
  await expect(kmA(page)).not.toHaveAttribute('aria-invalid', 'true')
  await kmA(page).blur()
  await expect(helpA(page)).toHaveText(RANGE_ERR)
  await expect(kmA(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(kmForm(page).locator('.num.bad')).toHaveCount(1)
  await expect(queryBtn(page)).toBeDisabled()
  await expect(hint(page)).toHaveText('里程超出範圍，請修正')
})

test('AC-P28 direction options, sanitize, nearest IC, guidance sequence, result counts', async ({ page }) => {
  await page.goto('/?mode=km')
  await hwSelect(page).selectOption({ label: '國道 5 號' })
  await expect(dirGroup(page).getByRole('radio')).toHaveCount(2)
  await expect(dirGroup(page).locator('label')).toHaveText(['北向', '南向'])
  await expect(hint(page)).toHaveText('請選擇方向')
  await dirGroup(page).getByLabel('南向').check()
  await expect(hint(page)).toHaveText('請填入起點與終點里程')

  await kmA(page).fill('12.345')
  await expect(kmA(page)).toHaveValue('12.3')
  await expect(helpA(page)).toHaveText('最近交流道：坪林')
  await kmA(page).fill('')
  await kmA(page).pressSequentially('1a2.3.45')
  await expect(kmA(page)).toHaveValue('12.3')

  await kmA(page).fill('60')
  await expect(queryBtn(page)).toBeDisabled()
  await expect(helpA(page)).toHaveText('')
  await kmA(page).blur()
  await expect(helpA(page)).toHaveText(RANGE_ERR)
  await expect(hint(page)).toHaveText('請填入起點與終點里程')
  await kmB(page).fill('15')
  await expect(hint(page)).toHaveText('里程超出範圍，請修正')
  await expect(helpB(page)).toHaveText('最近交流道：坪林')
  await expect(queryBtn(page)).toBeDisabled()

  await kmA(page).fill('30')
  await expect(helpA(page)).toHaveText('最近交流道：頭城')
  await expect(kmForm(page).locator('.num.bad')).toHaveCount(0)
  await expect(queryBtn(page)).toBeEnabled()
  await queryBtn(page).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 5 南向 15–30K')
  const cards = page.locator('[data-region="events"] article')
  await expect(cards).toHaveCount(2) // 002 CR-03
  await expect(cards.locator('.ev-cat')).toHaveText(['事故', '壅塞']) // 002 CR-03：E14＋E15 合併
})

test('AC-P29 修改查詢 restores km form; same km; changing highway clears (S1-05)', async ({ page }) => {
  await page.goto('/route?hw=5&dir=S&a=30&b=15')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 5 南向 15–30K')
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await expect(page).toHaveURL(/\/\?mode=km$/)
  await expect(hwSelect(page)).toHaveValue('5')
  await expect(dirGroup(page).getByLabel('南向')).toBeChecked()
  await expect(kmA(page)).toHaveValue('30')
  await expect(kmB(page)).toHaveValue('15')
  await expect(queryBtn(page)).toBeEnabled()

  await kmA(page).fill('20')
  await kmB(page).fill('20')
  await expect(hint(page)).toHaveText('起迄里程需不同')
  await expect(hint(page)).toHaveClass(/hint--warn/)
  await expect(queryBtn(page)).toBeDisabled()

  await hwSelect(page).selectOption({ label: '國道 2 號' })
  await expect(kmA(page)).toHaveValue('')
  await expect(kmB(page)).toHaveValue('')
  await expect(dirGroup(page).locator('label')).toHaveText(['東向', '西向'])
  await expect(dirGroup(page).getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(hint(page)).toHaveText('請選擇方向')
})
