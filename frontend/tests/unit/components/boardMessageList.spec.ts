import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import BoardMessageList from '@/components/BoardMessageList.vue'
import type { BoardMessage } from '@/domain/types'

// T042：其他看板訊息可收合（ui-contracts §1 BoardMessageList、§3.2 other-messages；FR-025、SB US-04 規則 24）
const msg = (boardId: string, km: number, text: string, direction: BoardMessage['direction'] = 'N'): BoardMessage => ({
  boardId,
  direction,
  level: null,
  km,
  text,
  category: 'congestion',
  eventId: null,
})
const TWO = [msg('b1', 105, '注意安全 保持車距'), msg('b2', 103.25, '請勿疲勞駕駛')]

afterEach(() => {
  document.body.innerHTML = ''
})

describe('BoardMessageList', () => {
  it('collapsed by default: header button with count and aria-expanded=false, list hidden', () => {
    const w = mount(BoardMessageList, { props: { messages: TWO, shortLabel: '國 1' } })
    const root = w.get('section.boards')
    expect(root.attributes('data-region')).toBe('other-messages')
    const btn = w.get('button.boards-h')
    expect(btn.text()).toBe('其他看板訊息（2）')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(btn.find('svg').exists()).toBe(true) // chevron
    expect(w.get('ul').attributes('hidden')).toBeDefined()
    // 只有一個標題按鈕（雙向也只有一個區塊）
    expect(w.findAll('button')).toHaveLength(1)
  })

  it('open=true shows rows "國 1 北向 105.0K" + text', () => {
    const w = mount(BoardMessageList, { props: { messages: TWO, shortLabel: '國 1', open: true } })
    expect(w.get('button.boards-h').attributes('aria-expanded')).toBe('true')
    const ul = w.get('ul')
    expect(ul.attributes('hidden')).toBeUndefined()
    const li = w.findAll('li')
    expect(li).toHaveLength(2)
    expect(li[0]!.get('.bpos').text()).toBe('國 1 北向 105.0K')
    expect(li[0]!.text()).toBe('國 1 北向 105.0K注意安全 保持車距')
    expect(li[1]!.get('.bpos').text()).toBe('國 1 北向 103.3K')
  })

  it('click emits update:open with the negated value and does not toggle by itself (controlled)', async () => {
    const w = mount(BoardMessageList, { props: { messages: TWO, shortLabel: '國 1', open: false } })
    await w.get('button.boards-h').trigger('click')
    expect(w.emitted('update:open')).toEqual([[true]])
    expect(w.get('button.boards-h').attributes('aria-expanded')).toBe('false')

    await w.setProps({ open: true })
    await w.get('button.boards-h').trigger('click')
    expect(w.emitted('update:open')).toEqual([[true], [false]])
  })

  it('renders nothing when there are 0 messages', () => {
    const w = mount(BoardMessageList, { props: { messages: [], shortLabel: '國 1', open: true } })
    expect(w.find('section').exists()).toBe(false)
    expect(w.find('[data-region="other-messages"]').exists()).toBe(false)
    expect(w.text()).toBe('')
  })

  it('open state lives outside (boardsOpen): hidden at 0 then reappearing keeps it (FR-025)', async () => {
    const boardsOpen = ref(false)
    const messages = ref<BoardMessage[]>(TWO)
    const Host = defineComponent({
      setup: () => () =>
        h(BoardMessageList, {
          messages: messages.value,
          shortLabel: '國 1',
          open: boardsOpen.value,
          'onUpdate:open': (v: boolean) => (boardsOpen.value = v),
        }),
    })
    const w = mount(Host)
    await w.get('button.boards-h').trigger('click')
    expect(boardsOpen.value).toBe(true)
    expect(w.get('button.boards-h').attributes('aria-expanded')).toBe('true')

    messages.value = []
    await w.vm.$nextTick()
    expect(w.find('section.boards').exists()).toBe(false)
    expect(boardsOpen.value).toBe(true)

    messages.value = [msg('b3', 98, '新訊息')]
    await w.vm.$nextTick()
    expect(w.get('button.boards-h').text()).toBe('其他看板訊息（1）')
    expect(w.get('button.boards-h').attributes('aria-expanded')).toBe('true')
    expect(w.get('ul').attributes('hidden')).toBeUndefined()
  })
})
