import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import MileStrip from '@/components/MileStrip.vue'
import type { StripSegmentModel, StripTick } from '@/domain/route'

// US3 R4：MileStrip 以 ResizeObserver 量測容器寬度；unmount 後必須 disconnect（不留觀察者）
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  observed: Element[] = []
  disconnect = vi.fn()
  constructor(public cb: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }
  observe(el: Element): void {
    this.observed.push(el)
  }
  unobserve(): void {}
  fire(width: number): void {
    this.cb([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver)
  }
}

const EV = {
  id: 'ev-1',
  category: 'accident',
  highway: '1',
  direction: 'S',
  level: null,
  kmFrom: 100,
  kmTo: 100,
  nearFrom: null,
  nearTo: null,
  summary: '事故',
  sources: [],
  zoneDirection: 'S',
} as unknown as StripSegmentModel['event']

const TICKS: StripTick[] = [
  { name: '頭份', km: 110.4, f: 0 },
  { name: '新竹', km: 95.1, f: 1 },
]
const SEGS: StripSegmentModel[] = [{ event: EV, part: 0, l: 0.5, r: 0.5 }]

beforeEach(() => {
  FakeResizeObserver.instances = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('MileStrip ResizeObserver', () => {
  it('observes the inner track and disconnects on unmount', () => {
    const w = mount(MileStrip, { props: { ticks: TICKS, segments: SEGS } })
    expect(FakeResizeObserver.instances).toHaveLength(1)
    const ro = FakeResizeObserver.instances[0]!
    expect(ro.observed).toEqual([w.get('.st-in').element])
    expect(ro.disconnect).not.toHaveBeenCalled()

    w.unmount()
    expect(ro.disconnect).toHaveBeenCalledTimes(1)
  })

  it('re-lays out with the measured width', async () => {
    const w = mount(MileStrip, { props: { ticks: TICKS, segments: SEGS, width: 340 } })
    const ro = FakeResizeObserver.instances[0]!
    // 名目寬 340：「頭份」「新竹」標籤不重疊，同列
    expect(w.findAll('.lb').map((e) => e.attributes('style'))).toEqual(
      expect.arrayContaining([expect.stringContaining('top: 0px')]),
    )
    // 量到極窄寬度：右端標籤避讓到第 2 列
    ro.fire(20)
    await w.vm.$nextTick()
    const tops = w.findAll('.lb').map((e) => /top: (\d+)px/.exec(e.attributes('style') ?? '')?.[1])
    expect(tops).toEqual(['0', '30'])
    w.unmount()
  })

  it('emits select with the event id when a segment is clicked', async () => {
    const w = mount(MileStrip, { props: { ticks: TICKS, segments: SEGS } })
    await w.get('.seg').trigger('click')
    expect(w.emitted('select')).toEqual([['ev-1']])
  })
})
