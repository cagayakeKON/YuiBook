import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { contentStore, editSentence, explainTable, getData, loadAround, resolveResult, run, setSettings, showExplains, talkKey, useSettings } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { shelve } from '../../testing/book.ts'
import { answerTo } from '../../testing/explain.ts'
import { readSample } from '../../testing/shelf.ts'
import { defaultModel } from '../models.ts'
import { catalog, openrouter } from '../openrouter/index.ts'
import {
  answering,
  askCard,
  asking,
  askMore,
  askPicture,
  askText,
  closeSentence,
  completeSentence,
  dropTalk,
  explainCost,
  forgetAnswer,
  isConnected,
  keepTalk,
  keyFor,
  openSentence,
  pictureIn,
  pictureKey,
  redoSentence,
  removeAnswers,
  retrySentence,
  startExplainWork,
  storedAnswer,
  talkIn,
  textKey,
  textModel,
  watchExplained,
} from './index.ts'

const requests: string[] = []
/** 每次请求要不要重新切词 */
const recuts: boolean[] = []
let status = 200
const entry = { kind: 'word', pos: 'NOUN', text: '雨', reading: 'あめ', meaning: '雨水', senses: [{ m: '雨水', e: '雨が降る。', t: '下雨。' }], note: '名词。', grammar: [], related: [], parts: [] }
const image = { lang: 'ja', text: '本日休業', meaning: '今日停业', lines: [{ t: '本日休業', m: '今日停业', box: [] }], note: '告示。', parts: [], grammar: [] }
const fetchLocal = async (url: string, init: RequestInit = {}) => {
  if (url.startsWith('/samples/')) return Response.json(await readSample(url.slice('/samples/'.length)))
  if (url.endsWith('/key')) return Response.json({ data: { usage: 1, limit: null } })
  if (!url.endsWith('/chat/completions')) return new Response('', { status: 404 })
  const body = JSON.parse(String(init.body))
  const text = body.messages[1].content.at(-1).text
  requests.push(text)
  recuts.push(JSON.stringify(body).includes('recuts'))
  if (status !== 200) return new Response('', { status })
  const format = body.response_format?.json_schema.name
  const content = text.includes('Explain:\n') ? answerTo(text) : !format ? '很常用。' : JSON.stringify(format === 'picture' ? image : entry)
  const row = { choices: [{ delta: { content }, finish_reason: 'stop' }], usage: { input_tokens: 10, output_tokens: 3, cost: 0.01 } }
  return new Response(`data: ${JSON.stringify(row)}\ndata: [DONE]\n`)
}
let serial = 0
async function loaded() {
  const id = `inline${++serial}`
  await shelve(id, [Array.from({ length: 5 }, (_, i) => `雨/NOUN が/ADP ${i + 1}/NUM 日/NOUN 降る/VERB 。/PUNCT`), ['晴れ/NOUN']])
  await loadAround(id, 0)
  const book = getData().library.book(id)
  if (!book) throw new Error('没有书')
  const sentence = (n: number) => {
    const s = book.sentences[n]
    if (!s) throw new Error('没有句子')
    return s
  }
  return { book, sentence }
}
beforeAll(async () => {
  vi.stubGlobal('fetch', fetchLocal)
  catalog.text.setState({ state: 'ready', models: [] })
  await startData('ipad')
  startExplainWork()
  expect(await openrouter.connect('demo-test')).toBeNull()
})
beforeEach(() => {
  requests.length = 0
  status = 200
  useSettings.setState({ models: {}, nativeLang: 'zh-Hans', recut: false })
  catalog.text.setState({ state: 'ready', models: [] })
  openrouter.connection.setState({ state: 'on', usage: null, tail: 'test' })
})
afterAll(() => vi.unstubAllGlobals())

test('模型列表没到也能用默认值，未知模型不承诺半价、看图和限长，列表到后按实际单价估费', async () => {
  expect(await textModel()).toMatchObject({ capped: true, least: 'low', sees: true, flex: true, price: null })
  const custom = { id: 'custom', name: 'custom' }
  useSettings.setState({ models: { text: custom } })
  expect(await textModel()).toMatchObject({ capped: false, least: null, sees: false, flex: false })
  expect(await explainCost()).toEqual({ letter: null, flex: false })
  catalog.text.setState({ models: [{ ...custom, price: { input: 0.001, output: 0.002 }, capped: true, sees: true, least: 'minimal', ends: null, voices: [] }] })
  expect(await textModel()).toMatchObject({ capped: true, sees: true, least: 'minimal' })
  expect((await explainCost()).letter).toBeGreaterThan(0)
})

