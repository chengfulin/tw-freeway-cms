import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ageMin,
  dataTimeText,
  directionLabel,
  formatClockTaipei,
  formatKm,
  formatKmFixed,
  formatKmRange,
  formatPosition,
  levelLabel,
  num1,
  round1,
  tenths,
} from '@/domain/format'

// T041：FR-009（資料時間 Asia/Taipei）、FR-011（從未取得「—」）、FR-018（位置＝里程起迄＋最近交流道）
const DATA_TIME = new Date('2026-12-12T08:43:00+08:00')
const at = (hhmmss: string) => new Date(`2026-12-12T${hhmmss}+08:00`)

describe('directionLabel', () => {
  it('maps N S E W to Chinese labels', () => {
    expect(directionLabel('N')).toBe('北向')
    expect(directionLabel('S')).toBe('南向')
    expect(directionLabel('E')).toBe('東向')
    expect(directionLabel('W')).toBe('西向')
  })
})

describe('levelLabel', () => {
  it('maps surface elevated null', () => {
    expect(levelLabel('surface')).toBe('平面')
    expect(levelLabel('elevated')).toBe('高架')
    expect(levelLabel(null)).toBe('')
  })
})

describe('km formatting', () => {
  it('rounds to one decimal and trims trailing zero', () => {
    expect(num1(96)).toBe('96')
    expect(num1(31.2)).toBe('31.2')
    expect(num1(31.25)).toBe('31.3')
    expect(formatKm(31.2)).toBe('31.2K')
    expect(formatKm(96.0)).toBe('96K')
  })
  it('fixed one decimal for board positions', () => {
    expect(formatKmFixed(105)).toBe('105.0K')
    expect(formatKmFixed(31.2)).toBe('31.2K')
  })
  it('range keeps travel order with en dash', () => {
    expect(formatKmRange(106, 100)).toBe('106–100K')
    expect(formatKmRange(31, 34)).toBe('31–34K')
    expect(formatKmRange(32, 32)).toBe('32K')
  })
})

describe('formatPosition (FR-018)', () => {
  it('range with two interchanges', () => {
    expect(formatPosition({ kmFrom: 31, kmTo: 34, nearFrom: '安坑', nearTo: '中和' })).toBe('31–34K（安坑–中和）')
  })
  it('range with single interchange', () => {
    expect(formatPosition({ kmFrom: 108, kmTo: 107, nearFrom: '頭份', nearTo: null })).toBe('108–107K（頭份）')
  })
  it('single point', () => {
    expect(formatPosition({ kmFrom: 96, kmTo: 96, nearFrom: '新竹', nearTo: null })).toBe('96K（新竹）')
  })
  it('dedupes identical names and omits brackets when no name', () => {
    expect(formatPosition({ kmFrom: 1, kmTo: 2, nearFrom: '甲', nearTo: '甲' })).toBe('1–2K（甲）')
    expect(formatPosition({ kmFrom: 1, kmTo: 2, nearFrom: null, nearTo: null })).toBe('1–2K')
  })
})

describe('ageMin', () => {
  it('floors minutes', () => {
    expect(ageMin(at('08:45:00'), DATA_TIME)).toBe(2)
    expect(ageMin(at('08:45:59'), DATA_TIME)).toBe(2)
    expect(ageMin(at('08:54:00'), DATA_TIME)).toBe(11)
  })
  it('is 0 when under one minute (and never negative)', () => {
    expect(ageMin(at('08:43:30'), DATA_TIME)).toBe(0)
    expect(ageMin(at('08:42:00'), DATA_TIME)).toBe(0)
  })
  it('property: equals floor of elapsed minutes for non-negative elapsed', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000 }), (ms) => {
        expect(ageMin(new Date(DATA_TIME.getTime() + ms), DATA_TIME)).toBe(Math.floor(ms / 60000))
      }),
    )
  })
})

describe('data time text (FR-009, FR-011)', () => {
  it('formats clock in Asia/Taipei regardless of input offset', () => {
    expect(formatClockTaipei(new Date('2026-12-12T00:43:00Z'))).toBe('08:43')
    expect(formatClockTaipei(new Date('2026-12-12T16:05:00Z'))).toBe('00:05')
  })
  it('renders 08:43（2 分鐘前）', () => {
    expect(dataTimeText(DATA_TIME, at('08:45:00'))).toBe('08:43（2 分鐘前）')
  })
  it('renders dash when never fetched', () => {
    expect(dataTimeText(null, at('08:45:00'))).toBe('—')
  })
})

describe('tenths（0.1 公里整數化，PR review 統一自 vertical／km／filter）', () => {
  it('rounds km to an integer count of 0.1 km', () => {
    expect(tenths(22.6)).toBe(226)
    expect(tenths(14.9)).toBe(149)
    expect(tenths(30.3)).toBe(303)
    expect(Math.abs(tenths(14.9) - tenths(22.6))).toBe(Math.abs(tenths(30.3) - tenths(22.6)))
    expect(tenths(31.25)).toBe(313)
    expect(tenths(0)).toBe(0)
  })

  it('equals round1 × 10 for any km', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: 400, noNaN: true }), (km) => tenths(km) === Math.round(round1(km) * 10)))
  })
})
