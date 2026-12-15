import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import AppHeader from '@/components/AppHeader.vue'
import HomeTabs from '@/components/HomeTabs.vue'
import AppButton from '@/components/AppButton.vue'
import IconButton from '@/components/IconButton.vue'
import HintText from '@/components/HintText.vue'
import Spinner from '@/components/Spinner.vue'
import FootNote from '@/components/FootNote.vue'
import SourceNote from '@/components/SourceNote.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import AppToast from '@/components/AppToast.vue'
import AppDialog from '@/components/AppDialog.vue'
import CategoryBadge from '@/components/CategoryBadge.vue'

// T053：共用基礎元件（UIC §1）的 aria、variant class、AppDialog Esc 關閉、StatusBanner tone、FootNote 逐字文案
afterEach(() => {
  document.body.innerHTML = ''
})

describe('AppHeader', () => {
  it('renders title and region', () => {
    const w = mount(AppHeader)
    expect(w.attributes('data-region')).toBe('app-header')
    expect(w.find('h1').text()).toBe('國道即時路況')
  })
})

describe('HomeTabs', () => {
  it('has tablist with label and selected tab', async () => {
    const w = mount(HomeTabs, { props: { active: 'route' } })
    const nav = w.find('[role="tablist"]')
    expect(nav.attributes('aria-label')).toBe('首頁分頁')
    expect(w.attributes('data-region')).toBe('home-tabs')
    const tabs = w.findAll('[role="tab"]')
    expect(tabs.map((t) => t.text())).toEqual(['路段查詢', '前方路況'])
    expect(tabs.map((t) => t.attributes('aria-selected'))).toEqual(['true', 'false'])
    await tabs[1]!.trigger('click')
    expect(w.emitted('select')).toEqual([['ahead']])
    await w.setProps({ active: 'ahead' })
    expect(w.findAll('[role="tab"]').map((t) => t.attributes('aria-selected'))).toEqual(['false', 'true'])
  })
})

describe('AppButton', () => {
  it('defaults to default variant, md size, type=button', () => {
    const w = mount(AppButton, { slots: { default: '查詢' } })
    expect(w.text()).toBe('查詢')
    expect(w.attributes('type')).toBe('button')
    expect(w.classes()).toEqual(expect.arrayContaining(['btn', 'btn--default', 'btn--md']))
    expect(w.classes()).not.toContain('btn--block')
  })
  it.each(['primary', 'default', 'danger', 'link'] as const)('variant %s', (variant) => {
    const w = mount(AppButton, { props: { variant }, slots: { default: 'x' } })
    expect(w.classes()).toContain(`btn--${variant}`)
  })
  it('size sm, block, disabled', async () => {
    const w = mount(AppButton, { props: { size: 'sm', block: true, disabled: true }, slots: { default: 'x' } })
    expect(w.classes()).toEqual(expect.arrayContaining(['btn--sm', 'btn--block']))
    expect(w.attributes('disabled')).toBeDefined()
  })
  it('emits click when enabled', async () => {
    const w = mount(AppButton, { slots: { default: 'x' } })
    await w.trigger('click')
    expect(w.emitted('click')).toHaveLength(1)
  })
  // T068：ariaDisabled（FR-037）：aria-disabled="true"、無 disabled、可聚焦；click／Enter／Space 不 emit 且 preventDefault
  it('ariaDisabled: aria-disabled="true", no disabled attr, focusable', () => {
    const w = mount(AppButton, { props: { ariaDisabled: true }, slots: { default: '已收藏' }, attachTo: document.body })
    expect(w.attributes('aria-disabled')).toBe('true')
    expect(w.attributes('disabled')).toBeUndefined()
    ;(w.element as HTMLButtonElement).focus()
    expect(document.activeElement).toBe(w.element)
    w.unmount()
  })
  it('ariaDisabled: click, Enter, Space do not emit and are preventDefault-ed', () => {
    const w = mount(AppButton, { props: { ariaDisabled: true }, slots: { default: '已收藏' }, attachTo: document.body })
    const el = w.element as HTMLButtonElement
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    el.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    for (const key of ['Enter', ' ']) {
      const kd = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      el.dispatchEvent(kd)
      expect(kd.defaultPrevented).toBe(true)
    }
    // Tab 不受影響
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    el.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(false)
    expect(w.emitted('click')).toBeUndefined()
    w.unmount()
  })
  it('ariaDisabled false (default): no aria-disabled, emits click', async () => {
    const w = mount(AppButton, { props: { ariaDisabled: false }, slots: { default: 'x' } })
    expect(w.attributes('aria-disabled')).toBeUndefined()
    await w.trigger('click')
    expect(w.emitted('click')).toHaveLength(1)
  })
})

describe('IconButton', () => {
  it('has aria-label', () => {
    const w = mount(IconButton, { props: { label: '改名：通勤', icon: 'pencil' } })
    expect(w.attributes('aria-label')).toBe('改名：通勤')
    expect(w.attributes('type')).toBe('button')
  })
})

