#!/usr/bin/env node
/**
 * T116／FR-007 前端無憑證：先以 production 模式建置 `frontend/dist/`，再掃描全部產物，
 * 不得含 TDX 主機、OAuth 欄位名、TDX_ 環境變數名、Bearer；若目前環境有設 TDX_CLIENT_ID／TDX_CLIENT_SECRET，
 * 也不得含其值。接在 `npm run lint` 之後執行。
 * 參數：`--no-build` 只掃描既有 dist（不重新建置）；`--dir <path>` 改掃其他目錄。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const dirIdx = args.indexOf('--dir')
const target = dirIdx >= 0 && args[dirIdx + 1] ? resolve(root, args[dirIdx + 1]) : join(root, 'dist')
const build = !args.includes('--no-build') && dirIdx < 0

export const FORBIDDEN = ['tdx.transportdata.tw', 'client_secret', 'client_id', 'TDX_', 'Bearer']

function secretValues() {
  return ['TDX_CLIENT_ID', 'TDX_CLIENT_SECRET']
    .map((k) => process.env[k])
    .filter((v) => typeof v === 'string' && v.trim().length >= 4)
}

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else out.push(p)
  }
  return out
}

if (build) {
  // 不把 TDX_* 帶進建置環境（vite 只會讀 VITE_ 前綴，雙重保險）
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TDX_')))
  execFileSync('npx', ['vite', 'build', '--mode', 'production', '--outDir', 'dist', '--logLevel', 'warn'], {
    cwd: root,
    env,
    stdio: 'inherit',
  })
}

if (!existsSync(target)) {
  console.error(`check-dist-secrets: ${relative(root, target)} 不存在（先執行 npm run build）`)
  process.exit(1)
}

const needles = [...FORBIDDEN.map((s) => ({ label: s, value: s })), ...secretValues().map((v, i) => ({ label: `環境變數值 #${String(i + 1)}`, value: v }))]
const hits = []
const files = walk(target)
for (const file of files) {
  const text = readFileSync(file).toString('latin1') + '\n' + readFileSync(file, 'utf8')
  for (const n of needles) if (text.includes(n.value)) hits.push(`${relative(root, file)}: ${n.label}`)
}

if (hits.length) {
  console.error('check-dist-secrets: 前端產物含憑證相關字串（FR-007）：')
  for (const h of [...new Set(hits)]) console.error(`  ${h}`)
  process.exit(1)
}
console.log(`check-dist-secrets: ${String(files.length)} files in ${relative(root, target)}/ clean`)
