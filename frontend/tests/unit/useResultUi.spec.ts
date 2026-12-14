import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { bannerText, useResultUi } from '@/composables/useEventCards'
import { aheadView } from '@/domain/ahead'
import { makePosition } from '@/domain/locateMachine'
import { verticalLayout, type FoldRow, type NodeRow } from '@/domain/vertical'
import type { AheadKm, Category, Highway } from '@/domain/types'

// 003 T012：結果頁展開狀態 ResultUiState（data-model §4；FR-017、FR-025、FR-026）
// 取代 useEventCards.spec.ts（US3 R1 原案例全部保留於「0.2.0 原案例」區塊）
function setup() {
  const events = shallowRef<{ id: string }[] | null>(null)
  const freshIds = shallowRef<string[]>([])
  const scope = effectScope()
  const ui = scope.run(() =>
    useResultUi({
      events: () => events.value,
      freshIds: () => freshIds.value,
      cardSelector: (id, zone) => `.zone[data-direction="${zone ?? ''}"] .ev[data-ev="${id}"]`,
    }),
  )!
  return { events, freshIds, ui, scope }
}

/** 以 mock getBoundingClientRect 把元素放在視窗座標 top 處（高 h）；jsdom 版面全為 0 */
function placeAt(el: Element, top: number, h = 100): void {
  el.getBoundingClientRect = () => ({ top, bottom: top + h, left: 0, right: 100, x: 0, y: top, width: 100, height: h, toJSON: () => ({}) }) as DOMRect
}

describe('useResultUi：0.2.0 原案例（useEventCards.spec.ts）', () => {
  it('keeps expanded ids across updates and drops vanished events', async () => {
    const { events, ui, scope } = setup()
    events.value = [{ id: 'a' }, { id: 'b' }]
    await nextTick()
    ui.toggle('a')
    ui.toggle('b')
    events.value = [{ id: 'a' }]
    await nextTick()
    expect([...ui.expandedCards.value]).toEqual(['a'])
    // 非 ready（null）不清空
    events.value = null
    await nextTick()
    expect([...ui.expandedCards.value]).toEqual(['a'])
    scope.stop()
  })

  it('flashKey increments per select and is scoped to the zone', async () => {
    // jsdom 無 CSS.escape
    vi.stubGlobal('CSS', { escape: (v: string) => v })
    const { ui, scope } = setup()
    const card = document.createElement('div')
    card.innerHTML = '<div class="zone" data-direction="S"><article class="ev" data-ev="x"></article></div>'
    const target = card.querySelector('article')!
    target.scrollIntoView = vi.fn()
    // 003 T044：卡片未完整在視窗內才捲動——此處卡片在視窗下方（入鏡判斷另見「點色段捲動」區塊）
    placeAt(target, 2000)
    ui.root.value = card
    await ui.select('x', 'S')
    expect(ui.expandedCards.value.has('x')).toBe(true)
    expect(ui.flashKey('x', 'S')).toBe(1)
    expect(ui.flashKey('x', 'N')).toBe(0)
    expect(ui.flashKey('y', 'S')).toBe(0)
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1)
    await ui.select('x', 'S')
    expect(ui.flashKey('x', 'S')).toBe(2)
    ui.reset()
    expect(ui.flashKey('x', 'S')).toBe(0)
    expect(ui.expandedCards.value.size).toBe(0)
    scope.stop()
    vi.unstubAllGlobals()
  })

  it('fresh mirrors freshIds', () => {
    const { freshIds, ui, scope } = setup()
    freshIds.value = ['n1']
    expect(ui.fresh.value.has('n1')).toBe(true)
    scope.stop()
  })

  it('bannerText', () => {
    expect(bannerText({ tone: 'fail', minutes: 3 })).toBe('更新失敗，顯示 3 分鐘前的資料')
    expect(bannerText({ tone: 'warn', minutes: 0 })).toBe('資料可能過舊')
  })
})

/** 準備一個「已展開卡 a、b，已展開摺疊名稱 X、Y，其他看板訊息已展開」的狀態 */
async function opened() {
  const s = setup()
  s.events.value = [{ id: 'a' }, { id: 'b' }]
  await nextTick()
  s.ui.toggle('a')
  s.ui.toggle('b')
  s.ui.openFold(['X', 'Y'])
  s.ui.boardsOpen.value = true
  return s
}

