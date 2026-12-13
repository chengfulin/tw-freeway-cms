/**
 * 截圖索引對照（T114；SC-007、research R-12）：handoff「截圖索引」57 列排除 S2-07（展示控制，D-3）後的 56 列。
 * 每列描述如何在實作版重現 Prototype 截圖的狀態：
 * - file：與 `.specify/context/freeway-cms-web/v3/prototype/screens/` 同檔名；
 * - route：起始路由；fixture：`window.__FIXTURE__`（定位／時鐘／語音／storage）；scenario：`X-Fixture-Scenario`；
 * - data：`page.route`（ApiRoute）資料狀態說明，setupApi 於 page.goto 前套用；
 * - steps：到達該狀態的操作步驟（說明），run：實際操作，結束時畫面已穩定；
 * - regions：預期 `data-region` 文件順序（UIC §S1～§S5）；texts／absent：逐字文案斷言（UIC 文案表）；
 * - deviations：已登記偏離（只列影響本張比對者）。
 * 時鐘替身起點 08:45（台北）；fixture 資料時間 08:43（Prototype 截圖的時間差異不屬比對項）。
 */
import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'
import type { ApiEvent } from '../../src/domain/types'
import { API, type ApiRoute } from './apiRoute'
import { advanceClock, setGeoSteps, useScenario, type FixtureConfig, type GeoStep, type ScenarioId } from './fixture'

export interface ScreenContext {
  page: Page
  api: ApiRoute
}

export interface ScreenDef {
  /** 截圖 ID，如 S1-01 */
  id: string
  /** 與 Prototype 截圖相同的檔名 */
  file: string
  route: string
  fixture: FixtureConfig
  scenario?: ScenarioId
  /** page.route 資料狀態設定（說明） */
  data: string
  setupApi?: (api: ApiRoute) => void
  /** 操作步驟（說明） */
  steps: string[]
  run: (ctx: ScreenContext) => Promise<void>
  /** 預期 data-region 文件順序 */
  regions: string[]
  /** 畫面上須逐字出現的文案 */
  texts: string[]
  /** 畫面上不得出現的文案 */
  absent?: string[]
  /** 已登記偏離 */
  deviations?: string[]
}

