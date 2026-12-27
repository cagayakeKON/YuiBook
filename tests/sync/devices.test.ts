import 'fake-indexeddb/auto'
import { type CollectionName, explainVersion, pulled, pushed, quoteBudgetKey, quoteLineKey, RECORD_MAX, recordSchemas, sourceKey, sourcesOf, tokenHashOf } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Device, joined, type Server, startServer } from '../../apps/server/src/testing/device.ts'
import { CLAUDE, Outside } from '../../apps/server/src/testing/outside.ts'
import { createRunner, drop, put } from '../../apps/web/src/data/commands/core.ts'
import { createContentStore } from '../../apps/web/src/data/content/index.ts'
import { openDatabase, type Write } from '../../apps/web/src/data/db/index.ts'
import { addFavorite, changeSettings, editSentence, removeFavorites, removeSource, setNote, setProgress, tagFavorites, updateBook } from '../../apps/web/src/data/index.ts'
import { createDataStore } from '../../apps/web/src/data/store.ts'
import { createSync } from '../../apps/web/src/data/sync/engine.ts'
import { ServerTrouble } from '../../apps/web/src/data/sync/server.ts'
import { createSyncTable } from '../../apps/web/src/data/sync/table.ts'
import { arrival } from '../../apps/web/src/features/favorites/arrivals.ts'
import { getRxStorageMemory } from '../../apps/web/src/testing/storage.ts'
import { memoryDb } from './memory.ts'

/**
 * 真的服务器、真的接口。每个测试里先开的那一台用真的本机数据库，别的用内存里的：
 * RxDB 的免费版一共只能同时开 13 个集合，一台就用 10 个。
 */
let server: Server
let count = 0
const closing: (() => Promise<void>)[] = []
beforeEach(async () => {
  server = await startServer()
})
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
  server.db.close()
})
const EMAIL = 'yui@example.com'
async function open(who: Device, initial?: () => 'ja' | 'en') {
  const name = `sync${++count}`
  const db = closing.length ? memoryDb() : await openDatabase(name, getRxStorageMemory())
  const store = createDataStore()
  await store.open(db)
  let online = true
  const ask = async (method: string, path: string, body?: unknown) => {
    if (!online) throw new ServerTrouble('offline')
    const got = await who.send(method, path, body)
    if (got.status !== 200) throw new ServerTrouble(got.body.problem)
    return got.body
  }
  const sync = createSync(
    db,
    createSyncTable(name),
    {
      pull: async (epoch, after) => pulled.parse(await ask('GET', `/api/sync/pull?after=${after}${epoch ? `&epoch=${epoch}` : ''}`)),
      push: async (epoch, changes) => pushed.parse(await ask('POST', '/api/sync/push', { epoch, changes })),
    },
    initial,
  )
  closing.push(async () => {
    sync.stop()
    await db.close()
  })
  const write = (...writes: Write[]) => store.write(writes)
  return {
    who,
    db,
    store,
    sync,
    write,
    run: createRunner(store),
    offline: (off: boolean) => {
      online = !off
    },
    /** 存好、同步、再等画面跟上 */
    async meet(pull = true) {
      await store.settled()
      await sync.run(pull)
      await new Promise((r) => setTimeout(r, 20))
    },
    get: <K extends CollectionName>(collection: K, id: string) => store.getState().records[collection].get(id),
  }
}
const favorite = (id: string, text: string, more = {}) => put('favorites', recordSchemas.favorites.parse({ id, updatedAt: Date.now(), kind: 'word', lang: 'ja', text, source: { from: 'own' }, createdAt: 1, ...more }))
const draft = (id: string, text: string) => ({ id, kind: 'word' as const, lang: 'ja', text, source: { from: 'own' as const } })
async function two() {
  const ipad = await open(await joined(server, EMAIL))
  const phone = await open(new Device(server, 'iphone'))
  await phone.who.signIn(EMAIL)
  return [ipad, phone] as const
}

