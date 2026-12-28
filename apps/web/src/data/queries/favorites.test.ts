import { addNew, type FavoriteRecord, type Word } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import { put } from '../commands/core.ts'
import { addFavorite, editSentence, removeBook, removeFavorites, saveFavorite, setNote } from '../index.ts'
import { indexLibrary } from '../library.ts'
import { draftOf, type FavoriteForm, formOf, isFromBook, knownWord } from './favoriteForm.ts'
import { allFavorites, allTags, asTable, type FavoriteFilter, favoriteMatch, favoriteTarget, favoriteView, filterFavorites, interleave, notedSentences, ownMeaning, savedLemmas, savedWords, sentenceDraft, unfilled, wordDraft, wordSaved } from './favorites.ts'

let shelf: TestShelf
beforeEach(async () => {
  shelf = await openShelf()
})
const all = () => allFavorites(shelf.get())
const find = (text: string) => {
  const v = all().find((f) => f.text === text)
  if (!v) throw new Error(`没有收藏 ${text}`)
  return v
}
test('从收藏到原文时优先使用指定的出现位置，位置已失效就只回到该句', () => {
  const v = find('瓜実顔')
  const sentence = v.place?.book.sentences[v.place.index]
  if (!sentence || v.record.source.from !== 'book') throw Error('缺少书内出处')
  const word = sentence.words.find((w) => w.lemma === v.record.text)
  if (!word) throw Error('缺少词')
  const s = { ...sentence, words: [word, { ...word, at: [101, 104] as [number, number] }] }
  const record = { ...v.record, source: { ...v.record.source, slot: 101 } }
  expect(favoriteTarget(s, record)).toEqual({ sentenceId: s.id, word: 1 })
  expect(favoriteTarget(sentence, record)).toEqual({ sentenceId: s.id })
  expect(favoriteTarget(sentence, v.record).word).toBe(sentence.words.indexOf(word))
})
const FORM: FavoriteForm = { kind: 'word', text: '', reading: '', meaning: '', detail: '', example: '', translation: '' }
const save = (form: Partial<FavoriteForm>, base?: Parameters<typeof draftOf>[2]) => {
  const favorite = draftOf(shelf.get(), { ...FORM, ...form }, base)
  shelf.run(saveFavorite({ favorite, note: '', ...(base ? { replaces: base.id } : {}) }))
  return favorite
}

