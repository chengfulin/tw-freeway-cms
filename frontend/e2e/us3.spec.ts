/**
 * US3 檢視路況查詢結果（0.2.0 T084；003 T036 改寫、T037／T047／T049／T051／T085 新增、T040 主資料取不到）。
 * 0.2.0 既有：AC-09、AC-10、AC-11、AC-12、AC-P19、AC-P20、AC-P22、AC-S6；S3-22 事件解除卡片移除；新事件底色 --ds-dur-new 後淡出（FR-017）；
 * 錯誤狀態頁首無「重新整理」只有「重試」（FR-014）；點色段捲動並展開、高亮對應卡（FR-039）；展開狀態跨更新保留（FR-040）；資料時間逐分遞增（FR-011）。
 * 003 編號對照（spec US3）：0.2.0 AC-09/AC-10 → v7 AC-10、AC-13；0.2.0 AC-11 → v7 AC-14＋AC-P14；0.2.0 AC-12 → v7 AC-15；
 * 0.2.0 FR-014 → v7 AC-P15。
 * 003 改寫（E2E 改寫守則、research R-8）：橫向示意 `.lb`／`.seg`／`[data-region="events"]`／雙向兩區 `.zone` 改為縱向示意
 * （ui-contracts §3）；改寫處以「0.2.0 us3.spec.ts:<行號>」註解標原行號，斷言數不減。
 * 資料狀態以 ApiRoute（page.route）製造、時間以 FakeClock（起點 08:45 台北）推進；fixture 資料時間 08:43。
 */
import type { Locator, Page } from '@playwright/test'
import { advanceClock, expect, setFixture, setGeoSteps, test, useScenario, type GeoStep } from './helpers/fixture'
import { API, ApiRoute } from './helpers/apiRoute'
import { at } from './helpers/time'
import type { ApiEvent, BoardMessage } from '../src/domain/types'

