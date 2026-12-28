import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { cardKey, cardPrefix, sumOf, talkKey } from '../../data/index.ts'
import { diagnostics } from '../../diagnostics.ts'
import { fakeText, textOf } from '../../testing/explain.ts'
import { createAnswerer } from './answers.ts'
import { align, type CardAsk, picturePrompt, readEntry, textPrompt } from './entry.ts'

const KAKERU: CardAsk = { native: 'zh-Hans', lang: 'ja', kind: 'word', text: 'かける', reading: '', sort: 'verb', pos: 'VERB', seen: '眼鏡をかけた。' }
const card = (more = {}) => JSON.stringify({ reading: 'かける', meaning: '挂；戴', senses: [{ m: '戴', e: '眼鏡をかける。', t: '戴眼镜。' }], note: '搭配很多。', related: [{ t: '付ける', r: 'つける', m: '装上' }], ...more })
const PHOTO = `data:image/jpeg;base64,${'QUJD'.repeat(60)}`
const sentence = JSON.stringify({
  kind: 'sentence',
  text: '雨が降る。',
  pos: 'X',
  reading: '',
  meaning: '下雨。',
  parts: [
    { t: '雨', r: 'あめ', l: '雨', p: 'NOUN', m: '雨' },
    { t: '降る', r: 'ふる', l: '降る', p: 'VERB', m: '下' },
  ],
  note: '主语加动词。',
  senses: [],
  grammar: [],
  related: [],
})

test('明确查句子和看图逐句解释时必须有成分，查单词可留空', () => {
  const input = { text: '雪が降る。', native: 'zh-Hans', around: [] }
  expect(textPrompt({ ...input, forced: 'sentence' }).format?.schema).toHaveProperty('properties.syntax.minItems', 1)
  expect(picturePrompt('en').format?.schema).toHaveProperty('properties.lines.items.properties.syntax.minItems', 1)
  expect(textPrompt({ ...input, text: '雪', forced: 'word' }).format?.schema).not.toHaveProperty('properties.syntax.minItems', 1)
  expect(textPrompt(input).system).toContain('required for every sentence')
})

function start() {
  const text = fakeText()
  text.service.answer = async () => ({ text: card() })
  const pictures: string[] = []
  const answers = createAnswerer({ ...text, keep: () => undefined, putPicture: async (image) => `answer:answers/${pictures.push(image)}` })
  return { ...text, answers, pictures }
}
test('引擎异常 已付费查询的词条索引读取失败可补存且不重问', async () => {
  diagnostics.open('')
  const { answers, asked, service, table } = start()
  service.answer = async () => ({ text: JSON.stringify({ ...JSON.parse(card()), kind: 'word', text: 'かける', pos: 'VERB', parts: [], grammar: [] }) })
  const ask = { text: 'かけて', native: 'zh-Hans', around: [] }
  vi.spyOn(table, 'answers').mockRejectedValueOnce(new Error('disk'))
  await answers.text(ask, 'word', { place: null, bookId: null })
  expect((await answers.stored(ask, 'ja', null))?.query).toBe('かける')
  const notices = diagnostics.notices.getState()
  expect(notices).toMatchObject([{ code: 'storage.answer', level: 'critical', retry: expect.any(Function) }])
  await notices[0]?.retry?.()
  expect((await answers.stored({ ...ask, text: 'かける' }, 'ja', null))?.query).toBe('かける')
  expect(asked).toHaveLength(1)
})

