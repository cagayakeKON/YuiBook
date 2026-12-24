import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { connectCloud } from '../content/cloud.ts'
import { CONTENT_DB, Files } from '../content/files.ts'
import { createDataStore } from '../store.ts'
import { createCleanup } from './cleanup.ts'

async function setup() {
  const store = createDataStore()
  const db = new Files(crypto.randomUUID())
  const tell = vi.fn()
  const clean = createCleanup(store, tell, db)
  await db.sounds.bulkPut([
    { key: 's/a/1', file: 'voice' },
    { key: 's/a/2', file: 'shared' },
    { key: 's/b/1', file: 'shared' },
  ] as never)
  await db.files.bulkPut([
    { path: 'voice', data: 1 },
    { path: 'shared', data: 2 },
  ])
  await db.explains.put({ key: 'a/en/1' } as never)
  return { db, store, clean, tell }
}
test('同一事务清理朗读和解释，保留其他书仍在引用的文件', async () => {
  const { db, clean, tell } = await setup()
  await clean.erase('a')
  expect(await db.files.toCollection().primaryKeys()).toEqual(['shared'])
  expect(await db.sounds.count()).toBe(1)
  expect(await db.explains.count()).toBe(0)
  expect(tell).toHaveBeenCalledWith({ put: [], gone: ['a/en/1'] })
})
test('另一个标签页删除朗读后不能继续命中内存，单词和其他书不受影响', async () => {
  const { soundTable, cleanup } = await import('../index.ts')
  const { sounds } = await import('../../engine/speech/index.ts')
  const { wordWanted, sentenceWanted } = await import('../../engine/speech/key.ts')
  const sentence = (id: string) => sentenceWanted({ id, lang: { code: 'ja' } }, { text: '雪。', id: 'c001-0001', words: [] }, 'Kore')
  const a = sentence('a'),
    b = sentence('ab'),
    word = wordWanted({ text: '雪', lang: 'ja' }, 'Kore')
  for (const wanted of [a, b, word]) {
    const { key, file, lang, voice, text } = wanted
    await soundTable.put({ key, file, lang, voice, text, model: 'sample', from: 0, to: 1, uses: 0, madeAt: 1, cost: 0, input: 0, output: 0 }, new Uint8Array(16))
    expect(await sounds.find(wanted)).not.toBeNull()
  }
  const other = new Files(CONTENT_DB)
  const page = createCleanup(createDataStore(), vi.fn(), other)
  try {
    const anotherAccount = await setup()
    await anotherAccount.clean.clear('a', 'speech')
    await page.clear('a', 'explain')
    expect(sounds.ready(a)).not.toBeNull()
    await page.clear('a', 'speech')
    expect(await soundTable.get(a.key)).toBeUndefined()
    await vi.waitFor(() => expect(sounds.ready(a)).toBeNull())
    expect(await sounds.find(a)).toBeNull()
    expect(sounds.ready(b)).not.toBeNull()
    expect(sounds.ready(word)).not.toBeNull()
    await page.clear(null, 'speech')
    await vi.waitFor(() => expect(sounds.ready(word)).toBeNull())
    expect(sounds.ready(b)).not.toBeNull()
    await cleanup.clear('ab', 'speech')
    expect(sounds.ready(b)).toBeNull()
  } finally {
    other.close()
  }
})
test('中途某一张表写失败，所有表仍保持原状', async () => {
  const { db, clean, tell } = await setup()
  const cleared = vi.fn()
  clean.onSpeechCleared(cleared)
  const fail = vi.spyOn(db.explains, 'bulkDelete').mockImplementationOnce(() => {
    throw Error('full')
  })
  try {
    await expect(clean.erase('a')).rejects.toThrow('full')
  } finally {
    fail.mockRestore()
  }
  expect(await db.files.count()).toBe(2)
  expect(await db.sounds.count()).toBe(3)
  expect(await db.explains.count()).toBe(1)
  expect(tell).not.toHaveBeenCalled()
  expect(cleared).not.toHaveBeenCalled()
})

