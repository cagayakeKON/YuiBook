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
  reader.open('c001-0001', { word: 1 })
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
test('点句子结构、语法里的一段，标出它碰到的整个词；选一个词就放开', () => {
  reader.open('c001-0001')
  reader.locate([6, 15], 'structure')
  expect(open()).toEqual({ id: 'c001-0001', word: null, span: [6, 15] })
  expect(markedWords(s, open())).toEqual([1, 2])
  reader.pick(3)
  expect(open()).toEqual({ id: 'c001-0001', word: 3 })
  reader.locate(null, 'structure')
  expect(markedWords(s, open())).toBeNull()
})

test('手指点在哪个词上，只用来让正文停住，不替用户选中', () => {
  reader.open('c001-0001', { near: 3 })
  expect(open()).toEqual({ id: 'c001-0001', word: null })
  expect(useReader.getState().anchor).toEqual({ id: 'c001-0001', word: 3 })
})
test('每次点开都从词语看起，同一句再点也算；选词、朗读走到下一句、查完回来都不算', () => {
  const now = () => {
    const { openTurn, part } = useReader.getState()
    return { openTurn, part }
  }
  reader.open('c001-0001')
  const { openTurn } = now()
  reader.turn('grammar')
  reader.pick(2)
  expect(now()).toEqual({ openTurn, part: 'words' })
  reader.turn('note')
  reader.lookUp(true)
  reader.lookUp(false)
  reader.follow('c001-0002')
  expect(open()).toEqual({ id: 'c001-0002', word: null })
  expect(now()).toEqual({ openTurn, part: 'note' })
  reader.open('c001-0002')
  expect(now()).toEqual({ openTurn: openTurn + 1, part: 'words' })
  reader.turn('structure')
  reader.close()
  reader.open('c001-0002')
  expect(now()).toEqual({ openTurn: openTurn + 2, part: 'words' })
})
test('要写笔记时换到笔记；写完了不会因为转屏幕又打开输入框', () => {
  reader.open('c001-0001')
  reader.note()
  expect(useReader.getState()).toMatchObject({ noting: 1, part: 'note' })
  reader.noted()
  expect(useReader.getState()).toMatchObject({ noting: 0, part: 'note' })
})
