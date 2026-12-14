import { describe, expect, it } from 'vitest'
import { aheadSummaryInput, aheadView, eventAheadDist } from '@/domain/ahead'
import { formatPosition } from '@/domain/format'
import { makePosition } from '@/domain/locateMachine'
import { routeSummaryInput, routeView, type KmRouteQuery } from '@/domain/route'
import { composeSummary } from '@/domain/summary'
import {
  snapshotFromStatus,
  type ApiEvent,
  type Category,
  type Highway,
  type HighwayId,
  type HighwaysResponse,
  type StatusResponse,
} from '@/domain/types'
import { loadSnapshot } from '../fakes/fakeApi'

// 002 R-07：合併卡保留各段里程，段間無回報路段不屬事件（US3-6～US3-8c）
const ALL = new Set<Category>(['accident', 'obstacle', 'congestion', 'work', 'weather'])
const highways = loadSnapshot<HighwaysResponse>('highways').highways
const hw = (id: HighwayId): Highway => highways.find((x) => x.id === id)!
const status5 = loadSnapshot<StatusResponse>('status-5')
const JAM = status5.events.find((e) => e.category === 'congestion' && e.direction === 'S')!
const ctx = { selectedCats: ALL, ageMin: 2, stale: false }

function snapWith(...extra: ApiEvent[]) {
  return snapshotFromStatus({ ...status5, events: [...status5.events, ...extra], messages: [] })
}
const ahead = (km: number, aheadKm: number, snap = snapWith()) =>
  aheadView(snap, makePosition(hw('5'), 'S', km), aheadKm, ALL, hw('5'))
const kmq = (a: number, b: number): KmRouteQuery => ({ mode: 'km', highway: '5', direction: 'S', a, b })

describe('E14＋E15 合併卡（國 5 南向 15–17.5K、26–29.5K）', () => {
  it('API 帶兩段，各段自帶最近交流道', () => {
    expect(JAM.segments.map((g) => [g.kmFrom, g.kmTo, g.nearFrom])).toEqual([
      [15, 17.5, '坪林'],
      [26, 29.5, '頭城'],
    ])
  })

  it('US3-6 位置「15–17.5K、26–29.5K（坪林–頭城）」；單段事件不變', () => {
    expect(formatPosition(JAM)).toBe('15–17.5K、26–29.5K（坪林–頭城）')
    expect(formatPosition({ kmFrom: 31, kmTo: 34, nearFrom: '安坑', nearTo: '中和' })).toBe('31–34K（安坑–中和）')
  })

  it('US3-2 位置「18–19K、21–22K（內湖–圓山）」', () => {
    const e = {
      kmFrom: 18, kmTo: 22, nearFrom: '內湖', nearTo: '圓山',
      segments: [{ kmFrom: 18, kmTo: 19 }, { kmFrom: 21, kmTo: 22 }],
    }
    expect(formatPosition(e)).toBe('18–19K、21–22K（內湖–圓山）')
  })

  it('US3-8a 北向各段依行進方向：「29.5–26K、17.5–15K（頭城–坪林）」', () => {
    const north = {
      kmFrom: 29.5, kmTo: 15, nearFrom: '頭城', nearTo: '坪林',
      segments: [{ kmFrom: 29.5, kmTo: 26 }, { kmFrom: 17.5, kmTo: 15 }],
    }
    expect(formatPosition(north)).toBe('29.5–26K、17.5–15K（頭城–坪林）')
  })

  it('US3-6 示意條只畫兩段（里程查詢 30／15）', () => {
    // 原 :62-70 以 zones[0].segments 的 part／l／r 斷言；003 改輸出 items[].parts（各段里程，交 verticalLayout）
    const v = routeView(snapWith(), kmq(30, 15), ALL, hw('5'))
    const jam = v.items.filter((it) => it.event.id === JAM.id && it.dir === v.zones[0]!.direction)
    // 原 :65 part 為 [0, 1]：同一事件、兩段皆保留，依 API 段序
    expect(jam.map((it) => it.parts.map((p) => JAM.segments.findIndex((g) => g.kmFrom === p.kmFrom && g.kmTo === p.kmTo)))).toEqual([[0, 1]])
    // 原 :66-69 l／r 為 [0, 2.5/15]、[11/15, 14.5/15]（範圍 15–30K）＝里程 15–17.5K、26–29.5K
    expect(jam[0]!.parts.map((p) => [p.kmFrom, p.kmTo])).toEqual([
      [15, 17.5],
      [26, 29.5],
    ])
  })
})

