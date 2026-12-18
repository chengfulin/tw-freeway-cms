/**
 * 截圖索引對照（003 T074；SC-003、research R-8、R-12）：v7 handoff「截圖索引」105 列，排除 S2-05（展示控制行為）、
 * S3-40、S4-25（375px，只作 AC-P26／AC-P28 操作對照，由 us1／us2／us3 驗）後的 **102 列**。
 * 0.2.0 的 v3 索引（56 列，T114）整檔改寫為 v7 檔名與重現步驟（compare.spec.ts:15 指向 v7 screens）。
 * 每列描述如何在實作版重現 Prototype 截圖的狀態：
 * - file：與 `.specify/context/freeway-cms-web/v7/prototype/screens/` 同檔名；
 * - route：起始路由；fixture：`window.__FIXTURE__`（定位／時鐘／語音／storage）；scenario：`X-Fixture-Scenario`（含 J、K）；
 * - data：`page.route`（ApiRoute）資料狀態說明，setupApi 於 page.goto 前套用；
 * - steps：到達該狀態的操作步驟（說明），run：實際操作，結束時畫面已穩定；
 * - regions：預期 `data-region` 文件順序（ui-contracts §3.1、§4.1；S1／S2／S5 沿用 001 §S1／§S2）；
 * - texts／absent：逐字文案斷言（ui-contracts §3～§5 與 handoff「狀態」欄）；
 * - deviations：已登記偏離（D-1～D-3、D-5、001 D-12／D-14），該列以實作值斷言。
 * 時鐘替身起點 08:45（台北）；fixture 資料時間 08:43（001 D-12：資料時間不前進，Prototype 截圖的時間差異不屬比對項）；
 * 交流道名稱與里程依 TDX（001 D-14）。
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

/** v7 截圖索引中不比對的列（handoff 105 列 → 102 列，ui-contracts §0）。 */
export const EXCLUDED_SCREENS = ['S2-05', 'S3-40', 'S4-25'] as const