describe('HintText, Spinner', () => {
  it('hint renders slot', () => {
    expect(mount(HintText, { slots: { default: '請先選擇國道' } }).text()).toBe('請先選擇國道')
  })
  it('spinner is a labelled progressbar', () => {
    const w = mount(Spinner, { props: { label: '更新中', size: 'sm' } })
    expect(w.attributes('role')).toBe('progressbar')
    expect(w.attributes('aria-label')).toBe('更新中')
    expect(w.classes()).toContain('spinner--sm')
  })
})

describe('FootNote (FR-016)', () => {
  it('verbatim text and region', () => {
    const w = mount(FootNote)
    expect(w.text()).toBe('資料僅為看板顯示文字，無訊息不代表一定順暢')
    expect(w.attributes('data-region')).toBe('foot')
  })
})

// 007 CR-01（R-01、R-02）：TDX 資料授權規章的來源標示，逐字一致、不帶 data-region、不加連結
describe('SourceNote (007 CR-01)', () => {
  it('verbatim text, no data-region, no link', () => {
    const w = mount(SourceNote)
    expect(w.text()).toBe('資料來源：交通部運輸資料流通服務平臺（TDX）')
    expect(w.attributes('data-region')).toBeUndefined()
    expect(w.find('[data-region]').exists()).toBe(false)
    expect(w.find('a').exists()).toBe(false)
  })
})

describe('StatusBanner', () => {
  it.each([
    ['fail', 'banner--fail'],
    ['warn', 'banner--warn'],
  ] as const)('tone %s maps to token class', (tone, cls) => {
    const w = mount(StatusBanner, { props: { tone }, slots: { default: '資料可能過舊' } })
    expect(w.classes()).toContain(cls)
    expect(w.attributes('role')).toBe('alert')
    expect(w.text()).toBe('資料可能過舊')
  })
})

describe('EmptyState and ErrorState', () => {
  it('empty with optional action', async () => {
    const w = mount(EmptyState, { props: { message: '未選擇任何類別', actionLabel: '全選' } })
    expect(w.text()).toContain('未選擇任何類別')
    await w.find('button').trigger('click')
    expect(w.emitted('action')).toHaveLength(1)
    expect(mount(EmptyState, { props: { message: '此範圍目前沒有狀況' } }).find('button').exists()).toBe(false)
  })
  it('error default text and retry', async () => {
    const w = mount(ErrorState)
    expect(w.text()).toContain('目前無法取得路況資料')
    const b = w.find('button')
    expect(b.text()).toBe('重試')
    await b.trigger('click')
    expect(w.emitted('retry')).toHaveLength(1)
  })
})

describe('AppToast', () => {
  it('is a polite status region, hidden without message', async () => {
    const w = mount(AppToast, { props: { message: null } })
    expect(w.attributes('role')).toBe('status')
    expect(w.attributes('aria-live')).toBe('polite')
    expect(w.attributes('hidden')).toBeDefined()
    await w.setProps({ message: '已加入常用路段' })
    expect(w.attributes('hidden')).toBeUndefined()
    expect(w.text()).toBe('已加入常用路段')
  })
})

describe('AppDialog', () => {
  it('renders role dialog with label and closes on Esc', async () => {
    const w = mount(AppDialog, { props: { open: true, title: '收藏路段' }, slots: { default: '<input id="n">' }, attachTo: document.body })
    const dlg = w.find('[role="dialog"]')
    expect(dlg.exists()).toBe(true)
    expect(dlg.attributes('aria-modal')).toBe('true')
    const labelId = dlg.attributes('aria-labelledby')
    expect(w.find(`#${labelId}`).text()).toBe('收藏路段')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })
  it('supports alertdialog and backdrop click closes; content click does not', async () => {
    const w = mount(AppDialog, { props: { open: true, role: 'alertdialog', title: '確定刪除「通勤」？' }, attachTo: document.body })
    expect(w.find('[role="alertdialog"]').exists()).toBe(true)
    await w.find('[role="alertdialog"]').trigger('click')
    expect(w.emitted('close')).toBeUndefined()
    await w.find('.dialog-overlay').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })
  it('renders nothing when closed and ignores Esc', async () => {
    const w = mount(AppDialog, { props: { open: false, title: 't' }, attachTo: document.body })
    expect(w.find('[role="dialog"]').exists()).toBe(false)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(w.emitted('close')).toBeUndefined()
    w.unmount()
  })
})

describe('CategoryBadge', () => {
  it.each([
    ['accident', 'cat-acc'],
    ['obstacle', 'cat-obs'],
    ['congestion', 'cat-jam'],
    ['work', 'cat-con'],
    ['weather', 'cat-wx'],
  ] as const)('%s uses class %s', (category, cls) => {
    const w = mount(CategoryBadge, { props: { category } })
    expect(w.classes()).toContain(cls)
    expect(w.attributes('aria-hidden')).toBe('true')
  })
})
