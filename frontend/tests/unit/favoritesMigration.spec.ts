import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { createPinia, setActivePinia } from 'pinia'
import { FAVORITES_MAX, FAVORITES_VERSION, MIGRATIONS, parseFavorites, parseFavoritesVersioned } from '@/domain/favorites'
import { resetServices, setServices } from '@/services/registry'
import { FakeClock } from '@/services/fakes/fakeClock'
import { FAVORITES_KEY, MemoryStorage, favoritesPresetValue } from '@/services/fakes/memoryStorage'
import { useFavoritesStore } from '@/stores/favorites'

// T066：收藏 schema 版本與遷移（data-model §5 表逐列；FR-038、001 FR-053／D-9）
const NOW = new Date('2026-12-14T09:00:00+08:00')
const q3 = { mode: 'ic', highway: '3', from: '木柵', to: '安坑', both: false }
const q1 = { mode: 'ic', highway: '1', from: '汐止', to: '五股', both: false }
const q5 = { mode: 'km', highway: '5', direction: 'S', a: 15, b: 30 }
const item = (id: string, name: string, query: unknown) => ({ id, name, query, createdAt: '2026-12-12T08:00:00+08:00' })
const three = [item('a', '通勤', q3), item('b', '上班', q1), item('c', '國 5 南向 15–30K', q5)]

afterEach(() => {
  vi.useRealTimers()
  resetServices()
})

describe('version detection (data-model §5)', () => {
  it('current version is 1 and MIGRATIONS has 0→1', () => {
    expect(FAVORITES_VERSION).toBe(1)
    expect(typeof MIGRATIONS[0]).toBe('function')
  })
  it('null / JSON.parse failure → 0 items, not migrated', () => {
    expect(parseFavoritesVersioned(null)).toEqual({ items: [], migrated: false })
    expect(parseFavoritesVersioned('{"version":1,"items":[{"id":')).toEqual({ items: [], migrated: false })
    expect(parseFavoritesVersioned('')).toEqual({ items: [], migrated: false })
  })
  it('version 1 (0.2.0 actual format) read as-is, not migrated', () => {
    const r = parseFavoritesVersioned(favoritesPresetValue('10'))
    expect(r.migrated).toBe(false)
    expect(r.items.map((f) => f.name)).toEqual(['通勤', '上班', '回家', '回宜蘭', '回台北', '去機場', '機場回程', '週末南下', '探親', '國 5 南向 15–30K'])
  })
  it('array (version 0) → migrated', () => {
    const r = parseFavoritesVersioned(JSON.stringify(three))
    expect(r.migrated).toBe(true)
    expect(r.items.map((f) => f.id)).toEqual(['a', 'b', 'c'])
  })
  it('object without version but with items → version 0, migrated', () => {
    const r = parseFavoritesVersioned(JSON.stringify({ items: three }))
    expect(r.migrated).toBe(true)
    expect(r.items.map((f) => f.name)).toEqual(['通勤', '上班', '國 5 南向 15–30K'])
  })
  it('object version 0 (integer, 0 ≤ v < 1) → migrated', () => {
    const r = parseFavoritesVersioned(JSON.stringify({ version: 0, items: three }))
    expect(r.migrated).toBe(true)
    expect(r.items).toHaveLength(3)
  })
  it.each([
    ['non-integer version', { version: 0.5, items: three }],
    ['string version', { version: '1', items: three }],
    ['negative version', { version: -1, items: three }],
    ['no items array', { version: 1 }],
    ['items not array', { version: 1, items: {} }],
    ['no version, no items', { foo: 1 }],
    ['version > current', { version: 2, items: three }],
    ['number', 42],
    ['string', 'x'],
  ])('%s → 0 items, not migrated', (_label, data) => {
    expect(parseFavoritesVersioned(JSON.stringify(data))).toEqual({ items: [], migrated: false })
  })
})

