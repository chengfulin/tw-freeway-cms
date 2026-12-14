import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import VerticalMap from '@/components/VerticalMap.vue'
import DirectionBar from '@/components/DirectionBar.vue'
import VerticalSkeleton from '@/components/VerticalSkeleton.vue'
import StripSegment from '@/components/StripSegment.vue'
import OverlapLabel from '@/components/OverlapLabel.vue'
import LaneTrack from '@/components/LaneTrack.vue'
import type { ZoneEvent } from '@/domain/route'
import { verticalLayout, type Part, type VerticalInput, type VerticalItem, type VItem, type VerticalView } from '@/domain/vertical'
import type { Category, Direction, Highway, HighwayId, Level } from '@/domain/types'

// T022：縱向示意元件（ui-contracts §1～§2、§3.3；FR-014～FR-019、FR-021、G-1、G-5、D-5）。取代 mileStrip.spec.ts。
const syn = (kms: number[], elevatedRanges: Highway['elevatedRanges'] = [], id: HighwayId = '1'): Highway => ({
  id,
  label: `國道 ${id} 號`,
  shortLabel: `國 ${id}`,
  directions: id === '2' ? ['E', 'W'] : ['N', 'S'],
  incDirection: id === '2' ? 'E' : 'S',
  minKm: 0,
  maxKm: 400,
  interchanges: kms.map((km) => ({ name: `I${km}`, km })),
  elevatedRanges,
})
const part = (a: number, b: number): Part => ({ kmFrom: a, kmTo: b, nearFrom: null, nearTo: null })
function item(id: string, category: Category, dir: Direction, parts: [number, number][], level: Level = null): VerticalItem {
  const ps = parts.map(([a, b]) => part(a, b))
  const event: ZoneEvent = {
    id, category, highway: '1', direction: dir, level,
    kmFrom: ps[0]!.kmFrom, kmTo: ps[ps.length - 1]!.kmTo, nearFrom: 'A', nearTo: 'B',
    segments: ps, summary: '', sources: [], zoneDirection: dir,
  }
  return { event, dir, parts: ps }
}
function view(o: Pick<VerticalInput, 'hw' | 'axis' | 'lanes'> & Partial<VerticalInput>): VerticalView {
  return verticalLayout({ items: [], emptyByDir: {}, foldOpen: new Set(), fresh: new Set(), narrowDual: false, ...o })
}
/** 卡片插槽：輸出可辨識的卡 */
const cardSlot = { card: ({ item }: { item: VItem }) => h('article', { class: 'tcard', 'data-ev': item.event.id }, item.event.id) }

afterEach(() => {
  document.body.innerHTML = ''
})

