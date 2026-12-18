/**
 * US2 以目前位置查看前方路況（T073）：AC-06、AC-07、AC-08、AC-P6（主區與摘要首句；摘要全文於 US6 驗）、
 * AC-P7～AC-P18、AC-S1、AC-S2、AC-S3、AC-S8、AC-S9、AC-S10（FR-062）、FR-060 重疊註記。
 * 跑在 FastAPI（APP_ENV=test TDX_MODE=fixture）＋dist-test；定位以 FakeGeolocation（__FIXTURE__ 與
 * __fixtureControls）、時間以 FakeClock（起點 08:45）推進；資料狀態以 page.route（ApiRoute）製造。
 * 摘要句讀播報列（BroadcastBar）可見的 `p.bc-sum` 文字。
 * 003 改寫（T029，E2E 改寫守則、research R-8）：橫向示意／主區小標／事件清單改為縱向示意（ui-contracts §4）；
 * 改寫處以「0.2.0 us2.spec.ts:<行號>」註解標原行號，斷言數不減。001 的 AC-P10、AC-P11 改名「001 AC-P10」「001 AC-P11」，
 * v7 的 AC-P10、AC-P11 另寫。003 新增（T030、T031）：AC-09、情境 K、US2 情境 9～11、AC-P28、FR-011。
 */
import type { Page } from '@playwright/test'
import {
  advanceClock,
  expect,
  revokeGeolocation,
  setFixture,
  setGeoSteps,
  speechLog,
  test,
  useScenario,
  type FixtureConfig,
  type GeoStep,
  type ScenarioId,
} from './helpers/fixture'
import { API, ApiRoute, type Failure } from './helpers/apiRoute'
import { childRegions, regionSequence } from './helpers/regions'
import { at } from './helpers/time'

const AUTO_MS = 60_000
const FIX_INTERVAL_MS = 6_000

const panel = (page: Page) => page.locator('[data-region="locate-panel"]')
const startBtn = (page: Page) => page.getByRole('button', { name: '開始定位' })
const relocateBtn = (page: Page) => page.getByRole('button', { name: '重新定位' })
const switchBtn = (page: Page) => page.getByRole('button', { name: '改用路段查詢' })
const tab = (page: Page, name: '路段查詢' | '前方路況') => page.getByRole('tab', { name })
const title = (page: Page) => page.getByRole('heading', { level: 2 })
// 0.2.0 us2.spec.ts:38 `[data-region="events"]` → v7 事件卡在縱向示意內（ui-contracts §4.1）
const vmap = (page: Page) => page.locator('[data-region="vertical-map"]')
const vcards = (page: Page) => vmap(page).locator('article.ev')
const dirBar = (page: Page) => page.locator('[data-region="direction-bar"]')
const aheadDist = (page: Page) => page.locator('[data-region="ahead-distance"]')
const others = (page: Page) => page.locator('[data-region="other-messages"]')
const othersHead = (page: Page) => others(page).locator('button.boards-h')
const bar = (page: Page) => page.locator('[data-region="broadcast"]')
const playBtn = (page: Page) => bar(page).getByRole('button', { name: '播報' })
const stopBtn = (page: Page) => bar(page).getByRole('button', { name: '停止' })
const distBtn = (page: Page, km: 1 | 3 | 5 | 10) => aheadDist(page).getByRole('group', { name: '前方距離' }).getByRole('button', { name: `${String(km)} 公里` })
const beyond = (page: Page) => page.locator('[data-region="ahead-beyond"]')
const passed = (page: Page) => page.locator('[data-region="passed"]')
const banners = (page: Page) => page.locator('[data-region="banners"]')
const summary = (page: Page) => bar(page).locator('p.bc-sum')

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

/**
 * 等這次自動更新完成（「更新中」消失）。重新定位（beforeFetch）的結果——標題、定位失敗橫幅——會在路況取數完成前
 * 就出現，而下一次 60 s 計時要等取數完成才重新起算；在此之前推進 FakeClock 不會觸發下一次更新（Polish 偶發修正）。
 */
async function updateSettled(page: Page): Promise<void> {
  await expect(page.locator('[data-region="result-header"]').getByRole('progressbar', { name: '更新中' })).toHaveCount(0)
}

