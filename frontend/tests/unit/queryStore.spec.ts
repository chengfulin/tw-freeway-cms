import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { FakeApi } from '../fakes/fakeApi'
import { resetServices, setServices } from '@/services/registry'
import { useMasterDataStore } from '@/stores/masterData'
import { IC_HINT, useQueryStore } from '@/stores/query'

// T056：queryStore（data-model §3.2；FR-022、FR-023、FR-024、FR-035、FR-061）
// 003 T052：data-model §6（FR-004）
beforeEach(async () => {
  setActivePinia(createPinia())
  setServices({ api: new FakeApi() })
  await useMasterDataStore().loadHighways()
})
afterEach(() => resetServices())

describe('guidance text sequence (FR-022)', () => {
  it('no highway → no endpoints → same → ready', () => {
    const q = useQueryStore()
    expect(q.icHint).toBe('請先選擇國道')
    expect(q.icQuery).toBeNull()
    q.setIcHighway('1')
    expect(q.icHint).toBe('請選擇起點與終點交流道')
    q.setIcFrom('新竹')
    expect(q.icHint).toBe(IC_HINT.noEndpoints)
    q.setIcTo('新竹')
    expect(q.icHint).toBe('起點與終點需選不同交流道')
    expect(q.icHintWarn).toBe(true)
    expect(q.icQuery).toBeNull()
    expect(q.submitIc()).toBeNull()
    q.setIcFrom('頭份')
    expect(q.icHint).toBe('')
    expect(q.icHintWarn).toBe(false)
    expect(q.icQuery).toEqual({ mode: 'ic', highway: '1', from: '頭份', to: '新竹', both: false })
  })
})

describe('direction text (FR-061)', () => {
  it('— / 北向 / 雙向', () => {
    const q = useQueryStore()
    expect(q.icDirectionText).toBe('方向：—')
    q.setIcBoth(true)
    expect(q.icDirectionText).toBe('方向：—')
    q.setIcBoth(false)
    q.setIcHighway('1')
    q.setIcFrom('頭份')
    q.setIcTo('新竹')
    expect(q.icDirectionText).toBe('方向：北向')
    q.setIcTo('頭份')
    expect(q.icDirectionText).toBe('方向：—')
    q.setIcBoth(true)
    expect(q.icDirectionText).toBe('方向：雙向')
    q.setIcFrom('汐止')
    q.setIcTo('林口')
    q.setIcBoth(false)
    expect(q.icDirectionText).toBe('方向：南向')
  })
})

describe('changing highway (FR-023)', () => {
  it('clears endpoints, keeps both', () => {
    const q = useQueryStore()
    q.setIcHighway('1')
    q.setIcFrom('頭份')
    q.setIcTo('新竹')
    q.setIcBoth(true)
    q.setIcHighway('3')
    expect(q.ic).toEqual({ highway: '3', from: '', to: '', both: true })
    expect(q.icHint).toBe('請選擇起點與終點交流道')
  })
})

describe('lastQuery restore (FR-024)', () => {
  it('submit records lastQuery; restore brings the form back', () => {
    const q = useQueryStore()
    q.setIcHighway('1')
    q.setIcFrom('汐止')
    q.setIcTo('林口')
    const sent = q.submitIc()
    expect(sent).toEqual({ mode: 'ic', highway: '1', from: '汐止', to: '林口', both: false })
    expect(q.lastQuery).toEqual(sent)
    q.setIcHighway('3')
    q.setIcBoth(true)
    expect(q.restoreLastQuery()).toBe(true)
    expect(q.mode).toBe('ic')
    expect(q.ic).toEqual({ highway: '1', from: '汐止', to: '林口', both: false })
    expect(q.icDirectionText).toBe('方向：南向')
  })
  it('restore from a query set by the result page (URL / favourite)', () => {
    const q = useQueryStore()
    q.setLastQuery({ mode: 'ic', highway: '1', from: '頭份', to: '新竹', both: true })
    expect(q.restoreLastQuery()).toBe(true)
    expect(q.ic).toEqual({ highway: '1', from: '頭份', to: '新竹', both: true })
  })
  it('nothing to restore', () => {
    expect(useQueryStore().restoreLastQuery()).toBe(false)
  })
})

