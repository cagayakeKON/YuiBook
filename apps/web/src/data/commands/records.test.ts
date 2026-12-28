import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, START, type TestShelf } from '../../testing/shelf.ts'
import {
  addFavorite,
  allFavorites,
  allTags,
  bookVolume,
  clearSampleFavorites,
  createTag,
  finishBook,
  isChanged,
  lookupHistory,
  openBook,
  percentOf,
  positionOf,
  recentBooks,
  rememberLookup,
  removeBook,
  removedSamples,
  removeFavorites,
  resetBook,
  restartBook,
  restoreSamples,
  saveFavorite,
  saveTags,
  sentenceDraft,
  setNote,
  setProgress,
  spineTitle,
  tagFavorites,
  tapWord,
  updateBook,
  volumeOf,
} from '../index.ts'
import { sampleRecord } from '../start.ts'

test('卷号识别、手动覆盖和隐藏', () => {
  for (const [title, volume] of [
    ['物語。４', '4'],
    ['物語 第十二卷', '12'],
    ['Story Vol. 6.5', '6.5'],
    ['物語 上巻', '上'],
    ['物語 下巻', '下'],
    ['物語 2026', ''],
    ['1984', ''],
    ['物語', ''],
  ] as const)
    expect(volumeOf(title)).toBe(volume)
  expect(volumeOf('物語 4', '6.5')).toBe('6.5')
  expect(volumeOf('物語 4', '-')).toBe('')
  expect(spineTitle('物語 第３巻', '3')).toBe('物語')
  expect(spineTitle('物語 第十二卷', '12')).toBe('物語')
  expect(spineTitle('Story Vol. 6.5', '6.5')).toBe('Story')
  expect(spineTitle('物語 4', '1')).toBe('物語 4')
  expect(spineTitle('1984', '')).toBe('1984')
})

let shelf: TestShelf
beforeEach(async () => {
  shelf = await openShelf()
})
const draft = (n = 9) => sentenceDraft({ book: shelf.book(), index: n })
const favorites = () => allFavorites(shelf.get())
const original = () => sampleRecord(shelf.index.books[0] as never)

describe('进度', () => {
  test('手动卷号优先，AI 可否决误识别，改名后旧结果失效', () => {
    const b = shelf.book()
    const book = { ...b, title: 'Catch 22', record: { ...b.record, volumeGuess: { title: 'Catch 22', value: '' } } }
    expect(bookVolume(book)).toBe('')
    expect(bookVolume(book, book.title, '3')).toBe('3')
    expect(bookVolume(book, '物語 第四巻')).toBe('4')
    expect(bookVolume({ ...book, record: { ...book.record, volumeGuess: { title: book.title, value: '6.5' } } })).toBe('6.5')
  })
  test('没读过是 -1，读到最后一句是 100%', () => {
    expect(positionOf(shelf.get(), shelf.book())).toBe(-1)
    shelf.run(finishBook({ bookId: 'yume' }))
    const position = positionOf(shelf.get(), shelf.book())
    expect(percentOf(shelf.book(), position)).toBe(100)
    shelf.run(restartBook({ bookId: 'yume' }))
    expect(percentOf(shelf.book(), positionOf(shelf.get(), shelf.book()))).toBe(0)
  })
  test('最近打开的排在最前面，没打开过的不算', () => {
    expect(recentBooks(shelf.get())).toEqual([])
    shelf.run(openBook({ bookId: 'oz' }))
    shelf.run(openBook({ bookId: 'neko' }))
    expect(recentBooks(shelf.get()).map((b) => b.id)).toEqual(['neko', 'oz'])
  })
  test('后台播放记下原句和事件时间，同一句只接收较新的进度', () => {
    const book = shelf.book()
    const sentenceId = 'c001-0003'
    const input = { bookId: 'yume', sentenceId, on: 'android' }
    // 后台先读到，随后才在前台写入。同步版本时间由命令层统一赋值。
    const at = START - 1000
    shelf.run(setProgress({ ...input, at }))
    const before = shelf.get().records.progress
    expect(before.get('yume')).toMatchObject({ sentenceId, anchorText: book.sentences[book.indexOf(sentenceId)]?.text, readAt: at, updatedAt: START + 1000, on: 'android' })
    shelf.run(setProgress({ ...input, at: at - 1 }))
    expect(shelf.get().records.progress).toBe(before)
    shelf.run(setProgress({ ...input, at: at + 1 }))
    expect(shelf.get().records.progress.get('yume')?.readAt).toBe(at + 1)
  })
  test('同一句不重复写', () => {
    shelf.run(setProgress({ bookId: 'yume', sentenceId: 'c001-0003' }))
    const before = shelf.get().records.progress
    shelf.run(setProgress({ bookId: 'yume', sentenceId: 'c001-0003' }))
    expect(shelf.get().records.progress).toBe(before)
  })
})

