/**
 * 窄螢幕驗證（T117；來源缺口 G-1、FR-019、UIC §S3「≥960px 左欄 440px；<960px 單欄依區塊順序堆疊」）。
 * - 420px、960px 寬度下 S1（交流道查詢）、S3（結果頁）、S4（前方結果）主要流程可完成；
 * - 420px：結果頁單欄，依 data-region 順序由上而下堆疊；960px：左右兩欄（左欄 --ds-w-res-left）；
 * - ≤420px：h1 字級等於 --ds-fs-h2；
 * - 另以 Playwright 本機開 Prototype（file://…/prototype/index.html）於相同寬度與狀態截圖，
 *   輸出 `test-results/responsive/<畫面>-<420|960>-{impl,proto}.png`（S1-02、S3-02、S4-01）供目視並列比對。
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
const PROTO = pathToFileURL(resolve(ROOT, '..', '.specify', 'context', 'freeway-cms-web', 'v3', 'prototype', 'index.html')).href
const WIDTHS = [420, 960] as const
type Width = (typeof WIDTHS)[number]
type Shot = 'S1-02' | 'S3-02' | 'S4-01'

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
    await shot(p, 'S1-02', width, 'proto')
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
}

for (const width of WIDTHS) {
  test.describe(`${String(width)}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test(`S1 → S3 interchange query completes (S1-02, S3-02) @ ${String(width)}px`, async ({ page }) => {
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
      await shot(page, 'S1-02', width, 'impl')

      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
      await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 1 北向 頭份→新竹')
      await expect(page.locator('[data-region="events"] article')).toHaveCount(3)
      expect(await regionSequence(page)).toEqual([
        'app-root', 'result-header', 'banners', 'result-grid', 'category-tags', 'broadcast', 'mile-strip', 'events', 'other-messages', 'foot',
      ])
      const { l, r } = await columns(page)
      if (width < 960) {
        expect(r.y, 'right column below left column').toBeGreaterThanOrEqual(l.y + l.height - 1)
        expect(Math.abs(r.x - l.x)).toBeLessThanOrEqual(1)
        await expectStackedInOrder(page, ['result-header', 'category-tags', 'broadcast', 'mile-strip', 'events', 'other-messages', 'foot'])
      } else {
        expect(r.x, 'right column beside left column').toBeGreaterThanOrEqual(l.x + l.width - 1)
        expect(Math.round(l.width)).toBe(440)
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
        await expectStackedInOrder(page, ['result-header', 'category-tags', 'broadcast', 'mile-strip', 'main-heading', 'events', 'ahead-beyond', 'other-messages', 'passed', 'foot'])
      } else {
        expect(r.x).toBeGreaterThanOrEqual(l.x + l.width - 1)
      }
      await expectNoHorizontalScroll(page)
      await shot(page, 'S4-01', width, 'impl')
      await seg.getByRole('button', { name: '3 公里' }).click()
      await expect(page.locator('[data-region="main-heading"]')).toHaveText('前方 3 公里內')
    })

    test(`prototype side-by-side screenshots @ ${String(width)}px`, async ({ browser }) => {
      await protoShots(browser, width)
    })
  })
}
