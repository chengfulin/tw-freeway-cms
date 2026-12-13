import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { FakeApi } from '../fakes/fakeApi'
import { resetServices, setServices } from '@/services/registry'
import { useMasterDataStore } from '@/stores/masterData'
import { IC_HINT, useQueryStore } from '@/stores/query'

// T056：queryStore（data-model §3.2；FR-022、FR-023、FR-024、FR-035、FR-061）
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

describe('「改用路段查詢」reset (FR-035)', () => {
  it('with judged highway: ic mode, highway prefilled, endpoints empty, both off', () => {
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
    q.touchKm('a')
    q.resetForRouteQuery('3')
    expect(q.km).toEqual({ highway: '', direction: '', a: '', b: '', touchedA: false, touchedB: false })
    expect(q.tab).toBe('route')
    expect(q.mode).toBe('ic')
    expect(q.ic).toEqual({ highway: '3', from: '', to: '', both: false })
    expect(q.icHint).toBe('請選擇起點與終點交流道')
  })
  it('without highway: everything empty', () => {
    const q = useQueryStore()
    q.setIcHighway('1')
    q.setIcBoth(true)
    q.resetForRouteQuery(null)
    expect(q.ic).toEqual({ highway: '', from: '', to: '', both: false })
    expect(q.icHint).toBe('請先選擇國道')
  })
})
