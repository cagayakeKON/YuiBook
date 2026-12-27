import 'fake-indexeddb/auto'
import { type BookRecord, bookRecord, editId, type TextPack, tokenHashOf } from '@yuibook/shared'
import { afterEach, expect, test, vi } from 'vitest'
import { diagnostics } from '../diagnostics.ts'
import { shelve } from '../testing/book.ts'
import { lineOf } from '../testing/explain.ts'
import { findCloudBooks, syncPorts } from './cloudBooks.ts'
import { connectCloud } from './content/cloud.ts'
import { CONTENT_DB, Files } from './content/files.ts'
import { contentStore, dataStore, editSentence, explainKey, explainTable, finder, getData, loadChapters, run, setProgress } from './index.ts'
import { createCloudTable } from './sync/cloudTable.ts'
import { createFileSync } from './sync/files.ts'
import { forgetBook } from './sync/index.ts'

const audio = { id: 'user1', name: 'one.mp3', file: 'audio/1.mp3', duration: 20 }
const timing = { version: 1, chapter: 'c001', duration: 20, starts: { 'c001-0002': 3 }, ends: { 'c001-0002': 4 } }
const original = dataStore.getState()
const book = (id: string, more: Partial<BookRecord> = {}) => {
  const record = bookRecord.parse({ id, updatedAt: 0, addedAt: 0, lang: 'ja', title: id, explainLang: 'zh-Hans', chapters: ['c001'], look: { seed: ['#123456', null, null], shape: 'round' }, cover: { kind: 'art' }, audio, ...more })
  dataStore.write([{ collection: 'books', id, record }])
}
const remote = (paths: string[], need: (files: readonly string[]) => Promise<void>) => {
  connectCloud({ need, under: (key) => paths.filter((p) => p.startsWith(key)), has: (path) => paths.includes(path), listen: async () => null, freshen: async () => undefined })
}
afterEach(() => {
  vi.restoreAllMocks()
  connectCloud(null)
  dataStore.setState(original)
})

