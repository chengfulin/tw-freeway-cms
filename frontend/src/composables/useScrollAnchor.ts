/**
 * 捲動錨點補償（003 T018；research R-4；FR-022、SC-004）——比照 Prototype anchorSnap／anchorRestore。
 *
 * 觸發點（自動更新套用新資料、手動重新整理完成、類別篩選、前方距離切換、摺疊列展開）在**改動資料前**
 * capture()，改動後 await restore()：
 * - capture：window.scrollY > 0 時，取文件順序第一個 rect.bottom > 8 的 [data-anc] 為主錨點，
 *   另記其後 2 個錨點為備援，各記 {key, top}；scrollY 為 0 不記（頂端不需維持）。
 * - restore：nextTick＋一次 requestAnimationFrame 後找回錨點，Δ = 新 top − 舊 top，|Δ| > 1 才 scrollBy(0, Δ)。
 *   主錨點 key 消失時先做名稱對映——n-X（被摺入）→ names 含 X 的摺疊列 f-*；
 *   f-X（被展開）→ 其原先第一個交流道 n-X（摺疊列 key 即第一個被摺名稱）；對映不到才依序改用 2 個備援，
 *   皆無則不補償。
 *
 * 錨點約定：節點列 data-anc="n-<名稱>"；摺疊列 data-anc="f-<第一個名稱>"，成員名稱放 data-names（以「|」分隔），
 * 或由選項 foldNames 提供。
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
}

interface Mark {
  key: string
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
    snap = all.slice(i, i + 1 + ANCHOR_FALLBACKS).map((el) => ({ key: el.dataset.anc!, top: el.getBoundingClientRect().top }))
  }

  /** 找回 key 對應的元素：同 key → 名稱對映 */
  function find(all: HTMLElement[], key: string): HTMLElement | null {
    const same = all.find((el) => el.dataset.anc === key)
    if (same) return same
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
      const el = find(all, m.key)
      if (!el) continue
      const delta = el.getBoundingClientRect().top - m.top
      if (Math.abs(delta) > ANCHOR_THRESHOLD_PX) window.scrollBy(0, delta)
      return
    }
  }

  return { capture, restore }
}
