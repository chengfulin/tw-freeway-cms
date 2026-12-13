/**
 * US5 依類別篩選事件（T095）：AC-13、AC-14、AC-P2（只驗畫面篩選與件數；結論句於 US6 驗）、AC-P23（畫面部分）；
 * S3-04、S3-08、S3-11、S3-12、S4-10、S4-11；重新查詢後篩選保留（FR-043）；展開狀態跨篩選保留（FR-040）。
 * 時間以 FakeClock 推進（自動更新 60 s）；前方情境以 X-Fixture-Scenario 選定位看板。
 */
import type { Page } from '@playwright/test'
import { advanceClock, expect, setFixture, test, useScenario, type GeoStep, type ScenarioId } from './helpers/fixture'
import type { Category } from '../src/domain/types'

const AUTO_MS = 60_000
const enc = encodeURIComponent
const ROUTE_1N = `/route?hw=1&from=${enc('頭份')}&to=${enc('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const ROUTE_XL = `/route?hw=1&from=${enc('汐止')}&to=${enc('林口')}`
const COMMUTE = `/route?hw=3&from=${enc('木柵')}&to=${enc('安坑')}`
const JAM_ID = '2c87c0f4f940'
const ACC_ID = '35786f6da116'
const E8 = '963737612938' // 情境 D 天候 39–41K
const WORK_D = '805a2b8612af' // 情境 D 高架施工封閉管制 38–40K

const tags = (page: Page) => page.getByRole('group', { name: '類別篩選' })
const tag = (page: Page, c: Category) => tags(page).locator(`button.tag[data-cat="${c}"]`)
const zone = (page: Page, d: string) => page.locator(`.zone[data-direction="${d}"]`)
const cards = (page: Page) => page.locator('[data-region="events"] article')
const card = (page: Page, id: string) => page.locator(`[data-region="events"] article[data-ev="${id}"]`)
const segs = (page: Page) => page.locator('[data-region="mile-strip"] .seg')
const beyond = (page: Page) => page.locator('[data-region="ahead-beyond"]')

async function openRoute(page: Page, url: string): Promise<void> {
  await page.goto(url)
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

async function expectTags(page: Page, expected: [Category, string, boolean][]): Promise<void> {
  for (const [c, n, pressed] of expected) {
    await expect(tag(page, c).locator('.n')).toHaveText(n)
    await expect(tag(page, c)).toHaveAttribute('aria-pressed', String(pressed))
  }
}

test.describe('route filtering (S3)', () => {
  test.beforeEach(async ({ page }) => {
    await setFixture(page, {})
  })

  test('UIC §1 tag bar: five tags in display order, all pressed by default', async ({ page }) => {
    await openRoute(page, ROUTE_1N)
    await expect(tags(page)).toHaveAttribute('data-region', 'category-tags')
    await expect(tags(page).locator('button.tag')).toHaveText(['事故1', '障礙0', '壅塞1', '施工封閉管制1', '天候0'])
    await expect(tags(page).locator('button.tag[aria-pressed="true"]')).toHaveCount(5)
    // 左欄順序：category-tags → broadcast → mile-strip
    await expect(page.locator('.res-l > *').first()).toHaveAttribute('data-region', 'category-tags')
  })

  test('AC-13 AC-14 deselect congestion: strip and cards keep accident only, count stays 2 (S3-04)', async ({ page }) => {
    await openRoute(page, ROUTE_1B)
    await expectTags(page, [
      ['accident', '1', true],
      ['congestion', '2', true],
    ])
    await tag(page, 'congestion').click()
    await expectTags(page, [
      ['accident', '1', true],
      ['congestion', '2', false],
    ])
    await expect(zone(page, 'N').locator('article .ev-cat')).toHaveText(['事故', '施工封閉管制'])
    await expect(zone(page, 'N').locator('.seg.cat-jam')).toHaveCount(0)
    await expect(zone(page, 'S').locator('[data-region="events"]')).toHaveText('篩選的類別目前沒有狀況')
    await expect(zone(page, 'S').locator('.seg')).toHaveCount(0)
    // AC-14：自動更新後仍未選
    await advanceClock(page, AUTO_MS)
    await expect(page.locator('[data-region="result-header"] .dt')).toHaveText('資料時間 08:43（3 分鐘前）')
    await expectTags(page, [['congestion', '2', false]])
    await expect(zone(page, 'N').locator('article .ev-cat')).toHaveText(['事故', '施工封閉管制'])
  })

  test('AC-P2 汐止→林口: counts per category, deselect accident then only congestion, restore all', async ({ page }) => {
    await openRoute(page, ROUTE_XL)
    const all = ['事故', '障礙', '壅塞', '施工封閉管制', '天候']
    await expect(tags(page).locator('.n')).toHaveText(['1', '1', '1', '1', '1'])
    await tag(page, 'accident').click()
    await expect(cards(page).locator('.ev-cat')).toHaveText(['障礙', '壅塞', '施工封閉管制', '天候'])
    await expect(segs(page)).toHaveCount(4)
    await tag(page, 'accident').click()
    await tag(page, 'congestion').click()
    await expect(cards(page).locator('.ev-cat')).toHaveText(['事故', '障礙', '施工封閉管制', '天候'])
    await expect(tags(page).locator('.n')).toHaveText(['1', '1', '1', '1', '1'])
    await tag(page, 'congestion').click()
    await expect(cards(page).locator('.ev-cat')).toHaveText(all)
    await expect(segs(page)).toHaveCount(5)
  })

  test('AC-P23 commute: filtered empty, none selected with select-all, restore (S3-11, S3-12)', async ({ page }) => {
    await openRoute(page, COMMUTE)
    await expect(cards(page)).toHaveCount(2)
    await tag(page, 'obstacle').click()
    await tag(page, 'work').click()
    const ev = page.locator('[data-region="events"]')
    await expect(ev).toHaveText('篩選的類別目前沒有狀況')
    await expect(ev.getByRole('button', { name: '全選' })).toHaveCount(0)
    await expect(segs(page)).toHaveCount(0)
    for (const c of ['accident', 'congestion', 'weather'] as const) await tag(page, c).click()
    await expect(ev.locator('p')).toHaveText('未選擇任何類別')
    await expect(tags(page).locator('button.tag[aria-pressed="false"]')).toHaveCount(5)
    await ev.getByRole('button', { name: '全選' }).click()
    await expect(tags(page).locator('button.tag[aria-pressed="true"]')).toHaveCount(5)
    await expect(cards(page)).toHaveCount(2)
    await expect(segs(page)).toHaveCount(2)
  })

  test('FR-044 both directions all deselected: each zone has its own select-all (S3-08)', async ({ page }) => {
    await openRoute(page, ROUTE_1B)
    for (const c of ['accident', 'obstacle', 'congestion', 'work', 'weather'] as const) await tag(page, c).click()
    for (const d of ['N', 'S']) {
      await expect(zone(page, d).locator('[data-region="events"] p')).toHaveText('未選擇任何類別')
      await expect(zone(page, d).getByRole('button', { name: '全選' })).toBeVisible()
    }
    await zone(page, 'S').getByRole('button', { name: '全選' }).click()
    await expect(page.getByRole('button', { name: '全選' })).toHaveCount(0)
    await expect(cards(page)).toHaveCount(4)
  })

  test('FR-043 filter is kept after re-query', async ({ page }) => {
    await openRoute(page, ROUTE_1N)
    await tag(page, 'congestion').click()
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(page).toHaveURL(/\/$/)
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expectTags(page, [
      ['congestion', '1', false],
      ['accident', '1', true],
    ])
    await expect(card(page, JAM_ID)).toHaveCount(0)
  })

  test('FR-040 expanded state is kept across filtering', async ({ page }) => {
    await openRoute(page, ROUTE_1N)
    await card(page, JAM_ID).getByRole('button', { name: '展開原文' }).click()
    await card(page, ACC_ID).getByRole('button', { name: '展開原文' }).click()
    await tag(page, 'congestion').click()
    await expect(card(page, JAM_ID)).toHaveCount(0)
    await expect(card(page, ACC_ID).locator('.ev-x')).toHaveAttribute('aria-expanded', 'true')
    await tag(page, 'congestion').click()
    await expect(card(page, JAM_ID).locator('.ev-x')).toHaveAttribute('aria-expanded', 'true')
    await expect(card(page, JAM_ID).locator('ul.src li')).toHaveCount(3)
  })
})

test.describe('ahead filtering (S4, 情境 D 國 1 南向 34.5K)', () => {
  const still = (s: ScenarioId): GeoStep[] => [{ kind: 'along', scenario: s, dkm: 0, heading: true }]

  test.beforeEach(async ({ page }) => {
    await setFixture(page, { geolocation: { scenario: 'D', steps: still('D') } })
    await useScenario(page, 'D')
    await page.goto('/ahead')
    await page.getByRole('button', { name: '開始定位' }).click()
    await expect(page).toHaveURL(/\/ahead\/result$/)
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
  })

  test('S4-10 deselect work: beyond switches to E8 weather; counts only main range', async ({ page }) => {
    await expect(tags(page).locator('.n')).toHaveText(['0', '1', '0', '0', '0'])
    await expect(beyond(page).locator('article')).toHaveAttribute('data-ev', WORK_D)
    await tag(page, 'work').click()
    await expect(beyond(page).locator('article')).toHaveAttribute('data-ev', E8)
    await expect(beyond(page).locator('.ev-cat')).toHaveText('天候')
    await tag(page, 'weather').click()
    await expect(beyond(page)).toHaveCount(0)
    await expect(tags(page).locator('.n')).toHaveText(['0', '1', '0', '0', '0'])
  })

  test('S4-11 filtered main area and none selected with select-all', async ({ page }) => {
    await tag(page, 'obstacle').click()
    const ev = page.locator('[data-region="events"]')
    await expect(ev).toHaveText('前方 1 公里內，篩選的類別目前沒有狀況')
    await expect(page.locator('[data-region="mile-strip"] .seg')).toHaveCount(0)
    await expect(beyond(page).locator('article')).toHaveAttribute('data-ev', WORK_D)
    for (const c of ['accident', 'congestion', 'work', 'weather'] as const) await tag(page, c).click()
    await expect(ev.locator('p')).toHaveText('未選擇任何類別')
    await expect(beyond(page)).toHaveCount(0)
    await ev.getByRole('button', { name: '全選' }).click()
    await expect(cards(page)).toHaveCount(1)
    await expect(beyond(page)).toHaveCount(1)
  })
})
