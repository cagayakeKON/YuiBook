import 'fake-indexeddb/auto'
import { explainKey, favoriteRecord, tokenHashOf } from '@yuibook/shared'
import { expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { connectCloud } from '../content/cloud.ts'
import { CONTENT_DB, Files } from '../content/files.ts'
import { createDataStore } from '../store.ts'
import { createCleanup } from './cleanup.ts'
import { holdPictures } from './pictures.ts'

const cacheKey = explainKey('a', 'en', { id: 'c001-0001', text: '雨', tokenHash: tokenHashOf([]) })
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
  await db.explains.put({ key: cacheKey } as never)
  return { db, store, clean, tell }
}
test('延后清理保留存盘重试提示，真正的清理错误只通知一次', async () => {
  diagnostics.open('cleanup')
  const { db, store, clean } = await setup()
  store.write([{ collection: 'books', id: 'a', record: { id: 'a', removedAt: 22 } as never }])
  vi.stubGlobal('navigator', {})
  const failed = vi.fn()
  const confirmed = vi.spyOn(store, 'confirmed').mockRejectedValueOnce(Error('storage.unsaved'))
  const problem = Error('private detail')
  const put = vi.spyOn(db.cleanup, 'put').mockImplementationOnce(() => {
    throw problem
  })
  try {
    diagnostics.report({ area: 'storage', code: 'storage.write', level: 'critical' })
    clean.defer('a', failed).discard()
    await vi.waitFor(() => expect(confirmed).toHaveBeenCalledOnce())
    expect(failed).not.toHaveBeenCalled()
    expect(diagnostics.notices.getState()).toMatchObject([{ code: 'storage.write' }])
    clean.defer('a', failed).discard()
    await vi.waitFor(() => expect(failed).toHaveBeenCalledExactlyOnceWith(problem))
    expect(JSON.parse(diagnostics.export()).events).toEqual([expect.objectContaining({ code: 'storage.write' })])
    expect(diagnostics.notices.getState()).toHaveLength(1)
    expect(await db.sounds.count()).toBe(3)
  } finally {
    put.mockRestore()
    confirmed.mockRestore()
    vi.unstubAllGlobals()
  }
})
test('浏览器同步拒绝跨页锁也走同一清理失败回调', async () => {
  const { store, clean } = await setup()
  store.write([{ collection: 'books', id: 'a', record: { id: 'a', removedAt: 22 } as never }])
  const reason = new DOMException('private detail', 'SecurityError')
  const failed = vi.fn()
  vi.stubGlobal('navigator', {
    locks: {
      request: () => {
        throw reason
      },
    },
  })
  try {
    clean.defer('a', failed).discard()
    await vi.waitFor(() => expect(failed).toHaveBeenCalledExactlyOnceWith(reason))
  } finally {
    vi.unstubAllGlobals()
  }
})
test('同一事务清理朗读和解释，保留其他书仍在引用的文件', async () => {
  const { db, clean, tell } = await setup()
  await clean.erase('a')
  expect(await db.files.toCollection().primaryKeys()).toEqual(['shared'])
  expect(await db.sounds.count()).toBe(1)
  expect(await db.explains.count()).toBe(0)
  expect(tell).toHaveBeenCalledWith({ put: [], gone: [cacheKey] })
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
test('清理范围在确认时扩大时不写入，再次确认只清理这一类和关联图片', async () => {
  const { db, clean } = await setup()
  await db.answers.put({ key: 'one', cost: 1, madeAt: 10 } as never)
  const scope = await clean.preview(null, 'explain')
  expect(scope).toMatchObject({ count: 1, cost: 1, pictures: 0 })
  await db.answers.put({ key: 'two', cost: 2, madeAt: 12 } as never)
  await db.files.put({ path: 'answers/two', data: 'image' })
  const changed = await clean.clear(null, 'explain', scope)
  expect(changed).toMatchObject({ count: 2, cost: 3, pictures: 1 })
  expect(await db.answers.count()).toBe(2)
  await clean.clear(null, 'explain', changed)
  expect(await db.answers.count()).toBe(0)
  expect(await db.files.get('answers/two')).toBeUndefined()
  expect(await db.explains.count()).toBe(1)
  expect(await db.sounds.count()).toBe(3)
})
test('确认期间同一条换了新的版本，即使数量不变也不清理', async () => {
  const { db, clean } = await setup()
  await db.explains.put({ key: cacheKey, madeAt: 1, cost: 1 } as never)
  const scope = await clean.preview('a', 'explain')
  await db.explains.put({ key: cacheKey, madeAt: 2, cost: 1 } as never)
  const changed = await clean.clear('a', 'explain', scope)
  expect(changed?.stamp).not.toBe(scope.stamp)
  expect(await db.explains.count()).toBe(1)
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

test('清查询缓存后次要出处仍能看图和完整解释，最后解除的撤销期也不清图', async () => {
  const { store, db, clean } = await setup()
  const path = 'answers/book-photo'
  const image = 'answer:' + path
  const text = '本日休業'
  const snapshot = { kind: 'sentence', query: text, meaning: '今天休息', lang: 'ja', note: '告示', origin: { image, text, index: 0, translation: '今天休息' }, parts: [{ text: '休業', lemma: '休業', meaning: '休息' }] }
  const id = 'one'
  const record = favoriteRecord.parse({ id, text, lang: 'ja', kind: 'sentence', source: { from: 'own' }, otherSources: [{ source: { from: 'lookup', image, index: 0 }, result: snapshot }], createdAt: 1, updatedAt: 1 })
  store.write([{ collection: 'favorites', id, record }])
  await db.files.bulkPut([
    { path, data: 'keep' },
    { path: 'answers/unused', data: 'discard' },
  ])
  await db.answers.put({ key: 'old', result: record.otherSources?.[0]?.result ?? null, talks: [], madeAt: 1, cost: 1, model: 'mock' })
  const scope = await clean.preview(null, 'explain')
  expect(scope.pictures).toBe(1)
  await clean.clear(null, 'explain', scope)
  expect(await db.answers.count()).toBe(0)
  expect(await db.files.get('answers/unused')).toBeUndefined()
  expect((await db.files.get(path))?.data).toBe('keep')
  expect(store.getState().records.favorites.get(id)?.otherSources?.[0]?.result).toMatchObject(snapshot)
  const release = holdPictures([record])
  try {
    store.write([{ collection: 'favorites', id, record: null }])
    await clean.clear(null, 'explain')
    expect((await db.files.get(path))?.data).toBe('keep')
  } finally {
    release()
  }
  await clean.clear(null, 'explain')
  expect(await db.files.get(path)).toBeUndefined()
})