describe('VerticalMap rows', () => {
  it('renders rows in VerticalView order with data-anc on nodes and folds', () => {
    // 10 交流道、事件只在 10–20：30～80 連續無事件被摺
    const v = view({
      hw: syn([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]),
      axis: { kind: 'ic', lo: 10, hi: 100 },
      lanes: ['S'],
      items: [item('e1', 'accident', 'S', [[12, 14]])],
    })
    const w = mount(VerticalMap, { props: { view: v }, slots: cardSlot })
    expect(w.get('[data-region="vertical-map"]').classes()).toContain('m-l')
    const expected = v.rows.filter((r) => r.kind !== 'interval').map((r) => r.anchor)
    expect(w.findAll('[data-anc]').map((e) => e.attributes('data-anc'))).toEqual(expected)
    expect(expected).toContain('f-I30')
    // 區間列數同 view
    expect(w.findAll('.vr.vi')).toHaveLength(v.rows.filter((r) => r.kind === 'interval').length)
    // 節點標籤：名稱＋里程；端點樣式
    const first = w.get('[data-anc="n-I10"] .nlab')
    expect(first.get('b').text()).toBe('I10')
    expect(first.get('span').text()).toBe('10K')
  })

  it('km axis end nodes use .nlab.end; ahead me node has car marker (aria-hidden)', () => {
    const v = view({
      hw: syn([10, 20, 30]),
      axis: { kind: 'ahead', meKm: 12, endKm: 22, aheadKm: 10, dir: 'S' },
      lanes: ['S'],
    })
    const w = mount(VerticalMap, { props: { view: v } })
    expect(w.get('[data-anc="n-目前位置"] .nlab').classes()).toContain('me')
    expect(w.get('[data-anc="n-前方 10 公里"] .nlab').classes()).toContain('end')
    const car = w.get('[data-anc="n-目前位置"] .vcar')
    expect(car.attributes('aria-hidden')).toBe('true')
    // 南向 → 左車道
    expect(w.find('[data-anc="n-目前位置"] .ln.ln-l .vcar').exists()).toBe(true)
  })

  it('single direction leaves the other lane empty (FR-015)', () => {
    const v = view({
      hw: syn([10, 20]),
      axis: { kind: 'ic', lo: 10, hi: 20 },
      lanes: ['N'],
      items: [item('e1', 'congestion', 'N', [[12, 18]])],
    })
    const w = mount(VerticalMap, { props: { view: v }, slots: cardSlot })
    expect(w.get('.vmap').classes()).toContain('m-r')
    const vi = w.get('.vr.vi')
    // m-r：示意｜卡片欄，沒有左卡片欄
    expect(vi.find('.vc.cl').exists()).toBe(false)
    expect(vi.find('.vc.cr').exists()).toBe(true)
    expect(vi.get('.ln.ln-l').element.children).toHaveLength(0)
    expect(vi.get('.ln.ln-r').findAll('.trk').length).toBeGreaterThan(0)
    expect(vi.get('.ln.ln-r').findAll('button.vseg')).toHaveLength(1)
  })

  it('places cards in the side column of their direction (dual mode)', () => {
    const v = view({
      hw: syn([10, 20]),
      axis: { kind: 'ic', lo: 10, hi: 20 },
      lanes: ['N', 'S'],
      items: [item('s1', 'accident', 'S', [[15, 15]]), item('n1', 'congestion', 'N', [[12, 18]])],
    })
    const w = mount(VerticalMap, { props: { view: v }, slots: cardSlot })
    expect(w.get('.vmap').classes()).toContain('m-d')
    const vi = w.get('.vr.vi')
    expect(vi.get('.vc.cl').findAll('.tcard').map((c) => c.attributes('data-ev'))).toEqual(['s1'])
    expect(vi.get('.vc.cr').findAll('.tcard').map((c) => c.attributes('data-ev'))).toEqual(['n1'])
    // 單點事件畫成色點
    expect(vi.get('.ln.ln-l button.vseg').classes()).toContain('dot')
  })

  it('fold row is a button with data-anc/data-names and emits unfold with all names', async () => {
    const v = view({
      hw: syn([10, 20, 30, 40, 50]),
      axis: { kind: 'ic', lo: 10, hi: 50 },
      lanes: ['S'],
    })
    const w = mount(VerticalMap, { props: { view: v } })
    const btn = w.get('button.fold')
    expect(btn.attributes('type')).toBe('button')
    expect(btn.attributes('data-anc')).toBe('f-I20')
    expect(btn.attributes('data-names')).toBe('I20|I30|I40')
    expect(btn.text()).toBe('⋯ 3 個交流道（20–40K）')
    // 鄰接摺疊列的區間為虛線
    expect(w.findAll('.vr.vi.dash')).toHaveLength(2)
    expect(w.findAll('.trk.dash')).toHaveLength(2)
    await btn.trigger('click')
    expect(w.emitted('unfold')).toEqual([[['I20', 'I30', 'I40']]])
  })

  it('segment click emits select; highlighted id adds .hl', async () => {
    const v = view({
      hw: syn([10, 20]),
      axis: { kind: 'ic', lo: 10, hi: 20 },
      lanes: ['S'],
      items: [item('e1', 'congestion', 'S', [[12, 18]])],
    })
    const w = mount(VerticalMap, { props: { view: v, highlighted: 'e1' } })
    const seg = w.get('button.vseg')
    expect(seg.classes()).toContain('hl')
    expect(seg.attributes('aria-label')).toBe('壅塞 12–18K（A–B）')
    await seg.trigger('click')
    expect(w.emitted('select')).toEqual([['e1']])
  })

  it('overlap label and split sub-lanes on highway 1 (FR-018, D-5)', () => {
    const v = view({
      hw: syn([10, 20, 30], [{ fromKm: 12, toKm: 18 }]),
      axis: { kind: 'ic', lo: 10, hi: 30 },
      lanes: ['S'],
      items: [item('e1', 'congestion', 'S', [[13, 15]], 'elevated')],
    })
    const w = mount(VerticalMap, { props: { view: v } })
    expect(w.get('.ovl-l').text()).toBe('平面／高架重疊（12.0–18.0K）')
    const ln = w.findAll('.vr.vi')[0]!.get('.ln.ln-l')
    expect(ln.findAll('.trk.n2a')).toHaveLength(1)
    expect(ln.findAll('.trk.n2b')).toHaveLength(1)
    expect(ln.findAll('.trk.n1')).toHaveLength(2)
    const seg = ln.get('button.vseg')
    expect(seg.text()).toBe('高')
    expect(seg.attributes('aria-label')).toBe('壅塞 13–15K（A–B）（高架）')
  })
})