describe('书架', () => {
  test('移除以后收藏还在，放回来就接上', () => {
    const count = favorites().length
    shelf.run(removeBook({ bookId: 'yume' }))
    expect(favorites()).toHaveLength(count)
    expect(favorites().some((f) => f.book?.id === 'yume')).toBe(false)
    // 书名从收藏里自己带着的取
    expect(favorites().some((f) => f.bookTitle === '夢十夜')).toBe(true)
    expect(removedSamples(shelf.get())).toBe(1)

    shelf.run(restoreSamples({}))
    expect(favorites().some((f) => f.book?.id === 'yume')).toBe(true)
  })
  test('改过的示例书才算改过，恢复原样以后不算', () => {
    expect(isChanged(shelf.get(), original())).toBe(false)
    shelf.run(updateBook({ bookId: 'yume', title: '另一个名字', author: '' }))
    expect(isChanged(shelf.get(), original())).toBe(true)
    shelf.run(resetBook({ original: original() }))
    expect(isChanged(shelf.get(), original())).toBe(false)
  })
  test('没有给篇名时，篇名不变', () => {
    shelf.run(updateBook({ bookId: 'yume', title: '夢', author: '漱石' }))
    expect(shelf.book()).toMatchObject({ title: '夢', author: '漱石', section: '第一夜' })
  })
})

describe('收藏', () => {
  test('同一句收藏两次还是一条，第一次的时间不变', () => {
    shelf.run(addFavorite(draft()))
    const { size } = shelf.get().records.favorites
    const { createdAt } = shelf.get().records.favorites.get(draft().id) ?? {}
    shelf.run(addFavorite(draft()))
    expect(shelf.get().records.favorites.size).toBe(size)
    expect(shelf.get().records.favorites.get(draft().id)?.createdAt).toBe(createdAt)
  })
  test('写笔记时没收藏过，就顺便收藏', () => {
    shelf.run(setNote({ favorite: draft(), text: '记一下' }))
    expect(favorites()[0]).toMatchObject({ id: draft().id, note: '记一下' })
  })
  test('笔记清空就删掉，收藏留着', () => {
    shelf.run(setNote({ favorite: draft(), text: '记一下' }))
    shelf.run(setNote({ favorite: draft(), text: '  ' }))
    expect(shelf.get().records.notes.has(draft().id)).toBe(false)
    expect(shelf.get().records.favorites.has(draft().id)).toBe(true)
  })
  test('没收藏过又什么都没写，不留下东西', () => {
    const { size } = shelf.get().records.favorites
    shelf.run(setNote({ favorite: draft(), text: ' ' }))
    expect(shelf.get().records.favorites.size).toBe(size)
  })
  test('取消收藏时笔记一起去掉', () => {
    shelf.run(setNote({ favorite: draft(), text: '记一下' }))
    shelf.run(removeFavorites({ ids: [draft().id, '没有这条'] }))
    expect(shelf.get().records.notes.has(draft().id)).toBe(false)
  })
  test('在示例收藏上写过东西，清空示例时就留着', () => {
    const mine = favorites()[0]?.id ?? ''
    shelf.run(tagFavorites({ ids: [mine], add: ['sample-tag-0'], remove: [] }))
    shelf.run(clearSampleFavorites({}))
    expect(favorites().map((f) => f.id)).toEqual([mine])
  })
  test('自己收藏的不算示例，清空示例时留着', () => {
    shelf.run(addFavorite(draft()))
    shelf.run(clearSampleFavorites({}))
    expect(favorites().map((f) => f.id)).toEqual([draft().id])
  })
  test('改了内容换了编号，收藏的时间和笔记都跟过去', () => {
    shelf.run(setNote({ favorite: draft(9), text: '旧' }))
    const at = shelf.get().records.favorites.get(draft(9).id)?.createdAt
    shelf.run(saveFavorite({ favorite: draft(10), note: '新', replaces: draft(9).id }))
    expect(shelf.get().records.favorites.has(draft(9).id)).toBe(false)
    expect(shelf.get().records.notes.has(draft(9).id)).toBe(false)
    expect(shelf.get().records.favorites.get(draft(10).id)?.createdAt).toBe(at)
    expect(shelf.get().records.notes.get(draft(10).id)?.text).toBe('新')
  })
})

