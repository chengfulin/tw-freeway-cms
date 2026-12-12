import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import EventCard from '@/components/EventCard.vue'
import type { ApiEvent } from '@/domain/types'

// US3 R4：EventCard 受控 open、flashKey 重播高亮、animationend 移除高亮 class（FR-039、FR-040）
const EV: ApiEvent = {
  id: 'ev-1',
  category: 'congestion',
  highway: '1',
  direction: 'S',
  level: null,
  kmFrom: 100,
  kmTo: 106,
  nearFrom: '頭份',
  nearTo: '新竹系統',
  summary: '車多壅塞',
  sources: [{ boardId: 'b1', boardDirection: 'S', boardLevel: null, boardKm: 98.5, text: '頭份到新竹 車多' }],
} as ApiEvent

function animationEnd(el: Element, animationName: string): void {
  const e = new Event('animationend', { bubbles: true })
  Object.defineProperty(e, 'animationName', { value: animationName })
  el.dispatchEvent(e)
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('EventCard controlled open', () => {
  it('follows the open prop and only emits toggle when controlled', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1', open: false } })
    const btn = w.get('button.ev-x')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(w.get('ul.src').attributes('hidden')).toBeDefined()

    await btn.trigger('click')
    // 受控：元件不自行展開，只 emit toggle(id)
    expect(w.emitted('toggle')).toEqual([['ev-1']])
    expect(btn.attributes('aria-expanded')).toBe('false')

    await w.setProps({ open: true })
    expect(btn.attributes('aria-expanded')).toBe('true')
    expect(btn.text()).toContain('收合原文')
    expect(w.get('ul.src').attributes('hidden')).toBeUndefined()
  })

  it('falls back to local state when open is not given', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1' } })
    const btn = w.get('button.ev-x')
    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('true')
    expect(w.emitted('toggle')).toEqual([['ev-1']])
  })
})

describe('EventCard flashKey', () => {
  it('does not flash when flashKey is 0 or absent', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1', flashKey: 0 } })
    await flushPromises()
    expect(w.classes()).not.toContain('ev--flash')
  })

  it('adds ev--flash with a positive key and replays when the key increments', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1', flashKey: 1 } })
    await flushPromises()
    expect(w.classes()).toContain('ev--flash')

    animationEnd(w.element, 'ev-flash-data-v-x')
    await nextTick()
    expect(w.classes()).not.toContain('ev--flash')

    // 同一張卡再被點：view 遞增序號 → 重播
    await w.setProps({ flashKey: 2 })
    await flushPromises()
    expect(w.classes()).toContain('ev--flash')
  })

  it('restarts the class (off then on) when the key increments while still flashing', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1', flashKey: 1 } })
    await flushPromises()
    const states: boolean[] = []
    const obs = new MutationObserver(() => states.push(w.element.classList.contains('ev--flash')))
    obs.observe(w.element, { attributes: true, attributeFilter: ['class'] })
    await w.setProps({ flashKey: 2 })
    await flushPromises()
    await Promise.resolve()
    obs.disconnect()
    expect(states).toEqual([false, true])
  })

  it('removes ev--flash on its own animationend but ignores other animations', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1', fresh: true, flashKey: 3 } })
    await flushPromises()
    expect(w.classes()).toEqual(expect.arrayContaining(['ev--fresh', 'ev--flash']))

    // fresh 底色動畫結束不影響高亮
    animationEnd(w.element, 'ev-new-data-v-x')
    await nextTick()
    expect(w.classes()).toContain('ev--flash')

    // scoped keyframes 名稱帶後綴，以 ev-flash 前綴判斷
    animationEnd(w.element, 'ev-flash-data-v-x')
    await nextTick()
    expect(w.classes()).not.toContain('ev--flash')
    expect(w.classes()).toContain('ev--fresh')
  })
})
