/**
 * 播報摘要依看板原文的判讀（009）：純函式，輸入為一件事件全部看板原文（`sources[].text`，依看板順序）。
 * - 用詞（CR-01、R-01、DEC-1）：施工封閉管制類別說「封閉」「管制」或「施工」。
 * - 車道詞（CR-02、R-06、DEC-2）：施工封閉管制、事故、障礙類別在交流道名稱之後說出的車道位置。
 * - 剩餘車道的說明（CR-02、R-09、DEC-9）：同三個類別在動詞之後說出的「僅剩 1 車道」這類原文。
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

/** 數字：半形與全形（CR-02-14）；全形數字照原文的字輸出。 */
const D = '[0-9０-９]'

/**
 * 車道詞寫法（CR-02 Edge Cases、DEC-2），比對前已去除空白；左到右比對，同一位置依下列順序取第一個：
 * 「內側」「外側」＋可省略的「車道」「數字＋車道」或「數字＋線」；`內／中／外` 的組合＋可省略的數字＋「線」；
 * 「中間車道」；「路肩」「內路肩」「外路肩」「內側路肩」「外側路肩」；數字＋「車道」。匝道、出口、主線等不算車道位置。
 */
const LANE = `[內外]側路肩|[內外]側(?:${D}+(?:車道|線)|車道)?|[內中外]+${D}*線|中間車道|[內外]?路肩|${D}+車道`
const LANE_RE = new RegExp(LANE, 'g')

/** 開放通行的路肩（「開放路肩」「路肩開放」）是可以走的車道，不是受影響的位置（DEC-6），比對車道詞前先去掉。
 * 在去除空白之前比對，「封閉外側 路肩開放」才不會把前一個詞的「外側」一起去掉。
 * 「僅開放路肩」是剩餘車道的說明（DEC-9），不在此去掉。 */
const OPEN_SHOULDER_RE = /(?<!僅\s*)開放\s*(?:[內外]側?)?路肩|(?:[內外]側?)?路肩\s*開放/g

/** 剩餘車道的說明（R-09、DEC-9）：「僅剩」「僅餘」「僅開放」緊接車道詞，整段照原文取出；
 * 以「及、和與」列舉的車道詞一起取（「僅開放內側及中間車道」），後面的才不會被當成受影響的車道。 */
const REMAINING_RE = new RegExp(`僅(?:剩|餘|開放)(?:${LANE})(?:[及、和與](?:${LANE}))*`, 'g')

/** 行車指示（DEC-10）：「請靠」緊接的車道詞、「勿」緊接或只隔一個動詞的車道詞，不取。
 * 動詞列舉而不寫「任意幾個字」：去除空白後「勿超速 內側車道封閉」的「內側車道」才不會被當成指示去掉。 */
const INSTRUCTION_RE = new RegExp(`請靠(?:${LANE})|勿(?:行駛|駛入|進入|佔用|占用|佔|占|使用|停放|停留)?(?:${LANE})`, 'g')

/** 照原文的字輸出（R-06）：已去除空白，數字（含全形）前後各留一個空白。 */
function spaced(word: string): string {
  return word.replace(new RegExp(`${D}+`, 'g'), ' $& ').trim()
}

/** 一面看板的前處理：去掉開放路肩、去除空白，取出剩餘車道的說明，再去掉行車指示；含「匝道」的看板整面不取（DEC-7）。 */
function scanBoard(text: string): { lanes: string[]; remaining: string[] } {
  if (text.includes('匝道')) return { lanes: [], remaining: [] } // 匝道上的車道不是主線的車道位置（DEC-7）
  const remaining: string[] = []
  const rest = compact(text.replace(OPEN_SHOULDER_RE, ' '))
    .replace(REMAINING_RE, (m) => {
      remaining.push(spaced(m))
      return '／'
    })
    .replace(INSTRUCTION_RE, '／')
  return { lanes: [...rest.matchAll(LANE_RE)].map((m) => spaced(m[0])), remaining }
}

/** 依看板順序合併、去除重複，多個以「及」相連；以數字開頭的詞前同樣留一個空白。 */
function joinUnique(texts: readonly string[], pick: (b: ReturnType<typeof scanBoard>) => string[]): string {
  const words: string[] = []
  for (const t of texts) for (const w of pick(scanBoard(t))) if (!words.includes(w)) words.push(w)
  return words.join('及').replace(new RegExp(`及(?=${D})`, 'g'), '及 ')
}

/**
 * 一件事件的車道詞（R-06）：依看板順序、同一面看板內依出現順序，照原文的字去除重複，多個以「及」相連；
 * 沒有車道詞時為空字串。開放通行的路肩、含「匝道」的看板、剩餘車道的說明與行車指示裡的車道詞不取。
 */
export function laneWords(texts: readonly string[]): string {
  return joinUnique(texts, (b) => b.lanes)
}

/**
 * 一件事件的剩餘車道說明（R-09、DEC-9）：「僅剩 1 車道」「僅開放內側車道」，照原文的字（數字前後留空白）；
 * 多段不同的說明去除重複，以「及」相連；沒有時為空字串。
 */
export function remainingLanes(texts: readonly string[]): string {
  return joinUnique(texts, (b) => b.remaining)
}