describe('一条收藏的样子', () => {
  test('在收藏表单只改笔记，保留外部 AI 的详解、句子结构、例句、词性和来源', () => {
    const { added } = addNew(
      [],
      [
        { kind: 'word', lang: 'ja', explainLang: 'zh-Hans', text: '敷く', reading: 'しく', meaning: '铺', detail: '对象用を', pos: 'VERB', example: { text: '布団を敷く。', translation: '铺被褥。' } },
        { kind: 'sentence', lang: 'ja', explainLang: 'zh-Hans', text: '雨が降る。', reading: '', meaning: '下雨。', detail: 'が标记主语', pos: 'X', example: null },
      ],
      { by: 'Claude', now: 1 },
    )
    expect(added).toHaveLength(2)
    for (const record of added) {
      const base = { ...record, appId: 'source' }
      shelf.store.write([put('favorites', base)])
      const favorite = draftOf(shelf.get(), formOf(shelf.get(), base), base)
      shelf.run(saveFavorite({ favorite, note: '手写笔记', replaces: base.id }))
      expect(shelf.get().records.favorites.get(base.id)).toMatchObject({ appId: 'source', by: 'Claude', detail: base.detail, pos: base.pos, sentence: base.sentence, meaning: base.meaning, source: base.source })
      expect(shelf.get().records.notes.get(base.id)?.by).toBeUndefined()
    }
  })
  test('同一原形沿用原来的标记，意思和自动补全只取同一解释语言', () => {
    const original = find('瓜実顔')
    const draft = knownWord(shelf.get(), original.text)
    if (!draft?.sentence || draft.source.from !== 'book') throw new Error('应该有书里的词')
    shelf.run(addFavorite({ ...draft, explainLang: 'en', meaning: '', sentence: { ...draft.sentence, translation: '' }, own: { meaning: 'oval face' } }))
    const current = find(original.text)
    expect(current.id).toBe(original.id)
    expect(current.translation).toBe('')
    expect(current.meaning).toBe('oval face')
    const here = { id: draft.source.sentenceId, meaning: '瓜子脸' }
    expect(ownMeaning(shelf.get(), draft.id, here, 'en')).toBe('oval face')
    expect(ownMeaning(shelf.get(), draft.id, here, 'zh-Hans')).toBe('瓜子脸')
    expect(unfilled(shelf.get(), new Set(['yume'])).some((x) => x.id === draft.id)).toBe(false)
    expect(knownWord(shelf.get(), original.text, '', 'en')).toBeNull()
    const manual = draftOf(shelf.get(), { ...FORM, text: original.text, meaning: 'oval face' }, undefined, 'en')
    expect(manual).toMatchObject({ source: { from: 'own' }, explainLang: 'en', result: { explainLang: 'en' } })
    expect(draftOf(shelf.get(), { ...FORM, text: manual.text, meaning: 'oval' }, manual, 'ja').explainLang).toBe('en')
  })
  test.each([
    ['からい', 'つらい'],
    ['つらい', 'からい'],
  ])('先出现的是 %s 时，辛い的两种读音各自收藏、标记、保存笔记', (a, b) => {
    const words: Word[] = [a, b].map((reading, i) => ({ ...(shelf.sentence(0).words[0] as Word), at: [i * 3, i * 3 + 2], pos: 'ADJ', lemma: '辛い', lemmaReading: reading, reading, meaning: reading }))
    const book = { ...shelf.book(), sentences: [{ ...shelf.sentence(0), text: '辛い、辛い。', words }] }
    const library = indexLibrary([book])
    const drafts = words.map((w) => wordDraft(library, { book, index: 0 }, w))
    expect(drafts.map((d) => d.id)).toEqual([`word:ja:辛い:${a}`, `word:ja:辛い:${b}`])
    const [first, second] = drafts
    if (!first || !second) throw new Error('两条收藏')
    shelf.run(setNote({ favorite: first, text: a }))
    const marked = savedWords(shelf.get(), 'ja')
    expect(words.map((w) => wordSaved(marked, w))).toEqual([true, false])
    shelf.run(setNote({ favorite: second, text: b }))
    for (const draft of drafts) {
      const view = favoriteView({ library, records: shelf.get().records }, shelf.get().records.favorites.get(draft.id) as FavoriteRecord)
      expect(view.reading).toBe(draft.reading)
      expect(view.note).toBe(draft.reading)
      expect(view.line.filter((x) => x.mark)).toEqual([{ mark: true, text: '辛い' }])
    }
  })
  test('记着读音的收藏不用去全部的书里找；没有记读音的才找，找到的和以前一样', () => {
    const { library, records } = shelf.get()
    const kept = [...records.favorites.values()].find((f) => f.kind === 'word' && f.reading && f.source.from === 'book') as FavoriteRecord
    const searched: string[] = []
    const get = (key: string) => {
      searched.push(key)
      return library.words.get(key)
    }
    const watched = { ...library, words: { ...library.words, get } }
    expect(favoriteView({ library: watched, records }, kept).reading).toBe(kept.reading)
    expect(searched).toEqual([])
    expect(favoriteView({ library: watched, records }, { ...kept, reading: '' }).reading).toBe(kept.reading)
  })
  test('单词带着读音、意思和标出来的原句', () => {
    const v = find('瓜実顔')
    expect(v).toMatchObject({ kind: 'word', bookTitle: '夢十夜', reading: 'うりざねがお' })
    expect(v.meaning).not.toBe('')
    expect(v.line.find((s) => s.mark)?.text).toBe('瓜実顔')
    expect(v.tags.map((t) => t.name)).toEqual(['外貌'])
  })
  test('书移除以后，原句和译文还在，词也还标着', () => {
    const before = find('瓜実顔')
    shelf.run(removeBook({ bookId: 'yume' }))
    const after = find('瓜実顔')
    expect(after).toMatchObject({ place: null, book: null, bookTitle: '夢十夜', sentence: before.sentence, translation: before.translation })
    expect(after.line.find((s) => s.mark)?.text).toBe('瓜実顔')
  })
  test('书里的原文改了，旧版仍按原句读，不能跳到改后的另一句', () => {
    shelf.run(addFavorite(sentenceDraft({ book: shelf.book(), index: 0 })))
    const { id } = shelf.sentence(0)
    const undo = shelf.run(editSentence({ bookId: 'yume', sentenceId: id, texts: ['あんな夢を見た。'], translations: ['那样的梦。'], structure: '', words: [] }))
    expect(find('こんな夢を見た。').place).toBeNull()
    expect(find('こんな夢を見た。').meaning).not.toBe('那样的梦。')
    undo()
    expect(find('こんな夢を見た。').place?.index).toBe(0)
  })
})