describe('两台设备', () => {
  test('同一句离线各改一种母语，联网及撤销换语言后两份手改都保留，已经打开的章节也跟着换', async () => {
    const [ipad, phone] = await two()
    const bookId = 'novel'
    const chapter = 'c001'
    const sentenceId = 'c001-0001'
    const text = '夢。'
    ipad.write(put('books', recordSchemas.books.parse({ id: bookId, updatedAt: 1, title: '夢', lang: 'ja', explainLang: 'zh-Hans', chapters: [chapter], look: { seed: ['#000', null, null], shape: 'arch' }, cover: { kind: 'title', image: '' }, addedAt: 1 })))
    await ipad.meet()
    await phone.meet()
    const devices = [ipad, phone]
    for (const d of devices) {
      const files = createContentStore(crypto.randomUUID())
      await files.put(`books/${bookId}/outline.json`, { version: 1, parser: 1, pictures: true, chapters: [{ id: chapter, title: '', kind: 'body', done: true, characters: 2, images: 0, seconds: [1], explainVersions: [explainVersion({ text, tokenHash: tokenHashOf([]) })] }] })
      await files.put(`books/${bookId}/text/${chapter}.json`, { version: 1, chapter, sentences: [{ id: sentenceId, paragraph: 0, text, words: [], tokenHash: tokenHashOf([]) }] })
      await d.store.loadContent(files)
      await d.store.loadChapters(files, bookId, [chapter])
    }
    const edit = (translation: string) => editSentence({ bookId, sentenceId, texts: [text], translations: [translation], structure: '', words: [] })
    ipad.run(edit('梦。'))
    const undo = phone.run(updateBook({ bookId, explainLang: 'en' }))
    await phone.store.retryExplanations(bookId)
    phone.run(edit('Dream.'))
    await phone.meet()
    await ipad.meet()
    await phone.meet()
    const check = async (translation: string) => {
      for (const d of devices) {
        await d.store.retryExplanations(bookId)
        const book = d.store.getState().library.book(bookId)
        expect(book?.explanationState).toBeUndefined()
        expect(book?.sentences[0]?.translation).toBe(translation)
        expect([...d.store.getState().records.edits.values()][0]?.pieces[0]).toMatchObject({ translation: '梦。', byNative: { en: { translation: 'Dream.' } } })
      }
    }
    await check('Dream.')
    undo()
    await phone.meet()
    await ipad.meet()
    await check('梦。')
  })
  test('账号先保留第一台的母语，另一系统语言不覆盖；之后两边都可修改', async () => {
    const ipad = await open(await joined(server, EMAIL), () => 'ja')
    await ipad.meet()
    expect(ipad.get('settings', 'all')?.values.nativeLang).toBe('ja')
    const phone = await open(new Device(server, 'iphone'), () => 'en')
    await phone.who.signIn(EMAIL)
    await phone.meet()
    expect(phone.get('settings', 'all')?.values.nativeLang).toBe('ja')
    phone.write(put('settings', { id: 'all', v: 1, updatedAt: 100, values: { nativeLang: 'en' } }))
    await phone.meet()
    await ipad.meet()
    expect(ipad.get('settings', 'all')?.values.nativeLang).toBe('en')
  })
  test('旧账号首次从新设备登录沿用中文', async () => {
    const ipad = await open(await joined(server, EMAIL))
    ipad.write(favorite('first', '女'))
    await ipad.meet()
    const phone = await open(new Device(server, 'iphone'), () => 'ja')
    await phone.who.signIn(EMAIL)
    await phone.meet()
    expect(phone.get('settings', 'all')?.values.nativeLang).toBe('zh-Hans')
  })
  test('没登录时的收藏，登录后还在，另一台也看得到；没有改过的不再传', async () => {
    const [ipad, phone] = await two()
    ipad.write(favorite('w1', '女'), favorite('w2', '雪'))
    await ipad.meet()
    await phone.meet()
    expect([...phone.store.getState().records.favorites.keys()].sort()).toEqual(['w1', 'w2'])
    expect(await ipad.sync.waiting()).toBe(0)
    expect(await phone.sync.waiting()).toBe(0)
    const top = ipad.sync.seen()
    await ipad.meet()
    await phone.meet()
    expect(phone.sync.seen()).toBe(top)
  })
  test('两边离线各改一样，联网后两样都在，画面也跟着变', async () => {
    const [ipad, phone] = await two()
    ipad.write(favorite('w', '女', { meaning: '原来' }), put('tags', { id: 't', v: 1, updatedAt: 1, name: '小说', order: 0 }))
    await ipad.meet()
    await phone.meet()
    ipad.offline(true)
    ipad.run(setNote({ favorite: draft('w', '女'), text: 'iPad 上写的' }))
    phone.run(tagFavorites({ ids: ['w'], add: ['t'], remove: [] }))
    await expect(ipad.meet()).rejects.toThrow('offline')
    expect(await ipad.sync.waiting()).toBeGreaterThan(0)
    await phone.meet()
    ipad.offline(false)
    await ipad.meet()
    await phone.meet()
    for (const d of [ipad, phone]) {
      expect(d.get('favorites', 'w')?.tags).toEqual(['t'])
      expect(d.get('notes', 'w')?.text).toBe('iPad 上写的')
      expect(await d.sync.waiting()).toBe(0)
    }
  })
  test('一台删了，后来才上线的那台也没有了，不会把它带回来', async () => {
    const [ipad, phone] = await two()
    ipad.write(favorite('w', '女'))
    await ipad.meet()
    await phone.meet()
    ipad.run(removeFavorites({ ids: ['w'] }))
    await ipad.meet()
    await phone.meet()
    expect(phone.get('favorites', 'w')).toBeUndefined()
    await phone.meet()
    await ipad.meet()
    expect(ipad.get('favorites', 'w')).toBeUndefined()
  })
  test('新的设备上自带示例：别处删掉的示例和示例笔记，不会又冒出来', async () => {
    const [ipad, phone] = await two()
    const sample = [favorite('s', '例', { updatedAt: 0, sample: true }), put('notes', { id: 's', v: 1, updatedAt: 0, text: '示例笔记' })]
    ipad.write(...sample)
    await ipad.meet()
    ipad.run(removeFavorites({ ids: ['s'] }))
    await ipad.meet()
    phone.write(...sample)
    await phone.meet()
    await ipad.meet()
    for (const d of [ipad, phone]) {
      expect(d.get('favorites', 's')).toBeUndefined()
      expect(d.get('notes', 's')).toBeUndefined()
    }
  })
  test('同时改同一条：先交的在，后交的合并进去，不会互相盖掉', async () => {
    const [ipad, phone] = await two()
    ipad.write(put('notes', { id: 'n', v: 1, updatedAt: 1, text: '原来' }))
    await ipad.meet()
    await phone.meet()
    ipad.write(put('notes', { id: 'n', v: 1, updatedAt: Date.now(), text: '甲' }))
    phone.write(put('notes', { id: 'n', v: 1, updatedAt: Date.now() + 5, text: '乙' }))
    await Promise.all([ipad.meet(false), phone.meet(false)])
    await ipad.meet()
    await phone.meet()
    await ipad.meet()
    expect(ipad.get('notes', 'n')).toEqual(phone.get('notes', 'n'))
    const { text, others = [] } = ipad.get('notes', 'n') ?? { text: '' }
    expect([text, ...others].sort()).toEqual(['乙', '甲'])
  })
  test('撤销同步过的修改，另一台也跟着撤销；那边后来改的不动', async () => {
    const [ipad, phone] = await two()
    ipad.write(favorite('w', '女', { meaning: '原来' }))
    await ipad.meet()
    await phone.meet()
    const undo = ipad.run(setProgress({ bookId: 'yume', sentenceId: 'c001-0003' }))
    await ipad.meet()
    await phone.meet()
    expect(phone.get('progress', 'yume')?.sentenceId).toBe('c001-0003')
    undo()
    await ipad.meet()
    await phone.meet()
    expect(phone.get('progress', 'yume')).toBeUndefined()
  })
  test('说得出从服务器来了什么，自己写的不算', async () => {
    const [ipad, phone] = await two()
    const came: string[] = []
    phone.sync.onArrive((writes) => came.push(...writes.map((w) => `${w.collection}/${w.id}`)))
    phone.run(setProgress({ bookId: 'oz', sentenceId: 'c001-0001' }))
    await phone.meet()
    expect(came).toEqual([])
    ipad.run(setProgress({ bookId: 'yume', sentenceId: 'c001-0003' }))
    await ipad.meet()
    await phone.meet()
    expect(came).toEqual(['progress/yume'])
  })
})

