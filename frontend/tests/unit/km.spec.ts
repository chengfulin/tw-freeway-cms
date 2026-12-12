import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createPinia, setActivePinia } from 'pinia'
import {
  KM_HINT,
  emptyKmForm,
  kmDirectionOptions,
  kmFieldHelp,
  kmHint,
  kmHintWarn,
  kmInRange,
  kmQuery,
  kmRangeError,
  nearestInterchange,
  parseKm,
  sanitizeKm,
  type KmForm,
} from '@/domain/km'
import { routeLabel, routeView } from '@/domain/route'
import { snapshotFromStatus, type Category, type Highway, type HighwayId, type HighwaysResponse, type StatusResponse } from '@/domain/types'
import { resetServices, setServices } from '@/services/registry'
import { useMasterDataStore } from '@/stores/masterData'
import { useQueryStore } from '@/stores/query'
import { FakeApi, loadSnapshot } from '../fakes/fakeApi'

// T088：里程子模式（data-model §3.1、§3.2；FR-025～FR-029）
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
const form = (p: Partial<KmForm>): KmForm => ({ ...emptyKmForm(), ...p })

describe('sanitizeKm (FR-026)', () => {
  it('keeps digits and one dot, truncates to one decimal', () => {
    expect(sanitizeKm('12.345')).toBe('12.3')
    expect(sanitizeKm('1a2b')).toBe('12')
    expect(sanitizeKm('-5')).toBe('5')
    expect(sanitizeKm('1.2.3')).toBe('1.2')
    expect(sanitizeKm('..')).toBe('.')
    expect(sanitizeKm('３0')).toBe('0')
    expect(sanitizeKm('')).toBe('')
  })
  it('property: output only digits and at most one dot with ≤1 decimal; idempotent', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const v = sanitizeKm(s)
        expect(v).toMatch(/^\d*(\.\d?)?$/)
        expect(sanitizeKm(v)).toBe(v)
      }),
    )
  })
  it('parseKm', () => {
    expect(parseKm('')).toBeNull()
    expect(parseKm('.')).toBeNull()
    expect(parseKm('12.')).toBe(12)
    expect(parseKm('.5')).toBe(0.5)
    expect(parseKm('30')).toBe(30)
  })
})

describe('range [0, maxKm] from master data (FR-027)', () => {
  it('國 5 is 0–54.2', () => {
    expect(kmInRange(hw('5'), 0)).toBe(true)
    expect(kmInRange(hw('5'), 54.2)).toBe(true)
    expect(kmInRange(hw('5'), 54.3)).toBe(false)
    expect(kmInRange(hw('5'), 60)).toBe(false)
    expect(kmRangeError(hw('5'))).toBe('超出國道 5 號里程範圍（0–54.2K）')
    expect(kmRangeError(hw('2'))).toBe('超出國道 2 號里程範圍（0–20.4K）')
  })
  it('field help: red only after leaving the field', () => {
    expect(kmFieldHelp(hw('5'), '60', false)).toEqual({ text: '', bad: false })
    expect(kmFieldHelp(hw('5'), '60', true)).toEqual({ text: '超出國道 5 號里程範圍（0–54.2K）', bad: true })
    expect(kmFieldHelp(hw('5'), '', true)).toEqual({ text: '', bad: false })
    expect(kmFieldHelp(undefined, '12', true)).toEqual({ text: '', bad: false })
  })
})

describe('nearest interchange (FR-028)', () => {
  it('國 5 12.3 → 坪林', () => {
    expect(nearestInterchange(hw('5'), 12.3)).toBe('坪林')
    expect(nearestInterchange(hw('5'), 0)).toBe('南港系統')
    expect(nearestInterchange(hw('5'), 54.2)).toBe('蘇澳')
    expect(kmFieldHelp(hw('5'), '12.3', false)).toEqual({ text: '最近交流道：坪林', bad: false })
  })
})

describe('guidance text sequence (FR-025, FR-027, FR-029)', () => {
  const h5 = hw('5')
  it('no highway → no direction → endpoints → out of range → same → ready', () => {
    expect(kmHint(undefined, form({}))).toBe('請先選擇國道')
    expect(kmHint(h5, form({ highway: '5' }))).toBe('請選擇方向')
    expect(kmHint(h5, form({ highway: '5', direction: 'S' }))).toBe('請填入起點與終點里程')
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '60' }))).toBe(KM_HINT.noEndpoints)
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '60', b: '15' }))).toBe('里程超出範圍，請修正')
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '20', b: '20' }))).toBe('起迄里程需不同')
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '20', b: '20.0' }))).toBe(KM_HINT.same)
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '30', b: '15' }))).toBe('')
  })
  it('warn styling only for out-of-range and same', () => {
    expect(kmHintWarn(KM_HINT.outOfRange)).toBe(true)
    expect(kmHintWarn(KM_HINT.same)).toBe(true)
    expect(kmHintWarn(KM_HINT.noDirection)).toBe(false)
    expect(kmHintWarn('')).toBe(false)
  })
  it('direction must belong to the highway', () => {
    expect(kmHint(hw('2'), form({ highway: '2', direction: 'S', a: '1', b: '2' }))).toBe(KM_HINT.noDirection)
  })
})