describe('useResultUi：data-model §4 保留／重設表', () => {
  it('初始：全部收合、boardsOpen=false、無高亮', () => {
    const { ui, scope } = setup()
    expect(ui.expandedCards.value.size).toBe(0)
    expect(ui.foldOpen.value.size).toBe(0)
    expect(ui.boardsOpen.value).toBe(false)
    expect(ui.highlighted.value).toBeNull()
    scope.stop()
  })

  it('openFold 加入該列全部名稱，只增不減（FR-017）', () => {
    const { ui, scope } = setup()
    ui.openFold(['A', 'B'])
    ui.openFold(['C'])
    ui.openFold([])
    expect([...ui.foldOpen.value]).toEqual(['A', 'B', 'C'])
    scope.stop()
  })

  it('自動更新／手動重新整理成功：expandedCards 去掉已消失事件，foldOpen、boardsOpen 保留', async () => {
    const { events, ui, scope } = await opened()
    // 新資料：b 已解除、c 新出現
    events.value = [{ id: 'a' }, { id: 'c' }]
    await nextTick()
    expect([...ui.expandedCards.value]).toEqual(['a'])
    expect([...ui.foldOpen.value]).toEqual(['X', 'Y'])
    expect(ui.boardsOpen.value).toBe(true)
    scope.stop()
  })

  it('更新失敗（沿用上次資料，事件不變）：三項皆保留', async () => {
    const { events, ui, scope } = await opened()
    events.value = [...events.value!] // 新陣列、同內容（失敗沿用上次快照）
    await nextTick()
    expect([...ui.expandedCards.value]).toEqual(['a', 'b'])
    expect([...ui.foldOpen.value]).toEqual(['X', 'Y'])
    expect(ui.boardsOpen.value).toBe(true)
    scope.stop()
  })

  it('其他看板訊息 0 則（區塊隱藏）時值不變，再出現時沿用（FR-025）', async () => {
    const { events, ui, scope } = await opened()
    events.value = [{ id: 'a' }] // 看板訊息數不影響 boardsOpen
    await nextTick()
    expect(ui.boardsOpen.value).toBe(true)
    events.value = [{ id: 'a' }, { id: 'b' }]
    await nextTick()
    expect(ui.boardsOpen.value).toBe(true)
    scope.stop()
  })

  it('類別篩選、前方距離切換（資料事件不變）：三項皆保留（FR-026；AC-U2 摺疊保持展開）', async () => {
    const { ui, scope } = await opened()
    // 篩選與距離只改 view 的取件，不改 events() 來源；不呼叫 reset
    await nextTick()
    expect([...ui.expandedCards.value]).toEqual(['a', 'b'])
    expect([...ui.foldOpen.value]).toEqual(['X', 'Y'])
    expect(ui.boardsOpen.value).toBe(true)
    scope.stop()
  })

  it('重新查詢（按查詢、點常用路段、按重試）：reset 清空且 boardsOpen=false', async () => {
    vi.stubGlobal('CSS', { escape: (v: string) => v })
    const { ui, scope } = await opened()
    await ui.select('a')
    expect(ui.highlighted.value).toBe('a')
    ui.reset()
    expect(ui.expandedCards.value.size).toBe(0)
    expect(ui.foldOpen.value.size).toBe(0)
    expect(ui.boardsOpen.value).toBe(false)
    expect(ui.highlighted.value).toBeNull()
    scope.stop()
    vi.unstubAllGlobals()
  })

  it('離開結果頁：重新建立時為初始狀態（清空、boardsOpen=false）', async () => {
    const first = await opened()
    first.scope.stop()
    const { ui, scope } = setup()
    expect(ui.expandedCards.value.size).toBe(0)
    expect(ui.foldOpen.value.size).toBe(0)
    expect(ui.boardsOpen.value).toBe(false)
    scope.stop()
  })

  it('highlighted 為最近一次點色段的卡 id', async () => {
    vi.stubGlobal('CSS', { escape: (v: string) => v })
    const { ui, scope } = setup()
    await ui.select('x', 'S')
    expect(ui.highlighted.value).toBe('x')
    await ui.select('y', 'N')
    expect(ui.highlighted.value).toBe('y')
    scope.stop()
    vi.unstubAllGlobals()
  })
})

