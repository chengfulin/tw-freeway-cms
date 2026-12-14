import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { FakeApi } from '../fakes/fakeApi'
import { FakeClock } from '@/services/fakes/fakeClock'
import { resetServices, setServices } from '@/services/registry'
import { useResultStore } from '@/stores/result'
import { msToNextMinute, useUpdateCycle, UPDATE_INTERVAL_MS, type UpdateResult } from '@/composables/useUpdateCycle'
import { ageMin } from '@/domain/format'
import { failBanner, isStale, resultDisplay } from '@/domain/resultMachine'
import type { HighwayId } from '@/domain/types'

// T045：FR-012／FR-013／FR-014／FR-055；useUpdateCycle 為更新週期與計時唯一擁有者（S3／S4）
let api: FakeApi
let clock: FakeClock

beforeEach(() => {
  setActivePinia(createPinia())
  api = new FakeApi()
  clock = new FakeClock()
  setServices({ api, clock })
})
afterEach(() => resetServices())

async function tick(ms: number) {
  clock.advance(ms)
  await flushPromises()
}

function setup(opts: Partial<Parameters<typeof useUpdateCycle>[0]> = {}, hw: HighwayId = '1') {
  const results: UpdateResult[] = []
  const cycle = useUpdateCycle({ highway: () => hw, onUpdated: (r) => results.push(r), ...opts })
  return { cycle, results, store: useResultStore() }
}

describe('60 s auto update (FR-012)', () => {
  it('updates every 60 s after initial load', async () => {
    const { cycle } = setup()
    await cycle.start()
    expect(api.count('status')).toBe(1)
    await tick(UPDATE_INTERVAL_MS - 1)
    expect(api.count('status')).toBe(1)
    await tick(1)
    expect(api.count('status')).toBe(2)
    await tick(UPDATE_INTERVAL_MS)
    expect(api.count('status')).toBe(3)
    cycle.stop()
  })

  it('manual refresh restarts the 60 s count', async () => {
    const { cycle } = setup()
    await cycle.start()
    await tick(30_000)
    await cycle.refresh()
    expect(api.count('status')).toBe(2)
    await tick(59_000)
    expect(api.count('status')).toBe(2)
    await tick(1_000)
    expect(api.count('status')).toBe(3)
    cycle.stop()
  })

  it('failed update also restarts the count, keeps data (no clearing)', async () => {
    const { cycle, store } = setup()
    await cycle.start()
    api.failNext('status', 503)
    await tick(60_000)
    expect(api.count('status')).toBe(2)
    expect(store.state.kind).toBe('ready')
    expect(failBanner(store.state, clock.now())).toBe(3)
    await tick(60_000)
    expect(api.count('status')).toBe(3)
    expect(failBanner(store.state, clock.now())).toBeNull()
    cycle.stop()
  })
})

describe('AC-U1 60 s auto update then restart the count after completion (003 T041)', () => {
  // 003 T041（AC-U1）：既有 :38「updates every 60 s after initial load」與 :51「manual refresh restarts the 60 s count」
  // 的 FakeApi 立即回應，無法分辨「觸發時起算」與「完成後起算」；本案讓自動更新取數 5 秒才完成。
  it('slow auto update: next auto update is 60 s after completion, not after the trigger', async () => {
    const { cycle, store, results } = setup()
    await cycle.start()
    api.pause()
    await tick(UPDATE_INTERVAL_MS)
    expect(api.count('status')).toBe(2)
    expect(store.state).toMatchObject({ kind: 'ready', updating: true })
    await tick(5_000)
    api.release()
    await flushPromises()
    expect(results.map((r) => r.source)).toEqual(['auto'])
    // 若自觸發時起算，第 3 次會在 55 s 後發生
    await tick(UPDATE_INTERVAL_MS - 1)
    expect(api.count('status')).toBe(2)
    await tick(1)
    expect(api.count('status')).toBe(3)
    cycle.stop()
  })
})

describe('beforeApply hook (003 T046, FR-022 anchor capture before data changes)', () => {
  /** 回呼當下的狀態快照：仍為 updating、資料尚未換新 */
  function hooked() {
    const seen: { source: string; updating: boolean; events: number }[] = []
    const s = setup({
      beforeApply: (source) => {
        const st = s.store.state
        seen.push({ source, updating: st.kind === 'ready' && st.updating, events: st.kind === 'ready' ? st.data.events.length : -1 })
      },
    }, '3')
    return { ...s, seen }
  }

  it('called once per accepted auto/manual update, before the new data is applied', async () => {
    const { cycle, store, seen } = hooked()
    await cycle.start()
    expect(seen).toEqual([]) // 初次載入不呼叫
    const before = store.state.kind === 'ready' ? store.state.data.events.length : -1
    api.includeLate = true // 下一次多一件事件
    await tick(UPDATE_INTERVAL_MS)
    await cycle.refresh()
    expect(seen).toEqual([
      { source: 'auto', updating: true, events: before },
      { source: 'manual', updating: true, events: before + 1 },
    ])
    cycle.stop()
  })

  it('also called before a failed update is applied (banner appears above the anchor)', async () => {
    const { cycle, seen } = hooked()
    await cycle.start()
    api.failNext('status', 503)
    await cycle.refresh()
    expect(seen.map((x) => [x.source, x.updating])).toEqual([['manual', true]])
    cycle.stop()
  })

  it('not called for ignored triggers, retry, or results discarded after stop', async () => {
    const { cycle, seen } = hooked()
    api.failNext('status', 503)
    await cycle.start()
    expect(await cycle.refresh()).toBe(false) // error 時忽略
    await cycle.retry()
    expect(seen).toEqual([])
    api.pause()
    const p = cycle.refresh()
    await flushPromises()
    expect(await cycle.refresh()).toBe(false) // updating 時忽略
    cycle.stop()
    api.release()
    await p
    expect(seen).toEqual([])
  })
})