const enc = encodeURIComponent
export const AUTO_MS = 60_000
const FIX_INTERVAL_MS = 6_000
export const ROUTE_1N = `/route?hw=1&from=${enc('頭份')}&to=${enc('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const ROUTE_XL = `/route?hw=1&from=${enc('汐止')}&to=${enc('林口')}`
const ROUTE_2 = `/route?hw=2&from=${enc('機場端')}&to=${enc('大竹')}`
const COMMUTE = `/route?hw=3&from=${enc('木柵')}&to=${enc('安坑')}`
const ROUTE_KM = '/route?hw=5&dir=S&a=30&b=15'
const ACC_1N = '35786f6da116'
const at = (hhmmss: string) => `2026-12-12T${hhmmss}+08:00`

/** 預設收藏 1 筆（通勤）、語音支援（Prototype 展示控制預設）。 */
const FAV1: FixtureConfig = { storage: { favorites: '1' } }
const still = (s: ScenarioId): GeoStep[] => [{ kind: 'along', scenario: s, dkm: 0, heading: true }]
const geo = (s: ScenarioId, extra: Partial<NonNullable<FixtureConfig['geolocation']>> = {}): FixtureConfig => ({
  ...FAV1,
  geolocation: { scenario: s, steps: still(s), ...extra },
})

// ── 區塊序列（UIC）──
const S1_IC = ['app-root', 'app-header', 'home-tabs', 'mode-switch', 'ic-form', 'favorites']
const S1_KM = ['app-root', 'app-header', 'home-tabs', 'mode-switch', 'km-form', 'favorites']
const S2 = ['app-root', 'app-header', 'home-tabs', 'locate-panel']
const S3_LEFT = ['category-tags', 'broadcast', 'mile-strip']
const S3 = ['app-root', 'result-header', 'banners', 'result-grid', ...S3_LEFT, 'events', 'other-messages', 'foot']
const S3_NO_OTHERS = ['app-root', 'result-header', 'banners', 'result-grid', ...S3_LEFT, 'events', 'foot']
/** 雙向：右欄依方向分兩區，每區自己的 mile-strip＋events（＋other-messages）；左欄無示意條 */
const S3_BOTH = ['app-root', 'result-header', 'banners', 'result-grid', 'category-tags', 'broadcast', 'mile-strip', 'events', 'other-messages', 'mile-strip', 'events', 'foot']
const S3_FULL = ['app-root', 'result-header', 'fav-hint', 'banners', 'result-grid', ...S3_LEFT, 'events', 'other-messages', 'foot']
const S3_ERROR = ['app-root', 'result-header', 'banners', 'foot']
const S3_LOADING = ['app-root', 'result-header', 'banners', 'foot']
const S4 = ['app-root', 'result-header', 'banners', 'result-grid', ...S3_LEFT, 'main-heading', 'events', 'ahead-beyond', 'other-messages', 'passed', 'foot']
/** 情境 D、I：前方查詢距離內無其他看板訊息 */
const S4_NO_OTHERS = S4.filter((r) => r !== 'other-messages')
const S4_NO_OTHERS_BEYOND = S4_NO_OTHERS.filter((r) => r !== 'ahead-beyond')
/** 情境 C：主區無狀況、更前方隱藏、無看板訊息與已通過 */
const S4_EMPTY = ['app-root', 'result-header', 'banners', 'result-grid', ...S3_LEFT, 'main-heading', 'events', 'foot']
const S4_ERROR = S3_ERROR

// ── 共用操作 ──
const hwSelect = (p: Page) => p.getByLabel('國道', { exact: true })
const tag = (p: Page, c: string) => p.getByRole('group', { name: '類別篩選' }).locator(`button.tag[data-cat="${c}"]`)
const favBtn = (p: Page) => p.locator('[data-region="result-header"]').getByRole('button', { name: /^(收藏|已收藏)$/ })
const dialog = (p: Page) => p.getByRole('dialog')
const ALL_CATS = ['accident', 'obstacle', 'congestion', 'work', 'weather'] as const

async function home(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeVisible()
  await expect(hwSelect(page).locator('option')).toHaveCount(5)
}

async function pickIc(page: Page, hw: string, from: string, to: string): Promise<void> {
  await hwSelect(page).selectOption({ label: hw })
  await page.getByLabel('起點交流道').selectOption({ label: from })
  await page.getByLabel('終點交流道').selectOption({ label: to })
}

async function result(page: Page, url?: string): Promise<void> {
  if (url) await page.goto(url)
  await expect(page.locator('[data-region="foot"]')).toBeVisible()
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

async function km5South(page: Page): Promise<void> {
  await page.goto('/?mode=km')
  const form = page.locator('[data-region="km-form"]')
  await form.getByLabel('國道', { exact: true }).selectOption({ label: '國道 5 號' })
  await form.getByRole('group', { name: '方向' }).getByLabel('南向').check()
}

async function startLocate(page: Page): Promise<void> {
  await page.goto('/ahead')
  await page.getByRole('button', { name: '開始定位' }).click()
}

async function ahead(page: Page): Promise<void> {
  await startLocate(page)
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await result(page)
}

async function denied(page: Page): Promise<void> {
  await startLocate(page)
  await expect(page.locator('[data-region="locate-panel"]')).toContainText('無法取得位置：你未允許定位權限')
}

/** 不帶方位角、位移 0：取位 3 次仍判不出方向（FR-034）。 */
async function pickDirection(page: Page): Promise<void> {
  await startLocate(page)
  await expect(page.locator('[data-region="locate-panel"]')).toContainText('正在判定行進方向…')
  for (let n = 2; n <= 3; n++) {
    await advanceClock(page, FIX_INTERVAL_MS)
    await expect.poll(() => page.evaluate(() => window.__fixtureControls?.geolocation.calls() ?? 0)).toBe(n)
  }
  await expect(page.locator('[data-region="locate-panel"]')).toContainText('無法判定行進方向')
}

async function saveFavorite(page: Page, name: string): Promise<void> {
  await favBtn(page).click()
  await dialog(page).getByLabel('名稱').fill(name)
  await dialog(page).getByRole('button', { name: '儲存' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(favBtn(page)).toHaveText('已收藏')
}

async function deselect(page: Page, cats: readonly string[]): Promise<void> {
  for (const c of cats) await tag(page, c).click()
}

/** 截圖前穩定畫面：移開滑鼠、移除焦點（Prototype 截圖無焦點框／hover），等有限 CSS 動畫與轉場結束。 */
async function settle(page: Page): Promise<void> {
  await page.mouse.move(0, 0)
  await page.evaluate(async () => {
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const finite = document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
    await Promise.all(finite.map((a) => a.finished.catch(() => undefined)))
  })
}

/** S3-03：國 1 頭份→新竹結果頁、點壅塞色段展開事件卡。 */
async function s3Expanded(page: Page): Promise<void> {
  await result(page, ROUTE_1N)
  await page.getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' }).click()
  await expect(page.getByRole('button', { name: '收合原文' })).toHaveCount(1)
}

/** S3-04：延續 S3-03，再取消「施工封閉管制」（展開狀態不受篩選影響）。 */
async function s3Filtered(page: Page): Promise<void> {
  await s3Expanded(page)
  await deselect(page, ['work'])
  await expect(page.locator('[data-region="events"] article .ev-cat')).toHaveText(['事故', '壅塞'])
}

/** S1-09：首頁查詢國 1 頭份→新竹、收藏「回新竹」、按「← 修改查詢」回首頁（常用路段 2 / 10）。 */
async function s1Restored(page: Page): Promise<void> {
  await home(page)
  await pickIc(page, '國道 1 號', '頭份', '新竹')
  await page.getByRole('button', { name: '查詢', exact: true }).click()
  await result(page)
  await saveFavorite(page, '回新竹')
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByLabel('起點交流道')).toHaveValue('頭份')
  await expect(page.getByLabel('終點交流道')).toHaveValue('新竹')
  await expect(page.locator('[data-region="favorites"] .fav-main b')).toHaveText(['通勤', '回新竹'])
}

/** S1-10：延續 S1-09，改查國 1 汐止→林口（南向）後再按「← 修改查詢」。 */
async function s1Second(page: Page): Promise<void> {
  await s1Restored(page)
  await pickIc(page, '國道 1 號', '汐止', '林口')
  await page.getByRole('button', { name: '查詢', exact: true }).click()
  await result(page)
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByLabel('起點交流道')).toHaveValue('汐止')
  await expect(page.getByLabel('終點交流道')).toHaveValue('林口')
  await settle(page)
}

/** AC-P24 主範圍新增壅塞（N1）。 */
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

const S3_02_SUM = '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份施工封閉。'
const S3_HEAD = ['← 修改查詢', '國 1 北向 頭份→新竹', '重新整理', '資料僅為看板顯示文字，無訊息不代表一定順暢']
const S4_HEAD = ['← 結束前方路況', '前方距離', '1 公里', '3 公里', '5 公里', '10 公里', '重新整理']
const IDLE = '按下後才會要求定位權限，用於判定你所在的國道、里程與行進方向'

export const SCREENS: ScreenDef[] = [
  // ───────────── S1 首頁－路段查詢 ─────────────
  {
    id: 'S1-01',
    file: 'S1-01-預設交流道子模式.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟首頁'],
    run: async ({ page }) => home(page),
    regions: S1_IC,
    texts: ['國道即時路況', '路段查詢', '前方路況', '交流道', '里程', '方向：—', '雙向', '請先選擇國道', '常用路段', '1 / 10', '通勤', '國 3 南向 木柵→安坑', '收藏存在本機瀏覽器'],
  },
  {
    id: 'S1-02',
    file: 'S1-02-交流道已選起迄方向北向.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['選國道 1 號、起點頭份、終點新竹'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '頭份', '新竹')
      await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeEnabled()
    },
    regions: S1_IC,
    texts: ['方向：北向', '常用路段'],
    absent: ['請選擇起點與終點交流道', '請先選擇國道'],
  },
  {
    id: 'S1-03',
    file: 'S1-03-起迄相同不可查詢.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['選國道 1 號、起點頭份、終點頭份'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '頭份', '頭份')
      await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
    },
    regions: S1_IC,
    texts: ['起點與終點需選不同交流道', '方向：—'],
  },
  {
    id: 'S1-04',
    file: 'S1-04-里程超出範圍.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式', '選國道 5 號、南向', '起點填 60 後離開欄位'],
    run: async ({ page }) => {
      await km5South(page)
      await page.getByLabel('起點里程').fill('60')
      await page.getByLabel('起點里程').blur()
      await expect(page.getByLabel('起點里程')).toHaveAttribute('aria-invalid', 'true')
    },
    regions: S1_KM,
    texts: ['超出國道 5 號里程範圍（0–54.2K）', '方向', '北向', '南向', '起點里程', '終點里程'],
  },
  {
    id: 'S1-05',
    file: 'S1-05-里程起迄相同.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式', '選國道 5 號、南向', '起點 20、終點 20'],
    run: async ({ page }) => {
      await km5South(page)
      await page.getByLabel('起點里程').fill('20')
      await page.getByLabel('終點里程').fill('20')
      await expect(page.locator('[data-region="km-form"] .hint')).toHaveText('起迄里程需不同')
    },
    regions: S1_KM,
    texts: ['起迄里程需不同'],
  },
  {
    id: 'S1-06',
    file: 'S1-06-常用路段無收藏.png',
    route: '/',
    fixture: { storage: { favorites: '0' } },
    data: '真實 fixture 回應',
    steps: ['收藏預設組 0 筆，開啟首頁'],
    run: async ({ page }) => home(page),
    regions: S1_IC,
    texts: ['常用路段', '0 / 10', '查詢路段後可按收藏', '收藏存在本機瀏覽器'],
  },
  {
    id: 'S1-07',
    file: 'S1-07-判不出方向改用路段查詢帶入國道3.png',
    route: '/ahead',
    fixture: geo('A', { steps: [{ kind: 'along', dkm: 0 }] }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['前方路況「開始定位」（無方位角、位移 0）', '推進 2×6 s 至選方向畫面', '按「改用路段查詢」'],
    run: async ({ page }) => {
      await pickDirection(page)
      await page.getByRole('button', { name: '改用路段查詢' }).click()
      await expect(page).toHaveURL(/\/$/)
      await expect(hwSelect(page)).toHaveValue('3')
    },
    regions: S1_IC,
    texts: ['請選擇起點與終點交流道', '方向：—'],
  },
  {
    id: 'S1-08',
    file: 'S1-08-定位被拒改用路段查詢重設.png',
    route: '/',
    fixture: geo('A', { mode: 'denied', steps: undefined }),
    data: '真實 fixture 回應',
    steps: ['首頁選國 1 頭份→新竹並勾雙向', '切「前方路況」按「開始定位」（定位被拒）', '按「改用路段查詢」'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '頭份', '新竹')
      await page.getByLabel('雙向').check()
      await page.getByRole('tab', { name: '前方路況' }).click()
      await page.getByRole('button', { name: '開始定位' }).click()
      await expect(page.locator('[data-region="locate-panel"]')).toContainText('你未允許定位權限')
      await page.getByRole('button', { name: '改用路段查詢' }).click()
      await expect(page).toHaveURL(/\/$/)
      await expect(page.getByLabel('雙向')).not.toBeChecked()
    },
    regions: S1_IC,
    texts: ['請先選擇國道', '方向：—'],
  },
  {
    id: 'S1-09',
    file: 'S1-09-修改查詢還原條件.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁查詢國 1 頭份→新竹', '按「收藏」名稱改「回新竹」儲存', '結果頁按「← 修改查詢」'],
    run: async ({ page }) => s1Restored(page),
    regions: S1_IC,
    texts: ['方向：北向', '2 / 10', '通勤', '回新竹'],
  },
  {
    id: 'S1-10',
    file: 'S1-10-常用路段出現回新竹.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S1-09（常用路段 2 / 10）', '改查國 1 汐止→林口', '結果頁按「← 修改查詢」'],
    run: async ({ page }) => s1Second(page),
    regions: S1_IC,
    texts: ['方向：南向', '2 / 10', '通勤', '回新竹', '國 1 北向 頭份→新竹'],
  },

  // ───────────── S2 首頁－前方路況（S2-07 排除，D-3）─────────────
  {
    id: 'S2-01',
    file: 'S2-01-未定位.png',
    route: '/ahead',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['開啟 /ahead'],
    run: async ({ page }) => {
      await page.goto('/ahead')
      await expect(page.getByRole('button', { name: '開始定位' })).toBeVisible()
    },
    regions: S2,
    texts: [IDLE, '開始定位'],
  },
  {
    id: 'S2-02',
    file: 'S2-02-定位中.png',
    route: '/ahead',
    fixture: geo('A', { delayMs: 120_000 }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['定位替身延遲 120 s', '按「開始定位」'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page.locator('[data-region="locate-panel"]').getByRole('progressbar')).toBeVisible()
    },
    regions: S2,
    texts: ['正在取得位置…'],
  },
  {
    id: 'S2-03',
    file: 'S2-03-定位被拒.png',
    route: '/ahead',
    fixture: geo('A', { mode: 'denied', steps: undefined }),
    data: '真實 fixture 回應',
    steps: ['定位替身拒絕', '按「開始定位」'],
    run: async ({ page }) => denied(page),
    regions: S2,
    texts: ['無法取得位置：你未允許定位權限', '請先於瀏覽器允許定位', '重新定位', '改用路段查詢'],
  },
  {
    id: 'S2-04',
    file: 'S2-04-瀏覽器不支援定位.png',
    route: '/ahead',
    fixture: geo('A', { mode: 'unsupported', steps: undefined }),
    data: '真實 fixture 回應',
    steps: ['定位替身不支援', '按「開始定位」'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page.locator('[data-region="locate-panel"]')).toContainText('此瀏覽器不支援定位')
    },
    regions: S2,
    texts: ['此瀏覽器不支援定位', '改用路段查詢'],
    absent: ['重新定位'],
  },
  {
    id: 'S2-05',
    file: 'S2-05-不在國道上.png',
    route: '/ahead',
    fixture: geo('A', { steps: [{ kind: 'offRoad' }] }),
    data: '真實 fixture 回應',
    steps: ['定位替身回國道外座標', '按「開始定位」'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page.locator('[data-region="locate-panel"]')).toContainText('目前不在支援的國道上')
    },
    regions: S2,
    texts: ['目前不在支援的國道上', '重新定位', '改用路段查詢'],
  },
  {
    id: 'S2-06',
    file: 'S2-06-無法判定方向.png',
    route: '/ahead',
    fixture: geo('A', { steps: [{ kind: 'along', dkm: 0 }] }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['定位替身無方位角、位移 0', '按「開始定位」並推進 2×6 s'],
    run: async ({ page }) => pickDirection(page),
    regions: S2,
    texts: ['已定位在國 3 約 31.2K，但無法判定行進方向，請選擇：', '北向', '南向', '改用路段查詢'],
  },

  // ───────────── S3 路段查詢結果頁 ─────────────
  {
    id: 'S3-01',
    file: 'S3-01-載入中.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 請求以 page.route 擱置不回應（載入中）',
    steps: ['擱置 /status', '開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => {
      await page.route(API.status, () => {
        /* 擱置：維持載入中 */
      })
      await page.goto(ROUTE_1N)
      await expect(page.locator('[data-region="result-header"]')).toBeVisible()
      await expect(page.locator('.skel, [aria-busy="true"]').first()).toBeVisible()
    },
    regions: S3_LOADING,
    texts: ['← 修改查詢', '國 1 北向 頭份→新竹', '資料時間 —'],
    absent: ['重新整理'], // D-10：首次查詢載入中不顯示重新整理
  },
  {
    id: 'S3-02',
    file: 'S3-02-頭份新竹北向結果.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應（資料時間 08:43）',
    steps: ['首頁選國 1 頭份→新竹按「查詢」'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '頭份', '新竹')
      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
    },
    regions: S3,
    texts: [...S3_HEAD, '收藏', '資料時間 08:43（2 分鐘前）', '里程示意條', '行進方向 →', '3 面看板', '其他看板訊息', '播報', '有新狀況自動播報', '播報摘要', S3_02_SUM, '展開原文'],
  },
  {
    id: 'S3-03',
    file: 'S3-03-點色段展開事件卡3面看板.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '點示意條壅塞色段'],
    run: async ({ page }) => {
      await s3Expanded(page)
      await settle(page)
    },
    regions: S3,
    texts: ['3 面看板', '收合原文', '國1北向106-100K壅塞 車速30以下', '國1北向104-100K壅塞', '北向103-100K 車多壅塞'],
  },
  {
    id: 'S3-04',
    file: 'S3-04-篩選取消施工封閉管制.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S3-03（壅塞卡展開）', '取消「施工封閉管制」'],
    run: async ({ page }) => {
      await s3Filtered(page)
      await settle(page)
    },
    regions: S3,
    texts: ['國 1 北向頭份到新竹有事故、壅塞。'],
  },
  {
    id: 'S3-05',
    file: 'S3-05-收藏後已收藏.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S3-04（壅塞卡展開、取消施工封閉管制）', '按「收藏」名稱「回新竹」儲存'],
    run: async ({ page }) => {
      await s3Filtered(page)
      await saveFavorite(page, '回新竹')
      await settle(page)
    },
    regions: S3,
    texts: ['已收藏', '已加入常用路段'],
  },
  {
    id: 'S3-06',
    file: 'S3-06-汐止林口平面高架分層.png',
    route: ROUTE_XL,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁、取消「施工封閉管制」（S3-04）', '← 修改查詢，改汐止→林口查詢（篩選保留，FR-043）'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await deselect(page, ['work'])
      await page.getByRole('button', { name: '← 修改查詢' }).click()
      await pickIc(page, '國道 1 號', '汐止', '林口')
      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
      await expect(tag(page, 'work')).toHaveAttribute('aria-pressed', 'false')
    },
    regions: S3,
    texts: ['國 1 南向 汐止→林口', '平面', '高架'],
  },
  {
    id: 'S3-07',
    file: 'S3-07-雙向頭份新竹.png',
    route: ROUTE_1B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁選國 1 頭份→新竹、勾雙向、查詢'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '頭份', '新竹')
      await page.getByLabel('雙向').check()
      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
    },
    regions: S3_BOTH,
    texts: [
      '國 1 雙向 頭份↔新竹',
      '北向頭份→新竹',
      '南向新竹→頭份',
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。',
    ],
  },
  {
    id: 'S3-08',
    file: 'S3-08-雙向全部取消類別.png',
    route: ROUTE_1B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 雙向頭份↔新竹結果頁', '五類全取消'],
    run: async ({ page }) => {
      await result(page, ROUTE_1B)
      await deselect(page, ALL_CATS)
      await expect(page.getByRole('button', { name: '全選' })).toHaveCount(2)
    },
    regions: ['app-root', 'result-header', 'banners', 'result-grid', 'category-tags', 'broadcast', 'mile-strip', 'events', 'other-messages', 'mile-strip', 'events', 'foot'],
    texts: ['未選擇任何類別', '全選', '國 1 北向頭份到新竹，篩選的類別目前沒有狀況。國 1 南向新竹到頭份，篩選的類別目前沒有狀況。'],
  },
  {
    id: 'S3-09',
    file: 'S3-09-路段無事件.png',
    route: ROUTE_2,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 2 機場端→大竹結果頁'],
    run: async ({ page }) => result(page, ROUTE_2),
    regions: S3_NO_OTHERS,
    texts: ['國 2 東向 機場端→大竹', '此範圍目前沒有狀況', '國 2 東向機場端到大竹目前沒有狀況。'],
  },
  {
    id: 'S3-10',
    file: 'S3-10-常用路段一鍵重查已收藏.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁常用路段點「通勤」'],
    run: async ({ page }) => {
      await home(page)
      await page.locator('[data-region="favorites"] .fav-main').filter({ hasText: '通勤' }).click()
      await result(page)
    },
    regions: S3_NO_OTHERS,
    texts: ['國 3 南向 木柵→安坑', '已收藏', '國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店有障礙。20 到 22K 木柵施工封閉。'],
  },
  {
    id: 'S3-11',
    file: 'S3-11-篩選後無事件.png',
    route: COMMUTE,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['從常用路段「通勤」進入', '取消障礙與施工封閉管制'],
    run: async ({ page }) => {
      await result(page, COMMUTE)
      await deselect(page, ['obstacle', 'work'])
    },
    regions: S3_NO_OTHERS,
    texts: ['篩選的類別目前沒有狀況', '國 3 南向木柵到安坑，篩選的類別目前沒有狀況。'],
  },
  {
    id: 'S3-12',
    file: 'S3-12-全部取消未選擇任何類別.png',
    route: COMMUTE,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['從常用路段「通勤」進入', '五類全取消'],
    run: async ({ page }) => {
      await result(page, COMMUTE)
      await deselect(page, ALL_CATS)
      await expect(page.locator('[data-region="broadcast"]').getByRole('button', { name: '播報' })).toBeDisabled()
    },
    regions: S3_NO_OTHERS,
    texts: ['未選擇任何類別', '全選'],
  },
  {
    id: 'S3-13',
    file: 'S3-13-更新失敗2分鐘.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 回應資料時間改 08:44；載入後下一次 status 503',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') })),
    steps: ['開啟國 1 頭份→新竹結果頁', '設下一次 status 失敗', '推進 60 s 自動更新'],
    run: async ({ page, api }) => {
      await result(page, ROUTE_1N)
      api.failNext(API.status, 503)
      await advanceClock(page, AUTO_MS)
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 2 分鐘前的資料'])
    },
    regions: S3,
    texts: ['更新失敗，顯示 2 分鐘前的資料', '資料時間 08:44（2 分鐘前）'],
    absent: ['資料可能過舊'],
  },
  {
    id: 'S3-14',
    file: 'S3-14-更新失敗n11加入資料可能過舊.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實回應載入後 status 持續 503',
    steps: ['開啟國 1 頭份→新竹結果頁（2 分鐘前）', 'status 持續失敗，推進 9×60 s'],
    run: async ({ page, api }) => {
      await result(page, ROUTE_1N)
      api.failAlways(API.status, 503)
      for (let k = 1; k <= 9; k++) {
        await advanceClock(page, AUTO_MS)
        await expect(page.locator('[data-region="result-header"] .dt')).toHaveText(`資料時間 08:43（${String(2 + k)} 分鐘前）`)
      }
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 11 分鐘前的資料', '資料可能過舊'])
    },
    regions: S3,
    texts: ['更新失敗，顯示 11 分鐘前的資料', '資料可能過舊', '這是 11 分鐘前的資料。'],
  },
  {
    id: 'S3-15',
    file: 'S3-15-更新失敗且過舊.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:34；載入後下一次 status 503',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:34:00') })),
    steps: ['開啟國 1 頭份→新竹結果頁（11 分鐘前）', '設下一次 status 失敗，推進 60 s'],
    run: async ({ page, api }) => {
      await result(page, ROUTE_1N)
      api.failNext(API.status, 503)
      await advanceClock(page, AUTO_MS)
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 12 分鐘前的資料', '資料可能過舊'])
    },
    regions: S3,
    texts: ['更新失敗，顯示 12 分鐘前的資料', '資料可能過舊', '資料時間 08:34（12 分鐘前）', '這是 12 分鐘前的資料。'],
  },
  {
    id: 'S3-16',
    file: 'S3-16-資料可能過舊.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:33',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:33:00') })),
    steps: ['開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => result(page, ROUTE_1N),
    regions: S3,
    texts: ['資料可能過舊', '資料時間 08:33（12 分鐘前）', '這是 12 分鐘前的資料。'],
    absent: ['更新失敗'],
  },
  {
    id: 'S3-17',
    file: 'S3-17-錯誤從未取得資料.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 首請求起持續 503（從未取得）',
    setupApi: (api) => api.neverSucceeds(503),
    steps: ['開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => {
      await page.goto(ROUTE_1N)
      await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
      await expect(favBtn(page)).toBeEnabled()
    },
    regions: S3_ERROR,
    texts: ['目前無法取得路況資料', '重試', '資料時間 —', '收藏'],
    absent: ['重新整理'],
  },
  {
    id: 'S3-18',
    file: 'S3-18-播報中.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '按「播報」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await page.locator('[data-region="broadcast"]').getByRole('button', { name: '播報' }).click()
      await expect(page.locator('[data-region="broadcast"]').getByRole('button', { name: '停止' })).toBeVisible()
    },
    regions: S3,
    texts: ['停止', S3_02_SUM],
  },
  {
    id: 'S3-19',
    file: 'S3-19-不支援語音合成.png',
    route: ROUTE_1N,
    fixture: { ...FAV1, speech: { supported: false } },
    data: '真實 fixture 回應',
    steps: ['語音替身不支援', '開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await expect(page.locator('[data-region="broadcast"]').getByRole('button')).toHaveCount(0)
    },
    regions: S3,
    texts: ['播報摘要', S3_02_SUM],
    absent: ['有新狀況自動播報'],
  },
  {
    id: 'S3-20',
    file: 'S3-20-收藏已滿不可按.png',
    route: ROUTE_1N,
    fixture: { storage: { favorites: '10' } },
    data: '真實 fixture 回應',
    steps: ['收藏預設組 10 筆', '開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await expect(favBtn(page)).toBeDisabled()
    },
    regions: S3_FULL,
    texts: ['常用路段已達 10 筆上限，請先刪除', '收藏'],
  },
  {
    id: 'S3-21',
    file: 'S3-21-里程查詢國5南向15至30K.png',
    route: ROUTE_KM,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點 30、終點 15，查詢'],
    run: async ({ page }) => {
      await km5South(page)
      await page.getByLabel('起點里程').fill('30')
      await page.getByLabel('終點里程').fill('15')
      await page.locator('[data-region="km-form"]').getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
      await expect(page.locator('[data-region="events"] article .ev-cat')).toHaveText(['事故', '壅塞']) // 002 CR-03：E14＋E15 合併
    },
    regions: S3,
    texts: ['國 5 南向 15–30K'],
  },
  {
    id: 'S3-22',
    file: 'S3-22-自動更新事故解除.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '載入後 status 回應移除事故（35786f6da116）',
    steps: ['開啟國 1 頭份→新竹結果頁', '改寫回應移除事故', '推進 60 s 自動更新'],
    run: async ({ page, api }) => {
      await result(page, ROUTE_1N)
      api.removeEvents(ACC_1N)
      await advanceClock(page, AUTO_MS)
      await expect(page.locator('[data-region="events"] article .ev-cat')).toHaveText(['壅塞', '施工封閉管制'])
    },
    regions: S3,
    texts: ['資料時間 08:43（3 分鐘前）'],
  },

  // ───────────── S4 前方路況結果頁 ─────────────
  {
    id: 'S4-01',
    file: 'S4-01-情境A前方1公里有事故.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['/ahead 按「開始定位」（情境 A、帶方位角）'],
    run: async ({ page }) => ahead(page),
    regions: S4,
    texts: [
      ...S4_HEAD,
      '國 3 南向 約 31.2K（安坑附近）',
      '前方 1 公里內',
      '前方 0.8 公里',
      '更前方',
      '前方 7.8 公里',
      '39–41K（中和–土城）',
      '其他看板訊息',
      '已通過',
      '前方 1 公里有事故。前方不到 1 公里，32K 安坑有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。',
    ],
    absent: ['收藏'],
    deviations: ['D-8：E10 里程 39–41K、更前方距離「前方 7.8 公里」（Prototype 39.2–41K、8 公里）'],
  },
  {
    id: 'S4-02',
    file: 'S4-02-情境A播報中.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '按「播報」'],
    run: async ({ page }) => {
      await ahead(page)
      await page.locator('[data-region="broadcast"]').getByRole('button', { name: '播報' }).click()
      await expect(page.locator('[data-region="broadcast"]').getByRole('button', { name: '停止' })).toBeVisible()
    },
    regions: S4,
    texts: ['停止', '前方 1 公里有事故。前方不到 1 公里，32K 安坑有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。', '前方 7.8 公里'],
    deviations: ['D-8：摘要「39 到 41K」、事件卡「前方 7.8 公里」'],
  },
  {
    id: 'S4-03',
    file: 'S4-03-情境A切3公里.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '按「播報」後切「3 公里」'],
    run: async ({ page }) => {
      await ahead(page)
      await page.locator('[data-region="broadcast"]').getByRole('button', { name: '播報' }).click()
      await page.getByRole('group', { name: '前方距離' }).getByRole('button', { name: '3 公里' }).click()
      await expect(page.locator('[data-region="broadcast"]').getByRole('button', { name: '播報' })).toBeVisible()
    },
    regions: S4,
    texts: ['前方 3 公里內', '前方 3 公里有事故。前方不到 1 公里，32K 安坑有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。'],
    deviations: ['D-8：摘要「39 到 41K」'],
  },
  {
    id: 'S4-04',
    file: 'S4-04-更新失敗位置仍前進.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '情境 A 載入後 status 持續 503',
    steps: ['情境 A 進入前方結果', 'status 持續失敗、定位前進 0.2 公里', '推進 60 s 自動更新'],
    run: async ({ page, api }) => {
      await ahead(page)
      api.failAlways(API.status, 503)
      await setGeoSteps(page, [{ kind: 'along', dkm: 0.2 }])
      await advanceClock(page, AUTO_MS)
      await expect(page.getByRole('heading', { level: 2 })).toContainText('約 31.4K')
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 3 分鐘前的資料'])
    },
    regions: S4,
    texts: ['國 3 南向 約 31.4K（安坑附近）', '更新失敗，顯示 3 分鐘前的資料', '前方 0.6 公里'],
  },
  {
    id: 'S4-05',
    file: 'S4-05-自動播報新增壅塞.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '情境 A 載入後 status 回應加入 N1 壅塞（32.3–33.6K）',
    steps: ['情境 A 進入前方結果', '勾「有新狀況自動播報」', '加入 N1、定位前進 0.4 公里（31.6K，同 Prototype）、推進 60 s'],
    run: async ({ page, api }) => {
      await ahead(page)
      await page.locator('[data-region="broadcast"]').getByRole('checkbox', { name: '有新狀況自動播報' }).check()
      api.addEvent(N1)
      await setGeoSteps(page, [{ kind: 'along', dkm: 0.4 }])
      await advanceClock(page, AUTO_MS)
      await expect(page.getByRole('heading', { level: 2 })).toContainText('約 31.6K')
      await expect(page.locator(`[data-region="events"] article[data-ev="${N1.id}"]`)).toHaveClass(/ev--fresh/)
      await expect(page.locator('[data-region="broadcast"]').getByRole('button', { name: '停止' })).toBeVisible()
    },
    regions: S4,
    texts: ['新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。', '停止'],
  },
  {
    id: 'S4-06',
    file: 'S4-06-位於此段內含端點32K.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '定位前進 0.8 公里、推進 60 s'],
    run: async ({ page }) => {
      await ahead(page)
      await setGeoSteps(page, [{ kind: 'along', dkm: 0.8 }])
      await advanceClock(page, AUTO_MS)
      await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 3 南向 約 32.0K（安坑附近）')
      await expect(page.locator('[data-region="mile-strip"] .lb--me')).toHaveText('目前位置32.0K')
    },
    regions: S4,
    texts: ['位於此段內', '你正位於 32K 安坑的事故路段。'],
  },
  {
    id: 'S4-07',
    file: 'S4-07-情境B前方無狀況更前方壅塞.png',
    route: '/ahead',
    fixture: geo('A', { mode: 'denied', steps: undefined }),
    data: 'status 回應移除國 3 南向 32K 事故（情境 B：E9 已解除）；切換後帶 X-Fixture-Scenario: B',
    setupApi: (api) => api.removeEvents((e) => e.highway === '3' && e.category === 'accident' && e.kmFrom === 32),
    steps: ['定位被拒例外畫面', '情境改 B（header 與定位腳本）', '按「重新定位」'],
    run: async ({ page }) => {
      await denied(page)
      await useScenario(page, 'B')
      await setGeoSteps(page, still('B'))
      await page.getByRole('button', { name: '重新定位' }).click()
      await expect(page).toHaveURL(/\/ahead\/result$/)
      await result(page)
      await expect(page.locator('[data-region="passed"] li')).toHaveCount(1)
    },
    regions: S4,
    texts: ['前方 1 公里內沒有狀況', '更前方', '前方 7.8 公里', '已通過', '前方 1 公里內沒有狀況。更前方，再 8 公里，39 到 41K 中和到土城塞車。'],
    deviations: ['D-6：已通過 1 則（宣導「注意車距」不列）', 'D-8：「前方 7.8 公里」、39–41K'],
  },
  {
    id: 'S4-08',
    file: 'S4-08-情境C20公里內無事件.png',
    route: '/ahead/result',
    fixture: geo('C'),
    scenario: 'C',
    data: '真實 fixture 回應（情境 C 看板）',
    steps: ['/ahead 按「開始定位」（情境 C）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(page.locator('[data-region="mile-strip"] .lb--me')).toHaveText(/^目前位置\d+\.\dK$/)
    },
    regions: S4_EMPTY,
    texts: ['前方 1 公里內沒有狀況', '前方 1 公里內沒有狀況。'],
    absent: ['更前方'],
  },
  {
    id: 'S4-09',
    file: 'S4-09-情境D平面高架重疊.png',
    route: '/ahead/result',
    fixture: geo('D'),
    scenario: 'D',
    data: '真實 fixture 回應（情境 D 看板）',
    steps: ['/ahead 按「開始定位」（情境 D）'],
    run: async ({ page }) => ahead(page),
    regions: S4_NO_OTHERS,
    texts: [
      '國 1 南向 約 34.5K（五股附近）',
      '此處平面與高架重疊，兩層事件都會列出',
      '平面',
      '高架',
      '前方 1 公里有障礙。前方不到 1 公里，平面 35.2K 五股有障礙。更前方，再 4 公里，高架 38 到 40K 林口施工封閉。',
    ],
  },
  {
    id: 'S4-10',
    file: 'S4-10-情境D篩選後更前方改列天候.png',
    route: '/ahead/result',
    fixture: geo('D'),
    scenario: 'D',
    data: '真實 fixture 回應（情境 D 看板）',
    steps: ['情境 D 前方結果', '取消「施工封閉管制」'],
    run: async ({ page }) => {
      await ahead(page)
      await deselect(page, ['work'])
      await expect(page.locator('[data-region="ahead-beyond"] .ev-cat')).toHaveText('天候')
    },
    regions: S4_NO_OTHERS,
    texts: ['更前方', '天候', '前方 4.5 公里'],
  },
  {
    id: 'S4-11',
    file: 'S4-11-情境D篩選後無事件.png',
    route: '/ahead/result',
    fixture: geo('D'),
    scenario: 'D',
    data: '真實 fixture 回應（情境 D 看板）',
    steps: ['情境 D 前方結果', '取消「施工封閉管制」再取消「障礙」'],
    run: async ({ page }) => {
      await ahead(page)
      await deselect(page, ['work', 'obstacle'])
    },
    regions: S4_NO_OTHERS,
    texts: ['前方 1 公里內，篩選的類別目前沒有狀況', '更前方'],
  },
  {
    id: 'S4-12',
    file: 'S4-12-情境I位於此段內.png',
    route: '/ahead/result',
    fixture: geo('I'),
    scenario: 'I',
    data: '真實 fixture 回應（情境 I 看板）',
    steps: ['/ahead 按「開始定位」（情境 I，約 40.0K）', '按「播報」（播報中）'],
    run: async ({ page }) => {
      await ahead(page)
      const bc = page.locator('[data-region="broadcast"]')
      await bc.getByRole('button', { name: '播報' }).click()
      await expect(bc.getByRole('button', { name: '停止' })).toBeVisible()
      await expect(page.locator('[data-region="mile-strip"] .lb--me')).toHaveText('目前位置40.0K')
    },
    regions: S4_NO_OTHERS_BEYOND,
    texts: ['國 3 南向 約 40.0K（土城附近）', '位於此段內', '你正位於 39 到 41K 中和到土城的壅塞路段。', '停止', '40.0K'],
    absent: ['更前方'],
    deviations: ['D-8：播報「39 到 41K」（Prototype 39.2 到 41K）'],
  },
  {
    id: 'S4-13',
    file: 'S4-13-錯誤從未取得資料.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: 'status 首請求起持續 503（從未取得）',
    setupApi: (api) => api.neverSucceeds(503),
    steps: ['/ahead 按「開始定位」（情境 A）'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page).toHaveURL(/\/ahead\/result$/)
      await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    },
    regions: S4_ERROR,
    texts: ['資料時間 —', '目前無法取得路況資料', '重試'],
    absent: ['重新整理'],
  },

  // ───────────── S5 收藏對話框 ─────────────
  {
    id: 'S5-01',
    file: 'S5-01-收藏名稱對話框預設名稱.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S3-04（壅塞卡展開、取消施工封閉管制）', '按「收藏」'],
    run: async ({ page }) => {
      await s3Filtered(page)
      await favBtn(page).click()
      await expect(dialog(page).getByLabel('名稱')).toHaveValue('國 1 北向 頭份→新竹')
    },
    regions: S3,
    texts: ['收藏路段', '名稱', '取消', '儲存'],
  },
  {
    id: 'S5-02',
    file: 'S5-02-名稱清空儲存不可按.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S3-04（壅塞卡展開、取消施工封閉管制）', '按「收藏」', '清空名稱'],
    run: async ({ page }) => {
      await s3Filtered(page)
      await favBtn(page).click()
      await dialog(page).getByLabel('名稱').fill('')
      await expect(dialog(page).getByRole('button', { name: '儲存' })).toBeDisabled()
    },
    regions: S3,
    texts: ['收藏路段', '國 1 北向 頭份→新竹'],
  },
  {
    id: 'S5-03',
    file: 'S5-03-改名對話框.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S1-10（汐止→林口、常用路段 2 / 10）', '首頁常用路段點「改名：通勤」'],
    run: async ({ page }) => {
      await s1Second(page)
      await page.getByRole('button', { name: '改名：通勤' }).click()
      await expect(dialog(page).getByLabel('名稱')).toHaveValue('通勤')
    },
    regions: S1_IC,
    texts: ['修改名稱', '國 3 南向 木柵→安坑', '儲存'],
  },
  {
    id: 'S5-04',
    file: 'S5-04-刪除確認對話框.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S1-10（汐止→林口、常用路段 2 / 10）', '首頁常用路段點「刪除：通勤」'],
    run: async ({ page }) => {
      await s1Second(page)
      await page.getByRole('button', { name: '刪除：通勤' }).click()
      await expect(page.getByRole('alertdialog').getByRole('button', { name: '刪除' })).toHaveClass(/btn--danger/)
    },
    regions: S1_IC,
    texts: ['確定刪除「通勤」？', '取消', '刪除'],
  },
  {
    id: 'S5-05',
    file: 'S5-05-雙向收藏預設名稱.png',
    route: ROUTE_1B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 雙向頭份↔新竹結果頁', '按「收藏」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1B)
      await favBtn(page).click()
      await expect(dialog(page).getByLabel('名稱')).toHaveValue('國 1 雙向 頭份↔新竹')
    },
    regions: S3_BOTH,
    texts: ['收藏路段', '國 1 雙向 頭份↔新竹'],
  },
]
