import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import FavoriteNameDialog from '@/components/FavoriteNameDialog.vue'
import FavoritesPanel from '@/components/FavoritesPanel.vue'
import { favoriteLabel, parseFavorites } from '@/domain/favorites'
import type { IcRouteQuery, KmRouteQuery } from '@/domain/route'
import type { HighwayId } from '@/domain/types'
import { resetServices, setServices } from '@/services/registry'
import { FAVORITES_KEY, MemoryStorage, createFixtureStorage, favoritesPresetValue } from '@/services/fakes/memoryStorage'
import { FAVORITES_STORAGE_KEY, useFavoritesStore } from '@/stores/favorites'

// T107：favoritesStore（data-model §3.6；FR-050、FR-051 改名／刪除、FR-053、AC-S7）；
// 另含多分頁寫入前重讀（審查 R2）與 FavoriteNameDialog 組字中 Enter 不儲存（審查 R1）
const ic = (highway: HighwayId, from: string, to: string, both = false): IcRouteQuery => ({ mode: 'ic', highway, from, to, both })
const km = (a: number, b: number): KmRouteQuery => ({ mode: 'km', highway: '5', direction: 'S', a, b })

let storage: MemoryStorage
function use(s: MemoryStorage) {
  storage = s
  setServices({ storage: s })
  setActivePinia(createPinia())
  return useFavoritesStore()
}
const stored = () => parseFavorites(storage.peek(FAVORITES_STORAGE_KEY))

/** 以 FavoritesPanel 呈現 store 現況（列表名稱、計數、無收藏說明）。 */
function panel(s: ReturnType<typeof useFavoritesStore>) {
  return mount(FavoritesPanel, {
    props: { items: s.items.map((f) => ({ id: f.id, name: f.name, label: favoriteLabel(f.query) })), countText: s.countText },
  })
}

beforeEach(() => {
  document.body.innerHTML = ''
})
afterEach(() => resetServices())

describe('load', () => {
  it('uses key freeway.favorites.v1', () => {
    expect(FAVORITES_STORAGE_KEY).toBe('freeway.favorites.v1')
    expect(FAVORITES_STORAGE_KEY).toBe(FAVORITES_KEY)
  })
  it('empty storage → 0, panel shows empty text', () => {
    const s = use(new MemoryStorage())
    expect(s.count).toBe(0)
    expect(s.isEmpty).toBe(true)
    const w = panel(s)
    expect(w.attributes('data-region')).toBe('favorites')
    expect(w.find('h2').text()).toBe('常用路段')
    expect(w.text()).toContain('0 / 10')
    expect(w.find('.empty').text()).toBe('查詢路段後可按收藏')
    expect(w.find('.note').text()).toBe('收藏存在本機瀏覽器')
  })
  it('preset 10 loads all', () => {
    const s = use(createFixtureStorage({ favorites: '10' }))
    expect(s.count).toBe(10)
    expect(s.isFull).toBe(true)
    expect(s.countText).toBe('10 / 10')
  })
  it('storage unavailable → 0', () => {
    const s = use(createFixtureStorage({ favorites: '1', state: 'unavailable' }))
    expect(s.count).toBe(0)
  })
  it('whole JSON corrupt → 0', () => {
    const s = use(createFixtureStorage({ state: 'corrupt' }))
    expect(s.count).toBe(0)
  })
  it('partially corrupt: drops bad items, keeps the rest (AC-S7 "2 / 10")', () => {
    const good = JSON.parse(favoritesPresetValue('10')) as { items: unknown[] }
    const raw = JSON.stringify({ version: 1, items: [good.items[0], { id: 'x', name: 1 }, good.items[1]] })
    const s = use(new MemoryStorage('ok', { [FAVORITES_KEY]: raw }))
    expect(s.items.map((f) => f.name)).toEqual(['通勤', '上班'])
    expect(panel(s).text()).toContain('2 / 10')
  })
})

