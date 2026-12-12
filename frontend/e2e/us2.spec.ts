/**
 * US2 以目前位置查看前方路況（T073）：AC-06、AC-07、AC-08、AC-P6（主區與摘要首句；摘要全文於 US6 驗）、
 * AC-P7～AC-P18、AC-S1、AC-S2、AC-S3、AC-S8、AC-S9、AC-S10（FR-062）、FR-060 重疊註記。
 * 跑在 FastAPI（APP_ENV=test TDX_MODE=fixture）＋dist-test；定位以 FakeGeolocation（__FIXTURE__ 與
 * __fixtureControls）、時間以 FakeClock（起點 08:45）推進；資料狀態以 page.route（ApiRoute）製造。
 * 摘要句由 broadcast 佔位的 data-summary 讀取（播報列由 US6 實作）。
 */
import type { Page } from '@playwright/test'
import {
  advanceClock,
  expect,
  revokeGeolocation,
  setFixture,
  setGeoSteps,
  test,
  useScenario,
  type FixtureConfig,
  type GeoStep,
  type ScenarioId,
} from './helpers/fixture'
import { API, ApiRoute, type Failure } from './helpers/apiRoute'
import { childRegions, regionSequence } from './helpers/regions'

const AUTO_MS = 60_000
const FIX_INTERVAL_MS = 6_000

const panel = (page: Page) => page.locator('[data-region="locate-panel"]')
const startBtn = (page: Page) => page.getByRole('button', { name: '開始定位' })
const relocateBtn = (page: Page) => page.getByRole('button', { name: '重新定位' })
const switchBtn = (page: Page) => page.getByRole('button', { name: '改用路段查詢' })
const tab = (page: Page, name: '路段查詢' | '前方路況') => page.getByRole('tab', { name })
const title = (page: Page) => page.getByRole('heading', { level: 2 })
const events = (page: Page) => page.locator('[data-region="events"]')
const beyond = (page: Page) => page.locator('[data-region="ahead-beyond"]')
const passed = (page: Page) => page.locator('[data-region="passed"]')
const banners = (page: Page) => page.locator('[data-region="banners"]')
const summary = (page: Page) => page.locator('[data-region="broadcast"]')

const IDLE_TEXT = '按下後才會要求定位權限，用於判定你所在的國道、里程與行進方向'

/** 在情境位置不動、帶方位角（一次取位即判定方向）。 */
const still = (scenario: ScenarioId = 'A'): GeoStep[] => [{ kind: 'along', scenario, dkm: 0, heading: true }]

async function setup(page: Page, scenario: ScenarioId, geolocation: FixtureConfig['geolocation'] = {}): Promise<void> {
  await setFixture(page, { geolocation: { scenario, steps: still(scenario), ...geolocation } })
  await useScenario(page, scenario)
}

async function geoCalls(page: Page): Promise<number> {
  return page.evaluate(() => window.__fixtureControls?.geolocation.calls() ?? 0)
}

