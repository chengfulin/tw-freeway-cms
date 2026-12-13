import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { bannerText, useEventCards } from '@/composables/useEventCards'

// US3 R1：結果頁事件卡共用狀態（展開保留、高亮序號依分區、橫幅文案）
function setup() {
  const events = shallowRef<{ id: string }[] | null>(null)
  const freshIds = shallowRef<string[]>([])
  const scope = effectScope()
  const cards = scope.run(() =>
    useEventCards({
      events: () => events.value,
      freshIds: () => freshIds.value,
      cardSelector: (id, zone) => `.zone[data-direction="${zone ?? ''}"] .ev[data-ev="${id}"]`,
    }),
  )!
  return { events, freshIds, cards, scope }
}

describe('useEventCards', () => {
  it('keeps expanded ids across updates and drops vanished events', async () => {
    const { events, cards, scope } = setup()
    events.value = [{ id: 'a' }, { id: 'b' }]
    await nextTick()
    cards.toggle('a')
    cards.toggle('b')
    events.value = [{ id: 'a' }]
    await nextTick()
    expect([...cards.expanded.value]).toEqual(['a'])
    // 非 ready（null）不清空
    events.value = null
    await nextTick()
    expect([...cards.expanded.value]).toEqual(['a'])
    scope.stop()
  })

  it('flashKey increments per select and is scoped to the zone', async () => {
    // jsdom 無 CSS.escape
    vi.stubGlobal('CSS', { escape: (v: string) => v })
    const { cards, scope } = setup()
    const card = document.createElement('div')
    card.innerHTML = '<div class="zone" data-direction="S"><article class="ev" data-ev="x"></article></div>'
    const target = card.querySelector('article')!
    target.scrollIntoView = vi.fn()
    cards.root.value = card
    await cards.select('x', 'S')
    expect(cards.expanded.value.has('x')).toBe(true)
    expect(cards.flashKey('x', 'S')).toBe(1)
    expect(cards.flashKey('x', 'N')).toBe(0)
    expect(cards.flashKey('y', 'S')).toBe(0)
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1)
    await cards.select('x', 'S')
    expect(cards.flashKey('x', 'S')).toBe(2)
    cards.reset()
    expect(cards.flashKey('x', 'S')).toBe(0)
    expect(cards.expanded.value.size).toBe(0)
    scope.stop()
    vi.unstubAllGlobals()
  })

  it('fresh mirrors freshIds', () => {
    const { freshIds, cards, scope } = setup()
    freshIds.value = ['n1']
    expect(cards.fresh.value.has('n1')).toBe(true)
    scope.stop()
  })

  it('bannerText', () => {
    expect(bannerText({ tone: 'fail', minutes: 3 })).toBe('更新失敗，顯示 3 分鐘前的資料')
    expect(bannerText({ tone: 'warn', minutes: 0 })).toBe('資料可能過舊')
  })
})
