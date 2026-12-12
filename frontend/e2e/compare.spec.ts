/**
 * SC-007 Prototype 並列比對 E2E（T115；research R-12）：依 helpers/screens.ts（T114）逐列重現 56 個畫面狀態
 * （S2-07 為展示控制，排除，D-3），viewport 1440×900、full-page 截圖輸出 `test-results/compare/<同名>.png`；
 * DOM 斷言 data-region 區塊順序與逐字文案；像素差不判失敗（供 validator 與 Prototype 截圖並列目視）。
 * 只在 chromium project 執行（其他 project 以 testIgnore 排除）；`npm run e2e:compare` 結尾另斷言恰有 56 張圖。
 */
import { mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, setFixture, test, useScenario } from './helpers/fixture'
import { ApiRoute } from './helpers/apiRoute'
import { regionSequence } from './helpers/regions'
import { SCREENS } from './helpers/screens'

const ROOT = resolve(process.cwd())
const OUT = join(ROOT, 'test-results', 'compare')
const PROTO_SCREENS = resolve(ROOT, '..', '.specify', 'context', 'freeway-cms-web', 'v3', 'prototype', 'screens')

test.use({ viewport: { width: 1440, height: 900 } })

test('screen index covers the 56 prototype screenshots except S2-07 (D-3)', () => {
  const proto = readdirSync(PROTO_SCREENS)
    .filter((f) => f.endsWith('.png') && !f.startsWith('S2-07-'))
    .sort()
  expect(proto).toHaveLength(56)
  expect(SCREENS.map((s) => s.file).sort()).toEqual(proto)
  expect(new Set(SCREENS.map((s) => s.id)).size).toBe(56)
})

for (const screen of SCREENS) {
  test(`${screen.id} ${screen.file.replace(/\.png$/, '')}`, async ({ page }) => {
    const api = await ApiRoute.install(page)
    screen.setupApi?.(api)
    await setFixture(page, screen.fixture)
    if (screen.scenario) await useScenario(page, screen.scenario)
    await screen.run({ page, api })

    // 區塊順序（UIC）
    expect(await regionSequence(page), 'data-region order').toEqual(screen.regions)
    // 逐字文案
    const body = page.locator('body')
    for (const t of screen.texts) await expect(body, `text: ${t}`).toContainText(t)
    for (const t of screen.absent ?? []) await expect(body, `absent: ${t}`).not.toContainText(t)

    // 字型就緒後截圖（不停用動畫：保留新事件底色等瞬時狀態）；像素差不判失敗
    await page.evaluate(() => document.fonts.ready)
    mkdirSync(OUT, { recursive: true })
    await page.screenshot({ path: join(OUT, screen.file), fullPage: true })
  })
}
