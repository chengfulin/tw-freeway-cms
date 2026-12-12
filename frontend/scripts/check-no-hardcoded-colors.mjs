#!/usr/bin/env node
/**
 * 無寫死色碼檢查（T009；權威劃分第 4 條、source-package §5）。
 * 掃 src/**\/*.vue 與 src/**\/*.css，除 src/styles/tokens.css 外出現
 * `#[0-9a-fA-F]{3,8}`、`rgb(`、`hsl(`（含 rgba／hsla）即失敗（exit 1）。
 * 用法：node scripts/check-no-hardcoded-colors.mjs [根目錄，預設為本檔上一層]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
const srcDir = join(root, 'src')
const ALLOW = new Set([join('src', 'styles', 'tokens.css')])
const PATTERNS = [
  { name: 'hex', re: /#[0-9a-fA-F]{3,8}\b/g },
  { name: 'rgb(', re: /\brgba?\(/g },
  { name: 'hsl(', re: /\bhsla?\(/g },
]

function walk(dir) {
  let out = []
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const name of entries) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) out = out.concat(walk(p))
    else if (/\.(vue|css)$/.test(name)) out.push(p)
  }
  return out
}

const violations = []
for (const file of walk(srcDir)) {
  const rel = relative(root, file)
  if (ALLOW.has(rel)) continue
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  lines.forEach((line, i) => {
    for (const { name, re } of PATTERNS) {
      re.lastIndex = 0
      let m
      while ((m = re.exec(line))) {
        violations.push(`${rel.split(sep).join('/')}:${i + 1}:${m.index + 1}  [${name}] ${m[0]}`)
      }
    }
  })
}

if (violations.length) {
  console.error(`寫死色碼檢查失敗（${violations.length} 處）：元件樣式只能用 src/styles/tokens.css 的 token。`)
  for (const v of violations) console.error('  ' + v)
  process.exit(1)
}
console.log('寫死色碼檢查通過：src 內 .vue／.css（tokens.css 除外）無 hex／rgb(／hsl(。')
