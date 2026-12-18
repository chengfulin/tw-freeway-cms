import { describe, expect, it } from 'vitest'
import {
  AHEAD_LOOKAHEAD_KM,
  PASSED_KM,
  aheadDist,
  aheadDistanceText,
  aheadSummaryInput,
  aheadView,
  boardPositionText,
  passedDistanceText,
  positionText,
  type AheadView,
} from '@/domain/ahead'
import { makePosition } from '@/domain/locateMachine'
import { composeSummary } from '@/domain/summary'
import { verticalLayout, type NodeRow } from '@/domain/vertical'
import { snapshotFromStatus, type Category, type Direction, type Highway, type HighwayId, type HighwaysResponse, type Snapshot } from '@/domain/types'
import { FakeApi, loadSnapshot } from '../fakes/fakeApi'

// T066：aheadView（data-model §3.8；FR-031、FR-032、FR-043；D-6、D-8；AC-08、AC-P6、AC-P7、AC-P13、AC-P18）
const ALL: Category[] = ['accident', 'obstacle', 'congestion', 'work', 'weather']
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => {
  const h = highways.find((x) => x.id === id)
  if (!h) throw new Error(`no highway ${id}`)
  return h
}
const E9 = '28e99cafcc9b' // 國 3 南向 32K 事故
const E10 = 'a3637171f87b' // 國 3 南向 39–41K 壅塞（D-8）

function scn(s: 'A' | 'B' | 'C' | 'D' | 'I', highway: HighwayId = '3', remove: string[] = []): Snapshot {
  const api = new FakeApi()
  api.scenario = s
  if (remove.length) api.removeEvent(...remove)
  return snapshotFromStatus(api.statusOf(highway))
}
function view(snap: Snapshot, km: number, aheadKm = 1, dir: Direction = 'S', selected: Set<Category> = new Set(ALL)): AheadView {
  const h = hw(snap.highway)
  return aheadView(snap, makePosition(h, dir, km), aheadKm, selected, h)
}
const summary = (v: AheadView, selected: Set<Category> = new Set(ALL)) =>
  composeSummary(aheadSummaryInput(v), { selectedCats: selected, ageMin: 2, stale: false })

describe('aheadDist (cmd_ahead.ahead_dist)', () => {
  it('0 when inside (endpoints included), negative when passed, positive ahead', () => {
    expect(aheadDist(32, 32, 32, 1)).toBe(0)
    expect(aheadDist(32, 32, 32.00004, 1)).toBe(0)
    expect(aheadDist(32, 32, 32.2, 1)).toBeCloseTo(-0.2)
    expect(aheadDist(32, 32, 31.2, 1)).toBeCloseTo(0.8)
    expect(aheadDist(39, 41, 41, 1)).toBe(0)
    expect(aheadDist(39, 41, 39, 1)).toBe(0)
    expect(aheadDist(39, 41, 41.1, 1)).toBeCloseTo(-0.1)
  })
  it('decreasing direction uses sign −1', () => {
    expect(aheadDist(106, 100, 108, -1)).toBeCloseTo(2)
    expect(aheadDist(106, 100, 103, -1)).toBe(0)
    expect(aheadDist(106, 100, 99.5, -1)).toBeCloseTo(-0.5)
  })
})

