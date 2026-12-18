/**
 * 播報摘要依看板原文的判讀（009）：純函式，輸入為一件事件全部看板原文（`sources[].text`，依看板順序）。
 * - 用詞（CR-01、R-01、DEC-1）：施工封閉管制類別說「封閉」「管制」或「施工」。
 * - （CR-02 的車道詞判讀之後加在本模組。）
 *
 * 用前端判讀而不改 API（R-07、DEC-3）：`/api/v1` 與 `/api/agent/v1` 的契約不變。
 */

/** 施工封閉管制類別的用詞；陣列順序即分句順序（R-02）：封閉、管制、施工。 */
export type WorkWording = '封閉' | '管制' | '施工'

export const WORK_WORDINGS: readonly WorkWording[] = ['封閉', '管制', '施工']

/** 去除空白（含全形空白），字與字之間的空白不影響比對。 */
function compact(text: string): string {
  return text.replace(/\s+/g, '')
}

/**
 * 施工封閉管制類別的用詞（R-01）：任一面看板含「封」（單字比對，看板常把「封閉」縮寫為「封」）為「封閉」；
 * 否則任一面含「管制」為「管制」；其餘（施工、搶修、整修、演練、無看板）為「施工」。多面看板取最嚴重者。
 */
export function workWording(texts: readonly string[]): WorkWording {
  const all = texts.map(compact)
  if (all.some((t) => t.includes('封'))) return '封閉'
  if (all.some((t) => t.includes('管制'))) return '管制'
  return '施工'
}
