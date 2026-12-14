import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { bannerText, useResultUi } from '@/composables/useEventCards'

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
