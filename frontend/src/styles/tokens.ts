/**
 * 設計 token 的 TS 匯出（與 tokens.css 同值；research「設計 token」）。
 * 供版面比對測試與展示元件的類別對照使用；樣式本身一律用 tokens.css 的 CSS 變數。
 */

/** 斷點（px）：結果頁 ≥ wide 雙欄；≤ narrow 為窄手機。 */
export const BREAKPOINTS = {
  wide: 960,
  narrow: 420,
} as const

/** 版面寬度（px）。resLeft／resRightMax：結果頁雙欄（003 v7，research R-10）。 */
export const WIDTHS = {
  narrow: 600,
  wrap: 1120,
  resLeft: 320,
  resRightMax: 760,
} as const

/**
 * 縱向里程示意尺寸（px；003 v7，research R-10；--ds-w-lane、--ds-w-axis、--ds-h-*、--ds-w-car、--ds-radius-fold／bar）。
 * lane／axis 於 ≥ BREAKPOINTS.wide 取 wide 值；< BREAKPOINTS.wide 且雙向取 dualNarrow 值。
 */
export const VERTICAL = {
  lane: 40,
  laneWide: 64,
  axis: 66,
  axisWide: 120,
  /** < BREAKPOINTS.wide 且雙向（--ds-w-lane-dual-narrow／--ds-w-axis-dual-narrow） */
  laneDualNarrow: 28,
  axisDualNarrow: 58,
  nodeMinH: 40,
  intervalMinH: 56,
  segMinH: 12,
  car: 28,
  radiusFold: 8,
  radiusBar: 5,
} as const

/** 新事件底色淡出時間（FR-017；--ds-dur-new）。 */
export const DUR_NEW = '1.6s'
export const DUR_NEW_MS = 1600

/** 點色段高亮事件卡外框的持續時間與寬度（FR-039；--ds-dur-flash、--ds-bw-flash）。 */
export const DUR_FLASH = '1.8s'
export const DUR_FLASH_MS = 1800
export const BW_FLASH = '3px'

/** 領域類別名（StoryBoard 用詞）。 */
export type CategoryName = '事故' | '障礙' | '壅塞' | '施工封閉管制' | '天候'

/** 類別樣式鍵（tokens.css 的 --c-<key>）。 */
export type CategoryKey = 'acc' | 'obs' | 'jam' | 'con' | 'wx'

/** API category 值（contracts/openapi.yaml）。 */
export type ApiCategory = 'accident' | 'obstacle' | 'congestion' | 'work' | 'weather'

export interface CategoryStyle {
  key: CategoryKey
  name: CategoryName
  api: ApiCategory
  /** 底色 CSS 變數 */
  bgVar: string
  /** 前景（文字／圖示）CSS 變數：壅塞黃底用深色，其餘白 */
  inkVar: string
}

export const CATEGORY_STYLES: Readonly<Record<CategoryName, CategoryStyle>> = {
  事故: { key: 'acc', name: '事故', api: 'accident', bgVar: 'var(--c-acc)', inkVar: 'var(--ds-c-on-cat)' },
  障礙: { key: 'obs', name: '障礙', api: 'obstacle', bgVar: 'var(--c-obs)', inkVar: 'var(--ds-c-obs-ink)' },
  壅塞: { key: 'jam', name: '壅塞', api: 'congestion', bgVar: 'var(--c-jam)', inkVar: 'var(--ds-c-jam-ink)' },
  施工封閉管制: { key: 'con', name: '施工封閉管制', api: 'work', bgVar: 'var(--c-con)', inkVar: 'var(--ds-c-on-cat)' },
  天候: { key: 'wx', name: '天候', api: 'weather', bgVar: 'var(--c-wx)', inkVar: 'var(--ds-c-on-cat)' },
}

/** 顯示順序（FR-010）。 */
export const CATS: readonly CategoryName[] = ['事故', '障礙', '壅塞', '施工封閉管制', '天候']

/** 播報順序（FR-045）。 */
export const PRI: readonly CategoryName[] = ['事故', '壅塞', '障礙', '施工封閉管制', '天候']

/** API category → 類別名。 */
export const CATEGORY_BY_API: Readonly<Record<ApiCategory, CategoryName>> = {
  accident: '事故',
  obstacle: '障礙',
  congestion: '壅塞',
  work: '施工封閉管制',
  weather: '天候',
}
