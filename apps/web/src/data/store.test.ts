import 'fake-indexeddb/auto'
import type { BookRecord, ExplainPack } from '@yuibook/shared'
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../diagnostics.ts'
import { readSample } from '../testing/shelf.ts'
import { createRunner } from './commands/core.ts'
import { createContentStore, type SampleIndex } from './content/index.ts'
import { type Change, type Database, emptyRecords, openDatabase, type Write } from './db/index.ts'
import { type ExplainRow, explainKey } from './explains/row.ts'
import { openBook, removeBook, removeFavorites, setProgress, tagFavorites, updateBook } from './index.ts'
import { resetSamples, sampleRecord } from './start.ts'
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

test('录音写入只在浏览器无法存储对象时改用字节，配额不足不重读整个文件', async () => {
  const files = createContentStore(crypto.randomUUID())
  const blob = new Blob(['recording'], { type: 'audio/mpeg' })
  const read = vi.spyOn(blob, 'arrayBuffer')
  const put = vi.spyOn(IDBObjectStore.prototype, 'put')
  try {
    const fail = (reason: string) =>
      put.mockImplementationOnce(() => {
        throw new DOMException('private detail', reason)
      })
    fail('QuotaExceededError')
    await expect(files.putFile('recording', blob)).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(read).not.toHaveBeenCalled()
    for (const name of ['UnknownError', 'DataCloneError']) {
      fail(name)
      await files.putFile('recording', blob)
      const back = await files.file('recording')
      expect(back?.type).toBe('audio/mpeg')
      expect(await back?.text()).toBe('recording')
    }
    expect(read).toHaveBeenCalledTimes(2)
  } finally {
    put.mockRestore()
    read.mockRestore()
  }
})

