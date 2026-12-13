import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  INITIAL_RESULT_STATE,
  STALE_AFTER_MS,
  failBanner,
  isStale,
  resultDisplay,
  transition,
  type ResultEvent,
  type ResultState,
} from '@/domain/resultMachine'
import { diffNewEventIds } from '@/domain/eventDiff'
import type { ApiEvent, Snapshot } from '@/domain/types'

// T043：FR-013／FR-014／FR-015／FR-042（data-model §3.3）；純轉換，不含計時（計時見 updateCycle.spec.ts）
const DT = new Date('2026-12-12T08:43:00+08:00')
const min = (m: number) => new Date(DT.getTime() + m * 60_000)

function ev(id: string): ApiEvent {
  return {
    id,
    category: 'congestion',
    highway: '1',
    direction: 'N',
    level: null,
    kmFrom: 106,
    kmTo: 100,
    nearFrom: '頭份',
    nearTo: '新竹系統',
    segments: [{ kmFrom: 106, kmTo: 100, nearFrom: '頭份', nearTo: '新竹系統' }],
    summary: '車速 30 以下',
    sources: [{ boardId: 'b', boardDirection: 'N', boardLevel: null, boardKm: 108.5, text: 't' }],
  }
}
function snap(ids: string[] = ['a'], dataTime = DT): Snapshot {
  return { highway: '1', dataTime, events: ids.map(ev), messages: [] }
}
const fetches = (effects: { type: string }[]) => effects.filter((e) => e.type === 'fetch').length

function ready(over: Partial<Extract<ResultState, { kind: 'ready' }>> = {}): ResultState {
  return { kind: 'ready', data: snap(), updating: false, failedSince: null, ...over }
}

describe('load and initial fetch', () => {
  it('load from any state goes to loading and fetches', () => {
    for (const s of [INITIAL_RESULT_STATE, { kind: 'error' } as ResultState, ready()]) {
      const t = transition(s, { type: 'load' })
      expect(t.state).toEqual({ kind: 'loading' })
      expect(fetches(t.effects)).toBe(1)
    }
  })
  it('success from loading -> ready with restartTimer effect', () => {
    const t = transition({ kind: 'loading' }, { type: 'succeeded', data: snap() })
    expect(t.state).toEqual({ kind: 'ready', data: snap(), updating: false, failedSince: null })
    expect(t.effects).toContainEqual({ type: 'restartTimer' })
    expect(fetches(t.effects)).toBe(0)
  })
  it('failure from loading -> error without scheduling (FR-014, FR-055)', () => {
    const t = transition({ kind: 'loading' }, { type: 'failed', at: min(2) })
    expect(t.state).toEqual({ kind: 'error' })
    expect(t.effects.some((e) => e.type === 'restartTimer')).toBe(false)
    expect(t.effects).toContainEqual({ type: 'clearTimer' })
  })
})

describe('guards (FR-013)', () => {
  const ignoredStates: ResultState[] = [{ kind: 'loading' }, { kind: 'error' }, ready({ updating: true })]
  for (const s of ignoredStates) {
    for (const source of ['auto', 'manual'] as const) {
      it(`ignores ${source} trigger in ${s.kind}${s.kind === 'ready' ? '(updating)' : ''} without counting an attempt`, () => {
        const t = transition(s, { type: 'trigger', source })
        expect(t.state).toBe(s)
        expect(t.effects).toEqual([])
        expect(t.attempted).toBe(false)
      })
    }
  }
  it('trigger in ready(idle) -> updating and fetch, counted as attempt', () => {
    const t = transition(ready(), { type: 'trigger', source: 'auto' })
    expect(t.state).toMatchObject({ kind: 'ready', updating: true })
    expect(t.effects).toContainEqual({ type: 'fetch', reason: 'update', source: 'auto' })
    expect(t.attempted).toBe(true)
  })
  it('error only accepts retry (FR-014)', () => {
    const t = transition({ kind: 'error' }, { type: 'retry' })
    expect(t.state).toEqual({ kind: 'loading' })
    expect(fetches(t.effects)).toBe(1)
    for (const s of [{ kind: 'loading' } as ResultState, ready(), ready({ updating: true })]) {
      const r = transition(s, { type: 'retry' })
      expect(r.state).toBe(s)
      expect(r.effects).toEqual([])
    }
  })
})