describe('标签', () => {
  const tagsOf = (id: string) =>
    favorites()
      .find((f) => f.id === id)
      ?.tags.map((t) => t.name)
  test('新建的排在最后，可以同时加到几条上', () => {
    const [a, b] = favorites().map((f) => f.id) as [string, string]
    shelf.run(createTag({ id: 'new', name: ' 天气 ', favorites: [a, b] }))
    expect(allTags(shelf.get().records).at(-1)?.name).toBe('天气')
    expect(tagsOf(a)).toContain('天气')
    expect(tagsOf(b)).toContain('天气')
  })
  test('空名字不行', () => {
    expect(() => shelf.run(createTag({ id: 'new', name: '  ' }))).toThrow()
  })
  test('加上和去掉可以一起做，不会重复', () => {
    const id = favorites()[0]?.id ?? ''
    shelf.run(tagFavorites({ ids: [id], add: ['sample-tag-0', 'sample-tag-1'], remove: [] }))
    shelf.run(tagFavorites({ ids: [id], add: ['sample-tag-1'], remove: ['sample-tag-0'] }))
    expect(tagsOf(id)).toEqual(['动作'])
  })
  test('删掉标签，收藏还在', () => {
    const count = favorites().length
    shelf.run(saveTags({ tags: [] }))
    expect(allTags(shelf.get().records)).toEqual([])
    expect(favorites()).toHaveLength(count)
    expect(favorites().every((f) => f.tags.length === 0)).toBe(true)
  })
  test('改成和别的标签同名，就并到一起，收藏跟着换过去', () => {
    const id = favorites()[0]?.id ?? ''
    shelf.run(tagFavorites({ ids: [id], add: ['sample-tag-0', 'sample-tag-1'], remove: [] }))
    shelf.run(saveTags({ tags: [{ id: 'sample-tag-1', name: '动作' }], merged: { 'sample-tag-0': 'sample-tag-1' } }))
    expect(shelf.get().records.favorites.get(id)?.tags).toEqual(['sample-tag-1'])
    // 只有旧标签的，也换成了新的
    expect([...shelf.get().records.favorites.values()].some((f) => f.tags.includes('sample-tag-0'))).toBe(false)
  })
})

describe('查过的', () => {
  const remember = (lemma: string) => shelf.run(rememberLookup({ lang: 'ja', query: lemma, meaning: '', ref: { type: 'word', lang: 'ja', lemma } }))
  test('同一个内容只留最近的一次，最近的在前', () => {
    for (const w of ['女', '髪', '女']) remember(w)
    expect(lookupHistory(shelf.get()).map((l) => l.query)).toEqual(['女', '髪'])
  })
  test('最多留 60 条，删掉最旧的', () => {
    for (let i = 0; i < 65; i++) shelf.run(rememberLookup({ lang: 'ja', query: `w${i}`, meaning: '', ref: { type: 'word', lang: 'ja', lemma: '女' } }))
    const left = lookupHistory(shelf.get()).map((l) => l.query)
    expect(left).toHaveLength(60)
    expect(left).not.toContain('w4')
    expect(left[0]).toBe('w64')
  })
  test('可以按内容或意思找', () => {
    remember('女')
    shelf.run(rememberLookup({ lang: 'ja', query: '髪', meaning: '头发', ref: { type: 'word', lang: 'ja', lemma: '髪' } }))
    expect(lookupHistory(shelf.get(), '头').map((l) => l.query)).toEqual(['髪'])
  })
  test('书移除以后，指着它的先不显示，放回来又有了', () => {
    shelf.run(rememberLookup({ lang: 'ja', query: '句子', meaning: '', ref: { type: 'sentence', bookId: 'yume', sentenceId: 'c001-0003' } }))
    shelf.run(removeBook({ bookId: 'yume' }))
    expect(lookupHistory(shelf.get())).toEqual([])
    shelf.run(restoreSamples({}))
    expect(lookupHistory(shelf.get())).toHaveLength(1)
  })
})

test('点过的词记着点了几次、最近一次在哪里', () => {
  const tap = (sentenceId: string) => shelf.run(tapWord({ lang: 'ja', lemma: '女', reading: 'おんな', bookId: 'yume', sentenceId }))
  tap('c001-0002')
  tap('c001-0003')
  expect([...shelf.get().records.words.values()]).toMatchObject([{ lemma: '女', count: 2, sentenceId: 'c001-0003' }])
})