async function expectSummaryStart(page: Page, first: string): Promise<void> {
  await expect.poll(async () => (await summary(page).textContent()) ?? '').toMatch(new RegExp(`^${first}`))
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

// 003 〔回歸〕AC-06（v7 S2-01、S4-01）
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
  // 0.2.0 us2.spec.ts:109-122 → v7 區塊順序（ui-contracts §4.1：無 main-heading、ahead-distance 在 result-left；banners 無則不輸出）
  expect(await regionSequence(page)).toEqual([
    'app-root',
    'result-header',
    'result-grid',
    'result-left',
    'category-tags',
    'broadcast',
    'ahead-distance',
    'result-right',
    'direction-bar',
    'vertical-map',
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
  // 0.2.0 us2.spec.ts:130-132 → v7 前方距離切換在左欄（FR-027；ui-contracts §4.2「前方距離」標題＋role=group）
  await expect(header.getByRole('group', { name: '前方距離' })).toHaveCount(0)
  await expect(aheadDist(page).locator('p.dist-l')).toHaveText('前方距離')
  const seg = aheadDist(page).getByRole('group', { name: '前方距離' })
  await expect(seg.getByRole('button')).toHaveText(['1 公里', '3 公里', '5 公里', '10 公里'])
  await expect(seg.getByRole('button', { name: '1 公里' })).toHaveAttribute('aria-pressed', 'true')
  // 0.2.0 us2.spec.ts:133-135 → v7 縱向示意兩端點（G-5）：南向前方往下，目前位置在上、前方 1 公里在下；車輛標記在左車道（FR-010）
  await expect(vmap(page).locator('.nlab').first()).toHaveText('目前位置約 31.2K')
  await expect(vmap(page).locator('.nlab').last()).toHaveText('前方 1 公里約 32.2K')
  await expect(vmap(page).locator('.vcar')).toHaveCount(1)
  await expect(vmap(page).locator('.ln-l .vcar')).toHaveCount(1)
  // 0.2.0 us2.spec.ts:136 → v7 主區小標併入方向小標列 sub（FR-012；data-model §3.5）
  await expect(page.locator('[data-region="main-heading"]')).toHaveCount(0)
  await expect(dirBar(page).locator('.dcell b')).toHaveText('南向 ↓')
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 1 公里內')
  // 0.2.0 us2.spec.ts:137 → v7 示意旁事件卡
  const cards = vcards(page)
  await expect(cards).toHaveCount(1)
  await expect(cards.locator('.ev-cat')).toHaveText('事故')
  await expect(cards.locator('.dist')).toHaveText('前方 0.8 公里')
  // 0.2.0 us2.spec.ts:141 → v7 示意旁卡收合不顯示位置、展開才顯示（FR-002）；逐字不變
  await expect(cards.locator('.ev-pos')).toHaveCount(0)
  await cards.getByRole('button', { name: '展開原文' }).click()
  await expect(cards.locator('.ev-pos')).toHaveText('32K（安坑）')
  await expect(beyond(page).locator('h4')).toHaveText('更前方')
  await expect(beyond(page).locator('article .ev-cat')).toHaveText('壅塞')
  await expect(beyond(page).locator('article .dist')).toHaveText('前方 7.8 公里')
  await expect(beyond(page).locator('article .ev-pos')).toHaveText('39–41K（中和–土城）')
  // 0.2.0 us2.spec.ts:146 → v7 其他看板訊息預設收合、標題含則數（FR-025，R-8）；展開後原文列逐字不變
  await expect(othersHead(page)).toHaveText('其他看板訊息（1）')
  await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'false')
  await othersHead(page).click()
  await expect(others(page).locator('li')).toHaveText(['國 3 南向 32.0K中和出口 車多'])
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
  // 0.2.0 us2.spec.ts:163 → v7 方向小標列 sub（FR-012）
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 10 公里內')
  await expectSummaryStart(page, '前方 10 公里有事故、壅塞。')
  // 0.2.0 us2.spec.ts:165 → v7 示意旁事件卡
  await expect(vcards(page).locator('.ev-cat')).toContainText(['事故', '壅塞'])
  await seg.getByRole('button', { name: '3 公里' }).click()
  // 0.2.0 us2.spec.ts:167 → v7 方向小標列 sub（FR-012）
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 3 公里內')
  // 0.2.0 us2.spec.ts:168 → v7 示意下端端點（G-5）
  await expect(vmap(page).locator('.nlab').last()).toHaveText('前方 3 公里約 34.2K')
  await expectSummaryStart(page, '前方 3 公里有事故。')
})

