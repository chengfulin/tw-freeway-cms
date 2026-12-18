/**
 * US6 語音播報路況摘要（T101）：AC-15、AC-16、AC-17、AC-P1、AC-P2（結論句）、AC-P3、AC-P5、AC-P23（摘要與播報不可按）、
 * AC-P24、AC-P25、AC-P26、AC-S8；FR-049 E2E（播報中切篩選、切距離、離開結果頁 → FakeSpeech 立即記錄 cancel）；
 * S3-19 不支援語音隱藏按鈕與開關、只留摘要文字。
 * 語音以 FakeSpeech（__fixtureControls.speech）記錄 speak／cancel；新增事件以 ApiRoute 改寫 status 回應製造；
 * 時間以 FakeClock 推進（自動更新 60 s）；前方情境以 X-Fixture-Scenario 選定位看板。
 * 003 編號對照（spec US6，T063 改寫、T064 新增）：0.2.0 AC-15/AC-16/AC-17/AC-S8 → v7 AC-18/AC-19/AC-20/AC-P12；
 * 0.2.0 AC-P23（通勤篩選後無事件、全取消）→ v7 US6 情境 6（S3-24、S3-25）；0.2.0 S3-19（不支援語音）→ v7 US6 情境 7（S3-38）；
 * v7 US6 情境 5（雙向汐止↔林口播報，S3-16、S3-37）為 003 新增案例。測試名保留 0.2.0 編號，旁註 003 編號。
 * 003 改寫（E2E 改寫守則、research R-8）：只換縱向改版造成的區塊位置選擇器，改寫處以「0.2.0 us6.spec.ts:<行號>」註解標原行號，斷言數不減。
 */
import type { Page } from '@playwright/test'
import { advanceClock, expect, finishSpeech, setFixture, setGeoSteps, speechLog, test, useScenario, type SpeechLogEntry } from './helpers/fixture'
import { ApiRoute } from './helpers/apiRoute'
import type { ApiEvent } from '../src/domain/types'

const AUTO_MS = 60_000
const enc = encodeURIComponent
const ROUTE_1N = `/route?hw=1&from=${enc('頭份')}&to=${enc('新竹')}`
const ROUTE_1B = `${ROUTE_1N}&both=1`
const ROUTE_XL = `/route?hw=1&from=${enc('汐止')}&to=${enc('林口')}`
/** v7 US6 情境 5 雙向汐止↔林口摘要（逐字＝Prototype S3-16 截圖；北向無事件句在前，南向依播報順序 事故→塞車→障礙） */
const XL_BOTH_SUMMARY =
  '國 1 北向林口到汐止目前沒有狀況。國 1 南向汐止到林口有事故、壅塞、障礙、施工封閉管制、天候。高架 30.5K 五股外側車道有事故。平面 23 到 27K 圓山到三重塞車。平面 35.2K 五股有障礙。'
const COMMUTE = `/route?hw=3&from=${enc('木柵')}&to=${enc('安坑')}`

/** AC-P24 新增的主範圍壅塞（N1，同 tests/fixtures/api-snapshots/status-3-late.json）。 */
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
const N1_SPOKEN = '新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。'

const bar = (page: Page) => page.locator('[data-region="broadcast"]')
const summary = (page: Page) => bar(page).locator('p.bc-sum')
const playBtn = (page: Page) => bar(page).getByRole('button', { name: '播報' })
const stopBtn = (page: Page) => bar(page).getByRole('button', { name: '停止' })
const autoSwitch = (page: Page) => bar(page).getByRole('checkbox', { name: '有新狀況自動播報' })
const tag = (page: Page, c: string) => page.getByRole('group', { name: '類別篩選' }).locator(`button.tag[data-cat="${c}"]`)
// 0.2.0 us6.spec.ts:43 → v7 事件卡在縱向示意內（`[data-region="events"]` 已移除，ui-contracts §3.3；比照 us5.spec.ts:39）
const card = (page: Page, id: string) => page.locator(`[data-region="vertical-map"] article.ev[data-ev="${id}"]`)
const beyond = (page: Page) => page.locator('[data-region="ahead-beyond"]')
const distBtn = (page: Page, km: number) => page.getByRole('group', { name: '前方距離' }).getByRole('button', { name: `${km} 公里` })

const speaks = (log: SpeechLogEntry[]) => log.filter((e) => e.type === 'speak').map((e) => (e.type === 'speak' ? e.text : ''))
const lastEntry = async (page: Page) => (await speechLog(page)).at(-1)