test('词条和用量写入失败各自提示，重看不再付费，连按重试也只保存一份', async () => {
  diagnostics.open('')
  const { answers, table, ledger, asked } = start()
  vi.spyOn(table, 'putAnswers').mockRejectedValueOnce(new Error('disk'))
  vi.spyOn(ledger, 'add').mockRejectedValueOnce(new Error('disk'))
  await answers.card(KAKERU, { bookId: null })
  const list = diagnostics.notices.getState()
  expect(list).toMatchObject([
    { level: 'critical', code: 'storage.answer' },
    { level: 'warning', code: 'storage.usage' },
  ])
  expect(await table.answers(cardPrefix(KAKERU))).toHaveLength(0)
  expect((await answers.card(KAKERU, { bookId: null })).result.meaning).toBe('挂；戴')
  for (const n of list) await Promise.all([n.retry?.(), n.retry?.(), n.retry?.()])
  expect(await table.answers(cardPrefix(KAKERU))).toHaveLength(1)
  expect(sumOf(await ledger.since('0000')).requests).toBe(1)
  expect(asked).toHaveLength(1)
  expect(diagnostics.export()).not.toContain('かける')
})

test('追问存不下时连按保存不会重复提问、追加或计费', async () => {
  diagnostics.open('')
  const { answers, table, asked, service } = start()
  const about = { lang: 'ja', kind: 'word', query: '猫', reading: 'ねこ', meaning: '猫', note: '' } as const
  const how = { native: 'zh-Hans', bookId: null, around: [] }
  service.answer = async () => ({ text: '常用。' })
  vi.spyOn(table, 'changeAnswer').mockRejectedValueOnce(new Error('disk'))
  await answers.talk(about, '常用吗？', how)
  const retry = diagnostics.notices.getState()[0]?.retry
  expect(retry).toBeDefined()
  await answers.talk(about, '常用吗？', how)
  await Promise.all([retry?.(), retry?.()])
  expect((await table.answer(talkKey('zh-Hans', about)))?.talks).toEqual([{ question: '常用吗？', answer: '常用。' }])
  expect(asked).toHaveLength(1)
})

test('晚到的重试不覆盖用户重新查询后存下的答案', async () => {
  diagnostics.open('')
  const { answers, table, service } = start()
  vi.spyOn(table, 'putAnswers').mockRejectedValueOnce(new Error('disk'))
  await answers.card(KAKERU, { bookId: null })
  const retry = diagnostics.notices.getState()[0]?.retry
  expect(retry).toBeDefined()
  service.answer = async () => ({ text: card({ meaning: '新的' }) })
  await answers.card(KAKERU, { bookId: null, fresh: true })
  await retry?.()
  expect((await table.answers(cardPrefix(KAKERU)))[0]?.result?.meaning).toBe('新的')
})

