/**
 * US1 以交流道起迄查詢路段路況（0.2.0 T057；003 T025 改寫、T026 新增）：AC-01、AC-02、AC-03、AC-P26、AC-P27、AC-P29、
 * 情境 7（修改查詢還原）、AC-S5（查詢區部分）。
 * 跑在 FastAPI（APP_ENV=test TDX_MODE=fixture）＋dist-test；時鐘替身起點 08:45（台北）。
 * AC-S5「常用路段列表可用」由 US7 T108 驗。
 * 003 改寫（E2E 改寫守則、research R-8）：橫向示意／雙向兩區／類別優先序改為縱向示意（ui-contracts §3）；
 * 改寫處以「0.2.0 us1.spec.ts:<行號>」註解標原行號，斷言數不減。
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
const vmap = (page: Page) => page.locator('[data-region="vertical-map"]')
const dirBar = (page: Page) => page.locator('[data-region="direction-bar"]')
/** 縱向示意左／右卡片欄的事件卡（ui-contracts §1 VerticalIntervalRow `div.vc.cl`／`div.vc.cr`） */
const leftCards = (page: Page) => vmap(page).locator('.vc.cl article.ev')
const rightCards = (page: Page) => vmap(page).locator('.vc.cr article.ev')

/** 依序展開示意內全部事件卡（展開鈕 aria-label「展開原文」⇄「收合原文」，FR-020） */
async function expandAllCards(page: Page): Promise<void> {
  const buttons = vmap(page).locator('article.ev .ev-x')
  const n = await buttons.count()
  for (let i = 0; i < n; i++) {
    await buttons.nth(i).click()
    await expect(buttons.nth(i)).toHaveAttribute('aria-expanded', 'true')
  }
}

/** 某車道（`.ln-l`／`.ln-r`）上色段的 aria-label（去重、依文件順序） */
async function laneSegments(page: Page, lane: 'l' | 'r'): Promise<string[]> {
  const labels = await vmap(page).locator(`.ln-${lane} .vseg`).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))
  return [...new Set(labels)]
}

/** 文件寬度不超過視窗寬（無橫向捲動，FR-027、SC-005） */
async function noHorizontalScroll(page: Page): Promise<void> {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
  expect(sw).toBeLessThanOrEqual(iw)
}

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

// 003：截圖編號改 v7（S1-03、S3-02）
test('AC-01 國 1 頭份→新竹 northbound result (S1-03, S3-02)', async ({ page }) => {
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
  // 0.2.0 us1.spec.ts:61 → v7 事件卡在縱向示意內（`[data-region="events"]` 已移除）
  await expect(vmap(page).locator('article.ev')).toHaveCount(3)
  // 0.2.0 us1.spec.ts:62-73 → v7 區塊順序（ui-contracts §3.1；banners 無則不輸出）
  expect(await regionSequence(page)).toEqual([
    'app-root',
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
  ])
  // 0.2.0 us1.spec.ts:74-78 → v7 縱向示意：方向小標列（單向北向在右側，cell 靠右）、節點、色段
  await expect(dirBar(page).locator('.dcell')).toHaveText(['北向 ↑'])
  await expect(dirBar(page).locator('.dcell').first()).toHaveClass(/\bsr\b/)
  await expect(vmap(page).locator('.nlab')).toHaveText(['新竹95.6K', '新竹系統99.6K', '頭份110.4K'])
  await expect(vmap(page).getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' })).toBeVisible()
  // 0.2.0 us1.spec.ts:79-81 → v7 卡片欄依上緣里程（北向在右欄、由上而下 96K→100K→107K）；位置只在展開時顯示（FR-002）
  const cards = rightCards(page)
  await expect(leftCards(page)).toHaveCount(0)
  await expect(cards.locator('.ev-cat')).toHaveText(['事故', '壅塞', '施工封閉管制'])
  await expect(cards.locator('.ev-pos')).toHaveCount(0)
  await expect(cards.locator('.dirtag')).toHaveCount(0)
  await expect(cards.nth(1)).toContainText('3 面看板')
  await expect(cards.nth(1)).toContainText('車速 30 以下')
  await expect(cards.nth(1).getByRole('button', { name: '展開原文' })).toHaveAttribute('aria-expanded', 'false')
  await expandAllCards(page)
  await expect(cards.locator('.ev-pos')).toHaveText(['96K（新竹）', '106–100K（頭份–新竹系統）', '108–107K（頭份）'])
  // 0.2.0 us1.spec.ts:85-87 → v7 其他看板訊息預設收合、標題含則數（FR-025，R-8）；展開後兩列逐字不變
  const others = page.locator('[data-region="other-messages"]')
  const othersHead = others.locator('button.boards-h')
  await expect(othersHead).toHaveText('其他看板訊息（2）')
  await expect(othersHead).toHaveAttribute('aria-expanded', 'false')
  await othersHead.click()
  await expect(others.locator('li')).toHaveText(['國 1 北向 105.0K天雨路滑 減速慢行', '國 1 北向 101.3K新竹出口車多 請提早變換車道'])
  await expect(page.locator('[data-region="foot"]')).toHaveText('資料僅為看板顯示文字，無訊息不代表一定順暢')
})

// 003：001 的 AC-P27 編號改指 v7 新情境（見下方 AC-P27）；截圖編號改 v7 S1-05
test('AC-02 same origin and destination cannot be queried (S1-05)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '新竹', '新竹')
  await expect(queryBtn(page)).toBeDisabled()
  await expect(icForm(page).locator('.hint')).toHaveText('起點與終點需選不同交流道')
  await expect(icForm(page)).toContainText('方向：—')
})

