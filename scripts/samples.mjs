// 原型提供正文、中文解释和查询示例。英日两种解释在 scripts/samples/。
// 只在示例书变了以后跑一次：node scripts/samples.mjs
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { explainVersion, tokenHashOf } from '../packages/shared/src/ids.ts'
import { grammar } from './samples/grammar.mjs'
import { lookup } from './samples/lookup.mjs'
import { sentences } from './samples/sentences.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const proto = join(root, 'prototype')
const out = join(root, 'apps/web/src/data/content/samples')
const audioRoot = join(root, 'apps/web/public/samples')
const CHAPTER = 'c001'
const EXPLAIN = 'zh-Hans'
const translations = ['en', 'ja']

const html = readFileSync(join(proto, 'material3.html'), 'utf8').replaceAll('\r\n', '\n')
const script = html.slice(html.indexOf('<script>\n{') + '<script>\n{'.length)
const { books, G } = new Function(`${script.slice(0, script.indexOf('let cur=books[0];'))};return {books,G}`)()
const core = readFileSync(join(proto, 'src/core.js'), 'utf8')
const Pz = (s) =>
  s.split(';').map((x) => {
    const [t, r, m, p, b] = x.split('|')
    return { t, r: r || '', m: m || '', p: p || '', b: b || t }
  })
const examples = new Function('Pz', `${core.slice(core.indexOf('const EX=['), core.indexOf('/* 示例图片'))};return EX`)(Pz)

// 中文词性 → 通用代码（UPOS）、小类、变形
const POS = {
  名词: ['NOUN'],
  代词: ['PRON'],
  关系代词: ['PRON', 'relative'],
  人名: ['PROPN', 'person'],
  地名: ['PROPN', 'place'],
  动词: ['VERB'],
  短语动词: ['VERB', 'phrasal'],
  情态动词: ['AUX', 'modal'],
  助动词: ['AUX'],
  形容词: ['ADJ'],
  形容动词: ['ADJ', 'na'],
  连体词: ['ADJ', 'adnominal'],
  形容词词组: ['ADJ', 'phrase'],
  副词: ['ADV'],
  接续词: ['CCONJ'],
  连词: ['SCONJ'],
  感叹词: ['INTJ'],
  助词: ['ADP'],
  终助词: ['PART', 'final'],
  介词: ['ADP'],
  限定词: ['DET'],
  词组: ['NOUN', 'phrase'],
  短语: ['X', 'phrase'],
  惯用语: ['X', 'idiom'],
}
const FORM = {
  过去: ['past'],
  て形: ['te'],
  持续: ['progressive'],
  礼貌形: ['polite'],
  样态: ['seeming'],
  否定: ['negative'],
  ながら: ['nagara'],
  被动过去: ['passive', 'past'],
  副词形: ['adverbial'],
  たら形: ['tara'],
  连用形: ['stem'],
  可能: ['potential'],
  持续过去: ['progressive', 'past'],
  被动: ['passive'],
  复数: ['plural'],
  进行: ['progressive'],
  动名词: ['gerund'],
  自谦: ['humble'],
}
function posOf(k) {
  if (!k) return { pos: 'PUNCT' }
  const [head, form] = k.split(/[·+]/)
  const p = POS[head]
  if (!p) throw new Error(`没有对应的词性：${k}`)
  if (form && !FORM[form]) throw new Error(`没有对应的变形：${k}`)
  return { pos: p[0], ...(p[1] && { type: p[1] }), ...(form && { form: FORM[form] }) }
}

// 原形的读音。文中只有变形时，用词干推回去：敷いて しいて → 敷く しく；推不准就不写
function lemmaReading(lemma, w) {
  const m = w.s.match(/^(.*[\u4e00-\u9fff々])([\u3040-\u309f]*)$/)
  if (!m || /来/.test(lemma) || !lemma.startsWith(m[1]) || !w.r.endsWith(m[2])) return ''
  const k = w.r.slice(0, w.r.length - m[2].length)
  const x = lemma.slice(m[1].length)
  if (!x) return k
  return !/っ$/.test(k) && (x.length === 1 || x[0] === m[2][0]) ? k + x : ''
}
const same = new Map()
for (const b of books) for (const s of b.s) for (const w of s.w) same.set(b.lang + w.d, [...(same.get(b.lang + w.d) ?? []), w])
const headReading = (lang, lemma) => {
  const list = same.get(lang + lemma) ?? []
  const exact = list.find((w) => w.s === lemma)
  if (exact) return exact.r !== lemma ? exact.r : ''
  return list.map((w) => lemmaReading(lemma, w)).find(Boolean) ?? ''
}
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''))

