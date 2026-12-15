/**
 * 窄螢幕驗證（0.2.0 T117；003 T076 改寫：SC-005、FR-027；ui-contracts §2「≥960px 兩欄、左欄 --ds-w-res-left（320px）；
 * <960px 單欄依區塊順序堆疊，類別標籤列在示意上方」）。
 * - 360／375／960／1440／1728px 寬度下 S1（交流道查詢）、S3（單向、雙向全展開）、S4（情境 A）主要流程可完成，
 *   且 `document.documentElement.scrollWidth <= window.innerWidth`（無橫向捲動）；
 * - <960px：結果頁單欄，依 data-region 順序由上而下堆疊（類別標籤列在示意上方）；≥960px：左右兩欄，
 *   左欄（result-left）放類別標籤、播報（S4 另有前方距離），右欄放方向小標列與縱向示意；
 * - ≤420px：h1 字級等於 --ds-fs-h2；
 * - 另以 Playwright 本機開 Prototype v7（file://…/prototype/index.html）於相同寬度與狀態截圖，
 *   輸出 `test-results/responsive/<畫面>-<寬度>-{impl,proto}.png`（S1-03、S3-02、S4-01）供目視並列比對。
 * 改寫處以「0.2.0 responsive.spec.ts:<行號>」註解標原行號（E2E 改寫守則、research R-8）。
 * 只在 chromium project 執行（行動裝置冒煙見 smoke.spec.ts）。
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Browser, Page } from '@playwright/test'
import { expect, setFixture, test, useScenario } from './helpers/fixture'
import { regionSequence } from './helpers/regions'

const ROOT = process.cwd()
const OUT = join(ROOT, 'test-results', 'responsive')
// 0.2.0 responsive.spec.ts:19 → v7 Prototype（元素 id 與 v3 相同）
const PROTO = pathToFileURL(resolve(ROOT, '..', '.specify', 'context', 'freeway-cms-web', 'v7', 'prototype', 'index.html')).href
// 0.2.0 responsive.spec.ts:20 [420, 960] → v7 SC-005 寬度
const WIDTHS = [360, 375, 960, 1440, 1728] as const
type Width = (typeof WIDTHS)[number]
// 0.2.0 responsive.spec.ts:22 S1-02 → v7 截圖編號 S1-03（國 1 頭份→新竹 方向北向）
type Shot = 'S1-03' | 'S3-02' | 'S4-01'
const ROUTE_1B = `/route?hw=1&from=${encodeURIComponent('頭份')}&to=${encodeURIComponent('新竹')}&both=1`

test.skip(({ browserName }) => browserName !== 'chromium', 'chromium only')

async function shot(page: Page, name: Shot, width: Width, kind: 'impl' | 'proto'): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(OUT, `${name}-${String(width)}-${kind}.png`), fullPage: true })
}

/** 在獨立 context 開 Prototype（不經 FastAPI、不設替身），重現同狀態並截圖；展示控制面板隱藏。 */
async function protoShots(browser: Browser, width: Width): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: 'zh-TW' })
  const p = await ctx.newPage()
  try {
    await p.goto(PROTO, { waitUntil: 'domcontentloaded' })
    await p.addStyleTag({ content: '[data-demo], #demo { display: none !important; }' })
    await p.locator('#icHw').selectOption({ label: '國道 1 號' })
    await p.locator('#icFrom').selectOption({ label: '頭份' })
    await p.locator('#icTo').selectOption({ label: '新竹' })
    await shot(p, 'S1-03', width, 'proto')
    await p.locator('#icGo').click()
    await expect(p.locator('#s3')).toContainText('國 1 北向 頭份→新竹')
    await shot(p, 'S3-02', width, 'proto')
    // 情境 A、定位帶方位角（一次取位即判定方向）
    await p.evaluate(() => {
      const s = document.getElementById('dAz') as HTMLSelectElement | null
      const yes = s ? Array.from(s.options).find((o) => o.text === '是') : undefined
      if (s && yes) {
        s.value = yes.value
        s.dispatchEvent(new Event('change', { bubbles: true }))
      }
    })
    await p.locator('#s3').getByText('修改查詢').click()
    await p.getByRole('tab', { name: '前方路況' }).click()
    await p.getByRole('button', { name: '開始定位' }).click()
    await expect(p.locator('#s4')).toContainText('國 3 南向 約 31.2K（安坑附近）', { timeout: 15_000 })
    await shot(p, 'S4-01', width, 'proto')
  } finally {
    await ctx.close()
  }
}

/** 結果頁欄位配置：回傳左欄、右欄的盒子。 */
async function columns(page: Page) {
  const l = await page.locator('[data-region="result-grid"] .res-l').first().boundingBox()
  const r = await page.locator('[data-region="result-grid"] .res-r, [data-region="result-grid"] > :not(.res-l)').first().boundingBox()
  if (!l || !r) throw new Error('result-grid columns not found')
  return { l, r }
}