// 003 〔變更〕AC-03：雙向改為同一張縱向示意，左南向、右北向（FR-003；ui-contracts §3.2 direction-bar「南向 ↓｜北向 ↑」）
test('AC-03 both directions share one vertical map: southbound left, northbound right (S1-04, S3-09)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '頭份', '新竹')
  await page.getByLabel('雙向').check()
  await expect(icForm(page)).toContainText('方向：雙向')
  await queryBtn(page).click()
  await expect(page).toHaveURL(/both=1/)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 雙向 頭份↔新竹')
  // 0.2.0 us1.spec.ts:107 → v7 方向小標列依左右兩格（取代兩區標題）
  await expect(dirBar(page).locator('.dcell')).toHaveText(['南向 ↓', '北向 ↑'])
  // 0.2.0 us1.spec.ts:108-111 → v7 只有一張共用示意（mode 'd'）
  await expect(vmap(page)).toHaveCount(1)
  await expect(vmap(page)).toHaveClass(/\bm-d\b/)
  expect(await laneSegments(page, 'l')).toEqual(['壅塞 99–102K（新竹系統）'])
  expect(await laneSegments(page, 'r')).toEqual(['事故 96K（新竹）', '壅塞 106–100K（頭份–新竹系統）', '施工封閉管制 108–107K（頭份）'])
  // 0.2.0 us1.spec.ts:112 → v7 北向卡在右欄（依上緣里程）
  await expect(rightCards(page).locator('.ev-cat')).toHaveText(['事故', '壅塞', '施工封閉管制'])
  // 0.2.0 us1.spec.ts:113 → v7 南向卡在左欄；位置展開才顯示（FR-002）
  await expect(leftCards(page).locator('.ev-pos')).toHaveCount(0)
  await leftCards(page).getByRole('button', { name: '展開原文' }).click()
  await expect(leftCards(page).locator('.ev-pos')).toHaveText(['99–102K（新竹系統）'])
  // 0.2.0 us1.spec.ts:114 → v7 其他看板訊息兩向合併為一個區塊（FR-025）
  await expect(page.locator('[data-region="other-messages"]')).toHaveCount(1)
  // 0.2.0 us1.spec.ts:115 → v7 示意只在右欄，左欄沒有示意
  await expect(page.locator('[data-region="result-left"] [data-region="vertical-map"]')).toHaveCount(0)
})

// 003 〔新增〕AC-P26：375px 雙向，左南右北兩欄頂端對齊、方向標籤、收合無位置、全展開仍無橫捲（v6#30；S3-40 操作對照）
test('AC-P26 375px both directions: columns, direction tags, no position when collapsed, no h-scroll (S3-40)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/route?hw=1&from=%E9%A0%AD%E4%BB%BD&to=%E6%96%B0%E7%AB%B9&both=1')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 雙向 頭份↔新竹')
  await expect(leftCards(page).locator('.ev-cat')).toHaveText(['壅塞'])
  await expect(rightCards(page).locator('.ev-cat')).toHaveText(['事故', '壅塞', '施工封閉管制'])
  // 兩欄頂端對齊：左欄第一張與右欄第一張上緣相同
  const lTop = (await leftCards(page).first().boundingBox())!.y
  const rTop = (await rightCards(page).first().boundingBox())!.y
  expect(Math.abs(lTop - rTop)).toBeLessThanOrEqual(1)
  // 每張卡有方向標籤（FR-019）
  await expect(leftCards(page).locator('.dirtag')).toHaveText(['南向'])
  await expect(rightCards(page).locator('.dirtag')).toHaveText(['北向', '北向', '北向'])
  // 收合無位置（FR-002）
  await expect(vmap(page).locator('.ev-pos')).toHaveCount(0)
  await noHorizontalScroll(page)
  await expandAllCards(page)
  await expect(leftCards(page).locator('.ev-pos')).toHaveText(['99–102K（新竹系統）'])
  await expect(rightCards(page).locator('.ev-pos')).toHaveText(['96K（新竹）', '106–100K（頭份–新竹系統）', '108–107K（頭份）'])
  await noHorizontalScroll(page)
})

