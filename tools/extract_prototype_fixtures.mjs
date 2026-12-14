#!/usr/bin/env node
/**
 * Prototype 假資料 → fixtures/prototype-<version>/*.json（001 T006、research R-11；003 T002、research R-9）。
 *
 * 一次性腳本：以 Playwright（chromium headless）開本機 Prototype，讀內嵌常數
 * HW、EV、BOARDS、SCN、PRESET，輸出 JSON；之後以 JSON 為準，不再讀 Prototype。
 * 開頭驗證 Prototype sha256，不符即中止（來源版本鎖定）。
 *
 * 用法（repo 根）：node tools/extract_prototype_fixtures.mjs [--version v3|v7]
 *   --version 預設 v3（維持 0.2.0 可重現）；各版本對應來源路徑、預期 sha256 與情境鍵見 VERSIONS。
 * 依賴：frontend/node_modules 的 @playwright/test 與 chromium（cd frontend && npx playwright install chromium）。
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VERSIONS = {
  v3: {
    prototype: '.specify/context/freeway-cms-web/v3/prototype/index.html',
    sha256: '9b326ccd26e3807fd20870dbfd0cf67afd9bf020f59a32cd6e1c3f3fefa9e46e',
    scenarioKeys: ['A', 'B', 'D', 'H', 'I'],
  },
  v7: {
    prototype: '.specify/context/freeway-cms-web/v7/prototype/index.html',
    sha256: '9d298e634790d9a13f464077adda55d1078c2cecd14b46631897a5aa69e7f401',
    scenarioKeys: ['A', 'B', 'D', 'H', 'I', 'J', 'K'],
  },
}

function parseVersion(argv) {
  let version = 'v3'
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--version') version = argv[++i]
    else if (a.startsWith('--version=')) version = a.slice('--version='.length)
    else {
      console.error(`未知參數：${a}\n用法：node tools/extract_prototype_fixtures.mjs [--version v3|v7]`)
      process.exit(2)
    }
  }
  if (!Object.hasOwn(VERSIONS, version)) {
    console.error(`不支援的版本：${version}（可用：${Object.keys(VERSIONS).join('、')}）`)
    process.exit(2)
  }
  return version
}

const VERSION = parseVersion(process.argv.slice(2))
const PROTOTYPE_REL = VERSIONS[VERSION].prototype
const PROTOTYPE = join(REPO, PROTOTYPE_REL)
const EXPECTED_SHA256 = VERSIONS[VERSION].sha256
const OUT_REL = `fixtures/prototype-${VERSION}`
const OUT_DIR = join(REPO, OUT_REL)
const SCENARIO_KEYS = VERSIONS[VERSION].scenarioKeys

// 1. 版本鎖定
const actual = createHash('sha256').update(readFileSync(PROTOTYPE)).digest('hex')
if (actual !== EXPECTED_SHA256) {
  console.error(`Prototype sha256 不符，中止。\n  檔案：${PROTOTYPE_REL}\n  期望：${EXPECTED_SHA256}\n  實際：${actual}`)
  process.exit(1)
}

// 2. 以 Playwright 開 Prototype、讀常數（Playwright 安裝於 frontend/）
const require = createRequire(join(REPO, 'frontend', 'package.json'))
const { chromium } = require('@playwright/test')

// Prototype 的常數宣告在 IIFE 內（非全域）：以 route.fulfill 提供原檔內容，並在 IIFE 結尾前
// 注入一行把常數掛到 window.__PROTO_CONST__，只讀不改其餘程式。外部請求（字型）一律中止。
const html = readFileSync(PROTOTYPE, 'utf8')
const IIFE_END = '})();\n</script>'
const at = html.lastIndexOf(IIFE_END)
if (at < 0) throw new Error('找不到 Prototype 主程式 IIFE 結尾，無法注入讀取鉤子')
const hook = 'window.__PROTO_CONST__=JSON.parse(JSON.stringify({HW:HW,EV:EV,BOARDS:BOARDS,SCN:SCN,PRESET:PRESET}));\n'
const patched = html.slice(0, at) + hook + html.slice(at)
const ORIGIN = 'http://prototype.local'

const browser = await chromium.launch()
let raw
try {
  const page = await browser.newPage()
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url === `${ORIGIN}/index.html`) {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: patched })
    }
    return route.abort()
  })
  await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'load' })
  raw = await page.evaluate(() => window.__PROTO_CONST__)
  if (!raw || !raw.HW || !raw.EV) throw new Error('未讀到 Prototype 常數')
} finally {
  await browser.close()
}

// 3. 依情境分組的非事件看板：SCN.*.passed 中「看板（國道／方向／高架／里程）＋原文」不屬於
//    EV[].src／BOARDS 者。只比原文會誤剔同一事件的第二面來源看板（如情境 D 的
//    高架南向 32.0K 與 E5 來源 高架南向 28.0K 原文相同、看板不同）。
//    lbl（如「高架南向」）原樣保留，下游據以帶高架旗標。
const RE_LABEL = /^(高架)?([南北東西]向)\s*([\d.]+)K$/
const boardKey = (hw, dir, elevated, m, t) => `${hw}|${dir}|${elevated ? 1 : 0}|${Number(m).toFixed(1)}|${t}`
const known = new Set([
  ...raw.EV.flatMap((e) =>
    e.src.map(([label, text]) => {
      const mt = RE_LABEL.exec(label)
      if (!mt) throw new Error(`無法解析 EV ${e.id} 看板位置：${label}`)
      return boardKey(e.hw, mt[2], !!mt[1], mt[3], text)
    }),
  ),
  ...raw.BOARDS.map((b) => boardKey(b.hw, b.dir, false, b.m, b.t)),
])
const scenarioBoards = {}
for (const key of SCENARIO_KEYS) {
  const scn = raw.SCN[key]
  if (!scn) throw new Error(`SCN 缺情境 ${key}`)
  scenarioBoards[key] = scn.passed
    .filter((p) => !known.has(boardKey(scn.hw, scn.dir, (p.lbl ?? '').startsWith('高架'), p.m, p.t)))
    .map((p) => ({ hw: scn.hw, dir: scn.dir, m: p.m, t: p.t, ...(p.lbl ? { lbl: p.lbl } : {}) }))
}

// 4. 輸出（每檔頭欄位 _source 記來源路徑與 sha256；資料在 data）
const source = (constant) => ({
  prototype: PROTOTYPE_REL,
  sha256: EXPECTED_SHA256,
  constant,
  generator: 'tools/extract_prototype_fixtures.mjs',
})
const outputs = {
  'hw.json': { _source: source('HW'), data: raw.HW },
  'events.json': { _source: source('EV'), data: raw.EV },
  'boards.json': { _source: source('BOARDS'), data: raw.BOARDS },
  'scenarios.json': { _source: source('SCN'), data: raw.SCN },
  'presets.json': { _source: source('PRESET'), data: raw.PRESET },
  'scenario_boards.json': {
    _source: { ...source('SCN.*.passed − EV[].src − BOARDS（以看板＋原文比對）'), note: '依情境分組的非事件看板（research R-11）' },
    data: scenarioBoards,
  },
}
mkdirSync(OUT_DIR, { recursive: true })
for (const [name, body] of Object.entries(outputs)) {
  writeFileSync(join(OUT_DIR, name), JSON.stringify(body, null, 2) + '\n')
  console.log(`寫入 ${OUT_REL}/${name}`)
}