describe('出了别的事', () => {
  test('换一个账号，看不到也不会混', async () => {
    const [ipad] = await two()
    ipad.write(favorite('w', '女'))
    await ipad.meet()
    const other = await open(await joined(server, 'other@example.com'))
    await other.meet()
    expect(other.store.getState().records.favorites.size).toBe(0)
  })
  test('服务器从旧的备份恢复：后来的修改不丢，删掉的也不回来', async () => {
    const [ipad, phone] = await two()
    ipad.write(favorite('old', '旧'), favorite('gone', '删'))
    await ipad.meet()
    await phone.meet()
    const backup = server.db.prepare('SELECT * FROM records').all() as Record<string, unknown>[]
    ipad.write(favorite('new', '新'), drop('favorites', 'gone'))
    await ipad.meet()
    // 放回旧的那一份，再换一个编号
    server.db.exec('DELETE FROM records')
    for (const r of backup) server.db.prepare('INSERT INTO records (account, collection, id, seq, at, body) VALUES (@account, @collection, @id, @seq, @at, @body)').run(r)
    server.db.exec("UPDATE facts SET value = 'restored' WHERE name = 'epoch'")
    const { createApp } = await import('../../apps/server/src/app.ts')
    const { URL_HERE } = await import('../../apps/server/src/testing/device.ts')
    Object.assign(server, await createApp(server.db, { url: URL_HERE, secret: 's'.repeat(40), data: server.data, space: 1e9, behindProxy: true, appSites: [], trustedOrigins: [] }))
    await phone.meet()
    await ipad.meet()
    await phone.meet()
    for (const d of [ipad, phone]) expect([...d.store.getState().records.favorites.keys()].sort()).toEqual(['new', 'old'])
  })
  test('旧备份中有写过笔记的收藏，后来删掉的笔记和收藏在两台都不会复活', async () => {
    const [ipad, phone] = await two()
    ipad.run(setNote({ favorite: draft('gone', '删'), text: '旧笔记' }))
    await ipad.meet()
    await phone.meet()
    const backup = server.db.prepare('SELECT * FROM records').all() as Record<string, unknown>[]
    ipad.run(removeFavorites({ ids: ['gone'] }))
    await ipad.meet()
    server.db.exec('DELETE FROM records')
    for (const r of backup) server.db.prepare('INSERT INTO records (account, collection, id, seq, at, body) VALUES (@account, @collection, @id, @seq, @at, @body)').run(r)
    server.db.exec("UPDATE facts SET value = 'restored' WHERE name = 'epoch'")

    // 已经同步过删除的设备先来，仍有旧笔记的设备后到。
    await ipad.meet()
    await phone.meet()
    await ipad.meet()
    for (const d of [ipad, phone]) {
      expect(d.get('notes', 'gone')).toBeUndefined()
      expect(d.get('favorites', 'gone')).toBeUndefined()
      expect(await d.sync.waiting()).toBe(0)
    }
  })
  test('旧备份早于上次同步，保留之后离线删除的笔记和离线修改设置时没动的主题', async () => {
    const [ipad, phone] = await two()
    const note = (text: string) => setNote({ favorite: draft('w', '女'), text })
    const settings = (updatedAt: number, theme: string, voice: string) => put('settings', { id: 'prefs', v: 1, updatedAt, values: { theme, voice } })
    ipad.run(note('旧'))
    ipad.write(settings(1, 'light', 'a'))
    await ipad.meet()
    const backup = server.db.prepare('SELECT * FROM records').all() as Record<string, unknown>[]
    ipad.run(note('新'))
    ipad.write(settings(2, 'dark', 'a'))
    await ipad.meet()
    await phone.meet()
    ipad.run(removeFavorites({ ids: ['w'] }))
    ipad.write(settings(3, 'dark', 'b'))
    server.db.exec("DELETE FROM records; UPDATE facts SET value = 'restored' WHERE name = 'epoch'")
    for (const r of backup) server.db.prepare('INSERT INTO records (account, collection, id, seq, at, body) VALUES (@account, @collection, @id, @seq, @at, @body)').run(r)
    await ipad.meet()
    await phone.meet()
    await ipad.meet()
    for (const d of [ipad, phone]) {
      expect.soft(d.get('notes', 'w')).toBeUndefined()
      expect.soft(d.get('favorites', 'w')).toBeUndefined()
      expect.soft(d.get('settings', 'prefs')?.values).toEqual({ theme: 'dark', voice: 'b' })
      expect(await d.sync.waiting()).toBe(0)
    }
  })
  test('从空备份恢复后，保留已同步的删除，让拿着旧笔记的设备也能删掉', async () => {
    const [ipad, phone] = await two()
    ipad.run(setNote({ favorite: draft('gone', '删'), text: '旧笔记' }))
    await ipad.meet()
    await phone.meet()
    ipad.run(removeFavorites({ ids: ['gone'] }))
    await ipad.meet()
    server.db.exec("DELETE FROM records; UPDATE facts SET value = 'restored' WHERE name = 'epoch'")
    await ipad.meet()
    await phone.meet()
    await ipad.meet()
    for (const d of [ipad, phone]) {
      expect(d.get('notes', 'gone')).toBeUndefined()
      expect(d.get('favorites', 'gone')).toBeUndefined()
    }
  })
  test('比这个应用新的格式：不显示，也不会被旧的盖掉', async () => {
    const [ipad, phone] = await two()
    ipad.write(put('notes', { id: 'n', v: 1, updatedAt: 1, text: '原来' }))
    await ipad.meet()
    await phone.meet()
    const { body } = await phone.who.send('GET', '/api/sync/pull?after=0')
    const future = { id: 'n', v: 2, updatedAt: 9, blocks: ['新的写法'] }
    await phone.who.send('POST', '/api/sync/push', { epoch: body.epoch, changes: [{ collection: 'notes', id: 'n', seq: 1, at: 9, record: future }] })
    ipad.write(put('notes', { id: 'n', v: 1, updatedAt: Date.now(), text: '旧应用改的' }))
    await ipad.meet()
    expect((await phone.who.send('GET', '/api/sync/pull?after=1')).body.changes).toMatchObject([{ record: future }])
    expect(ipad.get('notes', 'n')?.text).toBe('旧应用改的')
  })
  test('外面的 AI 存的单词，到了每台设备上，写着是谁存的；传来的时候说一声', async () => {
    const [ipad, phone] = await two()
    await ipad.meet()
    const claude = new Outside(server, 'Claude', CLAUDE)
    await claude.connect(ipad.who)
    const said: Write[][] = []
    const quiet = ipad.sync.onArrive((writes) => said.push(writes))
    await claude.use('favorites_add', { items: [{ language: 'ja', text: '蜻蛉', reading: 'とんぼ', meaning: '蜻蜓' }] })
    for (const d of [ipad, phone]) {
      await d.meet()
      expect([...d.store.getState().records.favorites.values()]).toMatchObject([{ text: '蜻蛉', meaning: '蜻蜓', by: 'Claude' }])
    }
    expect(arrival(said.flat(), null, Date.now())).toMatchObject({ by: 'Claude', count: 1, words: true })
    // 再同步一次，没有新的，不再说
    said.length = 0
    await ipad.meet()
    expect(said).toEqual([])
    quiet()
    // 在一台上撤销，另一台也没有了
    const { changes } = (await ipad.who.send('GET', '/api/apps')).body
    await ipad.who.send('POST', `/api/apps/changes/${changes[0].id}/undo`, {})
    for (const d of [ipad, phone]) {
      await d.meet()
      expect(d.store.getState().records.favorites.size).toBe(0)
    }
  })
  test('旧的应用存的，少了后来加的一项：读的时候用默认值补上，看不懂的项留着，也不会因此再传一遍', async () => {
    const [ipad, phone] = await two()
    const { body } = await phone.who.send('GET', '/api/sync/pull?after=0')
    const record = { id: 'w', v: 1, updatedAt: 9, createdAt: 9, kind: 'word', lang: 'ja', text: '女', source: { from: 'own', shelf: '以后才有的' }, mood: '以后才有的' }
    await phone.who.send('POST', '/api/sync/push', { epoch: body.epoch, changes: [{ collection: 'favorites', id: 'w', seq: 0, at: 9, record }] })
    await ipad.meet()
    expect(ipad.get('favorites', 'w')).toEqual({ ...recordSchemas.favorites.parse(record), source: record.source, mood: record.mood })
    expect(await ipad.sync.waiting()).toBe(0)
    await ipad.meet()
    expect((await phone.who.send('GET', '/api/sync/pull?after=0')).body.changes).toMatchObject([{ seq: 1, record }])
  })
  test('上一次刚存好就被关掉，画面没有赶上：再同步时补到画面上', async () => {
    const [, phone] = await two()
    phone.write(favorite('w', '女'))
    await phone.meet()
    const db = memoryDb()
    const store = createDataStore()
    await store.open(db)
    const late = createSync(db, createSyncTable('late'), {
      pull: async (_, after) => pulled.parse((await phone.who.send('GET', `/api/sync/pull?after=${after}`)).body),
      push: async () => Promise.reject(new Error('不该交')),
    })
    // 库里有了，但这个画面没有听到
    const { changes } = pulled.parse((await phone.who.send('GET', '/api/sync/pull?after=0')).body)
    const deaf = createDataStore()
    await deaf.open({ ...db, onChange: () => () => undefined })
    await db.save(changes.map((c) => ({ ...c, base: null }) as never))
    expect(deaf.getState().records.favorites.size).toBe(0)
    late.onArrive((_, already) => void deaf.look(already))
    await late.run()
    await expect.poll(() => deaf.getState().records.favorites.get('w')?.text).toBe('女')
    late.stop()
  })
  test('太大的留在本机，别的照样同步', async () => {
    const [ipad, phone] = await two()
    ipad.write(put('notes', { id: 'big', v: 1, updatedAt: 1, text: '字'.repeat(RECORD_MAX / 2) }), put('notes', { id: 'small', v: 1, updatedAt: 1, text: '小' }))
    await ipad.meet()
    expect(ipad.sync.held()).toBe(1)
    await phone.meet()
    expect([...phone.store.getState().records.notes.keys()]).toEqual(['small'])
    expect(ipad.get('notes', 'big')).toBeDefined()
  })
  test('本机的记录丢了、同步的记号还在：放回来，不当成删掉', async () => {
    const [ipad, phone] = await two()
    const values = { nativeLang: 'ja', voice: 'Kore' }
    ipad.write(favorite('w', '女'), put('settings', { id: 'all', v: 1, updatedAt: 1, values }))
    await ipad.meet()
    const table = createSyncTable(`sync${count - 1}`)
    const empty = memoryDb()
    const again = createSync(empty, table, { pull: async (epoch, after) => pulled.parse((await ipad.who.send('GET', `/api/sync/pull?after=${after}&epoch=${epoch}`)).body), push: async () => Promise.reject(new Error('不该交')) }, () => 'en')
    await again.run()
    expect((await empty.load()).favorites.has('w')).toBe(true)
    expect((await empty.load()).settings.get('all')?.values).toEqual(values)
    await phone.meet()
    expect(phone.get('favorites', 'w')).toBeDefined()
  })
  test('被退出的设备：说要重新登录，改的都留着，登录以后接着交', async () => {
    const [ipad, phone] = await two()
    await phone.meet()
    phone.write(favorite('w', '女'))
    await phone.store.settled()
    phone.who.cookies.clear()
    await expect(phone.sync.run()).rejects.toThrow('signedOut')
    expect(await phone.sync.waiting()).toBe(1)
    await phone.who.signIn(EMAIL)
    await phone.meet()
    await ipad.meet()
    expect(ipad.get('favorites', 'w')?.text).toBe('女')
  })
})