describe('add', () => {
  it('adds and persists { version: 1, items }', () => {
    const s = use(new MemoryStorage())
    const r = s.add('  回新竹 ', ic('1', '頭份', '新竹'))
    expect(r.ok).toBe(true)
    expect(s.items.map((f) => f.name)).toEqual(['回新竹'])
    const raw = JSON.parse(storage.peek(FAVORITES_KEY) ?? 'null') as { version: number; items: unknown[] }
    expect(raw.version).toBe(1)
    expect(stored().map((f) => f.name)).toEqual(['回新竹'])
    expect(s.stateOf(ic('1', '頭份', '新竹'))).toBe('saved')
    expect(s.stateOf(ic('1', '新竹', '頭份'))).toBe('ok')
  })
  it('rejects invalid name and duplicates', () => {
    const s = use(new MemoryStorage())
    expect(s.add('   ', ic('1', '頭份', '新竹'))).toEqual({ ok: false, reason: 'invalidName' })
    expect(s.add('一'.repeat(21), ic('1', '頭份', '新竹'))).toEqual({ ok: false, reason: 'invalidName' })
    expect(s.add('a', ic('1', '頭份', '新竹', true)).ok).toBe(true)
    expect(s.add('b', ic('1', '新竹', '頭份', true))).toEqual({ ok: false, reason: 'duplicate' })
    expect(s.add('c', km(15, 30)).ok).toBe(true)
    expect(s.add('d', km(30, 15))).toEqual({ ok: false, reason: 'duplicate' })
    expect(s.count).toBe(2)
  })
  it('limit 10', () => {
    const s = use(new MemoryStorage())
    for (let i = 0; i < 10; i++) expect(s.add(`n${i}`, km(i, i + 1)).ok).toBe(true)
    expect(s.isFull).toBe(true)
    expect(s.stateOf(ic('1', '頭份', '新竹'))).toBe('full')
    expect(s.add('x', ic('1', '頭份', '新竹'))).toEqual({ ok: false, reason: 'full' })
    expect(s.count).toBe(10)
  })
  it('write failure (QuotaExceeded) → not added, returns failure', () => {
    const s = use(createFixtureStorage({ favorites: '1', state: 'quota' }))
    expect(s.count).toBe(1)
    expect(s.add('回新竹', ic('1', '頭份', '新竹'))).toEqual({ ok: false, reason: 'writeFailed' })
    expect(s.count).toBe(1)
  })
  it('write failure (SecurityError, unavailable) → not added', () => {
    const s = use(createFixtureStorage({ state: 'unavailable' }))
    expect(s.add('回新竹', ic('1', '頭份', '新竹'))).toEqual({ ok: false, reason: 'writeFailed' })
    expect(s.count).toBe(0)
  })
})

describe('rename (FR-051)', () => {
  it('1–20 chars saved; list name and count correct', () => {
    const s = use(createFixtureStorage({ favorites: '10' }))
    const id = s.items[0]!.id
    expect(s.rename(id, '  上工 ').ok).toBe(true)
    expect(s.byId(id)?.name).toBe('上工')
    expect(stored()[0]?.name).toBe('上工')
    expect(s.rename(id, '一'.repeat(20)).ok).toBe(true)
    const w = panel(s)
    expect(w.findAll('.fav-main b').map((b) => b.text())[0]).toBe('一'.repeat(20))
    expect(w.text()).toContain('10 / 10')
    expect(w.find('[aria-label="改名：' + '一'.repeat(20) + '"]').exists()).toBe(true)
  })
  it('empty (after trim) and over 20 rejected', () => {
    const s = use(createFixtureStorage({ favorites: '1' }))
    const id = s.items[0]!.id
    expect(s.rename(id, '   ')).toEqual({ ok: false, reason: 'invalidName' })
    expect(s.rename(id, '一'.repeat(21))).toEqual({ ok: false, reason: 'invalidName' })
    expect(s.byId(id)?.name).toBe('通勤')
    expect(s.count).toBe(1)
  })
  it('write failure keeps old name', () => {
    const s = use(createFixtureStorage({ favorites: '1', state: 'quota' }))
    const id = s.items[0]!.id
    expect(s.rename(id, '上班')).toEqual({ ok: false, reason: 'writeFailed' })
    expect(s.byId(id)?.name).toBe('通勤')
  })
})

