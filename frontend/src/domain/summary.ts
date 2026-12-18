/**
 * 播報摘要組句 composeSummary（FR-045～FR-047；摘要文字＝播報文字）。逐字依 Prototype v3 `summary3`／`summary4`／`sentences`。
 * - 第一句為結論（依播報順序 PRI 列舉篩選中類別）；之後最多三件事件，同類併一句。
 * - 施工封閉管制類別依看板原文說封閉、管制或施工，並依用詞分句，順序封閉、管制、施工（009 CR-01，R-01～R-03）。
 * - 施工封閉管制、事故、障礙類別在交流道名稱之後說出看板原文的車道位置（009 CR-02，R-05、R-06）；壅塞、天候不加。
 * - 同三個類別的剩餘車道說明（「僅剩 1 車道」）接在動詞之後，以「，」相連，該事件自成一句（009 CR-02，R-09）。
 * - 前方模式「位於此段內」（distance ≤ 0）唸「你正位於…」、排最前並計入三件（FR-047）。
 * - 「更前方」不佔名額，另以一句「更前方，…」唸出。
 * - 國 1 平面／高架事件把層別置於里程前；天候以看板內容（summary）稱呼。
 * - 資料過舊時加「這是 n 分鐘前的資料。」。
 */
import { CATEGORY_META, FIXED_SPEECH, PRI } from './categoryMeta'
import { directionLabel, levelLabel, nearNames, num1, segmentsOf } from './format'
import type { Category, Direction, Level, Source } from './types'
import { WORK_WORDINGS, laneWords, remainingLanes, workWording, type WorkWording } from './workWording'

/** 摘要用事件（routeView／aheadView 事件的子集）。 */
export interface SummaryEvent {
  id: string
  category: Category
  /** 所屬區的方向（API direction 為 null 的事件由 view 填入該區方向） */
  direction: Direction
  level: Level
  /** 依行進順序 */
  kmFrom: number
  kmTo: number
  nearFrom: string | null
  nearTo: string | null
  /** 各段里程（002 R-07）；多段時念各段 */
  segments?: readonly { kmFrom: number; kmTo: number }[]
  /** 判讀摘要（天候以此稱呼，如「濃霧」） */
  summary: string
  /** 看板原文（API `sources[].text`，依看板順序）；施工封閉管制類別的用詞（009 CR-01）與車道詞（009 CR-02）由此判斷 */
  sources: readonly Pick<Source, 'text'>[]
  /** 前方模式：距離（km，已四捨五入到 0.1）；≤ 0 為位於此段內 */
  distance?: number
}

export type RouteSpan = { kind: 'ic'; from: string; to: string } | { kind: 'km'; lo: number; hi: number }

export interface RouteSummaryZone {
  direction: Direction
  span: RouteSpan
  /** 主範圍內全部事件（未篩選），依顯示順序（CATS、再依行進順序） */
  events: SummaryEvent[]
}

export interface RouteSummaryInput {
  mode: 'route'
  /** 「國 1」 */
  shortLabel: string
  /** 單向 1 區、雙向 2 區 */
  zones: RouteSummaryZone[]
}

export interface AheadSummaryInput {
  mode: 'ahead'
  aheadKm: number
  /** 主範圍全部事件（未篩選），依顯示順序（CATS、再由近到遠） */
  main: SummaryEvent[]
  /** 更前方最近一件（已套用篩選，FR-043）；無則 null */
  beyond: SummaryEvent | null
}

export type SummaryInput = RouteSummaryInput | AheadSummaryInput

export interface SummaryContext {
  selectedCats: ReadonlySet<Category>
  ageMin: number
  stale: boolean
}

function spokenRange(from: number, to: number): string {
  return num1(from) === num1(to) ? `${num1(from)}K` : `${num1(from)} 到 ${num1(to)}K`
}

