import { type LookupResult, lookupResult, type ResultRef } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, readSample, type TestShelf } from '../../testing/shelf.ts'
import { cardIn, cardKey } from '../explains/row.ts'
import { addFavorite, deleteSentence, draftOf, removeBook } from '../index.ts'
import { cardOf, findLocal, grammarIn, needsCard, partRef, relatedRef, resolveResult, withCard, withSentence } from './results.ts'

let shelf: TestShelf
let examples: LookupResult[]
beforeEach(async () => {
  shelf = await openShelf({ favorites: false })
  examples = ((await readSample('lookup.zh-Hans.json')) as unknown[]).map((e) => lookupResult.parse(e))
})
const at = (n: number, bookId = 'yume') => ({ bookId, sentenceId: shelf.sentence(n, bookId).id })
const open = (ref: ResultRef | null) => {
  const r = ref && resolveResult(shelf.get(), ref)
  if (!r) throw new Error('打不开')
  return r
}
const example = (kind: LookupResult['kind']) => {
  const found = examples.find((e) => e.kind === kind)
  if (!found) throw new Error(`没有这种例子：${kind}`)
  return found
}

describe('不用 AI 就能答的', () => {
  test('书里的词，原形和文中的写法都行', () => {
    expect(findLocal(shelf.get(), ' 瓜実顔 ')).toEqual({ type: 'word', lang: 'ja', lemma: '瓜実顔' })
    const s = shelf.sentence(0, 'alice')
    const w = s.words.find((x) => x.meaning && s.text.slice(...x.at) !== x.lemma)
    if (!w) throw new Error('例句里应该有变过形的词')
    expect(findLocal(shelf.get(), s.text.slice(...w.at))).toMatchObject({ type: 'word', lemma: w.lemma })
  })
  test('书里的整句', () => {
    expect(findLocal(shelf.get(), shelf.sentence(0).text)).toEqual({ type: 'sentence', ...at(0) })
  })
  test('自己收藏过的', () => {
    const draft = draftOf(shelf.get(), { kind: 'word', text: '蜻蛉', reading: '', meaning: '蜻蜓', example: '', translation: '' })
    shelf.run(addFavorite(draft))
    const ref = findLocal(shelf.get(), '蜻蛉')
    expect(ref).toEqual({ type: 'favorite', id: draft.id })
    expect(open(ref)).toMatchObject({ query: '蜻蛉', meaning: '蜻蜓' })
  })
  test('都没有就要问 AI', () => {
    expect(findLocal(shelf.get(), 'まったく知らない')).toBeNull()
  })
})

describe('书里的词', () => {
  test('正在看的那一处排第一，同一句只算一次，最多列六处', () => {
    const entry = shelf.get().library.find('ja', '女')
    const last = entry?.places.at(-1)
    if (!entry || !last) throw new Error('示例里没有这个词')
    const r = open({ type: 'word', lang: 'ja', lemma: '女', ...at(last.index) })
    expect(r.occurrences[0]?.place.index).toBe(last.index)
    expect(r.occurrences.length).toBeLessThanOrEqual(6)
    expect(r.total).toBe(new Set(entry.places.map((p) => `${p.book.id}/${p.index}`)).size)
  })
  test('自己改过的意思优先', () => {
    const { draft } = open({ type: 'word', lang: 'ja', lemma: '女' })
    shelf.run(addFavorite({ ...draft, own: { meaning: '我写的', reading: 'をんな' } }))
    expect(open({ type: 'word', lang: 'ja', lemma: '女' })).toMatchObject({ meaning: '我写的', reading: 'をんな' })
    expect(open({ type: 'favorite', id: draft.id })).toMatchObject({ meaning: '我写的', kind: 'word' })
  })
})