const enc = encodeURIComponent
export const AUTO_MS = 60_000
const FIX_INTERVAL_MS = 6_000
export const ROUTE_1N = `/route?hw=1&from=${enc('頭份')}&to=${enc('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const ROUTE_1S = `/route?hw=1&from=${enc('新竹')}&to=${enc('頭份')}`
const ROUTE_XL = `/route?hw=1&from=${enc('汐止')}&to=${enc('林口')}`
const ROUTE_XL_B = `${ROUTE_XL}&both=1`
const ROUTE_XH = `/route?hw=1&from=${enc('汐止')}&to=${enc('新竹')}`
const ROUTE_2E = `/route?hw=2&from=${enc('機場端')}&to=${enc('大竹')}`
const ROUTE_2W = `/route?hw=2&from=${enc('大竹')}&to=${enc('機場端')}`
const ROUTE_2B = `/route?hw=2&from=${enc('機場端')}&to=${enc('鶯歌系統')}&both=1`
const ROUTE_3S = `/route?hw=3&from=${enc('木柵')}&to=${enc('土城')}`
const COMMUTE = `/route?hw=3&from=${enc('木柵')}&to=${enc('安坑')}`
const ROUTE_KM = '/route?hw=5&dir=S&a=30&b=15'
/** 國 1 北向 106–100K 壅塞（S3-03） */
const JAM_1N = '2c87c0f4f940'
/** 國 1 北向 96K 事故（S3-04） */
const ACC_1N = '35786f6da116'
/** 國 3 南向 32K 事故（S3-28 解除；情境 A 的 E9） */
const ACC_3S = '28e99cafcc9b'
const at = (hhmmss: string) => `2026-12-12T${hhmmss}+08:00`

/** 預設收藏 1 筆（通勤）、語音支援（Prototype 展示控制預設）。 */
const FAV1: FixtureConfig = { storage: { favorites: '1' } }
const still = (s: ScenarioId): GeoStep[] => [{ kind: 'along', scenario: s, dkm: 0, heading: true }]
const geo = (s: ScenarioId, extra: Partial<NonNullable<FixtureConfig['geolocation']>> = {}): FixtureConfig => ({
  ...FAV1,
  geolocation: { scenario: s, steps: still(s), ...extra },
})

// ── 區塊序列 ──
// 0.2.0 compare.spec.ts:38／screens.ts 的 v3 序列（mile-strip、events、main-heading）→ v7 ui-contracts §3.1、§4.1
const S1_IC = ['app-root', 'app-header', 'home-tabs', 'mode-switch', 'ic-form', 'favorites']
const S1_KM = ['app-root', 'app-header', 'home-tabs', 'mode-switch', 'km-form', 'favorites']
const S2 = ['app-root', 'app-header', 'home-tabs', 'locate-panel']

interface S3Opt {
  favHint?: boolean
  banners?: boolean
  none?: boolean
  /** 其他看板訊息（≥1 則時顯示；預設 true） */
  others?: boolean
}
/** S3：result-header（fav-hint）→ banners → result-grid〔result-left：category-tags → broadcast；result-right：direction-bar → none-selected → vertical-map → other-messages〕→ foot */
function s3(o: S3Opt = {}): string[] {
  return [
    'app-root',
    'result-header',
    ...(o.favHint ? ['fav-hint'] : []),
    ...(o.banners ? ['banners'] : []),
    'result-grid',
    'result-left',
    'category-tags',
    'broadcast',
    'result-right',
    'direction-bar',
    ...(o.none ? ['none-selected'] : []),
    'vertical-map',
    ...(o.others === false ? [] : ['other-messages']),
    'foot',
  ]
}
const S3 = s3()
const S3_LOADING = ['app-root', 'result-header', 'loading', 'foot']
const S3_ERROR = ['app-root', 'result-header', 'error', 'foot']

interface S4Opt {
  banners?: boolean
  none?: boolean
  beyond?: boolean
  others?: boolean
  passed?: boolean
}
/** S4：result-header → banners → result-grid〔result-left：category-tags → broadcast → ahead-distance；result-right：direction-bar → none-selected → vertical-map → ahead-beyond → other-messages → passed〕→ foot */
function s4(o: S4Opt = {}): string[] {
  return [
    'app-root',
    'result-header',
    ...(o.banners ? ['banners'] : []),
    'result-grid',
    'result-left',
    'category-tags',
    'broadcast',
    'ahead-distance',
    'result-right',
    'direction-bar',
    ...(o.none ? ['none-selected'] : []),
    'vertical-map',
    ...(o.beyond === false ? [] : ['ahead-beyond']),
    ...(o.others === false ? [] : ['other-messages']),
    ...(o.passed === false ? [] : ['passed']),
    'foot',
  ]
}
const S4 = s4()
const S4_ERROR = S3_ERROR

// ── 共用操作 ──
const hwSelect = (p: Page) => p.getByLabel('國道', { exact: true })
const icForm = (p: Page) => p.locator('[data-region="ic-form"]')
const kmForm = (p: Page) => p.locator('[data-region="km-form"]')
const kmA = (p: Page) => p.getByLabel('起點里程')
const kmB = (p: Page) => p.getByLabel('終點里程')
const tag = (p: Page, c: string) => p.getByRole('group', { name: '類別篩選' }).locator(`button.tag[data-cat="${c}"]`)
const favBtn = (p: Page) => p.locator('[data-region="result-header"]').getByRole('button', { name: /^(收藏|已收藏)$/ })
const dialog = (p: Page) => p.getByRole('dialog')
const bc = (p: Page) => p.locator('[data-region="broadcast"]')
const vmap = (p: Page) => p.locator('[data-region="vertical-map"]')
const vcards = (p: Page) => vmap(p).locator('article.ev')
const card = (p: Page, id: string) => vmap(p).locator(`article.ev[data-ev="${id}"]`)
const dirSub = (p: Page) => p.locator('[data-region="direction-bar"] .dcell .dtx')
const othersHead = (p: Page) => p.locator('[data-region="other-messages"] button.boards-h')
const distBtn = (p: Page, km: 1 | 3 | 5 | 10) =>
  p.locator('[data-region="ahead-distance"]').getByRole('group', { name: '前方距離' }).getByRole('button', { name: `${String(km)} 公里` })
const title = (p: Page) => p.getByRole('heading', { level: 2 })
const ALL_CATS = ['accident', 'obstacle', 'congestion', 'work', 'weather'] as const

async function home(page: Page, url = '/'): Promise<void> {
  await page.goto(url)
  await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeVisible()
  await expect(hwSelect(page).locator('option')).toHaveCount(5)
}

async function pickIc(page: Page, hw: string, from?: string, to?: string): Promise<void> {
  await hwSelect(page).selectOption({ label: hw })
  if (from) await page.getByLabel('起點交流道').selectOption({ label: from })
  if (to) await page.getByLabel('終點交流道').selectOption({ label: to })
}

async function result(page: Page, url?: string): Promise<void> {
  if (url) await page.goto(url)
  await expect(page.locator('[data-region="foot"]')).toBeVisible()
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

async function km5South(page: Page): Promise<void> {
  await home(page, '/?mode=km')
  await kmForm(page).getByLabel('國道', { exact: true }).selectOption({ label: '國道 5 號' })
  await kmForm(page).getByRole('group', { name: '方向' }).getByLabel('南向').check()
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

/**
 * 等這次自動更新完成（「更新中」消失）。重新定位的結果（標題）會在路況取數完成前就出現，而下一次 60 s 計時要等
 * 取數完成才重新起算；在此之前推進 FakeClock 不會觸發下一次更新（同 us2.spec updateSettled；Polish S4-10 偶發修正）。
 */
async function updateSettled(page: Page): Promise<void> {
  await expect(page.locator('[data-region="result-header"]').getByRole('progressbar', { name: '更新中' })).toHaveCount(0)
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

async function play(page: Page): Promise<void> {
  await bc(page).getByRole('button', { name: '播報' }).click()
  await expect(bc(page).getByRole('button', { name: '停止' })).toBeVisible()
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

/** S1-23：首頁查詢國 1 頭份→新竹、收藏「回新竹」、按「← 修改查詢」回首頁（常用路段 2 / 10）。 */
async function s1Saved(page: Page): Promise<void> {
  await home(page)
  await pickIc(page, '國道 1 號', '頭份', '新竹')
  await page.getByRole('button', { name: '查詢', exact: true }).click()
  await result(page)
  await saveFavorite(page, '回新竹')
  await page.getByRole('button', { name: '← 修改查詢' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('[data-region="favorites"] .fav-main b')).toHaveText(['通勤', '回新竹'])
  await settle(page)
}

/** S3-11：國 1 雙向頭份↔新竹、五類全取消。 */
async function s3NoneBoth(page: Page): Promise<void> {
  await result(page, ROUTE_1B)
  await deselect(page, ALL_CATS)
  await expect(page.getByRole('button', { name: '全選' })).toHaveCount(1)
}

/** S3-31～S3-34：資料時間 08:44、status 持續失敗，推進 k 次自動更新（n＝1＋k）。 */
async function failTimes(page: Page, api: ApiRoute, k: number): Promise<void> {
  await result(page, ROUTE_1N)
  await expect(page.locator('[data-region="result-header"] .dt')).toHaveText('資料時間 08:44（1 分鐘前）')
  api.failAlways(API.status, 503)
  for (let i = 1; i <= k; i++) {
    await advanceClock(page, AUTO_MS)
    await expect(page.locator('[data-region="result-header"] .dt')).toHaveText(`資料時間 08:44（${String(1 + i)} 分鐘前）`)
  }
}

/** 主範圍新增壅塞 N1（AC-P24；國 3 南向 32.3–33.6K）。 */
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

const S3_02_SUM = '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹內側車道有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份外側車道封閉。'
const S3_09_SUM =
  '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹內側車道有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。'
const XL_SUM_HEAD = '國 1 南向汐止到林口有事故、壅塞、障礙、施工封閉管制、天候。高架 30.5K 五股外側車道有事故。平面 23 到 27K 圓山到三重塞車。平面 35.2K 五股有障礙。'
const XL_BOTH_SUM = `國 1 北向林口到汐止目前沒有狀況。${XL_SUM_HEAD}`
const COMMUTE_EMPTY_SUM = '國 3 南向木柵到安坑，篩選的類別目前沒有狀況。'
const S4A_SUM = '前方 1 公里有事故。前方不到 1 公里，32K 安坑外側車道有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。'
const S4J_SUM = '前方 1 公里有壅塞。前方不到 1 公里，106 到 100K 頭份到新竹系統塞車。更前方，再 10 公里，96K 新竹內側車道有事故。'
const S3_HEAD = ['← 修改查詢', '國 1 北向 頭份→新竹', '重新整理', '資料僅為看板顯示文字，無訊息不代表一定順暢']
const S4_HEAD = ['← 結束前方路況', '前方距離', '1 公里', '3 公里', '5 公里', '10 公里', '重新整理']
const IDLE = '按下後才會要求定位權限，用於判定你所在的國道、里程與行進方向'
const D3 = 'D-3：E10 里程判讀 39–41K、更前方距離「前方 7.8 公里」、播報「39 到 41K」（Prototype 39.2–41K、8 公里）'
const D2 = 'D-2：已通過不列宣導訊息'
const D5 = 'D-5：國 1 平面／高架重疊範圍依 API elevatedRanges（11.7–69.3K）'
const D12 = '001 D-12：資料時間不前進（fixture 08:43）'

export const SCREENS: ScreenDef[] = [
  // ───────────── S1 首頁－路段查詢（23 張）─────────────
  {
    id: 'S1-01',
    file: 'S1-01-預設交流道子模式國道未選常用路段1筆.png',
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
    file: 'S1-02-已選國道起迄未選齊引導文字.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['選國道 1 號，起迄未選'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號')
      await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
      await expect(icForm(page).locator('.hint')).toHaveText('請選擇起點與終點交流道')
    },
    regions: S1_IC,
    texts: ['請選擇起點與終點交流道', '方向：—'],
    absent: ['請先選擇國道'],
  },
  {
    id: 'S1-03',
    file: 'S1-03-交流道已選頭份至新竹方向北向.png',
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
    id: 'S1-04',
    file: 'S1-04-勾選雙向方向雙向.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['選國道 1 號、起點頭份、終點新竹', '勾選「雙向」'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '頭份', '新竹')
      await page.getByLabel('雙向').check()
      await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeEnabled()
      await settle(page)
    },
    regions: S1_IC,
    texts: ['方向：雙向'],
    absent: ['方向：北向'],
  },
  {
    id: 'S1-05',
    file: 'S1-05-起迄相同不可查詢.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['選國道 1 號、起點新竹、終點新竹'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '新竹', '新竹')
      await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
    },
    regions: S1_IC,
    texts: ['起點與終點需選不同交流道', '方向：—'],
  },
  {
    id: 'S1-06',
    file: 'S1-06-國1汐止至林口方向南向.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['選國道 1 號、起點汐止、終點林口'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '汐止', '林口')
      await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeEnabled()
    },
    regions: S1_IC,
    texts: ['方向：南向'],
    absent: ['請選擇起點與終點交流道'],
  },
  {
    id: 'S1-07',
    file: 'S1-07-里程子模式國道未選請先選擇國道.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['切「里程」子模式'],
    run: async ({ page }) => {
      await home(page)
      await page.getByRole('group', { name: '查詢方式' }).getByRole('button', { name: '里程' }).click()
      await expect(kmForm(page)).toBeVisible()
      await expect(kmA(page)).toBeDisabled()
      await expect(kmForm(page).locator('.hint')).toHaveText('請先選擇國道')
      await settle(page)
    },
    regions: S1_KM,
    texts: ['請先選擇國道', '方向', '起點里程', '終點里程'],
  },
  {
    id: 'S1-08',
    file: 'S1-08-里程已選國5未選方向請選擇方向.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式', '選國道 5 號（方向未選）'],
    run: async ({ page }) => {
      await home(page, '/?mode=km')
      await kmForm(page).getByLabel('國道', { exact: true }).selectOption({ label: '國道 5 號' })
      await expect(kmForm(page).locator('.hint')).toHaveText('請選擇方向')
      await expect(kmForm(page).getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
    },
    regions: S1_KM,
    texts: ['請選擇方向', '北向', '南向'],
  },
  {
    id: 'S1-09',
    file: 'S1-09-里程只填起點請填入起點與終點里程.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點填 20'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).fill('20')
      await expect(kmForm(page).locator('.hint')).toHaveText('請填入起點與終點里程')
      await expect(kmForm(page).getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
      await settle(page)
    },
    regions: S1_KM,
    texts: ['請填入起點與終點里程'],
  },
  {
    id: 'S1-10',
    file: 'S1-10-里程起迄相同起迄里程需不同.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點 20、終點 20'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).fill('20')
      await kmB(page).fill('20')
      await expect(kmForm(page).locator('.hint')).toHaveText('起迄里程需不同')
      await settle(page)
    },
    regions: S1_KM,
    texts: ['起迄里程需不同'],
  },
  {
    id: 'S1-11',
    file: 'S1-11-里程輸入12.345截為12.3最近交流道坪林.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點逐字輸入 12.345'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).click()
      await kmA(page).pressSequentially('12.345')
      await expect(kmA(page)).toHaveValue('12.3')
      await settle(page)
    },
    regions: S1_KM,
    texts: ['最近交流道：坪林'],
  },
  {
    id: 'S1-12',
    file: 'S1-12-里程輸入60尚未離開欄位無紅框.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點輸入 60，不離開欄位'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).click()
      await kmA(page).pressSequentially('60')
      await expect(kmA(page)).toBeFocused()
      await expect(kmA(page)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(kmForm(page).getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
      await page.mouse.move(0, 0)
    },
    regions: S1_KM,
    texts: ['請填入起點與終點里程'],
    absent: ['超出國道 5 號里程範圍'],
  },
  {
    id: 'S1-13',
    file: 'S1-13-里程60離開欄位後紅框超出範圍0至54點2K.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點輸入 60 後第一次離開欄位'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).click()
      await kmA(page).pressSequentially('60')
      await kmA(page).blur()
      await expect(kmA(page)).toHaveAttribute('aria-invalid', 'true')
      await expect(kmForm(page).getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
      await settle(page)
    },
    regions: S1_KM,
    texts: ['超出國道 5 號里程範圍（0–54.2K）'],
  },
  {
    id: 'S1-14',
    file: 'S1-14-里程兩欄已填超出範圍請修正.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點 60（離開）、終點 30'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).click()
      await kmA(page).pressSequentially('60')
      await kmA(page).press('Tab')
      await kmB(page).pressSequentially('30')
      await kmB(page).blur()
      await expect(kmForm(page).locator('.hint')).toHaveText('里程超出範圍，請修正')
      await expect(kmForm(page).getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
      await settle(page)
    },
    regions: S1_KM,
    texts: ['里程超出範圍，請修正', '超出國道 5 號里程範圍（0–54.2K）', '最近交流道：頭城'],
  },
  {
    id: 'S1-15',
    file: 'S1-15-里程60與60超出範圍優先於起迄需不同.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點 60、終點 60，兩欄皆離開'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).click()
      await kmA(page).pressSequentially('60')
      await kmA(page).press('Tab')
      await kmB(page).pressSequentially('60')
      await kmB(page).blur()
      await expect(kmForm(page).locator('.num.bad')).toHaveCount(2)
      await settle(page)
    },
    regions: S1_KM,
    texts: ['里程超出範圍，請修正', '超出國道 5 號里程範圍（0–54.2K）'],
    absent: ['起迄里程需不同'],
  },
  {
    id: 'S1-16',
    file: 'S1-16-里程30與15可查詢.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點 30、終點 15'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).fill('30')
      await kmB(page).fill('15')
      await expect(kmForm(page).getByRole('button', { name: '查詢', exact: true })).toBeEnabled()
      await settle(page)
    },
    regions: S1_KM,
    texts: ['最近交流道：頭城', '最近交流道：坪林'],
    absent: ['請填入起點與終點里程', '起迄里程需不同'],
  },
  {
    id: 'S1-17',
    file: 'S1-17-常用路段無收藏查詢路段後可按收藏.png',
    route: '/',
    fixture: { storage: { favorites: '0' } },
    data: '真實 fixture 回應',
    steps: ['收藏預設組 0 筆，開啟首頁'],
    run: async ({ page }) => home(page),
    regions: S1_IC,
    texts: ['常用路段', '0 / 10', '查詢路段後可按收藏', '收藏存在本機瀏覽器'],
  },
  {
    id: 'S1-18',
    file: 'S1-18-常用路段10筆已滿.png',
    route: '/',
    fixture: { storage: { favorites: '10' } },
    data: '真實 fixture 回應',
    steps: ['收藏預設組 10 筆，開啟首頁'],
    run: async ({ page }) => {
      await home(page)
      await expect(page.locator('[data-region="favorites"] .fav-main')).toHaveCount(10)
    },
    regions: S1_IC,
    texts: ['常用路段', '10 / 10', '通勤'],
  },
  {
    id: 'S1-19',
    file: 'S1-19-判不出方向改用路段查詢帶入國道3.png',
    route: '/ahead',
    fixture: geo('A', { steps: [{ kind: 'along', dkm: 0 }] }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['前方路況「開始定位」（無方位角、位移 0，定位結果 H）', '推進 2×6 s 至選方向畫面', '按「改用路段查詢」'],
    run: async ({ page }) => {
      await pickDirection(page)
      await page.getByRole('button', { name: '改用路段查詢' }).click()
      await expect(page).toHaveURL(/\/$/)
      await expect(hwSelect(page)).toHaveValue('3')
      await expect(page.getByLabel('起點交流道')).toHaveValue('')
      await settle(page)
    },
    regions: S1_IC,
    texts: ['請選擇起點與終點交流道', '方向：—'],
  },
  {
    id: 'S1-20',
    file: 'S1-20-定位被拒改用路段查詢重設國道空雙向取消.png',
    route: '/',
    fixture: geo('A', { mode: 'denied', steps: undefined }),
    data: '真實 fixture 回應',
    steps: ['首頁選國 1 頭份→新竹並勾雙向', '切「前方路況」按「開始定位」（定位被拒，定位結果 E）', '按「改用路段查詢」'],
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
      await expect(hwSelect(page)).toHaveValue('')
      await settle(page)
    },
    regions: S1_IC,
    texts: ['請先選擇國道', '方向：—'],
  },
  {
    id: 'S1-21',
    file: 'S1-21-修改查詢還原國1汐止至林口.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁查詢國 1 汐止→林口', '結果頁按「← 修改查詢」'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '汐止', '林口')
      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
      await page.getByRole('button', { name: '← 修改查詢' }).click()
      await expect(page).toHaveURL(/\/$/)
      await expect(page.getByLabel('起點交流道')).toHaveValue('汐止')
      await expect(page.getByLabel('終點交流道')).toHaveValue('林口')
      await settle(page)
    },
    regions: S1_IC,
    texts: ['方向：南向'],
  },
  {
    id: 'S1-22',
    file: 'S1-22-修改查詢還原里程國5南向30與15.png',
    route: '/?mode=km',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向 30、15 查詢', '結果頁按「← 修改查詢」'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).fill('30')
      await kmB(page).fill('15')
      await kmForm(page).getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
      await page.getByRole('button', { name: '← 修改查詢' }).click()
      await expect(kmForm(page)).toBeVisible()
      await expect(kmA(page)).toHaveValue('30')
      await expect(kmB(page)).toHaveValue('15')
      await expect(kmForm(page).getByRole('group', { name: '方向' }).getByLabel('南向')).toBeChecked()
      await expect(kmForm(page).locator('.num.bad')).toHaveCount(0)
      await settle(page)
    },
    regions: S1_KM,
    texts: ['最近交流道：頭城', '最近交流道：坪林'],
  },
  {
    id: 'S1-23',
    file: 'S1-23-常用路段出現回新竹2筆.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁查詢國 1 頭份→新竹', '按「收藏」名稱「回新竹」儲存', '結果頁按「← 修改查詢」'],
    run: async ({ page }) => s1Saved(page),
    regions: S1_IC,
    texts: ['方向：北向', '2 / 10', '通勤', '回新竹', '國 1 北向 頭份→新竹'],
  },

  // ───────────── S2 首頁－前方路況（10 張；S2-05 展示控制行為不比對）─────────────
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
    file: 'S2-02-定位中正在取得位置.png',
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
    file: 'S2-03-定位中正在判定行進方向.png',
    route: '/ahead',
    fixture: geo('A', { steps: undefined }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['定位替身不帶方位角（預設腳本）', '按「開始定位」，第一次取位後停在方向判定（不推進時鐘）'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page.locator('[data-region="locate-panel"]')).toContainText('正在判定行進方向…')
    },
    regions: S2,
    texts: ['正在判定行進方向…'],
    absent: ['正在取得位置…'],
  },
  {
    id: 'S2-04',
    file: 'S2-04-定位被拒重新定位與改用路段查詢.png',
    route: '/ahead',
    fixture: geo('A', { mode: 'denied', steps: undefined }),
    data: '真實 fixture 回應',
    steps: ['定位替身拒絕', '按「開始定位」'],
    run: async ({ page }) => denied(page),
    regions: S2,
    texts: ['無法取得位置：你未允許定位權限', '請先於瀏覽器允許定位', '重新定位', '改用路段查詢'],
  },
  {
    id: 'S2-06',
    file: 'S2-06-瀏覽器不支援定位僅改用路段查詢.png',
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
    id: 'S2-07',
    file: 'S2-07-不在國道上.png',
    route: '/ahead',
    fixture: geo('A', { steps: [{ kind: 'offRoad' }] }),
    data: '真實 fixture 回應',
    steps: ['定位替身回國道外座標（定位結果 G）', '按「開始定位」'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page.locator('[data-region="locate-panel"]')).toContainText('目前不在支援的國道上')
    },
    regions: S2,
    texts: ['目前不在支援的國道上', '重新定位', '改用路段查詢'],
  },
  {
    id: 'S2-08',
    file: 'S2-08-無法判定方向選方向.png',
    route: '/ahead',
    fixture: geo('A', { steps: [{ kind: 'along', dkm: 0 }] }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['定位替身無方位角、位移 0（定位結果 H）', '按「開始定位」並推進 2×6 s'],
    run: async ({ page }) => pickDirection(page),
    regions: S2,
    texts: ['已定位在國 3 約 31.2K，但無法判定行進方向，請選擇：', '北向', '南向', '改用路段查詢'],
  },
  {
    id: 'S2-09',
    file: 'S2-09-定位帶方位角僅顯示正在取得位置.png',
    route: '/ahead',
    fixture: geo('A', { delayMs: 120_000 }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['定位替身帶方位角、延遲 120 s', '按「開始定位」'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page.locator('[data-region="locate-panel"]').getByRole('progressbar')).toBeVisible()
    },
    regions: S2,
    texts: ['正在取得位置…'],
    absent: ['正在判定行進方向…'],
  },
  {
    id: 'S2-10',
    file: 'S2-10-無法判定方向重新定位中.png',
    route: '/ahead',
    fixture: geo('A', { steps: [{ kind: 'along', dkm: 0 }] }),
    scenario: 'A',
    data: '真實 fixture 回應',
    steps: ['定位替身無方位角、位移 0（定位結果 H）', '按「開始定位」並推進 1×6 s（第一次判不出方向，自動再取）'],
    run: async ({ page }) => {
      await startLocate(page)
      await expect(page.locator('[data-region="locate-panel"]')).toContainText('正在判定行進方向…')
      await advanceClock(page, FIX_INTERVAL_MS)
      await expect.poll(() => page.evaluate(() => window.__fixtureControls?.geolocation.calls() ?? 0)).toBe(2)
    },
    regions: S2,
    // ui-contracts §5：S2 文案沿用 001（001 ui-contracts §S2 acquiring(direction)「正在判定行進方向…」）
    texts: ['正在判定行進方向…'],
    absent: ['無法判定行進方向，請選擇'],
  },
  {
    id: 'S2-11',
    file: 'S2-11-結束前方路況回到未定位.png',
    route: '/ahead',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '按「← 結束前方路況」'],
    run: async ({ page }) => {
      await ahead(page)
      await page.getByRole('button', { name: '← 結束前方路況' }).click()
      await expect(page).toHaveURL(/\/ahead$/)
      await expect(page.getByRole('button', { name: '開始定位' })).toBeVisible()
      await settle(page)
    },
    regions: S2,
    texts: [IDLE, '開始定位'],
  },

  // ───────────── S3 路段查詢結果頁（39 張；S3-40 為 375px 操作對照不比對）─────────────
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
      await expect(page.locator('[data-region="loading"][aria-busy="true"]')).toHaveAttribute('aria-label', '載入中')
    },
    regions: S3_LOADING,
    texts: ['← 修改查詢', '國 1 北向 頭份→新竹', '資料時間 —'],
    absent: ['重新整理'], // G-3：首次查詢載入中不顯示重新整理（001 D-10）
  },
  {
    id: 'S3-02',
    file: 'S3-02-頭份新竹北向結果預設事件卡收合.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應（資料時間 08:43）',
    steps: ['首頁選國 1 頭份→新竹按「查詢」'],
    run: async ({ page }) => {
      await home(page)
      await pickIc(page, '國道 1 號', '頭份', '新竹')
      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
      await expect(vcards(page).locator('.ev-cat')).toHaveText(['事故', '壅塞', '施工封閉管制'])
      await expect(vcards(page).locator('.ev-pos')).toHaveCount(0)
      await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'false')
    },
    regions: S3,
    texts: [
      ...S3_HEAD,
      '收藏',
      '資料時間 08:43（2 分鐘前）',
      '北向 ↑',
      '新竹',
      '95.6K',
      '頭份',
      '110.4K',
      '3 面看板',
      '其他看板訊息（2）',
      '播報',
      '有新狀況自動播報',
      '播報摘要',
      S3_02_SUM,
    ],
    absent: ['106–100K（頭份–新竹系統）'],
    deviations: [D12, '001 D-14：交流道里程依 TDX'],
  },
  {
    id: 'S3-03',
    file: 'S3-03-點壅塞色段展開高亮3面看板位置與原文.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '點示意壅塞色段'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await vmap(page).getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' }).click()
      await expect(card(page, JAM_1N).getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
      await expect(card(page, JAM_1N)).toHaveClass(/ev--flash/)
    },
    regions: S3,
    texts: ['106–100K（頭份–新竹系統）', '3 面看板', '國1北向106-100K壅塞 車速30以下', '國1北向104-100K壅塞', '北向103-100K 車多壅塞', '國 1 北向 108.5K'],
  },
  {
    id: 'S3-04',
    file: 'S3-04-展開事故卡看位置與原文.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '點事故卡展開鈕'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await card(page, ACC_1N).getByRole('button', { name: '展開原文' }).click()
      await expect(card(page, ACC_1N).getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
      await expect(card(page, ACC_1N).locator('.nb')).toHaveCount(0)
      await settle(page)
    },
    regions: S3,
    texts: ['96K（新竹）'],
  },
  {
    id: 'S3-05',
    file: 'S3-05-其他看板訊息展開.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '點開「其他看板訊息（2）」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await othersHead(page).click()
      await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
      await expect(page.locator('[data-region="other-messages"] li')).toHaveCount(2)
      await settle(page)
    },
    regions: S3,
    texts: ['其他看板訊息（2）', '國 1 北向 105.0K', '天雨路滑 減速慢行'],
  },
  {
    id: 'S3-06',
    file: 'S3-06-篩選取消施工封閉管制.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '取消「施工封閉管制」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await deselect(page, ['work'])
      await expect(tag(page, 'work')).toHaveAttribute('aria-pressed', 'false')
      await expect(tag(page, 'work').locator('.n')).toHaveText('1')
      await expect(vcards(page).locator('.ev-cat')).toHaveText(['事故', '壅塞'])
      await settle(page)
    },
    regions: S3,
    texts: ['國 1 北向頭份到新竹有事故、壅塞。96K 新竹內側車道有事故。106 到 100K 頭份到新竹系統塞車。'],
    absent: ['108 到 107K 頭份外側車道封閉。'],
  },
  {
    id: 'S3-07',
    file: 'S3-07-收藏後已收藏.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '按「收藏」名稱「回新竹」儲存'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await saveFavorite(page, '回新竹')
      await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
      await settle(page)
    },
    regions: S3,
    texts: ['已收藏', '已加入常用路段'],
  },
  {
    id: 'S3-08',
    file: 'S3-08-單向南向新竹至頭份左側車道.png',
    route: ROUTE_1S,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 新竹→頭份結果頁（南向）'],
    run: async ({ page }) => {
      await result(page, ROUTE_1S)
      await expect(vmap(page).locator('.vc.cr article.ev')).toHaveCount(0)
      await expect(vmap(page).locator('.vc.cl article.ev')).not.toHaveCount(0)
    },
    regions: s3({ others: false }), // 南向新竹→頭份範圍內無其他看板訊息
    texts: ['國 1 南向 新竹→頭份', '南向 ↓'],
  },
  {
    id: 'S3-09',
    file: 'S3-09-國1雙向頭份新竹左南右北兩側卡片.png',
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
      await expect(vmap(page).locator('.vc.cl article.ev')).toHaveCount(1)
      await expect(vmap(page).locator('.vc.cr article.ev')).toHaveCount(3)
    },
    regions: S3,
    texts: ['國 1 雙向 頭份↔新竹', '南向 ↓', '北向 ↑', '南向', '北向', S3_09_SUM],
  },
  {
    id: 'S3-10',
    file: 'S3-10-雙向只選事故南向篩選後無事件.png',
    route: ROUTE_1B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 雙向頭份↔新竹結果頁', '只留「事故」（取消其餘四類）'],
    run: async ({ page }) => {
      await result(page, ROUTE_1B)
      await deselect(page, ['obstacle', 'congestion', 'work', 'weather'])
      await expect(vcards(page).locator('.ev-cat')).toHaveText(['事故'])
      await settle(page)
    },
    regions: S3,
    texts: ['篩選的類別目前沒有狀況'],
    absent: ['未選擇任何類別'],
  },
  {
    id: 'S3-11',
    file: 'S3-11-雙向全部取消未選擇任何類別.png',
    route: ROUTE_1B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 雙向頭份↔新竹結果頁', '五類全取消'],
    run: async ({ page }) => {
      await s3NoneBoth(page)
      await expect(bc(page).getByRole('button', { name: '播報' })).toBeDisabled()
      await settle(page)
    },
    regions: s3({ none: true }),
    texts: ['未選擇任何類別', '全選', '國 1 北向頭份到新竹，篩選的類別目前沒有狀況。國 1 南向新竹到頭份，篩選的類別目前沒有狀況。'],
  },
  {
    id: 'S3-12',
    file: 'S3-12-雙向全選恢復.png',
    route: ROUTE_1B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S3-11', '按「全選」'],
    run: async ({ page }) => {
      await s3NoneBoth(page)
      await page.getByRole('button', { name: '全選' }).click()
      for (const c of ALL_CATS) await expect(tag(page, c)).toHaveAttribute('aria-pressed', 'true')
      await settle(page)
    },
    regions: S3,
    texts: [S3_09_SUM],
    absent: ['未選擇任何類別'],
  },
  {
    id: 'S3-13',
    file: 'S3-13-國1南向汐止林口平面高架分層.png',
    route: ROUTE_XL,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 汐止→林口結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_XL)
      await expect(vmap(page).locator('.ovl-l')).toHaveCount(1)
    },
    regions: S3,
    texts: ['國 1 南向 汐止→林口', '南向 ↓', '平面／高架重疊（11.7–69.3K）', '平面', '高架', XL_SUM_HEAD],
    deviations: [D5],
  },
  {
    id: 'S3-14',
    file: 'S3-14-汐止林口取消壅塞摺疊5個交流道.png',
    route: ROUTE_XL,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 汐止→林口結果頁', '取消「壅塞」'],
    run: async ({ page }) => {
      await result(page, ROUTE_XL)
      await deselect(page, ['congestion'])
      await expect(vmap(page).locator('button.fold')).toHaveCount(1)
      await settle(page)
    },
    regions: S3,
    texts: ['⋯ 5 個交流道（11.7–25.4K）'],
    deviations: [D5],
  },
  {
    id: 'S3-15',
    file: 'S3-15-國1雙向汐止林口北向無狀況.png',
    route: ROUTE_XL_B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 雙向汐止↔林口結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_XL_B)
      await expect(vmap(page).locator('.vc.cr article.ev')).toHaveCount(0)
    },
    regions: S3,
    texts: ['國 1 雙向 汐止↔林口', '南向 ↓', '北向 ↑', '此範圍目前沒有狀況', XL_BOTH_SUM],
    deviations: [D5],
  },
  {
    id: 'S3-16',
    file: 'S3-16-雙向汐止林口播報中.png',
    route: ROUTE_XL_B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 雙向汐止↔林口結果頁', '按「播報」'],
    run: async ({ page }) => {
      await result(page, ROUTE_XL_B)
      await play(page)
      await settle(page)
    },
    regions: S3,
    texts: ['停止', XL_BOTH_SUM],
    deviations: [D5],
  },
  {
    id: 'S3-17',
    file: 'S3-17-汐止新竹摺疊列6個交流道.png',
    route: ROUTE_XH,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 汐止→新竹結果頁'],
    run: async ({ page }) => result(page, ROUTE_XH),
    regions: S3,
    texts: ['⋯ 6 個交流道（49.3–91.2K）', '林口', '41.6K', '新竹', '95.6K'],
  },
  {
    id: 'S3-18',
    file: 'S3-18-汐止新竹摺疊列展開後.png',
    route: ROUTE_XH,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 汐止→新竹結果頁', '點摺疊列'],
    run: async ({ page }) => {
      await result(page, ROUTE_XH)
      await vmap(page).locator('button.fold').click()
      await expect(vmap(page).locator('button.fold')).toHaveCount(0)
      await settle(page)
    },
    regions: S3,
    texts: ['桃園', '49.3K', '機場系統', '中壢', '楊梅', '湖口', '竹北', '91.2K'],
    absent: ['個交流道（'],
  },
  {
    id: 'S3-19',
    file: 'S3-19-國2雙向機場端鶯歌系統上東下西.png',
    route: ROUTE_2B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 2 雙向機場端↔鶯歌系統結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_2B)
      await expect(vmap(page).locator('.ln-r .vseg')).toHaveAttribute('aria-label', '障礙 11K（南桃園）')
    },
    regions: s3({ others: false }), // 國 2 機場端↔鶯歌系統無其他看板訊息
    texts: ['國 2 雙向 機場端↔鶯歌系統', '西向 ↓', '東向 ↑', '此範圍目前沒有狀況', '鶯歌系統', '機場端'],
  },
  {
    id: 'S3-20',
    file: 'S3-20-路段無事件國2東向機場端至大竹.png',
    route: ROUTE_2E,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 2 機場端→大竹結果頁'],
    run: async ({ page }) => result(page, ROUTE_2E),
    regions: s3({ others: false }),
    texts: ['國 2 東向 機場端→大竹', '東向 ↑', '此範圍目前沒有狀況', '國 2 東向機場端到大竹目前沒有狀況。'],
  },
  {
    id: 'S3-21',
    file: 'S3-21-國2西向大竹至機場端左側車道無事件.png',
    route: ROUTE_2W,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 2 大竹→機場端結果頁'],
    run: async ({ page }) => result(page, ROUTE_2W),
    regions: s3({ others: false }),
    texts: ['國 2 西向 大竹→機場端', '西向 ↓', '此範圍目前沒有狀況', '國 2 西向大竹到機場端目前沒有狀況。'],
  },
  {
    id: 'S3-22',
    file: 'S3-22-常用路段通勤一鍵重查已收藏.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁常用路段點「通勤」'],
    run: async ({ page }) => {
      await home(page)
      await page.locator('[data-region="favorites"] .fav-main').filter({ hasText: '通勤' }).click()
      await result(page)
      await expect(favBtn(page)).toHaveAttribute('aria-disabled', 'true')
      await settle(page)
    },
    regions: s3({ others: false }),
    texts: ['國 3 南向 木柵→安坑', '已收藏', '國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店路肩有障礙。20 到 22K 木柵內側車道施工。'],
  },
  {
    id: 'S3-23',
    file: 'S3-23-通勤篩選後無事件.png',
    route: COMMUTE,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟通勤（國 3 木柵→安坑）結果頁', '取消障礙與施工封閉管制'],
    run: async ({ page }) => {
      await result(page, COMMUTE)
      await deselect(page, ['obstacle', 'work'])
      await expect(dirSub(page)).toHaveText('篩選的類別目前沒有狀況')
      await settle(page)
    },
    regions: s3({ others: false }),
    texts: ['篩選的類別目前沒有狀況', COMMUTE_EMPTY_SUM],
    absent: ['全選'],
  },
  {
    id: 'S3-24',
    file: 'S3-24-通勤篩選後無事件播報結論句.png',
    route: COMMUTE,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['延續 S3-23', '按「播報」'],
    run: async ({ page }) => {
      await result(page, COMMUTE)
      await deselect(page, ['obstacle', 'work'])
      await play(page)
      await settle(page)
    },
    regions: s3({ others: false }),
    texts: ['停止', COMMUTE_EMPTY_SUM],
  },
  {
    id: 'S3-25',
    file: 'S3-25-通勤全部取消未選擇任何類別播報不可按.png',
    route: COMMUTE,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟通勤結果頁', '五類全取消'],
    run: async ({ page }) => {
      await result(page, COMMUTE)
      await deselect(page, ALL_CATS)
      await expect(bc(page).getByRole('button', { name: '播報' })).toBeDisabled()
      await settle(page)
    },
    regions: s3({ none: true, others: false }),
    texts: ['未選擇任何類別', '全選'],
  },
  {
    id: 'S3-26',
    file: 'S3-26-里程查詢國5南向15至30K.png',
    route: ROUTE_KM,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['里程子模式國 5 南向', '起點 30、終點 15，查詢'],
    run: async ({ page }) => {
      await km5South(page)
      await kmA(page).fill('30')
      await kmB(page).fill('15')
      await kmForm(page).getByRole('button', { name: '查詢', exact: true }).click()
      await result(page)
      // D-1：E14＋E15 合併為一張兩段壅塞卡（002 R-03／R-07）→ 卡片 3 張、壅塞 1
      await expect(vcards(page)).toHaveCount(3)
      await expect(tag(page, 'congestion').locator('.n')).toHaveText('1')
    },
    regions: S3,
    texts: ['國 5 南向 15–30K', '15K', '（近坪林）', '30K', '（近頭城）', '其他看板訊息（1）', '15 到 17.5、26 到 29.5K 坪林到頭城塞車'],
    deviations: ['D-1：E14＋E15 合併為一張兩段壅塞卡（Prototype 卡片 4 張、壅塞 2）'],
  },
  {
    id: 'S3-27',
    file: 'S3-27-自動更新新增壅塞N1插入中段.png',
    route: ROUTE_3S,
    fixture: FAV1,
    data: '載入後 status 回應加入 N1 壅塞（國 3 南向 32.3–33.6K）',
    steps: ['開啟國 3 木柵→土城結果頁', '加入 N1', '推進 60 s 自動更新'],
    run: async ({ page, api }) => {
      await result(page, ROUTE_3S)
      api.addEvent(N1)
      await advanceClock(page, AUTO_MS)
      await expect(card(page, N1.id)).toHaveClass(/ev--fresh/)
      await expect(tag(page, 'congestion').locator('.n')).toHaveText('2')
    },
    regions: S3,
    texts: ['國 3 南向 木柵→土城', '車速 20 以下', '資料時間 08:43（3 分鐘前）'],
    deviations: [D12],
  },
  {
    id: 'S3-28',
    file: 'S3-28-自動更新事故解除.png',
    route: ROUTE_3S,
    fixture: FAV1,
    data: '載入後 status 回應移除國 3 南向 32K 事故',
    steps: ['開啟國 3 木柵→土城結果頁', '移除事故', '推進 60 s 自動更新'],
    run: async ({ page, api }) => {
      await result(page, ROUTE_3S)
      api.removeEvents(ACC_3S)
      await advanceClock(page, AUTO_MS)
      await expect(card(page, ACC_3S)).toHaveCount(0)
      await expect(tag(page, 'accident').locator('.n')).toHaveText('0')
    },
    regions: S3,
    texts: ['國 3 南向 木柵→土城', '資料時間 08:43（3 分鐘前）'],
    deviations: [D12],
  },
  {
    id: 'S3-29',
    file: 'S3-29-資料可能過舊.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:33（12 分鐘前）',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:33:00') })),
    steps: ['開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await expect(page.locator('[data-region="result-header"] .dt')).toHaveClass(/dt--warn/)
    },
    regions: s3({ banners: true }),
    texts: ['資料可能過舊', '資料時間 08:33（12 分鐘前）'],
    absent: ['更新失敗'],
  },
  {
    id: 'S3-30',
    file: 'S3-30-資料過舊播報摘要加這是12分鐘前的資料.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:33（12 分鐘前）',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:33:00') })),
    steps: ['開啟國 1 頭份→新竹結果頁', '按「播報」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await play(page)
      await settle(page)
    },
    regions: s3({ banners: true }),
    texts: ['停止', `${S3_02_SUM}這是 12 分鐘前的資料。`],
  },
  {
    id: 'S3-31',
    file: 'S3-31-更新失敗2分鐘.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:44；載入後 status 持續 503',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') })),
    steps: ['開啟國 1 頭份→新竹結果頁（1 分鐘前）', 'status 持續失敗，推進 60 s'],
    run: async ({ page, api }) => {
      await failTimes(page, api, 1)
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 2 分鐘前的資料'])
    },
    regions: s3({ banners: true }),
    texts: ['更新失敗，顯示 2 分鐘前的資料', '資料時間 08:44（2 分鐘前）'],
    absent: ['資料可能過舊'],
  },
  {
    id: 'S3-32',
    file: 'S3-32-更新失敗n10尚無資料可能過舊.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:44；載入後 status 持續 503',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') })),
    steps: ['延續 S3-31', '再推進 8×60 s（n＝10）'],
    run: async ({ page, api }) => {
      await failTimes(page, api, 9)
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 10 分鐘前的資料'])
    },
    regions: s3({ banners: true }),
    texts: ['更新失敗，顯示 10 分鐘前的資料', '資料時間 08:44（10 分鐘前）'],
    absent: ['資料可能過舊'],
  },
  {
    id: 'S3-33',
    file: 'S3-33-更新失敗n11加入資料可能過舊.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:44；載入後 status 持續 503',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') })),
    steps: ['延續 S3-32', '再推進 60 s（第 9 次嘗試後 n＝11）'],
    run: async ({ page, api }) => {
      await failTimes(page, api, 10)
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 11 分鐘前的資料', '資料可能過舊'])
      await expect(page.locator('[data-region="result-header"] .dt')).toHaveClass(/dt--warn/)
    },
    regions: s3({ banners: true }),
    texts: ['更新失敗，顯示 11 分鐘前的資料', '資料可能過舊', '這是 11 分鐘前的資料。'],
  },
  {
    id: 'S3-34',
    file: 'S3-34-切回正常視為更新成功橫幅移除.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: 'status 資料時間改 08:44、持續 503；恢復後資料時間改 08:55（資料時間刷新）',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') })),
    steps: ['延續 S3-33', '恢復 status（資料時間 08:55）', '推進 60 s 自動更新'],
    run: async ({ page, api }) => {
      await failTimes(page, api, 10)
      api.recover()
      api.clearRewrites()
      api.rewriteStatus((r) => ({ ...r, dataTime: at('08:55:00') }))
      await advanceClock(page, AUTO_MS)
      await expect(page.locator('[data-region="result-header"] .dt')).toHaveText('資料時間 08:55（1 分鐘前）')
      await expect(page.locator('[data-region="banners"]')).toHaveCount(0)
    },
    regions: S3,
    texts: ['資料時間 08:55（1 分鐘前）'],
    absent: ['更新失敗', '資料可能過舊'],
  },
  {
    id: 'S3-35',
    file: 'S3-35-更新失敗且過舊.png',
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
    regions: s3({ banners: true }),
    texts: ['更新失敗，顯示 12 分鐘前的資料', '資料可能過舊', '資料時間 08:34（12 分鐘前）', '這是 12 分鐘前的資料。'],
  },
  {
    id: 'S3-36',
    file: 'S3-36-錯誤從未取得資料收藏仍可按.png',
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
    id: 'S3-37',
    file: 'S3-37-播報中按鈕變停止摘要文字.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '按「播報」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await play(page)
      await settle(page)
    },
    regions: S3,
    texts: ['停止', S3_02_SUM],
  },
  {
    id: 'S3-38',
    file: 'S3-38-不支援語音合成僅留摘要文字.png',
    route: ROUTE_1N,
    fixture: { ...FAV1, speech: { supported: false } },
    data: '真實 fixture 回應',
    steps: ['語音替身不支援', '開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await expect(bc(page).getByRole('button')).toHaveCount(0)
    },
    regions: S3,
    texts: ['播報摘要', S3_02_SUM],
    absent: ['有新狀況自動播報'],
  },
  {
    id: 'S3-39',
    file: 'S3-39-收藏已滿不可按.png',
    route: ROUTE_1N,
    fixture: { storage: { favorites: '10' } },
    data: '真實 fixture 回應',
    steps: ['收藏預設組 10 筆', '開啟國 1 頭份→新竹結果頁'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await expect(favBtn(page)).toBeDisabled()
    },
    regions: s3({ favHint: true }),
    texts: ['常用路段已達 10 筆上限，請先刪除', '收藏'],
  },

  // ───────────── S4 前方路況結果頁（24 張；S4-25 為 375px 操作對照不比對）─────────────
  {
    id: 'S4-01',
    file: 'S4-01-情境A前方1公里有事故.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['/ahead 按「開始定位」（情境 A、帶方位角）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(vmap(page).locator('.ln-l .vcar')).toHaveCount(1)
      await expect(vcards(page).locator('.ev-pos')).toHaveCount(0)
    },
    regions: S4,
    texts: [
      ...S4_HEAD,
      '國 3 南向 約 31.2K（安坑附近）',
      '南向 ↓',
      '前方 1 公里內',
      '目前位置',
      '約 31.2K',
      '約 32.2K',
      '前方 0.8 公里',
      '2 面看板',
      '更前方',
      '前方 7.8 公里',
      '39–41K（中和–土城）',
      '其他看板訊息（1）',
      '已通過',
      S4A_SUM,
    ],
    absent: ['收藏', '32K（安坑）'],
    deviations: [D3, D2],
  },
  {
    id: 'S4-02',
    file: 'S4-02-情境A點色段展開事故卡位置與原文.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '點事故色點'],
    run: async ({ page }) => {
      await ahead(page)
      await vmap(page).locator(`.vseg[data-id="${ACC_3S}"]`).first().click()
      await expect(card(page, ACC_3S).getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
      await expect(card(page, ACC_3S)).toHaveClass(/ev--flash/)
    },
    regions: S4,
    texts: ['32K（安坑）', '國3南向32K事故 外側車道封閉'],
    deviations: [D3],
  },
  {
    id: 'S4-03',
    file: 'S4-03-情境A播報中.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '按「播報」'],
    run: async ({ page }) => {
      await ahead(page)
      await play(page)
      await settle(page)
    },
    regions: S4,
    texts: ['停止', S4A_SUM],
    deviations: [D3],
  },
  {
    id: 'S4-04',
    file: 'S4-04-情境A切3公里播報停止.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '按「播報」後切「3 公里」'],
    run: async ({ page }) => {
      await ahead(page)
      await play(page)
      await distBtn(page, 3).click()
      await expect(bc(page).getByRole('button', { name: '播報' })).toBeVisible()
      await expect(dirSub(page)).toHaveText('前方 3 公里內')
      await settle(page)
    },
    regions: S4,
    texts: ['前方 3 公里內', '前方 3 公里', '約 34.2K', '前方 3 公里有事故。前方不到 1 公里，32K 安坑外側車道有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。'],
    absent: ['停止'],
    deviations: [D3],
  },
  {
    id: 'S4-05',
    file: 'S4-05-情境A切10公里主區含壅塞更前方隱藏.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '切「10 公里」'],
    run: async ({ page }) => {
      await ahead(page)
      await distBtn(page, 10).click()
      await expect(dirSub(page)).toHaveText('前方 10 公里內')
      await expect(vcards(page).locator('.ev-cat')).toHaveText(['事故', '壅塞'])
      await settle(page)
    },
    regions: s4({ beyond: false }),
    texts: ['前方 10 公里內', '中和', '35.8K', '約 41.2K'],
    absent: ['更前方'],
    deviations: [D3],
  },
  {
    id: 'S4-06',
    file: 'S4-06-情境A更新失敗位置前進0點2公里.png',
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
      await expect(title(page)).toContainText('約 31.4K')
      await expect(page.locator('[data-region="banners"]').getByRole('alert')).toHaveText(['更新失敗，顯示 3 分鐘前的資料'])
    },
    regions: s4({ banners: true }),
    texts: ['國 3 南向 約 31.4K（安坑附近）', '更新失敗，顯示 3 分鐘前的資料', '前方 0.6 公里'],
    deviations: [D12],
  },
  {
    id: 'S4-07',
    file: 'S4-07-情境A自動播報新增壅塞新狀況.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '情境 A 載入後 status 回應加入 N1 壅塞（32.3–33.6K）',
    steps: ['情境 A 進入前方結果', '勾「有新狀況自動播報」', '加入 N1、定位前進 0.2 公里（31.4K）、推進 60 s'],
    run: async ({ page, api }) => {
      await ahead(page)
      await bc(page).getByRole('checkbox', { name: '有新狀況自動播報' }).check()
      api.addEvent(N1)
      await setGeoSteps(page, [{ kind: 'along', dkm: 0.2 }])
      await advanceClock(page, AUTO_MS)
      await expect(title(page)).toContainText('約 31.4K')
      await expect(card(page, N1.id)).toHaveClass(/ev--fresh/)
      await expect(bc(page).getByRole('button', { name: '停止' })).toBeVisible()
    },
    regions: S4,
    texts: ['國 3 南向 約 31.4K（安坑附近）', '新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。', '停止'],
  },
  {
    id: 'S4-08',
    file: 'S4-08-情境B前方無狀況更前方壅塞.png',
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
      await expect(dirSub(page)).toHaveText('前方 1 公里內沒有狀況')
    },
    regions: S4,
    texts: ['前方 1 公里內沒有狀況', '更前方', '前方 7.8 公里', '已通過', '前方 1 公里內沒有狀況。更前方，再 8 公里，39 到 41K 中和到土城塞車。'],
    deviations: ['D-2：已通過 1 則（宣導「注意車距」不列；Prototype 2 則）', D3],
  },
  {
    id: 'S4-09',
    file: 'S4-09-情境A位於此段內含端點32K.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '定位前進 0.8 公里、推進 60 s（32.0K）'],
    run: async ({ page }) => {
      await ahead(page)
      await setGeoSteps(page, [{ kind: 'along', dkm: 0.8 }])
      await advanceClock(page, AUTO_MS)
      await expect(title(page)).toHaveText('國 3 南向 約 32.0K（安坑附近）')
      await expect(vcards(page).locator('.dist')).toHaveText(['位於此段內'])
    },
    regions: S4,
    texts: ['國 3 南向 約 32.0K（安坑附近）', '約 32.0K', '位於此段內', '你正位於 32K 安坑外側車道的事故路段。'],
  },
  {
    id: 'S4-10',
    file: 'S4-10-情境A越過32K移出主範圍改列已通過.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: '真實 fixture 回應（情境 A 看板）',
    steps: ['情境 A 進入前方結果', '定位前進 0.8 公里、推進 60 s（32.0K）', '再前進到 1.0 公里、推進 60 s（32.2K）'],
    run: async ({ page }) => {
      await ahead(page)
      await setGeoSteps(page, [{ kind: 'along', dkm: 0.8 }])
      await advanceClock(page, AUTO_MS)
      await expect(title(page)).toContainText('約 32.0K')
      await setGeoSteps(page, [{ kind: 'along', dkm: 1.0 }])
      await updateSettled(page)
      await advanceClock(page, AUTO_MS)
      await expect(title(page)).toContainText('約 32.2K')
      await expect(dirSub(page)).toHaveText('前方 1 公里內沒有狀況')
      await expect(vcards(page)).toHaveCount(0)
    },
    regions: s4({ others: false }), // 32.0K 中和出口看板已在後方
    texts: ['國 3 南向 約 32.2K（安坑附近）', '前方 1 公里內沒有狀況', '已通過', '前方32K事故 請減速', '國3南向32K事故 外側車道封閉'],
  },
  {
    id: 'S4-11',
    file: 'S4-11-情境C20公里內無事件.png',
    route: '/ahead/result',
    fixture: geo('C'),
    scenario: 'C',
    data: '真實 fixture 回應（情境 C 看板）',
    steps: ['/ahead 按「開始定位」（情境 C）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(dirSub(page)).toHaveText('前方 1 公里內沒有狀況')
    },
    regions: s4({ beyond: false, others: false, passed: false }),
    texts: ['國 3 南向 約 43.0K', '前方 1 公里內沒有狀況', '前方 1 公里內沒有狀況。'],
    absent: ['更前方'],
  },
  {
    id: 'S4-12',
    file: 'S4-12-情境D平面高架重疊更前方施工.png',
    route: '/ahead/result',
    fixture: geo('D'),
    scenario: 'D',
    data: '真實 fixture 回應（情境 D 看板）',
    steps: ['/ahead 按「開始定位」（情境 D）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(page.locator('[data-region="ahead-beyond"] .ev-cat')).toHaveText('施工封閉管制')
    },
    regions: s4({ others: false }),
    texts: [
      '國 1 南向 約 34.5K（五股附近）',
      '此處平面與高架重疊，兩層事件都會列出',
      '平面／高架重疊',
      '平面',
      '高架',
      '前方 1 公里有障礙。前方不到 1 公里，平面 35.2K 五股有障礙。更前方，再 4 公里，高架 38 到 40K 林口內側車道封閉。',
    ],
    deviations: [D5],
  },
  {
    id: 'S4-13',
    file: 'S4-13-情境D篩選後更前方改列天候.png',
    route: '/ahead/result',
    fixture: geo('D'),
    scenario: 'D',
    data: '真實 fixture 回應（情境 D 看板）',
    steps: ['情境 D 前方結果', '取消「施工封閉管制」'],
    run: async ({ page }) => {
      await ahead(page)
      await deselect(page, ['work'])
      await expect(page.locator('[data-region="ahead-beyond"] .ev-cat')).toHaveText('天候')
      await settle(page)
    },
    regions: s4({ others: false }),
    texts: ['更前方', '天候', '前方 4.5 公里'],
    deviations: [D5],
  },
  {
    id: 'S4-14',
    file: 'S4-14-情境D篩選後無事件.png',
    route: '/ahead/result',
    fixture: geo('D'),
    scenario: 'D',
    data: '真實 fixture 回應（情境 D 看板）',
    steps: ['情境 D 前方結果', '取消「施工封閉管制」再取消「障礙」'],
    run: async ({ page }) => {
      await ahead(page)
      await deselect(page, ['work', 'obstacle'])
      await expect(dirSub(page)).toHaveText('前方 1 公里內，篩選的類別目前沒有狀況')
      await settle(page)
    },
    regions: s4({ others: false }),
    texts: ['前方 1 公里內，篩選的類別目前沒有狀況', '更前方'],
    deviations: [D5],
  },
  {
    id: 'S4-15',
    file: 'S4-15-情境D切10公里其他看板林口出口車多.png',
    route: '/ahead/result',
    fixture: geo('D'),
    scenario: 'D',
    data: '真實 fixture 回應（情境 D 看板）',
    steps: ['情境 D 前方結果', '切「10 公里」'],
    run: async ({ page }) => {
      await ahead(page)
      await distBtn(page, 10).click()
      await expect(dirSub(page)).toHaveText('前方 10 公里內')
      await settle(page)
    },
    regions: s4({ beyond: false }), // 10 公里主區已含 E7、E8，20 公里內無更前方
    texts: ['前方 10 公里內', '林口', '41.6K', '林口出口 車多'],
    deviations: [D5],
  },
  {
    id: 'S4-16',
    file: 'S4-16-情境I位於此段內.png',
    route: '/ahead/result',
    fixture: geo('I'),
    scenario: 'I',
    data: '真實 fixture 回應（情境 I 看板）',
    steps: ['/ahead 按「開始定位」（情境 I，約 40.0K）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(vcards(page).locator('.dist')).toHaveText(['位於此段內'])
    },
    regions: s4({ beyond: false, others: false }),
    texts: ['國 3 南向 約 40.0K（土城附近）', '位於此段內', '約 40.0K'],
    absent: ['更前方'],
    deviations: [D3],
  },
  {
    id: 'S4-17',
    file: 'S4-17-情境I播報你正位於.png',
    route: '/ahead/result',
    fixture: geo('I'),
    scenario: 'I',
    data: '真實 fixture 回應（情境 I 看板）',
    steps: ['情境 I 前方結果', '按「播報」'],
    run: async ({ page }) => {
      await ahead(page)
      await play(page)
      await settle(page)
    },
    regions: s4({ beyond: false, others: false }),
    texts: ['停止', '前方 1 公里有壅塞。你正位於 39 到 41K 中和到土城的壅塞路段。'],
    deviations: ['D-3：播報「39 到 41K」（Prototype 39.2 到 41K）'],
  },
  {
    id: 'S4-18',
    file: 'S4-18-情境J國1北向前方往上.png',
    route: '/ahead/result',
    fixture: geo('J'),
    scenario: 'J',
    data: '真實 fixture 回應（情境 J 看板）',
    steps: ['/ahead 按「開始定位」（情境 J，國 1 北向約 106.4K）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(vmap(page).locator('.ln-r .vcar')).toHaveCount(1)
      await expect(page.locator('[data-region="passed"] li')).toHaveCount(2)
    },
    regions: s4({ others: false }), // 1 公里內無其他看板訊息（3 公里起 1 則，S4-19）
    texts: ['國 1 北向 約 106.4K（頭份附近）', '北向 ↑', '前方 1 公里內', '約 105.4K', '約 106.4K', '前方 0.4 公里', '更前方', '前方 10.4 公里', '96K（新竹）', '已通過', S4J_SUM],
    deviations: ['D-2：已通過 2 則（宣導不列）'],
  },
  {
    id: 'S4-19',
    file: 'S4-19-情境J切3公里其他看板訊息展開.png',
    route: '/ahead/result',
    fixture: geo('J'),
    scenario: 'J',
    data: '真實 fixture 回應（情境 J 看板）',
    steps: ['情境 J 前方結果', '切「3 公里」', '點開「其他看板訊息（1）」'],
    run: async ({ page }) => {
      await ahead(page)
      await distBtn(page, 3).click()
      await expect(othersHead(page)).toHaveText('其他看板訊息（1）')
      await othersHead(page).click()
      await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
      await settle(page)
    },
    regions: S4,
    texts: ['前方 3 公里內', '其他看板訊息（1）', '國 1 北向 105.0K', '天雨路滑 減速慢行'],
  },
  {
    id: 'S4-20',
    file: 'S4-20-情境J切10公里新竹系統節點.png',
    route: '/ahead/result',
    fixture: geo('J'),
    scenario: 'J',
    data: '真實 fixture 回應（情境 J 看板）',
    steps: ['延續 S4-19（其他看板訊息展開）', '切「10 公里」'],
    run: async ({ page }) => {
      await ahead(page)
      await distBtn(page, 3).click()
      await othersHead(page).click()
      await distBtn(page, 10).click()
      await expect(othersHead(page)).toHaveText('其他看板訊息（2）')
      await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
      await settle(page)
    },
    regions: S4, // E2 事故 10.4 公里仍列更前方
    texts: ['前方 10 公里內', '新竹系統', '99.6K', '其他看板訊息（2）', '新竹出口車多 請提早變換車道'],
  },
  {
    id: 'S4-21',
    file: 'S4-21-情境K國2東向前方往上.png',
    route: '/ahead/result',
    fixture: geo('K'),
    scenario: 'K',
    data: '真實 fixture 回應（情境 K 看板）',
    steps: ['/ahead 按「開始定位」（情境 K，國 2 東向約 9.2K）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(vmap(page).locator('.ln-r .vcar')).toHaveCount(1)
      await expect(vcards(page)).toHaveCount(0)
    },
    regions: s4({ others: false }),
    texts: ['國 2 東向 約 9.2K（機場系統附近）', '東向 ↑', '前方 1 公里內沒有狀況', '約 10.2K', '更前方', '障礙', '前方 1.8 公里'],
  },
  {
    id: 'S4-22',
    file: 'S4-22-情境K切3公里主區障礙色點.png',
    route: '/ahead/result',
    fixture: geo('K'),
    scenario: 'K',
    data: '真實 fixture 回應（情境 K 看板）',
    steps: ['情境 K 前方結果', '切「3 公里」'],
    run: async ({ page }) => {
      await ahead(page)
      await distBtn(page, 3).click()
      await expect(vmap(page).locator('.ln-r .vseg.dot')).toHaveAttribute('aria-label', '障礙 11K（南桃園）')
      await settle(page)
    },
    regions: s4({ beyond: false, others: false }),
    texts: ['前方 3 公里內', '南桃園', '11.6K', '前方 1.8 公里'],
    absent: ['更前方'],
  },
  {
    id: 'S4-23',
    file: 'S4-23-錯誤從未取得資料.png',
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
  {
    id: 'S4-24',
    file: 'S4-24-資料可能過舊.png',
    route: '/ahead/result',
    fixture: geo('A'),
    scenario: 'A',
    data: 'status 資料時間改 08:33（12 分鐘前）',
    setupApi: (api) => api.rewriteStatus((r) => ({ ...r, dataTime: at('08:33:00') })),
    steps: ['/ahead 按「開始定位」（情境 A）'],
    run: async ({ page }) => {
      await ahead(page)
      await expect(page.locator('[data-region="result-header"] .dt')).toHaveClass(/dt--warn/)
    },
    regions: s4({ banners: true }),
    texts: ['資料可能過舊', '資料時間 08:33（12 分鐘前）'],
    absent: ['更新失敗'],
  },

  // ───────────── S5 收藏對話框（6 張）─────────────
  {
    id: 'S5-01',
    file: 'S5-01-收藏名稱對話框預設名稱.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '按「收藏」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await favBtn(page).click()
      await expect(dialog(page).getByLabel('名稱')).toHaveValue('國 1 北向 頭份→新竹')
      await expect(dialog(page).getByLabel('名稱')).toBeFocused()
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
    steps: ['開啟國 1 頭份→新竹結果頁', '按「收藏」', '清空名稱'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await favBtn(page).click()
      await dialog(page).getByLabel('名稱').fill('')
      await expect(dialog(page).getByRole('button', { name: '儲存' })).toBeDisabled()
    },
    regions: S3,
    texts: ['收藏路段', '國 1 北向 頭份→新竹'],
  },
  {
    id: 'S5-03',
    file: 'S5-03-名稱全空白視同清空儲存不可按.png',
    route: ROUTE_1N,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 頭份→新竹結果頁', '按「收藏」', '名稱改為全空白'],
    run: async ({ page }) => {
      await result(page, ROUTE_1N)
      await favBtn(page).click()
      await dialog(page).getByLabel('名稱').fill('   ')
      await expect(dialog(page).getByRole('button', { name: '儲存' })).toBeDisabled()
    },
    regions: S3,
    texts: ['收藏路段', '名稱', '儲存'],
  },
  {
    id: 'S5-04',
    file: 'S5-04-改名對話框預填目前名稱.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁常用路段點「改名：通勤」'],
    run: async ({ page }) => {
      await home(page)
      await page.getByRole('button', { name: '改名：通勤' }).click()
      await expect(dialog(page).getByLabel('名稱')).toHaveValue('通勤')
    },
    regions: S1_IC,
    texts: ['修改名稱', '國 3 南向 木柵→安坑', '儲存'],
  },
  {
    id: 'S5-05',
    file: 'S5-05-刪除確認對話框初始焦點取消.png',
    route: '/',
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['首頁常用路段點「刪除：通勤」'],
    run: async ({ page }) => {
      await home(page)
      await page.getByRole('button', { name: '刪除：通勤' }).click()
      const confirm = page.getByRole('alertdialog')
      await expect(confirm.getByRole('button', { name: '刪除' })).toHaveClass(/btn--danger/)
      await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
    },
    regions: S1_IC,
    texts: ['確定刪除「通勤」？', '取消', '刪除'],
  },
  {
    id: 'S5-06',
    file: 'S5-06-雙向收藏預設名稱.png',
    route: ROUTE_1B,
    fixture: FAV1,
    data: '真實 fixture 回應',
    steps: ['開啟國 1 雙向頭份↔新竹結果頁', '按「收藏」'],
    run: async ({ page }) => {
      await result(page, ROUTE_1B)
      await favBtn(page).click()
      await expect(dialog(page).getByLabel('名稱')).toHaveValue('國 1 雙向 頭份↔新竹')
    },
    regions: S3,
    texts: ['收藏路段', '國 1 雙向 頭份↔新竹'],
  },
]