test('任务离开撤销历史后清理，撤销或在另一页重新放回的书保留付费内容', async () => {
  const { db, store, clean } = await setup()
  const cleared = vi.fn()
  clean.onSpeechCleared(cleared)
  const history: Promise<unknown>[] = []
  const request = vi.fn((_: string, options: unknown, callback?: (l: object) => Promise<void>) => {
    const pending = callback ? callback({}) : (options as () => Promise<void>)()
    history.push(pending)
    return pending
  })
  vi.stubGlobal('navigator', { locks: { request } })
  try {
    const change = (removedAt: number | null) => store.write([{ collection: 'books', id: 'a', record: { id: 'a', removedAt } as never }])
    expect(() => clean.defer('a', vi.fn())).toThrow()
    change(10)
    const first = clean.defer('a', vi.fn())
    first.cancel()
    await Promise.all(history)
    expect(await db.cleanup.count()).toBe(0)
    expect(await db.sounds.count()).toBe(3)
    await db.cleanup.put({ bookId: 'a', removedAt: 10 })
    change(null)
    await clean.resume()
    expect(await db.sounds.count()).toBe(3)
    expect(cleared).not.toHaveBeenCalled()
    change(12)
    const last = clean.defer('a', vi.fn())
    last.discard()
    await Promise.all(history)
    expect(await db.sounds.count()).toBe(1)
    expect(cleared).toHaveBeenCalledExactlyOnceWith('s/a/')
  } finally {
    vi.unstubAllGlobals()
  }
})
test('按类别清理时其他类别、其它书和未关联文件不受影响', async () => {
  const { db, clean } = await setup()
  await db.answers.put({ key: 'q' } as never)
  await db.files.put({ path: 'answers/image', data: 'image' })
  await clean.clear(null, 'explain')
  expect(await db.answers.count()).toBe(0)
  expect(await db.files.get('answers/image')).toBeUndefined()
  await clean.clear('a', 'speech')
  expect(await db.explains.count()).toBe(1)
  await clean.clear('a', 'explain')
  expect(await db.explains.count()).toBe(0)
  await clean.clear(null, 'speech')
  expect(await db.sounds.count()).toBe(1)
})

test('浏览器不支持跨页加锁时仍能撤销，不自动清除别页留下的付费内容', async () => {
  const { db, store, clean } = await setup()
  vi.stubGlobal('navigator', {})
  try {
    store.write([{ collection: 'books', id: 'a', record: { id: 'a', removedAt: 22 } as never }])
    await db.cleanup.put({ bookId: 'a', removedAt: 22 })
    await clean.resume()
    expect(await db.sounds.count()).toBe(3)
    const first = clean.defer('a', vi.fn())
    first.cancel()
    expect(await db.sounds.count()).toBe(3)
    clean.defer('a', vi.fn()).discard()
    await vi.waitFor(async () => expect(await db.sounds.count()).toBe(1))
  } finally {
    vi.unstubAllGlobals()
  }
})

test('删除前无法确认其他设备上的记录时保留待清理项和内容，重开可继续', async () => {
  const { db, store, clean } = await setup()
  vi.stubGlobal('navigator', { locks: { request: vi.fn((_: string, _options: unknown, fn: (lock: object) => Promise<void>) => fn({})) } })
  store.write([{ collection: 'books', id: 'a', record: { id: 'a', removedAt: 22 } as never }])
  await db.cleanup.put({ bookId: 'a', removedAt: 22 })
  const files = {
    need: async () => {},
    has: () => false,
    under: () => [],
    listen: async () => null,
    freshen: async () => {},
    forCleanup: async () => {
      throw Error('offline')
    },
  }
  connectCloud(files)
  try {
    await expect(clean.resume()).rejects.toThrow('offline')
    expect(await db.sounds.count()).toBe(3)
    expect(await db.cleanup.count()).toBe(1)
    connectCloud(null)
    await clean.resume()
    expect(await db.cleanup.count()).toBe(0)
    expect(await db.sounds.count()).toBe(1)
  } finally {
    vi.unstubAllGlobals()
    connectCloud(null)
  }
})
