/**
 * SC-008 無障礙（003 T078；FR-021、FR-037；quickstart §5.5）：逐狀態以 axe-core 掃描 WCAG 2.0／2.1 A、AA，
 * `impact ∈ {critical, serious}` 的違規須為 0；另以鍵盤 Tab 到色段按 Enter，斷言對應卡片展開鈕 `aria-expanded="true"`。
 * 狀態重現沿用 helpers/screens.ts（T074）的同名截圖列（路由、__FIXTURE__、定位情境、資料狀態與操作步驟），
 * 每個狀態獨立一個 test。只在 chromium 執行（其他 project 以 @smoke grep 排除）。
 */
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, setFixture, test, useScenario } from './helpers/fixture'
import { ApiRoute } from './helpers/apiRoute'
import { SCREENS } from './helpers/screens'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

/** 掃描目前畫面，回傳 critical／serious 違規（含節點 selector，失敗訊息可直接定位元件）。 */
async function seriousViolations(page: Page): Promise<{ id: string; impact: string; help: string; targets: string[] }[]> {
  const res = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  return res.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => ({ id: v.id, impact: v.impact ?? '', help: v.help, targets: v.nodes.map((n) => n.target.join(' ')) }))
}

/** 狀態清單（tasks.md T078）→ 對應的截圖列 */
const STATES: { name: string; screen: string }[] = [
  { name: 'S1 交流道子模式', screen: 'S1-03' },
  { name: 'S1 里程子模式含紅框', screen: 'S1-13' },
  { name: 'S2 未定位', screen: 'S2-01' },
  { name: 'S2 例外（拒絕定位）', screen: 'S2-04' },
  { name: 'S3 單向', screen: 'S3-02' },
  { name: 'S3 雙向', screen: 'S3-09' },
  { name: 'S3 展開卡片', screen: 'S3-03' },
  { name: 'S3 含摺疊列（汐止→新竹）', screen: 'S3-17' },
  { name: 'S4 情境 A', screen: 'S4-01' },
  { name: 'S5 收藏對話框', screen: 'S5-01' },
  { name: 'S5 刪除確認', screen: 'S5-05' },
]

test.use({ viewport: { width: 1440, height: 900 } })

for (const st of STATES) {
  test(`SC-008 axe ${st.screen} ${st.name}: no critical or serious violations`, async ({ page }) => {
    const screen = SCREENS.find((s) => s.id === st.screen)
    if (!screen) throw new Error(`screen ${st.screen} not found`)
    const api = await ApiRoute.install(page)
    screen.setupApi?.(api)
    await setFixture(page, screen.fixture)
    if (screen.scenario) await useScenario(page, screen.scenario)
    await screen.run({ page, api })
    // 狀態前提：與 compare.spec.ts 相同的文案斷言（確認掃描的是該狀態）
    const body = page.locator('body')
    for (const t of screen.texts) await expect(body, `text: ${t}`).toContainText(t)
    expect(await seriousViolations(page)).toEqual([])
  })
}

test('FR-021 keyboard: Tab to a segment, Enter → its card toggle aria-expanded="true"', async ({ page }) => {
  await setFixture(page, {})
  await page.goto(`/route?hw=1&from=${encodeURIComponent('頭份')}&to=${encodeURIComponent('新竹')}`)
  const vmap = page.locator('[data-region="vertical-map"]')
  await expect(vmap).toBeVisible()
  const seg = vmap.locator('.vseg').first()
  const id = await seg.getAttribute('data-id')
  expect(id).toBeTruthy()
  let focused = false
  for (let i = 0; i < 60 && !focused; i++) {
    await page.keyboard.press('Tab')
    focused = await seg.evaluate((el) => el === document.activeElement)
  }
  expect(focused).toBe(true)
  await expect(seg).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(vmap.locator(`article.ev[data-ev="${String(id)}"] .ev-x`)).toHaveAttribute('aria-expanded', 'true')
})