// 每本书的颜色、形状、画里最有代表性的一块 [中心x, 中心y, 看多大]，和原型 shell.js 里的一样
const LOOK = {
  yume: { seed: ['#5a55a8', 36, 73], shape: 'sunny', focus: [0.663, 0.47, 0.47] },
  rasho: { seed: ['#0a6473', 74, 80], shape: 'arch', focus: [0.668, 0.52, 0.78] },
  ginga: { seed: ['#1f5cb0', 94, 86], shape: 'star', focus: [0.84, 0.735, 0.42] },
  neko: { seed: ['#8a5700', 78, 80], shape: 'round', focus: [0.663, 0.43, 0.74], title: 'bottom' },
  oz: { seed: ['#00704a', 98, 87], shape: 'gem', focus: [0.668, 0.46, 0.5] },
  alice: { seed: ['#7d4a9c', 18, 76], shape: 'clover', focus: [0.67, 0.42, 0.52] },
}

// 所有原始文件读完、三种解释核对完以后再写。正文编号、词的位置、语法编号只生成一次。
const files = new Map()
function write(path, data, source) {
  const target = join(out, path)
  // 句子成分和图片逐句释义是直接校订在示例文件里的。只沿用仍能逐字对上的标注。
  if (existsSync(target) && (source || path.startsWith('lookup.'))) {
    data = structuredClone(data)
    const old = JSON.parse(readFileSync(target, 'utf8'))
    if (source) {
      for (const [i, entry] of data.sentences.entries()) {
        const syntax = old.sentences.find((s) => s.id === entry.id)?.syntax
        if (syntax?.map((part) => part.text).join('') === source[i].text) entry.syntax = syntax
      }
    } else {
      for (const entry of data) {
        const previous = old.find((s) => s.kind === entry.kind && s.query === entry.query)
        if (previous?.syntax) entry.syntax = previous.syntax
        if (previous?.lines?.length && entry.kind === 'image') entry.lines = previous.lines
      }
    }
  }
  files.set(target, `${JSON.stringify(data)}\n`)
}
function translatedSentence(text, original, native) {
  const source = sentences[text]
  const line = source?.[native]
  assert(line?.translation && line.structure, `${native} 缺少句子解释：${text}`)
  assert.equal(source.terms, original.words.map((w) => text.slice(...w.at)).join('|'), `分词已改变：${text}`)
  assert.equal(line.words.length, original.words.length, `${native} 词义数量不符：${text}`)
  const words = original.words.map(({ at, note }, i) => {
    const gloss = line.words[i]
    const [meaning, extra] = Array.isArray(gloss) ? gloss : [gloss]
    assert(meaning && (!note || extra), `${native} 缺少词义或附注：${text.slice(...at)}`)
    return defined({ at, meaning, note: extra })
  })
  const points = original.grammar.map(({ id, title }) => {
    const point = grammar[id]?.[native]
    assert(point?.meaning && point.detail && point.example, `${native} 缺少语法解释：${id}`)
    return { id, title, ...point }
  })
  return { ...original, translation: line.translation, structure: line.structure, words, grammar: points }
}
const sid = (i) => `${CHAPTER}-${String(i + 1).padStart(4, '0')}`
const voice = JSON.parse(readFileSync(join(proto, 'src/yume.json'), 'utf8'))
const index = []

for (const b of books) {
  let paragraph = 0
  const text = []
  const explain = []
  b.s.forEach((s, i) => {
    if (s.p || i === 0) paragraph++
    let from = 0
    const words = s.w.map((w) => {
      const at = s.x.indexOf(w.s, from)
      if (at < 0) throw new Error(`${b.id} 第 ${i + 1} 句里找不到 ${w.s}`)
      from = at + w.s.length
      return { w, at: [at, from] }
    })
    const tokens = words.map(({ w, at }) =>
      defined({
        at,
        lemma: w.d,
        reading: w.r !== w.s ? w.r : undefined,
        lemmaReading: headReading(b.lang, w.d),
        ...posOf(w.k),
      }),
    )
    const sentence = {
      id: sid(i),
      paragraph,
      text: s.x,
      words: tokens,
      tokenHash: tokenHashOf(tokens),
    }
    text.push(sentence)
    explain.push(
      defined({
        id: sid(i),
        textVersion: 1,
        sourceVersion: explainVersion(sentence),
        state: 'done',
        translation: s.t,
        structure: s.a,
        words: words.filter(({ w }) => w.m).map(({ w, at }) => defined({ at, meaning: w.m, note: w.n })),
        grammar: s.g.map((g) => ({ id: `${b.lang}:${G[g].t}`, title: G[g].t, meaning: G[g].m, detail: G[g].d, example: G[g].ex })),
      }),
    )
  })
  write(`${b.id}/text/${CHAPTER}.json`, { version: 1, chapter: CHAPTER, sentences: text })
  write(`${b.id}/explain/${EXPLAIN}/${CHAPTER}.json`, { version: 1, chapter: CHAPTER, sentences: explain }, text)
  for (const native of translations) {
    const localized = explain.map((entry, i) => translatedSentence(text[i].text, entry, native))
    write(`${b.id}/explain/${native}/${CHAPTER}.json`, { version: 1, chapter: CHAPTER, sentences: localized }, text)
  }
  files.set(join(out, b.id, 'cover.webp'), readFileSync(join(proto, `src/art/${b.id}.webp`)))
  const audio = b.id === 'yume' && { id: 'sample', name: '夢十夜 第一夜（示例，合成朗读）.mp3', file: 'audio.mp3', duration: voice.dur }
  if (audio) {
    files.set(join(audioRoot, b.id, audio.file), readFileSync(join(proto, 'src/yume.mp3')))
    write(`${b.id}/timing/${audio.id}/${CHAPTER}.json`, { version: 1, chapter: CHAPTER, duration: voice.dur, starts: Object.fromEntries(voice.seg.map((t, i) => [sid(i), t])) })
  }
  index.push(defined({ id: b.id, title: b.title, section: b.sub, author: b.author, lang: b.lang, chapters: [CHAPTER], look: LOOK[b.id], audio: audio || undefined }))
}

