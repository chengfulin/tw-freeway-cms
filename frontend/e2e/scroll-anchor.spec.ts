/**
 * 視野維持（003 T038、T039；SC-004、FR-022；quickstart §5.3；research R-4）。
 * 每個觸發（自動更新新增／解除事件、手動重新整理、類別篩選、前方距離切換、摺疊列展開）：
 * 1. 載入使觸發會改變「錨點上方內容高度」的狀態；
 * 2. window.scrollTo 讓變動區下方的錨點列（[data-anc]）頂端約在視窗 120px，且它就是 capture 會選的主錨點
 *    （文件順序第一個 rect.bottom > 8 的錨點）；事件卡也是錨點，其上的卡下緣仍 > 8 時再往下捲到該卡捲出；記 before；
 * 3. 觸發後等更新完成（「更新中」消失＋資料變動可見）與兩次 requestAnimationFrame；記 after；
 * 4. 斷言 |after − before| ≤ 24 且 scrollY 確有改變（避免變動區不在上方的假通過）。
 * 另以 pinTop 驗視窗頂端落在事件卡中段（ev-<id> 錨點）與示意下方區塊（r-<區塊> 錨點）的情境。
 * 錨點本身被摺入／被展開時依名稱對映（n-X → 含 X 的摺疊列 f-*；f-X → 原先第一個交流道 n-X）。
 * 觸發用 dispatchEvent('click')：頁首與左欄控制項此時在視窗外，真實點擊會先把它捲入視窗。
 * 時間以 FakeClock（advanceClock）推進，不以 waitForTimeout 硬等。
 * 每案跑兩種模式：瀏覽器預設（overflow-anchor: auto，Chromium 原生捲動錨定輔助，驗不會與手動補償雙重位移）與
 * 注入 `overflow-anchor: none`（等同 Safari 不支援原生錨定，只靠 useScrollAnchor 補償）。
 */
import type { Page } from '@playwright/test'
import { advanceClock, expect, setFixture, test, useScenario, type ScenarioId } from './helpers/fixture'
import { ApiRoute } from './helpers/apiRoute'
import type { ApiEvent, BoardMessage } from '../src/domain/types'

const AUTO_MS = 60_000
const TOL = 24
const PIN_Y = 120
const enc = encodeURIComponent
/** 國 3 南向 木柵→土城（S3-27：N1 插在 安坑–中和 中段） */
const ROUTE_3S = `/route?hw=3&from=${enc('木柵')}&to=${enc('土城')}`
/** 國 1 南向 汐止→新竹（取消壅塞 → 汐止系統～台北 被摺疊） */
const ROUTE_1 = `/route?hw=1&from=${enc('汐止')}&to=${enc('新竹')}`
/** 國 3 南向 32K 事故（安坑–中和 之間） */
const ACC_32K = '28e99cafcc9b'
/** 國 3 南向 木柵–新店 區間的兩張卡：施工（上）、障礙（下） */
const WORK_3S = 'cd27680b5b69'
const OBS_3S = 'e852f47134df'

/** S3-27 N1：國 3 南向 32.3–33.6K 壅塞（同 helpers/screens.ts AC-P24） */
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

/** 國 1 南向 30–37K 未對應事件的看板訊息（其他看板訊息） */
const EXTRA_MSGS: BoardMessage[] = Array.from({ length: 8 }, (_, i) => ({
  boardId: `CMS-N1-S-${String(30 + i)}.0-M`,
  direction: 'S',
  level: null,
  km: 30 + i,
  text: `測試看板訊息 ${String(i + 1)}`,
  category: 'weather',
  eventId: null,
}))

const anc = (key: string) => `[data-region="vertical-map"] [data-anc="${key}"]`
const card = (id: string) => `[data-region="vertical-map"] article.ev[data-ev="${id}"]`
const vcard = (page: Page, id: string) => page.locator(card(id))
const header = (page: Page) => page.locator('[data-region="result-header"]')
const tag = (page: Page, name: string) => page.locator('[data-region="category-tags"] button', { hasText: name })

/** 兩次 requestAnimationFrame（錨點 restore 在 nextTick＋一次 rAF 後補償） */
async function frames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

interface Pin {
  before: number
  scrollY: number
}

/**
 * 捲動使 sel 頂端位於視窗 y，並確認它是主錨點（前面的錨點下緣都 ≤ 8px）。
 * 事件卡也是錨點（ev-<id>），且卡片欄可懸過下一個節點列：前面的錨點下緣仍 > 8 時再往下捲到它們都 ≤ 8，
 * 此時 sel 頂端在 y − over（over 為補捲量，≥ 0），但其下緣仍在視窗內；以 ±2px 雙邊斷言（scrollTo 被夾住時會紅）。
 */
