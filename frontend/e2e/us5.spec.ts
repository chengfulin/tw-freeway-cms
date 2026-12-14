/**
 * US5 依類別篩選事件（0.2.0 T095；003 T059 改寫、T060 新增）：AC-13、AC-14、AC-P2（只驗畫面篩選與件數；結論句於 US6 驗）、AC-P23（畫面部分）；
 * S3-04、S3-08、S3-11、S3-12、S4-10、S4-11；重新查詢後篩選保留（FR-043）；展開狀態跨篩選保留（FR-040）。
 * 003 編號對照（spec US5）：0.2.0 AC-13/AC-14 → v7 AC-16、AC-17；0.2.0 S4-10／S4-11 → v7 US5 情境 7（S4-13、S4-14）。
 * 003 改寫（E2E 改寫守則、research R-8）：橫向示意 `.seg`／`[data-region="events"]`／雙向兩區 `.zone` 改為縱向示意與方向小標列
 * （ui-contracts §3）；篩選後無事件文字改在方向小標列 `.dcell .dtx`，全取消改為單一 `none-selected`（FR-024、FR-031）；
 * 改寫處以「0.2.0 us5.spec.ts:<行號>」註解標原行號，斷言數不減。
 * 時間以 FakeClock 推進（自動更新 60 s）；前方情境以 X-Fixture-Scenario 選定位看板。
 */
import type { Page } from '@playwright/test'
import { advanceClock, expect, setFixture, speechLog, test, useScenario, type GeoStep, type ScenarioId } from './helpers/fixture'
import { ApiRoute } from './helpers/apiRoute'
import { childRegions } from './helpers/regions'
import type { ApiEvent, Category } from '../src/domain/types'