describe('筛选', () => {
  const NONE: FavoriteFilter = { kind: 'all', bookId: '', tagId: '', from: '', by: '', query: '', order: 'recent' }
  const show = (f: Partial<FavoriteFilter>) => filterFavorites(all(), { ...NONE, ...f })
  test('按种类、书和标签', () => {
    expect(show({ kind: 'word' }).every((v) => v.kind === 'word')).toBe(true)
    expect(show({ bookId: 'oz' }).every((v) => v.book?.id === 'oz')).toBe(true)
    const tag = allTags(shelf.get().records)[0]?.id ?? ''
    expect(show({ tagId: tag }).length).toBeGreaterThan(0)
    expect(show({ kind: 'word' }).length + show({ kind: 'sentence' }).length + show({ kind: 'grammar' }).length).toBe(all().length)
  })
  test('原文、读音、意思、笔记、标签都能找', () => {
    shelf.run(setNote({ favorite: sentenceDraft({ book: shelf.book(), index: 0 }), text: '开头第一句' }))
    expect(show({ query: 'うりざね' }).map((v) => v.text)).toContain('瓜実顔')
    expect(show({ query: '第一句' })).toHaveLength(1)
    expect(show({ query: '外貌' }).length).toBeGreaterThan(0)
    expect(show({ query: '找不到的东西' })).toEqual([])
  })
  test('只看外面的 AI 存的', () => {
    shelf.run(addFavorite(sentenceDraft({ book: shelf.book(), index: 0 })))
    const mine = shelf.get().records.favorites.get(sentenceDraft({ book: shelf.book(), index: 0 }).id) as FavoriteRecord
    shelf.store.write([put('favorites', { ...mine, id: 'ai', by: 'Claude' }), put('notes', { id: 'ai', v: 1, updatedAt: 1, text: '一份', others: ['另一份'] })])
    expect(show({ by: 'Claude' }).map((v) => [v.id, v.notesDiffer])).toEqual([['ai', true]])
    expect(show({ by: 'ChatGPT' })).toEqual([])
    expect(show({}).filter((v) => v.notesDiffer)).toHaveLength(1)
  })
  test('只看自己加的、查询里存的；外面的 AI 存的不算自己加的', () => {
    const own = save({ text: '薔薇', meaning: '玫瑰' })
    const mine = shelf.get().records.favorites.get(own.id) as FavoriteRecord
    shelf.store.write([put('favorites', { ...mine, id: 'ai', by: 'Claude' }), put('favorites', { ...mine, id: 'asked', source: { from: 'lookup' } } as FavoriteRecord)])
    expect(show({ from: 'own' }).map((v) => v.id)).toEqual([own.id])
    expect(show({ from: 'lookup' }).map((v) => v.id)).toEqual(['asked'])
    expect(show({ from: 'own', query: '玫瑰' })).toHaveLength(1)
  })
  test('二十个词来自二十个句子、几本书，最近和最早都只看收藏的时间，正好反过来', () => {
    const one = [...shelf.get().records.favorites.values()].find((f) => f.kind === 'word') as FavoriteRecord
    const books = ['yume', 'oz', 'rashomon']
    const twenty = Array.from({ length: 20 }, (_, i) => ({ ...one, id: `w${i}`, text: `词${i}`, createdAt: 9e14 + i, source: { from: 'book', bookId: books[i % 3], sentenceId: `s${i}`, title: '' } }) as FavoriteRecord)
    shelf.store.write(twenty.map((f) => put('favorites', f)))
    const mine = (order: FavoriteFilter['order']) => show({ kind: 'word', order }).filter((v) => v.id.startsWith('w') && v.text.startsWith('词'))
    expect(mine('recent').map((v) => v.text)).toEqual(twenty.map((f) => f.text).reverse())
    expect(mine('oldest').map((v) => v.text)).toEqual(twenty.map((f) => f.text))
  })
  test('原句里才有的字也找得到这个词，看得出是在原句里', () => {
    const v = find('瓜実顔')
    const part = v.sentence.replace('瓜実顔', ' ').split(' ')[0]?.slice(0, 4) ?? ''
    expect(part).not.toBe('')
    expect(show({ kind: 'word', query: part }).map((x) => x.text)).toContain('瓜実顔')
    expect(favoriteMatch(v, part)).toBe('sentence')
  })
  test('按书里的顺序排时，前面的句子在前', () => {
    const places = show({ bookId: 'yume', order: 'book' }).map((v) => v.place?.index ?? -1)
    expect(places).toEqual([...places].sort((a, b) => a - b))
  })
})

