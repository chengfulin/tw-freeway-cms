/**
 * 瀏覽器 storage adapter（localStorage）。存取 localStorage 本身可能丟 SecurityError（隱私模式／停用），
 * 一律延到呼叫時才取，讓呼叫端以 try/catch 判斷「storage 不可用」（FR-053）。
 */
import type { StoragePort } from '../ports'

export function browserStorage(get: () => Storage = () => globalThis.localStorage): StoragePort {
  return {
    getItem: (k) => get().getItem(k),
    setItem: (k, v) => get().setItem(k, v),
    removeItem: (k) => get().removeItem(k),
  }
}
