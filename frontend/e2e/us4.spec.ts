/**
 * US4 以里程範圍查詢路段路況（0.2.0 T089；003 T054 改寫、T055 新增）：AC-04、AC-05、001 AC-P28、001 AC-P29、
 * AC-P1～AC-P9、US4 情境 12～16（FR-004、FR-005、FR-007～FR-009）。
 * 跑在 FastAPI（APP_ENV=test TDX_MODE=fixture）＋dist-test；國 5 里程範圍以主資料為準（0–54.2K）。
 * 003 改寫（E2E 改寫守則、research R-8）：橫向示意／類別優先序改為縱向示意（ui-contracts §3）；
 * 改寫處以「0.2.0 us4.spec.ts:<行號>」註解標原行號，斷言數不減。001 的 AC-P28、AC-P29 改名「001 AC-P28」「001 AC-P29」
 * （v7 同名條目屬 US2、US1）。v7 fixture 國 5 南向 15–30K 多 E18（26K 障礙「散落物」，T003）。
 * FR-006（〔回歸〕001 FR-025～FR-029）由「001 AC-P28」（方向選項、sanitize、最近交流道、提示序列）與「001 AC-P29」
 * （換國道清空）守住，不另寫。
 */
import type { Page } from '@playwright/test'
import { advanceClock, expect, setFixture, test, useScenario } from './helpers/fixture'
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
const modeBtn = (page: Page, name: '交流道' | '里程') => page.getByRole('group', { name: '查詢方式' }).getByRole('button', { name })
const icForm = (page: Page) => page.locator('[data-region="ic-form"]')
const badFields = (page: Page) => kmForm(page).locator('.num.bad')
// 0.2.0 us4.spec.ts:57-65、123-125 `[data-region="events"]`／`[data-region="mile-strip"]` → v7 縱向示意（ui-contracts §3）
const vmap = (page: Page) => page.locator('[data-region="vertical-map"]')
const leftCards = (page: Page) => vmap(page).locator('.vc.cl article.ev')
const rightCards = (page: Page) => vmap(page).locator('.vc.cr article.ev')
const nodeLabels = (page: Page) => vmap(page).locator('.nlab')
// 前方路況（S2）
const panel = (page: Page) => page.locator('[data-region="locate-panel"]')
const startBtn = (page: Page) => page.getByRole('button', { name: '開始定位' })
const switchBtn = (page: Page) => page.getByRole('button', { name: '改用路段查詢' })
const homeTab = (page: Page, name: '路段查詢' | '前方路況') => page.getByRole('tab', { name })

/** 全選欄位內容後輸入（使用者以鍵盤全選取代，AC-P6、AC-P9）。 */
async function selectAllType(page: Page, field: ReturnType<typeof kmA>, text: string): Promise<void> {
  await field.click()
  await field.press('ControlOrMeta+a')
  await field.pressSequentially(text)
}

/** 里程子模式國 5 南向，起點 60、終點 70，兩欄皆已離開（兩欄紅框）。 */
async function twoRedFields(page: Page): Promise<void> {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('60')
  await kmA(page).press('Tab')
  await kmB(page).pressSequentially('70')
  await kmB(page).press('Tab')
  await expectTwoRed(page, '60', '70')
}