describe('remove (FR-051)', () => {
  it('cancel keeps, confirm removes; count decrements to empty text', () => {
    const s = use(createFixtureStorage({ favorites: '10' }))
    const first = s.items[0]!
    s.askRemove(first.id)
    expect(s.pendingRemoval?.name).toBe('通勤')
    s.cancelRemove()
    expect(s.pendingRemoval).toBeNull()
    expect(s.count).toBe(10)
    s.askRemove(first.id)
    expect(s.confirmRemove().ok).toBe(true)
    expect(s.count).toBe(9)
    expect(s.byId(first.id)).toBeUndefined()
    expect(stored()).toHaveLength(9)
    expect(panel(s).text()).toContain('9 / 10')
    while (s.items.length) {
      s.askRemove(s.items[0]!.id)
      expect(s.confirmRemove().ok).toBe(true)
    }
    const w = panel(s)
    expect(w.text()).toContain('0 / 10')
    expect(w.find('.empty').text()).toBe('查詢路段後可按收藏')
  })
  it('confirm without pending does nothing', () => {
    const s = use(createFixtureStorage({ favorites: '1' }))
    expect(s.confirmRemove()).toEqual({ ok: false, reason: 'notFound' })
    expect(s.count).toBe(1)
  })
  it('write failure keeps item and pending', () => {
    const s = use(createFixtureStorage({ favorites: '1', state: 'quota' }))
    s.askRemove(s.items[0]!.id)
    expect(s.confirmRemove()).toEqual({ ok: false, reason: 'writeFailed' })
    expect(s.count).toBe(1)
    expect(s.pendingRemoval).not.toBeNull()
  })
})

describe('multiple tabs (review R2): writes re-read storage first', () => {
  /** 兩個分頁：各自的 pinia、共用同一份 storage。 */
  function twoTabs(initial: MemoryStorage) {
    storage = initial
    setServices({ storage: initial })
    setActivePinia(createPinia())
    const a = useFavoritesStore()
    setActivePinia(createPinia())
    const b = useFavoritesStore()
    return { a, b }
  }
  it('other tab adds first, this tab adds: both kept', () => {
    const { a, b } = twoTabs(new MemoryStorage())
    expect(b.add('其他分頁', ic('3', '木柵', '安坑')).ok).toBe(true)
    expect(a.count).toBe(0) // 本分頁記憶體尚未更新
    expect(a.add('本分頁', ic('1', '頭份', '新竹')).ok).toBe(true)
    expect(stored().map((f) => f.name)).toEqual(['其他分頁', '本分頁'])
    expect(a.items.map((f) => f.name)).toEqual(['其他分頁', '本分頁'])
  })
  it('duplicate and full are judged against latest storage', () => {
    const { a, b } = twoTabs(createFixtureStorage({ favorites: '1' }))
    expect(b.add('x', ic('1', '頭份', '新竹')).ok).toBe(true)
    expect(a.add('y', ic('1', '頭份', '新竹'))).toEqual({ ok: false, reason: 'duplicate' })
    expect(a.count).toBe(2)
  })
  it('rename / remove keep items added by other tab; removed elsewhere → notFound', () => {
    const { a, b } = twoTabs(createFixtureStorage({ favorites: '1' }))
    const id = a.items[0]!.id
    expect(b.add('其他', km(15, 30)).ok).toBe(true)
    expect(a.rename(id, '上班').ok).toBe(true)
    expect(stored().map((f) => f.name)).toEqual(['上班', '其他'])
    b.reload()
    b.askRemove(id)
    a.askRemove(id)
    expect(b.confirmRemove().ok).toBe(true)
    expect(a.confirmRemove()).toEqual({ ok: false, reason: 'notFound' })
    expect(a.pendingRemoval).toBeNull()
    expect(a.items.map((f) => f.name)).toEqual(['其他'])
  })
  it('reload picks up other tab changes', () => {
    const { a, b } = twoTabs(new MemoryStorage())
    b.add('其他分頁', ic('3', '木柵', '安坑'))
    a.reload()
    expect(a.items.map((f) => f.name)).toEqual(['其他分頁'])
  })
})