// 003 〔回歸〕AC-07：截圖編號改 v7 S2-04
test('AC-07 denied: reason, note, 重新定位 and 改用路段查詢 (S2-04)', async ({ page }) => {
  await setup(page, 'A', { mode: 'denied', steps: undefined })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('無法取得位置：你未允許定位權限')
  await expect(panel(page)).toContainText('請先於瀏覽器允許定位')
  await expect(panel(page).getByRole('button')).toHaveText(['重新定位', '改用路段查詢'])
  await expect(page).toHaveURL(/\/ahead$/)
})

// 003 〔回歸〕AC-08：截圖編號改 v7 S4-08；已通過則數依 D-2（宣導不列）
test('AC-08 AC-P7 denied → 情境 B → 重新定位: no events within 1 km, beyond jam, passed 1 (S4-08)', async ({ page }) => {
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
  // 0.2.0 us2.spec.ts:194 → v7 空狀態文字在方向小標列（FR-012、FR-024），示意內無事件卡
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 1 公里內沒有狀況')
  await expect(vcards(page)).toHaveCount(0)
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

// 003：001 的 AC-P10 改名（v7 AC-P10 另見下方）
test('001 AC-P10 offRoad → 情境 I → 重新定位 (S4-12)', async ({ page }) => {
  await setup(page, 'A', { steps: [{ kind: 'offRoad' }] })
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('目前不在支援的國道上')
  await useScenario(page, 'I')
  await setGeoSteps(page, still('I'))
  await relocateBtn(page).click()
  await expect(title(page)).toHaveText('國 3 南向 約 40.0K（土城附近）')
  // 0.2.0 us2.spec.ts:241 → v7 示意旁事件卡
  await expect(vcards(page).locator('.dist')).toHaveText(['位於此段內'])
})

// 003：001 的 AC-P11 改名（v7 AC-P11 另見下方）
test('001 AC-P11 denied → browser unsupported: no 重新定位 (S2-04)', async ({ page }) => {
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
  // 0.2.0 us2.spec.ts:272 → v7 示意旁事件卡
  await expect(vcards(page).locator('.dist')).toHaveText(['前方 0.8 公里'])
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

// Polish（偶發修正）：原寫法以真實 1500 ms 取位延遲與真實操作速度賽跑，且未等「路段查詢」導向完成就點回
// 「前方路況」——點擊落在尚未離開的 /ahead 頁（onTab → reset），延遲載入的 `/` 隨後才完成，結果停在 `/`。
// 改為確定性：Playwright page.clock 暫停頁面計時器（FakeGeolocation 的 delayMs 用 globalThis.setTimeout；
// app 的 60 s 週期走 FakeClock，不受影響），確認已發出取位（calls=1）後才切分頁；回到未定位後再以 runFor 推進
// 3.5 s 讓延遲的取位結果完成，之後仍停在未定位。
test('AC-P16 leaving tab while locating cancels; no auto jump after 3.5 s', async ({ page }) => {
  await setup(page, 'A', { delayMs: 1500 })
  const t0 = new Date(at('08:45:00'))
  await page.clock.install({ time: t0 })
  await page.clock.pauseAt(t0)
  await page.goto('/ahead')
  await startBtn(page).click()
  await expect(panel(page)).toContainText('正在取得位置…')
  // 取位已發出、1500 ms 延遲在暫停的頁面時鐘上等待（不會在切分頁前完成）
  await expect.poll(() => geoCalls(page)).toBe(1)
  await tab(page, '路段查詢').click()
  await expect(page).toHaveURL(/\/$/)
  await tab(page, '前方路況').click()
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(panel(page)).toContainText(IDLE_TEXT)
  // 0.2.0／003 us2.spec.ts:361 的 3.5 s 時間窗：以頁面時鐘推進 3.5 s（延遲取位於 1.5 s 完成），之後仍停在未定位
  await page.clock.runFor(3500)
  await expectHoldsFor(3500, async () => /\/ahead$/.test(page.url()))
  await expect(page).toHaveURL(/\/ahead$/)
  await expect(panel(page)).toContainText(IDLE_TEXT)
  expect(await geoCalls(page)).toBe(1)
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
  // 0.2.0 us2.spec.ts:338 → v7 示意旁事件卡
  await expect(vcards(page).locator('.dist')).toHaveText(['位於此段內'])
  await expect.poll(async () => (await summary(page).textContent()) ?? '').toContain('你正位於 32K 安坑外側車道的事故路段。')
  await setGeoSteps(page, [{ kind: 'along', dkm: 1.0 }])
  await updateSettled(page)
  await advanceClock(page, AUTO_MS)
  await expect(title(page)).toContainText('約 32.2K')
  // 0.2.0 us2.spec.ts:343 → v7 空狀態文字在方向小標列（FR-012、FR-024），示意內無事件卡
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 1 公里內沒有狀況')
  await expect(vcards(page)).toHaveCount(0)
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
  // 0.2.0 us2.spec.ts:361 → v7 banners 無標示時整區不輸出（同 us1；ui-contracts §4.1）
  await expect(banners(page)).toHaveCount(0)
  await setGeoSteps(page, [{ kind: 'error', code: 'TIMEOUT' }])
  await advanceClock(page, AUTO_MS)
  await expect(banners(page).getByRole('alert')).toHaveText('定位失敗，顯示 1 分鐘前的位置')
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  // 0.2.0 us2.spec.ts:367 → v7 示意旁事件卡
  await expect(vcards(page).locator('.dist')).toHaveText(['前方 0.8 公里'])
  await updateSettled(page)
  await advanceClock(page, AUTO_MS)
  await expect(banners(page).getByRole('alert')).toHaveText('定位失敗，顯示 2 分鐘前的位置')
  await setGeoSteps(page, [{ kind: 'along', dkm: 0.3 }])
  await updateSettled(page)
  await advanceClock(page, AUTO_MS)
  await expect(title(page)).toContainText('約 31.5K')
  // 0.2.0 us2.spec.ts:373 → v7 banners 無標示時整區不輸出
  await expect(banners(page)).toHaveCount(0)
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
  // Polish 偶發修正（原 us2.spec.ts:447 收不到第二次離道）：第一次更新的取數完成、下一次計時重新起算後才推進
  await updateSettled(page)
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
  await updateSettled(page)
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
  // 0.2.0 us2.spec.ts:464 → v7 示意旁事件卡
  await expect(vcards(page).locator('.lyr')).toHaveText(['平面'])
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

// ---------------------------------------------------------------------------
// 003 T029：v7 AC-P10、AC-P11（〔回歸〕強度不變；001 同名案例見上方「001 AC-P10」「001 AC-P11」）
// ---------------------------------------------------------------------------

test('AC-P10 情境 A 1 km: 播報 → 停止; switching to 3 km cancels speech immediately (S4-03, S4-04)', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await expect(distBtn(page, 1)).toHaveAttribute('aria-pressed', 'true')
  await playBtn(page).click()
  await expect(stopBtn(page)).toBeVisible()
  await distBtn(page, 3).click()
  expect((await speechLog(page)).at(-1)).toEqual({ type: 'cancel' })
  await expect(playBtn(page)).toBeVisible()
  await expect(stopBtn(page)).toHaveCount(0)
})

test('AC-P11 情境 A 3 km: 播報 summary starts with 前方 3 公里有事故。 and beyond is a separate sentence (S4-04)', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await distBtn(page, 3).click()
  await expectSummaryStart(page, '前方 3 公里有事故。')
  await playBtn(page).click()
  await expect(stopBtn(page)).toBeVisible()
  const said = (await speechLog(page)).filter((e) => e.type === 'speak').map((e) => (e.type === 'speak' ? e.text : ''))
  expect(said).toHaveLength(1)
  // 更前方另一句（E10 里程依 D-3 判讀為 39–41K）
  expect(said[0]).toBe('前方 3 公里有事故。前方不到 1 公里，32K 安坑外側車道有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。')
  expect(said[0]).toBe(await summary(page).textContent())
})

// ---------------------------------------------------------------------------
// 003 T030：v7 新增情境（AC-09、情境 K、US2 情境 9、10、AC-P28、FR-011）
// ---------------------------------------------------------------------------

/** 元素上緣（viewport 座標） */
async function topOf(page: Page, selector: string): Promise<number> {
  const box = await page.locator(selector).first().boundingBox()
  if (!box) throw new Error(`no box: ${selector}`)
  return box.y
}

test('AC-09 情境 J 國 1 北向: car marker in right lane, ahead extends upward (S4-18)', async ({ page }) => {
  await setup(page, 'J')
  await locateTo(page, '106.4K')
  await expect(title(page)).toHaveText('國 1 北向 約 106.4K（頭份附近）')
  await expect(dirBar(page).locator('.dcell b')).toHaveText('北向 ↑')
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 1 公里內')
  // 車輛標記在右車道（北向固定在右側，FR-010）
  await expect(vmap(page).locator('.vcar')).toHaveCount(1)
  await expect(vmap(page).locator('.ln-r .vcar')).toHaveCount(1)
  // 車輛圖示為 Prototype i-car 線框（車身、車窗線、兩輪），不填色（ui-contracts §1 CarMarker；US2 驗收 F1）
  const carSvg = vmap(page).locator('.vcar svg')
  await expect(carSvg.locator('path')).toHaveCount(2)
  await expect(carSvg.locator('circle')).toHaveCount(2)
  await expect(carSvg).toHaveCSS('fill', 'none')
  // 前方往上：示意上端為「前方 1 公里」、下端為「目前位置」（標記在示意下端）
  await expect(vmap(page).locator('.nlab').first()).toHaveText('前方 1 公里約 105.4K')
  await expect(vmap(page).locator('.nlab').last()).toHaveText('目前位置約 106.4K')
  expect(await topOf(page, '[data-region="vertical-map"] .nlab.end')).toBeLessThan(await topOf(page, '[data-region="vertical-map"] .vcar'))
  // E1 壅塞在標記上方（前方 0.4 公里），更前方 E2 事故（10.4 公里，收合即顯示位置），已通過 2 則（D-2）
  await expect(vcards(page).locator('.ev-cat')).toHaveText(['壅塞'])
  await expect(vcards(page).locator('.dist')).toHaveText(['前方 0.4 公里'])
  expect(await topOf(page, '[data-region="vertical-map"] .vseg.cat-jam')).toBeLessThan(await topOf(page, '[data-region="vertical-map"] .vcar'))
  await expect(beyond(page).locator('article .ev-cat')).toHaveText('事故')
  await expect(beyond(page).locator('article .dist')).toHaveText('前方 10.4 公里')
  await expect(beyond(page).locator('article .ev-pos')).toHaveText('96K（新竹）')
  await expect(passed(page).locator('li')).toHaveCount(2)
  await expect(summary(page)).toHaveText('前方 1 公里有壅塞。前方不到 1 公里，106 到 100K 頭份到新竹系統塞車。更前方，再 10 公里，96K 新竹內側車道有事故。')
})

test('US2-8 情境 K 國 2 東向: car in right lane at the bottom, ahead upward; 3 km obstacle dot (S4-21, S4-22)', async ({ page }) => {
  await setup(page, 'K')
  await locateTo(page, '9.2K')
  await expect(title(page)).toHaveText('國 2 東向 約 9.2K（機場系統附近）')
  await expect(dirBar(page).locator('.dcell b')).toHaveText('東向 ↑')
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 1 公里內沒有狀況')
  await expect(vmap(page).locator('.ln-r .vcar')).toHaveCount(1)
  await expect(vmap(page).locator('.ln-l .vcar')).toHaveCount(0)
  await expect(vmap(page).locator('.nlab').first()).toHaveText('前方 1 公里約 10.2K')
  await expect(vmap(page).locator('.nlab').last()).toHaveText('目前位置約 9.2K')
  expect(await topOf(page, '[data-region="vertical-map"] .nlab.end')).toBeLessThan(await topOf(page, '[data-region="vertical-map"] .vcar'))
  await expect(vcards(page)).toHaveCount(0)
  await expect(beyond(page).locator('article .ev-cat')).toHaveText('障礙')
  await expect(beyond(page).locator('article .dist')).toHaveText('前方 1.8 公里')
  // 切 3 公里：主區 E16 障礙色點在標記上方、「南桃園 11.6K」節點，更前方隱藏
  await distBtn(page, 3).click()
  await expect(dirBar(page).locator('.dcell .dtx')).toHaveText('前方 3 公里內')
  const dot = vmap(page).locator('.ln-r .vseg.dot.cat-obs')
  await expect(dot).toHaveCount(1)
  await expect(dot).toHaveAttribute('aria-label', '障礙 11K（南桃園）')
  expect(await topOf(page, '[data-region="vertical-map"] .ln-r .vseg.dot.cat-obs')).toBeLessThan(await topOf(page, '[data-region="vertical-map"] .vcar'))
  await expect(vmap(page).locator('.nlab', { hasText: '南桃園' })).toHaveText('南桃園11.6K')
  await expect(vcards(page).locator('.ev-cat')).toHaveText(['障礙'])
  await expect(vcards(page).locator('.dist')).toHaveText(['前方 1.8 公里'])
  await expect(beyond(page)).toHaveCount(0)
})

test('US2-9 情境 J other board messages count follows distance and stays expanded (S4-19, S4-20)', async ({ page }) => {
  await setup(page, 'J')
  await locateTo(page, '106.4K')
  await distBtn(page, 3).click()
  await expect(othersHead(page)).toHaveText('其他看板訊息（1）')
  await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'false')
  await othersHead(page).click()
  await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(others(page).locator('li')).toHaveText(['國 1 北向 105.0K天雨路滑 減速慢行'])
  // 切 10 公里：則數增為 2、展開保留；軸線出現「新竹系統 99.6K」節點
  await distBtn(page, 10).click()
  await expect(othersHead(page)).toHaveText('其他看板訊息（2）')
  await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(others(page).locator('li')).toHaveText(['國 1 北向 105.0K天雨路滑 減速慢行', '國 1 北向 101.3K新竹出口車多 請提早變換車道'])
  await expect(vmap(page).locator('.nlab', { hasText: '新竹系統' })).toHaveText('新竹系統99.6K')
  // 切回 3 公里：則數減為 1、展開仍保留
  await distBtn(page, 3).click()
  await expect(othersHead(page)).toHaveText('其他看板訊息（1）')
  await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(others(page).locator('li')).toHaveText(['國 1 北向 105.0K天雨路滑 減速慢行'])
})

test('US2-10 情境 A axis endpoints 目前位置／前方 N 公里, 10 km shows 中和 35.8K (G-5, S4-01, S4-05)', async ({ page }) => {
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  // 1 公里：兩端點一律顯示（端點樣式），不計入摺疊數
  await expect(vmap(page).locator('.nlab.me')).toHaveText('目前位置約 31.2K')
  await expect(vmap(page).locator('.nlab.end')).toHaveText('前方 1 公里約 32.2K')
  await expect(vmap(page).locator('.fold')).toHaveCount(0)
  await distBtn(page, 10).click()
  await expect(vmap(page).locator('.nlab.me')).toHaveText('目前位置約 31.2K')
  await expect(vmap(page).locator('.nlab.end')).toHaveText('前方 10 公里約 41.2K')
  const labels = await vmap(page).locator('.nlab').allTextContents()
  expect(labels[0]).toBe('目前位置約 31.2K')
  expect(labels.at(-1)).toBe('前方 10 公里約 41.2K')
  expect(labels.slice(1, -1)).toContain('中和35.8K')
  await expect(beyond(page)).toHaveCount(0)
})

test('AC-P28 375px 情境 A: E9 collapsed shows distance and 2 面看板 without position; beyond shows position (S4-25)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  const e9 = vcards(page)
  await expect(e9).toHaveCount(1)
  await expect(e9.locator('.dist')).toHaveText('前方 0.8 公里')
  await expect(e9.locator('.nb')).toHaveText('2 面看板')
  await expect(e9.locator('.ev-pos')).toHaveCount(0)
  // 更前方卡收合即顯示位置（D-3：原文 39.2–41K 判讀為 39–41K）
  await expect(beyond(page).locator('article .ev-x')).toHaveAttribute('aria-expanded', 'false')
  await expect(beyond(page).locator('article .ev-pos')).toHaveText('39–41K（中和–土城）')
  // 展開 E9：位置顯示、aria-label 變「收合原文」
  await e9.getByRole('button', { name: '展開原文' }).click()
  await expect(e9.locator('.ev-pos')).toHaveText('32K（安坑）')
  await expect(e9.locator('.ev-x')).toHaveAttribute('aria-label', '收合原文')
  await expect(e9.locator('.ev-x')).toHaveAttribute('aria-expanded', 'true')
  // 收合後位置再隱藏
  await e9.getByRole('button', { name: '收合原文' }).click()
  await expect(e9.locator('.ev-x')).toHaveAttribute('aria-label', '展開原文')
  await expect(e9.locator('.ev-pos')).toHaveCount(0)
  await expect(e9.locator('.dist')).toHaveText('前方 0.8 公里')
  await expect(e9.locator('.nb')).toHaveText('2 面看板')
})

test('FR-011 entering and auto update do not scroll to the car marker (情境 J, 375px)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await setup(page, 'J')
  await locateTo(page, '106.4K')
  await expect(vmap(page).locator('.vcar')).toHaveCount(1)
  // 前提：車輛標記在視窗下緣之外（若自動捲動到標記，scrollY 必然改變）
  expect(await topOf(page, '[data-region="vertical-map"] .vcar')).toBeGreaterThan(812)
  const scrollY = () => page.evaluate(() => new Promise<number>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(window.scrollY)))))
  expect(await scrollY()).toBe(0)
  await advanceClock(page, AUTO_MS)
  await expect.poll(() => geoCalls(page)).toBe(2)
  await expect(title(page)).toHaveText('國 1 北向 約 106.4K（頭份附近）')
  expect(await scrollY()).toBe(0)
})