/** 進入 /ahead 並按「開始定位」直到前方結果出現。 */
async function locateTo(page: Page, km: string): Promise<void> {
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(title(page)).toContainText(km)
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

/**
 * 時間窗斷言（取代固定 waitForTimeout）：在 windowMs 內持續輪詢，條件須一直成立直到時間窗結束；
 * 中途任一次不成立即失敗（例如延遲的取位結果把頁面帶進結果頁）。
 */
async function expectHoldsFor(windowMs: number, check: () => Promise<boolean>): Promise<void> {
  const t0 = Date.now()
  let broken = false
  await expect
    .poll(
      async () => {
        if (!(await check())) broken = true
        return broken ? 'broken' : Date.now() - t0 >= windowMs ? 'held' : 'pending'
      },
      { intervals: [100], timeout: windowMs + 5_000 },
    )
    .toMatch(/^(held|broken)$/)
  expect(broken, `condition broke within ${String(windowMs)} ms`).toBe(false)
}

async function expectSummaryStart(page: Page, first: string): Promise<void> {
  await expect.poll(async () => (await summary(page).getAttribute('data-summary')) ?? '').toMatch(new RegExp(`^${first}`))
}

/** 停在選方向畫面（不帶方位角、位移為 0：第一次之後再取 2 次仍判不出，FR-034）。 */
async function toPickDirection(page: Page): Promise<void> {
  await setup(page, 'A', { steps: [{ kind: 'along', dkm: 0 }] })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('正在判定行進方向…')
  for (let n = 2; n <= 3; n++) {
    await advanceClock(page, FIX_INTERVAL_MS)
    await expect.poll(() => geoCalls(page)).toBe(n)
  }
  await expect(panel(page)).toContainText('已定位在國 3 約 31.2K，但無法判定行進方向，請選擇：')
}

test('AC-06 S2-01 idle then 情境 A 前方結果 (S4-01)', async ({ page }) => {
  await setup(page, 'A')
  await page.goto('/ahead')
  await expect(panel(page)).toBeVisible()
  expect(await childRegions(page)).toEqual(['app-header', 'home-tabs', 'locate-panel'])
  await expect(tab(page, '前方路況')).toHaveAttribute('aria-selected', 'true')
  await expect(panel(page)).toContainText(IDLE_TEXT)
  await startBtn(page).click()
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
  expect(await regionSequence(page)).toEqual([
    'app-root',
    'result-header',
    'banners',
    'result-grid',
    'category-tags',
    'broadcast',
    'mile-strip',
    'main-heading',
    'events',
    'ahead-beyond',
    'other-messages',
    'passed',
    'foot',
  ])
  const header = page.locator('[data-region="result-header"]')
  await expect(header.getByRole('button', { name: '← 結束前方路況' })).toBeVisible()
  await expect(header.getByText('資料時間 08:43（2 分鐘前）')).toBeVisible()
  await expect(header.getByRole('button', { name: '重新整理' })).toBeVisible()
  await expect(header.getByRole('button', { name: '收藏' })).toHaveCount(0)
  await expect(header).not.toContainText('此處平面與高架重疊')
  const seg = header.getByRole('group', { name: '前方距離' })
  await expect(seg.getByRole('button')).toHaveText(['1 公里', '3 公里', '5 公里', '10 公里'])
  await expect(seg.getByRole('button', { name: '1 公里' })).toHaveAttribute('aria-pressed', 'true')
  const strip = page.locator('[data-region="mile-strip"]')
  await expect(strip.locator('.lb').first()).toHaveText('目前位置31.2K')
  await expect(strip.locator('.lb').last()).toHaveText('前方 1 公里32.2K')
  await expect(page.locator('[data-region="main-heading"]')).toHaveText('前方 1 公里內')
  const cards = events(page).locator('article')
  await expect(cards).toHaveCount(1)
  await expect(cards.locator('.ev-cat')).toHaveText('事故')
  await expect(cards.locator('.dist')).toHaveText('前方 0.8 公里')
  await expect(cards.locator('.ev-pos')).toHaveText('32K（安坑）')
  await expect(beyond(page).locator('h4')).toHaveText('更前方')
  await expect(beyond(page).locator('article .ev-cat')).toHaveText('壅塞')
  await expect(beyond(page).locator('article .dist')).toHaveText('前方 7.8 公里')
  await expect(beyond(page).locator('article .ev-pos')).toHaveText('39–41K（中和–土城）')
  await expect(page.locator('[data-region="other-messages"] li')).toHaveText(['國 3 南向 32.0K中和出口 車多'])
  await expect(passed(page).locator('h4')).toHaveText('已通過')
  await expect(passed(page).locator('li')).toHaveText([
    '已通過0.2 公里前國 3 南向 31.0K前方32K事故 請減速',
    '已通過0.6 公里前國 3 南向 30.6K注意側風 減速慢行',
    '已通過1.7 公里前國 3 南向 29.5K國3南向32K事故 外側車道封閉',
  ])
  await expectSummaryStart(page, '前方 1 公里有事故。')
})

test('AC-P6 switch distance 1 → 10 → 3 (S4-03)', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  const seg = page.getByRole('group', { name: '前方距離' })
  await expectSummaryStart(page, '前方 1 公里有事故。')
  await seg.getByRole('button', { name: '10 公里' }).click()
  await expect(seg.getByRole('button', { name: '10 公里' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-region="main-heading"]')).toHaveText('前方 10 公里內')
  await expectSummaryStart(page, '前方 10 公里有事故、壅塞。')
  await expect(events(page).locator('article .ev-cat')).toContainText(['事故', '壅塞'])
  await seg.getByRole('button', { name: '3 公里' }).click()
  await expect(page.locator('[data-region="main-heading"]')).toHaveText('前方 3 公里內')
  await expect(page.locator('[data-region="mile-strip"] .lb').last()).toHaveText('前方 3 公里34.2K')
  await expectSummaryStart(page, '前方 3 公里有事故。')
})

test('AC-07 denied: reason, note, 重新定位 and 改用路段查詢 (S2-03)', async ({ page }) => {
  await setup(page, 'A', { mode: 'denied', steps: undefined })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  await expect(panel(page)).toContainText('請先於瀏覽器允許定位')
  await expect(panel(page).getByRole('button')).toHaveText(['重新定位', '改用路段查詢'])
  await expect(page).toHaveURL(/\/ahead$/)
})

test('AC-08 AC-P7 denied → 情境 B → 重新定位: no events within 1 km, beyond jam, passed 1 (S4-07)', async ({ page }) => {
  // 情境 B：E9（國 3 南向 32K 事故）已解除——資料狀態以 page.route 製造；宣導「注意車距」不列（D-6）
  const api = await ApiRoute.install(page)
  api.removeEvents((e) => e.highway === '3' && e.category === 'accident' && e.kmFrom === 32)
  await setup(page, 'A', { mode: 'denied', steps: undefined })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  await useScenario(page, 'B')
  await setGeoSteps(page, still('B'))
  await relocateBtn(page).click()
  await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  await expect(events(page)).toHaveText('前方 1 公里內沒有狀況')
  await expect(beyond(page).locator('article .ev-cat')).toHaveText('壅塞')
  await expect(beyond(page).locator('article .dist')).toHaveText('前方 7.8 公里')
  await expect(passed(page).locator('li')).toHaveText(['已通過0.6 公里前國 3 南向 30.6K注意側風 減速慢行'])
  await expectSummaryStart(page, '前方 1 公里內沒有狀況。')
})

test('AC-P8 denied → offRoad: 正在取得位置… then 目前不在支援的國道上 (S2-02, S2-05)', async ({ page }) => {
  await setup(page, 'A', { mode: 'denied', steps: undefined, delayMs: 400 })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  await setGeoSteps(page, [{ kind: 'offRoad' }])
  await relocateBtn(page).click()
  await expect(panel(page)).toContainText('正在取得位置…')
  await expect(panel(page).getByRole('progressbar')).toBeVisible()
  await expect(panel(page)).toContainText('目前不在支援的國道上')
  await expect(panel(page).getByRole('button')).toHaveText(['重新定位', '改用路段查詢'])
})

test('AC-P9 cancel locating by switching to 路段查詢 tab', async ({ page }) => {
  await setup(page, 'A', { steps: [{ kind: 'offRoad' }], delayMs: 1500 })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('目前不在支援的國道上')
  await setGeoSteps(page, still('A'))
  await relocateBtn(page).click()
  await expect(panel(page)).toContainText('正在取得位置…')
  await tab(page, '路段查詢').click()
  await expect(page).toHaveURL(/\/$/)
  await tab(page, '前方路況').click()
  await expect(panel(page)).toContainText(IDLE_TEXT)
  // 取位延遲 1.5 s：時間窗涵蓋其完成，期間一直停在未定位
  await expectHoldsFor(2000, async () => /\/ahead$/.test(page.url()) && (await panel(page).textContent())?.includes(IDLE_TEXT) === true)
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(panel(page)).toContainText(IDLE_TEXT)
})

test('AC-P10 offRoad → 情境 I → 重新定位 (S4-12)', async ({ page }) => {
  await setup(page, 'A', { steps: [{ kind: 'offRoad' }] })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('目前不在支援的國道上')
  await useScenario(page, 'I')
  await setGeoSteps(page, still('I'))
  await relocateBtn(page).click()
  await expect(title(page)).toHaveText('國 3 南向 約 40.0K（土城附近）')
  await expect(events(page).locator('article .dist')).toHaveText(['位於此段內'])
})

test('AC-P11 denied → browser unsupported: no 重新定位 (S2-04)', async ({ page }) => {
  await setup(page, 'A', { mode: 'denied', steps: undefined })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  // 瀏覽器改為不支援定位：之後取位回 UNSUPPORTED
  await setGeoSteps(page, [{ kind: 'error', code: 'UNSUPPORTED' } as unknown as GeoStep])
  await relocateBtn(page).click()
  await expect(panel(page)).toContainText('此瀏覽器不支援定位')
  await expect(panel(page).getByRole('button')).toHaveText(['改用路段查詢'])
})

test('AC-P12 unsupported → 前方路況 tab returns to idle', async ({ page }) => {
  await setup(page, 'A', { mode: 'unsupported', steps: undefined })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('此瀏覽器不支援定位')
  await expect(relocateBtn(page)).toHaveCount(0)
  await tab(page, '前方路況').click()
  await expect(panel(page)).toContainText(IDLE_TEXT)
  await expect(startBtn(page)).toBeVisible()
})

test('AC-P13 pick 南向 → same as 情境 A (S2-06, S4-01)', async ({ page }) => {
  await toPickDirection(page)
  await expect(panel(page).getByRole('button')).toHaveText(['北向', '南向', '改用路段查詢'])
  await page.getByRole('button', { name: '南向', exact: true }).click()
  await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  await expect(events(page).locator('article .dist')).toHaveText(['前方 0.8 公里'])
  await expect(beyond(page).locator('article .ev-cat')).toHaveText('壅塞')
  await expect(passed(page).locator('li')).toHaveCount(3)
})

test('AC-P14 pickDirection → 改用路段查詢 prefills 國道 3 號 (S1-07)', async ({ page }) => {
  await toPickDirection(page)
  await switchBtn(page).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(tab(page, '路段查詢')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('group', { name: '查詢方式' }).getByRole('button', { name: '交流道' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('國道', { exact: true })).toHaveValue('3')
  await expect(page.getByLabel('起點交流道')).toHaveValue('')
  await expect(page.getByLabel('終點交流道')).toHaveValue('')
  await expect(page.getByLabel('雙向')).not.toBeChecked()
  await expect(page.locator('[data-region="ic-form"] .hint')).toHaveText('請選擇起點與終點交流道')
})

test('AC-P15 both checked, denied → 改用路段查詢 resets form (S1-08)', async ({ page }) => {
  await setup(page, 'A', { mode: 'denied', steps: undefined })
  await page.goto('/')
  await page.getByLabel('國道', { exact: true }).selectOption({ label: '國道 1 號' })
  await page.getByLabel('起點交流道').selectOption({ label: '頭份' })
  await page.getByLabel('終點交流道').selectOption({ label: '新竹' })
  await page.getByLabel('雙向').check()
  await tab(page, '前方路況').click()
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  await switchBtn(page).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByLabel('國道', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('起點交流道')).toHaveValue('')
  await expect(page.getByLabel('終點交流道')).toHaveValue('')
  await expect(page.getByLabel('雙向')).not.toBeChecked()
  await expect(page.locator('[data-region="ic-form"] .hint')).toHaveText('請先選擇國道')
})

test('AC-P16 leaving tab while locating cancels; no auto jump after 3.5 s', async ({ page }) => {
  await setup(page, 'A', { delayMs: 1500 })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('正在取得位置…')
  await tab(page, '路段查詢').click()
  await tab(page, '前方路況').click()
  await expectHoldsFor(3500, async () => /\/ahead$/.test(page.url()))
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(panel(page)).toContainText(IDLE_TEXT)
})

test('AC-P17 no heading: 正在取得位置… → 正在判定行進方向… → result', async ({ page }) => {
  // 兩次取位 31.08K → 31.2K（南向位移 0.12 km ≥ 0.1 km），以第二次位置進入結果
  await setup(page, 'A', { steps: [{ kind: 'along', dkm: -0.12 }, { kind: 'along', dkm: 0 }], delayMs: 400 })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('正在取得位置…')
  await expect(panel(page)).toContainText('正在判定行進方向…')
  await advanceClock(page, FIX_INTERVAL_MS)
  await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
})

test('AC-P18 auto update moves position to 32.0K then 32.2K (S4-06)', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await setGeoSteps(page, [{ kind: 'along', dkm: 0.8 }])
  await advanceClock(page, AUTO_MS)
  await expect(title(page)).toHaveText('國 3 南向 約 32.0K（安坑附近）')
  await expect(events(page).locator('article .dist')).toHaveText(['位於此段內'])
  await expect.poll(async () => (await summary(page).getAttribute('data-summary')) ?? '').toContain('你正位於 32K 安坑的事故路段。')
  await setGeoSteps(page, [{ kind: 'along', dkm: 1.0 }])
  await advanceClock(page, AUTO_MS)
  await expect(title(page)).toContainText('約 32.2K')
  await expect(events(page)).toHaveText('前方 1 公里內沒有狀況')
  await expect(passed(page)).toContainText('前方32K事故 請減速')
  await expect(passed(page)).toContainText('國3南向32K事故 外側車道封閉')
})

test('AC-S1 timeout: 正在取得位置… then 目前無法取得位置 without note', async ({ page }) => {
  await setup(page, 'A', { mode: 'timeout', steps: undefined, delayMs: 400 })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('正在取得位置…')
  await expect(panel(page)).toContainText('無法取得位置：目前無法取得位置')
  await expect(panel(page)).not.toContainText('請先於瀏覽器允許定位')
  await expect(panel(page).getByRole('button')).toHaveText(['重新定位', '改用路段查詢'])
})

test('AC-S2 relocation timeout keeps position with 定位失敗 banner; next success clears it', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await expect(banners(page)).toBeEmpty()
  await setGeoSteps(page, [{ kind: 'error', code: 'TIMEOUT' }])
  await advanceClock(page, AUTO_MS)
  await expect(banners(page).getByRole('alert')).toHaveText('定位失敗，顯示 1 分鐘前的位置')
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  await expect(events(page).locator('article .dist')).toHaveText(['前方 0.8 公里'])
  await advanceClock(page, AUTO_MS)
  await expect(banners(page).getByRole('alert')).toHaveText('定位失敗，顯示 2 分鐘前的位置')
  await setGeoSteps(page, [{ kind: 'along', dkm: 0.3 }])
  await advanceClock(page, AUTO_MS)
  await expect(title(page)).toContainText('約 31.5K')
  await expect(banners(page)).toBeEmpty()
})

test('AC-S3 permission revoked during auto update → denied screen', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await revokeGeolocation(page)
  await advanceClock(page, AUTO_MS)
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  const calls = await geoCalls(page)
  await advanceClock(page, AUTO_MS * 2)
  expect(await geoCalls(page)).toBe(calls)
})

test('AC-S3 two consecutive off-road fixes → offRoad screen (first keeps result with banner)', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await setGeoSteps(page, [{ kind: 'offRoad' }])
  await advanceClock(page, AUTO_MS)
  await expect(banners(page).getByRole('alert')).toHaveText('定位失敗，顯示 1 分鐘前的位置')
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await advanceClock(page, AUTO_MS)
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(panel(page)).toContainText('目前不在支援的國道上')
})

