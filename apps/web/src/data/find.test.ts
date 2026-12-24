import { expect, test, vi } from 'vitest'
import { createFinder } from './find.ts'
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
