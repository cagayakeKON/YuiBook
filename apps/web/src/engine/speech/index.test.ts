import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { dataStore, getData, loadAround, loadChapters, removeBook, run, setSpeaker, soundTable, useSettings } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { shelve } from '../../testing/book.ts'
import { readSample } from '../../testing/shelf.ts'
import { defaultModel } from '../models.ts'
import { catalog, openrouter } from '../openrouter/index.ts'
import { agree, aloud, askWith, confirmSpeech, createAheadFor, hourCost, pinAudio, planChapter, sentenceOf, sounds, speechIsOn, speechModel, startSpeechWork, voiceOf, type Wanted, wantedOf, wordOf } from './index.ts'

const requests: string[] = []
const bookOf = (id: string) => {
  const book = getData().library.book(id)
  if (!book) throw new Error('没有书')
  return book
}
let serial = 0
const add = async (load = true) => {
  const id = `voice-book${++serial}`
  await shelve(id, [['雨/NOUN が/ADP 降る/VERB 。/PUNCT', '空/NOUN が/ADP 青い/ADJ 。/PUNCT', '……/PUNCT']])
  if (load) await loadAround(id, 0)
  return bookOf(id)
}
const saved = async (w: Wanted | null) => {
  if (!w) throw new Error('没有这句')
  await soundTable.put({ ...w, file: `${w.file}.mp3`, model: 'test', from: 0, to: 1, input: 1, output: 2, cost: 0.01, uses: 0, madeAt: 1 }, new Uint8Array(8000))
  return w
}
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url.startsWith('/samples/')) return Response.json(await readSample(url.slice(9)))
    if (url.endsWith('/key')) return Response.json({ data: { usage: 0 } })
    if (url.endsWith('/audio/speech')) {
      requests.push(JSON.parse(String(init.body)).input)
      return new Response('', { status: 402 })
    }
    return new Response('', { status: 404 })
  })
  await startData('ipad')
  expect(await openrouter.connect('demo-test')).toBeNull()
  startSpeechWork()
})
beforeEach(() => {
  requests.length = 0
  catalog.speech.setState({ state: 'ready', models: [] })
  openrouter.connection.setState({ state: 'on' })
  useSettings.setState({ voice: 'Kore', speechAgreed: false, models: {} })
  askWith(async () => null)
})
afterAll(() => vi.unstubAllGlobals())

test('引擎异常 收藏句子章节读取失败不会按单词另行付费朗读', async () => {
  const book = await add(false)
  useSettings.setState({ speechAgreed: true })
  const fail = vi.spyOn(dataStore, 'loadChapters').mockRejectedValueOnce(new Error('disk'))
  const found = await aloud({ text: '雨が降る。', bookId: book.id, index: 0, lang: 'ja' }, true)
  fail.mockRestore()
  expect(requests).toHaveLength(0)
  expect(found).toEqual({ error: 'storage.cache' })
})