describe('scenario A (國 3 南向 31.2K)', () => {
  const snap = scn('A')
  it('1 km: E9 at 0.8 km, beyond E10 at 7.8 km (D-8), other message 中和出口', () => {
    const v = view(snap, 31.2, 1)
    expect(v.events.map((e) => e.id)).toEqual([E9])
    expect(v.events[0]?.distance).toBeCloseTo(0.8)
    expect(aheadDistanceText(v.events[0]?.distance ?? NaN)).toBe('前方 0.8 公里')
    expect(v.beyond?.id).toBe(E10)
    expect(v.beyond?.distance).toBeCloseTo(7.8)
    expect(aheadDistanceText(v.beyond?.distance ?? NaN)).toBe('前方 7.8 公里')
    expect(v.messages.map((m) => m.text)).toEqual(['中和出口 車多'])
    expect(v.counts).toEqual({ accident: 1, obstacle: 0, congestion: 0, work: 0, weather: 0 })
    expect(v.empty).toBeNull()
  })
  it('passed: −3–0 km, five categories incl. event sources; 3 rows (AC-P13)', () => {
    const v = view(snap, 31.2, 1)
    expect(v.passed.map((p) => [p.message.km, p.distance])).toEqual([
      [31.0, 0.2],
      [30.6, 0.6],
      [29.5, 1.7],
    ])
    expect(passedDistanceText(v.passed[0]?.distance ?? NaN)).toBe('0.2 公里前')
    const first = v.passed[0]
    expect(first && boardPositionText('國 3', first.message)).toBe('國 3 南向 31.0K')
  })
  it('AC-P6: 1 / 10 / 3 km main area and summary heads', () => {
    const v1 = view(snap, 31.2, 1)
    const v10 = view(snap, 31.2, 10)
    const v3 = view(snap, 31.2, 3)
    expect(v10.events.map((e) => e.id)).toEqual([E9, E10])
    expect(v10.beyond).toBeNull()
    expect(v3.events.map((e) => e.id)).toEqual([E9])
    expect(v3.beyond?.id).toBe(E10)
    expect(summary(v1).startsWith('前方 1 公里有事故。')).toBe(true)
    expect(summary(v10).startsWith('前方 10 公里有事故、壅塞。')).toBe(true)
    expect(summary(v3).startsWith('前方 3 公里有事故。')).toBe(true)
    expect(summary(v1)).toBe('前方 1 公里有事故。前方不到 1 公里，32K 安坑外側車道有事故。更前方，再 8 公里，39 到 41K 中和到土城塞車。')
  })
  it('AC-P18: 32.0K → E9 位於此段內; 32.2K → E9 out, sources listed as passed', () => {
    const at32 = view(snap, 32.0, 1)
    expect(at32.events.map((e) => e.id)).toEqual([E9])
    expect(at32.events[0]?.inside).toBe(true)
    expect(aheadDistanceText(at32.events[0]?.distance ?? NaN)).toBe('位於此段內')
    expect(summary(at32)).toContain('你正位於 32K 安坑外側車道的事故路段。')
    // fakeGeolocation 外插實算（32.000K、32.199K）
    expect(view(snap, 32.0004, 1).events[0]?.inside).toBe(true)
    const at322 = view(snap, 32.199, 1)
    expect(at322.events).toEqual([])
    expect(at322.empty).toBe('noEvents')
    expect(summary(at322).startsWith('前方 1 公里內沒有狀況。')).toBe(true)
    const passedTexts = at322.passed.map((p) => p.message.text)
    expect(passedTexts).toContain('國3南向32K事故 外側車道封閉')
    expect(passedTexts).toContain('前方32K事故 請減速')
  })
  it('other messages only 0–N km ahead and follow distance switch', () => {
    // 29.0K：注意側風 30.6K 在前方 1.6 km、中和出口 32.0K 在前方 3 km（端點含入）
    expect(view(snap, 29.0, 1).messages).toEqual([])
    expect(view(snap, 29.0, 3).messages.map((m) => m.km)).toEqual([30.6, 32.0])
    expect(view(snap, 29.0, 1).messages.length).toBeLessThan(view(snap, 29.0, 3).messages.length)
    // 已在身後者不列其他看板訊息
    expect(view(snap, 32.5, 10).messages).toEqual([])
  })
  it('opposite direction (北向) does not see southbound events', () => {
    const v = view(snap, 31.2, 10, 'N')
    expect(v.events).toEqual([])
    expect(v.passed).toEqual([])
  })
})

describe('scenario D (國 1 南向 34.5K；S4-09)', () => {
  it('passed 2 rows: E6 source 33.9K and E5 second source board 高架 32.0K', () => {
    const v = view(scn('D', '1'), 34.5, 1)
    expect(v.passed.map((p) => [p.message.km, p.distance, p.message.text])).toEqual([
      [33.9, 0.6, '國1南向35.2K 散落物 注意'],
      [32.0, 2.5, '汐五高架南向30.5K事故 佔用外側車道'],
    ])
    expect(v.passed.map((p) => boardPositionText('國 1', p.message))).toEqual(['國 1 南向 33.9K', '國 1 高架南向 32.0K'])
    expect(passedDistanceText(v.passed[1]?.distance ?? NaN)).toBe('2.5 公里前')
  })
})

describe('scenario B (AC-08, AC-P7, D-6)', () => {
  const v = view(scn('B', '3', [E9]), 31.2, 1)
  it('main empty, beyond congestion ~8 km, passed 1 row (宣導 filtered)', () => {
    expect(v.events).toEqual([])
    expect(v.empty).toBe('noEvents')
    expect(v.beyond?.id).toBe(E10)
    expect(v.passed.map((p) => p.message.text)).toEqual(['注意側風 減速慢行'])
    expect(summary(v)).toBe('前方 1 公里內沒有狀況。更前方，再 8 公里，39 到 41K 中和到土城塞車。')
  })
})

