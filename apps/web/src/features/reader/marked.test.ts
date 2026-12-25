import { beforeEach, expect, test } from 'vitest'
import type { Sentence } from '../../data/index.ts'
import { markedWords } from './marked.ts'
import { reader, useReader } from './store.ts'

const s = {
  text: 'She peeped into it.',
  words: [
    { at: [0, 3], lemma: 'she', pos: 'PRON' },
    { at: [4, 10], lemma: 'peep', pos: 'VERB' },
    { at: [11, 15], lemma: 'into', pos: 'ADP' },
    { at: [16, 18], lemma: 'it', pos: 'PRON' },
  ],
  phrases: [{ at: [4, 15], meaning: '往里看' }],
} as unknown as Sentence

beforeEach(() => reader.enter(null))
const open = () => useReader.getState().open

test('选中一个词，正文里只标那一次出现；选中词组，标出它的每个词', () => {
  reader.open('c001-0001', 1)
  expect(markedWords(s, open())).toEqual([1, 1])
  reader.pick(null, 4)
  expect(open()).toEqual({ id: 'c001-0001', word: null, phrase: 4 })
  expect(markedWords(s, open())).toEqual([1, 2])
})
test('再选一个词，词组就放开；放开以后正文里什么都不标', () => {
  reader.open('c001-0001')
  reader.pick(null, 4)
  reader.pick(3)
  expect(open()).toEqual({ id: 'c001-0001', word: 3 })
  reader.pick(null)
  expect(markedWords(s, open())).toBeNull()
})
test('换一句时不带着上一句的词组；解释做好后词组没有了，也不乱标', () => {
  reader.open('c001-0001')
  reader.pick(null, 4)
  reader.open('c001-0002')
  expect(open()).toEqual({ id: 'c001-0002', word: null })
  expect(markedWords({ ...s, phrases: [] } as Sentence, { word: null, phrase: 4 })).toBeNull()
  expect(markedWords(undefined, null)).toBeNull()
})
test('在解释里选词不算又点开一次', () => {
  reader.open('c001-0001')
  const { openTurn } = useReader.getState()
  reader.pick(2)
  expect(useReader.getState().openTurn).toBe(openTurn)
})