async function pin(page: Page, sel: string, y = PIN_Y): Promise<Pin> {
  await page.locator(sel).evaluate((el, yy) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - yy), y)
  const over = await page.locator(sel).evaluate((el) => {
    const all = Array.from(document.querySelectorAll('[data-anc]'))
    const o = Math.ceil(Math.max(0, ...all.slice(0, all.indexOf(el)).map((a) => a.getBoundingClientRect().bottom - 8)))
    if (o > 0) window.scrollBy(0, o)
    return o
  })
  await frames(page)
  const info = await page.locator(sel).evaluate((el) => {
    const first = Array.from(document.querySelectorAll('[data-anc]')).find((a) => a.getBoundingClientRect().bottom > 8)
    return { top: el.getBoundingClientRect().top, primary: first === el, scrollY: window.scrollY }
  })
  expect(info.primary, `${sel} 應為主錨點`).toBe(true)
  expect(Math.abs(info.top - (y - over))).toBeLessThanOrEqual(2)
  return { before: info.top, scrollY: info.scrollY }
}

/**
 * 斷言 sel（可為對映後的另一個元素）頂端位移 ≤ 24px，且（預設）scrollY 確有改變。
 * 摺疊列就地展開（§5.3-5(b)）內容長在錨點下方，scrollY 不一定改變，以 moved=false 略過該斷言。
 */
async function expectHeld(page: Page, sel: string, p: Pin, moved = true): Promise<void> {
  await frames(page)
  const { top, scrollY } = await page.locator(sel).evaluate((el) => ({ top: el.getBoundingClientRect().top, scrollY: window.scrollY }))
  expect(Math.abs(top - p.before), `位移 ${String(top - p.before)}px`).toBeLessThanOrEqual(TOL)
  if (moved) expect(scrollY, 'scrollY 應有改變（變動區在錨點上方）').not.toBe(p.scrollY)
}

/**
 * 捲動使 sel 頂端位於視窗 y（y 可為負：視窗頂端落在該元素中段）；不檢查主錨點——
 * 用於視窗頂端落在事件卡或示意下方區塊上的情境（缺陷重現：改前主錨點不是它）。
 */
async function pinTop(page: Page, sel: string, y: number): Promise<Pin> {
  await page.locator(sel).evaluate((el, yy) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - yy), y)
  await frames(page)
  const info = await page.locator(sel).evaluate((el) => ({ top: el.getBoundingClientRect().top, scrollY: window.scrollY }))
  expect(Math.abs(info.top - y), `${sel} 應可捲到視窗 ${String(y)}px`).toBeLessThanOrEqual(2)
  return { before: info.top, scrollY: info.scrollY }
}

/** 等自動／手動更新完成（「更新中」消失） */
async function updated(page: Page): Promise<void> {
  await expect(header(page).getByRole('progressbar', { name: '更新中' })).toHaveCount(0)
}

const MODES = [
  { native: true, suffix: '' },
  { native: false, suffix: ' [overflow-anchor: none]' },
] as const

/**
 * 關閉瀏覽器原生捲動錨定（模擬 Safari）：捲動容器（文件）設 overflow-anchor: none 即停用該容器的原生錨定。
 * 以 CSSOM 設定（不插 <style>，避免違反 CSP style-src）。
 */
async function disableNativeAnchoring(page: Page): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.overflowAnchor = 'none'
      document.body.style.overflowAnchor = 'none'
    })
  })
}

async function openRoute(page: Page, url: string): Promise<void> {
  await page.goto(url)
  await expect(page.locator('[data-region="vertical-map"] [data-anc]').first()).toBeVisible()
}