async function openRoute(page: Page, url: string): Promise<void> {
  await page.goto(url)
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

async function locateAhead(page: Page): Promise<void> {
  await page.goto('/ahead')
  await page.getByRole('button', { name: '開始定位' }).click()
  await expect(page).toHaveURL(/\/ahead\/result$/)
  await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
}

async function setupAhead(page: Page, speech: { supported?: boolean } = {}): Promise<void> {
  await setFixture(page, { speech, geolocation: { scenario: 'A', steps: [{ kind: 'along', scenario: 'A', dkm: 0, heading: true }] } })
  await useScenario(page, 'A')
}

test.describe('route result broadcast (S3)', () => {
  test.beforeEach(async ({ page }) => {
    await setFixture(page, {})
  })

  test('UIC broadcast bar: play button, auto switch off by default, label and summary; no nested regions', async ({ page }) => {
    await openRoute(page, ROUTE_1N)
    await expect(bar(page)).toHaveClass(/\bbc\b/)
    await expect(playBtn(page)).toBeEnabled()
    await expect(autoSwitch(page)).not.toBeChecked()
    await expect(bar(page).locator('.bc-l')).toHaveText('播報摘要')
    await expect(bar(page).locator('[data-region]')).toHaveCount(0)
    const left = await page.locator('.res-l > [data-region]').evaluateAll((els) => els.map((e) => e.getAttribute('data-region')))
    // 0.2.0 us6.spec.ts:80 → v7 result-left 只剩類別標籤與播報（`mile-strip` 已刪，ui-contracts §3.1）
    expect(left).toEqual(['category-tags', 'broadcast'])
  })

  test('AC-P3 play speaks exactly the displayed summary and turns into stop (S3-18)', async ({ page }) => {
    await openRoute(page, ROUTE_1N)
    const text = '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹內側車道有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份外側車道封閉。'
    await expect(summary(page)).toHaveText(text)
    await playBtn(page).click()
    await expect(stopBtn(page)).toBeVisible()
    expect(await speechLog(page)).toEqual([{ type: 'speak', text }])
    await finishSpeech(page)
    await expect(playBtn(page)).toBeVisible()
    // 再按播報 → 停止：cancel
    await playBtn(page).click()
    await stopBtn(page).click()
    expect(await lastEntry(page)).toEqual({ type: 'cancel' })
    await expect(playBtn(page)).toBeVisible()
  })

  test('AC-P1 AC-P2 汐止→林口 conclusion lists selected categories in speaking order', async ({ page }) => {
    await openRoute(page, ROUTE_XL)
    const head = '國 1 南向汐止到林口有'
    await expect(summary(page)).toHaveText(new RegExp(`^${head}事故、壅塞、障礙、施工封閉管制、天候。`))
    // 事件句依序：事故、壅塞、障礙（最多三件，播報順序）
    const all = (await summary(page).textContent()) ?? ''
    const body = all.slice(all.indexOf('。') + 1)
    expect(body.indexOf('有事故。')).toBeGreaterThan(-1)
    expect(body.indexOf('有事故。')).toBeLessThan(body.indexOf('塞車。'))
    expect(body.indexOf('塞車。')).toBeLessThan(body.indexOf('有障礙。'))
    expect(body).not.toMatch(/(封閉|管制|施工)。/)
    await tag(page, 'accident').click()
    await expect(summary(page)).toHaveText(new RegExp(`^${head}壅塞、障礙、施工封閉管制、天候。`))
    await tag(page, 'accident').click()
    await tag(page, 'congestion').click()
    await expect(summary(page)).toHaveText(new RegExp(`^${head}事故、障礙、施工封閉管制、天候。`))
    await tag(page, 'congestion').click()
    await expect(summary(page)).toHaveText(all)
  })

  test('AC-P5 both directions summary matches the brief example (S3-07)', async ({ page }) => {
    await openRoute(page, ROUTE_1B)
    await expect(summary(page)).toHaveText(
      '國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹內側車道有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。',
    )
  })

  // 003 v7 US6 情境 5（S3-16、S3-37）：雙向汐止↔林口，摘要依播報順序、分方向各唸，與卡片上下位置無關（FR-032）
  test('v7 US6-5 both directions 汐止↔林口: play then stop, summary in speaking order per direction, not card order (S3-16, S3-37)', async ({ page }) => {
    await openRoute(page, `${ROUTE_XL}&both=1`)
    const text = XL_BOTH_SUMMARY
    // 摘要顯示於按鈕旁（同一個 broadcast 區、左欄）
    await expect(page.locator('[data-region="result-left"] [data-region="broadcast"] p.bc-sum')).toHaveText(text)
    // 卡片上下位置（依里程）為壅塞→事故→障礙，與播報順序（事故→塞車→障礙）不同
    // EventCard 類別 class 為 ev--<categoryMeta key>：acc 事故、obs 障礙、jam 壅塞、con 施工封閉管制、wx 天候
    const cats = ['acc', 'obs', 'jam', 'con', 'wx']
    const order = await page.locator('[data-region="vertical-map"] article.ev').evaluateAll((els, cs) =>
      els
        .map((e) => ({ top: e.getBoundingClientRect().top, cat: cs.find((c) => e.classList.contains(`ev--${c}`)) }))
        .sort((a, b) => a.top - b.top)
        .map((x) => x.cat), cats)
    expect(order).toEqual(['jam', 'acc', 'obs', 'con', 'wx'])
    await playBtn(page).click()
    await expect(stopBtn(page)).toBeVisible()
    expect(await speechLog(page)).toEqual([{ type: 'speak', text }])
    await expect(summary(page)).toHaveText(text)
    await stopBtn(page).click()
    expect(await lastEntry(page)).toEqual({ type: 'cancel' })
    await expect(playBtn(page)).toBeVisible()
    await expect(summary(page)).toHaveText(text)
  })

  // 003 v7 US6 情境 6（S3-24、S3-25）；0.2.0 AC-P23
  test('AC-P23 commute: filtered-empty summary, play disabled when none selected, restored by select-all', async ({ page }) => {
    await openRoute(page, COMMUTE)
    await tag(page, 'obstacle').click()
    await tag(page, 'work').click()
    await expect(summary(page)).toHaveText('國 3 南向木柵到安坑，篩選的類別目前沒有狀況。')
    await expect(playBtn(page)).toBeEnabled()
    for (const c of ['accident', 'congestion', 'weather']) await tag(page, c).click()
    await expect(playBtn(page)).toBeDisabled()
    // 0.2.0 us6.spec.ts:134 → v7 單一 none-selected 內的「全選」（FR-031；比照 us5.spec.ts:160）
    await page.locator('[data-region="none-selected"]').getByRole('button', { name: '全選' }).click()
    await expect(playBtn(page)).toBeEnabled()
    await expect(summary(page)).toHaveText('國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店路肩有障礙。20 到 22K 木柵內側車道施工。')
  })

  test('FR-049 filter change while speaking cancels immediately', async ({ page }) => {
    await openRoute(page, ROUTE_1N)
    await playBtn(page).click()
    await expect(stopBtn(page)).toBeVisible()
    await tag(page, 'work').click()
    expect(await lastEntry(page)).toEqual({ type: 'cancel' })
    await expect(playBtn(page)).toBeVisible()
  })

  test('FR-049 leaving the result page while speaking cancels immediately', async ({ page }) => {
    await openRoute(page, ROUTE_1N)
    await playBtn(page).click()
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await expect(page).toHaveURL(/\/$/)
    expect(await lastEntry(page)).toEqual({ type: 'cancel' })
  })

  // 003 v7 AC-19、AC-20（路段）；0.2.0 AC-16
  test('AC-16 route auto speak for a new main-range event; manual refresh does not speak', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await openRoute(page, COMMUTE)
    await autoSwitch(page).check()
    api.addEvent({ ...N1, id: 'e2e-route-jam', kmFrom: 30, kmTo: 31, nearFrom: '新店', nearTo: '安坑', segments: [{ kmFrom: 30, kmTo: 31, nearFrom: '新店', nearTo: '安坑' }] })
    await page.locator('[data-region="result-header"]').getByRole('button', { name: '重新整理' }).click()
    await expect(card(page, 'e2e-route-jam')).toHaveCount(1)
    expect(speaks(await speechLog(page))).toEqual([])
    api.clearRewrites().addEvent({ ...N1, id: 'e2e-route-jam2', kmFrom: 28, kmTo: 29, nearFrom: '新店', nearTo: null, segments: [{ kmFrom: 28, kmTo: 29, nearFrom: '新店', nearTo: null }] })
    await advanceClock(page, AUTO_MS)
    await expect.poll(async () => speaks(await speechLog(page))).toEqual(['新狀況，28 到 29K 新店塞車。'])
    await expect(summary(page)).toHaveText('新狀況，28 到 29K 新店塞車。')
    await expect(stopBtn(page)).toBeVisible()
  })
})