describe('OverlapLabel / LaneTrack', () => {
  it('OverlapLabel shows the text at the given top', () => {
    const w = mount(OverlapLabel, { props: { text: '平面／高架重疊（11.7–69.3K）', top: 0.25 } })
    expect(w.text()).toBe('平面／高架重疊（11.7–69.3K）')
    expect(w.attributes('style')).toContain('top: 25%')
  })

  it('LaneTrack draws one sub-lane pair per split range', () => {
    const w = mount(LaneTrack, {
      props: { side: 'L', paint: { split: [{ from: 0, to: 0.3 }, { from: 0.6, to: 1 }], pieces: [] }, dashed: false },
    })
    expect(w.findAll('.trk.n2a')).toHaveLength(2)
    expect(w.findAll('.trk.n2b')).toHaveLength(2)
    expect(w.findAll('.trk.n1')).toHaveLength(1)
  })

  it('LaneTrack with null paint is empty', () => {
    const w = mount(LaneTrack, { props: { side: 'R', paint: null, dashed: false } })
    expect(w.element.children).toHaveLength(0)
  })
})

describe('StripSegment', () => {
  const base = item('e9', 'accident', 'S', [[96, 96]], 'surface')
  const vItem: VItem = {
    event: base.event, dir: 'S', side: 'L', level: 'surface', laneLevel: 'surface', ta: 96, tb: 96,
    pieces: [{ ta: 96, tb: 96 }], row: 0, slot: 0, slots: 1, fresh: false,
  }
  it('renders a vertical bar with label text and emits select', async () => {
    const w = mount(StripSegment, { props: { item: vItem, top: 0.2, height: 0.5, dot: false, label: '平' } })
    expect(w.element.tagName).toBe('BUTTON')
    expect(w.attributes('aria-label')).toBe('事故 96K（A–B）（平面）')
    expect(w.text()).toBe('平')
    expect(w.attributes('style')).toContain('top: 20%')
    expect(w.attributes('style')).toContain('height: 50%')
    expect(w.classes()).toContain('cat-acc')
    await w.trigger('click')
    expect(w.emitted('select')).toEqual([['e9']])
  })
  it('dot has no height and shows an icon when no label', () => {
    const w = mount(StripSegment, { props: { item: { ...vItem, level: null, laneLevel: null, event: { ...vItem.event, level: null } }, top: 0.5, height: 0, dot: true, label: null } })
    expect(w.classes()).toContain('dot')
    expect(w.attributes('style')).not.toContain('height')
    expect(w.find('svg.icon').exists()).toBe(true)
    expect(w.attributes('aria-label')).toBe('事故 96K（A–B）')
  })
})

