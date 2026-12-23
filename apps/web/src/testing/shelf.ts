import { readFile } from 'node:fs/promises'
import type { BookRecord } from '@yuibook/shared'
import { type Call, createRunner, type Undo } from '../data/commands/core.ts'
import { createContentStore, type SampleIndex } from '../data/content/index.ts'
import type { Book, Sentence } from '../data/library.ts'
import { sampleFavorites, sampleRecord } from '../data/start.ts'
import { createDataStore, type DataState } from '../data/store.ts'

export const readSample = async (path: string): Promise<unknown> => JSON.parse(await readFile(new URL(`../../public/samples/${path}`, import.meta.url), 'utf8'))

/** 测试用的时间从这里开始，每执行一次命令过一秒 */
export const START = Date.UTC(2026, 0, 1)

/** 放好六本示例书和示例收藏的书架，和第一次打开应用时一样 */
export async function openShelf({ favorites = true } = {}) {
  const store = createDataStore()
  const index = (await readSample('index.json')) as SampleIndex
  store.write(index.books.map((b, i) => ({ collection: 'books', id: b.id, record: sampleRecord(b, i) as BookRecord })))
  await store.loadContent(createContentStore('test', readSample))
  if (favorites) store.write(sampleFavorites(index, store.getState().library, START))
  let now = START
  let id = 0
  const runner = createRunner(
    store,
    () => (now += 1000),
    () => `id-${++id}`,
  )
  const get = (): DataState => store.getState()
  const book = (bookId = 'yume'): Book => {
    const found = get().library.book(bookId)
    if (!found) throw new Error(`没有这本书：${bookId}`)
    return found
  }
  return {
    store,
    index,
    get,
    book,
    run: (call: Call): Undo => runner(call),
    sentence(n: number, bookId = 'yume'): Sentence {
      const s = book(bookId).sentences[n]
      if (!s) throw new Error(`没有第 ${n} 句`)
      return s
    },
    /** 示例书一次全部读进来，每一句都在 */
    all: (bookId = 'yume'): Sentence[] => book(bookId).sentences.filter((s) => s !== undefined),
    texts: (bookId = 'yume') => book(bookId).sentences.map((s) => s?.text),
  }
}
export type TestShelf = Awaited<ReturnType<typeof openShelf>>