describe('km RouteQuery (data-model §3.1)', () => {
  it('one decimal, order kept as entered; query disabled when not ready', () => {
    const h5 = hw('5')
    expect(kmQuery(h5, form({ highway: '5', direction: 'S', a: '30', b: '15' }))).toEqual({ mode: 'km', highway: '5', direction: 'S', a: 30, b: 15 })
    expect(kmQuery(h5, form({ highway: '5', direction: 'N', a: '12.3', b: '0.5' }))).toEqual({ mode: 'km', highway: '5', direction: 'N', a: 12.3, b: 0.5 })
    expect(kmQuery(h5, form({ highway: '5', direction: 'S', a: '60', b: '15' }))).toBeNull()
    expect(kmQuery(h5, form({ highway: '5', direction: 'S', a: '20', b: '20' }))).toBeNull()
    expect(kmQuery(h5, form({ highway: '5', a: '30', b: '15' }))).toBeNull()
  })
  it('endpoint order does not matter: range is low→high (FR-026)', () => {
    const h5 = hw('5')
    const q1 = kmQuery(h5, form({ highway: '5', direction: 'S', a: '30', b: '15' }))
    const q2 = kmQuery(h5, form({ highway: '5', direction: 'S', a: '15', b: '30' }))
    if (!q1 || !q2) throw new Error('expected queries')
    expect(routeLabel(h5, q1)).toBe('國 5 南向 15–30K')
    expect(routeLabel(h5, q2)).toBe('國 5 南向 15–30K')
    const all = new Set<Category>(['accident', 'obstacle', 'congestion', 'work', 'weather'])
    const snap = snapshotFromStatus(loadSnapshot<StatusResponse>('status-5'))
    const v1 = routeView(snap, q1, all, h5)
    const v2 = routeView(snap, q2, all, h5)
    expect(v1.zones.map((z) => [z.lo, z.hi])).toEqual([[15, 30]])
    expect(v1.counts).toEqual(v2.counts)
  })
})

describe('direction options (FR-025)', () => {
  it('國 2 東向／西向; others 北向／南向', () => {
    expect(kmDirectionOptions(hw('2')).map((o) => o.label)).toEqual(['東向', '西向'])
    expect(kmDirectionOptions(hw('5')).map((o) => o.label)).toEqual(['北向', '南向'])
    expect(kmDirectionOptions(undefined).map((o) => o.label)).toEqual(['北向', '南向'])
  })
})

describe('queryStore km fields', () => {
  beforeEach(async () => {
    setActivePinia(createPinia())
    setServices({ api: new FakeApi() })
    await useMasterDataStore().loadHighways()
  })
  afterEach(() => resetServices())

  it('typing sanitizes; blur marks touched; changing highway clears direction, km and touched (FR-025)', () => {
    const q = useQueryStore()
    q.setKmHighway('5')
    expect(q.kmHint).toBe('請選擇方向')
    q.setKmDirection('S')
    q.setKmA('12.345')
    expect(q.km.a).toBe('12.3')
    expect(q.kmHelpA).toEqual({ text: '最近交流道：坪林', bad: false })
    q.setKmA('60')
    q.setKmB('15')
    expect(q.kmQuery).toBeNull()
    expect(q.kmHelpA.bad).toBe(false)
    q.touchKm('a')
    expect(q.kmHelpA).toEqual({ text: '超出國道 5 號里程範圍（0–54.2K）', bad: true })
    expect(q.kmHint).toBe('里程超出範圍，請修正')
    q.setKmHighway('2')
    expect(q.km).toEqual({ highway: '2', direction: '', a: '', b: '', touchedA: false, touchedB: false })
    expect(q.kmDirections.map((o) => o.label)).toEqual(['東向', '西向'])
    expect(q.kmHint).toBe('請選擇方向')
  })
  it('submitKm records lastQuery; restore brings the km form back (FR-024)', () => {
    const q = useQueryStore()
    q.setKmHighway('5')
    q.setKmDirection('S')
    q.setKmA('30')
    q.setKmB('15')
    const sent = q.submitKm()
    expect(sent).toEqual({ mode: 'km', highway: '5', direction: 'S', a: 30, b: 15 })
    expect(q.lastQuery).toEqual(sent)
    q.setKmHighway('2')
    q.setMode('ic')
    expect(q.restoreLastQuery()).toBe(true)
    expect(q.mode).toBe('km')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '30', b: '15', touchedA: false, touchedB: false })
    expect(q.kmHint).toBe('')
  })
})