// Cloud Run 實測缺陷（FR-018、FR-021）：國 1 北向 11→8K 同時有未分層（null）與高架看板（elevated）兩件壅塞，
// 該段在 elevatedRanges（12.08–70.5K）外。null 原畫全寬被高架右半蓋住、點不到 → null 改畫左半（不加「平」字）。
describe('StripSegment lane position when unlayered overlaps elevated', () => {
  const h = syn([5, 8, 11, 14], [{ fromKm: 12.08, toKm: 70.5 }])
  const axis = { kind: 'ic', lo: 5, hi: 14 } as const
  /** 渲染後各事件色段的 [left%, 寬度係數] */
  function segs(items: VerticalItem[]) {
    const v = view({ hw: h, axis, lanes: ['N'], items })
    const w = mount(VerticalMap, { props: { view: v }, slots: cardSlot })
    const out: Record<string, { left: string; width: string; text: string }[]> = {}
    for (const b of w.findAll('button.vseg')) {
      const st = b.attributes('style') ?? ''
      ;(out[b.attributes('data-id')!] ??= []).push({
        left: /left: ([^;]+)/.exec(st)![1]!,
        width: /width: ([^;]+)/.exec(st)![1]!,
        text: b.text(),
      })
    }
    return out
  }
  const nul = () => item('c8b16b6bbf04', 'congestion', 'N', [[11, 8]])
  const ele = () => item('85c677d402c6', 'congestion', 'N', [[11, 8]], 'elevated')
  it('null overlapping elevated: null in left half, elevated in right half, no horizontal overlap', () => {
    const s = segs([nul(), ele()])
    expect(s['c8b16b6bbf04']!.map((x) => x.left)).toEqual(['25%'])
    expect(s['85c677d402c6']!.map((x) => x.left)).toEqual(['75%'])
    // 各寬 lane×0.3、中心 25%／75%：左半 [10%,40%]、右半 [60%,90%] 不重疊
    expect(s['c8b16b6bbf04']![0]!.width).toBe('calc(var(--ds-w-lane) * 0.3)')
    expect(s['85c677d402c6']![0]!.width).toBe('calc(var(--ds-w-lane) * 0.3)')
    // null 不加「平」；高架照舊「高」
    expect(s['c8b16b6bbf04']![0]!.text).toBe('')
    expect(s['85c677d402c6']![0]!.text).toBe('高')
  })
  it('null alone stays full width', () => {
    const s = segs([nul()])
    expect(s['c8b16b6bbf04']!.map((x) => [x.left, x.width])).toEqual([['50%', 'calc(var(--ds-w-lane) * 0.6)']])
  })
  it('null overlapping surface keeps current layout (null full width, surface left half)', () => {
    const s = segs([nul(), item('s1', 'congestion', 'N', [[11, 8]], 'surface')])
    expect(s['c8b16b6bbf04']!.map((x) => x.left)).toEqual(['50%'])
    expect(s['s1']!.map((x) => x.left)).toEqual(['25%'])
  })
  it('elevated on the other direction does not move null', () => {
    const v = view({ hw: h, axis, lanes: ['N', 'S'], items: [nul(), item('es', 'congestion', 'S', [[8, 11]], 'elevated')] })
    const w = mount(VerticalMap, { props: { view: v }, slots: cardSlot })
    expect(w.get('button.vseg[data-id="c8b16b6bbf04"]').attributes('style')).toContain('left: 50%')
  })
  it('card order unchanged: elevated card still after null (FR-001)', () => {
    const v = view({ hw: h, axis, lanes: ['N'], items: [ele(), nul()] })
    const w = mount(VerticalMap, { props: { view: v }, slots: cardSlot })
    expect(w.findAll('article.tcard').map((e) => e.attributes('data-ev'))).toEqual(['c8b16b6bbf04', '85c677d402c6'])
  })
})

describe('DirectionBar', () => {
  it('renders cells with label and sub text', () => {
    const v = view({
      hw: syn([10, 20]),
      axis: { kind: 'ic', lo: 10, hi: 20 },
      lanes: ['N', 'S'],
      emptyByDir: { N: 'noEvents', S: 'filtered' },
    })
    const w = mount(DirectionBar, { props: { cells: v.dirCells } })
    expect(w.attributes('role')).toBe('group')
    expect(w.attributes('aria-label')).toBe('方向')
    expect(w.attributes('data-region')).toBe('direction-bar')
    const cells = w.findAll('.dcell')
    expect(cells.map((c) => c.get('b').text())).toEqual(['南向 ↓', '北向 ↑'])
    expect(cells.map((c) => c.get('.dtx').text())).toEqual(['篩選的類別目前沒有狀況', '此範圍目前沒有狀況'])
  })
  it('single right-side cell aligns right; null sub renders no .dtx', () => {
    const w = mount(DirectionBar, { props: { cells: [{ side: 'R', dir: 'N', label: '北向 ↑', sub: null }] } })
    expect(w.get('.dcell').classes()).toContain('sr')
    expect(w.find('.dtx').exists()).toBe(false)
  })
})

describe('VerticalSkeleton', () => {
  it('is aria-busy with label 載入中', () => {
    const w = mount(VerticalSkeleton)
    expect(w.attributes('aria-busy')).toBe('true')
    expect(w.attributes('aria-label')).toBe('載入中')
    expect(w.attributes('data-region')).toBe('loading')
  })
})
