import { expect, test, vi } from 'vitest'
import { createFinder, readPassages } from './find.ts'
import type { Book } from './library.ts'

const pack = (chapter: string) => ({ chapter, version: 1, texts: ['abc'], words: { abc: [0] } })
const book = {
  id: 'book',
  chapters: [
    { id: 'c1', from: 0, done: true, count: 1 },
    { id: 'c2', from: 1, done: true, count: 1 },
  ],
  ids: ['c1-1', 'c2-1'],
  sentences: [],
} as unknown as Book

test('已读原句只匹配进度以内的原文、译文、原形、读音和释义，不重复', () => {
  const sentence = { id: 'c1-1', text: '澄んだ空。', translation: '晴朗的天空。', words: [{ lemma: '澄む', reading: 'すん', lemmaReading: 'すむ', meaning: '明澈' }] }
  const loaded = { ...book, sentences: [sentence, { ...sentence, id: 'c2-1' }] } as unknown as Book
  for (const q of ['澄ん', '晴朗', '澄む', 'すむ', 'すん', '明澈']) {
    expect(readPassages(loaded, 0, q).map((f) => f.id)).toEqual(['c1-1'])
  }
  expect(readPassages(loaded, -1, '空')).toEqual([])
  expect(readPassages(loaded, 1, '  ')).toEqual([])
  expect(readPassages(loaded, 1, '空')).toHaveLength(2)
})
test('未加载的原句按进度截断索引，不读取未读章，跳过已有正文', async () => {
  const loadFind = vi.fn(async () => ({ ...pack('c1'), texts: ['B', 'other'], words: { abc: [0, 1] } }))
  const finder = createFinder({ loadFind })
  const sparse = {
    ...book,
    chapters: [
      { ...book.chapters[0], count: 2 },
      { ...book.chapters[1], from: 2 },
    ],
    ids: ['c1-1', 'c1-2', 'c2-1'],
  } as Book
  expect(await finder.read(sparse, -1, 'B')).toEqual([])
  expect(loadFind).not.toHaveBeenCalled()
  expect((await finder.read(sparse, 0, 'b')).map((f) => f.id)).toEqual(['c1-1'])
  expect((await finder.read(sparse, 0, 'ABC')).map((f) => f.id)).toEqual(['c1-1'])
  expect((await finder.read(sparse, 1, 'abc')).map((f) => f.id)).toEqual(['c1-1', 'c1-2'])
  expect(await finder.read({ ...sparse, sentences: [{ id: 'c1-1' }] } as unknown as Book, 0, 'abc')).toEqual([])
  expect(loadFind).toHaveBeenCalledOnce()
})

test('查找索引同步抛错仍能继续其他章节，并把同一错误交给结果页', async () => {
  const error = new Error('content')
  const finder = createFinder({
    loadFind: (_, id) => {
      if (id === 'c1') throw error
      return Promise.resolve(pack(id))
    },
  })
  const failed = vi.fn()
  expect((await finder.text(book, 'abc', failed)).map((f) => f.id)).toEqual(['c2-1'])
  expect(failed).toHaveBeenCalledExactlyOnceWith(error)
})

test.each([null, 'broken'])('部分查找索引缺失或损坏 %s，保留其他章节，重试只重读失败项', async (error) => {
  let missing = true
  const loadFind = vi.fn(async (_: unknown, id: string) => {
    if (id === 'c1' && missing) {
      if (error) throw Error(error)
      return null
    }
    return pack(id)
  })
  const finder = createFinder({ loadFind })
  const failed = vi.fn()
  expect((await finder.text(book, 'abc', failed)).map((f) => f.id)).toEqual(['c2-1'])
  expect(failed).toHaveBeenCalledOnce()
  missing = false
  expect(await finder.word(book, 'abc', failed)).toHaveLength(2)
  expect(loadFind).toHaveBeenCalledTimes(3)
})

test('长书查找的缓存有上限，最近使用的索引可复用', async () => {
  const loadFind = vi.fn(async (_: unknown, id: string) => pack(id))
  const finder = createFinder({ loadFind })
  const get = (id: string) => finder.text({ ...book, id }, 'abc')
  for (let i = 0; i < 40; i++) await get(String(i))
  await get('39')
  expect(loadFind).toHaveBeenCalledTimes(80)
  await get('0')
  expect(loadFind).toHaveBeenCalledTimes(82)
})
