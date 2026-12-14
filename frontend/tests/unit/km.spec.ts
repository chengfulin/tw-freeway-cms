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

// 003 T053：FR-005（超出優先於起迄相同）
describe('out of range wins over same endpoints (003 FR-005)', () => {
  const h5 = hw('5')
  it('70／70 → 「里程超出範圍，請修正」, never 「起迄里程需不同」', () => {
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '70', b: '70' }))).toBe('里程超出範圍，請修正')
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '70', b: '70.0' }))).toBe(KM_HINT.outOfRange)
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '70', b: '15' }))).toBe(KM_HINT.outOfRange)
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '15', b: '70' }))).toBe(KM_HINT.outOfRange)
    expect(kmHintWarn(kmHint(h5, form({ highway: '5', direction: 'S', a: '70', b: '70' })))).toBe(true)
    expect(kmQuery(h5, form({ highway: '5', direction: 'S', a: '70', b: '70' }))).toBeNull()
  })
  it('property: any out-of-range endpoint gives outOfRange regardless of equality', () => {
    const outKm = fc.integer({ min: 543, max: 9999 }).map((t) => (t / 10).toFixed(1))
    const anyKm = fc.integer({ min: 0, max: 9999 }).map((t) => (t / 10).toFixed(1))
    fc.assert(
      fc.property(outKm, anyKm, fc.boolean(), (o, x, outIsA) => {
        const f = form({ highway: '5', direction: 'S', a: outIsA ? o : x, b: outIsA ? x : o })
        expect(kmHint(h5, f)).toBe(KM_HINT.outOfRange)
      }),
    )
  })
})

// 003 T053：FR-007（絕對距離、等距取里程較小者、候選含系統交流道與端點）
describe('nearest interchange tie-break and candidates (003 FR-007)', () => {
  it('equidistant → the one with the smaller km', () => {
    // 坪林 14.9、頭城 30.3：22.6 與兩者等距 7.7（浮點相減不等，須以 0.1K 整數比較）
    expect(nearestInterchange(hw('5'), 22.6)).toBe('坪林')
    // 南港系統 0、石碇 4：2 等距
    expect(nearestInterchange(hw('5'), 2)).toBe('南港系統')
    // 頭城 30.3、宜蘭 38：34.15 非一位小數，改取 宜蘭 38、羅東 47 的中點 42.5
    expect(nearestInterchange(hw('5'), 42.5)).toBe('宜蘭')
    // 國 1 汐止 10.5、汐止系統 11.7：11.1 等距
    expect(nearestInterchange(hw('1'), 11.1)).toBe('汐止')
    expect(kmFieldHelp(hw('5'), '22.6', false)).toEqual({ text: '最近交流道：坪林', bad: false })
  })
  it('absolute distance on both sides', () => {
    expect(nearestInterchange(hw('5'), 22.5)).toBe('坪林')
    expect(nearestInterchange(hw('5'), 22.7)).toBe('頭城')
    expect(nearestInterchange(hw('5'), 15)).toBe('坪林')
    expect(nearestInterchange(hw('5'), 14.8)).toBe('坪林')
  })
  it('system interchanges and highway ends are candidates', () => {
    expect(nearestInterchange(hw('1'), 0)).toBe('基隆端')
    expect(nearestInterchange(hw('1'), 3)).toBe('基隆端')
    expect(nearestInterchange(hw('1'), 12)).toBe('汐止系統')
    expect(nearestInterchange(hw('3'), 16)).toBe('南港系統')
    expect(nearestInterchange(hw('5'), 0.5)).toBe('南港系統')
    expect(kmFieldHelp(hw('1'), '0', false)).toEqual({ text: '最近交流道：基隆端', bad: false })
    expect(kmFieldHelp(hw('3'), '16', false)).toEqual({ text: '最近交流道：南港系統', bad: false })
  })
  it('property: result minimises |km − x|; among ties it has the smallest km (every 0.1K of every highway)', () => {
    for (const h of highways) {
      const ics = h.interchanges
      for (let t = Math.round(h.minKm * 10); t <= Math.round(h.maxKm * 10); t++) {
        const km = t / 10
        const dist = (x: number) => Math.abs(Math.round(x * 10) - t)
        const best = Math.min(...ics.map((x) => dist(x.km)))
        const expected = ics.filter((x) => dist(x.km) === best).sort((p, q) => p.km - q.km)[0]!.name
        if (nearestInterchange(h, km) !== expected) {
          expect(`${h.id} ${km} → ${nearestInterchange(h, km)}`).toBe(`${h.id} ${km} → ${expected}`)
        }
      }
    }
  })
  it('no interchanges → null', () => {
    expect(nearestInterchange({ ...hw('5'), interchanges: [] }, 10)).toBeNull()
  })
})

