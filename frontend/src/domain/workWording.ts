/**
 * 播報摘要依看板原文的判讀（009）：純函式，輸入為一件事件全部看板原文（`sources[].text`，依看板順序）。
 * - 用詞（CR-01、R-01、DEC-1）：施工封閉管制類別說「封閉」「管制」或「施工」。
 * - 車道詞（CR-02、R-06、DEC-2）：施工封閉管制、事故、障礙類別在交流道名稱之後說出的車道位置。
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

/**
 * 車道詞寫法（CR-02 Edge Cases、DEC-2），比對前已去除空白；左到右比對，同一位置依下列順序取第一個：
 * 「內側」「外側」＋可省略的「車道」或「數字＋車道」；`內／中／外` 的組合＋可省略的數字＋「線」；
 * 「中間車道」；「路肩」「內路肩」「外路肩」「內側路肩」「外側路肩」；數字＋「車道」。匝道、出口、主線等不算車道位置。
 */
const LANE_RE = /[內外]側路肩|[內外]側(?:\d+車道|車道)?|[內中外]+\d*線|中間車道|[內外]?路肩|\d+車道/g

/** 開放通行的路肩（「開放路肩」「路肩開放」）是可以走的車道，不是受影響的位置（DEC-6），比對車道詞前先去掉。
 * 在去除空白之前比對，「封閉外側 路肩開放」才不會把前一個詞的「外側」一起去掉。 */
const OPEN_SHOULDER_RE = /開放\s*(?:[內外]側?)?路肩|(?:[內外]側?)?路肩\s*開放/g

/** 正規化（R-06）：「內側」「內側車道」→「內線」、「外側」「外側車道」→「外線」；其他照原文，數字前後各留一個空白。 */
function normalizeLane(word: string): string {
  const side = /^([內外])側(?:車道)?$/.exec(word)
  if (side) return `${side[1]}線`
  return word.replace(/\d+/g, ' $& ').trim()
}

/**
 * 一件事件的車道詞（R-06）：依看板順序、同一面看板內依出現順序，正規化後去除重複，多個以「及」相連；
 * 沒有車道詞時為空字串。以數字開頭的車道詞（「2 車道」）前面同樣留一個空白。
 */
export function laneWords(texts: readonly string[]): string {
  const words: string[] = []
  for (const t of texts) {
    if (t.includes('匝道')) continue // 匝道上的車道不是主線的車道位置（DEC-7）
    for (const m of compact(t.replace(OPEN_SHOULDER_RE, ' ')).matchAll(LANE_RE)) {
      const w = normalizeLane(m[0])
      if (!words.includes(w)) words.push(w)
    }
  }
  return words.join('及').replace(/及(?=\d)/g, '及 ')
}