describe('「改用路段查詢」reset (FR-035; 003 FR-004)', () => {
  // 003 T052：001 FR-035「里程欄位一併清空」改版取代——只重設交流道子模式，里程子模式不變（data-model §6）
  it('with judged highway: ic mode, highway prefilled, endpoints empty, both off; km sub-mode untouched', () => {
    const q = useQueryStore()
    q.setMode('km')
    q.setTab('ahead')
    q.setIcHighway('1')
    q.setIcFrom('頭份')
    q.setIcTo('新竹')
    q.setIcBoth(true)
    q.setKmHighway('5')
    q.setKmDirection('S')
    q.setKmA('60')
    q.setKmB('70')
    q.touchKm('a')
    q.touchKm('b')
    q.resetForRouteQuery('3')
    // 0.2.0 queryStore.spec.ts:113 → 003 FR-004：km 國道／方向／起迄／touchedA/B 不變
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '60', b: '70', touchedA: true, touchedB: true })
    expect(q.kmHelpA).toEqual({ text: '超出國道 5 號里程範圍（0–54.2K）', bad: true })
    expect(q.kmHelpB).toEqual({ text: '超出國道 5 號里程範圍（0–54.2K）', bad: true })
    expect(q.tab).toBe('route')
    expect(q.mode).toBe('ic')
    expect(q.ic).toEqual({ highway: '3', from: '', to: '', both: false })
    expect(q.icHint).toBe('請選擇起點與終點交流道')
    // 切回里程子模式：國道（5，非 ic 帶入的 3）、方向、里程與紅框仍在（US4 情境 16）
    q.setMode('km')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '60', b: '70', touchedA: true, touchedB: true })
    expect(q.kmHint).toBe('里程超出範圍，請修正')
  })
  it('without highway: everything empty', () => {
    const q = useQueryStore()
    q.setIcHighway('1')
    q.setIcBoth(true)
    q.resetForRouteQuery(null)
    expect(q.ic).toEqual({ highway: '', from: '', to: '', both: false })
    expect(q.icHint).toBe('請先選擇國道')
  })
  it('without highway: km sub-mode untouched (including empty touched form)', () => {
    const q = useQueryStore()
    q.setKmHighway('2')
    q.setKmDirection('E')
    q.setKmA('1.5')
    q.touchKm('a')
    q.resetForRouteQuery(null)
    expect(q.km).toEqual({ highway: '2', direction: 'E', a: '1.5', b: '', touchedA: true, touchedB: false })
  })
})

// 003 T052：首頁表單規則（data-model §6 表逐列，FR-004）
describe('home form rules per data-model §6 (003 FR-004)', () => {
  const touchedKm5 = () => {
    const q = useQueryStore()
    q.setKmHighway('5')
    q.setKmDirection('S')
    q.setKmA('60')
    q.setKmB('15')
    q.touchKm('a')
    q.touchKm('b')
    return q
  }
  it('row 1 setKmHighway: ic untouched; km clears direction, endpoints, touched', () => {
    const q = touchedKm5()
    q.setIcHighway('1')
    q.setIcFrom('頭份')
    q.setIcTo('新竹')
    q.setIcBoth(true)
    q.setKmHighway('3')
    expect(q.km).toEqual({ highway: '3', direction: '', a: '', b: '', touchedA: false, touchedB: false })
    expect(q.ic).toEqual({ highway: '1', from: '頭份', to: '新竹', both: true })
    // 5→3→5（AC-P8）：仍是清空狀態
    q.setKmHighway('5')
    expect(q.km).toEqual({ highway: '5', direction: '', a: '', b: '', touchedA: false, touchedB: false })
  })
  it('row 1 setKmHighway with the same highway is a no-op', () => {
    const q = touchedKm5()
    q.setKmHighway('5')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '60', b: '15', touchedA: true, touchedB: true })
  })
  it('row 2 setIcHighway: km untouched', () => {
    const q = touchedKm5()
    q.setIcHighway('1')
    q.setIcHighway('3')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '60', b: '15', touchedA: true, touchedB: true })
  })
  it('row 3 setMode: ic and km untouched', () => {
    const q = touchedKm5()
    q.setIcHighway('1')
    q.setIcFrom('汐止')
    q.setIcTo('林口')
    q.setMode('ic')
    q.setMode('km')
    q.setMode('ic')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '60', b: '15', touchedA: true, touchedB: true })
    expect(q.ic).toEqual({ highway: '1', from: '汐止', to: '林口', both: false })
  })
  it('row 4 setKmA/B: only the value changes, touched kept (AC-P3, AC-P4)', () => {
    const q = touchedKm5()
    q.setKmA('')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '', b: '15', touchedA: true, touchedB: true })
    expect(q.kmHelpA).toEqual({ text: '', bad: false })
    q.setKmA('70')
    expect(q.kmHelpA).toEqual({ text: '超出國道 5 號里程範圍（0–54.2K）', bad: true })
    q.setKmB('')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '70', b: '', touchedA: true, touchedB: true })
  })
  it('row 6 restoreQuery km: values restored, touched reset (AC-P9)', () => {
    const q = touchedKm5()
    q.setLastQuery({ mode: 'km', highway: '5', direction: 'S', a: 30, b: 15 })
    expect(q.restoreLastQuery()).toBe(true)
    expect(q.mode).toBe('km')
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '30', b: '15', touchedA: false, touchedB: false })
    q.setKmA('70')
    expect(q.kmHelpA).toEqual({ text: '', bad: false })
    expect(q.kmHint).toBe('里程超出範圍，請修正')
  })
  it('row 6 restoreQuery ic: km untouched (AC-P9 reverse)', () => {
    const q = touchedKm5()
    q.setLastQuery({ mode: 'ic', highway: '1', from: '頭份', to: '新竹', both: false })
    expect(q.restoreLastQuery()).toBe(true)
    expect(q.mode).toBe('ic')
    expect(q.ic).toEqual({ highway: '1', from: '頭份', to: '新竹', both: false })
    expect(q.km).toEqual({ highway: '5', direction: 'S', a: '60', b: '15', touchedA: true, touchedB: true })
  })
})
