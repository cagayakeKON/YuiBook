/**
 * pnpm check：格式、引用规则、类型、翻译和 testid 有没有漏。
 * 前三样交给 Biome 和 TypeScript，后两样在这个文件里查。
 */
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = join(root, 'apps/web/src')
const locales = join(root, 'packages/locales')

const files = readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !f.name.endsWith('.test.ts') && !f.parentPath.includes('testing'))
  .map((f) => join(f.parentPath, f.name))
/** 去掉注释，免得把说明里的字也算进去 */
const code = new Map(files.map((f) => [relative(root, f).replaceAll('\\', '/'), readFileSync(f, 'utf8').replace(/(?<!\w)\/\*[\s\S]*?\*\/|(?<![:'"`])\/\/.*$/gm, '')]))

/** 每种界面语言都要有同样的文字，占位符也要一样 */
function checkLocales() {
  const problems = []
  const flat = (o, path = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, `${path}${k}.`) : [[path + k, v]]))
  const read = (lang) =>
    Object.fromEntries(
      readdirSync(join(locales, lang))
        .filter((f) => f.endsWith('.json'))
        .map((f) => [f.slice(0, -5), flat(JSON.parse(readFileSync(join(locales, lang, f), 'utf8')))]),
    )
  // 英语分单数和复数，中文不分，所以去掉结尾再比
  const plural = (key) => key.replace(/_(zero|one|two|few|many|other)$/, '')
  const holes = (text) => [...new Set([...text.matchAll(/\{\{\s*(\w+)[^}]*\}\}/g)].map((m) => m[1]))].sort().join()
  const base = read('zh-Hans')
  const langs = readdirSync(locales, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'node_modules' && d.name !== 'zh-Hans')
    .map((d) => d.name)
  for (const lang of langs) {
    const other = read(lang)
    for (const ns of new Set([...Object.keys(base), ...Object.keys(other)])) {
      const mine = new Map((other[ns] ?? []).map(([k, v]) => [k, v]))
      const wanted = new Map(base[ns] ?? [])
      const have = new Set([...mine.keys()].map(plural))
      for (const [k, v] of wanted) {
        if (!have.has(plural(k))) problems.push(`${lang}/${ns}.json 少了 ${k}`)
        // 单数可以不写数字，看复数那一条
        const twin = mine.get(k) ?? mine.get(`${plural(k)}_other`)
        if (twin !== undefined && holes(twin) !== holes(v)) problems.push(`${lang}/${ns}.json 的 ${k} 占位符和中文不一样`)
      }
      for (const k of have) if (![...wanted.keys()].some((w) => plural(w) === k)) problems.push(`${lang}/${ns}.json 多了 ${k}`)
      for (const [k, v] of mine) if (/[\u4e00-\u9fff]/.test(v)) problems.push(`${lang}/${ns}.json 的 ${k} 还是中文：${v}`)
    }
  }
  // 代码里没有用到的文字
  const literals = new Set()
  const patterns = []
  for (const text of code.values()) {
    for (const m of text.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) literals.add((m[1] ?? m[2]).replace(/^\w+:/, ''))
    for (const m of text.matchAll(/`([^`]*\$\{[^`]*)`/g)) {
      const body = m[1].replace(/^\w+:/, '')
      const parts = body.split(/\$\{[^}]*\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      if (parts.join('').replace(/\\/g, '').length > 2) patterns.push(new RegExp(`^${parts.join('.+')}$`))
    }
  }
  for (const [ns, list] of Object.entries(base)) {
    if (ns === 'pos') continue // 词性由代码拼出来，见 i18n/pos.ts
    for (const [k] of list) {
      const key = plural(k)
      if (!literals.has(key) && !patterns.some((p) => p.test(key))) problems.push(`zh-Hans/${ns}.json 的 ${k} 没有地方用到`)
    }
  }
  return problems
}

/** 界面文字只能写在 packages/locales 里 */
function checkHardCoded() {
  const problems = []
  for (const [file, text] of code) {
    if (!/src\/(app|features|ui|dialogs|navigation)/.test(file)) continue
    text.split('\n').forEach((line, n) => {
      if (/[\u4e00-\u9fff]/.test(line)) problems.push(`${file}:${n + 1} 有写死的文字：${line.trim().slice(0, 80)}`)
    })
  }
  return problems
}

/** testid 不重名、没有列了却没用的、没有绕过名单直接写的 */
async function checkTestIds() {
  const problems = []
  const { ids } = await import(new URL('../apps/web/src/testids.ts', import.meta.url))
  const all = [...code].filter(([f]) => !f.endsWith('testids.ts'))
  const seen = new Map()
  for (const [area, list] of Object.entries(ids)) {
    for (const [name, value] of Object.entries(list)) {
      const path = `ids.${area}.${name}`
      if (seen.has(value)) problems.push(`testid 重名：${value}（${seen.get(value)} 和 ${path}）`)
      seen.set(value, path)
      if (!/^[a-z]+(-[a-z]+)+$/.test(value)) problems.push(`testid 起名不对：${value}`)
      if (!all.some(([, text]) => new RegExp(`\\bids\\.${area}\\.${name}\\b`).test(text))) problems.push(`testid 没有地方用到：${path}`)
    }
  }
  for (const [file, text] of all) {
    for (const m of text.matchAll(/(?:data-testid|testId)=(?:"[^"]*"|\{[`'][^`']*[`']\})/g)) problems.push(`${file} 绕过名单写了 ${m[0]}`)
    if (/\[data-testid/.test(text)) problems.push(`${file} 用 testid 写了样式或逻辑`)
  }
  return problems
}

const command = (name, args) =>
  new Promise((done) => {
    const p = spawn(`pnpm exec ${args.join(' ')}`, { cwd: root, shell: true })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('close', (status) => done({ name, problems: status ? [out.trim()] : [] }))
  })
const own = async (name, f) => ({ name, problems: await f() })

const started = Date.now()
const results = await Promise.all([
  command('格式和引用规则', ['biome', 'check', '--error-on-warnings', '.']),
  command('应用的类型', ['tsc', '-p', 'apps/web']),
  command('服务器的类型', ['tsc', '-p', 'apps/server']),
  command('测试和共用代码的类型', ['tsc', '-p', '.']),
  own('翻译', checkLocales),
  own('写死的文字', checkHardCoded),
  own('testid', checkTestIds),
])
for (const { name, problems } of results) {
  console.log(`${problems.length ? '✗' : '✓'} ${name}`)
  for (const p of problems) console.log(`  ${p.replaceAll('\n', '\n  ')}`)
}
console.log(`用了 ${((Date.now() - started) / 1000).toFixed(1)} 秒`)
process.exit(results.some((r) => r.problems.length) ? 1 : 0)
