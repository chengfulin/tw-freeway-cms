/**
 * 讀 data-region 序列（research R-12：區塊順序斷言）。
 */
import type { Locator, Page } from '@playwright/test'

/** 文件順序下全部 data-region（可限定在某個 locator 內）。 */
export async function regionSequence(scope: Page | Locator): Promise<string[]> {
  const root = 'locator' in scope && typeof (scope as Page).goto === 'function' ? (scope as Page).locator('body') : (scope as Locator)
  return root.locator('[data-region]').evaluateAll((els) => els.map((e) => e.getAttribute('data-region') ?? ''))
}

/**
 * 只取某區塊「直屬」的子區塊（不含孫區塊）；region 為 null 時取最外層區塊（app-root 之下）。
 */
export async function childRegions(page: Page, region: string | null = 'app-root'): Promise<string[]> {
  return page.evaluate((r) => {
    const scope = r === null ? document.body : document.querySelector(`[data-region="${r}"]`)
    if (!scope) return []
    return Array.from(scope.querySelectorAll('[data-region]'))
      .filter((el) => el.parentElement?.closest('[data-region]') === (r === null ? null : scope))
      .map((el) => el.getAttribute('data-region') ?? '')
  }, region)
}