// 示例收藏：看得出每个画面有内容时的样子，可以一次清空
const demo = '瓜実顔 判然 涙 睫 眸 仰向 敷く 輪郭 埋める 真珠貝 首肯く 暮方 剥げる 見当がつく 薄暗い 星座 prairie lumber|peep into'.split('|').flatMap((x, n) => (n ? [x] : x.split(' ')))
const findWord = (lemma) => {
  for (const b of books) for (let i = 0; i < b.s.length; i++) if (b.s[i].w.some((w) => w.d === lemma)) return { book: b.id, sentence: sid(i) }
  throw new Error(`示例收藏 ${lemma} 不在书里`)
}
const findGrammar = (g) => {
  for (const b of books) for (let i = 0; i < b.s.length; i++) if (b.s[i].g.includes(g)) return { book: b.id, sentence: sid(i), grammar: `${b.lang}:${G[g].t}` }
  throw new Error(`示例收藏 ${g} 不在书里`)
}
const TAGS = { 外貌: ['瓜実顔', '輪郭', '睫', '眸'], 动作: ['敷く', '埋める', '首肯く', '剥げる', '仰向'] }
const favorites = [
  ...demo.map((lemma) => ({ kind: 'word', lemma, ...findWord(lemma), tags: Object.keys(TAGS).filter((t) => TAGS[t].includes(lemma)) })),
  ...[
    ['yume', 31],
    ['neko', 0],
    ['alice', 0],
  ].map(([book, i]) => ({ kind: 'sentence', book, sentence: sid(i), tags: [] })),
  { kind: 'grammar', ...findGrammar('mama'), tags: [], note: '和「〜ながら」不同：状态放着没变，不是同时在做。' },
  ...['monka', 'worth'].map((g) => ({ kind: 'grammar', ...findGrammar(g), tags: [] })),
]
write('index.json', { books: index, tags: Object.keys(TAGS), favorites })

const results = examples.map((x) => ({
  kind: x.kind,
  lang: x.lang,
  query: x.q,
  reading: x.read,
  meaning: x.mean,
  note: x.note,
  parts: x.parts.map((p) => defined({ text: p.t, reading: p.r !== p.t ? p.r : undefined, meaning: p.m, lemma: p.b, ...posOf(p.p) })),
  senses: x.senses.map((s) => ({ meaning: s.m, text: s.t, translation: s.z })),
  related: x.near.map((n) => ({ text: n.t, reading: n.r, meaning: n.m })),
  grammar: x.gram.map((g) => ({ title: g.t, meaning: g.m, detail: g.d })),
  lines: x.lines.map((l) => ({ text: l.t, meaning: l.m, box: l.at })),
  ...(x.kind === 'image' ? { image: '/images/notice.jpg' } : {}),
  followUps: x.more.map((m) => ({ question: m.q, answer: m.a })),
  ...(x.kind === 'word' || x.kind === 'phrase' ? posOf(x.pos) : {}),
}))
write(`lookup.${EXPLAIN}.json`, results)
for (const native of translations) {
  const translate = (entry) => {
    const localized = { ...entry }
    for (const key of ['meaning', 'note', 'translation', 'detail', 'question', 'answer']) {
      if (!entry[key]) continue
      localized[key] = lookup[entry[key]]?.[native]
      assert(localized[key], `${native} 缺少查询示例：${entry[key]}`)
    }
    return localized
  }
  const localized = results.map((result) => {
    const item = translate(result)
    for (const key of ['parts', 'senses', 'related', 'grammar', 'lines', 'followUps']) item[key] = result[key].map(translate)
    return item
  })
  write(`lookup.${native}.json`, localized)
}
for (const [path, data] of files) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
}
console.log(`示例书 ${index.length} 本，示例收藏 ${favorites.length} 条，查询示例 ${results.length} 条，解释语言 ${[EXPLAIN, ...translations].join('、')}`)
