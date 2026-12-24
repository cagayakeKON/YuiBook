/**
 * pnpm words <UniDic 的 lex_3_1.csv> <Kanjium 的 accents.txt>
 * 把两份重音数据做成一张小表 apps/web/public/words/ja.bin，放进仓库。只在换数据时才跑。
 *
 * 从哪里取、许可是什么，写在旁边的 NOTICE.txt 里。
 * 表的格式见 packages/languages/src/facts/table.ts。
 */
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { testDictionary } from '../packages/languages/src/analyze/testing.ts'

const [unidic, kanjium] = process.argv.slice(2)
if (!unidic || !kanjium) {
  console.error('用法：pnpm words "<UniDic 的 lex_3_1.csv>" "<Kanjium 的 accents.txt>"')
  process.exit(1)
}
/** 同形同音、重音不同的几个词，成本差这么多才算其中一个明显更常用。差得少就分不清，不写重音 */
const CLEAR = 4000
/** 成本差得多，但另一个词在小说里也很常见，分不清 */
const UNCLEAR = new Set(['ふる', 'はし', 'あめ', 'かう', 'さく', 'まく', 'はる', 'おく', 'よる', 'きる'])

const hiragana = (text) => text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const fields = (line) => {
  if (!line.includes('"')) return line.split(',')
  const out = []
  for (const m of line.matchAll(/(?:"((?:[^"]|"")*)"|([^,]*))(?:,|$)/g)) {
    out.push(m[1] === undefined ? m[2] : m[1].replaceAll('""', '"'))
    if (m.index + m[0].length >= line.length) break
  }
  return out
}
const ipadic = testDictionary()
/** UniDic 把 涙、心 也算成能接 する。两本词典都说能接的才算 */
const takesSuru = (word) => {
  const [first, ...more] = ipadic.cut(word)
  return !more.length && first?.details[1] === 'サ変接続'
}
function kind([pos, , sub], type, written) {
  if (pos === '動詞') return /^五段/.test(type) ? 'g' : /^[上下]一段/.test(type) ? 'i' : /^サ行変格/.test(type) ? 's' : /^カ行変格/.test(type) ? 'k' : ''
  if (pos === '名詞') return sub.startsWith('サ変') && takesSuru(written) ? 'z' : 'n'
  return { 形容詞: 'a', 形状詞: 'j', 代名詞: 'p', 副詞: 'd', 接続詞: 'c', 連体詞: 'r', 感動詞: 't' }[pos] ?? ''
}

/** 写法和读音 → 种类 → 几个词 */
const words = new Map()
for await (const line of createInterface({ input: createReadStream(unidic, 'utf8') })) {
  const f = fields(line)
  const [pos, type, form, written, reading, accent] = [f.slice(4, 7), f[8], f[9], f[14], hiragana(f[25] ?? ''), f[28]]
  if (pos[1] === '固有名詞' || (form !== '*' && !form.startsWith('終止形-一般')) || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(written)) continue
  const letter = kind(pos, type, written)
  if (!letter) continue
  const key = `${written}\t${hiragana(written) === reading ? '' : reading}`
  const kinds = words.get(key) ?? words.set(key, new Map()).get(key)
  const list = kinds.get(letter) ?? kinds.set(letter, []).get(letter)
  list.push({ cost: Number(f[3]), accent: accent === '*' ? '' : accent })
}
const first = (accent) => accent.split(',')[0]
const kana = (text) => /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(text)
/** 这几种放在一起挑：ねる 是 寝る 还是 練る，分不清时连是哪一类动词也不写 */
const GROUPS = ['gisk', 'nz', 'a', 'j', 'p', 'd', 'c', 'r', 't']
function settle(kinds, group, written) {
  const all = [...kinds].flatMap(([letter, list]) => (group.includes(letter) ? list.map((w) => ({ ...w, letter })) : [])).sort((a, b) => a.cost - b.cost)
  const known = all.filter((w) => w.accent)
  const best = known[0] ?? all[0]
  if (!best) return null
  const clear = (differs) => {
    const rival = all.find(differs)
    return !rival || (rival.cost - best.cost >= CLEAR && !(kana(written) && UNCLEAR.has(hiragana(written))))
  }
  const letter = clear((w) => w.letter !== best.letter) ? best.letter : group === 'nz' ? 'n' : ''
  const accent = clear((w) => w.accent && first(w.accent) !== first(best.accent)) ? best.accent : ''
  return { cost: best.cost, letter, accent }
}
const table = new Map()
for (const [key, kinds] of words) {
  const [written] = key.split('\t')
  const list = GROUPS.map((group) => settle(kinds, group, written)).filter((w) => w?.letter)
  // 看原形就知道是哪一类的动词，没有重音就不用写
  const useful = list.filter((w) => w.accent || w.letter === 'z' || (/^[gi]$/.test(w.letter) && written.endsWith('る'))).sort((a, b) => a.cost - b.cost)
  if (useful.length) table.set(key, useful.map((w) => w.letter + w.accent).join(' '))
}
const own = table.size
/** Kanjium 没有写词性，x 是哪种词性都能用。有的写着 (副)0,(名)3 */
const KINDS = { 名: 'n', 代: 'p', 副: 'd', 形動: 'j', 感: 't', 接: 'c', 動: 'g', 形: 'a' }
for (const line of readFileSync(kanjium, 'utf8').split(/\r?\n/)) {
  const [written, reading = '', accent = ''] = line.split('\t')
  if (!written) continue
  const said = hiragana(reading)
  const key = `${written}\t${hiragana(written) === said ? '' : said}`
  if (words.has(key) && /[0-9]/.test(table.get(key) ?? '')) continue
  if (words.has(key) && [...words.get(key).values()].flat().some((w) => w.accent)) continue
  const parts = accent.includes('(') ? [...accent.matchAll(/\(([^)]+)\)([\d,]+)/g)].flatMap(([, names, n]) => names.split(/[;；]/).map((name) => (KINDS[name] ?? 'x') + n.replace(/,$/, ''))) : /^\d+(?:,\d+)*$/.test(accent) ? [`x${accent}`] : []
  if (parts.length) table.set(key, [table.get(key), ...parts].filter(Boolean).join(' '))
}
/** 何時も、其れから 这些字，书里多半写成假名。读法只有一种重音的，假名的写法也收 */
const alike = new Map()
for (const [key, value] of table) {
  const [written, said] = key.split('\t')
  if (!said || !/[何其此彼是斯然矢流直儘餘余沢只唯勿若抑又亦迄程丈筈尚猶更]/.test(written)) continue
  alike.set(said, [...(alike.get(said) ?? []), value])
}
for (const [said, values] of alike) {
  const key = `${said}\t`
  if (words.has(key) || table.has(key) || new Set(values.flatMap((v) => v.match(/\d+/g)?.slice(0, 1) ?? [])).size !== 1) continue
  table.set(key, values[0])
}
const lines = [...table].map(([k, v]) => `${k}\t${v}`).sort((a, b) => (a < b ? -1 : 1))
const target = fileURLToPath(new URL('../apps/web/public/words/ja.bin', import.meta.url))
mkdirSync(fileURLToPath(new URL('.', new URL('../apps/web/public/words/ja.bin', import.meta.url))), { recursive: true })
const plain = `\n${lines.join('\n')}\n`
const packed = gzipSync(plain, { level: 9 })
writeFileSync(target, packed)
console.log(`${lines.length} 行（UniDic ${own}，Kanjium 补了 ${lines.length - own}），${(plain.length / 1e6).toFixed(1)} 百万字，压缩后 ${(packed.length / 1e6).toFixed(2)} MB`)