test('播放器保留当前和预读章节，换句和停止播放后，旧章可再次淘汰', async () => {
  const id = 'playing'
  await shelve(
    id,
    Array.from({ length: 19 }, () => ['雨/NOUN']),
  )
  const chapters = bookOf(id).chapters.map((c) => c.id)
  await loadChapters(id, chapters.slice(0, 2))
  const release = pinAudio({ bookId: id, index: 0, playing: true, one: false, clip: null })
  await loadChapters(id, chapters.slice(2, 16))
  expect(bookOf(id).sentences[0]).toBeDefined()
  expect(bookOf(id).sentences[1]).toBeDefined()
  release()
  const drop = pinAudio({ bookId: null, index: 0, playing: false, one: false, clip: { lang: 'ja', text: '雨', bookId: id, index: 1 } })
  await loadChapters(id, chapters.slice(16, 18))
  expect(bookOf(id).sentences[0]).toBeUndefined()
  expect(bookOf(id).sentences[1]).toBeDefined()
  drop()
  await loadChapters(id, chapters.slice(18))
  expect(bookOf(id).sentences[1]).toBeUndefined()
})
test('按当前模型预估价格，已缓存的和只有标点的都不再收费', async () => {
  const model = defaultModel('speech')
  expect(speechModel()).toEqual({ id: model.id, voices: [], price: null })
  expect(await hourCost()).toBeNull()
  catalog.speech.setState({ models: [{ ...model, price: { input: 0.000001, output: 0.00001 }, capped: false, sees: false, least: null, ends: null, voices: ['Kore'] }] })
  expect(await hourCost()).toBeGreaterThan(0)
  const book = await add()
  await saved(sentenceOf(book, 1))
  const aim = { bookId: book.id, chapterId: 'c001', voice: 'Kore', since: 0 }
  expect(await planChapter(aim)).toMatchObject({ total: 2, left: 1 })
  expect(await planChapter({ ...aim, since: 2 })).toMatchObject({ total: 2, left: 2 })
  expect(requests).toHaveLength(0)
})
test('书可以单选声音，单词仍用默认值，试听和读原句互不影响', async () => {
  const { id } = await add()
  expect(voiceOf(bookOf(id))).toBe('Kore')
  run(setSpeaker({ bookId: id, voice: 'Puck' }))
  const book = bookOf(id)
  expect(voiceOf(book)).toBe('Puck')
  expect(sentenceOf(book, 2)).toBeNull()
  expect(sentenceOf(book, 99)).toBeNull()
  const clip = { text: '雨', lang: 'ja', bookId: id }
  expect(wantedOf({ ...clip, index: 0 })).toMatchObject({ bookId: id, voice: 'Puck', text: book.sentences[0]?.text })
  expect(wantedOf({ ...clip, index: 99 })).toMatchObject({ bookId: null, voice: 'Kore' })
  expect(wordOf({ ...clip, voice: 'Aoede' }).voice).toBe('Aoede')
  expect(wantedOf({ ...clip, text: '……' })).toBeNull()
  expect(aloud({ ...clip, text: '……' }, false)).toBe('quiet')
  expect(speechIsOn()).toBe(true)
  useSettings.setState({ speechAgreed: true, models: { speech: { id: 'system', name: '' } } })
  expect(await agree()).toBeNull()
  expect(speechModel().id).toBe(defaultModel('speech').id)
  confirmSpeech()
  expect(await agree()).toBe('ai')
})
test('单书曾选免费声音时，缓存可直接播放，未确认前不能付费或提前生成', async () => {
  const book = await add()
  useSettings.setState({ speechAgreed: true })
  dataStore.write([{ collection: 'books', id: book.id, record: { ...book.record, voice: 'system', updatedAt: book.record.updatedAt + 1 } }])
  const ask = vi.fn(async (): Promise<'ai' | null> => null)
  askWith(ask)
  await saved(sentenceOf(book, 0))
  expect(await aloud({ bookId: book.id, index: 0, text: '雨が降る。', lang: 'ja' }, false)).toMatchObject({ from: 0 })
  createAheadFor(() => true)(book.id, 0)
  expect(ask).not.toHaveBeenCalled()
  expect(await agree(book.id)).toBeNull()
  expect(requests).toHaveLength(0)
  expect(bookOf(book.id).record.voice).toBe('system')
  ask.mockResolvedValue('ai')
  expect(await agree(book.id)).toBe('ai')
  expect(bookOf(book.id).record.voice).toBe('ai')
  expect(await agree(book.id)).toBe('ai')
  expect(ask).toHaveBeenCalledTimes(2)
})
test('密钥状态尚未读出时等待，未配置和拒绝付费都不请求', async () => {
  const clip = { text: '旅人', lang: 'ja' }
  openrouter.connection.setState({ state: 'loading' })
  const read = aloud(clip, true)
  await vi.waitFor(() => expect(openrouter.connection.getState().state).toBe('loading'))
  await soundTable.any()
  openrouter.connection.setState({ tail: 'demo' })
  openrouter.connection.setState({ state: 'none' })
  expect(await read).toEqual({ error: 'openrouter.key' })
  openrouter.connection.setState({ state: 'on' })
  expect(await aloud(clip, true)).toEqual({ error: null })
  expect(requests).toEqual([])
})
test('余额不足，单句和连续播放都明确停下', async () => {
  useSettings.setState({ speechAgreed: true })
  for (const alone of [true, false]) expect(await aloud({ text: '第一句', lang: 'ja' }, alone)).toEqual({ error: 'openrouter.credit' })
})
test('收藏中的句子尚未载入，先加载书上的文字。移除书以后内存里的声音释放', async () => {
  const book = await add(false)
  openrouter.connection.setState({ state: 'none' })
  const clip = { text: '雨が降る。', bookId: book.id, index: 0, lang: 'ja' }
  expect(await aloud(clip, true)).toEqual({ error: 'openrouter.key' })
  const loaded = bookOf(book.id)
  const w = await saved(sentenceOf(loaded, 0))
  expect(await aloud(clip, true)).toMatchObject({ from: 0, to: 1 })
  expect(sounds.ready(w)).toBeTruthy()
  run(removeBook({ bookId: book.id }))
  expect(sounds.ready(w)).toBeNull()
  expect(await soundTable.get(w.key)).toBeDefined()
})
test('预读准备下一句的本机缓存，没同意费用时不会自动购买缺少的声音', async () => {
  const book = await add()
  const w = await saved(sentenceOf(book, 1))
  const ahead = createAheadFor(() => true)
  ahead('missing', 0)
  ahead(book.id, 0)
  await vi.waitFor(() => expect(sounds.ready(w)).toBeTruthy())
  ahead(book.id, 1)
  const lazy = await add(false)
  ahead(lazy.id, 0)
  await vi.waitFor(() => expect(bookOf(lazy.id).sentences[1]).toBeDefined())
  expect(requests).toEqual([])
})