async function expectTwoRed(page: Page, a: string, b: string): Promise<void> {
  await expect(hwSelect(page)).toHaveValue('5')
  await expect(dirGroup(page).getByLabel('南向')).toBeChecked()
  await expect(kmA(page)).toHaveValue(a)
  await expect(kmB(page)).toHaveValue(b)
  await expect(helpA(page)).toHaveText(RANGE_ERR)
  await expect(helpB(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(2)
  await expect(hint(page)).toHaveText('里程超出範圍，請修正')
  await expect(queryBtn(page)).toBeDisabled()
}

const FIX_INTERVAL_MS = 6_000
async function geoCalls(page: Page): Promise<number> {
  return page.evaluate(() => window.__fixtureControls?.geolocation.calls() ?? 0)
}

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

// 003 〔回歸〕AC-04：截圖編號改 v7（S1-16、S3-26）
test('AC-04 國 5 南向 30 與 15 → 15–30K (S1-16, S3-26)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).fill('30')
  await kmB(page).fill('15')
  await expect(hint(page)).toHaveText('')
  await queryBtn(page).click()
  await expect(page).toHaveURL(/\/route\?hw=5&dir=S&a=30&b=15$/)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 5 南向 15–30K')
  await expect(page.locator('[data-region="foot"]')).toBeVisible()
  // 0.2.0 us4.spec.ts:57 → v7 南向卡在左欄、依上緣里程排列（壅塞 15K 先於事故 18.4K）；v7 fixture 多 E18 障礙 26K
  await expect(leftCards(page).locator('.ev-cat')).toHaveText(['壅塞', '事故', '障礙']) // 002 CR-03：E14＋E15 合併
  await expect(rightCards(page)).toHaveCount(0)
  // 0.2.0 us4.spec.ts:59-60 → v7 軸線兩端點「15K（近坪林）」「30K（近頭城）」（FR-023；範圍內無交流道）
  await expect(nodeLabels(page)).toHaveText(['15K（近坪林）', '30K（近頭城）'])
  // 0.2.0 us4.spec.ts:61 → v7 節點列 2 個（皆為端點）
  await expect(vmap(page).locator('.vr.nd')).toHaveCount(2)
  await expect(vmap(page).locator('.nlab.end')).toHaveCount(2)
  // 0.2.0 us4.spec.ts:62 → v7 色段：事故 1＋合併壅塞卡兩段＋E18 障礙 1（002 R-07）
  await expect(vmap(page).locator('.vseg')).toHaveCount(4)
  // 0.2.0 us4.spec.ts:63-65 → v7 位置只在展開時顯示（FR-002）
  const jam = leftCards(page).filter({ hasText: '壅塞' })
  await jam.getByRole('button', { name: '展開原文' }).click()
  await expect(jam).toContainText('15–17.5K、26–29.5K（坪林–頭城）')
})

test('km URL is validated against master data (out of range → home)', async ({ page }) => {
  await page.goto('/route?hw=5&dir=S&a=60&b=15')
  await expect(page).toHaveURL(/\/$/)
})

// 003 〔回歸〕AC-05：截圖編號改 v7 S1-13
test('AC-05 out-of-range shows error after leaving the field; query disabled (S1-13)', async ({ page }) => {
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

// 003：001 的 AC-P28 改名「001 AC-P28」（v7 AC-P28 屬 US2）；FR-006 回歸
test('001 AC-P28 direction options, sanitize, nearest IC, guidance sequence, result counts', async ({ page }) => {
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
  // 0.2.0 us4.spec.ts:123-125 → v7 卡片在縱向示意左欄（南向），依上緣里程；v7 fixture 多 E18 障礙
  const cards = vmap(page).locator('article.ev')
  await expect(cards).toHaveCount(3) // 002 CR-03
  await expect(cards.locator('.ev-cat')).toHaveText(['壅塞', '事故', '障礙']) // 002 CR-03：E14＋E15 合併
})

// 003：001 的 AC-P29 改名「001 AC-P29」（v7 AC-P29 屬 US1）；截圖編號改 v7 S1-22、S1-10；FR-006 回歸（換國道清空）
test('001 AC-P29 修改查詢 restores km form; same km; changing highway clears (S1-22, S1-10)', async ({ page }) => {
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

/* ---------------- 003 〔新增〕v7 情境（T055；FR-004、FR-005、FR-007～FR-009） ---------------- */

// AC-P1：輸入當下不出紅框；查詢不可按（v7#1、v6#19）
test('AC-P1 typing 60 without leaving: no red, hint, query disabled (S1-12)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('60')
  await expect(kmA(page)).toBeFocused()
  await expect(kmA(page)).toHaveValue('60')
  await expect(badFields(page)).toHaveCount(0)
  await expect(kmA(page)).not.toHaveAttribute('aria-invalid', 'true')
  await expect(helpA(page)).toHaveText('')
  await expect(hint(page)).toHaveText('請填入起點與終點里程')
  await expect(queryBtn(page)).toBeDisabled()
})

// AC-P2：第一次離開起點欄 → 紅框與範圍文字（v7#2、v6#20）
test('AC-P2 Tab out of the field first time: red and range text (S1-13)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('60')
  await kmA(page).press('Tab')
  await expect(kmB(page)).toBeFocused()
  await expect(helpA(page)).toHaveText('超出國道 5 號里程範圍（0–54.2K）')
  await expect(kmA(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(badFields(page)).toHaveCount(1)
  await expect(queryBtn(page)).toBeDisabled()
})

// AC-P3、AC-P4：手動清空不判定超出；不重置「已離開過」（v7#3～#6、v6#24）
test('AC-P3 AC-P4 manual clearing: empty is never red; touched kept so 70 is red at once', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('60')
  await kmA(page).press('Tab')
  await expect(badFields(page)).toHaveCount(1)
  // 全選刪除
  await kmA(page).click()
  await kmA(page).press('ControlOrMeta+a')
  await kmA(page).press('Backspace')
  await expect(kmA(page)).toHaveValue('')
  await expect(badFields(page)).toHaveCount(0)
  await expect(helpA(page)).toHaveText('')
  // 逐字刪到空
  await kmA(page).pressSequentially('60')
  await expect(badFields(page)).toHaveCount(1)
  await kmA(page).press('Backspace')
  await expect(kmA(page)).toHaveValue('6')
  await expect(badFields(page)).toHaveCount(0)
  await kmA(page).press('Backspace')
  await expect(kmA(page)).toHaveValue('')
  await expect(badFields(page)).toHaveCount(0)
  // 空值時離開：仍沒有紅框
  await kmA(page).press('Tab')
  await expect(badFields(page)).toHaveCount(0)
  await expect(helpA(page)).toHaveText('')
  await expect(hint(page)).toHaveText('請填入起點與終點里程')
  // AC-P4：不離開直接輸入 70 → 當下紅框
  await kmA(page).click()
  await kmA(page).pressSequentially('70')
  await expect(kmA(page)).toBeFocused()
  await expect(helpA(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(1)
})

// AC-P5：兩欄都已離開過 → 輸入當下兩欄紅框；提示「里程超出範圍，請修正」（v7#7、#8）
test('AC-P5 both fields touched: both red while typing (S1-14)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('20')
  await kmA(page).press('Tab')
  await kmB(page).pressSequentially('30')
  await kmB(page).press('Tab')
  await expect(badFields(page)).toHaveCount(0)
  await selectAllType(page, kmB(page), '70')
  await expect(kmB(page)).toBeFocused()
  await expect(helpB(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(1)
  await selectAllType(page, kmA(page), '80')
  await expect(kmA(page)).toBeFocused()
  await expect(helpA(page)).toHaveText(RANGE_ERR)
  await expect(helpB(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(2)
  await expect(hint(page)).toHaveText('里程超出範圍，請修正')
  await expect(hint(page)).toHaveClass(/hint--warn/)
  await expect(queryBtn(page)).toBeDisabled()
})

// AC-P6：終點未離開過不出紅框；超出優先於起迄相同（v6#21–#23；FR-005）
test('AC-P6 untouched end field, nearest IC, out of range wins over same (S1-15)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('60')
  await kmA(page).press('Tab')
  await expect(badFields(page)).toHaveCount(1)
  // 終點輸入 70：終點從未離開過 → 無紅框；提示已是超出範圍
  await kmB(page).pressSequentially('70')
  await expect(helpB(page)).toHaveText('')
  await expect(kmB(page)).not.toHaveAttribute('aria-invalid', 'true')
  await expect(hint(page)).toHaveText('里程超出範圍，請修正')
  // Shift+Tab 回起點：終點第一次離開 → 紅框
  await kmB(page).press('Shift+Tab')
  await expect(kmA(page)).toBeFocused()
  await expect(helpB(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(2)
  // 起點全選輸入 20：起點紅框當下消失、顯示最近交流道
  await kmA(page).press('ControlOrMeta+a')
  await kmA(page).pressSequentially('20')
  await expect(helpA(page)).toHaveText('最近交流道：坪林')
  await expect(kmA(page)).not.toHaveAttribute('aria-invalid', 'true')
  await expect(badFields(page)).toHaveCount(1)
  // 起點再輸入 70：紅框即時出現
  await kmA(page).press('ControlOrMeta+a')
  await kmA(page).pressSequentially('70')
  await expect(helpA(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(2)
  // 70／70：提示「里程超出範圍，請修正」，不顯示「起迄里程需不同」
  await expect(kmA(page)).toHaveValue('70')
  await expect(kmB(page)).toHaveValue('70')
  await expect(hint(page)).toHaveText('里程超出範圍，請修正')
  await expect(kmForm(page)).not.toContainText('起迄里程需不同')
  await expect(queryBtn(page)).toBeDisabled()
})

// AC-P7：切換子模式、或定位被拒「改用路段查詢」後切回里程：值與紅框仍在（v6#25、#26；FR-004）
test('AC-P7 switching sub-mode or 改用路段查詢 keeps km values and red (S1-20)', async ({ page }) => {
  await setFixture(page, { geolocation: { scenario: 'A', mode: 'denied' } })
  await useScenario(page, 'A')
  await twoRedFields(page)
  await modeBtn(page, '交流道').click()
  await expect(icForm(page)).toBeVisible()
  await modeBtn(page, '里程').click()
  await expectTwoRed(page, '60', '70')
  // 前方路況定位被拒 → 改用路段查詢（進入交流道子模式，國道空、雙向取消）
  await homeTab(page, '前方路況').click()
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  await switchBtn(page).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(modeBtn(page, '交流道')).toHaveAttribute('aria-pressed', 'true')
  await expect(icForm(page).getByLabel('國道', { exact: true })).toHaveValue('')
  await expect(icForm(page).getByLabel('雙向')).not.toBeChecked()
  await modeBtn(page, '里程').click()
  await expectTwoRed(page, '60', '70')
})

// AC-P8：里程子模式更換國道 5→3→5：清空並重置 touched（v6#27）
test('AC-P8 changing highway 5→3→5 clears fields and resets touched (S1-08)', async ({ page }) => {
  await twoRedFields(page)
  await hwSelect(page).selectOption({ label: '國道 3 號' })
  await hwSelect(page).selectOption({ label: '國道 5 號' })
  await expect(kmA(page)).toHaveValue('')
  await expect(kmB(page)).toHaveValue('')
  await expect(badFields(page)).toHaveCount(0)
  await expect(dirGroup(page).getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(hint(page)).toHaveText('請選擇方向')
  await dirGroup(page).getByLabel('南向').check()
  await kmA(page).click()
  await kmA(page).pressSequentially('60')
  await expect(helpA(page)).toHaveText('')
  await expect(badFields(page)).toHaveCount(0)
  await kmA(page).press('Tab')
  await expect(helpA(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(1)
})

// AC-P9：修改查詢還原里程條件且重置 touched；反向：交流道條件還原不動里程欄（v6#28、v7#9）
test('AC-P9 修改查詢 restores 30/15 without red; ic restore leaves km untouched (S1-22)', async ({ page }) => {
  await page.goto('/route?hw=5&dir=S&a=30&b=15')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 5 南向 15–30K')
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await expect(page).toHaveURL(/\/\?mode=km$/)
  await expect(kmA(page)).toHaveValue('30')
  await expect(kmB(page)).toHaveValue('15')
  await expect(badFields(page)).toHaveCount(0)
  await expect(helpA(page)).toHaveText('最近交流道：頭城')
  await expect(helpB(page)).toHaveText('最近交流道：坪林')
  await selectAllType(page, kmA(page), '70')
  await expect(kmA(page)).toHaveValue('70')
  await expect(helpA(page)).toHaveText('')
  await expect(badFields(page)).toHaveCount(0)
  await expect(queryBtn(page)).toBeDisabled()
  await expect(hint(page)).toHaveText('里程超出範圍，請修正')

  // 反向：里程欄已有紅框，以交流道條件查詢後「修改查詢」，切回里程子模式里程欄不變
  await twoRedFields(page)
  await modeBtn(page, '交流道').click()
  await icForm(page).getByLabel('國道', { exact: true }).selectOption({ label: '國道 1 號' })
  await page.getByLabel('起點交流道').selectOption({ label: '頭份' })
  await page.getByLabel('終點交流道').selectOption({ label: '新竹' })
  await icForm(page).getByRole('button', { name: '查詢', exact: true }).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 北向 頭份→新竹')
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await expect(modeBtn(page, '交流道')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('起點交流道')).toHaveValue('頭份')
  await modeBtn(page, '里程').click()
  await expectTwoRed(page, '60', '70')
})

// US4 情境 12：12.345 截為 12.3、最近交流道坪林；起迄在範圍內可查（S1-11、S1-16）
test('US4-12 12.345 → 12.3 with nearest 坪林; both in range is queryable (S1-11)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('12.345')
  await expect(kmA(page)).toHaveValue('12.3')
  await expect(helpA(page)).toHaveText('最近交流道：坪林')
  await kmB(page).click()
  await kmB(page).pressSequentially('30')
  await expect(helpB(page)).toHaveText('最近交流道：頭城')
  await expect(hint(page)).toHaveText('')
  await expect(queryBtn(page)).toBeEnabled()
})

// US4 情境 13：範圍含端點（FR-008）
test('US4-13 0 and 54.2 are in range; 54.3 is red after leaving (S1-13)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('0')
  await kmA(page).press('Tab')
  await kmB(page).pressSequentially('54.2')
  await kmB(page).press('Tab')
  await expect(badFields(page)).toHaveCount(0)
  await expect(helpA(page)).toHaveText('最近交流道：南港系統')
  await expect(helpB(page)).toHaveText('最近交流道：蘇澳')
  await expect(hint(page)).toHaveText('')
  await expect(queryBtn(page)).toBeEnabled()
  await selectAllType(page, kmB(page), '54.3')
  await kmB(page).press('Tab')
  await expect(helpB(page)).toHaveText(RANGE_ERR)
  await expect(badFields(page)).toHaveCount(1)
  await expect(queryBtn(page)).toBeDisabled()
})

// US4 情境 14：字元規則（FR-009）
test('US4-14 「1.2.3」→「1.2」, max 7 chars, lone「.」is empty (S1-09)', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  await kmA(page).pressSequentially('1.2.3')
  await expect(kmA(page)).toHaveValue('1.2')
  await kmA(page).press('ControlOrMeta+a')
  await kmA(page).pressSequentially('12345678')
  await expect(kmA(page)).toHaveValue('1234567')
  await kmA(page).press('ControlOrMeta+a')
  await kmA(page).pressSequentially('.')
  await expect(kmA(page)).toHaveValue('.')
  await kmB(page).click()
  await kmB(page).pressSequentially('15')
  await expect(hint(page)).toHaveText('請填入起點與終點里程')
  await expect(helpA(page)).toHaveText('')
  await expect(queryBtn(page)).toBeDisabled()
})

// US4 情境 15：等距取里程較小者；系統交流道與端點照常顯示（FR-007）
test('US4-15 nearest interchange: tie takes the smaller km; system IC and highway end shown', async ({ page }) => {
  await page.goto('/?mode=km')
  await pick5South(page)
  await kmA(page).click()
  // 坪林 14.9、頭城 30.3 等距
  await kmA(page).pressSequentially('22.6')
  await expect(helpA(page)).toHaveText('最近交流道：坪林')
  // 南港系統 0（端點兼系統交流道）、石碇 4 等距
  await kmA(page).press('ControlOrMeta+a')
  await kmA(page).pressSequentially('2')
  await expect(helpA(page)).toHaveText('最近交流道：南港系統')
  await hwSelect(page).selectOption({ label: '國道 1 號' })
  await dirGroup(page).getByLabel('南向').check()
  await kmA(page).click()
  await kmA(page).pressSequentially('0')
  await expect(helpA(page)).toHaveText('最近交流道：基隆端')
  await kmA(page).press('ControlOrMeta+a')
  await kmA(page).pressSequentially('12')
  await expect(helpA(page)).toHaveText('最近交流道：汐止系統')
})

// US4 情境 16：「改用路段查詢」帶入國 3 到交流道子模式，切回里程子模式國道／方向／里程／紅框不變（FR-004）
test('US4-16 改用路段查詢 prefills 國 3 in ic sub-mode; km sub-mode unchanged (S1-19)', async ({ page }) => {
  // 不帶方位角、位移 0：判不出方向 → 選方向畫面（同 us2 AC-P14）
  await setFixture(page, { geolocation: { scenario: 'A', steps: [{ kind: 'along', dkm: 0 }] } })
  await useScenario(page, 'A')
  await twoRedFields(page)
  await homeTab(page, '前方路況').click()
  await startBtn(page).click()
  await expect(panel(page)).toContainText('正在判定行進方向…')
  for (let n = 2; n <= 3; n++) {
    await advanceClock(page, FIX_INTERVAL_MS)
    await expect.poll(() => geoCalls(page)).toBe(n)
  }
  await expect(panel(page)).toContainText('已定位在國 3 約 31.2K，但無法判定行進方向，請選擇：')
  await switchBtn(page).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(modeBtn(page, '交流道')).toHaveAttribute('aria-pressed', 'true')
  await expect(icForm(page).getByLabel('國道', { exact: true })).toHaveValue('3')
  await modeBtn(page, '里程').click()
  await expectTwoRed(page, '60', '70')
})