test('AC-S8 結束前方路況 returns to idle and stops updating / relocating', async ({ page }) => {
  const api = await ApiRoute.install(page)
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await page.getByRole('button', { name: '← 結束前方路況' }).click()
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(panel(page)).toContainText(IDLE_TEXT)
  const calls = await geoCalls(page)
  const statusCount = api.requests.filter((p) => p.endsWith('/status')).length
  await advanceClock(page, AUTO_MS * 3)
  await expectHoldsFor(
    300,
    async () => (await geoCalls(page)) === calls && api.requests.filter((p) => p.endsWith('/status')).length === statusCount,
  )
  await expect(panel(page)).toContainText(IDLE_TEXT)
})

test('AC-S9 standing still keeps 南向 without pickDirection', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await setGeoSteps(page, [{ kind: 'along', dkm: 0.05 }])
  await advanceClock(page, AUTO_MS)
  await expect(title(page)).toHaveText('國 3 南向 約 31.3K（安坑附近）')
  await advanceClock(page, AUTO_MS)
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(title(page)).toContainText('國 3 南向')
})

for (const failure of [503, 429] as Failure[]) {
  test(`AC-S10 geometry ${String(failure)}: 無法載入國道資料, 重試 continues to result`, async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.failAlways(API.geometry, failure)
    await setup(page, 'A')
    await page.goto('/ahead')
    await startBtn(page).click()
    await expect(panel(page)).toContainText('無法載入國道資料')
    await expect(panel(page)).not.toContainText('請先於瀏覽器允許定位')
    await expect(panel(page).getByRole('button')).toHaveText(['重試', '改用路段查詢'])
    await page.getByRole('button', { name: '重試' }).click()
    await expect(panel(page)).toContainText('無法載入國道資料')
    api.recover()
    await page.getByRole('button', { name: '重試' }).click()
    await expect(page).toHaveURL(/\/ahead\/result$/)
    await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  })
}