describe('update outcomes', () => {
  it('update success replaces data, clears failedSince, restarts timer, diffs new ids (FR-017)', () => {
    const s = ready({ updating: true, failedSince: min(3) })
    const t = transition(s, { type: 'succeeded', data: snap(['a', 'b'], min(4)) })
    expect(t.state).toMatchObject({ kind: 'ready', updating: false, failedSince: null })
    expect((t.state as Extract<ResultState, { kind: 'ready' }>).data.dataTime).toEqual(min(4))
    expect(t.newEventIds).toEqual(['b'])
    expect(t.effects).toContainEqual({ type: 'restartTimer' })
  })
  it('update failure keeps old data and dataTime, sets failedSince once (FR-015)', () => {
    const s = ready({ updating: true })
    const t1 = transition(s, { type: 'failed', at: min(3) })
    expect(t1.state).toMatchObject({ kind: 'ready', updating: false, failedSince: min(3) })
    expect((t1.state as Extract<ResultState, { kind: 'ready' }>).data).toBe((s as Extract<ResultState, { kind: 'ready' }>).data)
    expect(t1.effects).toContainEqual({ type: 'restartTimer' })
    const s2 = transition(t1.state, { type: 'trigger', source: 'auto' }).state
    const t2 = transition(s2, { type: 'failed', at: min(4) })
    expect(t2.state).toMatchObject({ failedSince: min(3) })
  })
  it('update served from stale backend cache counts as failure: banner set, kept once, no new ids (FR-015)', () => {
    const s = ready({ updating: true })
    const t1 = transition(s, { type: 'succeeded', data: snap(['a']), staleAt: min(3) })
    expect(t1.state).toMatchObject({ kind: 'ready', updating: false, failedSince: min(3) })
    expect((t1.state as Extract<ResultState, { kind: 'ready' }>).data.dataTime).toEqual(DT)
    expect(t1.effects).toContainEqual({ type: 'restartTimer' })
    const s2 = transition(t1.state, { type: 'trigger', source: 'auto' }).state
    const t2 = transition(s2, { type: 'succeeded', data: snap(['a']), staleAt: min(4) })
    expect(t2.state).toMatchObject({ failedSince: min(3) })
    // 先前網路失敗的標示也不被 stale 回應清掉
    const s3 = ready({ updating: true, failedSince: min(1) })
    expect(transition(s3, { type: 'succeeded', data: snap(), staleAt: min(2) }).state).toMatchObject({ failedSince: min(1) })
  })
  it('first load served from stale backend cache shows data with fail banner', () => {
    const t = transition({ kind: 'loading' }, { type: 'succeeded', data: snap(), staleAt: min(5) })
    expect(t.state).toMatchObject({ kind: 'ready', failedSince: min(5) })
    expect(failBanner(t.state, min(5))).toBe(5)
  })
  it('ignores late results when not awaiting one', () => {
    const s = ready()
    expect(transition(s, { type: 'succeeded', data: snap(['z']) }).state).toBe(s)
    expect(transition({ kind: 'error' }, { type: 'failed', at: min(1) }).state).toEqual({ kind: 'error' })
  })
})

describe('derived values', () => {
  it('failBanner and stale can coexist (S3-14)', () => {
    const s = ready({ failedSince: min(3) })
    expect(failBanner(s, min(13))).toBe(13)
    expect(isStale(s, min(13))).toBe(true)
    expect(isStale(s, min(10))).toBe(false)
    expect(isStale(s, new Date(DT.getTime() + STALE_AFTER_MS + 1))).toBe(true)
  })
  it('no failBanner without failure', () => {
    expect(failBanner(ready(), min(5))).toBeNull()
    expect(failBanner({ kind: 'error' }, min(5))).toBeNull()
  })
  it('display priority: error > banners > events (FR-042)', () => {
    expect(resultDisplay({ kind: 'error' }, min(2))).toEqual({ kind: 'error' })
    expect(resultDisplay({ kind: 'loading' }, min(2))).toEqual({ kind: 'loading' })
    const d = resultDisplay(ready({ failedSince: min(3) }), min(11))
    expect(d).toMatchObject({ kind: 'ready', ageMin: 11, stale: true })
    if (d.kind !== 'ready') throw new Error('unreachable')
    expect(d.banners).toEqual([
      { tone: 'fail', minutes: 11 },
      { tone: 'warn', minutes: 11 },
    ])
    const d2 = resultDisplay(ready(), min(2))
    expect(d2).toMatchObject({ kind: 'ready', banners: [], stale: false, ageMin: 2 })
  })
  it('AC-P22: n=10 without stale, n=11 with stale', () => {
    const s = ready({ failedSince: min(3) })
    const d8 = resultDisplay(s, min(10))
    const d9 = resultDisplay(s, min(11))
    expect(d8.kind === 'ready' && d8.banners).toEqual([{ tone: 'fail', minutes: 10 }])
    expect(d9.kind === 'ready' && d9.banners.map((b) => b.tone)).toEqual(['fail', 'warn'])
  })
  it('update success reports new ids via eventDiff (logic lives in domain/eventDiff.ts)', () => {
    const t = transition(ready({ updating: true }), { type: 'succeeded', data: snap(['a', 'b', 'c']) })
    expect(t.newEventIds).toEqual(['b', 'c'])
    expect(t.newEventIds).toEqual(diffNewEventIds(snap(['a']), snap(['a', 'b', 'c'])))
    expect(transition({ kind: 'loading' }, { type: 'succeeded', data: snap(['a']) }).newEventIds).toEqual([])
  })
})

describe('property: no fetch while loading, error or updating (FR-013)', () => {
  const eventArb: fc.Arbitrary<ResultEvent> = fc.oneof(
    fc.constant<ResultEvent>({ type: 'load' }),
    fc.constant<ResultEvent>({ type: 'retry' }),
    fc.constantFrom<ResultEvent>({ type: 'trigger', source: 'auto' }, { type: 'trigger', source: 'manual' }),
    fc.array(fc.constantFrom('a', 'b', 'c'), { maxLength: 3 }).map<ResultEvent>((ids) => ({ type: 'succeeded', data: snap(ids) })),
    fc.integer({ min: 0, max: 30 }).map<ResultEvent>((m) => ({ type: 'failed', at: min(m) })),
  )
  it('triggers in non-idle states never produce fetch', () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
        let s: ResultState = INITIAL_RESULT_STATE
        for (const e of events) {
          const busy = s.kind !== 'ready' || s.updating
          const t = transition(s, e)
          if (e.type === 'trigger' && busy) {
            expect(fetches(t.effects)).toBe(0)
            expect(t.attempted).toBe(false)
          }
          if (t.state.kind === 'ready' && t.state.updating) expect(s.kind === 'ready').toBe(true)
          s = t.state
        }
      }),
    )
  })
})