for (const reverse of [false, true])
  test('同句两地离线收藏，第三台接收完整内容，删除再撤销保留新笔记和标签 ' + reverse, async () => {
    const [ipad, phone] = await two()
    const text = '花が咲いた。'
    const book = { ...draft('combined', text), kind: 'sentence' as const, source: { from: 'book' as const, bookId: 'one', title: '第一本', sentenceId: 'a' }, sentence: { text, translation: '花开了。' }, meaning: '花开了。' }
    const picture = {
      ...book,
      meaning: 'Flowers bloomed.',
      explainLang: 'en',
      source: { from: 'lookup' as const, image: 'answer:answers/test', index: 1 },
      result: { lang: 'ja', kind: 'sentence' as const, explainLang: 'en', query: text, meaning: 'Flowers bloomed.', note: 'past tense', syntax: [{ text, role: 'clause', target: 0 }] },
    }
    ipad.run(addFavorite(book))
    phone.run(addFavorite(picture))
    const [first, other] = reverse ? [phone, ipad] : [ipad, phone]
    await first.meet()
    await other.meet()
    await first.meet()
    for (const client of [first, other]) {
      const f = recordSchemas.favorites.parse(client.get('favorites', 'combined'))
      expect(sourcesOf(f).map(sourceKey).sort()).toEqual([sourceKey(book), sourceKey(picture)].sort())
      expect(sourcesOf(f).find((s) => s.explainLang === 'en')?.result?.syntax?.[0]?.role).toBe('clause')
    }
    const saved = recordSchemas.favorites.parse(first.get('favorites', 'combined'))
    const undo = first.run(removeSource({ id: saved.id, key: sourceKey(book), updatedAt: saved.updatedAt }))
    await first.meet()
    await other.meet()
    other.run(setNote({ favorite: picture, text: '别处写的' }))
    other.write(put('tags', { id: 'new', name: '花', order: 0, v: 1, updatedAt: 1 }))
    other.run(tagFavorites({ ids: ['combined'], add: ['new'], remove: [] }))
    await other.meet()
    await first.meet()
    undo()
    await first.meet()
    const third = await open(new Device(server))
    await third.who.signIn(EMAIL)
    await third.meet()
    const restored = recordSchemas.favorites.parse(third.get('favorites', 'combined'))
    expect(sourcesOf(restored)).toHaveLength(2)
    expect(restored.tags).toEqual(['new'])
    expect(third.get('notes', 'combined')?.text).toBe('别处写的')
  })
test('书摘结果与计数进入同一账号的另两台设备，设备开关不在记录中', async () => {
  const [a, b] = await two()
  const ask = () => ({ bookId: 'one', level: 1, max: 5 })
  const requests = await Promise.all([a, b].map((d) => d.who.send('POST', '/api/sync/quotes/reserve', ask())))
  expect(requests.filter((x) => x.body.granted)).toHaveLength(1)
  const place = quoteLineKey('one', 1)
  a.run(changeSettings({ place, values: { text: '这里是书摘。', index: 5 } }))
  await a.meet()
  const c = await open(new Device(server))
  await c.who.signIn(EMAIL)
  for (const d of [b, c]) {
    await d.meet()
    expect(d.get('settings', quoteBudgetKey('one'))?.values).toEqual({ high: 1, count: 1 })
    expect(d.get('settings', place)?.values).toEqual({ text: '这里是书摘。', index: 5 })
  }
})