test('AC-S10 geometry failure → 改用路段查詢 goes to route query', async ({ page }) => {
  const api = await ApiRoute.install(page)
  api.failAlways(API.geometry, 'network')
  await setup(page, 'A')
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法載入國道資料')
  await switchBtn(page).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('[data-region="ic-form"] .hint')).toHaveText('請先選擇國道')
})

test('FR-060 情境 D shows overlap note (S4-09)', async ({ page }) => {
  await setup(page, 'D')
  await locateTo(page, '34.5K')
  await expect(title(page)).toHaveText('國 1 南向 約 34.5K（五股附近）')
  await expect(page.locator('[data-region="result-header"]')).toContainText('此處平面與高架重疊，兩層事件都會列出')
  await expect(events(page).locator('article .lyr')).toHaveText(['平面'])
  await expect(beyond(page).locator('article .lyr')).toHaveText(['高架'])
  // 已通過 2 列：E6 來源 33.9K、E5 第二面來源看板 高架 32.0K（同一事件多面看板）
  await expect(passed(page).locator('li')).toHaveText([
    '已通過0.6 公里前國 1 南向 33.9K國1南向35.2K 散落物 注意',
    '已通過2.5 公里前國 1 高架南向 32.0K汐五高架南向30.5K事故 佔用外側車道',
  ])
  await expectSummaryStart(page, '前方 1 公里有障礙。')
})