// T067：FR-033～FR-036（名稱去空白、順序、可重複、已收藏優先）
describe('v7 favorites rules (FR-033～FR-036)', () => {
  it('FR-033 add/rename trim; all-blank rejected; 20 chars counted after trim', () => {
    const s = use(new MemoryStorage())
    expect(s.add('  通勤  ', ic('3', '木柵', '安坑')).ok).toBe(true)
    expect(s.items[0]?.name).toBe('通勤')
    expect(s.add('\u3000  ', ic('1', '頭份', '新竹'))).toEqual({ ok: false, reason: 'invalidName' })
    const id = s.items[0]!.id
    expect(s.rename(id, `  ${'一'.repeat(20)}  `).ok).toBe(true)
    expect(stored()[0]?.name).toBe('一'.repeat(20))
    expect(s.rename(id, '   ')).toEqual({ ok: false, reason: 'invalidName' })
  })
  it('FR-034 new favorite appended last; rename and remove keep order', () => {
    const s = use(createFixtureStorage({ favorites: '1' }))
    expect(s.add('回新竹', ic('1', '頭份', '新竹')).ok).toBe(true)
    expect(s.add('南下', km(15, 30)).ok).toBe(true)
    expect(s.items.map((f) => f.name)).toEqual(['通勤', '回新竹', '南下'])
    expect(s.rename(s.items[1]!.id, '甲').ok).toBe(true)
    expect(s.items.map((f) => f.name)).toEqual(['通勤', '甲', '南下'])
    s.askRemove(s.items[0]!.id)
    expect(s.confirmRemove().ok).toBe(true)
    expect(s.items.map((f) => f.name)).toEqual(['甲', '南下'])
    expect(stored().map((f) => f.name)).toEqual(['甲', '南下'])
  })
  it('FR-035 names may repeat (add and rename); saved judged by query only', () => {
    const s = use(createFixtureStorage({ favorites: '1' }))
    expect(s.add('通勤', ic('1', '頭份', '新竹')).ok).toBe(true)
    expect(s.add('  通勤  ', km(15, 30)).ok).toBe(true)
    expect(s.items.map((f) => f.name)).toEqual(['通勤', '通勤', '通勤'])
    expect(s.rename(s.items[1]!.id, '通勤').ok).toBe(true)
    expect(s.stateOf(ic('1', '頭份', '新竹'))).toBe('saved')
    expect(s.stateOf(ic('1', '新竹', '頭份'))).toBe('ok')
  })
  it('FR-036 full 10: saved query shows saved, others full', () => {
    const s = use(createFixtureStorage({ favorites: '10' }))
    expect(s.stateOf(ic('3', '木柵', '安坑'))).toBe('saved')
    expect(s.stateOf(km(30, 15))).toBe('saved')
    expect(s.stateOf(ic('1', '頭份', '新竹'))).toBe('full')
  })
})

describe('FavoriteNameDialog Enter (review R1)', () => {
  async function open() {
    const w = mount(FavoriteNameDialog, {
      props: { open: true, mode: 'add', cond: '國 1 北向 頭份→新竹', initialName: '國 1 北向 頭份→新竹' },
      attachTo: document.body,
    })
    await nextTick()
    await nextTick()
    return w
  }
  it('Enter saves trimmed name', async () => {
    const w = await open()
    const input = w.find('input')
    await input.setValue('  回新竹 ')
    await input.trigger('keydown', { key: 'Enter' })
    expect(w.emitted('save')).toEqual([['回新竹']])
    w.unmount()
  })
  it('Enter while composing (isComposing / keyCode 229) does not save', async () => {
    const w = await open()
    const input = w.find('input')
    await input.setValue('回新竹')
    await input.trigger('keydown', { key: 'Enter', isComposing: true })
    await input.trigger('keydown', { key: 'Enter', keyCode: 229 })
    expect(w.emitted('save')).toBeUndefined()
    w.unmount()
  })
  it('Enter with empty name does not save', async () => {
    const w = await open()
    const input = w.find('input')
    await input.setValue('   ')
    await input.trigger('keydown', { key: 'Enter' })
    expect(w.emitted('save')).toBeUndefined()
    w.unmount()
  })
})