test('读取本机记录失败时不把未知当成没问过，不发新请求', async () => {
  const { answers, table, asked } = start()
  const cause = new Error('disk')
  vi.spyOn(table, 'answers').mockRejectedValueOnce(cause)
  await expect(answers.card(KAKERU, { bookId: null })).rejects.toMatchObject({ message: 'storage.cache', cause })
  expect(asked).toHaveLength(0)
})
test('同一个词要一百次也只问一次；以后直接给，两本书共用', async () => {
  const { answers, asked } = start()
  const all = await Promise.all(Array.from({ length: 100 }, () => answers.card(KAKERU, { bookId: 'b1' })))
  expect(asked).toHaveLength(1)
  expect(all[0]?.result).toMatchObject({ kind: 'word', lang: 'ja', query: 'かける', meaning: '挂；戴', pos: 'VERB', senses: [{ meaning: '戴', text: '眼鏡をかける。', translation: '戴眼镜。' }] })
  expect((await answers.card(KAKERU, { bookId: 'b2' })).result).toEqual(all[0]?.result)
  expect(asked).toHaveLength(1)
})
test('写法一样、读音不同的是两条；问的时候不知道读音，按回答的存', async () => {
  const { answers, asked, table, service } = start()
  const karai: CardAsk = { ...KAKERU, text: '辛い', sort: 'adjective', pos: 'ADJ', reading: 'からい' }
  await answers.card(karai, { bookId: null })
  await answers.card({ ...karai, reading: 'つらい' }, { bookId: null })
  expect(asked).toHaveLength(2)
  service.answer = async () => ({ text: card({ reading: 'ねこ' }) })
  await answers.card({ ...KAKERU, text: '猫', reading: '', sort: '' }, { bookId: null })
  expect(await table.answer(cardKey({ ...KAKERU, text: '猫', reading: 'ねこ', sort: '' }))).toBeDefined()
  await answers.card({ ...KAKERU, text: '猫', reading: 'ねこ', sort: 'noun' }, { bookId: null })
  expect(asked).toHaveLength(3)
})
test('每个意思写着是自动词还是他动词；这种语言没有的说法不要', async () => {
  const { answers, service } = start()
  service.answer = async () => ({
    text: card({
      senses: [
        { m: '戴', u: ['transitive', 'countable', '乱写'], e: '眼鏡をかける。', t: '戴眼镜。' },
        { m: '花（时间）', u: [], e: '時間をかける。', t: '花时间。' },
      ],
    }),
  })
  const { senses } = (await answers.card(KAKERU, { bookId: null })).result
  expect(senses.map((s) => s.uses)).toEqual([['transitive'], undefined])
})
test('英语的词条：音标带不带斜线都存成一种，再点到时找得到，不重复花钱', async () => {
  const { answers, asked, service, texts } = start()
  const rabbit: CardAsk = { native: 'zh-Hans', lang: 'en', kind: 'word', text: 'rabbit', reading: '', sort: 'noun', pos: 'NOUN', seen: 'A white rabbit ran by.' }
  service.answer = async () => ({ text: card({ reading: '/ˈræbət/', senses: [{ m: '兔子', u: ['countable'], e: 'A rabbit ran.', t: '兔子跑了。' }], related: [] }) })
  expect((await answers.card(rabbit, { bookId: null })).result.reading).toBe('/ˈræbət/')
  await answers.card(rabbit, { bookId: null })
  expect(asked).toHaveLength(1)
  service.answer = async () => ({ text: card({ reading: 'heə', senses: [{ m: '野兔', u: [], e: 'A hare ran.', t: '野兔跑了。' }], related: [] }) })
  expect((await answers.card({ ...rabbit, text: 'hare' }, { bookId: null })).result.reading).toBe('/heə/')
  // 词表里有的，用词表的，也告诉 AI
  expect((await answers.card({ ...rabbit, text: 'bunny', said: '/ˈbʌni/' }, { bookId: null })).result.reading).toBe('/ˈbʌni/')
  expect(texts().at(-1)).toContain('bunny (/ˈbʌni/)')
})
test('重新解释：换上新的，能换回去；没有做成还是原来的', async () => {
  const { answers, service, table } = start()
  await answers.card(KAKERU, { bookId: null })
  const meaning = async () => (await table.answers(cardPrefix(KAKERU))).map((r) => r.result?.meaning)
  service.answer = async () => ({ text: card({ meaning: '新的' }) })
  const { undo } = await answers.card(KAKERU, { bookId: null, fresh: true })
  expect(await meaning()).toEqual(['新的'])
  await undo()
  expect(await meaning()).toEqual(['挂；戴'])
  service.answer = async () => ({ finish: 'content', text: '{' })
  await expect(answers.card(KAKERU, { bookId: null, fresh: true })).rejects.toThrow('content')
  expect(await meaning()).toEqual(['挂；戴'])
})
test('写错了再问一次，还不行就说没做成', async () => {
  const { answers, asked, service } = start()
  service.answer = async () => ({ text: asked.length === 1 ? card({ senses: [] }) : card() })
  await answers.card(KAKERU, { bookId: null })
  expect(asked).toHaveLength(2)
  service.answer = async () => ({ text: card({ meaning: 'これは翻訳されていないそのままの文です' }) })
  await expect(answers.card({ ...KAKERU, text: '別' }, { bookId: null })).rejects.toThrow('explain.bad')
  expect(asked).toHaveLength(4)
  expect(answers.answering.getState()[cardKey({ ...KAKERU, text: '別' })]?.code).toBe('explain.bad')
})
test('打字查的词也当词条存；再查、在书里点到都不再问', async () => {
  const { answers, asked, service } = start()
  service.answer = async () => ({ text: JSON.stringify({ ...JSON.parse(card()), kind: 'word', text: 'かける', pos: 'VERB', parts: [], grammar: [] }) })
  const ask = { text: 'かけて', native: 'zh-Hans', around: [] }
  await answers.text(ask, 'word', { place: null, bookId: null })
  expect((await answers.stored(ask, 'ja', null))?.query).toBe('かける')
  expect((await answers.stored({ ...ask, text: 'かける' }, 'ja', null))?.query).toBe('かける')
  await answers.card(KAKERU, { bookId: 'b1' })
  expect(asked).toHaveLength(1)
})
test('从书里选的字，按在哪一句分开存，不当词条', async () => {
  const { answers, asked, service, table } = start()
  service.answer = async () => ({ text: sentence })
  const ask = { text: '雨が降る。', native: 'zh-Hans', around: ['空が暗い。', '雨が降る。'] }
  const at = (sentenceId: string) => ({ place: { bookId: 'b1', sentenceId }, bookId: 'b1' })
  await answers.text(ask, 'sentence', at('c001-0001'))
  await answers.text(ask, 'sentence', at('c001-0001'))
  await answers.text(ask, 'sentence', at('c001-0002'))
  expect(asked).toHaveLength(2)
  expect(textOf(asked[0] as never)).toContain('空が暗い。')
  expect(await table.answers('c/')).toEqual([])
})
test('图片单独存，结果里只写它在哪里；同一张不再问', async () => {
  const { answers, asked, service, pictures, table } = start()
  service.answer = async () => ({ text: JSON.stringify({ lang: 'ja', text: '本日休業', meaning: '今日停业', lines: [{ t: '本日休業', m: '今日停业', box: [100, 200, 300, 700] }], parts: [], note: '告示。', grammar: [] }) })
  const { result } = await answers.picture(PHOTO, 'zh-Hans')
  expect(result).toMatchObject({ kind: 'image', image: 'answer:answers/1', lines: [{ text: '本日休業', meaning: '今日停业' }] })
  expect(result.lines[0]).not.toHaveProperty('box')
  expect(asked[0]?.user[0]).toEqual({ image: PHOTO })
  await answers.picture(PHOTO, 'zh-Hans')
  expect([asked.length, pictures.length]).toEqual([1, 1])
  expect(JSON.stringify(await table.answers('i/'))).not.toContain('data:image')
})
test('图片里没有字，说清楚，不再问第二次', async () => {
  const { answers, asked, service } = start()
  service.answer = async () => ({ text: JSON.stringify({ lang: 'ja', text: '', meaning: '', lines: [], parts: [], note: '', grammar: [] }) })
  await expect(answers.picture('data:x', 'zh-Hans')).rejects.toThrow('explain.empty')
  expect(asked).toHaveLength(1)
})
test('同一查询、词条、图片和追问按解释语言分开命中，同语言解释要求简单改写', async () => {
  const { answers, asked, service, table, pictures } = start()
  for (const [native, answer] of [
    ['zh-Hans', '正在下雨。'],
    ['en', 'It is raining.'],
    ['ja', '雨が降っています。'],
  ] as const) {
    const want = { text: '雨', native, around: [] }
    const entry = { ...KAKERU, text: '雨', native, pos: 'NOUN' as const, sort: 'noun' }
    const image = { lang: 'ja', text: '雨', meaning: answer }
    service.answer = async (question) => {
      if (!question.format) return { text: answer }
      if (native === 'ja') expect(question.system).toContain('simpler, everyday words')
      return { text: JSON.stringify({ ...image, kind: 'word', pos: 'NOUN', senses: [{ m: answer, e: '雨が降る。', t: answer }] }) }
    }
    expect(await answers.stored(want, 'ja', null)).toBeNull()
    const { result } = await answers.text(want, 'word', { place: null, bookId: null })
    expect(result).toMatchObject({ meaning: answer, explainLang: native })
    expect(await answers.stored(want, 'ja', null)).toEqual(result)
    expect((await answers.card(entry, { bookId: null })).result).toEqual(result)
    expect((await answers.picture(PHOTO, native)).result).toMatchObject({ explainLang: native, meaning: answer })
    await answers.talk(result, '何？', { native, around: [], bookId: null })
    expect((await table.answer(talkKey(native, result)))?.talks).toEqual([{ question: '何？', answer }])
  }
  expect(asked).toHaveLength(9)
  expect(pictures).toHaveLength(3)
})
test('追问答错语言只再试一次，错误回答不会写入对话', async () => {
  const { answers, asked, service, table } = start()
  const about = { lang: 'ja', kind: 'word', query: '猫', reading: 'ねこ', meaning: 'cat', note: '' } as const
  const how = { native: 'en', bookId: null, around: [] }
  service.answer = async () => ({ text: asked.length === 2 ? 'Yes, very often.' : '这个词很常用。' })
  await answers.talk(about, 'Common?', how)
  expect(asked).toHaveLength(2)
  await expect(answers.talk(about, 'Formal?', how)).rejects.toThrow('explain.bad')
  expect(asked).toHaveLength(4)
  expect((await table.answer(talkKey('en', about)))?.talks).toEqual([{ question: 'Common?', answer: 'Yes, very often.' }])
})
test('接着问：边写边看，存下来，再问时带着前面的；能删掉，能放回去', async () => {
  const { answers, asked, service, table } = start()
  const about = { lang: 'ja', kind: 'word', query: '猫', reading: 'ねこ', meaning: '猫', note: '' } as const
  const how = { native: 'zh-Hans', bookId: null, around: [] }
  const key = answers.talkOf('zh-Hans', about, '常用吗？')
  service.answer = async (_ask, onText) => {
    onText('很')
    await new Promise((go) => setTimeout(go, 90))
    expect(answers.answering.getState()[key]?.text).toBe('很')
    return { text: '很常用。' }
  }
  await answers.talk(about, '常用吗？', how)
  service.answer = async () => ({ text: '有。' })
  await answers.talk(about, '有别的说法吗？', how)
  expect(textOf(asked[1] as never)).toContain('很常用。')
  expect(asked[1]?.format).toBeUndefined()
  const talks = async () => (await table.answer(talkKey('zh-Hans', about)))?.talks.map((x) => x.question)
  expect(await talks()).toEqual(['常用吗？', '有别的说法吗？'])
  const undo = await answers.dropTalk('zh-Hans', about, '常用吗？')
  expect(await talks()).toEqual(['有别的说法吗？'])
  await undo()
  expect(await talks()).toEqual(['常用吗？', '有别的说法吗？'])
})

const known = { kind: 'sentence', query: '雨が降る。', native: 'zh-Hans' } as const
test('写到一半：先有译文，拆开的词写完一个给一个，连起来还是原句', () => {
  const upTo = (mark: string) => readEntry(sentence.slice(0, sentence.indexOf(mark)), known)
  expect(upTo('"pos"')?.result.meaning).toBe('')
  expect(upTo('"降る","r"')?.result).toMatchObject({
    meaning: '下雨。',
    parts: [
      { text: '雨', meaning: '雨' },
      { text: 'が降る。', pos: 'X' },
    ],
  })
  const it = readEntry(sentence, known)
  expect(it?.whole).toBe(true)
  expect(it?.result.parts.map((p) => p.text)).toEqual(['雨', 'が', '降る', '。'])
})
test('原文里没有的词不要，漏掉的补上', () => {
  const part = (text: string) => ({ text, lemma: text, meaning: 'x', pos: 'NOUN' as const })
  expect(align('She gave up.', [part('She'), part('was'), part('gave up')]).map((p) => [p.text, p.pos])).toEqual([
    ['She', 'NOUN'],
    ['gave up', 'NOUN'],
    ['.', 'PUNCT'],
  ])
})