/** 依 data-region 文件順序，頂層可見區塊的 y 座標須遞增（單欄堆疊）。 */
async function expectStackedInOrder(page: Page, regions: string[]): Promise<void> {
  const ys: number[] = []
  for (const r of regions) {
    const box = await page.locator(`[data-region="${r}"]`).first().boundingBox()
    expect(box, `region ${r} visible`).not.toBeNull()
    if (box) ys.push(box.y)
  }
  for (let i = 1; i < ys.length; i++) expect(ys[i], `${regions[i] ?? ''} below ${regions[i - 1] ?? ''}`).toBeGreaterThanOrEqual(ys[i - 1] ?? 0)
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, 'horizontal overflow (px)').toBeLessThanOrEqual(1)
  // 003 SC-005：文件寬度不超過視窗寬
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
  expect(sw, 'scrollWidth <= innerWidth').toBeLessThanOrEqual(iw)
}

/** 某區塊是否在 result-left（左欄）內。 */
async function inLeftColumn(page: Page, region: string): Promise<boolean> {
  return page.locator(`[data-region="${region}"]`).first().evaluate((el) => el.closest('[data-region="result-left"]') !== null)
}

/** ≥960px 兩欄：指定區塊在左欄且水平範圍落在左欄內；方向小標列與示意在右欄（FR-027）。 */
async function expectLeftColumnHolds(page: Page, regions: string[]): Promise<void> {
  const { l, r } = await columns(page)
  for (const region of regions) {
    expect(await inLeftColumn(page, region), `${region} in result-left`).toBe(true)
    const box = await page.locator(`[data-region="${region}"]`).first().boundingBox()
    expect(box, `${region} visible`).not.toBeNull()
    if (box) expect(box.x + box.width, `${region} within left column`).toBeLessThanOrEqual(l.x + l.width + 1)
  }
  for (const region of ['direction-bar', 'vertical-map']) {
    expect(await inLeftColumn(page, region), `${region} not in result-left`).toBe(false)
    const box = await page.locator(`[data-region="${region}"]`).first().boundingBox()
    if (box) expect(box.x, `${region} in right column`).toBeGreaterThanOrEqual(r.x - 1)
  }
}

/** <960px 單欄：類別標籤列在示意上方，且與示意同一欄（左緣對齊）。 */
async function expectTagsAboveMap(page: Page): Promise<void> {
  const tags = await page.locator('[data-region="category-tags"]').boundingBox()
  const map = await page.locator('[data-region="vertical-map"]').boundingBox()
  expect(tags && map, 'tags and map visible').toBeTruthy()
  if (tags && map) expect(tags.y + tags.height, 'tags above vertical map').toBeLessThanOrEqual(map.y + 1)
}

