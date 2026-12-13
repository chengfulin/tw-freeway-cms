/**
 * 系統時鐘 adapter。
 */
import type { ClockPort, TimerHandle } from '../ports'

export function systemClock(): ClockPort {
  return {
    now: () => new Date(),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms) as unknown as TimerHandle,
    clearTimeout: (h) => globalThis.clearTimeout(h),
  }
}