describe('stale backend cache (FR-015, staleFromCache)', () => {
  it('200 with staleFromCache shows update-failed banner and reports ok=false; fresh data clears it', async () => {
    const { cycle, store, results } = setup()
    await cycle.start()
    api.transformStatus((r) => ({ ...r, staleFromCache: true }))
    await tick(60_000)
    expect(store.state.kind).toBe('ready')
    expect(failBanner(store.state, clock.now())).not.toBeNull()
    expect(results.at(-1)).toMatchObject({ source: 'auto', ok: false })
    api.transformStatus((r) => ({ ...r, staleFromCache: false }))
    await tick(60_000)
    expect(failBanner(store.state, clock.now())).toBeNull()
    expect(results.at(-1)).toMatchObject({ ok: true })
    cycle.stop()
  })
})

describe('guards (FR-013, FR-014)', () => {
  it('ignores auto and manual triggers while updating; API calls unchanged; screen kept', async () => {
    const { cycle, store } = setup()
    await cycle.start()
    api.pause()
    const p = cycle.refresh()
    await flushPromises()
    expect(store.state).toMatchObject({ kind: 'ready', updating: true })
    expect(api.count('status')).toBe(2)
    expect(await cycle.refresh()).toBe(false)
    await tick(120_000)
    expect(api.count('status')).toBe(2)
    expect(store.updateAttempts).toBe(1)
    api.release()
    await p
    expect(store.state).toMatchObject({ kind: 'ready', updating: false })
    cycle.stop()
  })

  it('ignores triggers while loading', async () => {
    const { cycle, store } = setup()
    api.pause()
    const p = cycle.start()
    await flushPromises()
    expect(store.state.kind).toBe('loading')
    expect(await cycle.refresh()).toBe(false)
    expect(api.count('status')).toBe(1)
    api.release()
    await p
    cycle.stop()
  })

  it('never fetched -> error, no auto update, manual ignored; retry -> loading -> ready (FR-014)', async () => {
    const { cycle, store } = setup()
    api.failAlwaysOn('status', 503)
    await cycle.start()
    expect(store.state.kind).toBe('error')
    await tick(10 * 60_000)
    expect(await cycle.refresh()).toBe(false)
    expect(api.count('status')).toBe(1)
    api.recover()
    const r = cycle.retry()
    expect(store.state.kind).toBe('loading')
    await r
    expect(store.state.kind).toBe('ready')
    await tick(60_000)
    expect(api.count('status')).toBe(3)
    cycle.stop()
  })

  it('429 is treated as failure: never fetched -> error, with data -> update failed (FR-055)', async () => {
    const { cycle, store } = setup()
    api.failNext('status', 429)
    await cycle.start()
    expect(store.state.kind).toBe('error')
    await cycle.retry()
    expect(store.state.kind).toBe('ready')
    api.failNext('status', 429)
    await tick(60_000)
    expect(store.state).toMatchObject({ kind: 'ready' })
    expect(failBanner(store.state, clock.now())).toBe(3)
    cycle.stop()
  })
})

describe('leaving the result page clears the timer', () => {
  it('unmount stops the cycle: no API calls afterwards', async () => {
    const Comp = defineComponent({
      setup() {
        const c = useUpdateCycle({ highway: () => '3' })
        void c.start()
        return () => h('div')
      },
    })
    const w = mount(Comp)
    await flushPromises()
    expect(api.count('status')).toBe(1)
    w.unmount()
    const before = api.count()
    await tick(10 * 60_000)
    expect(api.count() - before).toBe(0)
    expect(clock.pendingTimers()).toBe(0)
  })

  it('stop() while an update is in flight does not reschedule', async () => {
    const { cycle } = setup()
    await cycle.start()
    api.pause()
    const p = cycle.refresh()
    await flushPromises()
    cycle.stop()
    api.release()
    await p
    expect(clock.pendingTimers()).toBe(0)
  })
})