test('同步锁已运行删除操作后才报超时，不能强占锁再做一遍', async () => {
  const timeout = new DOMException('timeout', 'TimeoutError')
  const request = vi.fn(async (_name: string, _options: unknown, work: () => Promise<void>) => {
    await Promise.allSettled([work()])
    throw timeout
  })
  vi.stubGlobal('navigator', { locks: { request } })
  try {
    await expect(forgetBook('gone', vi.fn())).rejects.toBe(timeout)
    expect(request).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('同一故障影响两本云书的预取，记录一次且不阻断后续同步', async () => {
  diagnostics.open('prefetch')
  for (const id of ['one', 'two']) book(id, { audio: null })
  const need = vi.fn().mockRejectedValue(Error('private title'))
  remote(['books/one/outline.json', 'books/two/outline.json'], need)
  await findCloudBooks()
  expect(need).toHaveBeenCalledTimes(2)
  expect(JSON.parse(diagnostics.export()).events).toEqual([expect.objectContaining({ area: 'sync', code: 'sync.failed' })])
  expect(diagnostics.notices.getState()).toHaveLength(0)
  need.mockResolvedValue(undefined)
  await findCloudBooks()
  expect(need).toHaveBeenCalledTimes(4)
})

test('图片下载失败保留原异常给阅读页，没有图片才返回空值', async () => {
  const reason = Error('private detail')
  remote(['books/one/assets/image'], async () => {
    throw reason
  })
  await expect(contentStore.imageUrl('one', 'image')).rejects.toBe(reason)
  await expect(contentStore.imageUrl('one', 'none')).resolves.toBeNull()
})

test('同步文件清单打开失败不能当成空清单，下次按需获取可重试', async () => {
  const table = createCloudTable(crypto.randomUUID())
  const db = new Files(crypto.randomUUID())
  const remote = { pull: vi.fn(), save: vi.fn(), drop: vi.fn(), putPart: vi.fn(), getPart: vi.fn() }
  const sync = createFileSync(db, table, remote, { ...syncPorts, onArrive: vi.fn(), onChange: vi.fn() })
  const failure = Error('storage.read')
  const read = vi.spyOn(table, 'files').mockRejectedValueOnce(failure).mockRejectedValueOnce(failure)
  const wanted = ['books/a/audio/1']
  try {
    await expect(sync.open()).rejects.toBe(failure)
    await expect(sync.need(wanted)).rejects.toBe(failure)
    await Promise.all([sync.need(wanted), sync.need(wanted)])
    await sync.need(wanted)
    expect(read).toHaveBeenCalledTimes(3)
    expect(remote.getPart).not.toHaveBeenCalled()
  } finally {
    table.close()
    db.close()
  }
})

test('已移除的书、旧录音和语音缓存不会被当成正在使用的文件', () => {
  book('here')
  book('old', { removedAt: 123 })
  expect(['here', 'old', 'miss'].map(syncPorts.isLive)).toEqual([true, false, false])
  expect(syncPorts.nameOf('books/here/audio/1.mp3')).toBe('one.mp3')
  expect(syncPorts.nameOf('other')).toBeUndefined()
  for (const path of ['outline.json', 'audio/1.mp3', 'asked/1.mp3/chunk', 'heard/1.mp3', 'lyrics/user1.lrc', 'timing/user1/c001.json']) expect(syncPorts.isUsed(`books/here/${path}`)).toBe(true)
  for (const path of ['other', 'books/old/outline.json', 'books/here/audio/2.mp3', 'books/here/lyrics/user2.lrc', 'books/here/speech/1.mp3']) expect(syncPorts.isUsed(path)).toBe(false)
})

test('对齐优先于歌词，歌词优先于估计。同一等级采用云端的版本，其他文件无需比较正文', async () => {
  for (const [a, b, better] of [
    ['align', 'lyrics', true],
    ['lyrics', 'estimate', true],
    ['lyrics', 'align', false],
    ['align', 'align', false],
    [undefined, 'lyrics', false],
  ] as const) {
    expect(await syncPorts.keepsMine('books/a/timing/user1/c001.json', { by: a }, async () => ({ by: b }))).toBe(better)
  }
  const read = vi.fn()
  expect(await syncPorts.keepsMine('books/a/audio/1.mp3', null, read)).toBe(false)
  expect(read).not.toHaveBeenCalled()
})

const chapter = async (id: string) => {
  await shelve(id, [['春', '雨']])
  run(setProgress({ bookId: id, sentenceId: 'c001-0002' }))
  const path = `books/${id}/text/c001.json`
  const mine = (await contentStore.read(path)) as TextPack
  const theirs = { ...mine, sentences: [{ id: 'c001-0001', paragraph: 0, text: '春雨', words: [], tokenHash: tokenHashOf([]) }] }
  return { mine, theirs, path }
}

test('云端正文只改分词，手改读音保留对应范围，跨词的手写释义随原文保留', async () => {
  const bookId = 'different-tokens'
  await shelve(bookId, [['高校生 雨雲 が/ADP 来た/VERB']])
  await loadChapters(bookId, ['c001'])
  const s = getData().library.book(bookId)?.sentences[0]
  if (!s) throw Error('没有第一句')
  const words = s.words.map((w, i) => (i === 0 ? { ...w, meaning: '高中生', note: '我的注释' } : i === 1 ? { ...w, reading: 'あまぐも' } : w))
  run(editSentence({ bookId, sentenceId: s.id, texts: [s.text], translations: ['手写译文'], structure: '手写结构', words }))
  const path = `books/${bookId}/text/c001.json`
  const mine = (await contentStore.read(path)) as TextPack
  const next = lineOf(s.id, '高校 生 雨 雲 が/ADP 来た/VERB/きた')
  const theirs = { ...mine, sentences: [{ ...next, paragraph: 0 }] }
  const replace = () => syncPorts.keepsMine(path, mine, async () => theirs)
  expect(await replace()).toBe(false)
  const saved = () => getData().records.edits.get(editId(bookId, s.id))?.pieces[0]
  const p = saved()
  if (!p) throw Error('手改未保存')
  expect(p).toMatchObject({ sourceTokenHash: next.tokenHash, tokenHash: tokenHashOf(p.words), structure: '手写结构', translation: '手写译文', phrases: [{ at: [0, 3], meaning: '高中生', note: '我的注释' }] })
  expect(p.words.map((w) => w.lemma)).toEqual(['高校', '生', '雨雲', 'が', '来た'])
  expect(p.words[2]?.reading).toBe('あまぐも')
  expect(p.words[4]?.reading).toBe('きた')
  await replace()
  expect(saved()).toBe(p)
})

test('改用云端分句时，进度、解释、朗读和时间一起跟着句子走', async () => {
  const { path, mine, theirs } = await chapter('move')
  const id = 'c001-0002'
  const db = new Files(CONTENT_DB)
  const time = 'books/move/timing/user1/c001.json'
  const tokenHash = mine.sentences[1]?.tokenHash
  if (!tokenHash) throw new Error('没有第二句')
  const key = explainKey('move', 'zh-Hans', { id, text: '雨', tokenHash })
  try {
    await db.explains.put({ key, tokenHash, bookId: 'move', sentenceId: id, text: '雨', native: 'zh-Hans', model: 'm', prompt: 1, flex: false, madeAt: 1, cost: 1, translation: '雨', structure: '', phrases: [], grammar: [], words: [] })
    await db.sounds.put({ key: `s/move/v/${id}`, lang: 'ja', voice: 'v', text: '雨', model: 'm', file: 'a.mp3', from: 0, to: 1, input: 1, output: 1, cost: 1, uses: 1, madeAt: 1 })
    await db.files.put({ path: time, data: timing })
    for (const other of [null, mine]) expect(await syncPorts.keepsMine(path, mine, async () => other)).toBe(false)
    expect(getData().records.progress.get('move')?.sentenceId).toBe(id)
    expect(await syncPorts.keepsMine(path, mine, async () => theirs)).toBe(false)
    expect(getData().records.progress.get('move')?.sentenceId).toBe('c001-0001')
    expect(await db.explains.get(key)).toBeUndefined()
    expect(await db.explains.get(explainKey('move', 'zh-Hans', { id: 'c001-0001', text: '雨', tokenHash }))).toMatchObject({ sentenceId: 'c001-0001', text: '雨' })
    expect(await db.sounds.get('s/move/v/c001-0001')).toMatchObject({ text: '雨' })
    expect((await db.files.get(time))?.data).toEqual({ ...timing, starts: { 'c001-0001': 3 }, ends: { 'c001-0001': 4 } })
  } finally {
    db.close()
  }
})

test('分句缓存事务失败时保留旧进度，关闭连接后可以重试', async () => {
  const { path, mine, theirs } = await chapter('failed')
  const close = vi.spyOn(Files.prototype, 'close')
  vi.spyOn(Files.prototype, 'transaction').mockImplementationOnce(() => {
    throw new Error('quota')
  })
  const take = () => syncPorts.keepsMine(path, mine, async () => theirs)
  await expect(take()).rejects.toThrow('quota')
  expect(getData().records.progress.get('failed')?.sentenceId).toBe('c001-0002')
  expect(close).toHaveBeenCalled()
  await take()
  expect(getData().records.progress.get('failed')?.sentenceId).toBe('c001-0001')
})

test('异地新书先拿目录和可听录音的时间，断网后再次通知会接着拿', async () => {
  await shelve('source', [['猫']])
  const outline = await contentStore.read('books/source/outline.json')
  book('remote')
  book('deleted', { removedAt: 1 })
  book('missing', { audio: null })
  const path = 'books/remote/outline.json'
  const stamp = 'books/remote/timing/user1/c001.json'
  let offline = true
  const need = vi.fn(async (paths: readonly string[]) => {
    if (paths.includes(path) && offline) throw new Error('offline')
    if (paths.includes(path)) await contentStore.putAll({ [path]: outline, [stamp]: timing })
  })
  remote([path, stamp, 'books/remote/audio/1.mp3', 'books/deleted/outline.json'], need)
  await findCloudBooks()
  expect(getData().content.has('remote')).toBe(false)
  offline = false
  syncPorts.onDone()
  const next = findCloudBooks()
  expect(findCloudBooks()).toBe(next)
  await next
  expect(need).toHaveBeenCalledWith([path, stamp])
  expect(getData().content.get('remote')?.timing.user1).toEqual([timing])
  expect(getData().content.has('deleted')).toBe(false)
})

test('样书仍用内置正文。录音无法播放前先不取时间，可播放后只更新计时', async () => {
  await shelve('sample', [['花']])
  await loadChapters('sample', ['c001'])
  book('sample', { sample: true })
  const before = getData().content.get('sample')
  if (!before) throw new Error('sample')
  const path = 'books/sample/timing/user1/c001.json'
  const paths = [path]
  const need = vi.fn(async () => {})
  remote(paths, need)
  await findCloudBooks()
  expect(need).toHaveBeenCalledWith([])
  paths.push('books/sample/audio/1.mp3')
  vi.spyOn(contentStore, 'load').mockResolvedValueOnce({ ...before, text: [], timing: { user1: [timing] } })
  await findCloudBooks()
  expect(need).toHaveBeenCalledWith([path])
  const next = getData().content.get('sample')
  expect(next?.text).toBe(before.text)
  expect(next?.timing.user1).toEqual([timing])
})

test('本机录音已有时间文件就刷新内存。当前章的远端更改刷新一次，搜索索引失效', async () => {
  await shelve('active', [['雨']])
  book('active')
  await loadChapters('active', ['c001'])
  const path = 'books/active/timing/user1/c001.json'
  await contentStore.putAll({ [path]: timing, 'books/active/audio/1.mp3': new Blob(['a']) })
  await findCloudBooks()
  expect(getData().content.get('active')?.timing.user1).toEqual([timing])
  const forget = vi.spyOn(finder, 'forget')
  const load = vi.spyOn(contentStore, 'load')
  syncPorts.onFiles(['other', 'books/missing/text/c001.json', 'books/active/find/c001.json', 'books/active/text/c009.json'])
  expect(forget).toHaveBeenCalledWith('active')
  expect(load).not.toHaveBeenCalled()
  await contentStore.put(path, { ...timing, duration: 25 })
  syncPorts.onFiles([path, 'books/active/text/c001.json', 'books/active/outline.json'])
  await vi.waitFor(() => expect(getData().content.get('active')?.timing.user1?.[0]?.duration).toBe(25))
  expect(load).toHaveBeenCalledTimes(1)
  const arrived = vi.spyOn(explainTable, 'arrived').mockImplementation(() => {})
  syncPorts.onRows('answers', [], ['a'])
  syncPorts.onRows('explains', [], ['b'])
  expect(arrived).toHaveBeenCalledExactlyOnceWith({ put: [], gone: ['b'] })
})