for (const { native, suffix } of MODES) {
  test.describe(`SC-004 route result keeps the viewport (FR-022)${suffix}`, () => {
    test.beforeEach(async ({ page }) => {
      await setFixture(page, {})
      if (!native) await disableNativeAnchoring(page)
    })

    test('auto update adds N1 above the anchor (S3-27)', async ({ page }) => {
      // 360：n-中和 上方的事件卡須能捲出視窗（主錨點才是 n-中和），文件須有足夠捲動空間
      await page.setViewportSize({ width: 390, height: 360 })
      const api = await ApiRoute.install(page)
      await openRoute(page, ROUTE_3S)
      const p = await pin(page, anc('n-中和'))
      api.addEvent(N1)
      await advanceClock(page, AUTO_MS)
      await expect(vcard(page, N1.id)).toHaveCount(1)
      await updated(page)
      await expectHeld(page, anc('n-中和'), p)
    })

    test('auto update removes a resolved event above the anchor (S3-28)', async ({ page }) => {
      // 360：n-中和 上方的事件卡須能捲出視窗（主錨點才是 n-中和），文件須有足夠捲動空間
      await page.setViewportSize({ width: 390, height: 360 })
      const api = await ApiRoute.install(page)
      await openRoute(page, ROUTE_3S)
      await expect(vcard(page, ACC_32K)).toHaveCount(1)
      const p = await pin(page, anc('n-中和'))
      api.removeEvents(ACC_32K)
      await advanceClock(page, AUTO_MS)
      await expect(vcard(page, ACC_32K)).toHaveCount(0)
      await updated(page)
      await expectHeld(page, anc('n-中和'), p)
    })

    test('manual refresh brings a new event above the anchor', async ({ page }) => {
      // 360：n-中和 上方的事件卡須能捲出視窗（主錨點才是 n-中和），文件須有足夠捲動空間
      await page.setViewportSize({ width: 390, height: 360 })
      const api = await ApiRoute.install(page)
      await openRoute(page, ROUTE_3S)
      const p = await pin(page, anc('n-中和'))
      api.addEvent(N1)
      await header(page).getByRole('button', { name: '重新整理' }).dispatchEvent('click')
      await expect(vcard(page, N1.id)).toHaveCount(1)
      await updated(page)
      await expectHeld(page, anc('n-中和'), p)
    })

    test(`${native ? '@smoke ' : ''}category filter folds interchanges above the anchor (SC-004)`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 640 })
      await openRoute(page, ROUTE_1)
      const p = await pin(page, anc('n-五股'))
      await tag(page, '壅塞').dispatchEvent('click')
      await expect(page.locator(anc('f-汐止系統'))).toHaveCount(1)
      await expectHeld(page, anc('n-五股'), p)
    })

    test('§5.3-5(a) anchor node folded by the filter → the fold row containing it stays put', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 640 })
      await openRoute(page, ROUTE_1)
      const p = await pin(page, anc('n-圓山'))
      await tag(page, '壅塞').dispatchEvent('click')
      await expect(page.locator(anc('n-圓山'))).toHaveCount(0)
      // 含 圓山 的摺疊列（data-names 以「|」分隔）
      const key = await page
        .locator('[data-region="vertical-map"] [data-anc^="f-"]')
        .evaluateAll((els) => els.find((e) => (e as HTMLElement).dataset.names?.split('|').includes('圓山'))?.getAttribute('data-anc') ?? null)
      expect(key).toBe('f-汐止系統')
      await expectHeld(page, anc('f-汐止系統'), p)
    })

    test('§5.3-5(b) fold row at the top unfolds in place: its first interchange stays put and stays in view', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 640 })
      await openRoute(page, ROUTE_1)
      await tag(page, '壅塞').dispatchEvent('click')
      const fold = page.locator(anc('f-汐止系統'))
      await expect(fold).toHaveCount(1)
      // 摺疊列在視窗頂（前一個節點列已捲出視窗，摺疊列為主錨點）
      const p = await pin(page, anc('f-汐止系統'), 24)
      await fold.click()
      await expect(fold).toHaveCount(0)
      await expectHeld(page, anc('n-汐止系統'), p, false)
      for (const name of ['汐止系統', '東湖', '內湖']) await expect(page.locator(anc(`n-${name}`))).toBeInViewport()
    })
  })

  test.describe(`SC-004 viewport top on a card or below the map (FR-022)${suffix}`, () => {
    test.beforeEach(async ({ page }) => {
      await setFixture(page, {})
      if (!native) await disableNativeAnchoring(page)
    })

    // 缺陷 1：視窗頂端落在高卡片欄區間中段（事件卡上）；自動更新在該卡下方、同區間插入新卡。
    // 改前主錨點是下方的 n-中和 → 補償後頂端卡片上移一張卡高。
    test('auto update inserts a card below the top card in the same interval: the top card stays put', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 400 })
      const api = await ApiRoute.install(page)
      await openRoute(page, ROUTE_3S)
      const p = await pinTop(page, card(ACC_32K), -40)
      api.addEvent(N1)
      await advanceClock(page, AUTO_MS)
      await expect(vcard(page, N1.id)).toHaveCount(1)
      await updated(page)
      await expectHeld(page, card(ACC_32K), p, false)
    })

    // 缺陷 1（篩選）：頂端在 木柵–新店 區間第一張卡（施工）中段，取消「障礙」使同區間下方的卡消失。
    test('category filter removes a card below the top card in the same interval: the top card stays put', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 400 })
      await openRoute(page, ROUTE_3S)
      const p = await pinTop(page, card(WORK_3S), -40)
      await tag(page, '障礙').dispatchEvent('click')
      await expect(vcard(page, OBS_3S)).toHaveCount(0)
      await expectHeld(page, card(WORK_3S), p, false)
    })

    // 頂端在 木柵–新店 區間第二張卡（障礙）中段，取消「施工封閉管制」使其上方的卡消失：頂端卡片不動。
    test('category filter removes a card above the top card: the top card stays put', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 400 })
      await openRoute(page, ROUTE_3S)
      const p = await pinTop(page, card(OBS_3S), -40)
      await tag(page, '施工封閉管制').dispatchEvent('click')
      await expect(vcard(page, WORK_3S)).toHaveCount(0)
      await expectHeld(page, card(OBS_3S), p)
    })

    // 缺陷 2：其他看板訊息（示意下方）位於視窗頂端，示意內錨點下緣都 ≤ 8；篩選使示意變矮。
    test('category filter shrinks the map above other-messages at the viewport top: the block stays put', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 400 })
      const api = await ApiRoute.install(page)
      // 加 8 則未對應事件的看板訊息，使其他看板訊息展開後夠高、可捲到視窗頂端
      api.rewriteStatus((r) => (r.highway === '1' ? { ...r, messages: [...r.messages, ...EXTRA_MSGS] } : r))
      await openRoute(page, ROUTE_1)
      const boards = '[data-region="other-messages"]'
      await page.locator(`${boards} .boards-h`).click()
      const p = await pinTop(page, boards, -10)
      await tag(page, '壅塞').dispatchEvent('click')
      await expect(page.locator(anc('f-汐止系統'))).toHaveCount(1)
      await expectHeld(page, boards, p)
    })
  })

  test.describe(`SC-004 ahead result keeps the viewport (FR-022)${suffix}`, () => {
    test.beforeEach(async ({ page }) => {
      if (!native) await disableNativeAnchoring(page)
    })

    test('distance switch inserts interchanges above the car (情境 J, 北向前方往上)', async ({ page }) => {
      const scenario: ScenarioId = 'J'
      await setFixture(page, { geolocation: { scenario, steps: [{ kind: 'along', scenario, dkm: 0, heading: true }] } })
      await useScenario(page, scenario)
      // 520：n-目前位置 上方的事件卡須能捲出視窗（主錨點才是 n-目前位置）
      await page.setViewportSize({ width: 390, height: 520 })
      await page.goto('/ahead')
      await page.getByRole('button', { name: '開始定位' }).click()
      await expect(page).toHaveURL(/\/ahead\/result$/)
      await expect(page.locator(anc('n-目前位置'))).toBeVisible()
      const p = await pin(page, anc('n-目前位置'))
      await page.locator('[data-region="ahead-distance"]').getByRole('button', { name: '10 公里' }).dispatchEvent('click')
      await expect(page.locator(anc('n-新竹系統'))).toHaveCount(1)
      await expectHeld(page, anc('n-目前位置'), p)
    })
    // 缺陷 2（前方）：視窗頂端落在更前方區塊下緣（區塊內的卡已捲出），示意內錨點與卡片下緣都 ≤ 8，
    // 主錨點只剩 r-beyond；切到 10 公里使示意變高。視窗 260 高才捲得到這麼下面。
    test('distance switch grows the map above ahead-beyond at the viewport top: the block stays put', async ({ page }) => {
      const scenario: ScenarioId = 'J'
      await setFixture(page, { geolocation: { scenario, steps: [{ kind: 'along', scenario, dkm: 0, heading: true }] } })
      await useScenario(page, scenario)
      await page.setViewportSize({ width: 390, height: 260 })
      await page.goto('/ahead')
      await page.getByRole('button', { name: '開始定位' }).click()
      await expect(page).toHaveURL(/\/ahead\/result$/)
      await expect(page.locator(anc('n-目前位置'))).toBeVisible()
      const sel = '[data-region="ahead-beyond"]'
      const beyondCard = page.locator(`${sel} article.ev`)
      // 區塊下緣在視窗 16px：卡片下緣 ≤ 8（不是主錨點），區塊下緣 > 8
      const y = await page.locator(sel).evaluate((el) => 16 - el.getBoundingClientRect().height)
      const p = await pinTop(page, sel, y)
      expect((await beyondCard.boundingBox())!.y + (await beyondCard.boundingBox())!.height).toBeLessThanOrEqual(8)
      await page.locator('[data-region="ahead-distance"]').getByRole('button', { name: '10 公里' }).dispatchEvent('click')
      await expect(page.locator(anc('n-新竹系統'))).toHaveCount(1)
      await expectHeld(page, sel, p)
    })
  })
}