// 003 v7 US6 情境 7（S3-38）；0.2.0 S3-19
test.describe('S3-19 speech unsupported', () => {
  test('route: play and auto switch hidden, summary only', async ({ page }) => {
    await setFixture(page, { speech: { supported: false } })
    await openRoute(page, ROUTE_1N)
    await expect(summary(page)).toHaveText(/^國 1 北向頭份到新竹有事故/)
    await expect(bar(page).getByRole('button')).toHaveCount(0)
    await expect(bar(page).getByRole('checkbox')).toHaveCount(0)
    await expect(bar(page).locator('.bc-l')).toHaveText('播報摘要')
  })

  test('ahead: play and auto switch hidden', async ({ page }) => {
    await setupAhead(page, { supported: false })
    await locateAhead(page)
    await expect(summary(page)).toHaveText(/^前方 1 公里有事故。/)
    await expect(bar(page).getByRole('button')).toHaveCount(0)
    await expect(bar(page).getByRole('checkbox')).toHaveCount(0)
  })
})

test.describe('ahead result broadcast (S4)', () => {
  test.beforeEach(async ({ page }) => {
    await setupAhead(page)
  })

  // 003 v7 AC-18（S4-04）；0.2.0 AC-15
  test('AC-15 3 km: play speaks 前方 3 公里有事故。 first and turns into stop (S4-02)', async ({ page }) => {
    await locateAhead(page)
    await distBtn(page, 3).click()
    await expect(summary(page)).toHaveText(/^前方 3 公里有事故。/)
    await playBtn(page).click()
    await expect(stopBtn(page)).toBeVisible()
    const said = speaks(await speechLog(page))
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/^前方 3 公里有事故。/)
    expect(said[0]).toBe(await summary(page).textContent())
  })

  test('AC-P6 full summary for 1 / 10 / 3 km (S4-01, S4-03; E10 39 到 41K per D-8)', async ({ page }) => {
    await locateAhead(page)
    await expect(summary(page)).toHaveText('前方 1 公里有事故。前方不到 1 公里，32K 安坑外側車道有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。')
    await distBtn(page, 10).click()
    await expect(summary(page)).toHaveText('前方 10 公里有事故、壅塞。前方不到 1 公里，32K 安坑外側車道有事故。再 8 公里，39 到 41K 中和到土城塞車。')
    await distBtn(page, 3).click()
    await expect(summary(page)).toHaveText('前方 3 公里有事故。前方不到 1 公里，32K 安坑外側車道有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。')
  })

  test('AC-P26 switching distance while speaking stops immediately (S4-03)', async ({ page }) => {
    await locateAhead(page)
    await playBtn(page).click()
    await expect(stopBtn(page)).toBeVisible()
    await distBtn(page, 3).click()
    expect(await lastEntry(page)).toEqual({ type: 'cancel' })
    await expect(playBtn(page)).toBeVisible()
  })

  test('FR-049 filter change while speaking cancels immediately (ahead)', async ({ page }) => {
    await locateAhead(page)
    await playBtn(page).click()
    await tag(page, 'accident').click()
    expect(await lastEntry(page)).toEqual({ type: 'cancel' })
    await expect(playBtn(page)).toBeVisible()
  })

  // 003 v7 AC-19（S4-07）；0.2.0 AC-16 AC-P24
  test('AC-16 AC-P24 auto update adds main-range congestion: fresh card, spoken, summary, stop (S4-05)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await locateAhead(page)
    await autoSwitch(page).check()
    api.addEvent(N1)
    await setGeoSteps(page, [{ kind: 'along', dkm: 0.2 }])
    await advanceClock(page, AUTO_MS)
    await expect(card(page, N1.id)).toHaveClass(/ev--fresh/)
    await expect.poll(async () => speaks(await speechLog(page))).toEqual([N1_SPOKEN])
    await expect(summary(page)).toHaveText(N1_SPOKEN)
    await expect(stopBtn(page)).toBeVisible()
    // 唸完後摘要維持「新狀況，…」，直到距離變更
    await finishSpeech(page)
    await expect(playBtn(page)).toBeVisible()
    await expect(summary(page)).toHaveText(N1_SPOKEN)
    await distBtn(page, 3).click()
    await expect(summary(page)).toHaveText(/^前方 3 公里有事故、壅塞。/)
  })

  test('FR-048 新狀況 summary is cleared by filter change and by next update', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await locateAhead(page)
    await autoSwitch(page).check()
    api.addEvent(N1)
    await setGeoSteps(page, [{ kind: 'along', dkm: 0.2 }])
    await advanceClock(page, AUTO_MS)
    await expect(summary(page)).toHaveText(N1_SPOKEN)
    await finishSpeech(page)
    await advanceClock(page, AUTO_MS)
    await expect(summary(page)).toHaveText(/^前方 1 公里有事故、壅塞。/)
    expect(speaks(await speechLog(page))).toEqual([N1_SPOKEN])
    // 再來一則新事件 → 新狀況；切篩選即清除
    api.addEvent({ ...N1, id: 'e2e-jam-2', kmFrom: 32.1, kmTo: 32.2, nearFrom: '安坑', nearTo: null, segments: [{ kmFrom: 32.1, kmTo: 32.2, nearFrom: '安坑', nearTo: null }] })
    await advanceClock(page, AUTO_MS)
    await expect(summary(page)).toHaveText(/^新狀況，/)
    await tag(page, 'obstacle').click()
    await expect(summary(page)).toHaveText(/^前方 1 公里有事故、壅塞。/)
  })

  // 003 v7 AC-20；0.2.0 AC-17 AC-P25
  test('AC-17 AC-P25 manual refresh with a new congestion: fresh card, not spoken', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await locateAhead(page)
    await autoSwitch(page).check()
    api.addEvent(N1)
    await setGeoSteps(page, [{ kind: 'along', dkm: 0.2 }])
    await page.locator('[data-region="result-header"]').getByRole('button', { name: '重新整理' }).click()
    await expect(card(page, N1.id)).toHaveClass(/ev--fresh/)
    expect(speaks(await speechLog(page))).toEqual([])
    await expect(summary(page)).toHaveText(/^前方 1 公里有事故、壅塞。/)
  })

  test('FR-048 new event beyond the main range or of a deselected category is not spoken', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await locateAhead(page)
    await autoSwitch(page).check()
    // 位置不動：32.3K 距 1.1 公里 → 更前方
    api.addEvent(N1)
    await advanceClock(page, AUTO_MS)
    await expect(beyond(page).locator(`article[data-ev="${N1.id}"]`)).toHaveCount(1)
    expect(speaks(await speechLog(page))).toEqual([])
    // 前進進入主範圍，但壅塞未選
    await tag(page, 'congestion').click()
    await setGeoSteps(page, [{ kind: 'along', dkm: 0.2 }])
    await advanceClock(page, AUTO_MS)
    await expect(page.getByRole('heading', { level: 2 })).toContainText('約 31.4K')
    expect(speaks(await speechLog(page))).toEqual([])
  })

  test('FR-048 auto switch is shared between route and ahead and kept after leaving', async ({ page }) => {
    await openRoute(page, COMMUTE)
    await expect(autoSwitch(page)).not.toBeChecked()
    await autoSwitch(page).check()
    // 離開結果頁再重查：不重置
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.locator('[data-region="result-grid"]')).toBeVisible()
    await expect(autoSwitch(page)).toBeChecked()
    // 前方結果頁共用同一開關
    await page.getByRole('button', { name: '← 修改查詢' }).click()
    await page.getByRole('tab', { name: '前方路況' }).click()
    await page.getByRole('button', { name: '開始定位' }).click()
    await expect(page).toHaveURL(/\/ahead\/result$/)
    await expect(autoSwitch(page)).toBeChecked()
  })

  // 003 v7 AC-P12（S2-11）；0.2.0 AC-S8。v7 補「再到 S3 查國 3 木柵→土城，自動播報開關仍為開」
  test('AC-S8 end ahead while speaking: cancel immediately, no further auto speak; S3 auto switch stays on (v7 AC-P12)', async ({ page }) => {
    const api = await ApiRoute.install(page)
    await locateAhead(page)
    await autoSwitch(page).check()
    await playBtn(page).click()
    await expect(stopBtn(page)).toBeVisible()
    await page.getByRole('button', { name: '← 結束前方路況' }).click()
    await expect(page).toHaveURL(/\/ahead$/)
    expect(await lastEntry(page)).toEqual({ type: 'cancel' })
    const before = (await speechLog(page)).length
    api.addEvent(N1)
    await setGeoSteps(page, [{ kind: 'along', dkm: 0.2 }])
    await advanceClock(page, AUTO_MS * 2)
    await expect(page.getByRole('button', { name: '開始定位' })).toBeVisible()
    expect((await speechLog(page)).length).toBe(before)
    // v7 AC-P12：再到 S3 查國 3 木柵→土城（站內切換，不重載頁面），自動播報開關仍為開（路段與前方共用，不重置）
    await page.getByRole('tab', { name: '路段查詢' }).click()
    await page.getByLabel('國道', { exact: true }).selectOption({ label: '國道 3 號' })
    await page.getByLabel('起點交流道').selectOption({ label: '木柵' })
    await page.getByLabel('終點交流道').selectOption({ label: '土城' })
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('國 3 南向 木柵→土城')
    await expect(autoSwitch(page)).toBeChecked()
  })
})