describe('點色段捲動：卡片未完整在視窗內才 scrollIntoView（003 T044；FR-021，S3-03、S4-02）', () => {
  /** root 內放 n 張同 id 卡（雙向同 id 兩張），各自指定視窗座標 top */
  function cardsAt(ui: ReturnType<typeof setup>['ui'], tops: number[]): HTMLElement[] {
    const root = document.createElement('div')
    root.innerHTML = '<div class="zone" data-direction="">' + tops.map(() => '<article class="ev" data-ev="x"></article>').join('') + '</div>'
    const els = Array.from(root.querySelectorAll<HTMLElement>('article'))
    els.forEach((el, i) => {
      el.scrollIntoView = vi.fn()
      placeAt(el, tops[i]!)
    })
    ui.root.value = root
    return els
  }

  it('已完整在視窗內：不捲動，但仍展開並高亮', async () => {
    vi.stubGlobal('CSS', { escape: (v: string) => v })
    const { ui, scope } = setup()
    const [el] = cardsAt(ui, [200])
    await ui.select('x')
    expect(el!.scrollIntoView).not.toHaveBeenCalled()
    expect(ui.expandedCards.value.has('x')).toBe(true)
    expect(ui.flashKey('x')).toBe(1)
    scope.stop()
    vi.unstubAllGlobals()
  })

  it('下緣超出視窗（bottom > innerHeight）或上緣在視窗上方（top < 0）：捲動到該卡', async () => {
    vi.stubGlobal('CSS', { escape: (v: string) => v })
    const { ui, scope } = setup()
    const [below] = cardsAt(ui, [window.innerHeight - 50])
    await ui.select('x')
    expect(below!.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(below!.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    const [above] = cardsAt(ui, [-10])
    await ui.select('x')
    expect(above!.scrollIntoView).toHaveBeenCalledTimes(1)
    scope.stop()
    vi.unstubAllGlobals()
  })

  it('雙向同 id 兩張卡：皆高亮（不分區）；只捲動第一張未入鏡的卡，全部入鏡則不捲', async () => {
    vi.stubGlobal('CSS', { escape: (v: string) => v })
    const { ui, scope } = setup()
    const [inView, outOfView] = cardsAt(ui, [100, 3000])
    await ui.select('x')
    expect(inView!.scrollIntoView).not.toHaveBeenCalled()
    expect(outOfView!.scrollIntoView).toHaveBeenCalledTimes(1)
    // view 不傳 zone：同 id 的每張卡 flashKey 相同（皆 flash）
    expect(ui.flashKey('x')).toBe(1)
    const both = cardsAt(ui, [100, 300])
    await ui.select('x')
    expect(ui.flashKey('x')).toBe(2)
    for (const el of both) expect(el.scrollIntoView).not.toHaveBeenCalled()
    scope.stop()
    vi.unstubAllGlobals()
  })
})

describe('AC-U2 切換前方距離後已展開的交流道保持展開（003 T041；FR-017）', () => {
  // 合成國道：每 1 公里一個交流道、無事件 → 前方 5／10 公里內的中段交流道會被摺疊（Prototype 假資料 10 公里內無摺疊列，HO AC-U2）
  const H: Highway = {
    id: '3', label: '國道 3 號', shortLabel: '國 3', directions: ['N', 'S'], incDirection: 'S',
    minKm: 0, maxKm: 40, interchanges: Array.from({ length: 41 }, (_, k) => ({ name: `I${k}`, km: k })), elevatedRanges: [],
  }
  const ALL = new Set<Category>(['accident', 'obstacle', 'congestion', 'work', 'weather'])
  const snap = { highway: '3' as const, dataTime: new Date('2026-12-12T08:43:00+08:00'), events: [], messages: [] }
  const pos = makePosition(H, 'S', 0)
  /** 與 AheadResultView 相同的接線：aheadView → verticalLayout（foldOpen 取自 useResultUi） */
  function layout(ui: ReturnType<typeof setup>['ui'], km: AheadKm) {
    const v = aheadView(snap, pos, km, ALL, H)
    const vm = verticalLayout({ hw: H, axis: v.axis, lanes: v.lanes, items: v.items, emptyByDir: v.emptyByDir, foldOpen: ui.foldOpen.value, fresh: ui.fresh.value, narrowDual: false })
    return {
      folds: vm.rows.filter((r): r is FoldRow => r.kind === 'fold'),
      shown: vm.rows.filter((r): r is NodeRow => r.kind === 'node').map((r) => r.node.name),
    }
  }

  it('5 公里展開摺疊列 → 切 10 公里 → 切回 5 公里：已展開的交流道仍顯示、不再被摺入', async () => {
    const { events, ui, scope } = setup()
    events.value = snap.events
    await nextTick()
    const at5 = layout(ui, 5)
    expect(at5.folds).toHaveLength(1)
    const opened = at5.folds[0]!.names
    expect(opened.length).toBeGreaterThanOrEqual(3)
    ui.openFold(opened)
    expect(layout(ui, 5).folds).toHaveLength(0)
    // 切 10 公里：events() 來源不變（距離只改 view 取件），useResultUi 不重設
    await nextTick()
    const at10 = layout(ui, 10)
    for (const n of opened) expect(at10.shown).toContain(n)
    expect(at10.folds.flatMap((f) => f.names).filter((n) => opened.includes(n))).toEqual([])
    expect(at10.folds.length).toBeGreaterThan(0) // 未展開過的範圍仍摺疊（鑑別：不是因為全部攤開）
    const back5 = layout(ui, 5)
    expect(back5.folds).toHaveLength(0)
    for (const n of opened) expect(back5.shown).toContain(n)
    scope.stop()
  })
})