describe('整句和语法', () => {
  test('整句拆成词，带着标点，接起来和原句一样', () => {
    const r = open({ type: 'sentence', ...at(2) })
    expect(r.parts.map((p) => p.before + p.text + p.after).join('')).toBe(shelf.sentence(2).text)
    expect(r.meaning).toBe(shelf.sentence(2).translation)
  })
  test('语法列出书里用到它的地方', () => {
    const n = shelf.all().findIndex((s) => s.grammar.length)
    const g = shelf.sentence(n).grammar[0]
    if (!g) throw new Error('示例里应该有语法')
    const r = open({ type: 'grammar', id: g.id, ...at(n) })
    expect(r).toMatchObject({ kind: 'grammar', query: g.title, place: { index: n } })
    shelf.run(addFavorite({ ...r.draft, own: { meaning: '我的理解' } }))
    expect(open({ type: 'favorite', id: r.draft.id })).toMatchObject({ kind: 'grammar', meaning: '我的理解' })
  })
})

describe('打不开的', () => {
  test('句子删了、书移除了、收藏没了，都返回 null，不出错', () => {
    const sentence: ResultRef = { type: 'sentence', ...at(4) }
    shelf.run(deleteSentence(at(4)))
    expect(resolveResult(shelf.get(), sentence)).toBeNull()
    expect(resolveResult(shelf.get(), { type: 'word', lang: 'ja', lemma: '没有' })).toBeNull()
    expect(resolveResult(shelf.get(), { type: 'grammar', id: 'ja:没有' })).toBeNull()
    expect(resolveResult(shelf.get(), { type: 'favorite', id: '没有' })).toBeNull()
  })
  test('书移除以后，收藏过的词还能看，用收藏里存的内容', () => {
    const { draft } = open({ type: 'word', lang: 'ja', lemma: '瓜実顔' })
    shelf.run(addFavorite(draft))
    shelf.run(removeBook({ bookId: 'yume' }))
    const r = open({ type: 'favorite', id: draft.id })
    expect(r).toMatchObject({ query: '瓜実顔', meaning: draft.meaning, place: null })
    expect(r.senses[0]?.text).toContain('瓜実顔')
  })
})

describe('自带的例子', () => {
  test('四种都有：单词、短语、整句、图片', () => {
    expect(examples.map((e) => e.kind).sort()).toEqual(['image', 'phrase', 'sentence', 'word'])
  })
  test('标点跟着前面的词，不单独占一格', () => {
    const r = open({ type: 'free', result: example('sentence') })
    expect(r.parts.some((p) => p.pos === 'PUNCT')).toBe(false)
  })
  test('点句子里书上没有的词，带着这句话当例句', () => {
    const r = open({ type: 'free', result: example('sentence') })
    const part = r.parts.find((p) => !shelf.get().library.find(r.lang, p.lemma) && p.meaning)
    if (!part) throw new Error('例子里应该有书上没有的词')
    const next = open(partRef(shelf.get(), r, part))
    expect(next).toMatchObject({ kind: 'word', query: part.lemma, senses: [{ text: r.query }] })
  })
  test('点图片里的词，带着它所在的那一行', () => {
    const r = open({ type: 'free', result: { ...example('image'), parts: [{ text: '禁止', lemma: '禁止', meaning: '禁止', pos: 'NOUN' }], lines: [{ text: '立入禁止', meaning: '禁止入内' }] } })
    const next = open(partRef(shelf.get(), r, r.parts[0] as never))
    expect(next.senses[0]).toMatchObject({ text: '立入禁止', translation: '禁止入内' })
  })
  test('点书里有的词，就打开书里的', () => {
    const r = open({ type: 'sentence', ...at(2) })
    const part = r.parts.find((p) => p.lemma === '瓜実顔')
    expect(part && partRef(shelf.get(), r, part)).toEqual({ type: 'word', lang: 'ja', lemma: '瓜実顔', ...at(2) })
  })
  test('相近的词，书里有就看书里的，没有就用查到时带着的', () => {
    const r = open({ type: 'free', result: example('word') })
    expect(relatedRef(shelf.get(), r, { text: '女', reading: 'おんな', meaning: '女人' })).toMatchObject({ type: 'word', lemma: '女' })
    expect(relatedRef(shelf.get(), r, { text: '蜻蛉', reading: '蜻蛉', meaning: '蜻蜓' })).toMatchObject({ type: 'free', result: { query: '蜻蛉', reading: '', meaning: '蜻蜓' } })
  })
  test('收藏结果里的语法，带着它出现的那句话', () => {
    const r = open({ type: 'free', result: example('sentence') })
    const g = { title: '〜ので', meaning: '因为', detail: '', example: '' }
    expect(grammarIn(r, g)).toMatchObject({ kind: 'grammar', text: '〜ので', sentence: { text: r.query } })
    const inBook = open({ type: 'sentence', ...at(2) })
    expect(grammarIn(inBook, { ...g, id: 'ja:〜ので' })).toMatchObject({ source: { from: 'book', bookId: 'yume' } })
  })
})

