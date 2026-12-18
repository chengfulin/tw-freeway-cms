/**
 * 類別對照（FR-010）：類別 key、名稱、token 色、圖示；顯示順序 CATS 與播報順序 PRI。
 * 類別色、圖示徽章、示意條色段三處共用（ui-contracts §1）。樣式值只引用 tokens.css 的 CSS 變數。
 */
import type { Category } from './types'
import type { CategoryKey, CategoryName } from '@/styles/tokens'

export interface CategoryMeta {
  /** API 值 */
  category: Category
  /** 樣式鍵（tokens.css 的 --c-<key>、元件 class `cat-<key>`） */
  key: CategoryKey
  /** 顯示名稱（StoryBoard 用詞） */
  name: CategoryName
  /** 底色 token */
  bgVar: string
  /** 前景 token（壅塞黃底用深色） */
  inkVar: string
  /** 圖示 id（AppIcon） */
  icon: CategoryKey
}

/** 播報摘要用固定說法的類別；天候以看板內容稱呼、施工封閉管制依看板原文說封閉／管制／施工（009 CR-01，domain/workWording.ts），兩者不在此列。 */
export type FixedSpeechCategory = Exclude<Category, 'work' | 'weather'>

export interface FixedSpeech {
  /** 摘要動詞（「有事故」「塞車」…） */
  verb: string
  /** 「你正位於…的 X 路段」的 X */
  call: string
}

/** 播報摘要的固定說法（FR-045、FR-047）；以 FixedSpeechCategory 為鍵，對天候或施工封閉管制取值在型別檢查時即報錯。 */
export const FIXED_SPEECH: Readonly<Record<FixedSpeechCategory, FixedSpeech>> = {
  accident: { verb: '有事故', call: '事故' },
  obstacle: { verb: '有障礙', call: '障礙' },
  congestion: { verb: '塞車', call: '壅塞' },
}

export const CATEGORY_META: Readonly<Record<Category, CategoryMeta>> = {
  accident: { category: 'accident', key: 'acc', name: '事故', bgVar: 'var(--c-acc)', inkVar: 'var(--ds-c-on-cat)', icon: 'acc' },
  obstacle: { category: 'obstacle', key: 'obs', name: '障礙', bgVar: 'var(--c-obs)', inkVar: 'var(--ds-c-obs-ink)', icon: 'obs' },
  congestion: { category: 'congestion', key: 'jam', name: '壅塞', bgVar: 'var(--c-jam)', inkVar: 'var(--ds-c-jam-ink)', icon: 'jam' },
  work: { category: 'work', key: 'con', name: '施工封閉管制', bgVar: 'var(--c-con)', inkVar: 'var(--ds-c-on-cat)', icon: 'con' },
  weather: { category: 'weather', key: 'wx', name: '天候', bgVar: 'var(--c-wx)', inkVar: 'var(--ds-c-on-cat)', icon: 'wx' },
}

/** 顯示順序（FR-010）：事故、障礙、壅塞、施工封閉管制、天候。 */
export const CATS: readonly Category[] = ['accident', 'obstacle', 'congestion', 'work', 'weather']

/** 播報順序（FR-045）：事故、壅塞、障礙、施工封閉管制、天候。 */
export const PRI: readonly Category[] = ['accident', 'congestion', 'obstacle', 'work', 'weather']

export function categoryName(c: Category): CategoryName {
  return CATEGORY_META[c].name
}

/** 依 CATS 順序比較（排序用）。 */
export function compareByDisplayOrder(a: Category, b: Category): number {
  return CATS.indexOf(a) - CATS.indexOf(b)
}

/** 依 PRI 順序比較（播報用）。 */
export function compareBySpeakOrder(a: Category, b: Category): number {
  return PRI.indexOf(a) - PRI.indexOf(b)
}
