import { favoriteRecord, hasPersonalContent, type LookupResult, lookupRecord, lookupResult, merge, preserveStudy, type ResultRef, sourceKey, sourcesOf } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, readSample, type TestShelf } from '../../testing/shelf.ts'
import { cleanablePictures, holdPictures } from '../commands/pictures.ts'
import { cardIn, cardKey, talkKey } from '../explains/row.ts'
import { addFavorite, deleteSentence, draftOf, fillFavorites, formOf, lookupId, rememberLookup, removeBook, removeSource, saveFavorite, selectedDraft, setNote, tagFavorites } from '../index.ts'
import { indexLibrary } from '../library.ts'
import { allFavorites, filterFavorites, resultDraft } from './favorites.ts'
import { byLooked, cardOf, findLocal, grammarIn, historyRef, lookupHistory, nativeOf, needsCard, partRef, pictureSentence, relatedRef, resolveResult, unread, withCard, withSentence } from './results.ts'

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
    expect(findLocal(shelf.get(), ' 瓜実顔 ')).toEqual({ type: 'word', lang: 'ja', lemma: '瓜実顔', ...at(2), loose: true })
    const s = shelf.sentence(0, 'alice')
    const w = s.words.find((x) => x.meaning && s.text.slice(...x.at) !== x.lemma)
    if (!w) throw new Error('例句里应该有变过形的词')
    expect(findLocal(shelf.get(), s.text.slice(...w.at))).toMatchObject({ type: 'word', lemma: w.lemma })
  })
  test('书里的整句', () => {
    expect(findLocal(shelf.get(), shelf.sentence(0).text)).toEqual({ type: 'sentence', ...at(0) })
  })
  test('自己收藏过的', () => {
    const draft = draftOf(shelf.get(), { kind: 'word', text: '蜻蛉', reading: '', meaning: '蜻蜓', detail: '', example: '', translation: '' })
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
  test('有例句的简略结果只补不同的例句，重复的合并，保留用户看到的解释', () => {
    const item = { text: '瓜実顔だ。', translation: '瓜子脸。', meaning: '' }
    const r = open({ type: 'free', result: card({ pos: 'X', type: 'phrase', meaning: '原意', reading: '', senses: [item] }) })
    expect(cardOf(r)).toMatchObject({ kind: 'phrase', sort: '' })
    const more = withCard(r, card({ related: [], pos: 'NOUN' }))
    expect(more).toMatchObject({ meaning: '原意', reading: 'うりざねがお', pos: 'NOUN', type: 'phrase', related: r.related })
    expect(more.senses[0]).toEqual({ ...item, meaning: '原意' })
    expect(withCard(r, card({ senses: [{ ...item, meaning: '新意' }] })).senses).toHaveLength(1)
    expect(withCard(more, card({ meaning: '' })).meaning).toBe('原意')
  })
  test('词条键不使用语法、英文或与原文相同的读音，整句与图片不查词条', () => {
    const key = (fields: object) => cardOf(open({ type: 'free', result: card(fields) }))
    expect(key({ kind: 'grammar' })).toMatchObject({ sort: '', reading: '' })
    expect(key({ lang: 'en', query: 'rain', reading: 'reɪn' })).toMatchObject({ reading: '' })
    expect(key({ reading: '瓜実顔' })).toMatchObject({ reading: '' })
    expect(key({ kind: 'sentence' })).toBeNull()
    expect(key({ kind: 'image' })).toBeNull()
    expect(needsCard(open({ type: 'free', result: card({ kind: 'grammar', senses: [] }) }))).toBe(false)
  })
  test('直接打开、另查、已收藏三种来源的词条各自保留原句上下文', () => {
    const r = opened()
    const draft = { ...r.draft, meaning: '' }
    expect(withCard({ ...r, draft }, card()).draft.meaning).toBe('')
    expect(withCard({ ...r, draft, here: false }, card()).draft.meaning).toBe('瓜子脸')
    shelf.run(addFavorite(r.draft))
    const saved = open({ type: 'favorite', id: r.draft.id })
    expect(withCard(saved, card()).draft).toEqual(saved.draft)
    const line = open({ type: 'sentence', ...at(0) })
    expect(withCard(line, card()).parts).toBe(line.parts)
    const bare = withSentence(line, { ...shelf.sentence(0), words: shelf.sentence(0).words.slice(1), structure: '', grammar: [] })
    expect(bare.note).toBe(line.note)
    expect(bare.grammar).toBe(line.grammar)
    expect(bare.parts[0]?.bare).toBe(true)
  })
  test('未收进词典的词保留读音、词类和出处，变形的读音不能当原形的读音', () => {
    const r = open({ type: 'free', result: card({ senses: [] }) })
    const p = { text: '新奇語', lemma: '新奇語', reading: 'しんきご', pos: 'NOUN' as const, type: 'place', meaning: '示例' }
    expect(partRef(shelf.get(), r, p)).toMatchObject({ type: 'free', result: { reading: p.reading, type: 'place', senses: [] } })
    expect(partRef(shelf.get(), r, { ...p, text: '新奇語たち' })).toMatchObject({ type: 'free', result: { reading: '' } })
    expect(relatedRef(shelf.get(), r, p)).toMatchObject({ type: 'free', result: { reading: p.reading } })
    const s = shelf.sentence(0, 'alice')
    const inflected = s.words.find((w) => w.meaning && s.text.slice(...w.at) !== w.lemma)
    if (!inflected) throw new Error('没有变形')
    const word = s.text.slice(...inflected.at)
    expect(partRef(shelf.get(), { ...r, lang: 'en' }, { ...p, text: word, lemma: word })).toMatchObject({ type: 'word', lemma: inflected.lemma })
  })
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

test('未读入章节保留引用，收藏也能找到同一章；书中位置不存在则不要求读取', () => {
  const here = at(0)
  const result = open({ type: 'sentence', ...here })
  shelf.run(addFavorite(result.draft))
  expect(open({ type: 'favorite', id: result.draft.id })).toMatchObject({ kind: 'sentence', query: result.query })
  const state = shelf.get()
  const chapter = shelf.book().chapterAt(0)
  if (!chapter) throw new Error('没有第一章')
  const sentence = { type: 'sentence', ...here } as const
  expect(unread(state, sentence)).toBeNull()
  chapter.blocks = null
  const refs: ResultRef[] = [sentence, { type: 'word', lang: 'ja', lemma: '夢', ...here }, { type: 'grammar', id: 'g', ...here }, { type: 'favorite', id: result.draft.id }]
  for (const ref of refs) expect(unread(state, ref)).toEqual({ bookId: 'yume', chapter: chapter.id })
  expect(unread(state, { type: 'free', result: example('word') })).toBeNull()
  expect(unread(state, { type: 'favorite', id: 'missing' })).toBeNull()
  expect(unread(state, { ...sentence, sentenceId: 'missing' })).toBeNull()
})
test('历史记录按查询时间排序、忽略大小写和边缘空格、隐藏已失效的引用', () => {
  const item = (id: string, updatedAt: number, lookedAt?: number) => lookupRecord.parse({ id, v: 1, updatedAt, lookedAt, query: id, meaning: 'Other', lang: 'en', ref: { type: 'free', result: example('word') } })
  const rows = [item('First', 4, 1), item('Second', 3), item('Third', 2, 5), { ...item('Gone', 7), ref: { type: 'favorite' as const, id: 'missing' } }]
  const state = shelf.get()
  const loaded = { ...state, records: { ...state.records, lookups: new Map(rows.map((x) => [x.id, x])) } }
  expect(lookupHistory(loaded).map((x) => x.id)).toEqual(['Third', 'Second', 'First'])
  expect(lookupHistory(loaded, ' FIRst ').map((x) => x.id)).toEqual(['First'])
  expect(lookupHistory(loaded, 'otheR')).toHaveLength(3)
  expect(byLooked(item('x', 1), item('y', 5))).toBe(4)
})

describe('解释语言和原文的语言分别处理', () => {
  test('相同原文按解释语言分别保留。拆词、相近词、语法、词条、收藏都使用查询时的语言', () => {
    const query = '瓜実顔'
    const entry = example('word')
    for (const native of ['zh-Hans', 'en']) {
      const result = { ...entry, query, explainLang: native }
      shelf.run(rememberLookup({ lang: result.lang, query, explainLang: native, meaning: result.meaning, ref: { type: 'free', result } }))
    }
    const list = lookupHistory(shelf.get())
    expect(list.map((item) => item.explainLang)).toEqual(['en', 'zh-Hans'])
    const item = list[0]
    if (!item) throw Error('没有历史记录')
    const r = open(historyRef(shelf.get(), item))
    expect(nativeOf(r)).toBe('en')
    expect(cardOf(r)?.native).toBe('en')
    expect(r.draft.explainLang).toBe('en')
    expect(grammarIn(r, { title: '方', meaning: 'way', detail: 'ways', example: '' }).explainLang).toBe('en')
    expect(findLocal(shelf.get(), query, 'en')).toBeNull()
    const part = { text: query, lemma: query, reading: '', pos: 'NOUN' as const, meaning: 'oval face' }
    for (const ref of [partRef(shelf.get(), r, part), relatedRef(shelf.get(), r, part)]) {
      expect(ref).toMatchObject({ type: 'free', result: { explainLang: 'en', meaning: 'oval face' } })
    }
    shelf.run(addFavorite(r.draft))
    expect(findLocal(shelf.get(), query, 'en')).toEqual({ type: 'favorite', id: r.draft.id })
    expect(findLocal(shelf.get(), query, 'zh-Hans')).toMatchObject({ type: 'word', bookId: 'yume' })
  })

  test('更改书的解释语言后，打开历史和收藏保留原译，不能将新语言的句子填进旧结果', () => {
    const r = open({ type: 'sentence', ...at(2) })
    shelf.run(rememberLookup({ lang: r.lang, explainLang: 'zh-Hans', query: r.query, meaning: r.meaning.slice(0, 3), ref: r.ref, snapshot: r }))
    const item = lookupHistory(shelf.get())[0]
    if (!item) throw Error('没有历史记录')
    expect(item.snapshot).not.toHaveProperty('place')
    shelf.run(addFavorite({ ...r.draft, explainLang: undefined }))
    const book = shelf.book()
    const library = indexLibrary([{ ...book, record: { ...book.record, explainLang: 'en' }, sentences: book.sentences.map((s) => s && { ...s, translation: 'English' }) }])
    const state = { ...shelf.get(), library }
    expect(resolveResult(state, r.ref)?.meaning).toBe('English')
    for (const ref of [historyRef(state, item), { type: 'favorite' as const, id: r.draft.id }]) {
      expect(resolveResult(state, ref)).toMatchObject({ place: null, explainLang: 'zh-Hans', meaning: r.meaning })
    }
    const old = historyRef(state, { ...item, explainLang: undefined, snapshot: undefined })
    expect(old).toMatchObject({ type: 'free', saved: true, result: { explainLang: 'zh-Hans', meaning: item.meaning } })
  })

  test('从书中选词使用选中的句子。其他书、其他语言中的同名词条不能顶替', () => {
    const picked = at(2)
    expect(findLocal(shelf.get(), '瓜実顔', 'zh-Hans', picked)).toMatchObject({ ...picked, type: 'word' })
    expect(findLocal(shelf.get(), '瓜実顔', 'en', picked)).toBeNull()
    expect(findLocal(shelf.get(), '瓜実顔', 'zh-Hans', at(0))).toBeNull()
    expect(findLocal(shelf.get(), shelf.sentence(2).text, 'zh-Hans', picked)).toEqual({ ...picked, type: 'sentence' })
  })
})

describe('同一内容有多个出处', () => {
  test('书、输入和同图重复句各占一处，筛选、移除、撤销和图片保护都按出处计算', () => {
    const r = open({ type: 'sentence', ...at(2) })
    const view = r.draft
    if (!view.result) throw Error()
    const base = lookupResult.parse(view.result)
    const unit = { text: base.query, meaning: base.meaning, parts: base.parts, grammar: base.grammar, note: base.note }
    const photo = { ...base, kind: 'image' as const, image: 'answer:answers/test.jpg', lines: [unit, unit] }
    const photoDraft = resultDraft(photo)
    expect(photoDraft.id).not.toBe(view.id)
    const first = pictureSentence(photo, 0)
    const second = pictureSentence(photo, 1)
    if (!first || !second) throw Error()
    expect(talkKey('en', first)).not.toBe(talkKey('en', second))
    expect(lookupId(first.lang, first.query, first)).not.toBe(lookupId(second.lang, second.query, second))
    expect(lookupId(base.lang, base.query, base)).not.toBe(lookupId(base.lang, base.query, { ...base, explainLang: 'en' }))
    const draft = resultDraft(first)
    const another = resultDraft(second)
    for (const item of [view, resultDraft(base), draft, another, draft]) shelf.run(addFavorite(item))
    const current = () => favoriteRecord.parse(shelf.get().records.favorites.get(view.id))
    expect(shelf.get().records.favorites.size).toBe(1)
    expect(sourcesOf(current())).toHaveLength(4)
    expect(sourcesOf(current()).map((s) => s.result?.parts)).toEqual(Array(4).fill(base.parts))
    const filtered = filterFavorites(allFavorites(shelf.get()), { kind: 'all', bookId: 'yume', tagId: '', order: 'recent', query: '', by: '', from: '' })
    expect(filtered.map((x) => x.place?.index)).toEqual([2])
    const drop = (key: string) => shelf.run(removeSource({ id: view.id, key, updatedAt: current().updatedAt }))
    const keep = () => cleanablePictures(shelf.get(), ['answers/test.jpg', 'answers/temp.jpg'])
    expect(keep()).toEqual(['answers/temp.jpg'])
    drop(sourceKey(another))
    const release = holdPictures([current()])
    const undo = drop(sourceKey(draft))
    expect(keep()).toEqual(['answers/temp.jpg'])
    release()
    expect(keep()).toHaveLength(2)
    shelf.run(setNote({ favorite: view, text: '另一台的笔记' }))
    shelf.run(tagFavorites({ ids: [view.id], add: ['alpha'], remove: [] }))
    undo()
    expect(shelf.get().records.notes.get(view.id)?.text).toBe('另一台的笔记')
    expect(hasPersonalContent(current())).toBe(true)
    expect(sourcesOf(current())).toHaveLength(3)
    expect(keep()).toHaveLength(1)
    expect(current().tags).toEqual(['alpha'])
  })
  test('各自离线添加出处、重复合并和并发删除只影响对应来源', () => {
    const draft = open({ type: 'sentence', ...at(1) }).draft
    const a = favoriteRecord.parse({ ...draft, updatedAt: 10, createdAt: 2 })
    const b = favoriteRecord.parse({ ...a, source: { from: 'lookup' }, updatedAt: 20, tags: ['review'] })
    const v = (record: typeof a) => ({ record, at: record.updatedAt })
    const both = merge('favorites', null, v(a), v(b))
    expect(merge('favorites', null, v(b), v(a))).toEqual(both)
    const saved = favoriteRecord.parse(both.record)
    expect(sourcesOf(saved)).toHaveLength(2)
    expect(sourcesOf(favoriteRecord.parse(merge('favorites', null, both, v(a)).record))).toHaveLength(2)
    const concurrent = merge('favorites', v(a), { record: null, at: 30 }, both)
    expect(sourcesOf(favoriteRecord.parse(concurrent.record)).map(sourceKey)).toEqual([sourceKey(b)])
    expect(concurrent.record?.tags).toEqual(['review'])
  })
  test('相同图片的重复词位、整图和单句分开，普通重查保留已有扩展', () => {
    const part = { text: 'Go', lemma: 'go', meaning: '去', pos: 'VERB' as const }
    const original = lookupResult.parse({ kind: 'image', lang: 'en', image: 'answer:answers/test', query: 'Go Go', meaning: '走', lines: [{ text: 'Go Go', meaning: '走', parts: [part, part] }] })
    const result = pictureSentence(original, 0)
    if (!result) throw Error()
    const sentence = open({ type: 'free', result })
    const words = sentence.parts.map((p) => open(partRef(shelf.get(), sentence, p)))
    expect(new Set(words.map((w) => sourceKey(w.draft))).size).toBe(2)
    expect(new Set(words.map((w) => talkKey('en', w))).size).toBe(2)
    const enriched = { ...result, formation: '词形', collocations: [{ text: 'Go', meaning: '去' }] }
    expect(preserveStudy(result, enriched)).toEqual(enriched)
    expect(preserveStudy({ ...result, lang: 'ja' }, enriched).formation).toBeUndefined()
  })
})

test('收藏从次要出处查询、编辑和回看均保留解释语言，其他出处不变', () => {
  const sample = example('word')
  const chinese = resultDraft({ ...sample, explainLang: 'zh-Hans', meaning: '原来的中文' })
  const english = resultDraft({ ...sample, explainLang: 'en', meaning: 'original gloss' })
  shelf.run(addFavorite(chinese))
  shelf.run(addFavorite(english))
  const state = shelf.get()
  const ref = findLocal(state, sample.query, 'zh-Hans')
  expect(ref).toEqual({ type: 'favorite', id: chinese.id, key: sourceKey(chinese) })
  expect(open(ref).meaning).toBe('原来的中文')
  const draft = selectedDraft(state, chinese)
  const form = formOf(state, draft)
  expect(form.meaning).toBe('原来的中文')
  const edited = draftOf(state, { ...form, meaning: '我的中文' }, draft)
  shelf.run(saveFavorite({ favorite: edited, note: '共享笔记', replaces: draft.id }))
  expect(open(ref).meaning).toBe('我的中文')
  expect(open(findLocal(shelf.get(), sample.query, 'en')).meaning).toBe('original gloss')
  expect(shelf.get().records.notes.get(chinese.id)?.text).toBe('共享笔记')
  shelf.run(fillFavorites({ list: [{ id: english.id, key: sourceKey(english), meaning: 'AI', translation: '', detail: '', result: { ...sample, explainLang: 'en', formation: 'en-only', collocations: [] } }] }))
  expect(open(findLocal(shelf.get(), sample.query, 'en')).formation).toBe('en-only')
  expect(open(ref).formation).not.toBe('en-only')
  const a = { type: 'word' as const, lang: 'ja', lemma: sample.query, bookId: 'a', sentenceId: '1', slot: 0 }
  const id = (ref: ResultRef) => lookupId(sample.lang, sample.query, sample, ref)
  expect(id(a)).not.toBe(id({ ...a, slot: 1 }))
  expect(id(a)).not.toBe(id({ ...a, bookId: 'b' }))
  const word = open(findLocal(shelf.get(), '瓜実顔'))
  const duplicate = { ...word, draft: { ...word.draft, source: { from: 'book' as const, bookId: 'other', sentenceId: '1', title: '別の本' } } }
  expect(talkKey('zh-Hans', word)).not.toBe(talkKey('zh-Hans', duplicate))
})

test('书中词补充学习内容写入该处快照，普通回填不抹除', () => {
  const word = open(findLocal(shelf.get(), '瓜実顔'))
  shelf.run(addFavorite(word.draft))
  const base = lookupResult.parse({ ...word, formation: '构词示例', collocations: [] })
  const data = { id: word.draft.id, key: sourceKey(word.draft), meaning: word.meaning, detail: word.note, translation: '' }
  shelf.run(fillFavorites({ list: [{ ...data, result: base }] }))
  shelf.run(fillFavorites({ list: [{ ...data, result: lookupResult.parse(word) }] }))
  expect(open({ type: 'favorite', id: word.draft.id })).toMatchObject({ formation: '构词示例', collocations: [], meaning: word.meaning })
})
