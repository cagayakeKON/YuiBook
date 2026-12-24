/**
 * pnpm words:en <CMUdict 的 cmudict.dict>
 * 把英语的发音词典做成一张小表 apps/web/public/words/en.bin，放进仓库。只在换数据时才跑。
 *
 * 音标写美国音，写法照学习词典：car /kɑːr/、go /ɡoʊ/。单音节的词不标重音。
 * 从哪里取、许可是什么，写在旁边的 NOTICE.txt 里。表的格式见 packages/languages/src/facts/table.ts。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const [source] = process.argv.slice(2)
if (!source) {
  console.error('用法：pnpm words:en "<CMUdict 的 cmudict.dict>"')
  process.exit(1)
}

const VOWELS = { AA: 'ɑː', AE: 'æ', AH: 'ʌ', AO: 'ɔː', AW: 'aʊ', AY: 'aɪ', EH: 'e', ER: 'ɜːr', EY: 'eɪ', IH: 'ɪ', IY: 'iː', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'uː' }
/** 不重读时写法不同的 */
const WEAK = { AH: 'ə', ER: 'ər', IY: 'i', UW: 'u' }
const CONSONANTS = { B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'r', S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ' }
/** 能放在音节开头的辅音。重音符号写在音节前面，所以要知道音节从哪里开始 */
const ONSETS = new Set([
  'P R',
  'P L',
  'P Y',
  'B R',
  'B L',
  'B Y',
  'T R',
  'T W',
  'D R',
  'D W',
  'K R',
  'K L',
  'K W',
  'K Y',
  'G R',
  'G L',
  'G W',
  'F R',
  'F L',
  'F Y',
  'V Y',
  'M Y',
  'HH Y',
  'HH W',
  'TH R',
  'TH W',
  'SH R',
  'S P',
  'S T',
  'S K',
  'S M',
  'S N',
  'S L',
  'S W',
  'S F',
  'S P R',
  'S P L',
  'S P Y',
  'S T R',
  'S K R',
  'S K W',
  'S K Y',
])
const isVowel = (p) => /\d$/.test(p)
/** 照学习词典改写几处：around 是 əˈraʊnd，present 是 prɪˈzent，hear 是 hɪr */
function tidy(phones) {
  const main = phones.findIndex((p) => p.endsWith('1'))
  return phones.flatMap((p, i) => {
    const next = phones[i + 1]
    if (p === 'ER0' && next && isVowel(next)) return ['AH0', 'R']
    if (p === 'IY0' && i < main && next && !isVowel(next)) return ['IH0']
    if (/^IY[12]$/.test(p) && next === 'R' && !(phones[i + 2] && isVowel(phones[i + 2]))) return [`IH${p.at(-1)}`]
    return [p]
  })
}
function ipa(raw) {
  const phones = tidy(raw)
  const onsets = new Map()
  phones.forEach((p, i) => {
    if (!isVowel(p)) return
    let from = i
    while (from > 0 && !isVowel(phones[from - 1]) && phones[from - 1] !== 'NG' && (from === i || ONSETS.has(phones.slice(from - 1, i).join(' ')))) from--
    // 整个词的开头不用再分
    if (!phones.slice(0, from).some(isVowel)) from = 0
    onsets.set(from, p.at(-1))
  })
  const main = phones.findIndex((p) => p.endsWith('1'))
  const many = phones.filter(isVowel).length > 1
  /** 中间至少隔一个音节，才标次重音：inspect 不标，information 标 */
  const apart = (i) => phones.slice(i, main).filter(isVowel).length > 1
  return phones
    .map((p, i) => {
      const stress = onsets.get(i)
      // 主重音后面的次重音，学习词典不标
      const mark = !many ? '' : stress === '1' ? 'ˈ' : stress === '2' && i < main && apart(i) ? 'ˌ' : ''
      if (!isVowel(p)) return mark + CONSONANTS[p]
      const name = p.slice(0, -1)
      return mark + ((p.endsWith('0') && WEAK[name]) || VOWELS[name])
    })
    .join('')
}

/** 写法一样、意思和念法都不同的词。v 动词，n 名词，a 形容词和副词。说不准的不写那一种 */
const BY_HAND = {
  read: { '': 'R IY1 D' },
  lead: { v: 'L IY1 D' },
  live: { v: 'L IH1 V', a: 'L AY1 V' },
  use: { v: 'Y UW1 Z', n: 'Y UW1 S' },
  close: { 'v n': 'K L OW1 Z', a: 'K L OW1 S' },
  house: { v: 'HH AW1 Z', n: 'HH AW1 S' },
  excuse: { v: 'IH0 K S K Y UW1 Z', n: 'IH0 K S K Y UW1 S' },
  abuse: { v: 'AH0 B Y UW1 Z', n: 'AH0 B Y UW1 S' },
  misuse: { v: 'M IH0 S Y UW1 Z', n: 'M IH0 S Y UW1 S' },
  refuse: { v: 'R IH0 F Y UW1 Z', n: 'R EH1 F Y UW2 S' },
  wind: { v: 'W AY1 N D', n: 'W IH1 N D' },
  tear: { v: 'T EH1 R', n: 'T IH1 R' },
  bow: { v: 'B AW1' },
  row: { '': 'R OW1' },
  sow: { v: 'S OW1' },
  wound: { '': 'W UW1 N D' },
  dove: { n: 'D AH1 V' },
  bass: {},
  minute: { n: 'M IH1 N IH0 T', a: 'M AY0 N UW1 T' },
  content: { n: 'K AA1 N T EH0 N T', 'v a': 'K AH0 N T EH1 N T' },
  invalid: { n: 'IH1 N V AH0 L IH0 D', a: 'IH0 N V AE1 L IH0 D' },
  resume: { v: 'R IH0 Z UW1 M', n: 'R EH1 Z AH0 M EY2' },
  mouth: { v: 'M AW1 DH', n: 'M AW1 TH' },
  polish: { '': 'P AA1 L IH0 SH' },
  a: { '': 'AH0' },
  the: { '': 'DH AH0' },
}

/** 重音在前是名词，在后是动词。别的词两种重音只是习惯不同，用词典里的第一种 */
const PAIRS = new Set(
  'abstract addict affix ally annex combat combine commune compound compress conduct confine conflict conscript console construct contest contract contrast converse convert convict decrease defect desert dictate digest discharge discount entrance escort excerpt excise exploit export extract ferment impact implant import impress imprint incense incline increase insert insult object perfect permit pervert present produce progress project protest rebel recall recap record refill refund regress reject reset retake rewrite segment subject suspect torment transfer transform transplant transport traverse update upgrade'.split(
    ' ',
  ),
)
/** 这几个形容词的重音跟着动词 */
const LATE = { upset: 'n', compact: 'n' }

/** 写法 → 几种念法 */
const said = new Map()
for (const line of readFileSync(source, 'utf8').split(/\r?\n/)) {
  const [name = '', ...phones] = line
    .replace(/\s+#.*$/, '')
    .trim()
    .split(/\s+/)
  const word = name.replace(/\(\d+\)$/, '')
  if (!/^[a-z']*[a-z][a-z'-]*$/.test(word) || !phones.length || phones.some((p) => !(isVowel(p) ? VOWELS[p.slice(0, -1)] : CONSONANTS[p]))) continue
  // 所有格的原形不带 's；white 写成 /waɪt/
  if (/'s$/.test(word) && !/^(?:it|that|what|let|he|she|there|here|who|where)'s$/.test(word)) continue
  const plain = phones.filter((p, i) => !(p === 'HH' && phones[i + 1] === 'W'))
  said.set(word, [...(said.get(word) ?? []), plain])
}
const syllables = (phones) => phones.filter(isVowel)
const mainAt = (phones) => syllables(phones).findIndex((v) => v.endsWith('1'))
/** 只差在不重读的 ə 和 ɪ：rabbit 两种都收了，照学习词典写 ɪ */
const reduced = (phones) => phones.join(' ').replaceAll('IH0', 'AH0')
const best = (list) => {
  const [first] = list
  return list.filter((p) => reduced(p) === reduced(first)).sort((a, b) => b.filter((p) => p === 'IH0').length - a.filter((p) => p === 'IH0').length)[0] ?? first
}
const lines = []
const pairs = []
for (const [word, list] of said) {
  const rows = (kinds) => {
    for (const [kind, phones] of Object.entries(kinds)) lines.push(`${word}\t${ipa(phones)}\t${kind}`)
  }
  if (Object.hasOwn(BY_HAND, word)) {
    rows(Object.fromEntries(Object.entries(BY_HAND[word]).map(([k, p]) => [k, p.split(' ')])))
    continue
  }
  // separate：动词念 eɪt，别的念 ət
  const verbs = list.filter((p) => /EY2 T$/.test(p.join(' ')))
  const others = list.filter((p) => /[AI]H0 T$/.test(p.join(' ')))
  // record：名词、形容词重音在前，动词在后
  const early = list.filter((p) => mainAt(p) === 0)
  const late = list.filter((p) => mainAt(p) > 0)
  if (/ate$/.test(word) && verbs.length && others.length) rows({ v: best(verbs), 'n a': best(others) })
  else if ((PAIRS.has(word) || LATE[word]) && early.length && late.length) {
    rows(LATE[word] ? { 'v a': best(late), n: best(early) } : { v: best(late), 'n a': best(early) })
    pairs.push(word)
  } else rows({ '': best(list) })
}
lines.sort((a, b) => (a < b ? -1 : 1))
const plain = `\n${lines.join('\n')}\n`
const packed = gzipSync(plain, { level: 9 })
writeFileSync(fileURLToPath(new URL('../apps/web/public/words/en.bin', import.meta.url)), packed)
console.log(`${lines.length} 行，${(plain.length / 1e6).toFixed(1)} 百万字，压缩后 ${(packed.length / 1e6).toFixed(2)} MB；重音分名词动词的 ${pairs.length} 个`)
const alone = [...PAIRS].filter((w) => !pairs.includes(w))
// 词典只收了一种念法的，名词和动词写成一样
if (alone.length) console.log(`只有一种念法：${alone.join(' ')}`)