for (const width of WIDTHS) {
  test.describe(`${String(width)}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test(`S1 → S3 interchange query completes (S1-03, S3-02) @ ${String(width)}px`, async ({ page }) => {
      await setFixture(page, { storage: { favorites: '1' } })
      await page.goto('/')
      const h1 = page.getByRole('heading', { level: 1 })
      await expect(h1).toHaveText('國道即時路況')
      const fs = await h1.evaluate((el) => {
        const probe = document.createElement('div')
        probe.style.fontSize = 'var(--ds-fs-h2)'
        document.body.appendChild(probe)
        const h2 = getComputedStyle(probe).fontSize
        probe.remove()
        return { h1: getComputedStyle(el).fontSize, h2 }
      })
      if (width <= 420) expect(fs.h1, 'h1 uses --ds-fs-h2 at ≤420px').toBe(fs.h2)
      else expect(fs.h1).not.toBe(fs.h2)

      await page.getByLabel('國道', { exact: true }).selectOption({ label: '國道 1 號' })
      await page.getByLabel('起點交流道').selectOption({ label: '頭份' })
      await page.getByLabel('終點交流道').selectOption({ label: '新竹' })
      await expect(page.locator('[data-region="ic-form"]')).toContainText('方向：北向')
      await expectNoHorizontalScroll(page)
      await shot(page, 'S1-03', width, 'impl')

      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
      await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 北向 頭份→新竹')
      // 0.2.0 responsive.spec.ts:119 → v7 事件卡在縱向示意內
      await expect(page.locator('[data-region="vertical-map"] article.ev')).toHaveCount(3)
      // 0.2.0 responsive.spec.ts:120-122 → v7 區塊順序（ui-contracts §3.1；banners 無則不輸出）
      expect(await regionSequence(page)).toEqual([
        'app-root', 'result-header', 'result-grid', 'result-left', 'category-tags', 'broadcast', 'result-right', 'direction-bar', 'vertical-map', 'other-messages', 'foot',
      ])
      const { l, r } = await columns(page)
      if (width < 960) {
        expect(r.y, 'right column below left column').toBeGreaterThanOrEqual(l.y + l.height - 1)
        expect(Math.abs(r.x - l.x)).toBeLessThanOrEqual(1)
        // 0.2.0 responsive.spec.ts:127 → v7 單欄堆疊順序（類別標籤列在示意上方）
        await expectStackedInOrder(page, ['result-header', 'category-tags', 'broadcast', 'direction-bar', 'vertical-map', 'other-messages', 'foot'])
        await expectTagsAboveMap(page)
      } else {
        expect(r.x, 'right column beside left column').toBeGreaterThanOrEqual(l.x + l.width - 1)
        // 0.2.0 responsive.spec.ts:130 440 → v7 --ds-w-res-left 320px（research R-8 001 FR-019 列、R-10）
        expect(Math.round(l.width)).toBe(320)
        await expectLeftColumnHolds(page, ['category-tags', 'broadcast'])
      }
      await expectNoHorizontalScroll(page)
      // 點色段展開仍可用
      await page.getByRole('button', { name: '壅塞 106–100K（頭份–新竹系統）' }).click()
      await expect(page.getByRole('button', { name: '收合原文' })).toBeInViewport()
      await page.getByRole('button', { name: '收合原文' }).click()
      await page.evaluate(() => window.scrollTo(0, 0))
      await shot(page, 'S3-02', width, 'impl')
    })

    test(`S4 ahead result completes (S4-01) @ ${String(width)}px`, async ({ page }) => {
      await setFixture(page, { geolocation: { scenario: 'A', steps: [{ kind: 'along', scenario: 'A', dkm: 0, heading: true }] } })
      await useScenario(page, 'A')
      await page.goto('/ahead')
      await page.getByRole('button', { name: '開始定位' }).click()
      await expect(page).toHaveURL(/\/ahead\/result$/)
      await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
      await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 3 南向 約 31.2K（安坑附近）')
      const seg = page.getByRole('group', { name: '前方距離' })
      for (const km of ['1', '3', '5', '10']) await expect(seg.getByRole('button', { name: `${km} 公里` })).toBeInViewport()
      const { l, r } = await columns(page)
      if (width < 960) {
        expect(r.y).toBeGreaterThanOrEqual(l.y + l.height - 1)
        // 0.2.0 responsive.spec.ts:154 → v7 單欄堆疊順序（ui-contracts §4.1：無 main-heading、ahead-distance 在左欄區塊後）
        await expectStackedInOrder(page, ['result-header', 'category-tags', 'broadcast', 'ahead-distance', 'direction-bar', 'vertical-map', 'ahead-beyond', 'other-messages', 'passed', 'foot'])
        await expectTagsAboveMap(page)
      } else {
        expect(r.x).toBeGreaterThanOrEqual(l.x + l.width - 1)
        // 003 FR-027：≥960px 左欄放標籤、播報、前方距離
        await expectLeftColumnHolds(page, ['category-tags', 'broadcast', 'ahead-distance'])
      }
      await expectNoHorizontalScroll(page)
      await shot(page, 'S4-01', width, 'impl')
      await seg.getByRole('button', { name: '3 公里' }).click()
      // 0.2.0 responsive.spec.ts:161 main-heading → v7 方向小標列 sub（FR-012）
      await expect(page.locator('[data-region="direction-bar"] .dcell .dtx')).toHaveText('前方 3 公里內')
      await expectNoHorizontalScroll(page)
    })

    // 007 CR-01-5：S2 首頁「前方路況」（未定位）加上 <main> 之後的資料來源行，不產生水平捲動
    test(`S2 ahead home with source note has no horizontal scroll @ ${String(width)}px`, async ({ page }) => {
      await setFixture(page, {})
      await page.goto('/ahead')
      await expect(page.getByRole('button', { name: '開始定位' })).toBeVisible()
      await expect(page.getByText('資料來源：交通部運輸資料流通服務平臺（TDX）', { exact: true })).toBeVisible()
      await expectNoHorizontalScroll(page)
    })

    // 003 T076：S3 雙向、全部卡片展開（含來源原文）仍無橫向捲動（SC-005）
    test(`S3 both directions with every card expanded has no horizontal scroll @ ${String(width)}px`, async ({ page }) => {
      await setFixture(page, { storage: { favorites: '1' } })
      await page.goto(ROUTE_1B)
      await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
      await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 雙向 頭份↔新竹')
      const toggles = page.locator('[data-region="vertical-map"] article.ev .ev-x')
      await expect(toggles).toHaveCount(4)
      for (let i = 0; i < 4; i++) {
        await toggles.nth(i).click()
        await expect(toggles.nth(i)).toHaveAttribute('aria-expanded', 'true')
      }
      await expect(page.locator('[data-region="vertical-map"] article.ev .ev-pos')).toHaveCount(4)
      const head = page.locator('[data-region="other-messages"] button.boards-h')
      await head.click()
      await expect(head).toHaveAttribute('aria-expanded', 'true')
      await expectNoHorizontalScroll(page)
      const { l, r } = await columns(page)
      if (width < 960) {
        expect(r.y, 'right column below left column').toBeGreaterThanOrEqual(l.y + l.height - 1)
        await expectTagsAboveMap(page)
      } else {
        expect(r.x, 'right column beside left column').toBeGreaterThanOrEqual(l.x + l.width - 1)
        await expectLeftColumnHolds(page, ['category-tags', 'broadcast'])
      }
    })

    test(`prototype side-by-side screenshots @ ${String(width)}px`, async ({ browser }) => {
      await protoShots(browser, width)
    })
  })
}