const AUTO_MS = 60_000
const enc = encodeURIComponent
const ROUTE_1N = `/route?hw=1&from=${enc('頭份')}&to=${enc('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const ROUTE_XL = `/route?hw=1&from=${enc('汐止')}&to=${enc('林口')}`
const COMMUTE = `/route?hw=3&from=${enc('木柵')}&to=${enc('安坑')}`
/** 國 3 南向 木柵→土城（S3-27） */
const ROUTE_3S = `/route?hw=3&from=${enc('木柵')}&to=${enc('土城')}`
const JAM_ID = '2c87c0f4f940'
const ACC_ID = '35786f6da116'
const E8 = '963737612938' // 情境 D 天候 39–41K
const WORK_D = '805a2b8612af' // 情境 D 高架施工封閉管制 38–40K

const tags = (page: Page) => page.getByRole('group', { name: '類別篩選' })
const tag = (page: Page, c: Category) => tags(page).locator(`button.tag[data-cat="${c}"]`)
// 0.2.0 us5.spec.ts:23 → v7 雙向為一張共用示意（左南右北，FR-003）：`.zone` 改為左／右卡片欄、左／右車道、方向小標列兩格
const vmap = (page: Page) => page.locator('[data-region="vertical-map"]')
const dirBar = (page: Page) => page.locator('[data-region="direction-bar"]')
const dirSub = (page: Page, i: number) => dirBar(page).locator('.dcell').nth(i).locator('.dtx')
const colCards = (page: Page, side: 'l' | 'r') => vmap(page).locator(`.vc.c${side} article.ev`)
const laneSegs = (page: Page, side: 'l' | 'r') => vmap(page).locator(`.ln-${side} .vseg`)
// 0.2.0 us5.spec.ts:24-25 → v7 事件卡在縱向示意內（`[data-region="events"]` 已移除，ui-contracts §3.3）
const cards = (page: Page) => vmap(page).locator('article.ev')
const card = (page: Page, id: string) => vmap(page).locator(`article.ev[data-ev="${id}"]`)
// 0.2.0 us5.spec.ts:26 → v7 縱向示意色段 `.vseg`（一件跨多個區間列時會有多個 `.vseg`，件數以不重複 data-id 計）
const segs = (page: Page) => vmap(page).locator('.vseg')
const beyond = (page: Page) => page.locator('[data-region="ahead-beyond"]')
const noneSel = (page: Page) => page.locator('[data-region="none-selected"]')
const playBtn = (page: Page) => page.locator('[data-region="broadcast"]').getByRole('button', { name: '播報' })
const autoSwitch = (page: Page) => page.locator('[data-region="broadcast"]').getByRole('checkbox', { name: '有新狀況自動播報' })

/** 示意中色段所屬的不重複事件數（0.2.0 一件一個 `.seg`） */
async function segEvents(page: Page): Promise<number> {
  const ids = await segs(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-id')))
  return new Set(ids).size
}

/** AC-P13 新增的主範圍壅塞（N1，同 tests/fixtures/api-snapshots/status-3-late.json） */
const N1: ApiEvent = {
  id: '3eff3a570e39',
  category: 'congestion',
  highway: '3',
  direction: 'S',
  level: null,
  kmFrom: 32.3,
  kmTo: 33.6,
  nearFrom: '安坑',
  nearTo: '中和',
  segments: [{ kmFrom: 32.3, kmTo: 33.6, nearFrom: '安坑', nearTo: '中和' }],
  summary: '車速 20 以下',
  sources: [{ boardId: 'CMS-N3-S-30.9-M', boardDirection: 'S', boardLevel: null, boardKm: 30.9, text: '國3南向32.3-33.6K壅塞 車速20以下' }],
}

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
    // 左欄（result-left）第一個區塊為 category-tags（FR-027）
    await expect(page.locator('.res-l > *').first()).toHaveAttribute('data-region', 'category-tags')
  })

  // 003 v7 AC-16、AC-17（S3-06）；0.2.0 AC-13 AC-14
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
    // 0.2.0 us5.spec.ts:66 → v7 北向卡在右欄，依色段上緣排列（FR-001）
    await expect(colCards(page, 'r').locator('.ev-cat')).toHaveText(['事故', '施工封閉管制'])
    // 0.2.0 us5.spec.ts:67 → v7 北向（右車道）無壅塞色段
    await expect(laneSegs(page, 'r').and(page.locator('.cat-jam'))).toHaveCount(0)
    // 0.2.0 us5.spec.ts:68 → v7 南向篩選後無事件文字在方向小標列左格（FR-024）
    await expect(dirSub(page, 0)).toHaveText('篩選的類別目前沒有狀況')
    // 0.2.0 us5.spec.ts:69 → v7 南向（左車道）無色段
    await expect(laneSegs(page, 'l')).toHaveCount(0)
    // AC-14：自動更新後仍未選
    await advanceClock(page, AUTO_MS)
    await expect(page.locator('[data-region="result-header"] .dt')).toHaveText('資料時間 08:43（3 分鐘前）')
    await expectTags(page, [['congestion', '2', false]])
    // 0.2.0 us5.spec.ts:74 → v7 北向右欄
    await expect(colCards(page, 'r').locator('.ev-cat')).toHaveText(['事故', '施工封閉管制'])
  })

  test('AC-P2 汐止→林口: counts per category, deselect accident then only congestion, restore all', async ({ page }) => {
    await openRoute(page, ROUTE_XL)
    await expect(tags(page).locator('.n')).toHaveText(['1', '1', '1', '1', '1'])
    // 0.2.0 us5.spec.ts:79 → v7 單向卡片依色段上緣排列（FR-001；同 us1 AC-P27：23、30.5、35.2、38、39K）
    const all = ['壅塞', '事故', '障礙', '施工封閉管制', '天候']
    await tag(page, 'accident').click()
    // 0.2.0 us5.spec.ts:82 → v7 依色段上緣排列
    await expect(cards(page).locator('.ev-cat')).toHaveText(['壅塞', '障礙', '施工封閉管制', '天候'])
    // 0.2.0 us5.spec.ts:83 → v7 縱向色段（件數以不重複事件計）
    await expect.poll(() => segEvents(page)).toBe(4)
    await tag(page, 'accident').click()
    await tag(page, 'congestion').click()
    // 0.2.0 us5.spec.ts:86 → v7 依色段上緣排列
    await expect(cards(page).locator('.ev-cat')).toHaveText(['事故', '障礙', '施工封閉管制', '天候'])
    await expect(tags(page).locator('.n')).toHaveText(['1', '1', '1', '1', '1'])
    await tag(page, 'congestion').click()
    await expect(cards(page).locator('.ev-cat')).toHaveText(all)
    // 0.2.0 us5.spec.ts:90 → v7 縱向色段（件數以不重複事件計）
    await expect.poll(() => segEvents(page)).toBe(5)
  })

  test('AC-P23 commute: filtered empty, none selected with select-all, restore (S3-11, S3-12)', async ({ page }) => {
    await openRoute(page, COMMUTE)
    await expect(cards(page)).toHaveCount(2)
    await tag(page, 'obstacle').click()
    await tag(page, 'work').click()
    // 0.2.0 us5.spec.ts:98-99 → v7 篩選後無事件文字在方向小標列（FR-024）
    await expect(dirSub(page, 0)).toHaveText('篩選的類別目前沒有狀況')
    // 0.2.0 us5.spec.ts:100 → v7 全頁無「全選」
    await expect(page.getByRole('button', { name: '全選' })).toHaveCount(0)
    // 0.2.0 us5.spec.ts:101 → v7 縱向色段
    await expect(segs(page)).toHaveCount(0)
    for (const c of ['accident', 'congestion', 'weather'] as const) await tag(page, c).click()
    // 0.2.0 us5.spec.ts:103 → v7 單一 none-selected（FR-031）
    await expect(noneSel(page).locator('p')).toHaveText('未選擇任何類別')
    await expect(tags(page).locator('button.tag[aria-pressed="false"]')).toHaveCount(5)
    // 0.2.0 us5.spec.ts:105 → v7 none-selected 內的「全選」
    await noneSel(page).getByRole('button', { name: '全選' }).click()
    await expect(tags(page).locator('button.tag[aria-pressed="true"]')).toHaveCount(5)
    await expect(cards(page)).toHaveCount(2)
    // 0.2.0 us5.spec.ts:108 → v7 縱向色段（件數以不重複事件計）
    await expect.poll(() => segEvents(page)).toBe(2)
  })

  // 0.2.0 us5.spec.ts:111-121（FR-044「每區各一組全選」，S3-08）→ 由 003 FR-031 取代：雙向也只一組「未選擇任何類別」＋「全選」（S3-11）
  test('FR-031 both directions all deselected: a single select-all group (S3-11, replaces 0.2.0 FR-044)', async ({ page }) => {
    await openRoute(page, ROUTE_1B)
    for (const c of ['accident', 'obstacle', 'congestion', 'work', 'weather'] as const) await tag(page, c).click()
    // 0.2.0 us5.spec.ts:114-117 → v7 只一組：數量斷言為 1、文案逐字
    await expect(noneSel(page)).toHaveCount(1)
    await expect(noneSel(page).locator('p')).toHaveText('未選擇任何類別')
    await expect(page.getByRole('button', { name: '全選' })).toHaveCount(1)
    await expect(noneSel(page).getByRole('button', { name: '全選' })).toBeVisible()
    // 0.2.0 us5.spec.ts:118 → v7 按唯一一組的「全選」
    await noneSel(page).getByRole('button', { name: '全選' }).click()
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

  // 003 v7 US5 情境 7（S4-13）；0.2.0 S4-10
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

  // 003 v7 US5 情境 7（S4-14）；0.2.0 S4-11
  test('S4-11 filtered main area and none selected with select-all', async ({ page }) => {
    await tag(page, 'obstacle').click()
    // 0.2.0 us5.spec.ts:175-176 → v7 主區篩選後無事件文字在方向小標列（FR-024，S4-14）
    await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 1 公里內，篩選的類別目前沒有狀況')
    // 0.2.0 us5.spec.ts:177 → v7 縱向示意色段
    await expect(segs(page)).toHaveCount(0)
    await expect(beyond(page).locator('article')).toHaveAttribute('data-ev', WORK_D)
    for (const c of ['accident', 'congestion', 'work', 'weather'] as const) await tag(page, c).click()
    // 0.2.0 us5.spec.ts:180 → v7 單一 none-selected（FR-031）
    await expect(noneSel(page).locator('p')).toHaveText('未選擇任何類別')
    await expect(beyond(page)).toHaveCount(0)
    // 0.2.0 us5.spec.ts:182 → v7 none-selected 內的「全選」
    await noneSel(page).getByRole('button', { name: '全選' }).click()
    await expect(cards(page)).toHaveCount(1)
    await expect(beyond(page)).toHaveCount(1)
  })
})

// 003 v7 新增情境（T060；spec US5 AC-P13、情境 5、情境 6；FR-024、FR-027、FR-031）
test.describe('v7 filtering (S3)', () => {
  test.beforeEach(async ({ page }) => {
    await setFixture(page, {})
  })

  // US5 情境 5（S3-10、S3-23）
  test('scenario 5 both directions only accident: north has accident, south sub says filtered (S3-10)', async ({ page }) => {
    await openRoute(page, ROUTE_1B)
    for (const c of ['obstacle', 'congestion', 'work', 'weather'] as const) await tag(page, c).click()
    await expect(dirBar(page).locator('.dcell b')).toHaveText(['南向 ↓', '北向 ↑'])
    await expect(dirSub(page, 0)).toHaveText('篩選的類別目前沒有狀況')
    await expect(dirSub(page, 1)).toHaveCount(0)
    await expect(colCards(page, 'r').locator('.ev-cat')).toHaveText(['事故'])
    await expect(colCards(page, 'l')).toHaveCount(0)
    await expect(laneSegs(page, 'l')).toHaveCount(0)
    await expect(noneSel(page)).toHaveCount(0)
  })

  test('scenario 5 commute only accident: direction sub says filtered, no select-all (S3-23)', async ({ page }) => {
    await openRoute(page, COMMUTE)
    for (const c of ['obstacle', 'congestion', 'work', 'weather'] as const) await tag(page, c).click()
    await expect(dirBar(page).locator('.dcell b')).toHaveText(['南向 ↓'])
    await expect(dirSub(page, 0)).toHaveText('篩選的類別目前沒有狀況')
    await expect(cards(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: '全選' })).toHaveCount(0)
  })

  // US5 情境 6（S3-11、S3-12、S3-25）
  test('scenario 6 both directions all deselected: one none-selected between direction bar and map, play disabled, select-all restores', async ({ page }) => {
    await openRoute(page, ROUTE_1B)
    await expect(playBtn(page)).toBeEnabled()
    for (const c of ['accident', 'obstacle', 'congestion', 'work', 'weather'] as const) await tag(page, c).click()
    await expect(noneSel(page)).toHaveCount(1)
    await expect(noneSel(page).locator('p')).toHaveText('未選擇任何類別')
    await expect(page.getByRole('button', { name: '全選' })).toHaveCount(1)
    const seq = await childRegions(page, 'result-right')
    const i = seq.indexOf('direction-bar')
    expect(i).toBeGreaterThanOrEqual(0)
    expect(seq.slice(i, i + 3)).toEqual(['direction-bar', 'none-selected', 'vertical-map'])
    // 方向小標列兩格皆無文字；示意照常（節點仍在）、無卡片與色段
    await expect(dirBar(page).locator('.dcell b')).toHaveText(['南向 ↓', '北向 ↑'])
    await expect(dirBar(page).locator('.dtx')).toHaveCount(0)
    await expect(vmap(page)).toBeVisible()
    await expect(vmap(page).locator('.nlab').first()).toBeVisible()
    await expect(cards(page)).toHaveCount(0)
    await expect(segs(page)).toHaveCount(0)
    await expect(playBtn(page)).toBeDisabled()
    await noneSel(page).getByRole('button', { name: '全選' }).click()
    await expect(tags(page).locator('button.tag[aria-pressed="true"]')).toHaveCount(5)
    await expect(noneSel(page)).toHaveCount(0)
    await expect(cards(page)).toHaveCount(4)
    await expect(playBtn(page)).toBeEnabled()
  })

  // FR-027：標籤列 1440 寬在 result-left（直排長條，T086）、375 寬在示意上方（換行膠囊）
  test('FR-027 tag bar in result-left at 1440 (stacked bars) and above the map at 375 (wrapped pills)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openRoute(page, ROUTE_1B)
    await expect(page.locator('[data-region="result-left"] [data-region="category-tags"]')).toHaveCount(1)
    await expect(page.locator('[data-region="result-right"] [data-region="category-tags"]')).toHaveCount(0)
    const wide = await tags(page).locator('button.tag').evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect()
        const n = e.querySelector('.n')!.getBoundingClientRect()
        return { x: r.x, y: r.y, w: r.width, right: r.right, nRight: n.right }
      }),
    )
    const box = (await tags(page).boundingBox())!
    const map = (await vmap(page).boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(map.x)
    // 直排：每類一列、整欄寬、件數徽章靠右
    for (const [k, t] of wide.entries()) {
      expect(Math.abs(t.x - box.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(t.w - box.width)).toBeLessThanOrEqual(1)
      if (k > 0) expect(t.y).toBeGreaterThan(wide[k - 1]!.y)
      expect(t.right - t.nRight).toBeLessThan(24)
    }

    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page.locator('[data-region="result-left"] [data-region="category-tags"]')).toHaveCount(1)
    const narrow = (await tags(page).boundingBox())!
    const map2 = (await vmap(page).boundingBox())!
    expect(narrow.y + narrow.height).toBeLessThanOrEqual(map2.y)
    // 換行膠囊：第一、二個標籤同一列
    const ys = await tags(page).locator('button.tag').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().y))
    expect(ys[1]).toBe(ys[0])
  })

  // AC-P13（S3-27）：未選類別的新事件不唸；選回後 N1 出現
  test('AC-P13 auto speak skips a new event of a deselected category; it appears after reselecting (S3-27)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page, ROUTE_3S)
    await autoSwitch(page).check()
    await tag(page, 'congestion').click()
    await expectTags(page, [['congestion', '1', false]])
    api.addEvent(N1)
    await advanceClock(page, AUTO_MS)
    // 自動更新已套用：壅塞件數 1 → 2（件數不受篩選影響），仍為未選
    await expectTags(page, [['congestion', '2', false]])
    await expect(card(page, N1.id)).toHaveCount(0)
    expect((await speechLog(page)).filter((e) => e.type === 'speak')).toEqual([])
    await tag(page, 'congestion').click()
    await expect(card(page, N1.id)).toHaveCount(1)
  })
})