describe('前方模式（US3-7）', () => {
  it('20K、查詢 10 公里：不在段內，前方 6 公里（到 26K）', () => {
    const e = ahead(20, 10).events.find((x) => x.id === JAM.id)!
    expect([e.inside, e.distance]).toEqual([false, 6])
  })

  it('16K：位於第一段內，「你正位於」只念該段與坪林', () => {
    const v = ahead(16, 10)
    const e = v.events.find((x) => x.id === JAM.id)!
    expect(e.inside).toBe(true)
    expect(composeSummary(aheadSummaryInput(v), ctx)).toContain('你正位於 15 到 17.5K 坪林的壅塞路段。')
  })

  it('US3-7b 27K：位於第二段內，念「26 到 29.5K 頭城」；30K 越過最後一段終點即移出主範圍', () => {
    const v = ahead(27, 10)
    expect(v.events.find((x) => x.id === JAM.id)!.inside).toBe(true)
    expect(composeSummary(aheadSummaryInput(v), ctx)).toContain('你正位於 26 到 29.5K 頭城的壅塞路段。')
    expect(ahead(30, 10).events.some((x) => x.id === JAM.id)).toBe(false)
  })

  it('US3-7a 預設 1 公里：20K 時列於「更前方」，距離 6 公里', () => {
    // v7 fixture 另有 E18（國 5 南向 26K 障礙，T003），與壅塞第二段同在 6 公里處；
    // 先排除 E18 驗原意圖（壅塞以第二段 26K 起算、距離 6 公里），再以完整 fixture 驗 AC-U4（同距離障礙優先於壅塞）。
    const OBS26 = status5.events.find((e) => e.category === 'obstacle' && e.direction === 'S' && e.segments[0]?.kmFrom === 26)!
    const noObs = snapshotFromStatus({ ...status5, events: status5.events.filter((e) => e.id !== OBS26.id), messages: [] })
    const v = ahead(20, 1, noObs)
    expect(v.events.some((x) => x.id === JAM.id)).toBe(false)
    expect([v.beyond?.id, v.beyond?.distance]).toEqual([JAM.id, 6])
    const all = ahead(20, 1)
    expect([all.beyond?.id, all.beyond?.distance]).toEqual([OBS26.id, 6])
  })

  it('US3-7c 同類排序用前方最近一段的距離：23–24K 單段卡排在合併卡之前', () => {
    const near: ApiEvent = {
      ...JAM, id: 'near-jam', kmFrom: 23, kmTo: 24, nearFrom: '頭城', nearTo: null,
      segments: [{ kmFrom: 23, kmTo: 24, nearFrom: '頭城', nearTo: null }],
    }
    const jams = ahead(20, 10, snapWith(near)).events.filter((x) => x.category === 'congestion')
    expect(jams.map((x) => [x.id, x.distance])).toEqual([
      ['near-jam', 3],
      [JAM.id, 6],
    ])
  })

  it('全部段已通過為負；兩段之間為到下一段起點', () => {
    expect(eventAheadDist(JAM, 31, 1).distance).toBeLessThan(0)
    expect(eventAheadDist(JAM, 18, 1)).toEqual({ distance: 8, insideSegment: null })
  })

  it('示意條只畫前方 N km 內的段（20K、10 公里：只有 26–29.5K）', () => {
    // 原 :116-119 斷言 segments 的 part 為 [1]；003 改為 items[].parts：只剩第 2 段（26–29.5K）
    const segs = ahead(20, 10).items.filter((it) => it.event.id === JAM.id)
    expect(segs.flatMap((it) => it.parts.map((p) => JAM.segments.findIndex((g) => g.kmFrom === p.kmFrom && g.kmTo === p.kmTo)))).toEqual([1])
  })
})

describe('方向不明（null）的多段事件', () => {
  const both: ApiEvent = {
    ...JAM, id: 'both-jam', direction: null, kmFrom: 15, kmTo: 29.5,
    segments: [
      { kmFrom: 15, kmTo: 17.5, nearFrom: '坪林', nearTo: null },
      { kmFrom: 26, kmTo: 29.5, nearFrom: '頭城', nearTo: null },
    ],
  }
  it('距離依查看方向：南向 20K 到 26K 為 6；北向 20K 到 17.5K 為 2.5', () => {
    expect(eventAheadDist(both, 20, 1)).toEqual({ distance: 6, insideSegment: null })
    expect(eventAheadDist(both, 20, -1)).toEqual({ distance: 2.5, insideSegment: null })
  })
  it('北向 27K 位於 26–29.5K 段內', () => {
    expect(eventAheadDist(both, 27, -1).insideSegment).toEqual({ kmFrom: 26, kmTo: 29.5, nearFrom: '頭城', nearTo: null })
  })
})

describe('路段／里程查詢（US3-8）', () => {
  const ids = (a: number, b: number) => routeView(snapWith(), kmq(a, b), ALL, hw('5')).zones[0]!.events.map((e) => e.id)

  it('20–22K 與任何一段都不相交 → 不列', () => {
    expect(ids(20, 22)).not.toContain(JAM.id)
  })

  it('16–20K 與第一段相交 → 列出、件數 1，卡片仍顯示兩段', () => {
    const v = routeView(snapWith(), kmq(16, 20), ALL, hw('5'))
    expect(v.zones[0]!.events.map((e) => e.id)).toContain(JAM.id)
    expect(v.counts.congestion).toBe(1)
    expect(formatPosition(v.zones[0]!.events.find((e) => e.id === JAM.id)!)).toBe('15–17.5K、26–29.5K（坪林–頭城）')
  })

  it('相交含端點：26–28K 與 17.5K 端點皆算', () => {
    expect(ids(26, 28)).toContain(JAM.id)
    expect(ids(17.5, 20)).toContain(JAM.id)
  })

  it('US3-8c 播報念各段：「15 到 17.5、26 到 29.5K 坪林到頭城塞車」', () => {
    const v = routeView(snapWith(), kmq(30, 15), ALL, hw('5'))
    expect(composeSummary(routeSummaryInput(v), ctx)).toContain('15 到 17.5、26 到 29.5K 坪林到頭城塞車。')
  })
})