describe('migrate[0→1]', () => {
  it('trims name; empty or >20 after trim is a bad item', () => {
    const r = parseFavoritesVersioned(
      JSON.stringify([item('a', '  通勤  ', q3), item('b', '   ', q1), item('c', '一'.repeat(21), q5), item('d', ` ${'一'.repeat(20)} `, q5)]),
    )
    expect(r.items.map((f) => [f.id, f.name])).toEqual([
      ['a', '通勤'],
      ['d', '一'.repeat(20)],
    ])
  })
  it('missing id → fav-<seq>; missing createdAt → injected now', () => {
    const r = parseFavoritesVersioned(JSON.stringify([{ name: '通勤', query: q3 }, { id: 'x', name: '上班', query: q1 }]), NOW)
    expect(r.migrated).toBe(true)
    expect(r.items[0]).toEqual({ id: 'fav-1', name: '通勤', query: q3, createdAt: NOW.toISOString() })
    expect(r.items[1]?.id).toBe('x')
    expect(r.items[1]?.createdAt).toBe(NOW.toISOString())
  })
  it('drops bad items and duplicate ids, keeps first 10 (001 FR-053／D-9)', () => {
    const many = Array.from({ length: 12 }, (_, i) => item(`f${i}`, `n${i}`, { ...q5, a: i, b: i + 1 }))
    const r = parseFavoritesVersioned(JSON.stringify([item('f0', 'dup', q3), { id: 'bad', name: 42, query: null }, ...many]))
    expect(r.items.map((f) => f.id)).toEqual(['f0', ...many.slice(1, 10).map((f) => f.id)])
    expect(r.items).toHaveLength(FAVORITES_MAX)
    expect(r.items[0]?.name).toBe('dup')
  })
  it('MIGRATIONS[0] keeps order and does not throw on junk', () => {
    expect(() => MIGRATIONS[0]!([null, 1, 'x', [], { id: 3 }], NOW)).not.toThrow()
  })
  it('MIGRATIONS[0] fills createdAt from the given now, keeps existing createdAt', () => {
    const out = MIGRATIONS[0]!([{ name: 'a', query: q3 }, item('b', 'b', q1)], NOW) as { createdAt: string }[]
    expect(out[0]?.createdAt).toBe(NOW.toISOString())
    expect(out[1]?.createdAt).toBe('2026-12-12T08:00:00+08:00')
  })
  it('parseFavorites keeps its signature and returns items', () => {
    expect(parseFavorites(JSON.stringify(three)).map((f) => f.id)).toEqual(['a', 'b', 'c'])
    expect(parseFavorites(JSON.stringify({ version: 2, items: three }))).toEqual([])
  })
  it('never throws and items.length ≤ 10 for any JSON string (property)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.json(), fc.string(), fc.jsonValue().map((v) => JSON.stringify({ items: v }))), (raw) => {
        const r = parseFavoritesVersioned(raw)
        return r.items.length <= FAVORITES_MAX
      }),
    )
  })
})

describe('store writes back migrated data', () => {
  function use(s: MemoryStorage, clock?: FakeClock) {
    setServices(clock ? { storage: s, clock } : { storage: s })
    setActivePinia(createPinia())
    return useFavoritesStore()
  }
  it('array → loaded and stored as { version: 1, items }', () => {
    const s = new MemoryStorage('ok', { [FAVORITES_KEY]: JSON.stringify(three) })
    const st = use(s)
    expect(st.items.map((f) => f.name)).toEqual(['通勤', '上班', '國 5 南向 15–30K'])
    const raw = JSON.parse(s.peek(FAVORITES_KEY) ?? 'null') as { version: number; items: { id: string }[] }
    expect(raw.version).toBe(1)
    expect(raw.items.map((f) => f.id)).toEqual(['a', 'b', 'c'])
  })
  it('version 1 is not rewritten', () => {
    const v1 = favoritesPresetValue('1')
    const s = new MemoryStorage('ok', { [FAVORITES_KEY]: v1 })
    const spy = vi.spyOn(s, 'setItem')
    use(s)
    expect(spy).not.toHaveBeenCalled()
    expect(s.peek(FAVORITES_KEY)).toBe(v1)
  })
  it('version > 1 → 0 items, not overwritten', () => {
    const v2 = JSON.stringify({ version: 2, items: three })
    const s = new MemoryStorage('ok', { [FAVORITES_KEY]: v2 })
    const st = use(s)
    expect(st.count).toBe(0)
    expect(s.peek(FAVORITES_KEY)).toBe(v2)
  })
  it('write-back failure does not throw; items still loaded', () => {
    const s = new MemoryStorage('quota', { [FAVORITES_KEY]: JSON.stringify(three) })
    const st = use(s)
    expect(st.count).toBe(3)
    expect(JSON.parse(s.peek(FAVORITES_KEY) ?? 'null')).toEqual(three)
  })
  it('missing createdAt is filled from the injected clock, not the system time', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW) // 系統時間刻意與注入時鐘不同，證明遷移用的是 clock.now()
    const clockTime = '2026-12-12T08:45:00.000Z'
    const s = new MemoryStorage('ok', { [FAVORITES_KEY]: JSON.stringify([{ id: 'a', name: '通勤', query: q3 }]) })
    const st = use(s, new FakeClock(clockTime))
    expect(st.items[0]?.createdAt).toBe(clockTime)
    expect(st.items[0]?.createdAt).not.toBe(NOW.toISOString())
    const raw = JSON.parse(s.peek(FAVORITES_KEY) ?? 'null') as { items: { createdAt: string }[] }
    expect(raw.items[0]?.createdAt).toBe(clockTime)
  })
  it('reload also migrates', () => {
    const s = new MemoryStorage()
    const st = use(s)
    s.setItem(FAVORITES_KEY, JSON.stringify({ items: three }))
    st.reload()
    expect(st.count).toBe(3)
    expect((JSON.parse(s.peek(FAVORITES_KEY) ?? 'null') as { version: number }).version).toBe(1)
  })
})
