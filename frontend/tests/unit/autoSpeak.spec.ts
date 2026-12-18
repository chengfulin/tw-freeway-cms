import { describe, expect, it } from 'vitest'
import { autoSpeakText, displayedSummary, newEventsForAutoSpeak, nextAnnounce } from '@/domain/autoSpeak'
import type { AheadSummaryInput, RouteSummaryInput, SummaryEvent } from '@/domain/summary'
import type { Category } from '@/domain/types'
import { lateEvent } from '../fakes/fakeApi'

// T099：newEventsForAutoSpeak（FR-048）；句子沿用 composeSummary 的事件句（composeNewEventsSummary）。
const ALL: Category[] = ['accident', 'obstacle', 'congestion', 'work', 'weather']
const all = () => new Set(ALL)
const without = (...cs: Category[]) => new Set(ALL.filter((c) => !cs.includes(c)))

function ev(id: string, category: Category, over: Partial<SummaryEvent> = {}): SummaryEvent {
  return {
    id,
    category,
    direction: 'S',
    level: null,
    kmFrom: 32,
    kmTo: 32,
    nearFrom: '安坑',
    nearTo: null,
    summary: '外側車道封閉',
    sources: [],
    ...over,
  }
}

// AC-P24：國 3 南向約 31.6K、前方 1 公里；新增 N1 壅塞 32.3–33.6K（距離 0.7）
const n1 = (): SummaryEvent => ({ ...lateEvent(), direction: 'S', distance: 0.7 })
const acc = ev('acc', 'accident', { distance: 0.4 })
const farJam = ev('far', 'congestion', { kmFrom: 39.2, kmTo: 41, nearFrom: '中和', nearTo: '土城', distance: 7.6 })

function ahead(main: SummaryEvent[], beyond: SummaryEvent | null = null): AheadSummaryInput {
  return { mode: 'ahead', aheadKm: 1, main, beyond }
}

describe('newEventsForAutoSpeak (FR-048)', () => {
  it('picks new events in the main range with selected categories', () => {
    const input = ahead([acc, n1()], farJam)
    expect(newEventsForAutoSpeak(input, [n1().id], all(), 'auto').map((e) => e.id)).toEqual([n1().id])
  })

  it('ignores new events beyond the main range (更前方)', () => {
    const input = ahead([acc], farJam)
    expect(newEventsForAutoSpeak(input, ['far'], all(), 'auto')).toEqual([])
  })

  it('ignores new events of deselected categories', () => {
    const input = ahead([acc, n1()])
    expect(newEventsForAutoSpeak(input, [n1().id], without('congestion'), 'auto')).toEqual([])
  })

  it('manual refresh never triggers (AC-17, AC-P25)', () => {
    const input = ahead([acc, n1()])
    expect(newEventsForAutoSpeak(input, [n1().id], all(), 'manual')).toEqual([])
    expect(autoSpeakText(input, { source: 'manual', newEventIds: [n1().id] }, all())).toBeNull()
  })

  it('no new events -> nothing', () => {
    expect(newEventsForAutoSpeak(ahead([acc]), [], all(), 'auto')).toEqual([])
    expect(autoSpeakText(ahead([acc]), { source: 'auto', newEventIds: [] }, all())).toBeNull()
  })

  it('route mode takes main-range events from all zones', () => {
    const input: RouteSummaryInput = {
      mode: 'route',
      shortLabel: '國 1',
      zones: [
        { direction: 'N', span: { kind: 'ic', from: '頭份', to: '新竹' }, events: [ev('a', 'accident', { direction: 'N' })] },
        { direction: 'S', span: { kind: 'ic', from: '新竹', to: '頭份' }, events: [ev('b', 'obstacle')] },
      ],
    }
    expect(newEventsForAutoSpeak(input, ['b', 'zzz'], all(), 'auto').map((e) => e.id)).toEqual(['b'])
    expect(autoSpeakText(input, { source: 'auto', newEventIds: ['b'] }, all())).toBe('新狀況，32K 安坑有障礙。')
  })
})

describe('auto speak text (AC-P24)', () => {
  it('speaks 新狀況 sentence for the new main-range congestion', () => {
    const input = ahead([acc, n1()], farJam)
    expect(autoSpeakText(input, { source: 'auto', newEventIds: [n1().id] }, all())).toBe(
      '新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。',
    )
  })
})

describe('announce state: 新狀況 summary persists until next update / filter / distance change', () => {
  const text = '新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。'
  const base = '前方 1 公里有事故、壅塞。'

  it('auto trigger replaces displayed summary with 新狀況 sentence', () => {
    const a = nextAnnounce({ type: 'updated', text })
    expect(displayedSummary(base, a)).toBe(text)
  })

  it('stays across minute ticks (no event) and clears on next update without new events', () => {
    const a = nextAnnounce({ type: 'updated', text })
    expect(displayedSummary(base, a)).toBe(text)
    const b = nextAnnounce({ type: 'updated', text: null })
    expect(displayedSummary(base, b)).toBe(base)
  })

  it('clears on filter change', () => {
    expect(nextAnnounce({ type: 'updated', text })).toBe(text)
    expect(nextAnnounce({ type: 'filterChanged' })).toBeNull()
  })

  it('clears on distance change', () => {
    expect(nextAnnounce({ type: 'updated', text })).toBe(text)
    expect(nextAnnounce({ type: 'distanceChanged' })).toBeNull()
  })

  it('a failed update (ok=false, no text) also clears (失敗也算一次更新)', () => {
    expect(displayedSummary(base, nextAnnounce({ type: 'updated', text: null }))).toBe(base)
  })
})