test('FR-060 國 1 outside overlap range shows no note', async ({ page }) => {
  await setup(page, 'D')
  await page.goto('/ahead')
  // 國 1 南向主線 5–5.3K 的兩點（取自 /api/v1/geometry），以方位角一次判定方向
  const fix = await page.evaluate(async () => {
    const r = await fetch('/api/v1/geometry')
    const j = (await r.json()) as { lines: { highway: string; direction: string; elevated: boolean; points: [number, number, number][] }[] }
    const line = j.lines.find((l) => l.highway === '1' && !l.elevated && l.direction === 'S') ?? j.lines.find((l) => l.highway === '1' && !l.elevated)
    if (!line) throw new Error('no line')
    const pts = line.points.filter((p) => p[0] >= 4 && p[0] <= 8)
    const a = pts[0]
    const b = pts[pts.length - 1]
    if (!a || !b) throw new Error('no points')
    const rad = Math.PI / 180
    const y = Math.sin((b[2] - a[2]) * rad) * Math.cos(b[1] * rad)
    const x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad) - Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[2] - a[2]) * rad)
    const heading = ((Math.atan2(y, x) / rad) + 360) % 360
    return { lat: a[1], lon: a[2], heading }
  })
  await setGeoSteps(page, [{ kind: 'fix', lat: fix.lat, lon: fix.lon, heading: fix.heading, speed: 20 }])
  await startBtn(page).click()
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(title(page)).toContainText('國 1 南向')
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
  await expect(page.locator('[data-region="result-header"]')).not.toContainText('此處平面與高架重疊')
})
