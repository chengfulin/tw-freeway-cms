import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  FAVORITES_MAX,
  countText,
  defaultFavoriteName,
  favoriteLabel,
  favoriteState,
  isValidName,
  parseFavorites,
  sameQuery,
  serializeFavorites,
  type Favorite,
} from '@/domain/favorites'
import type { IcRouteQuery, KmRouteQuery } from '@/domain/route'
import type { Highway, HighwayId, HighwaysResponse } from '@/domain/types'
import { favoritesPresetValue } from '@/services/fakes/memoryStorage'
import { loadSnapshot } from '../fakes/fakeApi'

// T106：收藏 domain（data-model §3.1、§3.6；FR-050、FR-052、FR-053）
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
const ic = (highway: HighwayId, from: string, to: string, both = false): IcRouteQuery => ({ mode: 'ic', highway, from, to, both })
const km = (highway: HighwayId, direction: KmRouteQuery['direction'], a: number, b: number): KmRouteQuery => ({
  mode: 'km',
  highway,
  direction,
  a,
  b,
})
const fav = (id: string, name: string, query: IcRouteQuery | KmRouteQuery): Favorite => ({
  id,
  name,
  query,
  createdAt: '2026-12-12T08:00:00+08:00',
})

describe('sameQuery (FR-052)', () => {
  it('ic both: {from,to} unordered equal', () => {
    expect(sameQuery(ic('1', '頭份', '新竹', true), ic('1', '新竹', '頭份', true))).toBe(true)
    expect(sameQuery(ic('1', '頭份', '新竹', true), ic('1', '頭份', '新竹', true))).toBe(true)
  })
  it('ic one-way: ordered equal only', () => {
    expect(sameQuery(ic('1', '頭份', '新竹'), ic('1', '頭份', '新竹'))).toBe(true)
    expect(sameQuery(ic('1', '頭份', '新竹'), ic('1', '新竹', '頭份'))).toBe(false)
  })
  it('ic both vs one-way are different', () => {
    expect(sameQuery(ic('1', '頭份', '新竹', true), ic('1', '頭份', '新竹'))).toBe(false)
  })
  it('different highway differs', () => {
    expect(sameQuery(ic('1', '頭份', '新竹'), ic('3', '頭份', '新竹'))).toBe(false)
    expect(sameQuery(km('5', 'S', 15, 30), km('1', 'S', 15, 30))).toBe(false)
  })
  it('km: highway, direction equal and {a,b} unordered equal', () => {
    expect(sameQuery(km('5', 'S', 15, 30), km('5', 'S', 30, 15))).toBe(true)
    expect(sameQuery(km('5', 'S', 15, 30), km('5', 'N', 15, 30))).toBe(false)
    expect(sameQuery(km('5', 'S', 15, 30), km('5', 'S', 15, 30.5))).toBe(false)
  })
  it('ic vs km differ', () => {
    expect(sameQuery(ic('5', '南港系統', '宜蘭'), km('5', 'S', 15, 30))).toBe(false)
  })
  it('is symmetric (property)', () => {
    const arbQ = fc.oneof(
      fc.record({
        mode: fc.constant('ic' as const),
        highway: fc.constantFrom<HighwayId>('1', '3'),
        from: fc.constantFrom('A', 'B', 'C'),
        to: fc.constantFrom('A', 'B', 'C'),
        both: fc.boolean(),
      }),
      fc.record({
        mode: fc.constant('km' as const),
        highway: fc.constantFrom<HighwayId>('1', '3'),
        direction: fc.constantFrom<KmRouteQuery['direction']>('N', 'S'),
        a: fc.constantFrom(1, 2, 3),
        b: fc.constantFrom(1, 2, 3),
      }),
    )
    fc.assert(fc.property(arbQ, arbQ, (x, y) => sameQuery(x, y) === sameQuery(y, x)))
  })
})

describe('default name / label (FR-050)', () => {
  it('one-way, both, km', () => {
    expect(defaultFavoriteName(ic('1', '頭份', '新竹'), hw('1'))).toBe('國 1 北向 頭份→新竹')
    expect(defaultFavoriteName(ic('1', '頭份', '新竹', true), hw('1'))).toBe('國 1 雙向 頭份↔新竹')
    expect(defaultFavoriteName(km('5', 'S', 30, 15), hw('5'))).toBe('國 5 南向 15–30K')
    expect(favoriteLabel(ic('3', '木柵', '安坑'), hw('3'))).toBe('國 3 南向 木柵→安坑')
  })
  it('degrades without master data (FR-054)', () => {
    expect(favoriteLabel(ic('1', '頭份', '新竹', true))).toBe('國 1 雙向 頭份↔新竹')
    expect(favoriteLabel(km('5', 'S', 15, 30))).toBe('國 5 南向 15–30K')
    expect(favoriteLabel(ic('3', '木柵', '安坑'))).toBe('國 3 木柵→安坑')
  })
  it('default name never exceeds 20 chars', () => {
    expect(defaultFavoriteName(ic('1', '一二三四五六七八九十', '一二三四五六七八九', true)).length).toBeLessThanOrEqual(20)
  })
})

