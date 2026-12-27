import 'fake-indexeddb/auto'
import { lookupResult } from '@yuibook/shared'
import { expect, test } from 'vitest'
import { allFavorites, encounterView, setProgress, wordEncounters } from '../../data/index.ts'
import { createAnswerer } from '../../engine/explain/answers.ts'
import { type CardAsk, cardPrompt, readEntry } from '../../engine/explain/entry.ts'
import { fakeText } from '../../testing/explain.ts'
import { openShelf } from '../../testing/shelf.ts'

const ask: CardAsk = { kind: 'word', text: '瓜実顔', lang: 'ja', native: 'zh-Hans', sort: 'noun', reading: 'うりざねがお', pos: 'NOUN', seen: '' }
const known = { ...ask, kind: 'word' as const, query: ask.text }

test('手机收藏单词详情主动补充才要求生成搭配、辨析和构词，旧缓存仍可读', () => {
  const regular = cardPrompt(ask)
  const study = cardPrompt({ ...ask, study: true })
  expect(JSON.stringify(regular.format)).not.toContain('collocations')
  expect(JSON.stringify(study.format)).toContain('collocations')
  expect(study.system).toContain('formation:')
  const old = lookupResult.parse(readEntry(JSON.stringify({ meaning: '瓜子脸', related: [{ t: '面長', r: 'おもなが', m: '长脸' }] }), known)?.result)
  expect(old.collocations).toBeUndefined()
  expect(old.related[0]).toEqual({ text: '面長', reading: 'おもなが', meaning: '长脸' })
})
test('只留配对的例句、译文和有效搭配，结果经存储校验仍然完整', () => {
  const raw = JSON.stringify({
    meaning: '瓜子脸',
    formation: '复合词',
    collocations: [
      { t: '瓜実顔', m: '瓜子脸' },
      { t: '瓜実顔の人', m: '瓜子脸的人' },
      { t: '瓜実顔の人', m: '另一条' },
      { t: '瓜実顔の女性', m: '' },
    ],
    related: [
      { t: '面長', r: 'おもなが', m: '脸较长', e: '姉は面長だ。', x: '姐姐的脸偏长。' },
      { t: '丸顔', r: 'まるがお', m: '圆脸', e: '姉は丸顔だ。', x: '' },
    ],
  })
  const parsed = readEntry(raw, known)
  expect(parsed?.whole).toBe(true)
  const result = lookupResult.parse(parsed?.result)
  expect(result.collocations).toEqual([{ text: '瓜実顔の人', meaning: '瓜子脸的人' }])
  expect(result.formation).toBe('复合词')
  expect(result.related[0]).toMatchObject({ example: '姉は面長だ。', translation: '姐姐的脸偏长。' })
  expect(result.related[1]?.example).toBeUndefined()
  expect(readEntry(raw.slice(0, -2), known)?.whole).toBe(false)
})
test('旧词条仅补充一次，重复点和再次打开复用同一份，已有例句保留', async () => {
  const text = fakeText()
  const answers = createAnswerer({ ...text, keep: () => undefined, putPicture: async () => '' })
  const request = { bookId: 'yume' }
  text.service.answer = async () => ({ text: JSON.stringify({ meaning: '瓜子脸', senses: [{ m: '瓜子脸', e: '妹は瓜実顔だ。', t: '妹妹是瓜子脸。' }] }) })
  await answers.card(ask, request)
  text.service.answer = async () => ({ text: JSON.stringify({ meaning: '瓜子脸', senses: [{ m: '瓜子脸', e: '姉は瓜実顔だ。', t: '姐姐是瓜子脸。' }], formation: '复合词', collocations: [] }) })
  const study = { ...ask, study: true }
  await Promise.all([answers.card(study, request), answers.card(study, request)])
  const { result } = await answers.card(study, request)
  expect(result.senses.map((s) => s.text)).toEqual(['妹は瓜実顔だ。', '姉は瓜実顔だ。'])
  expect(result.formation).toBe('复合词')
  expect(result.collocations).toEqual([])
  expect(text.asked).toHaveLength(2)
})
test('书摘只列已读的其他句子，临时切换保留原收藏、笔记、标签，读音和解释语言分开', async () => {
  const shelf = await openShelf()
  const original = allFavorites(shelf.get()).find((v) => v.text === '睫')
  if (!original) throw new Error('示例中缺少睫')
  shelf.run(setProgress({ bookId: 'yume', sentenceId: 'c001-0036' }))
  expect(wordEncounters(shelf.get(), original)).toHaveLength(0)
  shelf.run(setProgress({ bookId: 'yume', sentenceId: 'c001-0037' }))
  const places = wordEncounters(shelf.get(), original)
  expect(places).toHaveLength(1)
  const place = places[0]
  if (!place) throw new Error('缺少已读的书摘')
  const now = encounterView(original, place)
  expect(now.sentence).toBe(shelf.sentence(36).text)
  expect(now.line.some((s) => s.mark)).toBe(true)
  expect(now.id).toBe(original.id)
  expect(now.tags).toBe(original.tags)
  expect(now.note).toBe(original.note)
  expect(original.sentence).toBe(shelf.sentence(9).text)
  expect(wordEncounters(shelf.get(), { ...original, reading: 'べつ' })).toHaveLength(0)
  expect(wordEncounters(shelf.get(), { ...original, record: { ...original.record, explainLang: 'en' } })).toHaveLength(0)
})
test('英语书摘按原形匹配，一句只列一次', async () => {
  const shelf = await openShelf()
  const original = allFavorites(shelf.get()).find((v) => v.text === 'prairie')
  if (!original) throw new Error('示例中缺少 prairie')
  shelf.run(setProgress({ bookId: 'oz', sentenceId: 'c001-0003' }))
  expect(wordEncounters(shelf.get(), original).map((p) => p.key)).toEqual(['oz/c001-0003'])
})