describe('自己加的收藏', () => {
  test('书里有的词，直接用书里的原句和意思', () => {
    const draft = save({ text: ' 瓜実顔 ' })
    expect(isFromBook(draft)).toBe(true)
    expect(find('瓜実顔').place?.index).toBe(2)
    expect(draft.own).toEqual({})
  })
  test('自己写了不同的意思，就用自己的，书里的不动', () => {
    save({ text: '瓜実顔', meaning: '鹅蛋脸' })
    const v = find('瓜実顔')
    expect(v.meaning).toBe('鹅蛋脸')
    const { id = '' } = v.place?.book.sentences[v.place.index] ?? {}
    expect(ownMeaning(shelf.get(), v.id, { id, meaning: '书里的' })).toBe('鹅蛋脸')
    // 别的句子里意思可能不同，还是那一句自己的
    expect(ownMeaning(shelf.get(), v.id, { id: '别的句子', meaning: '书里的' })).toBe('书里的')
    expect(knownWord(shelf.get(), '瓜実顔')?.meaning).not.toBe('鹅蛋脸')
  })
  test('书里没有的词，带着自己写的例句', () => {
    const draft = save({ text: '蜻蛉', reading: 'とんぼ', meaning: '蜻蜓', example: '蜻蛉が飛ぶ。', translation: '蜻蜓飞。' })
    expect(isFromBook(draft)).toBe(false)
    expect(find('蜻蛉')).toMatchObject({ lang: 'ja', reading: 'とんぼ', meaning: '蜻蜓', sentence: '蜻蛉が飛ぶ。', translation: '蜻蜓飞。' })
    expect(find('蜻蛉').line).toEqual([{ text: '蜻蛉', mark: true }, { text: 'が飛ぶ。' }])
  })
  test('再打开编辑，填的都还在；换了例句，新的排在前面', () => {
    const draft = save({ text: '蜻蛉', meaning: '蜻蜓', example: '蜻蛉が飛ぶ。', translation: '蜻蜓飞。' })
    expect(formOf(shelf.get(), draft)).toMatchObject({ text: '蜻蛉', meaning: '蜻蜓', example: '蜻蛉が飛ぶ。', translation: '蜻蜓飞。' })
    const next = save({ text: '蜻蛉', meaning: '蜻蜓', example: '赤い蜻蛉。', translation: '红蜻蜓。' }, draft)
    expect(next.result?.senses?.map((s) => s.text)).toEqual(['赤い蜻蛉。', '蜻蛉が飛ぶ。'])
  })
  test('整句里的换行变成空格', () => {
    expect(save({ kind: 'sentence', text: 'Down,\n  down.', meaning: '往下。' })).toMatchObject({ kind: 'sentence', text: 'Down, down.', lang: 'en', sentence: null })
  })
  test('编辑书里收藏的词，只记下改过的那几样', () => {
    const v = find('瓜実顔')
    const { sample: _s, ...base } = v.record
    expect(draftOf(shelf.get(), { ...formOf(shelf.get(), base), meaning: v.meaning }, base).own).toEqual({})
    expect(draftOf(shelf.get(), { ...formOf(shelf.get(), base), reading: 'うりざね' }, base).own).toEqual({ reading: 'うりざね' })
  })
})

describe('正文里的记号', () => {
  test('收藏过的词，按语言分开', () => {
    expect(savedLemmas(shelf.get(), 'ja').has('瓜実顔')).toBe(true)
    expect(savedLemmas(shelf.get(), 'en').has('瓜実顔')).toBe(false)
  })
  test('写过笔记的句子，句尾有点；取消收藏就没有了', () => {
    const favorite = sentenceDraft({ book: shelf.book(), index: 7 })
    shelf.run(setNote({ favorite, text: '记一下' }))
    expect(notedSentences(shelf.get(), shelf.book()).has(shelf.sentence(7).id)).toBe(true)
    shelf.run(removeFavorites({ ids: [favorite.id] }))
    expect(notedSentences(shelf.get(), shelf.book()).has(shelf.sentence(7).id)).toBe(false)
  })
})

test('同一个词在书里读音不同时，用原形那一处的读音', () => {
  const entry = shelf.get().library.find('ja', '女')
  const place = entry?.places[0]
  if (!entry || !place) throw new Error('示例里没有这个词')
  expect(wordDraft(shelf.get().library, place, place.word)).toMatchObject({ text: '女', reading: 'おんな' })
})
test('几本书轮着来，不挤在一起', () => {
  expect(interleave(['a1', 'a2', 'a3', 'b1', 'c1', 'b2'], (x) => x[0] ?? '')).toEqual(['a1', 'b1', 'c1', 'a2', 'b2', 'a3'])
})
test('复制到表格：一条一行，内容里的制表符和换行去掉', () => {
  shelf.run(setNote({ favorite: sentenceDraft({ book: shelf.book(), index: 0 }), text: '第一行\n第\t二行' }))
  const rows = asTable(all()).split('\n')
  expect(rows).toHaveLength(all().length)
  expect(rows[0]).toContain('第一行 第 二行')
  expect(rows.every((r) => r.split('\t').length <= 6)).toBe(true)
})