describe('词条放进结果里', () => {
  const card = (more: object = {}) =>
    lookupResult.parse({ kind: 'word', lang: 'ja', query: '瓜実顔', reading: 'うりざねがお', meaning: '瓜子脸', note: '褒义。', senses: [{ meaning: '瓜子脸', text: '瓜実顔の美人。', translation: '瓜子脸的美人。' }], related: [{ text: '丸顔', reading: 'まるがお', meaning: '圆脸' }], ...more })
  const opened = () => {
    const s = shelf.sentence(0)
    const word = s.words.findIndex((w) => w.lemma === '瓜実顔')
    const found =
      word >= 0
        ? s
        : shelf
            .get()
            .library.book('yume')
            ?.sentences.find((x) => x?.words.some((w) => w.lemma === '瓜実顔'))
    if (!found) throw new Error('例句里应该有这个词')
    return open(partRef(shelf.get(), open({ type: 'sentence', bookId: 'yume', sentenceId: found.id }), open({ type: 'sentence', bookId: 'yume', sentenceId: found.id }).parts.find((p) => p.lemma === '瓜実顔') ?? { text: '', lemma: '', meaning: '', pos: 'X' }))
  }
  test('从句子里点开的：最上面还是这一句里的意思，下面接上一般的意思和例句', () => {
    const r = opened()
    expect(needsCard(r)).toBe(true)
    expect(cardOf(r)).toMatchObject({ lang: 'ja', kind: 'word', text: '瓜実顔', sort: 'noun' })
    const full = withCard(r, card({ meaning: '词条里的意思' }))
    expect(full.meaning).toBe(r.meaning)
    expect(full.senses.map((s) => s.meaning)).toContain('瓜子脸')
    expect(full.related.map((x) => x.text)).toEqual(['丸顔'])
    expect(needsCard(full)).toBe(false)
  })
  test('这一句里没有意思的，用词条的', () => {
    expect(withCard({ ...opened(), meaning: '' }, card()).meaning).toBe('瓜子脸')
  })
  test('句子的解释来了，译文、结构、语法都换上', () => {
    const s = shelf.sentence(0)
    const r = open({ type: 'sentence', ...at(0) })
    expect(withSentence(r, { ...s, translation: '新的译文', structure: '新的结构' })).toMatchObject({ meaning: '新的译文', note: '新的结构' })
    expect(withSentence(r, { ...s, translation: '' }).meaning).toBe(r.meaning)
  })
  test('同一个词的钥匙：读音、词类对得上才是同一条；有一边不知道的也算', () => {
    const name = { native: 'zh-Hans', lang: 'ja', kind: 'word' as const, text: '辛い', reading: 'からい', sort: 'adjective' }
    const row = (reading: string, sort = 'adjective') => ({ key: cardKey({ ...name, reading, sort }), result: card({ query: '辛い', reading }), talks: [], model: '', cost: 0, madeAt: 1 })
    expect(cardIn([row('つらい'), row('からい')], name)?.result?.reading).toBe('からい')
    expect(cardIn([row('つらい')], name)).toBeUndefined()
    expect(cardIn([row('からい')], { ...name, reading: '', sort: '' })?.result?.reading).toBe('からい')
    expect(cardIn([row('')], name)).toBeDefined()
  })
})