// 003 〔新增〕AC-P27：375px 南向 汐止→林口依上緣里程排列；改雙向後子車道不標「平」「高」、重疊標籤仍在、北向格空狀態（v6#31）
test('AC-P27 375px 汐止→林口 order by top km; both directions drop lane level text (S3-13, S3-15)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await pick(page, '國道 1 號', '汐止', '林口')
  await queryBtn(page).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 南向 汐止→林口')
  await expect(rightCards(page)).toHaveCount(0)
  await expect(leftCards(page).locator('.ev-cat')).toHaveText(['壅塞', '事故', '障礙', '施工封閉管制', '天候'])
  // 單向不受窄螢幕影響，子車道仍標字
  await expect(vmap(page).locator('.vseg .lt')).not.toHaveCount(0)
  await expandAllCards(page)
  // 左欄上緣依 23、30.5、35.2、38、39K
  await expect(leftCards(page).locator('.ev-pos')).toHaveText([
    '23–27K（圓山–三重）',
    '30.5K（五股）',
    '35.2K（五股）',
    '38–40K（林口）',
    '39–41K（林口）',
  ])
  const tops = await leftCards(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))
  expect(tops).toEqual([...tops].sort((a, b) => a - b))
  // 改雙向 汐止↔林口
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await page.getByLabel('雙向').check()
  await queryBtn(page).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 雙向 汐止↔林口')
  await expect(leftCards(page)).toHaveCount(5)
  await expect(vmap(page).locator('.vseg .lt')).toHaveCount(0)
  await expect(vmap(page).locator('.ovl-l')).toHaveText(['平面／高架重疊（11.7–69.3K）'])
  const cells = dirBar(page).locator('.dcell')
  await expect(cells.locator('b')).toHaveText(['南向 ↓', '北向 ↑'])
  await expect(cells.nth(1).locator('.dtx')).toHaveText('此範圍目前沒有狀況')
  await expect(cells.nth(0).locator('.dtx')).toHaveCount(0)
  // 視窗放寬到 ≥ 960px：不再是窄螢幕雙向，子車道恢復標字（matchMedia change）
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(vmap(page).locator('.vseg .lt')).not.toHaveCount(0)
})

// 003 〔新增〕AC-P29：1728px 雙向，南向卡在示意左、北向卡在示意右，無橫捲、收合無位置（v6#33）
test('AC-P29 1728px both directions: southbound cards left of map, northbound right (S3-09)', async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1117 })
  await page.goto('/route?hw=1&from=%E9%A0%AD%E4%BB%BD&to=%E6%96%B0%E7%AB%B9&both=1')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 雙向 頭份↔新竹')
  await expect(leftCards(page).locator('.dirtag')).toHaveText(['南向'])
  await expect(rightCards(page).locator('.dirtag')).toHaveText(['北向', '北向', '北向'])
  const lane = (await vmap(page).locator('.vr.vi .vm').first().boundingBox())!
  for (const box of await leftCards(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right))) {
    expect(box).toBeLessThanOrEqual(lane.x)
  }
  for (const box of await rightCards(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left))) {
    expect(box).toBeGreaterThanOrEqual(lane.x + lane.width)
  }
  await noHorizontalScroll(page)
  await expect(vmap(page).locator('.ev-pos')).toHaveCount(0)
})

// 003：001 AC-P4 對應 v7 US1 情境 7（S1-21、S1-22）
test('US1-7 修改查詢 restores 國 1 汐止→林口 southbound (S1-21, S1-22)', async ({ page }) => {
  await page.goto('/')
  await pick(page, '國道 1 號', '汐止', '林口')
  await queryBtn(page).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 南向 汐止→林口')
  // 平面／高架兩層都列（FR-003）
  // 0.2.0 us1.spec.ts:124-125 → v7 卡片欄依上緣里程（23、30.5、35.2、38、39K），層別序隨之改變
  const cards = leftCards(page)
  await expect(cards.locator('.lyr')).toHaveText(['平面', '高架', '平面', '高架', '平面'])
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

// 003：空狀態文字改到方向小標列（FR-024；截圖 v7 S3-20）
test('no events in range shows empty state (FR-041, S3-20)', async ({ page }) => {
  await page.goto('/route?hw=2&from=%E6%A9%9F%E5%A0%B4%E7%AB%AF&to=%E5%A4%A7%E7%AB%B9')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 2 東向 機場端→大竹')
  // 0.2.0 us1.spec.ts:150 → v7 方向小標列 sub 逐字；示意內沒有事件卡
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('此範圍目前沒有狀況')
  await expect(dirBar(page).locator('.dcell b')).toHaveText('東向 ↑')
  await expect(vmap(page).locator('article.ev')).toHaveCount(0)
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