describe('beforeFetch and trigger source (FR-033, FR-048, R-8 #2)', () => {
  it('runs beforeFetch before fetching for both auto and manual, reports source', async () => {
    const log: string[] = []
    const { cycle, results } = setup({
      beforeFetch: (source) => {
        log.push(`relocate:${source}:${api.count('status')}`)
      },
    })
    await cycle.start()
    await tick(60_000)
    await cycle.refresh()
    expect(log).toEqual(['relocate:auto:1', 'relocate:manual:2'])
    expect(results.map((r) => r.source)).toEqual(['auto', 'manual'])
    expect(results.every((r) => r.ok)).toBe(true)
    cycle.stop()
  })

  it('beforeFetch failure does not block fetching', async () => {
    const { cycle } = setup({
      beforeFetch: () => {
        throw new Error('geo timeout')
      },
    })
    await cycle.start()
    await cycle.refresh()
    expect(api.count('status')).toBe(2)
    cycle.stop()
  })

  it('reports new event ids on update', async () => {
    const { cycle, results } = setup({}, '3')
    await cycle.start()
    api.includeLate = true
    await tick(60_000)
    expect(results[0]?.newEventIds).toHaveLength(1)
    cycle.stop()
  })
})

describe('AC-P22 sequence', () => {
  it('9 failures each minute: 8th n=10 not stale, 9th n=11 stale; recovery clears both', async () => {
    const { cycle, store } = setup()
    await cycle.start() // 08:45, data 08:43
    api.failAlwaysOn('status', 503)
    for (let k = 1; k <= 9; k++) {
      await tick(60_000)
      expect(api.count('status')).toBe(1 + k)
      const n = failBanner(store.state, clock.now())
      expect(n).toBe(2 + k)
      if (k === 8) expect(isStale(store.state, clock.now())).toBe(false)
      if (k === 9) {
        expect(isStale(store.state, clock.now())).toBe(true)
        const d = resultDisplay(store.state, clock.now())
        expect(d.kind === 'ready' && d.banners.map((b) => `${b.tone}:${b.minutes}`)).toEqual(['fail:11', 'warn:11'])
      }
    }
    api.recover()
    const fresh = new Date(clock.now().getTime() + 60_000 - 2 * 60_000).toISOString()
    api.transformStatus((r) => ({ ...r, dataTime: fresh }))
    await tick(60_000)
    const d = resultDisplay(store.state, clock.now())
    expect(d).toMatchObject({ kind: 'ready', banners: [], stale: false, ageMin: 2 })
    cycle.stop()
  })
})

describe('read-only now ticks each data-age minute (FR-011, AC-P19, AC-P22; US3 T086)', () => {
  it('msToNextMinute aligns to base + whole minutes', () => {
    const base = new Date('2026-12-12T08:43:30+08:00')
    expect(msToNextMinute(new Date('2026-12-12T08:45:00+08:00'), base)).toBe(30_000)
    expect(msToNextMinute(new Date('2026-12-12T08:45:30+08:00'), base)).toBe(60_000)
    expect(msToNextMinute(new Date('2026-12-12T08:43:00+08:00'), base)).toBe(30_000)
  })

  it('now advances at data-age minute boundaries without extra fetches', async () => {
    // 資料時間 08:43:30、現在 08:45 → 1 分鐘前；08:45:30 起 2 分鐘前（不需取數）
    api.transformStatus((r) => ({ ...r, dataTime: '2026-12-12T08:43:30+08:00' }))
    const { cycle, store } = setup()
    await cycle.start()
    const dt = store.state.kind === 'ready' ? store.state.data.dataTime : new Date(0)
    expect(ageMin(cycle.now.value, dt)).toBe(1)
    await tick(29_999)
    expect(ageMin(cycle.now.value, dt)).toBe(1)
    await tick(1)
    expect(ageMin(cycle.now.value, dt)).toBe(2)
    expect(cycle.now.value.getTime()).toBe(clock.now().getTime())
    expect(api.count('status')).toBe(1)
    cycle.stop()
  })

  it('now keeps ticking through failed updates (banner n follows)', async () => {
    const { cycle, store } = setup()
    await cycle.start()
    api.failAlwaysOn('status', 503)
    await tick(60_000)
    expect(failBanner(store.state, cycle.now.value)).toBe(3)
    await tick(60_000)
    expect(failBanner(store.state, cycle.now.value)).toBe(4)
    cycle.stop()
  })

  it('stop() clears the minute tick too; now stops moving', async () => {
    const { cycle } = setup()
    await cycle.start()
    expect(clock.pendingTimers()).toBe(2)
    cycle.stop()
    expect(clock.pendingTimers()).toBe(0)
    const frozen = cycle.now.value.getTime()
    await tick(5 * 60_000)
    expect(cycle.now.value.getTime()).toBe(frozen)
  })

  it('error state: no auto update scheduled, only the minute tick', async () => {
    const { cycle } = setup()
    api.failAlwaysOn('status', 503)
    await cycle.start()
    await tick(3 * 60_000)
    expect(api.count('status')).toBe(1)
    expect(clock.pendingTimers()).toBe(1)
    cycle.stop()
    expect(clock.pendingTimers()).toBe(0)
  })
})