test('查选中的词时附带附近的句子。词条单独存，重新解释、追问、删除和撤销各自有效', async () => {
  const { book, sentence } = await loaded()
  const at = { bookId: book.id, sentenceId: sentence(1).id }
  expect(textKey('雨', at)).not.toBe(textKey('雨', null))
  const { result } = await askText('雨', at)
  expect(requests[0]).toContain(sentence(0).text)
  expect(await storedAnswer('雨', at)).toEqual(result)
  const view = resolveResult(getData(), { type: 'free', result })
  if (!view) throw new Error('没有词条')
  const here = { ...view, here: true, place: { book, index: 1 } }
  await askCard(here)
  expect(requests[1]).toContain(sentence(1).text)
  await askCard(view)
  expect(requests).toHaveLength(2)
  await askCard({ ...view, senses: [] }, true)
  expect(requests).toHaveLength(3)
  await askCard({ ...here, here: false, senses: [] }, true)
  expect(requests.at(-1)).not.toContain('Seen in:')
  await expect(askCard({ ...view, kind: 'sentence' })).rejects.toThrow('explain.bad')
  await askMore(here, '常用吗？')
  expect(requests.at(-1)).toContain(sentence(0).text)
  await keepTalk(view, '其他意思？', '很少。')
  await askMore(view, '那平时呢？')
  expect(requests.at(-1)).toContain('其他意思？')
  const talks = async () => (await explainTable.answer(talkKey('zh-Hans', view)))?.talks
  const undo = await dropTalk(view, '常用吗？')
  expect(await talks()).toHaveLength(2)
  await undo()
  expect(await talks()).toHaveLength(3)
  await askText('雨', null)
  expect(await storedAnswer('雨', null)).toMatchObject({ meaning: '雨水' })
})

