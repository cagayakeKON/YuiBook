import { expect, test } from 'vitest'
import type { FavoriteView } from '../../data/index.ts'
import { formReading, markedLine, summaryLine } from './markedLine.ts'

const view = (v: Partial<FavoriteView>) => ({ kind: 'word', text: '', reading: '', sentence: '', line: [], place: null, ...v }) as unknown as FavoriteView
const marked = (v: Partial<FavoriteView>) => markedLine(view(v)).flatMap((s) => (s.mark ? [s.text] : []))
const text = '輪郭の柔らかな瓜実顔をその中に横たえている。'
/** 书里现在的那一句，词已经拆好 */
const place = (words: { at: [number, number]; lemma: string; lemmaReading?: string; reading?: string }[], now = text) => ({ index: 0, book: { sentences: [{ text: now, words }] } }) as unknown as NonNullable<FavoriteView['place']>

test('原句变形读自己的注音，找不到原句时不借用原形的读音', () => {
  const v = view({ text: '敷く', reading: 'しく', sentence: '敷いて。', place: place([{ lemma: '敷く', reading: 'しいて', at: [0, 3] }], '敷いて。') })
  expect(formReading(v, '敷いて')).toBe('しいて')
  expect(formReading(v, '敷く')).toBe('しく')
  expect(formReading({ ...v, place: null }, '敷いて')).toBeUndefined()
  expect(formReading({ ...v, sentence: '敷いて。敷いて。' }, '敷いて')).toBeUndefined()
})

test('列表里已经标好的照用，变了形的也是书里那几个字', () => {
  expect(marked({ text: '横たえる', sentence: text, line: [{ text: '輪郭の柔らかな瓜実顔をその中に' }, { text: '横たえている', mark: true }, { text: '。' }] })).toEqual(['横たえている'])
})
test('换过解释语言的书，照书里拆好的词再找一次', () => {
  const words = [{ at: [15, 21] as [number, number], lemma: '横たえる' }]
  expect(marked({ text: '横たえる', sentence: text, line: [{ text }], place: place(words) })).toEqual(['横たえている'])
  // 原文改过，拆的词对不上存着的那一句，不乱标
  expect(marked({ text: '横たえる', sentence: text, line: [{ text }], place: place(words, '改过了。') })).toEqual([])
})
test('书已经移除的，原样写着的词还标得到，找不到就不标', () => {
  expect(marked({ text: '瓜実顔', sentence: text, line: [{ text }] })).toEqual(['瓜実顔'])
  expect(marked({ text: '横たえる', sentence: text, line: [{ text }] })).toEqual([])
})
test('语法标出句子里写出来的那几个字，句子整句不标', () => {
  expect(marked({ kind: 'grammar', text: '〜ている', sentence: text })).toEqual(['ている'])
  expect(marked({ kind: 'grammar', text: '〜れる／られる', sentence: text })).toEqual([])
  expect(markedLine(view({ kind: 'sentence', sentence: text }))).toEqual([{ text }])
})

test('摘要略去句首时不拆开字符，保留两个命中和后文', () => {
  const sentence = '彼女の小さな庭には🌿花と花がある。'
  const parts = summaryLine(view({ text: '花', sentence, line: [{ text: '彼女の小さな庭には🌿' }, { text: '花', mark: true }, { text: 'と' }, { text: '花', mark: true }, { text: 'がある。' }] }))
  expect(parts.map((p) => p.text).join('')).toBe('…な庭には🌿花と花がある。')
  expect(parts.filter((p) => p.mark)).toHaveLength(2)
})
