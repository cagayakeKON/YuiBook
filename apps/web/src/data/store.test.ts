import 'fake-indexeddb/auto'
import type { BookRecord } from '@yuibook/shared'
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { readSample } from '../testing/shelf.ts'
import { createRunner } from './commands/core.ts'
import { createContentStore, type SampleIndex } from './content/index.ts'
import { type Database, emptyRecords, openDatabase, type Write } from './db/index.ts'
import { openBook, removeBook, setProgress, updateBook } from './index.ts'
import { sampleRecord } from './start.ts'
import { createDataStore } from './store.ts'

const books = async (): Promise<Write[]> => ((await readSample('index.json')) as SampleIndex).books.map((b, i) => ({ collection: 'books' as const, id: b.id, record: sampleRecord(b, i) as BookRecord }))
let count = 0
const opened: Database[] = []
async function open(name = `t${++count}`) {
  const db = await openDatabase(name, getRxStorageMemory())
  opened.push(db)
  return db
}
afterEach(async () => {
  for (const db of opened.splice(0)) await db.close()
})

describe('存盘', () => {
  test('写进去的，重新打开都在', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    store.write(await books())
    const run = createRunner(store, () => 1000)
    run(openBook({ bookId: 'yume' }))
    run(setProgress({ bookId: 'yume', sentenceId: 'c001-0005' }))
    run(removeBook({ bookId: 'oz' }))
    await store.settled()

    const again = createDataStore()
    await again.open(db)
    expect(again.getState().records.books.size).toBe(6)
    expect(again.getState().records.progress.get('yume')).toMatchObject({ sentenceId: 'c001-0005', openedAt: 1000 })
    expect(again.getState().records.books.get('oz')?.removedAt).toBe(1000)
  })
  test('撤销也存下来：新加的那条没有了', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    const undo = createRunner(store)(openBook({ bookId: 'yume' }))
    undo()
    await store.settled()
    expect((await db.load()).progress.size).toBe(0)
  })
  test('删掉以后同一个编号还能再写', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    const run = createRunner(store, () => 5)
    run(openBook({ bookId: 'yume' }))()
    run(openBook({ bookId: 'yume' }))
    await store.settled()
    expect((await db.load()).progress.get('yume')?.openedAt).toBe(5)
  })
  test('连着点很多下，存盘的顺序不乱', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    const run = createRunner(store, () => 1)
    for (let i = 1; i <= 30; i++) run(setProgress({ bookId: 'yume', sentenceId: `s${i}` }))
    await store.settled()
    expect((await db.load()).progress.get('yume')?.sentenceId).toBe('s30')
    expect(store.getState().records.progress.get('yume')?.sentenceId).toBe('s30')
  })
  test('看不懂的字段原样留着', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    const [first] = await books()
    store.write([{ ...first, record: { ...first?.record, future: { a: 1 } } } as Write])
    createRunner(store)(updateBook({ bookId: 'yume', title: '改过', author: '' }))
    await store.settled()
    expect((await db.load()).books.get('yume')).toMatchObject({ title: '改过', future: { a: 1 } })
  })
})

describe('存不进去的时候', () => {
  const broken = (): Database => ({ load: async () => emptyRecords(), save: async () => Promise.reject(new Error('storage.write')), onChange: () => () => undefined, close: async () => undefined })
  test('通知画面，已经改的还看得到', async () => {
    const store = createDataStore()
    await store.open(broken())
    const failed = vi.fn()
    const stop = store.onSaveError(failed)
    createRunner(store)(openBook({ bookId: 'yume' }))
    await store.settled()
    expect(failed).toHaveBeenCalledOnce()
    expect(store.getState().records.progress.has('yume')).toBe(true)

    stop()
    createRunner(store)(openBook({ bookId: 'yume' }))
    await store.settled()
    expect(failed).toHaveBeenCalledOnce()
  })
})

test('别处改了数据，这里马上看得到；自己正在写的不被旧值冲掉', async () => {
  let notify: (w: Write) => void = () => undefined
  let finish: () => void = () => undefined
  const db: Database = {
    load: async () => emptyRecords(),
    save: () => new Promise((done) => (finish = done)),
    onChange(listener) {
      notify = listener
      return () => undefined
    },
    close: async () => undefined,
  }
  const store = createDataStore()
  await store.open(db)
  const progress = (sentenceId: string): Write => ({ collection: 'progress', id: 'yume', record: { id: 'yume', v: 1, updatedAt: 1, openedAt: 1, sentenceId } })

  notify(progress('别处'))
  expect(store.getState().records.progress.get('yume')?.sentenceId).toBe('别处')

  store.write([progress('自己')])
  notify(progress('旧的'))
  expect(store.getState().records.progress.get('yume')?.sentenceId).toBe('自己')

  await Promise.resolve()
  finish()
  await store.settled()
  notify(progress('后来的'))
  expect(store.getState().records.progress.get('yume')?.sentenceId).toBe('后来的')
})

test('一本书的内容读不出来，别的书照样能看', async () => {
  const store = createDataStore()
  store.write(await books())
  const files = createContentStore('broken', async (path) => {
    if (path.startsWith('yume/text')) throw new Error('content.missing')
    return readSample(path)
  })
  await store.loadContent(files)
  expect(store.getState().library.books.map((b) => b.id)).toEqual(['rasho', 'ginga', 'neko', 'oz', 'alice'])
})
