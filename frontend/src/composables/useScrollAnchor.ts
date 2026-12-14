/**
 * 捲動錨點補償（003 T018；research R-4；FR-022、SC-004）——比照 Prototype anchorSnap／anchorRestore。
 *
 * 觸發點（自動更新套用新資料、手動重新整理完成、類別篩選、前方距離切換、摺疊列展開）在**改動資料前**
 * capture()，改動後 await restore()；同步改動可直接用 keep(change)（capture → change() → restore()）。
 * - capture：window.scrollY > 0 時，取文件順序第一個 rect.bottom > 8 的 [data-anc] 為主錨點，
 *   另記其後 2 個錨點為備援，各記 {key, nth, top}（nth：同 key 元素中的文件順序序號）；scrollY 為 0 不記（頂端不需維持）。
 * - restore：nextTick＋一次 requestAnimationFrame 後找回錨點，Δ = 新 top − 舊 top，|Δ| > 1 才 scrollBy(0, Δ)。
 *   同 key 有多個元素時取第 nth 個（不足則取第一個）。
 *   主錨點 key 消失時先做名稱對映——n-X（被摺入）→ names 含 X 的摺疊列 f-*；
 *   f-X（被展開）→ 其原先第一個交流道 n-X（摺疊列 key 即第一個被摺名稱）；ev-／r- 無對映；對映不到才依序改用 2 個備援，
 *   皆無則不補償。
 *
 * 錨點約定（比照 Prototype：節點列、摺疊列與每張事件卡皆為錨點）：
 * - 節點列 data-anc="n-<名稱>"；摺疊列 data-anc="f-<第一個名稱>"，成員名稱放 data-names（以「|」分隔），
 *   或由選項 foldNames 提供；
 * - 事件卡 data-anc="ev-<事件 id>"——視窗頂端落在高卡片欄區間中段時，頂端那張卡即主錨點。雙向查詢同一事件
 *   可有兩張卡（同 key），以 nth 區分；兩張卡隨同一事件一起出現／消失，序號不會錯位。卡片消失（篩選掉、事件解除）
 *   時改用備援；
 * - 示意下方區塊 data-anc="r-<區塊>"（r-beyond 更前方、r-messages 其他看板訊息、r-passed 已通過）——
 *   捲到示意下方時示意內錨點下緣都 ≤ 8，由這些區塊接手（篩選、距離切換改變示意高度時不跳動）。
 */
import { nextTick } from 'vue'

/** 補償門檻：|Δ| 超過才捲動（px） */
export const ANCHOR_THRESHOLD_PX = 1
/** 錨點須至少有這麼多下緣在視窗頂端之下才算「看得到」（px） */
export const ANCHOR_MIN_BOTTOM_PX = 8
/** 主錨點之後記下的備援錨點數 */
export const ANCHOR_FALLBACKS = 2

const NODE = 'n-'
const FOLD = 'f-'

export interface UseScrollAnchorOptions {
  /** 查詢錨點的範圍；預設 document */
  root?: () => ParentNode | null
  /** 摺疊列（key 為 f-*）的成員名稱；預設讀元素的 data-names */
  foldNames?: (key: string, el: HTMLElement) => readonly string[]
}

export interface ScrollAnchor {
  capture: () => void
  restore: () => Promise<void>
  /** capture → change() → restore()：同步改動資料時維持視野 */
  keep: (change: () => void) => Promise<void>
}

interface Mark {
  key: string
  /** 同 key 元素中的文件順序序號（雙向同一事件兩張卡） */
  nth: number
  top: number
}

function defaultFoldNames(_key: string, el: HTMLElement): readonly string[] {
  const raw = el.dataset.names
  return raw ? raw.split('|') : []
}

export function useScrollAnchor(opts: UseScrollAnchorOptions = {}): ScrollAnchor {
  const foldNames = opts.foldNames ?? defaultFoldNames
  let snap: Mark[] | null = null

  function anchors(): HTMLElement[] {
    const r = opts.root?.() ?? document
    return Array.from(r.querySelectorAll<HTMLElement>('[data-anc]'))
  }

  function capture(): void {
    snap = null
    if (window.scrollY <= 0) return
    const all = anchors()
    const i = all.findIndex((el) => el.getBoundingClientRect().bottom > ANCHOR_MIN_BOTTOM_PX)
    if (i < 0) return
    snap = all.slice(i, i + 1 + ANCHOR_FALLBACKS).map((el) => {
      const key = el.dataset.anc!
      const nth = all.filter((a) => a.dataset.anc === key).indexOf(el)
      return { key, nth, top: el.getBoundingClientRect().top }
    })
  }

  /** 找回 mark 對應的元素：同 key（取第 nth 個）→ 名稱對映 */
  function find(all: HTMLElement[], { key, nth }: Mark): HTMLElement | null {
    const same = all.filter((el) => el.dataset.anc === key)
    // 雙向同 id 兩張卡同進同出；nth 超出（只剩一張）時視為找不到，改走備援，避免對到另一方向的卡
    if (same.length) return same[nth] ?? null
    if (key.startsWith(NODE)) {
      const name = key.slice(NODE.length)
      return all.find((el) => el.dataset.anc!.startsWith(FOLD) && foldNames(el.dataset.anc!, el).includes(name)) ?? null
    }
    if (key.startsWith(FOLD)) {
      const first = NODE + key.slice(FOLD.length)
      return all.find((el) => el.dataset.anc === first) ?? null
    }
    return null
  }

  async function restore(): Promise<void> {
    const marks = snap
    snap = null
    if (!marks) return
    await nextTick()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const all = anchors()
    for (const m of marks) {
      const el = find(all, m)
      if (!el) continue
      const delta = el.getBoundingClientRect().top - m.top
      if (Math.abs(delta) > ANCHOR_THRESHOLD_PX) window.scrollBy(0, delta)
      return
    }
  }

  async function keep(change: () => void): Promise<void> {
    capture()
    try {
      change()
    } catch (e) {
      snap = null
      throw e
    }
    await restore()
  }

  return { capture, restore, keep }
}