test('书架加载隔离单本异常，未到本机的目录不误报，日志不含正文', async () => {
  diagnostics.open('shelf')
  const store = createDataStore()
  store.write((await books()).slice(0, 3))
  const files = createContentStore(crypto.randomUUID(), readSample)
  const problem = Error('private book title')
  vi.spyOn(files, 'load').mockRejectedValueOnce(Error('content.missing')).mockRejectedValueOnce(problem)
  await store.loadContent(files)
  expect(store.getState().content.size).toBe(1)
  expect(JSON.parse(diagnostics.export()).events).toEqual([expect.objectContaining({ area: 'storage', code: 'storage.read' })])
  expect(diagnostics.export()).not.toContain('private book title')
  expect(diagnostics.notices.getState()).toHaveLength(0)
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
  test('正在打开时别的标签页又存了一条，打开以后也看得到', async () => {
    const db = await open()
    const store = createDataStore()
    const [first] = await books()
    await store.open({
      ...db,
      async load() {
        const before = await db.load()
        await db.save([{ ...first, base: null } as Change])
        return before
      },
    })
    expect([...store.getState().records.books.keys()]).toEqual([first?.id])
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
  const broken = (): Database => ({ load: async () => emptyRecords(), save: async () => Promise.reject(new Error('storage.write')), read: async () => [], onChange: () => () => undefined, close: async () => undefined })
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
  let inside: Write | null = null
  let notify: (w: Write) => void = () => undefined
  let finish: () => void = () => undefined
  const db: Database = {
    load: async () => emptyRecords(),
    save: () => new Promise((done) => (finish = done)),
    read: async () => (inside ? [inside] : []),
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
  inside = progress('自己')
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

describe('两个标签页，或者同步和用户同时在写', () => {
  const word = (id: string, change: object = {}): Write =>
    ({ collection: 'favorites', id, record: { id, v: 1, updatedAt: 1, kind: 'word', lang: 'ja', text: id, reading: '', meaning: '意思', detail: '', pos: 'X', sentence: null, source: { from: 'own' }, result: null, own: {}, tags: [], createdAt: 1, sample: false, ...change } }) as Write

  test('手里的不是最新的：存的时候和库里的合并，两边改的都在', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    store.write([word('女')])
    await store.settled()
    // 别处加了一个标签，这边还没有收到，就改了意思
    const [old] = await db.read([{ collection: 'favorites', id: '女' }])
    const seen = old?.record as never as object
    await db.save([{ ...word('女', { tags: ['天气'], updatedAt: 5 }), base: seen as never }])
    await db.save([{ ...word('女', { meaning: '女人', updatedAt: 6 }), base: seen as never }])
    const [now] = await db.read([{ collection: 'favorites', id: '女' }])
    expect(now?.record).toMatchObject({ meaning: '女人', tags: ['天气'], updatedAt: 6 })
    await vi.waitFor(() => expect(store.getState().records.favorites.get('女')).toMatchObject({ meaning: '女人', tags: ['天气'] }))
  })
  test('正在存的那几毫秒里收到别处的修改，不会丢', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    store.write([word('女')])
    await store.settled()
    const base = store.getState().records.favorites.get('女') ?? null
    store.write([word('女', { meaning: '女人', updatedAt: 6 })])
    void db.save([{ ...word('女', { tags: ['天气'], updatedAt: 7 }), base }])
    await store.settled()
    await vi.waitFor(() => expect(store.getState().records.favorites.get('女')).toMatchObject({ meaning: '女人', tags: ['天气'] }))
    expect((await db.load()).favorites.get('女')).toEqual(store.getState().records.favorites.get('女'))
  })
  test('删掉时写下时间，不留内容；内存里不混进 RxDB 自己的东西', async () => {
    const db = await open()
    const store = createDataStore()
    await store.open(db)
    const seen: Write[] = []
    db.onChange((w) => seen.push(w))
    store.write([word('女')])
    createRunner(store, () => 77)(removeFavorites({ ids: ['女'] }))
    await store.settled()
    expect(await db.read([{ collection: 'favorites', id: '女' }])).toEqual([{ collection: 'favorites', id: '女', record: null, at: 77 }])
    expect(seen.at(-1)).toEqual({ collection: 'favorites', id: '女', record: null, at: 77 })
    expect(Object.keys(seen[0]?.record ?? {}).filter((k) => k.startsWith('_'))).toEqual([])
  })
  test('来晚了的旧消息不会盖掉新的', async () => {
    let notify: (w: Write) => void = () => undefined
    const newest = word('女', { meaning: '新的', updatedAt: 9 })
    const db: Database = {
      load: async () => ({ ...emptyRecords(), favorites: new Map([['女', newest.record]]) }) as never,
      save: async () => undefined,
      read: async () => [newest],
      onChange(listener) {
        notify = listener
        return () => undefined
      },
      close: async () => undefined,
    }
    const store = createDataStore()
    await store.open(db)
    notify(word('女', { meaning: '旧的', updatedAt: 3 }))
    await Promise.resolve()
    expect(store.getState().records.favorites.get('女')).toMatchObject({ meaning: '新的' })
  })
  test('上一次没有存进去，下一次把两次改的一起存', async () => {
    const real = await open()
    let broken = false
    const db: Database = { ...real, save: (c) => (broken ? Promise.reject(new Error('storage.write')) : real.save(c)) }
    const store = createDataStore()
    await store.open(db)
    store.write([word('女')])
    await store.settled()
    broken = true
    store.write([word('女', { tags: ['天气'], updatedAt: 5 })])
    await store.settled()
    broken = false
    store.write([word('女', { tags: ['天气'], meaning: '女人', updatedAt: 6 })])
    await store.settled()
    expect((await real.load()).favorites.get('女')).toMatchObject({ tags: ['天气'], meaning: '女人' })
  })
  test('两个标签页同时改同一条的不同地方，最后一样，都没有丢', async () => {
    // 同一个页面里不能把同一套数据打开两次，所以两边共用一个数据库；真的两个标签页在 e2e 里试
    const db = await open()
    const [a, b] = await Promise.all(
      [1000, 2000].map(async (now) => {
        const store = createDataStore()
        await store.open(db)
        return { store, run: createRunner(store, () => now) }
      }),
    )
    if (!a || !b) throw new Error('没有打开')
    a.store.write([word('女')])
    await a.store.settled()
    await vi.waitFor(() => expect(b.store.getState().records.favorites.has('女')).toBe(true))
    a.run(tagFavorites({ ids: ['女'], add: ['甲'], remove: [] }))
    b.run(tagFavorites({ ids: ['女'], add: ['乙'], remove: [] }))
    await Promise.all([a.store.settled(), b.store.settled()])
    for (const t of [a, b]) await vi.waitFor(() => expect([...(t.store.getState().records.favorites.get('女')?.tags ?? [])].sort()).toEqual(['乙', '甲']))
  })
})

test('以前的示例收藏写着安装的时间，改成 0；用户动过的不改', async () => {
  const store = createDataStore()
  const sample = (id: string, updatedAt: number, isSample = true): Write => ({ collection: 'favorites', id, record: { id, updatedAt, sample: isSample } }) as never
  const note = (id: string, updatedAt: number): Write => ({ collection: 'notes', id, record: { id, v: 1, updatedAt, text: '写的' } })
  const tag = (n: number, updatedAt: number): Write => ({ collection: 'tags', id: `sample-tag-${n}`, record: { id: `sample-tag-${n}`, v: 1, updatedAt, name: `${n}`, order: n } })
  store.write([sample('甲', 500), sample('乙', 900, false), note('甲', 500), note('乙', 900), tag(0, 500), tag(1, 900)])
  store.write(resetSamples(store.getState().records))
  const { favorites, notes, tags } = store.getState().records
  expect([...favorites.values(), ...notes.values(), ...tags.values()].map((r) => [r.id, r.updatedAt])).toEqual([
    ['甲', 0],
    ['乙', 900],
    ['甲', 0],
    ['乙', 900],
    ['sample-tag-0', 0],
    ['sample-tag-1', 900],
  ])
  expect(resetSamples(store.getState().records)).toEqual([])
})

test('队列空闲不等于保存成功，重试会保留失败的记录和删除操作', async () => {
  const db = await open()
  const store = createDataStore()
  await store.open(db)
  store.write(await books())
  await store.settled()
  vi.spyOn(db, 'save').mockRejectedValueOnce(new Error('full'))
  store.write([{ collection: 'books', id: 'oz', record: null, at: 555 }])
  await store.settled()
  const warn = vi.fn()
  const unsubscribe = store.onSaveError(warn)
  expect(warn).toHaveBeenCalledTimes(1)
  await expect(store.confirmed()).rejects.toThrow('storage.unsaved')
  expect(warn).toHaveBeenCalledTimes(2)
  unsubscribe()
  await store.look([{ collection: 'books', id: 'oz' }])
  expect(store.getState().records.books.has('oz')).toBe(false)
  await store.retrySave()
  await store.confirmed()
  expect(await db.read([{ collection: 'books', id: 'oz' }])).toEqual([{ collection: 'books', id: 'oz', record: null, at: 555 }])
})

describe('切换单本书的解释语言', () => {
  async function setup() {
    const store = createDataStore()
    const id = 'yume'
    store.write((await books()).filter((w) => w.id === id))
    const book = () => store.getState().library.book(id)
    const switchTo = (explainLang: string) => store.write([{ collection: 'books', id, record: { ...(store.getState().records.books.get(id) as BookRecord), explainLang } }])
    const wait = Promise.withResolvers<void>()
    const reading = Promise.withResolvers<void>()
    let fail = true
    const files = createContentStore(crypto.randomUUID(), async (path) => {
      const lang = path.match(/\/explain\/(en|ja)\//)?.[1]
      if (!lang) return readSample(path)
      if (lang === 'en') {
        reading.resolve()
        await wait.promise
      } else if (fail) throw Error('content.missing')
      const pack = (await readSample(path.replace(`${lang}/`, 'zh-Hans/'))) as ExplainPack
      return { ...pack, sentences: pack.sentences.map((s) => ({ ...s, translation: lang })) }
    })
    await store.loadContent(files)
    const s = book()?.sentences[0]
    if (!s) throw Error('示例书没有载入')
    const row = (native: string): ExplainRow => ({ key: explainKey(id, native, s), native, bookId: id, sentenceId: s.id, text: s.text, tokenHash: s.tokenHash, translation: `AI-${native}`, words: [], grammar: [], phrases: [], structure: '', model: 'test', prompt: 1, flex: false, cost: 0, madeAt: 1 })
    return {
      store,
      id,
      book,
      switchTo,
      row,
      files,
      wait,
      reading,
      restore: () => {
        fail = false
      },
    }
  }
  test('切换后同步隐藏旧解释，返回原语言时重读，旧的读取和旧 AI 结果不会覆盖当前语言', async () => {
    const { store, id, book, switchTo, row, wait, reading } = await setup()
    const original = book()?.sentences[0]
    switchTo('en')
    expect(book()?.explanationState).toBe('loading')
    expect(book()?.sentences[0]).toMatchObject({ translation: '', text: original?.text })
    const old = store.retryExplanations(id)
    await reading.promise
    switchTo('zh-Hans')
    await store.retryExplanations(id)
    store.applyExplains({ put: [row('en')], gone: [] })
    wait.resolve()
    await old
    expect(book()?.explanationState).toBeUndefined()
    expect(book()?.sentences[0]).toEqual(original)
  })
  test('读取失败不等于还没解释，重试只重读当前语言，读取中到达的 AI 结果保留', async () => {
    const { store, id, book, switchTo, row, restore } = await setup()
    switchTo('ja')
    await store.retryExplanations(id)
    expect(book()?.explanationState).toBe('failed')
    expect(book()?.sentences[0]?.translation).toBe('')
    restore()
    const retry = store.retryExplanations(id)
    expect(book()?.explanationState).toBe('loading')
    store.applyExplains({ put: [row('ja')], gone: [] })
    await retry
    expect(book()?.explanationState).toBeUndefined()
    expect(book()?.sentences[0]?.translation).toBe('AI-ja')
    expect(book()?.sentences[1]?.translation).toBe('ja')
  })
  test('按章加载时切换语言，沿用已读正文，解释只展示当前语言', async () => {
    const { store, id, book, switchTo, files, wait, reading, restore } = await setup()
    const c = book()?.chapters[0]
    if (!c) throw Error('书里没有第一章')
    store.setContent([[id, { outline: { version: 1, parser: 1, pictures: true, chapters: [{ id: c.id, title: '', kind: 'body', done: true, characters: 1, ruby: 0, images: 0, seconds: Array(c.count).fill(1) }] }, text: [], explain: [], timing: {} }]])
    switchTo('en')
    const loaded = store.loadChapters(files, id, [c.id])
    await reading.promise
    restore()
    switchTo('ja')
    wait.resolve()
    await loaded
    expect(book()?.sentences[0]?.translation).toBe('ja')
    expect(book()?.explanationState).toBeUndefined()
  })
})

test('长书翻章时只保留近期和当前阅读的章，旧章能重新加载', async () => {
  const store = createDataStore()
  const chapters = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, title: '', kind: 'body' as const, done: true, characters: 1, ruby: 0, images: 0, seconds: [] }))
  const [sample] = await books()
  store.write([sample as Write])
  const id = sample?.id ?? ''
  store.setContent([[id, { outline: { version: 1, parser: 1, pictures: true, chapters }, text: [], explain: [], timing: {} }]])
  const files = createContentStore('long-test', readSample)
  const load = vi.spyOn(files, 'loadChapters').mockImplementation(async (book, ids) => ({ explainLang: book.explainLang, text: ids.map((chapter) => ({ version: 1, title: '', kind: 'body', chapter, sentences: [] })), rows: Object.fromEntries(ids.map((x) => [x, []])), explain: [] }))
  for (const c of chapters) await store.loadChapters(files, id, [c.id])
  const now = store.getState().content.get(id)
  expect(now?.text.length).toBeLessThanOrEqual(12)
  expect(Object.keys(now?.rows ?? {})).toHaveLength(now?.text.length ?? 0)
  await store.loadChapters(files, id, ['c0'])
  expect(load).toHaveBeenCalledTimes(41)
})