describe('scenario I (國 3 南向 40.0K) range inside incl. endpoints (FR-032)', () => {
  const snap = scn('I')
  it('39–41K is inside at 40.0, 41.0; out at 41.1', () => {
    expect(view(snap, 40.0).events[0]?.inside).toBe(true)
    expect(view(snap, 41.0).events.map((e) => e.id)).toEqual([E10])
    expect(view(snap, 41.1).events).toEqual([])
    expect(summary(view(snap, 40.0))).toBe('前方 1 公里有壅塞。你正位於 39 到 41K 中和到土城的壅塞路段。')
  })
})

describe('beyond: nearest within 20 km after filtering (FR-031, FR-043)', () => {
  const snap = scn('A')
  it('filter applies before nearest; hidden when none', () => {
    const noCong = new Set<Category>(['accident', 'obstacle', 'work', 'weather'])
    expect(view(snap, 31.2, 1, 'S', noCong).beyond).toBeNull()
    expect(view(snap, 31.2, 1, 'S', noCong).visible.map((e) => e.id)).toEqual([E9])
  })
  it('outside 20 km is not listed', () => {
    expect(AHEAD_LOOKAHEAD_KM).toBe(20)
    expect(PASSED_KM).toBe(3)
    // 18.0K：施工 20–22K 前方 2 km 最近；E10 39K 在 21 km（> 20 km）不列
    expect(view(snap, 18.0, 1).beyond?.id).toBe('cd27680b5b69')
    expect(view(snap, 18.0, 1, 'S', new Set<Category>(['congestion'])).beyond).toBeNull()
  })
})

describe('filtering, counts and empty states (FR-043, FR-044)', () => {
  const snap = scn('A')
  it('filtered main area', () => {
    const v = view(snap, 31.2, 1, 'S', new Set<Category>(['congestion']))
    expect(v.events.map((e) => e.id)).toEqual([E9])
    expect(v.visible).toEqual([])
    expect(v.empty).toBe('filtered')
    expect(v.counts.accident).toBe(1)
  })
  it('none selected', () => {
    expect(view(snap, 31.2, 1, 'S', new Set()).empty).toBe('noneSelected')
  })
})

describe('strip and labels', () => {
  const snap = scn('A')
  // 003 T016：原 :194-202 橫向示意條（startKm／endKm、segments、ticks）改為縱向示意輸入（axis／items）＋verticalLayout 節點，等價斷言如下
  it('vertical axis ends, items and interchange nodes follow travel direction', () => {
    const v = view(snap, 31.2, 1)
    // 原 :196-197 startKm／endKm
    expect(v.axis.meKm).toBeCloseTo(31.2)
    expect(v.axis.endKm).toBeCloseTo(32.2)
    expect([v.axis.kind, v.axis.aheadKm, v.axis.dir]).toEqual(['ahead', 1, 'S'])
    // 原 :198 segments 事件
    expect(v.items.map((s) => s.event.id)).toEqual([E9])
    // 原 :199 色段位於前方 0.8（l≈0.8）→ 該段里程距目前位置 0.8 km
    expect((v.items[0]?.parts[0]?.kmFrom ?? NaN) - v.axis.meKm).toBeCloseTo(0.8)
    // 原 :200-201 10 公里時兩端之間的交流道只有中和
    const v10 = view(snap, 31.2, 10)
    const ns = verticalLayout({
      hw: hw('3'), axis: v10.axis, lanes: v10.lanes, items: v10.items, emptyByDir: v10.emptyByDir,
      foldOpen: new Set(), fresh: new Set(), narrowDual: false,
    }).rows.filter((r): r is NodeRow => r.kind === 'node').map((r) => r.node)
    expect(ns.filter((n) => n.kind === 'ic').map((n) => n.name)).toEqual(['中和'])
  })
  it('position text', () => {
    expect(positionText(makePosition(hw('3'), 'S', 31.2001), hw('3'))).toBe('國 3 南向 約 31.2K（安坑附近）')
    expect(positionText(makePosition(hw('2'), 'W', 10), hw('2'))).toBe('國 2 西向 約 10.0K（機場系統附近）')
  })
  it('summary input fills current direction and 0.1 km distances', () => {
    const inp = aheadSummaryInput(view(snap, 31.2, 1))
    expect(inp.mode).toBe('ahead')
    expect(inp.aheadKm).toBe(1)
    expect(inp.main[0]?.direction).toBe('S')
    expect(inp.main[0]?.distance).toBe(0.8)
    expect(inp.beyond?.distance).toBe(7.8)
  })
})