describe('name validation', () => {
  it('1–20 chars after trim', () => {
    expect(isValidName('通勤')).toBe(true)
    expect(isValidName('  上班  ')).toBe(true)
    expect(isValidName('')).toBe(false)
    expect(isValidName('   ')).toBe(false)
    expect(isValidName('一'.repeat(20))).toBe(true)
    expect(isValidName('一'.repeat(21))).toBe(false)
    expect(isValidName(` ${'一'.repeat(20)} `)).toBe(true)
  })
})

describe('favoriteState / countText', () => {
  it('saved, full, ok', () => {
    const items = [fav('a', '通勤', ic('3', '木柵', '安坑'))]
    expect(favoriteState(items, ic('3', '木柵', '安坑'))).toBe('saved')
    expect(favoriteState(items, ic('1', '頭份', '新竹'))).toBe('ok')
    const ten = Array.from({ length: FAVORITES_MAX }, (_, i) => fav(`f${i}`, `n${i}`, km('5', 'S', i, i + 1)))
    expect(favoriteState(ten, ic('1', '頭份', '新竹'))).toBe('full')
    expect(favoriteState(ten, km('5', 'S', 1, 0))).toBe('saved')
    expect(countText(2)).toBe('2 / 10')
  })
})

describe('parseFavorites (FR-053)', () => {
  it('null, invalid JSON, wrong shape → []', () => {
    expect(parseFavorites(null)).toEqual([])
    expect(parseFavorites('{"version":1,"items":[{"id":')).toEqual([])
    expect(parseFavorites('[]')).toEqual([])
    expect(parseFavorites('{"version":1}')).toEqual([])
  })
  it('drops invalid items, keeps the rest (AC-S7)', () => {
    const raw = JSON.stringify({
      version: 1,
      items: [
        fav('a', '通勤', ic('3', '木柵', '安坑')),
        { id: 'b', name: '壞', query: { mode: 'ic', highway: '9', from: 'x', to: 'y', both: false }, createdAt: 'x' },
        fav('c', '國 5 南向 15–30K', km('5', 'S', 15, 30)),
      ],
    })
    expect(parseFavorites(raw).map((f) => f.id)).toEqual(['a', 'c'])
  })
  it('rejects bad names, same from/to, a===b, duplicate ids', () => {
    const raw = JSON.stringify({
      version: 1,
      items: [
        fav('a', '', ic('3', '木柵', '安坑')),
        fav('b', '一'.repeat(21), ic('3', '木柵', '安坑')),
        fav('c', 'x', ic('3', '木柵', '木柵')),
        fav('d', 'x', km('5', 'S', 15, 15)),
        fav('e', 'ok', ic('1', '頭份', '新竹')),
        fav('e', 'dup', ic('1', '頭份', '新竹')),
      ],
    })
    expect(parseFavorites(raw).map((f) => f.name)).toEqual(['ok'])
  })
  it('keeps at most first 10', () => {
    const items = Array.from({ length: 12 }, (_, i) => fav(`f${i}`, `n${i}`, km('5', 'S', i, i + 1)))
    expect(parseFavorites(JSON.stringify({ version: 1, items })).map((f) => f.id)).toEqual(items.slice(0, 10).map((f) => f.id))
  })
  it('round-trips presets and serialize', () => {
    const ten = parseFavorites(favoritesPresetValue('10'))
    expect(ten).toHaveLength(10)
    expect(ten[0]?.name).toBe('通勤')
    expect(parseFavorites(serializeFavorites(ten))).toEqual(ten)
    expect(JSON.parse(serializeFavorites([])) as unknown).toEqual({ version: 1, items: [] })
  })
})

// T067：v7 名稱與已收藏規則（FR-033、FR-035、FR-036）
describe('v7 name rules (FR-033)', () => {
  it('trims; all-blank invalid; 20-char limit counted after trim', () => {
    expect(isValidName('  通勤  ')).toBe(true)
    expect(isValidName('　 \t')).toBe(false)
    expect(isValidName(`  ${'一'.repeat(20)}  `)).toBe(true)
    expect(isValidName(`  ${'一'.repeat(21)}  `)).toBe(false)
  })
})

describe('v7 saved judged only by query (FR-035, FR-036)', () => {
  it('same name different query is not saved; different name same query is saved', () => {
    const items = [fav('a', '通勤', ic('3', '木柵', '安坑'))]
    expect(favoriteState(items, ic('1', '頭份', '新竹'))).toBe('ok')
    const renamed = [fav('a', '完全不同', ic('3', '木柵', '安坑'))]
    expect(favoriteState(renamed, ic('3', '木柵', '安坑'))).toBe('saved')
  })
  it('full (10) but query already saved → saved takes precedence over full', () => {
    const ten = Array.from({ length: FAVORITES_MAX }, (_, i) => fav(`f${i}`, '同名', km('5', 'S', i, i + 1)))
    expect(favoriteState(ten, km('5', 'S', 4, 3))).toBe('saved')
    expect(favoriteState(ten, km('5', 'S', 40, 41))).toBe('full')
  })
})
