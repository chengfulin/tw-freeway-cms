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
    expect(btn.attributes('aria-label')).toBe('收合原文')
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

// T021：variant 與收合／展開內容（ui-contracts §3.4；FR-002、FR-020、AC-U5）
const MULTI: ApiEvent = {
  ...EV,
  id: 'ev-2',
  level: 'surface',
  sources: [
    { boardId: 'b1', boardDirection: 'S', boardLevel: null, boardKm: 98.5, text: '頭份到新竹 車多' },
    { boardId: 'b2', boardDirection: 'S', boardLevel: null, boardKm: 108.5, text: '新竹 車多' },
  ],
} as ApiEvent

describe('EventCard variant beside (FR-002, FR-020)', () => {
  it('collapsed: category, layer, dirtag, "n 面看板", distance, summary; no position, no sources', () => {
    const w = mount(EventCard, {
      props: { event: MULTI, shortLabel: '國 1', open: false, dirTag: '南向', distanceText: '前方 0.8 公里' },
    })
    expect(w.classes()).toContain('ev--beside')
    expect(w.classes()).not.toContain('open')
    expect(w.classes()).toContain('dual')
    expect(w.get('.ev-cat').text()).toBe('壅塞')
    expect(w.get('.lyr').text()).toBe('平面')
    expect(w.get('.dirtag').text()).toBe('南向')
    expect(w.get('.nb').text()).toBe('2 面看板')
    expect(w.get('.dist').text()).toBe('前方 0.8 公里')
    expect(w.get('.ev-sum').text()).toBe('車多壅塞')
    expect(w.find('.ev-pos').exists()).toBe(false)
    expect(w.text()).not.toContain('100–106K')
    expect(w.get('ul.src').attributes('hidden')).toBeDefined()
  })

  it('expanded: adds position and sources, keeps "n 面看板"', () => {
    const w = mount(EventCard, { props: { event: MULTI, shortLabel: '國 1', open: true } })
    expect(w.classes()).toContain('open')
    expect(w.get('.ev-pos').text()).toBe('100–106K（頭份–新竹系統）')
    expect(w.get('.nb').text()).toBe('2 面看板')
    expect(w.get('ul.src').attributes('hidden')).toBeUndefined()
    const li = w.findAll('ul.src li')
    expect(li).toHaveLength(2)
    expect(li[0]!.get('.bpos').text()).toBe('國 1 南向 98.5K')
    expect(li[0]!.text()).toBe('國 1 南向 98.5K頭份到新竹 車多')
  })

  it('single board: no "n 面看板" collapsed or expanded; no dirtag when not given', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1', open: false } })
    expect(w.find('.nb').exists()).toBe(false)
    expect(w.find('.dirtag').exists()).toBe(false)
    expect(w.classes()).not.toContain('dual')
    await w.setProps({ open: true })
    expect(w.find('.nb').exists()).toBe(false)
  })

  it('expand button: chevron only, aria-label and aria-expanded in sync', async () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1' } })
    const btn = w.get('button.ev-x')
    expect(btn.text()).toBe('')
    expect(btn.find('svg').exists()).toBe(true)
    expect(btn.attributes('aria-label')).toBe('展開原文')
    expect(btn.attributes('aria-expanded')).toBe('false')
    await btn.trigger('click')
    expect(btn.attributes('aria-label')).toBe('收合原文')
    expect(btn.attributes('aria-expanded')).toBe('true')
    expect(w.get('.ev-pos').text()).toBe('100–106K（頭份–新竹系統）')
    await btn.trigger('click')
    expect(btn.attributes('aria-label')).toBe('展開原文')
    expect(w.find('.ev-pos').exists()).toBe(false)
  })
})

describe('EventCard variant beyond (FR-002, AC-U5)', () => {
  it('collapsed already shows position, "n 面看板" and distance; sources only when open', async () => {
    const w = mount(EventCard, {
      props: { event: MULTI, shortLabel: '國 1', variant: 'beyond', open: false, distanceText: '前方 8 公里' },
    })
    expect(w.classes()).toContain('ev--beyond')
    expect(w.get('.ev-pos').text()).toBe('100–106K（頭份–新竹系統）')
    expect(w.get('.nb').text()).toBe('2 面看板')
    expect(w.get('.dist').text()).toBe('前方 8 公里')
    expect(w.get('ul.src').attributes('hidden')).toBeDefined()
    await w.setProps({ open: true })
    expect(w.get('ul.src').attributes('hidden')).toBeUndefined()
  })

  it('single board merged card shows no "n 面看板"', () => {
    const w = mount(EventCard, { props: { event: EV, shortLabel: '國 1', variant: 'beyond' } })
    expect(w.find('.nb').exists()).toBe(false)
  })
})
