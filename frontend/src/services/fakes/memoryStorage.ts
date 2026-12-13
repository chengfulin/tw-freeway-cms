/**
 * MemoryStorage（非 production）：記憶體版 storage，可設「不可用」「寫入額度不足」「毀損」，
 * 並提供收藏預設組 0／1／10 筆（Prototype PRESET，fixtures/prototype-v3/presets.json）。
 */
import type { StoragePort } from '../ports'

export const FAVORITES_KEY = 'freeway.favorites.v1'

export type StorageMode = 'ok' | 'unavailable' | 'quota'

function domError(name: string): Error {
  const e = new Error(name)
  e.name = name
  return e
}

export class MemoryStorage implements StoragePort {
  private data = new Map<string, string>()
  constructor(
    public mode: StorageMode = 'ok',
    initial: Record<string, string> = {},
  ) {
    for (const [k, v] of Object.entries(initial)) this.data.set(k, v)
  }

  getItem(key: string): string | null {
    if (this.mode === 'unavailable') throw domError('SecurityError')
    return this.data.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    if (this.mode === 'unavailable') throw domError('SecurityError')
    if (this.mode === 'quota') throw domError('QuotaExceededError')
    this.data.set(key, value)
  }

  removeItem(key: string): void {
    if (this.mode === 'unavailable') throw domError('SecurityError')
    this.data.delete(key)
  }

  /** 測試讀原始內容（不受 mode 影響）。 */
  peek(key: string): string | null {
    return this.data.get(key) ?? null
  }
}

type PresetQuery =
  | { mode: 'ic'; highway: '1' | '2' | '3' | '5'; from: string; to: string; both: boolean }
  | { mode: 'km'; highway: '1' | '2' | '3' | '5'; direction: 'N' | 'S' | 'E' | 'W'; a: number; b: number }

const ic = (highway: '1' | '2' | '3' | '5', from: string, to: string): PresetQuery => ({ mode: 'ic', highway, from, to, both: false })

/** Prototype PRESET（名稱與查詢條件）。 */
const PRESET_10: [string, PresetQuery][] = [
  ['通勤', ic('3', '木柵', '安坑')],
  ['上班', ic('1', '汐止', '五股')],
  ['回家', ic('1', '五股', '汐止')],
  ['回宜蘭', ic('5', '南港系統', '宜蘭')],
  ['回台北', ic('5', '宜蘭', '南港系統')],
  ['去機場', ic('2', '鶯歌系統', '機場端')],
  ['機場回程', ic('2', '機場端', '鶯歌系統')],
  ['週末南下', ic('1', '楊梅', '新竹')],
  ['探親', ic('3', '中和', '大溪')],
  ['國 5 南向 15–30K', { mode: 'km', highway: '5', direction: 'S', a: 15, b: 30 }],
]

export type FavoritesPreset = '0' | '1' | '10'

/** 預設組的 localStorage 值（data-model §3.6 `{ version: 1, items }`）。 */
export function favoritesPresetValue(preset: FavoritesPreset): string {
  const n = Number(preset)
  const items = PRESET_10.slice(0, n).map(([name, query], i) => ({
    id: `preset-${i + 1}`,
    name,
    query,
    createdAt: '2026-12-12T08:00:00+08:00',
  }))
  return JSON.stringify({ version: 1, items })
}

export interface StorageFixture {
  /** 收藏預設組（未給為 0 筆、即不寫入） */
  favorites?: FavoritesPreset
  /** 'corrupt'＝收藏值為無法解析的 JSON；'unavailable'／'quota' 見 StorageMode */
  state?: 'ok' | 'unavailable' | 'quota' | 'corrupt'
}

export function createFixtureStorage(cfg: StorageFixture = {}): MemoryStorage {
  const initial: Record<string, string> = {}
  if (cfg.state === 'corrupt') initial[FAVORITES_KEY] = '{"version":1,"items":[{"id":'
  else if (cfg.favorites && cfg.favorites !== '0') initial[FAVORITES_KEY] = favoritesPresetValue(cfg.favorites)
  const mode: StorageMode = cfg.state === 'unavailable' || cfg.state === 'quota' ? cfg.state : 'ok'
  return new MemoryStorage(mode, initial)
}
