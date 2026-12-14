import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useScrollAnchor } from '@/composables/useScrollAnchor'

// 003 T013：捲動錨點補償（research R-4；FR-022）。jsdom 無版面，以假 getBoundingClientRect／scrollY 模擬。

/** 錨點 key → 目前 rect.top（高度固定 40）；不在表內的元素回 top 9999 */
let tops: Record<string, number> = {}
let scrollBy: ReturnType<typeof vi.fn>
let root: HTMLElement

function setScrollY(y: number): void {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
}

/** 依序建立錨點列；names 給摺疊列成員（data-names，以「|」分隔）；id 為 tops 的查表鍵（同 key 多個元素時區分，預設 anc） */
function render(rows: { anc: string; names?: string[]; id?: string }[]): void {
  root.innerHTML = ''
  for (const r of rows) {
    const el = document.createElement(r.anc.startsWith('f-') ? 'button' : 'div')
    el.dataset.anc = r.anc
    if (r.names) el.dataset.names = r.names.join('|')
    el.getBoundingClientRect = () => {
      const top = tops[r.id ?? r.anc] ?? 9999
      return { top, bottom: top + 40, left: 0, right: 0, width: 0, height: 40, x: 0, y: top, toJSON: () => ({}) } as DOMRect
    }
    root.appendChild(el)
  }
}

beforeEach(() => {
  tops = {}
  root = document.createElement('div')
  document.body.appendChild(root)
  scrollBy = vi.fn()
  vi.stubGlobal('scrollBy', scrollBy)
  window.scrollBy = scrollBy as unknown as typeof window.scrollBy
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0)
    return 1
  })
  setScrollY(500)
})
afterEach(() => {
  root.remove()
  vi.unstubAllGlobals()
})