test('图片另存，重查只用本机，清除问答时连同图片一起清理', async () => {
  const photo = 'data:image/jpeg;base64,dGVzdA=='
  const got = await askPicture(photo)
  const path = pictureIn(got.result.image ?? '')
  expect(path).toMatch(/^answers\//)
  expect(pictureIn(photo)).toBeNull()
  expect(await contentStore.read(path ?? '')).toBe(photo)
  expect((await explainTable.answer(pictureKey(photo)))?.result?.image).toBe(got.result.image)
  await askPicture(photo)
  openrouter.connection.setState({ state: 'none' })
  expect((await askPicture(photo)).result.image).toBe(got.result.image)
  await expect(askPicture(photo, false, 'en')).rejects.toThrow('explain.key')
  expect(requests).toHaveLength(1)
  await removeAnswers()
  expect(await contentStore.list('answers/')).toEqual([])
  expect(await explainTable.answer(pictureKey(photo))).toBeUndefined()
})

test('本机解释尚未读完或读取失败时，点句子不会发出新的付费请求', async () => {
  const { book, sentence } = await loaded()
  const s = sentence(0)
  for (const explanationState of ['loading', 'failed'] as const) {
    openSentence({ ...book, explanationState }, s)
    expect(asking.getState()[keyFor(book, s)]).toBeUndefined()
  }
  expect(requests).toHaveLength(0)
})

test('密钥在读和已删除要区分，换密钥、额度恢复、换模型后清理相应失败提示', async () => {
  const { book, sentence } = await loaded()
  const subject = { lang: 'ja', kind: 'word', query: '雨', reading: 'あめ', meaning: '雨水', note: '', here: false, place: null } as const
  const key = talkIn(subject, '怎么读？')
  openrouter.connection.setState({ state: 'loading' })
  expect(isConnected()).toBeNull()
  openrouter.connection.setState({ state: 'none' })
  openSentence(book, sentence(0))
  expect(isConnected()).toBe(false)
  await expect(askMore(subject, '怎么读？')).rejects.toThrow('explain.key')
  expect(answering.getState()[key]?.code).toBe('explain.key')
  expect(requests).toHaveLength(0)
  openrouter.connection.setState({ state: 'on', tail: 'next' })
  expect(answering.getState()[key]).toBeUndefined()
  status = 402
  await expect(askMore(subject, '怎么读？')).rejects.toThrow('openrouter.credit')
  useSettings.setState({ models: { text: { id: 'other', name: 'other' } } })
  expect(answering.getState()[key]?.code).toBe('openrouter.credit')
  openrouter.connection.setState({ usage: { used: 8, limit: 8 } })
  expect(answering.getState()[key]).toBeDefined()
  openrouter.connection.setState({ usage: { used: 8, limit: 10 } })
  expect(answering.getState()[key]).toBeUndefined()
  status = 400
  await expect(askMore(subject, '怎么读？')).rejects.toThrow('openrouter.refused')
  useSettings.setState({ models: { text: defaultModel('text') } })
  expect(answering.getState()[key]).toBeUndefined()
  forgetAnswer(key)
})

test('点一次只做一句，连着读才多做三句，不越到下一章，已做的复用', async () => {
  const { book, sentence } = await loaded()
  let keys: ReadonlySet<string> = new Set()
  const off = watchExplained(book.id, book.record.explainLang, (set) => {
    keys = set
  })
  try {
    openSentence(book, sentence(0))
    openSentence(book, sentence(0))
    await vi.waitFor(() => expect(keys.size).toBe(1))
    expect(requests).toHaveLength(1)
    openSentence(book, sentence(1))
    await vi.waitFor(() => expect(keys.size).toBe(5))
    expect(keys.has(keyFor(book, sentence(0)))).toBe(true)
    expect(requests).toHaveLength(5)
    openSentence(book, sentence(4), true)
    await vi.waitFor(() => expect(asking.getState()[keyFor(book, sentence(4))]).toBeUndefined())
    expect(requests).toHaveLength(5)
    const back = await redoSentence(book, sentence(0))
    await back()
    await completeSentence(book, sentence(0))
    expect(requests).toHaveLength(6)
  } finally {
    off()
  }
})

test('请求发出后改了原形，迟到的结果不影响新版本，下一次点句才补查', async () => {
  const { book, sentence } = await loaded()
  const s = sentence(0)
  const wait = Promise.withResolvers<void>()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const result = await fetchLocal(url, init)
    await wait.promise
    return result
  })
  try {
    openSentence(book, s, true)
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    run(editSentence({ bookId: book.id, sentenceId: s.id, texts: [s.text], translations: ['我写的'], structure: '', words: s.words.map((w, i) => (i ? w : { ...w, lemma: '別' })) }))
    wait.resolve()
    await vi.waitFor(() => expect(asking.getState()[keyFor(book, s)]).toBeUndefined())
    const current = getData().library.book(book.id)
    const edited = current?.sentences[0]
    if (!current || !edited) throw Error('没有修改后的句子')
    expect(edited).toMatchObject({ translation: '我写的', explained: 'no' })
    expect(asking.getState()[keyFor(current, edited)]).toBeUndefined()
    expect(requests).toHaveLength(1)
    openSentence(current, edited, true)
    await vi.waitFor(() => expect(getData().library.book(book.id)?.sentences[0]?.explained).toBe('yes'))
    expect(getData().library.book(book.id)?.sentences[0]?.translation).toBe('我写的')
    expect(requests).toHaveLength(2)
  } finally {
    wait.resolve()
    vi.stubGlobal('fetch', fetchLocal)
  }
})

test('改了新切的词以后还缺词：只补缺的那几个，不整句重问，也不丢自己写的', async () => {
  setSettings({ recut: true })
  const id = `inline${++serial}`
  await shelve(id, [['あいつ/NOUN と/PART くちき/ADJ//くちい か/PART ない/ADJ 。/PUNCT']])
  await loadAround(id, 0)
  const now = () => {
    const book = getData().library.book(id)
    const s = book?.sentences[0]
    if (!book || !s) throw new Error('没有句子')
    return { book, s }
  }
  const cut = {
    at: [4, 9] as [number, number],
    words: [
      { at: [4, 6] as [number, number], lemma: '口', pos: 'NOUN' as const, meaning: '嘴' },
      { at: [6, 10] as [number, number], lemma: '利く', pos: 'VERB' as const, meaning: '说话' },
    ],
  }
  cut.at = [4, 10]
  const first = now()
  await explainTable.put([{ key: keyFor(first.book, first.s), bookId: id, native: 'zh-Hans', sentenceId: first.s.id, text: first.s.text, tokenHash: first.s.tokenHash, translation: '译文', structure: '', words: [], phrases: [], grammar: [], recuts: [cut], model: 'm', prompt: 7, flex: false, cost: 0, madeAt: 1 }])
  showExplains()
  expect(now().s).toMatchObject({ explained: 'part', words: [{}, {}, { lemma: '口' }, { lemma: '利く' }, {}] })
  const { s } = now()
  run(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: [s.translation], structure: '', words: s.words.map((w) => (w.lemma === '利く' ? { ...w, meaning: '搭理' } : w)) }))
  const edited = now()
  expect(edited.s.explained).toBe('part')
  await completeSentence(edited.book, edited.s)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('Only the words marked with *')
  expect(now().s.explained).toBe('yes')
  expect(now().s.words.map((w) => w.meaning)).toEqual(['ja的「あいつ」', '', '嘴', '搭理', ''])
  expect(now().s.translation).toBe('译文')
})