const AUTO_MS = 60_000
const enc = encodeURIComponent
const ROUTE_1N = `/route?hw=1&from=${encodeURIComponent('頭份')}&to=${encodeURIComponent('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const JAM_ID = '2c87c0f4f940'
const WORK_ID = 'd42342cca21b'
/** 國 1 南向 汐止→新竹（S3-17：林口～新竹之間摺疊 6 個交流道） */
const ROUTE_1S_FOLD = `/route?hw=1&from=${enc('汐止')}&to=${enc('新竹')}`
/** 國 1 南向 汐止→林口（S3-13：平面／高架分層） */
const ROUTE_1S_LK = `/route?hw=1&from=${enc('汐止')}&to=${enc('林口')}`
/** 國 2 雙向 機場端↔鶯歌系統（S3-19） */
const ROUTE_2B = `/route?hw=2&from=${enc('機場端')}&to=${enc('鶯歌系統')}&both=1`
/** 國 3 南向 木柵→土城（S3-27、S3-28） */
const ROUTE_3S = `/route?hw=3&from=${enc('木柵')}&to=${enc('土城')}`
/** 國 3 南向 32K 事故（S3-28 解除） */
const ACC_3S = '28e99cafcc9b'
/** 國 5 南向 15–17.5K、26–29.5K 壅塞合併卡（S3-26，D-1） */
const JAM_5S = '9f3d65d991cc'
/** 國 1 南向 23–27K 壅塞（汐止→新竹） */
const JAM_1S = 'c7957638783d'

const header = (page: Page) => page.locator('[data-region="result-header"]')
const banners = (page: Page) => page.locator('[data-region="banners"]')
// 0.2.0 us3.spec.ts:20-21 → v7 事件卡在縱向示意內（`[data-region="events"]` 已移除，ui-contracts §3.3）
const cards = (page: Page) => page.locator('[data-region="vertical-map"] article.ev')
const card = (page: Page, id: string) => page.locator(`[data-region="vertical-map"] article.ev[data-ev="${id}"]`)
const dataTime = (page: Page) => header(page).locator('.dt')
const summary = (page: Page) => page.locator('[data-region="broadcast"] p.bc-sum')
const title = (page: Page) => page.getByRole('heading', { level: 2 })
const vmap = (page: Page) => page.locator('[data-region="vertical-map"]')
const dirBar = (page: Page) => page.locator('[data-region="direction-bar"]')
const leftCards = (page: Page) => vmap(page).locator('.vc.cl article.ev')
const rightCards = (page: Page) => vmap(page).locator('.vc.cr article.ev')
const nodeLabels = (page: Page) => vmap(page).locator('.nlab')
const folds = (page: Page) => vmap(page).locator('button.fold')
const seg = (page: Page, id: string) => vmap(page).locator(`.vseg[data-id="${id}"]`)
const others = (page: Page) => page.locator('[data-region="other-messages"]')
const othersHead = (page: Page) => others(page).locator('button.boards-h')
const tag = (page: Page, name: string) => page.locator('[data-region="category-tags"] button', { hasText: name })
const distGroup = (page: Page) => page.locator('[data-region="ahead-distance"]').getByRole('group', { name: '前方距離' })

function statusRequests(api: ApiRoute): number {
  return api.requests.filter((p) => p.endsWith('/status')).length
}

async function openRoute(page: Page, url = ROUTE_1N): Promise<void> {
  await page.goto(url)
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

async function locateAhead(page: Page): Promise<void> {
  await setFixture(page, { geolocation: { scenario: 'A', steps: [{ kind: 'along', scenario: 'A', dkm: 0, heading: true }] } })
  await useScenario(page, 'A')
  await page.goto('/ahead')
  await page.getByRole('button', { name: '開始定位' }).click()
  await expect(page).toHaveURL(/\/ahead\/result$/)
}

async function expectSummaryEnds(page: Page, tail: string): Promise<void> {
  await expect.poll(async () => (await summary(page).textContent()) ?? '').toMatch(new RegExp(`${tail}$`))
}

/** 兩次 requestAnimationFrame（捲動、錨點補償完成） */
async function frames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

/** 文件寬度不超過視窗寬（無橫向捲動，FR-027、FR-028、SC-005） */
async function noHorizontalScroll(page: Page): Promise<void> {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
  expect(sw).toBeLessThanOrEqual(iw)
}

/** 依序展開示意內全部事件卡 */
async function expandAllCards(page: Page): Promise<void> {
  const buttons = vmap(page).locator('article.ev .ev-x')
  const n = await buttons.count()
  for (let i = 0; i < n; i++) {
    await buttons.nth(i).click()
    await expect(buttons.nth(i)).toHaveAttribute('aria-expanded', 'true')
  }
}

/** 元素頂端（viewport 座標）依序 */
async function tops(loc: Locator): Promise<number[]> {
  return loc.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))
}

/** 元素完整在視窗內 */
async function fullyInView(loc: Locator): Promise<boolean> {
  return loc.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top >= 0 && r.bottom <= window.innerHeight
  })
}

function boxesOverlap(a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

// 0.2.0 us3.spec.ts:53-54 → v7 橫向標籤 `.lb` 改為傳入任意元素集合（縱向示意節點標籤＋卡片）
async function labelOverlaps(els: Locator): Promise<string[]> {
  const boxes = await els.evaluateAll((list) =>
    list.map((e) => {
      const r = e.getBoundingClientRect()
      return { text: (e.textContent ?? '').trim().slice(0, 12), x: r.x, y: r.y, width: r.width, height: r.height }
    }),
  )
  const out: string[] = []
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      if (a && b && boxesOverlap(a, b)) out.push(`${a.text} × ${b.text}`)
    }
  return out
}

/** S3-27 N1：國 3 南向 32.3–33.6K 壅塞（插在 安坑–中和 中段） */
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

/** 國 2 西向 10K 障礙（e2e 自造：fixture 國 2 西向無事件，用來驗雙向左欄「西向」方向標籤） */
const W2: ApiEvent = {
  id: 'e2e-w2-obstacle',
  category: 'obstacle',
  highway: '2',
  direction: 'W',
  level: null,
  kmFrom: 10,
  kmTo: 10,
  nearFrom: '南桃園',
  nearTo: null,
  segments: [{ kmFrom: 10, kmTo: 10, nearFrom: '南桃園', nearTo: null }],
  summary: '故障車佔用路肩，請小心駕駛並減速慢行通過',
  sources: [{ boardId: 'CMS-E2E-W2', boardDirection: 'W', boardLevel: null, boardKm: 12.5, text: '國2西向10K 故障車佔用路肩' }],
}

test.describe('route result (S3)', () => {
  test.beforeEach(async ({ page }) => {
    await setFixture(page, {})
  })

  // 003 v7 AC-10、AC-13（S3-02、S3-03）；0.2.0 AC-09 AC-10 FR-039
  test('AC-10 AC-13 FR-021 click jam segment: right lane, 新竹 top, expand 3 boards, highlight (S3-02, S3-03)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 })
    await openRoute(page)
    // 0.2.0 us3.spec.ts:78 → v7 縱向示意；北向單向畫在右側車道（FR-014、FR-015）
    const strip = vmap(page)
    const s = strip.getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' })
    await expect(s).toHaveClass(/cat-jam/)
    await expect(strip.locator('.ln-r').getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' })).toHaveCount(1)
    await expect(strip.locator('.ln-l .vseg')).toHaveCount(0)
    // v7 AC-10：新竹在上、頭份在下
    await expect(nodeLabels(page)).toHaveText(['新竹95.6K', '新竹系統99.6K', '頭份110.4K'])
    const nodeTops = await tops(nodeLabels(page))
    expect(nodeTops).toEqual([...nodeTops].sort((a, b) => a - b))
    const jam = card(page, JAM_ID)
    // v7 AC-10：卡片插在色段旁——與色段同一區間列、在右卡片欄
    await expect(strip.locator('.vr.vi', { has: page.locator(`article.ev[data-ev="${JAM_ID}"]`) })
      .locator('.ln-r')
      .getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' })).toHaveCount(1)
    await expect(rightCards(page).and(jam)).toHaveCount(1)
    // 0.2.0 us3.spec.ts:82 → v7 收合時不顯示位置（FR-002），展開後才顯示（逐字比對移到展開後，見下）
    await expect(jam.locator('.ev-pos')).toHaveCount(0)
    await expect(jam.getByRole('button', { name: '展開原文' })).toHaveAttribute('aria-expanded', 'false')
    await expect(jam.locator('ul.src')).toBeHidden()
    await s.click()
    await expect(jam).toHaveClass(/ev--flash/)
    await expect(jam).toBeInViewport()
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
    // 0.2.0 us3.spec.ts:82（續）→ v7 展開後顯示里程與交流道
    await expect(jam.locator('.ev-pos')).toHaveText('106–100K（頭份–新竹系統）')
    await expect(jam).toContainText('3 面看板')
    await expect(jam.locator('ul.src li')).toHaveText([
      '國 1 北向 108.5K國1北向106-100K壅塞 車速30以下',
      '國 1 北向 106.8K國1北向104-100K壅塞',
      '國 1 北向 104.9K北向103-100K 車多壅塞',
    ])
    await expect(jam.locator('ul.src .bpos').first()).toHaveText('國 1 北向 108.5K')
    // 色段光暈（.hl）
    await expect(s).toHaveClass(/\bhl\b/)
    // 高亮只是短暫外框，之後移除；其他卡不受影響
    await expect(jam).not.toHaveClass(/ev--flash/, { timeout: 5_000 })
    await expect(cards(page).filter({ hasNot: page.locator('ul.src:not([hidden])') })).toHaveCount(2)
  })

  test('FR-040 expanded card stays open across auto update; collapse toggles back', async ({ page }) => {
    await openRoute(page)
    const jam = card(page, JAM_ID)
    await jam.getByRole('button', { name: '展開原文' }).click()
    await expect(jam.getByRole('button', { name: '收合原文' })).toBeVisible()
    await advanceClock(page, AUTO_MS)
    await expect(dataTime(page)).toHaveText('資料時間 08:43（3 分鐘前）')
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
    await expect(jam.locator('ul.src li')).toHaveCount(3)
    await jam.getByRole('button', { name: '收合原文' }).click()
    await expect(jam.getByRole('button', { name: '展開原文' })).toHaveAttribute('aria-expanded', 'false')
  })

  test('S3-22 resolved event is removed after auto update (no history)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page)
    await expect(cards(page)).toHaveCount(3)
    await card(page, WORK_ID).getByRole('button', { name: '展開原文' }).click()
    api.removeEvents(WORK_ID)
    await advanceClock(page, AUTO_MS)
    await expect(cards(page)).toHaveCount(2)
    await expect(card(page, WORK_ID)).toHaveCount(0)
    // 0.2.0 us3.spec.ts:123 → v7 縱向示意色段（`.vseg`）剩 2 個，解除事件的色段移除
    await expect(vmap(page).locator('.vseg')).toHaveCount(2)
    // 0.2.0 us3.spec.ts:124 → v7 banners 區無橫幅時不輸出（ui-contracts §3.1），改斷言無任何橫幅
    await expect(banners(page).getByRole('alert')).toHaveCount(0)
    // 再出現時視為新事件、預設收合
    api.clearRewrites()
    await advanceClock(page, AUTO_MS)
    await expect(card(page, WORK_ID)).toHaveCount(1)
    await expect(card(page, WORK_ID).getByRole('button', { name: '展開原文' })).toHaveAttribute('aria-expanded', 'false')
    await expect(card(page, WORK_ID)).toHaveClass(/ev--fresh/)
  })

  test('FR-017 new event card gets --ds-dur-new background then fades', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page)
    const added: ApiEvent = {
      id: 'e2e-new-obstacle',
      category: 'obstacle',
      highway: '1',
      direction: 'N',
      level: null,
      kmFrom: 103,
      kmTo: 103,
      nearFrom: '新竹系統',
      nearTo: null,
      segments: [{ kmFrom: 103, kmTo: 103, nearFrom: '新竹系統', nearTo: null }],
      summary: '散落物',
      sources: [{ boardId: 'CMS-E2E', boardDirection: 'N', boardLevel: null, boardKm: 104.9, text: '國1北向103K 散落物' }],
    }
    api.addEvent(added)
    await advanceClock(page, AUTO_MS)
    const fresh = card(page, added.id)
    await expect(fresh).toHaveClass(/ev--fresh/)
    await expect(cards(page).and(page.locator('.ev--fresh'))).toHaveCount(1)
    const anim = await fresh.evaluate((el) => {
      const cs = getComputedStyle(el)
      const token = getComputedStyle(document.documentElement).getPropertyValue('--ds-dur-new').trim()
      return { duration: cs.animationDuration, token, running: el.getAnimations().length }
    })
    expect(anim.token).toBe('1.6s')
    expect(anim.duration).toBe(anim.token)
    // 淡出：動畫結束後底色回到一般卡片
    const plain = await card(page, JAM_ID).evaluate((el) => getComputedStyle(el).backgroundColor)
    await expect
      .poll(() => fresh.evaluate((el) => (el.getAnimations().length === 0 ? getComputedStyle(el).backgroundColor : 'animating')), {
        timeout: 5_000,
      })
      .toBe(plain)
  })

  // 003 v7 AC-14（S3-29）、AC-P14（S3-30）；0.2.0 AC-11
  test('AC-14 AC-P14 data older than 10 minutes: 資料可能過舊, warning color, no fail banner (S3-29, S3-30)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:33:00') }))
    await openRoute(page)
    await expect(dataTime(page)).toHaveText('資料時間 08:33（12 分鐘前）')
    await expect(dataTime(page)).toHaveClass(/dt--warn/)
    await expect(banners(page).getByRole('alert')).toHaveText(['資料可能過舊'])
    await expectSummaryEnds(page, '這是 12 分鐘前的資料。')
  })

  // 003 v7 AC-15（S3-31）；0.2.0 AC-12
  test('AC-15 auto update fails 2 minutes after data: fail banner only, data time unchanged (S3-31)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') }))
    await openRoute(page)
    await expect(dataTime(page)).toHaveText('資料時間 08:44（1 分鐘前）')
    // 0.2.0 us3.spec.ts:186 → v7 banners 區無橫幅時不輸出（ui-contracts §3.1），改斷言無任何橫幅
    await expect(banners(page).getByRole('alert')).toHaveCount(0)
    api.failNext(API.status, 503)
    await advanceClock(page, AUTO_MS)
    await expect(banners(page).getByRole('alert')).toHaveText(['更新失敗，顯示 2 分鐘前的資料'])
    await expect(dataTime(page)).toHaveText('資料時間 08:44（2 分鐘前）')
    await expect(dataTime(page)).not.toHaveClass(/dt--warn/)
    await expect(cards(page)).toHaveCount(3)
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeVisible()
  })

  test('FR-011 data age minutes advance each minute without a fetch', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:43:30') }))
    await openRoute(page)
    await expect(dataTime(page)).toHaveText('資料時間 08:43（1 分鐘前）')
    const before = statusRequests(api)
    await advanceClock(page, 30_000)
    await expect(dataTime(page)).toHaveText('資料時間 08:43（2 分鐘前）')
    expect(statusRequests(api)).toBe(before)
  })

  test('AC-P22 9 failures each minute: n=10 not stale, n=11 stale; recovery clears (S3-32, S3-33, S3-34)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page)
    await expect(dataTime(page)).toHaveText('資料時間 08:43（2 分鐘前）')
    api.failAlways(API.status, 503)
    for (let k = 1; k <= 9; k++) {
      await advanceClock(page, AUTO_MS)
      const n = 2 + k
      await expect(dataTime(page)).toHaveText(`資料時間 08:43（${String(n)} 分鐘前）`)
      if (k < 9) {
        await expect(banners(page).getByRole('alert')).toHaveText([`更新失敗，顯示 ${String(n)} 分鐘前的資料`])
        await expect(dataTime(page)).not.toHaveClass(/dt--warn/)
      }
    }
    // 第 9 次 n＝11：加入「資料可能過舊」（fail 在上）、警示色、摘要末句
    await expect(banners(page).getByRole('alert')).toHaveText(['更新失敗，顯示 11 分鐘前的資料', '資料可能過舊'])
    await expect(banners(page).locator('.banner--fail')).toHaveCount(1)
    await expect(dataTime(page)).toHaveClass(/dt--warn/)
    await expectSummaryEnds(page, '這是 11 分鐘前的資料。')
    expect(statusRequests(api)).toBe(10)
    // 恢復：新資料時間 08:54（現在 08:54 推進到 08:55）
    api.recover()
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:54:00') }))
    await advanceClock(page, AUTO_MS)
    await expect(dataTime(page)).toHaveText('資料時間 08:54（1 分鐘前）')
    // 0.2.0 us3.spec.ts:232 → v7 banners 區無橫幅時不輸出（ui-contracts §3.1），改斷言無任何橫幅
    await expect(banners(page).getByRole('alert')).toHaveCount(0)
    await expect(dataTime(page)).not.toHaveClass(/dt--warn/)
  })

  // 003 v7 AC-P15（S3-36）；0.2.0 FR-014（S3-17）
  test('AC-P15 never fetched: 資料時間 —, error with 重試 only, no 重新整理, foot and 收藏 usable; retry loads (S3-36)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.neverSucceeds(503)
    await page.goto(ROUTE_1N)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    await expect(dataTime(page)).toHaveText('資料時間 —')
    await expect(header(page).getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(page.locator('[data-region="result-grid"]')).toHaveCount(0)
    // 0.2.0 us3.spec.ts:245 → v7 banners 區無橫幅時不輸出（ui-contracts §3.1），改斷言無任何橫幅
    await expect(banners(page).getByRole('alert')).toHaveCount(0)
    // v7 AC-P15：底部註記仍在、「收藏」可按
    await expect(page.locator('[data-region="foot"]')).toHaveText('資料僅為看板顯示文字，無訊息不代表一定順暢')
    // 007 CR-01-3：錯誤從未取得資料狀態仍可見資料來源
    await expect(page.getByText('資料來源：交通部運輸資料流通服務平臺（TDX）', { exact: true })).toBeVisible()
    await expect(header(page).getByRole('button', { name: '收藏' })).toBeEnabled()
    // 不自動更新
    const before = statusRequests(api)
    await advanceClock(page, AUTO_MS * 3)
    expect(statusRequests(api)).toBe(before)
    api.recover()
    await page.getByRole('button', { name: '重試' }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(dataTime(page)).toHaveText(/^資料時間 08:43（\d+ 分鐘前）$/)
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeVisible()
  })

  test('AC-S6 429: first load → error (重試 only); auto update with data → update failed banner', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.failNext(API.status, 429)
    await page.goto(ROUTE_1N)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    await expect(header(page).getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await page.getByRole('button', { name: '重試' }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    api.failNext(API.status, 429)
    await advanceClock(page, AUTO_MS)
    await expect(banners(page).getByRole('alert')).toHaveText(['更新失敗，顯示 3 分鐘前的資料'])
    await expect(cards(page)).toHaveCount(3)
  })

  // 0.2.0 us3.spec.ts:271-286 → v7 雙向為一張共用示意（左南右北，FR-003）；「區內標籤不重疊」改為示意節點標籤與兩側卡片不重疊；
  // 「色段只高亮所屬區」改為「點南向（左車道）色段只高亮左欄卡」
  test('390px both directions: labels and cards do not overlap; segment select stays on its side', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openRoute(page, ROUTE_1B)
    // 0.2.0 us3.spec.ts:274-275 → v7 一張示意、方向小標列兩格
    await expect(vmap(page)).toHaveCount(1)
    await expect(dirBar(page).locator('.dcell')).toHaveCount(2)
    // 0.2.0 us3.spec.ts:276-280 → v7 左、右卡片欄各自：第一張卡可見；節點標籤與該欄卡片互不重疊
    for (const col of [leftCards(page), rightCards(page)]) {
      await expect(col.first()).toBeVisible()
      expect(await labelOverlaps(nodeLabels(page).or(col))).toEqual([])
    }
    // 0.2.0 us3.spec.ts:281-285 → v7 點南向（左車道）色段：只有左欄卡高亮且入鏡
    await vmap(page).locator('.ln-l .vseg').first().click()
    await expect(leftCards(page).and(page.locator('.ev--flash'))).toHaveCount(1)
    await expect(leftCards(page).and(page.locator('.ev--flash'))).toBeInViewport()
    await expect(rightCards(page).and(page.locator('.ev--flash'))).toHaveCount(0)
  })

  // Polish（US3 審查 S3）：雙向同 id（direction null）事件兩側各一張卡、各一段色段；點任一色段兩張卡皆展開並 flash、
  // 兩側色段皆 .hl；捲動只對「第一張未完整在視窗內」的卡，全部已入鏡則不捲（data-model「US3 實作決策」，FR-021）
  test('FR-021 both directions same-id event: one click flashes both cards and highlights both segments', async ({ page }) => {
    const api = await ApiRoute.install(page)
    const both: ApiEvent = {
      id: 'e2e-both-dir-work',
      category: 'work',
      highway: '1',
      direction: null,
      level: null,
      kmFrom: 101,
      kmTo: 102,
      nearFrom: '新竹系統',
      nearTo: null,
      segments: [{ kmFrom: 101, kmTo: 102, nearFrom: '新竹系統', nearTo: null }],
      summary: '雙向道路施工',
      sources: [{ boardId: 'CMS-E2E-BOTH', boardDirection: 'N', boardLevel: null, boardKm: 104.9, text: '國1雙向101-102K 道路施工' }],
    }
    api.addEvent(both)
    await openRoute(page, ROUTE_1B)
    const pair = card(page, both.id)
    const segs = seg(page, both.id)
    await expect(pair).toHaveCount(2)
    await expect(leftCards(page).and(pair)).toHaveCount(1)
    await expect(rightCards(page).and(pair)).toHaveCount(1)
    await expect(vmap(page).locator(`.ln-l .vseg[data-id="${both.id}"]`)).toHaveCount(1)
    await expect(vmap(page).locator(`.ln-r .vseg[data-id="${both.id}"]`)).toHaveCount(1)
    // 1) 兩張卡皆已入鏡：點左側色段不捲動
    await segs.first().scrollIntoViewIfNeeded()
    await frames(page)
    expect(await fullyInView(pair.first())).toBe(true)
    expect(await fullyInView(pair.last())).toBe(true)
    const y0 = await page.evaluate(() => window.scrollY)
    await segs.first().click()
    for (const i of [0, 1]) {
      await expect(pair.nth(i)).toHaveClass(/ev--flash/)
      await expect(pair.nth(i).locator('.ev-x')).toHaveAttribute('aria-expanded', 'true')
      await expect(segs.nth(i)).toHaveClass(/\bhl\b/)
    }
    await frames(page)
    expect(await page.evaluate(() => window.scrollY)).toBe(y0)
    // 2) 展開其餘卡片後，左卡（文件順序第一張）仍完整入鏡、右卡超出視窗下緣：點左側色段只捲向右卡（第一張未完整入鏡者），
    //    兩張仍皆 flash、兩段皆 .hl
    await expect(pair.first()).not.toHaveClass(/ev--flash/, { timeout: 5_000 })
    // 兩張同 id 卡已展開，不再點以免收合
    const closed = vmap(page).locator('article.ev .ev-x[aria-expanded="false"]')
    // 以初始收合數為上限（每次點擊必須讓收合數減 1，否則以斷言失敗而非逾時）
    for (let left = await closed.count(); left > 0; left--) {
      await closed.first().click()
      await expect(closed).toHaveCount(left - 1)
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await frames(page)
    await expect(segs.first()).toBeInViewport()
    expect(await fullyInView(pair.first())).toBe(true)
    expect(await fullyInView(pair.last())).toBe(false)
    const y1 = await page.evaluate(() => window.scrollY)
    await segs.first().click()
    for (const i of [0, 1]) {
      await expect(pair.nth(i)).toHaveClass(/ev--flash/)
      await expect(segs.nth(i)).toHaveClass(/\bhl\b/)
    }
    await expect.poll(() => fullyInView(pair.last())).toBe(true)
    expect(await page.evaluate(() => window.scrollY)).not.toBe(y1)
  })
})

test.describe('ahead result (S4)', () => {
  test('AC-P19 relocate while data keeps failing: n 2→3→4, position advances, recovery clears (S4-04)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') }))
    await locateAhead(page)
    await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
    await expect(dataTime(page)).toHaveText('資料時間 08:44（1 分鐘前）')
    api.failAlways(API.status, 503)
    const steps: [number, string][] = [
      [0.2, '31.4K'],
      [0.4, '31.6K'],
      [0.6, '31.8K'],
    ]
    let n = 2
    for (const [dkm, km] of steps) {
      await setGeoSteps(page, [{ kind: 'along', dkm } as GeoStep])
      await advanceClock(page, AUTO_MS)
      await expect(title(page)).toContainText(`約 ${km}`)
      await expect(banners(page).getByRole('alert')).toHaveText([`更新失敗，顯示 ${String(n)} 分鐘前的資料`])
      await expect(dataTime(page)).toHaveText(`資料時間 08:44（${String(n)} 分鐘前）`)
      await expect(dataTime(page)).not.toHaveClass(/dt--warn/)
      n++
    }
    api.recover()
    api.clearRewrites()
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:48:00') }))
    await advanceClock(page, AUTO_MS)
    await expect(dataTime(page)).toHaveText('資料時間 08:48（1 分鐘前）')
    // 0.2.0 us3.spec.ts:317 → v7 banners 區無橫幅時不輸出（ui-contracts §3.1），改斷言無任何橫幅
    await expect(banners(page).getByRole('alert')).toHaveCount(0)
  })

  test('AC-P20 never fetched: 資料時間 —, error and 重試, no 重新整理 (S4-13)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.neverSucceeds(503)
    await locateAhead(page)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    await expect(dataTime(page)).toHaveText('資料時間 —')
    await expect(header(page).getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(page.locator('[data-region="result-grid"]')).toHaveCount(0)
    api.recover()
    await page.getByRole('button', { name: '重試' }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeVisible()
  })

  // 0.2.0 us3.spec.ts:335-343 → v7 目前位置為縱向示意節點（`.nlab`「目前位置／約 31.2K」，G-5）；整數公里仍保留一位小數
  test('current-position node keeps one decimal at whole km: 目前位置 約 32.0K (S4-06, G-5)', async ({ page }) => {
    await locateAhead(page)
    // 0.2.0 us3.spec.ts:337 → v7 縱向示意
    const strip = vmap(page)
    // 0.2.0 us3.spec.ts:338 → v7 南向前方往下，目前位置是第一個節點
    await expect(strip.locator('.nlab').first()).toHaveText('目前位置約 31.2K')
    await setGeoSteps(page, [{ kind: 'along', dkm: 0.8 } as GeoStep])
    await advanceClock(page, AUTO_MS)
    await expect(title(page)).toContainText('約 32.0K')
    // 0.2.0 us3.spec.ts:342 → v7 同上
    await expect(strip.locator('.nlab').first()).toHaveText('目前位置約 32.0K')
  })

  // 0.2.0 us3.spec.ts:345-359 → v7 前方距離切換移到左欄（FR-027）、主區小標改為方向小標列（FR-012）、車輛標記在縱向示意（FR-010）
  test('header DOM order = visual order; car marker on map; expanded kept across distance switch', async ({ page }) => {
    await locateAhead(page)
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    // 0.2.0 us3.spec.ts:348 → v7 頁首只剩返回與重新整理；距離切換在 result-left（逐字、順序同原斷言）
    await expect(header(page).getByRole('button')).toHaveText(['← 結束前方路況', '重新整理'])
    await expect(distGroup(page).getByRole('button')).toHaveText(['1 公里', '3 公里', '5 公里', '10 公里'])
    // 0.2.0 us3.spec.ts:349-351 → v7 縱向示意：目前位置節點、車輛標記（`.vcar`）
    const strip = vmap(page)
    await expect(strip.locator('.nlab').first()).toHaveText('目前位置約 31.2K')
    await expect(strip.locator('.vcar svg')).toHaveCount(1)
    const acc = cards(page).first()
    // 0.2.0 us3.spec.ts:353 → v7 色段 `.vseg`
    await strip.locator('.vseg').first().click()
    await expect(acc.getByRole('button', { name: '收合原文' })).toBeVisible()
    await expect(acc).toHaveClass(/ev--flash/)
    // 0.2.0 us3.spec.ts:356 → v7 距離切換在左欄
    await distGroup(page).getByRole('button', { name: '3 公里' }).click()
    // 0.2.0 us3.spec.ts:357 → v7 主區小標 `main-heading` 移除，改為方向小標列 sub（FR-012）
    await expect(dirBar(page).locator('.dtx')).toHaveText('前方 3 公里內')
    await expect(cards(page).first().getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
  })
})

/**
 * 003 v7 新增情境（T037、T047、T049、T051、T085）：AC-11、AC-12、AC-P25、US3 情境 14～17、19、20、22；
 * FR-021 點色段聯動與捲動、FR-025／FR-026 展開狀態保留；360px 起無橫捲；窄螢幕卡片精簡樣式。
 */
test.describe('v7 vertical map (S3)', () => {
  test.beforeEach(async ({ page }) => {
    await setFixture(page, {})
  })

  test('AC-11 國 2 both directions: east on top, west lane left, east lane right (S3-19)', async ({ page }) => {
    await openRoute(page, ROUTE_2B)
    await expect(title(page)).toHaveText('國 2 雙向 機場端↔鶯歌系統')
    await expect(dirBar(page).locator('.dcell b')).toHaveText(['西向 ↓', '東向 ↑'])
    // 上東（鶯歌系統）下西（機場端）：里程由下往上遞增（FR-014）
    await expect(nodeLabels(page)).toHaveText(['鶯歌系統20.4K', '大湳18.5K', '南桃園11.6K', '機場系統8.6K', '大竹4.9K', '大園1K', '機場端0K'])
    // 東向事件畫在右車道、卡片在右欄
    await expect(vmap(page).locator('.ln-r .vseg')).toHaveAttribute('aria-label', '障礙 11K（南桃園）')
    await expect(vmap(page).locator('.ln-l .vseg')).toHaveCount(0)
    await expect(rightCards(page).locator('.ev-cat')).toHaveText(['障礙'])
    await expect(leftCards(page)).toHaveCount(0)
  })

  test('AC-12 other board messages collapsed as 其他看板訊息（3）, open to read (S3-05)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    const extra: BoardMessage = {
      boardId: 'CMS-E2E-N1-103.0',
      direction: 'N',
      level: null,
      km: 103,
      text: '前方路段施工 請減速',
      category: 'work',
      eventId: null,
    }
    api.rewriteStatus((r) => (r.highway === '1' ? { ...r, messages: [...r.messages, extra] } : r))
    await openRoute(page)
    await expect(othersHead(page)).toHaveText('其他看板訊息（3）')
    await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(others(page).locator('li').first()).toBeHidden()
    await othersHead(page).click()
    await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
    await expect(others(page).locator('li')).toHaveCount(3)
    await expect(others(page).locator('li', { hasText: '前方路段施工 請減速' })).toHaveText('國 1 北向 103.0K前方路段施工 請減速')
    await expect(others(page).locator('li', { hasText: '天雨路滑 減速慢行' })).toBeVisible()
  })

  test('AC-P25 375px 國 1 北向 頭份→新竹: no h-scroll, 3 cards right by 96K/100K/107K, no position, 3 面看板 (S3-40)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await openRoute(page)
    await noHorizontalScroll(page)
    await expect(leftCards(page)).toHaveCount(0)
    await expect(rightCards(page).locator('.ev-cat')).toHaveText(['事故', '壅塞', '施工封閉管制'])
    const t = await tops(rightCards(page))
    expect(t).toEqual([...t].sort((a, b) => a - b))
    await expect(rightCards(page).locator('.ev-pos')).toHaveCount(0)
    await expect(card(page, JAM_ID).locator('.nb')).toHaveText('3 面看板')
    await expandAllCards(page)
    // 上緣依 96K、100K、107K（展開後的位置文字）
    await expect(rightCards(page).locator('.ev-pos')).toHaveText(['96K（新竹）', '106–100K（頭份–新竹系統）', '108–107K（頭份）'])
    await noHorizontalScroll(page)
  })

  test('US3-14 fold row: 6 interchanges, unfold in place, stays open across filter and auto update (S3-17, S3-18)', async ({ page }) => {
    await openRoute(page, ROUTE_1S_FOLD)
    await expect(folds(page)).toHaveText(['⋯ 6 個交流道（49.3–91.2K）'])
    // 兩端仍顯示：摺疊列上一個節點為林口、下一個為新竹
    await expect(nodeLabels(page).nth(-2)).toHaveText('林口41.6K')
    await expect(nodeLabels(page).last()).toHaveText('新竹95.6K')
    await expect(nodeLabels(page)).toHaveCount(10)
    await folds(page).click()
    await expect(folds(page)).toHaveCount(0)
    await expect(nodeLabels(page)).toHaveCount(16)
    await expect(nodeLabels(page)).toHaveText([
      '汐止10.5K', '汐止系統11.7K', '東湖15.3K', '內湖17K', '圓山23.4K', '台北25.4K', '三重27.5K', '五股33.3K', '林口41.6K',
      '桃園49.3K', '機場系統52.7K', '中壢62.6K', '楊梅69.3K', '湖口83.7K', '竹北91.2K', '新竹95.6K',
    ])
    // 無再摺回控制
    await expect(vmap(page).getByRole('button', { name: /摺|收合交流道/ })).toHaveCount(0)
    // Foundational 審查 R3：篩選切換後摺疊展開與卡片展開保留
    const jam = card(page, JAM_1S)
    await jam.getByRole('button', { name: '展開原文' }).click()
    await tag(page, '天候').click()
    await expect(tag(page, '天候')).toHaveAttribute('aria-pressed', 'false')
    await expect(cards(page)).toHaveCount(4)
    await expect(folds(page)).toHaveCount(0)
    await expect(nodeLabels(page).filter({ hasText: '中壢' })).toHaveCount(1)
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
    // 自動更新後仍展開
    await advanceClock(page, AUTO_MS)
    await expect(dataTime(page)).toHaveText('資料時間 08:43（3 分鐘前）')
    await expect(folds(page)).toHaveCount(0)
    await expect(nodeLabels(page)).toHaveCount(16)
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('US3-15 elevated split from API elevatedRanges 11.7K, layer tags, overlap label (S3-13, D-5)', async ({ page }) => {
    await openRoute(page, ROUTE_1S_LK)
    const before = vmap(page).locator('[data-anc="n-汐止"] + .vr.vi')
    const after = vmap(page).locator('[data-anc="n-汐止系統"] + .vr.vi')
    // 汐止系統（11.7K）以前單一車道，以後拆平面｜高架子道
    await expect(before.locator('.ln-l .trk.n1')).toHaveCount(1)
    await expect(before.locator('.ln-l .trk.n2a, .ln-l .trk.n2b')).toHaveCount(0)
    await expect(after.locator('.ln-l .trk.n2a')).toHaveCount(1)
    await expect(after.locator('.ln-l .trk.n2b')).toHaveCount(1)
    await expect(vmap(page).locator('.ovl-l')).toHaveText(['平面／高架重疊（11.7–69.3K）'])
    await expect(leftCards(page).locator('.lyr')).toHaveText(['平面', '高架', '平面', '高架', '平面'])
    await expect(vmap(page).locator('.vseg .lt')).toHaveText(['平', '平', '平', '平', '平', '高', '平', '高', '平'])
  })

  // Cloud Run 實測缺陷（FR-018、FR-021）：國 1 北向 11→8K（elevatedRanges 外）同時有未分層與高架看板兩件壅塞。
  // 未分層者原畫全寬、被高架右半色段（含 ::after 擴大點擊區）蓋住點不到；改為左半、高架右半，兩者各自可點。
  test('FR-018 FR-021 unlayered and elevated jam on same span: both visible, each center hits itself, click flashes own card', async ({ page }) => {
    const api = await ApiRoute.install(page)
    const mk = (id: string, level: ApiEvent['level']): ApiEvent => ({
      id, category: 'congestion', highway: '1', direction: 'N', level,
      kmFrom: 11, kmTo: 8, nearFrom: '汐止', nearTo: '五堵',
      segments: [{ kmFrom: 11, kmTo: 8, nearFrom: '汐止', nearTo: '五堵' }],
      summary: '',
      sources: [{ boardId: `CMS-N1-N-12-${id}`, boardDirection: 'N', boardLevel: level, boardKm: 12, text: '11至8壅塞' }],
    })
    api.addEvent(mk('c8b16b6bbf04', null)).addEvent(mk('85c677d402c6', 'elevated'))
    await openRoute(page, `/route?hw=1&from=${enc('東湖')}&to=${enc('基隆端')}`)
    const ids = ['c8b16b6bbf04', '85c677d402c6']
    for (const id of ids) await expect(seg(page, id).first()).toBeVisible()
    const boxes = await Promise.all(ids.map(async (id) => (await seg(page, id).first().boundingBox())!))
    // 水平不重疊：未分層在左、高架在右
    expect(boxes[0]!.x + boxes[0]!.width).toBeLessThanOrEqual(boxes[1]!.x)
    // 各自中心點命中自己（不被另一段或其擴大點擊區攔截）
    for (const [i, id] of ids.entries()) {
      const b = boxes[i]!
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.vseg')?.getAttribute('data-id') ?? null, [b.x + b.width / 2, b.y + b.height / 2])
      expect(hit).toBe(id)
    }
    // 未分層不加「平」；高架照舊「高」
    await expect(seg(page, ids[0]!).locator('.lt')).toHaveCount(0)
    await expect(seg(page, ids[1]!).first().locator('.lt')).toHaveText('高')
    // 點未分層色段中心 → 其卡片 flash，另一張不 flash
    await page.mouse.click(boxes[0]!.x + boxes[0]!.width / 2, boxes[0]!.y + boxes[0]!.height / 2)
    await expect(card(page, ids[0]!)).toHaveClass(/ev--flash/)
    await expect(card(page, ids[1]!)).not.toHaveClass(/ev--flash/)
    await expect(seg(page, ids[0]!).first()).toHaveClass(/\bhl\b/)
  })

  test('US3-16 auto update inserts N1 mid-range with highlight background (S3-27, T047)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page, ROUTE_3S)
    await expect(cards(page)).toHaveCount(4)
    api.addEvent(N1)
    await advanceClock(page, AUTO_MS)
    const n1 = card(page, N1.id)
    await expect(n1).toHaveClass(/ev--fresh/)
    await expect(cards(page)).toHaveCount(5)
    await expect(seg(page, N1.id)).toHaveClass(/\bfresh\b/)
    // 插在 安坑（31.1K）–中和（35.8K）之間的區間列、左欄（南向），位於 32K 事故卡之後
    await expect(vmap(page).locator('[data-anc="n-安坑"] + .vr.vi .vc.cl article.ev').locator('.ev-cat')).toHaveText(['事故', '壅塞'])
    // 淡黃底：動畫 ev-new 自 --warn-bg 起（--ds-dur-new）
    const anim = await n1.evaluate((el) => ({
      name: getComputedStyle(el).animationName,
      duration: getComputedStyle(el).animationDuration,
    }))
    expect(anim.name).toMatch(/ev-new/)
    expect(anim.duration).toBe('1.6s')
  })

  test('US3-16 resolved accident: card and segment removed after auto update (S3-28, T047)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page, ROUTE_3S)
    await expect(card(page, ACC_3S)).toHaveCount(1)
    await expect(seg(page, ACC_3S)).not.toHaveCount(0)
    api.removeEvents(ACC_3S)
    await advanceClock(page, AUTO_MS)
    await expect(card(page, ACC_3S)).toHaveCount(0)
    await expect(seg(page, ACC_3S)).toHaveCount(0)
    await expect(cards(page).locator('.ev-cat')).toHaveText(['施工封閉管制', '障礙', '壅塞'])
    await expect(tag(page, '事故').locator('.n')).toHaveText('0')
  })

  test('US3-17 multi-segment card 國 5 南向 30/15: one card, two segments, endpoints only (S3-26, D-1)', async ({ page }) => {
    await openRoute(page, '/route?hw=5&dir=S&a=30&b=15')
    await expect(title(page)).toHaveText('國 5 南向 15–30K')
    // 軸端點兩個、無交流道節點（FR-023）
    await expect(nodeLabels(page)).toHaveText(['15K（近坪林）', '30K（近頭城）'])
    // 卡片 3 張（D-1）、壅塞 1
    await expect(cards(page)).toHaveCount(3)
    await expect(tag(page, '壅塞').locator('.n')).toHaveText('1')
    await expect(leftCards(page).locator('.ev-cat')).toHaveText(['壅塞', '事故', '障礙'])
    const jam = card(page, JAM_5S)
    const segs = seg(page, JAM_5S)
    await expect(segs).toHaveCount(2)
    // 插在 15K 段旁：卡片頂端在第二段（26K）之上
    const jamTop = (await jam.boundingBox())!.y
    const seg2Top = (await segs.nth(1).boundingBox())!.y
    expect(jamTop).toBeLessThan(seg2Top)
    // 點任一段都展開同一張卡
    await segs.nth(0).click()
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
    await expect(jam.locator('.ev-pos')).toHaveText('15–17.5K、26–29.5K（坪林–頭城）')
    await jam.getByRole('button', { name: '收合原文' }).click()
    await expect(jam.getByRole('button', { name: '展開原文' })).toHaveAttribute('aria-expanded', 'false')
    await segs.nth(1).click()
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
    await expect(jam).toHaveClass(/ev--flash/)
  })

  test('US3-17 truncated 16–28K inserts at 16K; 0–54.2K shows 坪林 and 頭城 without fold (G-1)', async ({ page }) => {
    await openRoute(page, '/route?hw=5&dir=S&a=16&b=28')
    await expect(nodeLabels(page)).toHaveText(['16K（近坪林）', '28K（近頭城）'])
    // 以截斷後 16K 上緣插卡：排在 事故 18.4K 之前
    await expect(leftCards(page).locator('.ev-cat')).toHaveText(['壅塞', '事故', '障礙'])
    await expect(seg(page, JAM_5S)).toHaveCount(2)
    await openRoute(page, '/route?hw=5&dir=S&a=0&b=54.2')
    await expect(nodeLabels(page).filter({ hasText: '坪林' })).toHaveText(['坪林14.9K'])
    await expect(nodeLabels(page).filter({ hasText: '頭城' })).toHaveText(['頭城30.3K'])
    await expect(folds(page)).toHaveCount(0)
    // 兩段之間沒有其他交流道：坪林與頭城相鄰
    await expect(vmap(page).locator('[data-anc="n-坪林"] + .vr.vi + [data-anc="n-頭城"]')).toHaveCount(1)
  })

  test('FR-021 segment click: card fully in view keeps scrollY; card out of view scrolls', async ({ page }) => {
    await openRoute(page)
    const jam = card(page, JAM_ID)
    expect(await fullyInView(jam)).toBe(true)
    const y0 = await page.evaluate(() => window.scrollY)
    await seg(page, JAM_ID).click()
    await expect(jam).toHaveClass(/ev--flash/)
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
    await frames(page)
    expect(await page.evaluate(() => window.scrollY)).toBe(y0)
    // 未入鏡：小視窗、把色段捲到視窗底端，對應卡（同區間第三張）在視窗外
    await page.setViewportSize({ width: 390, height: 500 })
    await openRoute(page, ROUTE_1S_LK)
    const wx = '963737612938'
    const wxSeg = seg(page, wx).first()
    await wxSeg.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - window.innerHeight + 30))
    await frames(page)
    await expandAllCards(page)
    await wxSeg.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - window.innerHeight + 30))
    await frames(page)
    const wxCard = card(page, wx)
    expect(await fullyInView(wxCard)).toBe(false)
    const y1 = await page.evaluate(() => window.scrollY)
    await wxSeg.click()
    await expect(wxCard).toHaveClass(/ev--flash/)
    await expect.poll(() => fullyInView(wxCard)).toBe(true)
    expect(await page.evaluate(() => window.scrollY)).not.toBe(y1)
  })

  test('FR-021 keyboard: Tab focuses a segment, Enter expands its card', async ({ page }) => {
    await openRoute(page)
    const s = seg(page, JAM_ID)
    let focused = false
    for (let i = 0; i < 40 && !focused; i++) {
      await page.keyboard.press('Tab')
      focused = await s.evaluate((el) => el === document.activeElement)
    }
    expect(focused).toBe(true)
    await expect(s).toBeFocused()
    await page.keyboard.press('Enter')
    const jam = card(page, JAM_ID)
    await expect(jam.locator('.ev-x')).toHaveAttribute('aria-expanded', 'true')
    await expect(jam).toHaveClass(/ev--flash/)
  })

  test('FR-026 FR-025 manual refresh keeps expanded card; boards stay open across updates, requery collapses', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page)
    const jam = card(page, JAM_ID)
    await jam.getByRole('button', { name: '展開原文' }).click()
    await othersHead(page).click()
    await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
    // 自動更新
    await advanceClock(page, AUTO_MS)
    await expect(dataTime(page)).toHaveText('資料時間 08:43（3 分鐘前）')
    await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
    await expect(jam.locator('.ev-x')).toHaveAttribute('aria-expanded', 'true')
    // 手動重新整理
    const before = statusRequests(api)
    await header(page).getByRole('button', { name: '重新整理' }).click()
    await expect.poll(() => statusRequests(api)).toBeGreaterThan(before)
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeEnabled()
    await expect(jam.locator('.ev-x')).toHaveAttribute('aria-expanded', 'true')
    await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'true')
    // 重新查詢：回收合
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(title(page)).toHaveText('國 1 北向 頭份→新竹')
    await expect(othersHead(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(card(page, JAM_ID).locator('.ev-x')).toHaveAttribute('aria-expanded', 'false')
  })

  test('FR-030 first load shows VerticalSkeleton, 資料時間 —, no 重新整理 (S3-01, T049)', async ({ page }) => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => {
      release = r
    })
    await page.route(API.status, async (route) => {
      await gate
      await route.continue()
    })
    await page.goto(ROUTE_1N)
    const skel = page.locator('[data-region="loading"]')
    await expect(skel).toHaveAttribute('aria-label', '載入中')
    await expect(skel).toHaveAttribute('aria-busy', 'true')
    await expect(skel.locator('.vsk-ax')).toHaveCount(1)
    await expect(dataTime(page)).toHaveText('資料時間 —')
    await expect(header(page).getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await expect(page.locator('[data-region="result-grid"]')).toHaveCount(0)
    release()
    await expect(vmap(page)).toBeVisible()
    await expect(skel).toHaveCount(0)
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeVisible()
  })

  test('US3-19 one direction without events: lane on its fixed side only (S3-20, S3-21)', async ({ page }) => {
    await openRoute(page, `/route?hw=2&from=${enc('機場端')}&to=${enc('大竹')}`)
    await expect(dirBar(page).locator('.dcell b')).toHaveText(['東向 ↑'])
    await expect(dirBar(page).locator('.dcell .dtx')).toHaveText(['此範圍目前沒有狀況'])
    await expect(vmap(page)).toHaveClass(/\bm-r\b/)
    await expect(vmap(page).locator('.ln-r .trk')).not.toHaveCount(0)
    await expect(vmap(page).locator('.ln-l .trk')).toHaveCount(0)
    await expect(cards(page)).toHaveCount(0)
    await openRoute(page, `/route?hw=2&from=${enc('大竹')}&to=${enc('機場端')}`)
    await expect(dirBar(page).locator('.dcell b')).toHaveText(['西向 ↓'])
    await expect(dirBar(page).locator('.dcell .dtx')).toHaveText(['此範圍目前沒有狀況'])
    await expect(vmap(page)).toHaveClass(/\bm-l\b/)
    await expect(vmap(page).locator('.ln-l .trk')).not.toHaveCount(0)
    await expect(vmap(page).locator('.ln-r .trk')).toHaveCount(0)
    await expect(cards(page)).toHaveCount(0)
  })

  test('US3-22 system interchange and highway end nodes (FR-016)', async ({ page }) => {
    await openRoute(page, ROUTE_1S_LK)
    await expect(nodeLabels(page).nth(0)).toHaveText('汐止10.5K')
    await expect(nodeLabels(page).nth(1)).toHaveText('汐止系統11.7K')
    await expect(nodeLabels(page).nth(2)).toHaveText('東湖15.3K')
    await openRoute(page, `/route?hw=1&from=${enc('基隆端')}&to=${enc('林口')}`)
    await expect(nodeLabels(page).first()).toHaveText('基隆端0K')
    await expect(nodeLabels(page).first().locator('b')).toHaveText('基隆端')
    await expect(nodeLabels(page).first().locator('span')).toHaveText('0K')
  })

  test('AC-P27 both directions 汐止↔林口: left column ordered by top km (US1 review R2)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await openRoute(page, `${ROUTE_1S_LK}&both=1`)
    await expect(leftCards(page)).toHaveCount(5)
    await expandAllCards(page)
    await expect(leftCards(page).locator('.ev-pos')).toHaveText([
      '23–27K（圓山–三重）',
      '30.5K（五股）',
      '35.2K（五股）',
      '38–40K（林口）',
      '39–41K（林口）',
    ])
    const t = await tops(leftCards(page))
    expect(t).toEqual([...t].sort((a, b) => a - b))
  })

  test('FR-027 FR-028 no horizontal scroll from 360px; no node or card cap (T051)', async ({ page }) => {
    for (const width of [360, 375, 960, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      await openRoute(page, `/route?hw=1&from=${enc('基隆端')}&to=${enc('新竹')}&both=1`)
      await noHorizontalScroll(page)
      await expandAllCards(page)
      await noHorizontalScroll(page)
      await openRoute(page, ROUTE_1B)
      await expandAllCards(page)
      await noHorizontalScroll(page)
    }
    // 不設節點／卡片上限：摺疊列全部展開後 17 個節點、5 張卡全部畫出
    await openRoute(page, `/route?hw=1&from=${enc('基隆端')}&to=${enc('新竹')}&both=1`)
    for (let left = await folds(page).count(); left > 0; left--) {
      await folds(page).first().click()
      await expect(folds(page)).toHaveCount(left - 1)
    }
    await expect(nodeLabels(page)).toHaveCount(17)
    await expect(cards(page)).toHaveCount(5)
    await noHorizontalScroll(page)
  })

  test('FR-027 ahead result has no horizontal scroll at 360px (T051)', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await locateAhead(page)
    await expect(vmap(page)).toBeVisible()
    await noHorizontalScroll(page)
    await distGroup(page).getByRole('button', { name: '10 公里' }).click()
    await expandAllCards(page)
    await noHorizontalScroll(page)
  })

  test('T085 375px both directions: compact card, single-line ellipsis when collapsed (S3-40)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await openRoute(page, ROUTE_1B)
    const l = leftCards(page).first()
    const style = (loc: Locator, sel: string) =>
      loc.locator(sel).evaluate((el) => {
        const cs = getComputedStyle(el)
        return { fs: cs.fontSize, ws: cs.whiteSpace, to: cs.textOverflow, ov: cs.overflowX, h: el.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6 }
      })
    const cat = await style(l, '.ev-cat')
    expect(cat.fs).toBe('14px')
    const sum = await style(l, '.ev-sum')
    expect(sum.fs).toBe('12px')
    expect(sum.ws).toBe('nowrap')
    expect(sum.to).toBe('ellipsis')
    expect(sum.ov).toBe('hidden')
    expect(sum.h).toBeLessThanOrEqual(sum.lh * 1.5)
    const badge = await l.locator('.cat-badge').boundingBox()
    expect(badge!.width).toBe(22)
    const pad = await l.evaluate((el) => getComputedStyle(el).paddingTop + ' ' + getComputedStyle(el).paddingRight)
    expect(pad).toBe('6px 7px')
    // 展開後位置 12px、可換行
    await l.getByRole('button', { name: '展開原文' }).click()
    const pos = await style(l, '.ev-pos')
    expect(pos.fs).toBe('12px')
    expect(pos.ws).toBe('normal')
    expect((await style(l, '.ev-sum')).ws).toBe('normal')
    // ≥ 960px 不套用精簡樣式
    await page.setViewportSize({ width: 1440, height: 900 })
    expect((await style(l, '.ev-cat')).fs).toBe('17px')
    // 單向窄螢幕：類別 15px、摘要 14px、不截斷
    await page.setViewportSize({ width: 375, height: 812 })
    await openRoute(page)
    const r = rightCards(page).first()
    expect((await style(r, '.ev-cat')).fs).toBe('15px')
    const sumR = await style(r, '.ev-sum')
    expect(sumR.fs).toBe('14px')
    expect(sumR.ws).toBe('normal')
  })

  test('T085 375px 國 2 both directions: direction tags 西向 and 東向, long summary truncated (US1 review R1)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    const api = await ApiRoute.install(page)
    api.addEvent(W2)
    await openRoute(page, ROUTE_2B)
    await expect(leftCards(page).locator('.dirtag')).toHaveText(['西向'])
    await expect(rightCards(page).locator('.dirtag')).toHaveText(['東向'])
    const sum = leftCards(page).first().locator('.ev-sum')
    await expect(sum).toHaveText(W2.summary)
    // 長摘要單行截斷：內容寬超過可見寬
    const clip = await sum.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }))
    expect(clip.sw).toBeGreaterThan(clip.cw)
    await noHorizontalScroll(page)
  })
})


/**
 * FR-039、G-4（US3 情境 21；T040、T050；data-model §4、「US3 實作決策」）：交流道主資料（/api/v1/highways）取不到。
 * - 從未取得資料：進入錯誤狀態（「目前無法取得路況資料」＋「重試」）；「重試」先重載主資料再取路況。
 * - 已有結果：只在手動「重新整理」時一併重抓主資料；重抓失敗＝整次更新失敗——沿用上次示意與事件，
 *   顯示「更新失敗，顯示 n 分鐘前的資料」，不出現「新事件＋失敗橫幅」混合。
 * 路段頁直接以 URL 進入（主資料未在首頁載入），確保走的是結果頁自己的載入／重抓路徑。
 */
test.describe('FR-039 主資料取不到（T040）', () => {
  const evCards = (page: Page) => page.locator('main article[data-ev]')
  const highwaysRequests = (api: ApiRoute) => api.requests.filter((p) => /\/api\/v1\/highways$/.test(p)).length

  test('route: master data never fetched → error; retry reloads master data and shows the map', async ({ page }) => {
    await setFixture(page, {})
    const api = await ApiRoute.install(page)
    api.failAlways(API.highways, 503)
    await page.goto(ROUTE_1N)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(header(page).getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await expect(page.locator('[data-region="result-grid"]')).toHaveCount(0)
    await expect(page.locator('[data-region="loading"], .vskel')).toHaveCount(0)
    const before = highwaysRequests(api)
    api.recover()
    await page.getByRole('button', { name: '重試' }).click()
    await expect(vmap(page)).toBeVisible()
    await expect(evCards(page)).toHaveCount(3)
    expect(highwaysRequests(api)).toBeGreaterThan(before)
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeVisible()
  })

  test('ahead: retry in error state reloads master data first; failure keeps error, recovery shows the map', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.neverSucceeds(503)
    await locateAhead(page)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    // 路況恢復但主資料取不到：重試仍為錯誤狀態（先重載主資料）
    api.recover()
    api.failAlways(API.highways, 503)
    const before = highwaysRequests(api)
    await page.getByRole('button', { name: '重試' }).click()
    await expect.poll(() => highwaysRequests(api)).toBeGreaterThan(before)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(page.locator('[data-region="result-grid"]')).toHaveCount(0)
    api.recover()
    await page.getByRole('button', { name: '重試' }).click()
    await expect(vmap(page)).toBeVisible()
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeVisible()
  })

  // Polish（US3 審查 S1）：AheadResultView `masterMissing`——路況已取得（ready）但主資料清單沒有定位所在國道。
  // 可達：定位只用折線（/api/v1/geometry）判定國道，主資料（/api/v1/highways）缺國 3 時仍會 located 並進入前方結果頁。
  test('ahead: status ready but master data lacks the located highway → error; retry reloads master data and shows the map', async ({ page }) => {
    const api = await ApiRoute.install(page)
    let dropHw3 = true
    // 後註冊者先處理：改寫 /api/v1/highways 回應（移除國 3），其餘交給 ApiRoute
    await page.route(API.highways, async (route) => {
      if (!dropHw3) return route.fallback()
      const res = await route.fetch()
      const body = (await res.json()) as { highways: { id: string }[] }
      await route.fulfill({ response: res, json: { ...body, highways: body.highways.filter((h) => h.id !== '3') } })
    })
    await locateAhead(page)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(header(page).getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await expect(page.locator('[data-region="result-grid"]')).toHaveCount(0)
    await expect(page.locator('.vskel')).toHaveCount(0)
    // 路況本身已成功取得（不是 status 失敗）
    expect(statusRequests(api)).toBeGreaterThan(0)
    dropHw3 = false
    const before = highwaysRequests(api)
    await page.getByRole('button', { name: '重試' }).click()
    await expect(vmap(page)).toBeVisible()
    // 定位當下主資料沒有國 3，位置的「最近交流道」為空；下一次自動更新重新定位後補上
    await expect(title(page)).toHaveText('國 3 南向 約 31.2K')
    expect(highwaysRequests(api)).toBeGreaterThan(before)
    await expect(header(page).getByRole('button', { name: '重新整理' })).toBeVisible()
    await advanceClock(page, AUTO_MS)
    await expect(title(page)).toHaveText('國 3 南向 約 31.2K（安坑附近）')
  })

  test('route: manual refresh with master data failing keeps last map and events with update-failed banner', async ({ page }) => {
    await setFixture(page, {})
    const api = await ApiRoute.install(page)
    await openRoute(page)
    await expect(vmap(page)).toBeVisible()
    await expect(evCards(page)).toHaveCount(3)
    await expect(banners(page)).toHaveCount(0)
    // 路況這次會變（事件全部解除），但主資料重抓失敗 → 整次視同失敗，不得套用新事件
    api.removeEvents(() => true)
    api.failAlways(API.highways, 503)
    const before = highwaysRequests(api)
    await header(page).getByRole('button', { name: '重新整理' }).click()
    await expect(banners(page).getByRole('alert')).toHaveText(['更新失敗，顯示 2 分鐘前的資料'])
    expect(highwaysRequests(api)).toBeGreaterThan(before)
    await expect(vmap(page)).toBeVisible()
    await expect(evCards(page)).toHaveCount(3)
    await expect(dataTime(page)).toHaveText('資料時間 08:43（2 分鐘前）')
    // 自動更新不重抓主資料：恢復路況後自動更新成功、事件更新、橫幅清除
    const beforeAuto = highwaysRequests(api)
    await advanceClock(page, AUTO_MS)
    await expect(banners(page)).toHaveCount(0)
    await expect(evCards(page)).toHaveCount(0)
    expect(highwaysRequests(api)).toBe(beforeAuto)
  })

  test('ahead: manual refresh with master data failing keeps last map and events with update-failed banner', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await locateAhead(page)
    await expect(vmap(page)).toBeVisible()
    const n = await evCards(page).count()
    expect(n).toBeGreaterThan(0)
    api.removeEvents(() => true)
    api.failAlways(API.highways, 503)
    const before = highwaysRequests(api)
    await header(page).getByRole('button', { name: '重新整理' }).click()
    await expect(banners(page).getByRole('alert')).toHaveText(['更新失敗，顯示 2 分鐘前的資料'])
    expect(highwaysRequests(api)).toBeGreaterThan(before)
    await expect(vmap(page)).toBeVisible()
    await expect(evCards(page)).toHaveCount(n)
  })
})