/** 各段里程，最後才加 K：「15 到 17.5、26 到 29.5K」（002 R-07）；單段同 spokenRange。 */
function spokenRanges(e: SummaryEvent): string {
  const segs = segmentsOf(e)
  if (segs.length === 1) return spokenRange(segs[0]!.kmFrom, segs[0]!.kmTo)
  return `${segs.map((g) => spokenRange(g.kmFrom, g.kmTo).replace(/K$/, '')).join('、')}K`
}

/** 「高架 38 到 40K 林口」「32K 安坑」「15 到 17.5、26 到 29.5K 坪林到頭城」 */
function spokenPart(e: SummaryEvent): string {
  const layer = levelLabel(e.level)
  return `${layer ? `${layer} ` : ''}${spokenRanges(e)} ${nearNames(e).join('到')}`
}

/** 說車道詞的類別（009 R-05）。 */
const LANE_CATS: ReadonlySet<Category> = new Set<Category>(['work', 'accident', 'obstacle'])

/**
 * spokenPart 再接車道詞（009 R-05）：「平面 31 到 32K 五股外側」；以數字（含全形）開頭的車道詞前留一個空白，
 * 沒有交流道名稱時 spokenPart 已以空白結尾，不再多加（CR-02-15）。
 */
function spokenPartWithLane(e: SummaryEvent): string {
  const lane = LANE_CATS.has(e.category) ? laneWords(e.sources.map((s) => s.text)) : ''
  const part = spokenPart(e)
  return `${part}${/^[0-9０-９]/.test(lane) && !part.endsWith(' ') ? ' ' : ''}${lane}`
}

/** 剩餘車道的說明（009 R-09）：「，僅剩 1 車道」；沒有說明或非三個類別時為空字串。 */
function remainingNote(e: SummaryEvent): string {
  const rem = LANE_CATS.has(e.category) ? remainingLanes(e.sources.map((s) => s.text)) : ''
  return rem ? `，${rem}` : ''
}

function distPhrase(e: SummaryEvent): string {
  const d = e.distance ?? 0
  return d < 1 ? '前方不到 1 公里，' : `再 ${Math.round(d)} 公里，`
}

function inSegment(e: SummaryEvent): boolean {
  return e.distance !== undefined && e.distance <= 0
}

/** 最多三件：位於此段內優先，再依播報順序，同序保留原順序。 */
function pickEvents(list: SummaryEvent[]): SummaryEvent[] {
  return list
    .map((e, i) => ({ e, i }))
    .sort(
      (a, b) =>
        Number(inSegment(b.e)) - Number(inSegment(a.e)) ||
        PRI.indexOf(a.e.category) - PRI.indexOf(b.e.category) ||
        a.i - b.i,
    )
    .slice(0, 3)
    .map((x) => x.e)
}

/** 施工封閉管制類別的用詞（009 R-01）。 */
function wordingOf(e: SummaryEvent): WorkWording {
  return workWording(e.sources.map((s) => s.text))
}

function segSentence(e: SummaryEvent): string {
  const call = e.category === 'weather' ? e.summary : e.category === 'work' ? wordingOf(e) : FIXED_SPEECH[e.category].call
  return `你正位於 ${spokenPartWithLane(e)}的${call}路段${remainingNote(e)}。`
}

/** 同類事件分組成句：施工封閉管制依用詞分句（009 R-02，順序封閉、管制、施工），其他類別一句。 */
function verbGroups(c: Exclude<Category, 'weather'>, g: SummaryEvent[]): { verb: string; events: SummaryEvent[] }[] {
  if (c !== 'work') return [{ verb: FIXED_SPEECH[c].verb, events: g }]
  return WORK_WORDINGS.map((w) => ({ verb: w, events: g.filter((e) => wordingOf(e) === w) })).filter((x) => x.events.length)
}

