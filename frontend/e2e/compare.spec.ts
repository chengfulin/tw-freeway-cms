/**
 * SC-003 Prototype 並列比對 E2E（0.2.0 T115；003 T075 改指 v7）：依 helpers/screens.ts（T074）逐列重現 102 個畫面狀態
 * （v7 handoff「截圖索引」105 列扣除 S2-05〔展示控制〕、S3-40、S4-25〔375px 操作對照〕），viewport 1440×900、full-page 截圖輸出
 * `test-results/compare/<同名>.png`；DOM 斷言 data-region 區塊順序與逐字文案；像素差不判失敗（供 validator 與 Prototype 截圖並列目視）。
 * 容許差異（該列 deviations 註記並以實作值斷言）：D-1～D-3、D-5、001 D-12／D-14。
 * 只在 chromium project 執行（其他 project 以 testIgnore 排除）；`npm run e2e:compare` 結尾另斷言恰有 102 張圖。
 */
import { mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, setFixture, test, useScenario } from './helpers/fixture'
import { ApiRoute } from './helpers/apiRoute'
import { regionSequence } from './helpers/regions'
import { EXCLUDED_SCREENS, SCREENS } from './helpers/screens'

const ROOT = resolve(process.cwd())
const OUT = join(ROOT, 'test-results', 'compare')
// 0.2.0 compare.spec.ts:15 → v7 Prototype 截圖目錄（research R-8）
const PROTO_SCREENS = resolve(ROOT, '..', '.specify', 'context', 'freeway-cms-web', 'v7', 'prototype', 'screens')

test.use({ viewport: { width: 1440, height: 900 } })

// 0.2.0 compare.spec.ts:20-27 → v7 105 列扣除 S2-05、S3-40、S4-25 ＝ 102 列（SC-003）
test('screen index covers the 102 v7 prototype screenshots except S2-05, S3-40, S4-25', () => {
  const all = readdirSync(PROTO_SCREENS).filter((f) => f.endsWith('.png'))
  expect(all).toHaveLength(105)
  const proto = all.filter((f) => !EXCLUDED_SCREENS.some((id) => f.startsWith(`${id}-`))).sort()
  expect(proto).toHaveLength(102)
  expect(SCREENS.map((s) => s.file).sort()).toEqual(proto)
  expect(new Set(SCREENS.map((s) => s.id)).size).toBe(102)
  // 每列 id 與檔名前綴一致
  expect(SCREENS.filter((s) => !s.file.startsWith(`${s.id}-`)).map((s) => s.id)).toEqual([])
})

for (const screen of SCREENS) {
  test(`${screen.id} ${screen.file.replace(/\.png$/, '')}`, async ({ page }) => {
    const api = await ApiRoute.install(page)
    screen.setupApi?.(api)
    await setFixture(page, screen.fixture)
    if (screen.scenario) await useScenario(page, screen.scenario)
    await screen.run({ page, api })

    // 區塊順序（ui-contracts §3.1、§4.1）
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