describe('useScrollAnchor', () => {
  it('scrollY=0 does not capture (no compensation)', async () => {
    setScrollY(0)
    render([{ anc: 'n-A' }])
    tops = { 'n-A': 100 }
    const a = useScrollAnchor()
    a.capture()
    tops = { 'n-A': 300 }
    await a.restore()
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('anchors on first [data-anc] in document order with rect.bottom > 8', async () => {
    render([{ anc: 'n-A' }, { anc: 'n-B' }, { anc: 'n-C' }])
    // n-A 下緣 = -40+40 = 0（不 > 8）；n-B 下緣 -28+40 = 12 > 8 → 取 n-B
    tops = { 'n-A': -40, 'n-B': -28, 'n-C': 100 }
    const a = useScrollAnchor()
    a.capture()
    tops = { 'n-A': -40, 'n-B': 2, 'n-C': 0 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledWith(0, 30)
  })

  it('bottom exactly 8 is skipped', async () => {
    render([{ anc: 'n-A' }, { anc: 'n-B' }])
    tops = { 'n-A': -32, 'n-B': 100 }
    const a = useScrollAnchor()
    a.capture()
    tops = { 'n-A': 0, 'n-B': 150 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledWith(0, 50)
  })

  it('compensates only when |delta| > 1', async () => {
    render([{ anc: 'n-A' }])
    tops = { 'n-A': 100 }
    const a = useScrollAnchor()
    a.capture()
    tops = { 'n-A': 101 }
    await a.restore()
    expect(scrollBy).not.toHaveBeenCalled()
    tops = { 'n-A': 100 }
    a.capture()
    tops = { 'n-A': 99 }
    await a.restore()
    expect(scrollBy).not.toHaveBeenCalled()
    tops = { 'n-A': 100 }
    a.capture()
    tops = { 'n-A': 98.5 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledWith(0, -1.5)
  })

  it('restore without capture is a no-op; snapshot is consumed by restore', async () => {
    render([{ anc: 'n-A' }])
    tops = { 'n-A': 100 }
    const a = useScrollAnchor()
    await a.restore()
    a.capture()
    tops = { 'n-A': 120 }
    await a.restore()
    tops = { 'n-A': 200 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, 20)
  })

  it('restore waits for nextTick + one requestAnimationFrame before measuring', async () => {
    const raf = vi.fn((cb: FrameRequestCallback) => {
      // rAF 回呼時 DOM 已更新：此時才把錨點移到新位置
      tops = { 'n-A': 160 }
      cb(0)
      return 1
    })
    vi.stubGlobal('requestAnimationFrame', raf)
    render([{ anc: 'n-A' }])
    tops = { 'n-A': 100 }
    const a = useScrollAnchor()
    a.capture()
    await a.restore()
    expect(raf).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, 60)
  })

  it('name mapping: n-X folded away -> fold row whose names include X', async () => {
    render([{ anc: 'n-A' }, { anc: 'n-X' }, { anc: 'n-Z' }])
    tops = { 'n-A': -100, 'n-X': 120, 'n-Z': 400 }
    const a = useScrollAnchor()
    a.capture()
    // 篩選後 W、X、Y 被摺成 f-W；n-Z 仍在（若走備援會得 Δ=-100）
    render([{ anc: 'n-A' }, { anc: 'f-W', names: ['W', 'X', 'Y'] }, { anc: 'n-Z' }])
    tops = { 'n-A': -100, 'f-W': 150, 'n-Z': 300 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, 30)
  })

  it('name mapping: f-X expanded away -> its original first interchange n-X', async () => {
    render([{ anc: 'n-A' }, { anc: 'f-X', names: ['X', 'Y', 'W'] }, { anc: 'n-Z' }])
    tops = { 'n-A': -100, 'f-X': 120, 'n-Z': 400 }
    const a = useScrollAnchor()
    a.capture()
    render([{ anc: 'n-A' }, { anc: 'n-X' }, { anc: 'n-Y' }, { anc: 'n-W' }, { anc: 'n-Z' }])
    tops = { 'n-A': -100, 'n-X': 110, 'n-Y': 150, 'n-W': 190, 'n-Z': 230 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, -10)
  })

  it('custom foldNames option overrides data-names', async () => {
    render([{ anc: 'n-X' }])
    tops = { 'n-X': 120 }
    const a = useScrollAnchor({ foldNames: (key) => (key === 'f-Q' ? ['Q', 'X'] : []) })
    a.capture()
    render([{ anc: 'f-Q' }])
    tops = { 'f-Q': 140 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledWith(0, 20)
  })

  it('unmappable primary -> first fallback anchor', async () => {
    render([{ anc: 'n-X' }, { anc: 'n-B' }, { anc: 'n-C' }, { anc: 'n-D' }])
    tops = { 'n-X': 50, 'n-B': 100, 'n-C': 150, 'n-D': 200 }
    const a = useScrollAnchor()
    a.capture()
    // n-X 消失且沒有含 X 的摺疊列
    render([{ anc: 'n-B' }, { anc: 'n-C' }, { anc: 'n-D' }])
    tops = { 'n-B': 70, 'n-C': 120, 'n-D': 170 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, -30)
  })

  it('primary and first fallback gone -> second fallback', async () => {
    render([{ anc: 'n-X' }, { anc: 'n-B' }, { anc: 'n-C' }, { anc: 'n-D' }])
    tops = { 'n-X': 50, 'n-B': 100, 'n-C': 150, 'n-D': 200 }
    const a = useScrollAnchor()
    a.capture()
    render([{ anc: 'n-C' }, { anc: 'n-D' }])
    tops = { 'n-C': 190, 'n-D': 240 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, 40)
  })

  it('only 2 fallbacks are kept: a 4th anchor is never used; none found -> no compensation', async () => {
    render([{ anc: 'n-X' }, { anc: 'n-B' }, { anc: 'n-C' }, { anc: 'n-D' }])
    tops = { 'n-X': 50, 'n-B': 100, 'n-C': 150, 'n-D': 200 }
    const a = useScrollAnchor()
    a.capture()
    render([{ anc: 'n-D' }])
    tops = { 'n-D': 260 }
    await a.restore()
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('no anchors at all -> no compensation', async () => {
    render([])
    const a = useScrollAnchor()
    a.capture()
    await a.restore()
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('event card ev-<id> above the next node is the primary anchor (viewport top on a card)', async () => {
    render([{ anc: 'n-A' }, { anc: 'ev-1' }, { anc: 'n-B' }])
    // 頂端落在卡片中段：n-A 已捲出，ev-1 下緣 30 > 8 → 主錨點為 ev-1（不是下方的 n-B）
    tops = { 'n-A': -200, 'ev-1': -10, 'n-B': 40 }
    const a = useScrollAnchor()
    a.capture()
    // 卡片下方插入新卡：n-B 下移 116，ev-1 不動 → 不補償
    render([{ anc: 'n-A' }, { anc: 'ev-1' }, { anc: 'ev-2' }, { anc: 'n-B' }])
    tops = { 'n-A': -200, 'ev-1': -10, 'ev-2': 40, 'n-B': 156 }
    await a.restore()
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('ev-<id> gone (filtered out / resolved) -> fallback, no name mapping', async () => {
    render([{ anc: 'ev-1' }, { anc: 'n-B' }, { anc: 'n-C' }])
    tops = { 'ev-1': -10, 'n-B': 40, 'n-C': 100 }
    const a = useScrollAnchor()
    a.capture()
    render([{ anc: 'f-1', names: ['1'] }, { anc: 'n-B' }, { anc: 'n-C' }])
    tops = { 'f-1': 0, 'n-B': 70, 'n-C': 130 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, 30)
  })

  it('same key twice (dual-direction cards of one event): restores the same occurrence', async () => {
    render([{ anc: 'ev-1', id: 'L' }, { anc: 'ev-1', id: 'R' }, { anc: 'n-B' }])
    // 第一張已捲出（下緣 0），主錨點是第二張
    tops = { L: -40, R: 20, 'n-B': 200 }
    const a = useScrollAnchor()
    a.capture()
    tops = { L: -40, R: 45, 'n-B': 225 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledWith(0, 25)
  })

  it('region anchor r-<region> below the map holds when all map anchors are scrolled out', async () => {
    render([{ anc: 'n-A' }, { anc: 'ev-1' }, { anc: 'n-B' }, { anc: 'r-messages' }])
    tops = { 'n-A': -400, 'ev-1': -300, 'n-B': -40, 'r-messages': -10 }
    const a = useScrollAnchor()
    a.capture()
    // 篩選使示意變矮 67px
    tops = { 'n-A': -400, 'ev-1': -300, 'n-B': -107, 'r-messages': -77 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledWith(0, -67)
  })

  it('keep(change): captures before the change and restores after it', async () => {
    render([{ anc: 'n-A' }])
    tops = { 'n-A': 100 }
    const a = useScrollAnchor()
    const change = vi.fn(() => {
      tops = { 'n-A': 180 }
    })
    await a.keep(change)
    expect(change).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, 80)
  })

  it('same key, captured occurrence no longer exists (only one card left) -> fallback, not the other card', async () => {
    render([{ anc: 'ev-1', id: 'L' }, { anc: 'ev-1', id: 'R' }, { anc: 'n-B' }])
    tops = { L: -40, R: 20, 'n-B': 200 }
    const a = useScrollAnchor()
    a.capture()
    render([{ anc: 'ev-1', id: 'L' }, { anc: 'n-B' }])
    tops = { L: 500, 'n-B': 230 }
    await a.restore()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith(0, 30)
  })

  it('keep(change) where change throws: rethrows and leaves no stale snapshot', async () => {
    render([{ anc: 'n-A' }])
    tops = { 'n-A': 100 }
    const a = useScrollAnchor()
    await expect(
      a.keep(() => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    tops = { 'n-A': 180 }
    await a.restore()
    expect(scrollBy).not.toHaveBeenCalled()
  })
})
