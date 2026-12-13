/**
 * FakeClock（非 production）：可推進的時鐘＋計時器。起點預設 2026-12-12 08:45 Asia/Taipei
 * （fixture 資料時間 08:43 →「2 分鐘前」，research R-11）。
 */
import type { ClockPort, TimerHandle } from '../ports'

export const FIXTURE_CLOCK_START = '2026-12-12T08:45:00+08:00'

interface Timer {
  id: number
  due: number
  seq: number
  fn: () => void
}

export class FakeClock implements ClockPort {
  private t: number
  private timers: Timer[] = []
  private nextId = 1
  private seq = 0

  constructor(start: Date | string | number = FIXTURE_CLOCK_START) {
    this.t = new Date(start).getTime()
  }

  now(): Date {
    return new Date(this.t)
  }

  setTimeout(fn: () => void, ms: number): TimerHandle {
    const id = this.nextId++
    this.timers.push({ id, due: this.t + Math.max(0, ms), seq: this.seq++, fn })
    return id
  }

  clearTimeout(handle: TimerHandle): void {
    this.timers = this.timers.filter((x) => x.id !== handle)
  }

  /** 推進時間並依序執行到期計時器（計時器內新排的、且在目標時間內到期者也會執行）。 */
  advance(ms: number): void {
    const target = this.t + Math.max(0, ms)
    for (;;) {
      const next = this.nextDue(target)
      if (!next) break
      this.timers = this.timers.filter((x) => x !== next)
      this.t = next.due
      next.fn()
    }
    this.t = target
  }

  /** 直接設定現在時間（不執行計時器）。 */
  set(t: Date | string | number): void {
    this.t = new Date(t).getTime()
  }

  /** 尚未到期的計時器數。 */
  pendingTimers(): number {
    return this.timers.length
  }

  private nextDue(limit: number): Timer | undefined {
    let best: Timer | undefined
    for (const x of this.timers) {
      if (x.due > limit) continue
      if (!best || x.due < best.due || (x.due === best.due && x.seq < best.seq)) best = x
    }
    return best
  }
}