// ---------------------------------------------------------------------------
// 003 T031：G-2（US2 情境 11）定位失敗、更新失敗、資料可能過舊同區同樣式，定位失敗最前（FR-029）
// ---------------------------------------------------------------------------

test('US2-11 G-2 定位失敗＋更新失敗＋資料可能過舊 share the banners region, 定位失敗 first (FR-029)', async ({ page }) => {
  const api = await ApiRoute.install(page)
  // 資料時間 08:34（起點 08:45 → 11 分鐘前，已過舊）
  api.rewriteStatus((r) => ({ ...r, dataTime: at('08:34:00') }))
  await setup(page, 'A')
  await locateTo(page, '31.2K')
  await expect(banners(page).getByRole('alert')).toHaveText(['資料可能過舊'])
  // 下一次自動更新：重新定位逾時、事件資料取得失敗
  api.failAlways(API.status, 503)
  await setGeoSteps(page, [{ kind: 'error', code: 'TIMEOUT' }])
  await advanceClock(page, AUTO_MS)
  const alerts = banners(page).getByRole('alert')
  await expect(alerts).toHaveText(['定位失敗，顯示 1 分鐘前的位置', '更新失敗，顯示 12 分鐘前的資料', '資料可能過舊'])
  // 同一標示區（banners 的直屬子元素）、同樣式（StatusBanner `.banner`）
  expect(await alerts.evaluateAll((els) => els.map((e) => e.parentElement?.getAttribute('data-region') ?? ''))).toEqual(['banners', 'banners', 'banners'])
  expect(await alerts.evaluateAll((els) => els.every((e) => e.classList.contains('banner')))).toBe(true)
  await expect(banners(page).locator('.banner--fail')).toHaveCount(2)
  await expect(banners(page).locator('.banner--warn')).toHaveCount(1)
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
})