function sentences(input: SummaryEvent[], opt: { dist: boolean; multiDir: boolean }): string {
  let out = ''
  let list = input
  if (opt.dist) {
    for (const c of PRI) for (const e of list) if (inSegment(e) && e.category === c) out += segSentence(e)
    list = list.filter((e) => !inSegment(e))
  }
  const dp = (e: SummaryEvent) => (opt.dist ? distPhrase(e) : '')
  for (const c of PRI) {
    const g = list.filter((e) => e.category === c)
    if (!g.length) continue
    if (c === 'weather') {
      for (const e of g) out += `${dp(e)}${spokenPart(e)}${e.summary}。`
      continue
    }
    // 是否加方向詞依整個類別判斷（同基準）；施工封閉管制分句後各句仍沿用
    const multi = opt.multiDir && new Set(g.map((e) => e.direction)).size > 1
    const head = (e: SummaryEvent) => `${multi ? `${directionLabel(e.direction)} ` : ''}${dp(e)}${spokenPartWithLane(e)}`
    for (const { verb, events } of verbGroups(c, g)) {
      // 沒有剩餘車道說明的事件先併成一句；有說明的事件依原順序各成一句（009 R-09）
      const plain = events.filter((e) => !remainingNote(e))
      if (plain.length) out += plain.map(head).join('、') + `${verb}。`
      for (const e of events) if (remainingNote(e)) out += `${head(e)}${verb}${remainingNote(e)}。`
    }
  }
  return out
}

function conclusionCats(on: SummaryEvent[]): string {
  return PRI.filter((c) => on.some((e) => e.category === c))
    .map((c) => CATEGORY_META[c].name)
    .join('、')
}

function staleSuffix(ctx: SummaryContext): string {
  return ctx.stale ? `這是 ${ctx.ageMin} 分鐘前的資料。` : ''
}

function spanHead(shortLabel: string, z: RouteSummaryZone): string {
  const dir = directionLabel(z.direction)
  if (z.span.kind === 'km') return `${shortLabel} ${dir} ${spokenRange(z.span.lo, z.span.hi)}`
  return `${shortLabel} ${dir}${z.span.from}到${z.span.to}`
}

function routeSummary(v: RouteSummaryInput, ctx: SummaryContext): string {
  let s = ''
  const allOn: SummaryEvent[] = []
  for (const z of v.zones) {
    const on = z.events.filter((e) => ctx.selectedCats.has(e.category))
    const head = spanHead(v.shortLabel, z)
    if (!z.events.length) s += `${head}目前沒有狀況。`
    else if (!on.length) s += `${head}，篩選的類別目前沒有狀況。`
    else s += `${head}有${conclusionCats(on)}。`
    allOn.push(...on)
  }
  s += sentences(pickEvents(allOn), { dist: false, multiDir: v.zones.length > 1 })
  return s + staleSuffix(ctx)
}

function aheadSummary(v: AheadSummaryInput, ctx: SummaryContext): string {
  const d = v.aheadKm
  const on = v.main.filter((e) => ctx.selectedCats.has(e.category))
  let s: string
  if (!v.main.length) s = `前方 ${d} 公里內沒有狀況。`
  else if (!on.length) s = `前方 ${d} 公里內，篩選的類別目前沒有狀況。`
  else s = `前方 ${d} 公里有${conclusionCats(on)}。`
  s += sentences(pickEvents(on), { dist: true, multiDir: false })
  if (v.beyond && ctx.selectedCats.has(v.beyond.category)) s += `更前方，${sentences([v.beyond], { dist: true, multiDir: false })}`
  return s + staleSuffix(ctx)
}

/** 摘要句（＝播報文字）。 */
export function composeSummary(view: SummaryInput, ctx: SummaryContext): string {
  return view.mode === 'route' ? routeSummary(view, ctx) : aheadSummary(view, ctx)
}

/**
 * 自動播報新事件的句子（FR-048；AC-P24「新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。」）。
 * 事件的挑選（主範圍、篩選中類別）由 domain/autoSpeak.ts 負責。
 */
export function composeNewEventsSummary(events: SummaryEvent[], mode: 'route' | 'ahead'): string {
  return `新狀況，${sentences(events, { dist: mode === 'ahead', multiDir: false })}`
}