test('重新切词照阅读设置来：默认不问，打开以后才问；已经解释好的不自动重问', async () => {
  const { book, sentence } = await loaded()
  recuts.length = 0
  openSentence(book, sentence(0), true)
  await vi.waitFor(() => expect(getData().library.book(book.id)?.sentences[0]?.explained).toBe('yes'))
  expect(recuts).toEqual([false])
  setSettings({ recut: true })
  const now = getData().library.book(book.id) ?? book
  openSentence(now, now.sentences[0] ?? sentence(0), true)
  expect(recuts).toEqual([false])
  openSentence(now, now.sentences[1] ?? sentence(1), true)
  await vi.waitFor(() => expect(recuts).toEqual([false, true]))
  await vi.waitFor(() => expect(getData().library.book(book.id)?.sentences[1]?.explained).toBe('yes'))
})

test('关掉以后，切错的那一段缺的意思补得上，存着的新切法还在', async () => {
  const id = `inline${++serial}`
  await shelve(id, [['もう/ADV くちき/ADJ//くちい か/PART ない/ADJ 。/PUNCT']])
  await loadAround(id, 0)
  const now = () => {
    const book = getData().library.book(id)
    const s = book?.sentences[0]
    if (!book || !s) throw new Error('没有句子')
    return { book, s }
  }
  const first = now()
  const cut = {
    at: [2, 8] as [number, number],
    words: [
      { at: [2, 4] as [number, number], lemma: '口', pos: 'NOUN' as const, meaning: '嘴' },
      { at: [4, 8] as [number, number], lemma: '利く', pos: 'VERB' as const, meaning: '说话' },
    ],
  }
  await explainTable.put([
    {
      key: keyFor(first.book, first.s),
      bookId: id,
      native: 'zh-Hans',
      sentenceId: first.s.id,
      text: first.s.text,
      tokenHash: first.s.tokenHash,
      translation: '译文',
      structure: '',
      words: [{ at: [0, 2], meaning: '已经' }],
      phrases: [],
      grammar: [],
      recuts: [cut],
      model: 'm',
      prompt: 7,
      flex: false,
      cost: 0,
      madeAt: 1,
    },
  ])
  showExplains()
  expect(now().s).toMatchObject({ explained: 'part', words: [{}, { meaning: '' }, {}, { meaning: '' }, {}] })
  await completeSentence(now().book, now().s)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('2*くちき 3:か 4*ない')
  expect(now().s.words.map((w) => w.meaning)).toEqual(['已经', 'ja的「くちき」', '', 'ja的「ない」', ''])
  expect(now().s.explained).toBe('yes')
  setSettings({ recut: true })
  expect(now().s.words.map((w) => w.meaning)).toEqual(['已经', '嘴', '说话', ''])
})

test('失败后反复点同一句不会反复发送，收起后允许用户重试', async () => {
  const { book, sentence } = await loaded()
  const s = sentence(4)
  const id = keyFor(book, s)
  status = 402
  openSentence(book, s)
  await vi.waitFor(() => expect(asking.getState()[id]?.code).toBe('openrouter.credit'))
  openSentence(book, s)
  expect(requests).toHaveLength(1)
  closeSentence(id)
  expect(asking.getState()[id]).toBeUndefined()
  status = 200
  retrySentence(book, s)
  await vi.waitFor(async () => expect((await explainTable.get(id))?.translation).toBeTruthy())
  expect(requests).toHaveLength(2)
})