// 003 T053：FR-008（範圍含端點）
describe('range includes both ends (003 FR-008)', () => {
  const h5 = hw('5')
  it('0 and 54.2 are in range, 54.3 is out', () => {
    expect(kmInRange(h5, 0)).toBe(true)
    expect(kmInRange(h5, 54.2)).toBe(true)
    expect(kmInRange(h5, 54.3)).toBe(false)
    expect(kmFieldHelp(h5, '0', true)).toEqual({ text: '最近交流道：南港系統', bad: false })
    expect(kmFieldHelp(h5, '54.2', true)).toEqual({ text: '最近交流道：蘇澳', bad: false })
    expect(kmFieldHelp(h5, '54.3', true)).toEqual({ text: '超出國道 5 號里程範圍（0–54.2K）', bad: true })
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '0', b: '54.2' }))).toBe('')
    expect(kmQuery(h5, form({ highway: '5', direction: 'S', a: '0', b: '54.2' }))).toEqual({ mode: 'km', highway: '5', direction: 'S', a: 0, b: 54.2 })
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '0', b: '54.3' }))).toBe(KM_HINT.outOfRange)
  })
  it('every highway: minKm and maxKm in range, maxKm + 0.1 out', () => {
    for (const h of highways) {
      expect(kmInRange(h, h.minKm)).toBe(true)
      expect(kmInRange(h, h.maxKm)).toBe(true)
      expect(kmInRange(h, Math.round(h.maxKm * 10 + 1) / 10)).toBe(false)
    }
  })
})

// 003 T053：FR-009（7 字元上限、多餘小數點刪除、只有「.」視為未填）＋ 12.345 截為 12.3
describe('field character rules (003 FR-009)', () => {
  const h5 = hw('5')
  it('max 7 characters', () => {
    expect(sanitizeKm('1234567')).toBe('1234567')
    expect(sanitizeKm('12345678')).toBe('1234567')
    expect(sanitizeKm('123456.7')).toBe('123456.')
    expect(sanitizeKm('12.3456789')).toBe('12.3')
  })
  it('second and later dots are dropped', () => {
    expect(sanitizeKm('1.2.3')).toBe('1.2')
    expect(sanitizeKm('1..2')).toBe('1.2')
    expect(sanitizeKm('.1.')).toBe('.1')
  })
  it('12.345 → 12.3', () => {
    expect(sanitizeKm('12.345')).toBe('12.3')
    expect(parseKm(sanitizeKm('12.345'))).toBe(12.3)
  })
  it('only "." is treated as empty', () => {
    expect(parseKm('.')).toBeNull()
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '.', b: '15' }))).toBe('請填入起點與終點里程')
    expect(kmHint(h5, form({ highway: '5', direction: 'S', a: '.', b: '.' }))).toBe(KM_HINT.noEndpoints)
    expect(kmFieldHelp(h5, '.', true)).toEqual({ text: '', bad: false })
    expect(kmQuery(h5, form({ highway: '5', direction: 'S', a: '.', b: '15' }))).toBeNull()
  })
  it('property: output length ≤ 7', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), (s) => {
        expect(sanitizeKm(s).length).toBeLessThanOrEqual(7)
      }),
    )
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
