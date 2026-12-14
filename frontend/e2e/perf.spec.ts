/**
 * SC-006 效能（003 T079；research R-12、quickstart §5.4）。chromium 1440×900、不節流；FastAPI 提供 dist-test、TDX_MODE=fixture。
 * - 通過條件：先 GET `/api/v1/highways` 與國 1 status 暖快取（「命中共用快取」前提，沿用 001 SC-002 量法），
 *   `page.goto('/route?hw=1&from=基隆端&to=高雄端')`，等 `[data-region="vertical-map"] [data-anc]` 最末節點存在且
 *   `document.fonts.status==='loaded'`，取當下 `performance.now()`（navigation start 為 0）；連跑 3 次取中位數 ≤ 2000 ms。
 *   結果與瀏覽器版本寫入 `test-results/perf/sc006.json`。
 * - `@observe`（不擋驗收、預設不跑；以 `PERF_OBSERVE=1` 開啟）：PerformanceObserver('longtask') 記最長任務、
 *   requestAnimationFrame 計最低 1 秒 fps，`scrollBy` 每 16 ms 40 px 捲到底再回頂；寫入 `test-results/perf/sc006-observe.json`，
 *   最長任務 > 200 ms 或最低 fps < 30 時輸出警告（登記效能問題另議）。
 * 只在 chromium 執行（其他 project 以 @smoke grep 排除）。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { arch, cpus, platform } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, setFixture, test } from './helpers/fixture'

const OUT = join(resolve(process.cwd()), 'test-results', 'perf')
const ROUTE = `/route?hw=1&from=${encodeURIComponent('基隆端')}&to=${encodeURIComponent('高雄端')}`
const BUDGET_MS = 2000
const RUNS = 3

test.use({ viewport: { width: 1440, height: 900 } })

function machine(): { platform: string; arch: string; cpu: string; cores: number } {
  const c = cpus()
  return { platform: platform(), arch: arch(), cpu: c[0]?.model ?? 'unknown', cores: c.length }
}

/** 暖快取：主資料與國 1 路況各取一次（後端共用快取命中）。 */
async function warmCache(request: import('@playwright/test').APIRequestContext): Promise<void> {
  for (const url of ['/api/v1/highways', '/api/v1/highways/1/status']) {
    const res = await request.get(url)
    expect(res.ok(), `${url} → ${String(res.status())}`).toBe(true)
  }
}

/** 一次量測：載入到國 1 全線示意最末節點出現、字型就緒的 performance.now()。 */
async function measureOnce(page: Page): Promise<number> {
  await page.goto(ROUTE)
  const handle = await page.waitForFunction(
    () => {
      const ancs = document.querySelectorAll('[data-region="vertical-map"] [data-anc]')
      const last = ancs[ancs.length - 1]
      return last && document.fonts.status === 'loaded' ? performance.now() : null
    },
    undefined,
    { polling: 'raf', timeout: 15_000 },
  )
  return (await handle.jsonValue()) as number
}

test('SC-006 國 1 全線首次載入（基隆端→高雄端）中位數 ≤ 2000 ms', async ({ browser, request }) => {
  await warmCache(request)
  const runs: number[] = []
  for (let i = 0; i < RUNS; i++) {
    // 每次全新 context（無 HTTP 快取、無 storage），對應「首次載入」
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW', timezoneId: 'Asia/Taipei' })
    const page = await ctx.newPage()
    await setFixture(page, {})
    runs.push(await measureOnce(page))
    // 前提：國 1 全線示意確實已畫出（最末節點為高雄端）
    await expect(page.locator('[data-region="vertical-map"] [data-anc]').last()).toBeAttached()
    await ctx.close()
  }
  const sorted = [...runs].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)] ?? Number.NaN
  mkdirSync(OUT, { recursive: true })
  writeFileSync(
    join(OUT, 'sc006.json'),
    JSON.stringify(
      { route: ROUTE, viewport: '1440x900', runsMs: runs.map((x) => Math.round(x)), medianMs: Math.round(median), budgetMs: BUDGET_MS, pass: median <= BUDGET_MS, browser: `${browser.browserType().name()} ${browser.version()}`, machine: machine(), at: new Date().toISOString() },
      null,
      2,
    ),
  )
  expect(median, `SC-006 median of ${String(RUNS)} runs (${runs.map((x) => Math.round(x)).join(', ')} ms)`).toBeLessThanOrEqual(BUDGET_MS)
})

test('SC-006 @observe 捲動最長任務與最低 fps（不擋驗收）', async ({ page, browser, request }) => {
  test.skip(!process.env.PERF_OBSERVE, '觀察項：預設不跑，設 PERF_OBSERVE=1 開啟')
  test.setTimeout(120_000)
  await warmCache(request)
  await setFixture(page, {})
  await page.addInitScript(() => {
    const w = window as unknown as { __longest: number }
    w.__longest = 0
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__longest = Math.max(w.__longest, e.duration)
    }).observe({ type: 'longtask', buffered: true })
  })
  await page.goto(ROUTE)
  await expect(page.locator('[data-region="vertical-map"] [data-anc]').last()).toBeAttached()
  const r = await page.evaluate(
    () =>
      new Promise<{ longestTaskMs: number; minFps: number; durationMs: number }>((done) => {
        const frames: number[] = []
        let running = true
        const onFrame = (t: number) => {
          frames.push(t)
          if (running) requestAnimationFrame(onFrame)
        }
        requestAnimationFrame(onFrame)
        const t0 = performance.now()
        let down = true
        const step = window.setInterval(() => {
          const max = document.documentElement.scrollHeight - window.innerHeight
          if (down) {
            window.scrollBy(0, 40)
            if (window.scrollY >= max - 1) down = false
          } else {
            window.scrollBy(0, -40)
            if (window.scrollY <= 0) {
              window.clearInterval(step)
              running = false
              // 以 1 秒滑動視窗計最低 fps：每個起點取第一個距離 ≥ 1 秒的影格；全程不足 1 秒時以全程換算
              let minFps = Infinity
              for (let i = 0; i < frames.length; i++) {
                const j = frames.findIndex((t, k) => k > i && t - frames[i]! >= 1000)
                if (j < 0) break
                minFps = Math.min(minFps, ((j - i) * 1000) / (frames[j]! - frames[i]!))
              }
              if (!Number.isFinite(minFps) && frames.length > 1) {
                minFps = ((frames.length - 1) * 1000) / (frames[frames.length - 1]! - frames[0]!)
              }
              const w = window as unknown as { __longest: number }
              done({ longestTaskMs: w.__longest, minFps: Number.isFinite(minFps) ? minFps : 0, durationMs: performance.now() - t0 })
            }
          }
        }, 16)
      }),
  )
  mkdirSync(OUT, { recursive: true })
  const result = { route: ROUTE, viewport: '1440x900', ...r, browser: `${browser.browserType().name()} ${browser.version()}`, machine: machine(), at: new Date().toISOString() }
  writeFileSync(join(OUT, 'sc006-observe.json'), JSON.stringify(result, null, 2))
  if (r.longestTaskMs > 200 || r.minFps < 30) {
    console.warn(`[SC-006 observe] 最長任務 ${r.longestTaskMs.toFixed(0)} ms、最低 fps ${r.minFps.toFixed(1)}：超過觀察門檻（> 200 ms 或 < 30 fps），請登記效能問題另議`)
  }
})
