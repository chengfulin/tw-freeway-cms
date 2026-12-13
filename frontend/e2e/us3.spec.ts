/**
 * US3 檢視路況查詢結果（T084）：AC-09、AC-10、AC-11、AC-12、AC-P19、AC-P20、AC-P22、AC-S6；
 * S3-22 事件解除卡片移除；新事件底色 --ds-dur-new 後淡出（FR-017）；錯誤狀態頁首無「重新整理」只有「重試」（FR-014）；
 * 點色段捲動並展開、高亮對應卡（FR-039）；展開狀態跨更新保留（FR-040）；資料時間逐分遞增（FR-011）。
 * 資料狀態以 ApiRoute（page.route）製造、時間以 FakeClock（起點 08:45 台北）推進；fixture 資料時間 08:43。
 */
import type { Locator, Page } from '@playwright/test'
import { advanceClock, expect, setFixture, setGeoSteps, test, useScenario, type GeoStep } from './helpers/fixture'
import { API, ApiRoute } from './helpers/apiRoute'
import type { ApiEvent } from '../src/domain/types'

const AUTO_MS = 60_000
const ROUTE_1N = `/route?hw=1&from=${encodeURIComponent('頭份')}&to=${encodeURIComponent('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const JAM_ID = '2c87c0f4f940'
const WORK_ID = 'd42342cca21b'

const header = (page: Page) => page.locator('[data-region="result-header"]')
const banners = (page: Page) => page.locator('[data-region="banners"]')
const cards = (page: Page) => page.locator('[data-region="events"] article')
const card = (page: Page, id: string) => page.locator(`[data-region="events"] article[data-ev="${id}"]`)
const dataTime = (page: Page) => header(page).locator('.dt')
const summary = (page: Page) => page.locator('[data-region="broadcast"] p.bc-sum')
const title = (page: Page) => page.getByRole('heading', { level: 2 })

const at = (hhmmss: string) => `2026-12-12T${hhmmss}+08:00`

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

function boxesOverlap(a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

async function labelOverlaps(strip: Locator): Promise<string[]> {
  const boxes = await strip.locator('.lb').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect()
      return { text: e.textContent ?? '', x: r.x, y: r.y, width: r.width, height: r.height }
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

test.describe('route result (S3)', () => {
  test.beforeEach(async ({ page }) => {
    await setFixture(page, {})
  })

  test('AC-09 AC-10 FR-039 click jam segment: scroll, expand 3 boards, highlight (S3-03)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 })
    await openRoute(page)
    const strip = page.locator('[data-region="mile-strip"]')
    const seg = strip.getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' })
    await expect(seg).toHaveClass(/cat-jam/)
    const jam = card(page, JAM_ID)
    await expect(jam.locator('.ev-pos')).toHaveText('106–100K（頭份–新竹系統）')
    await expect(jam.getByRole('button', { name: '展開原文' })).toHaveAttribute('aria-expanded', 'false')
    await expect(jam.locator('ul.src')).toBeHidden()
    await seg.click()
    await expect(jam).toHaveClass(/ev--flash/)
    await expect(jam).toBeInViewport()
    await expect(jam.getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
    await expect(jam).toContainText('3 面看板')
    await expect(jam.locator('ul.src li')).toHaveText([
      '國 1 北向 108.5K國1北向106-100K壅塞 車速30以下',
      '國 1 北向 106.8K國1北向104-100K壅塞',
      '國 1 北向 104.9K北向103-100K 車多壅塞',
    ])
    await expect(jam.locator('ul.src .bpos').first()).toHaveText('國 1 北向 108.5K')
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
    await expect(page.locator('[data-region="mile-strip"] .seg')).toHaveCount(2)
    await expect(banners(page)).toBeEmpty()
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

  test('AC-11 data older than 10 minutes: 資料可能過舊, warning color, no fail banner (S3-16)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:33:00') }))
    await openRoute(page)
    await expect(dataTime(page)).toHaveText('資料時間 08:33（12 分鐘前）')
    await expect(dataTime(page)).toHaveClass(/dt--warn/)
    await expect(banners(page).getByRole('alert')).toHaveText(['資料可能過舊'])
    await expectSummaryEnds(page, '這是 12 分鐘前的資料。')
  })

  test('AC-12 auto update fails 2 minutes after data: fail banner only, data time unchanged (S3-13)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.rewriteStatus((r) => ({ ...r, dataTime: at('08:44:00') }))
    await openRoute(page)
    await expect(dataTime(page)).toHaveText('資料時間 08:44（1 分鐘前）')
    await expect(banners(page)).toBeEmpty()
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

  test('AC-P22 9 failures each minute: n=10 not stale, n=11 stale; recovery clears (S3-13, S3-14)', async ({ page }) => {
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
    await expect(banners(page)).toBeEmpty()
    await expect(dataTime(page)).not.toHaveClass(/dt--warn/)
  })

  test('FR-014 never fetched: 資料時間 —, error with 重試 only, no 重新整理; retry loads (S3-17)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    api.neverSucceeds(503)
    await page.goto(ROUTE_1N)
    await expect(page.getByText('目前無法取得路況資料')).toBeVisible()
    await expect(dataTime(page)).toHaveText('資料時間 —')
    await expect(header(page).getByRole('button', { name: '重新整理' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible()
    await expect(page.locator('[data-region="result-grid"]')).toHaveCount(0)
    await expect(banners(page)).toBeEmpty()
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

  test('390px both directions: strip labels do not overlap; segment select stays in its zone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openRoute(page, ROUTE_1B)
    const zones = page.locator('.zone')
    await expect(zones).toHaveCount(2)
    for (let i = 0; i < 2; i++) {
      const strip = zones.nth(i).locator('[data-region="mile-strip"]')
      await expect(strip.locator('.lb').first()).toBeVisible()
      expect(await labelOverlaps(strip)).toEqual([])
    }
    const south = zones.nth(1)
    await south.locator('[data-region="mile-strip"] .seg').first().click()
    await expect(south.locator('article.ev--flash')).toHaveCount(1)
    await expect(south.locator('article.ev--flash')).toBeInViewport()
    await expect(zones.nth(0).locator('article.ev--flash')).toHaveCount(0)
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
    await expect(banners(page)).toBeEmpty()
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

  test('current-position tick keeps one decimal at whole km: 目前位置 32.0K (S4-06, Prototype .lb.me)', async ({ page }) => {
    await locateAhead(page)
    const strip = page.locator('[data-region="mile-strip"]')
    await expect(strip.locator('.lb--me')).toHaveText('目前位置31.2K')
    await setGeoSteps(page, [{ kind: 'along', dkm: 0.8 } as GeoStep])
    await advanceClock(page, AUTO_MS)
    await expect(title(page)).toContainText('約 32.0K')
    await expect(strip.locator('.lb--me')).toHaveText('目前位置32.0K')
  })

  test('header DOM order = visual order; current-position marker on strip; expanded kept across distance switch', async ({ page }) => {
    await locateAhead(page)
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(header(page).getByRole('button')).toHaveText(['← 結束前方路況', '重新整理', '1 公里', '3 公里', '5 公里', '10 公里'])
    const strip = page.locator('[data-region="mile-strip"]')
    await expect(strip.locator('.lb--me')).toHaveText('目前位置31.2K')
    await expect(strip.locator('.car svg')).toHaveCount(1)
    const acc = cards(page).first()
    await strip.locator('.seg').first().click()
    await expect(acc.getByRole('button', { name: '收合原文' })).toBeVisible()
    await expect(acc).toHaveClass(/ev--flash/)
    await header(page).getByRole('button', { name: '3 公里' }).click()
    await expect(page.locator('[data-region="main-heading"]')).toHaveText('前方 3 公里內')
    await expect(cards(page).first().getByRole('button', { name: '收合原文' })).toHaveAttribute('aria-expanded', 'true')
  })
})
