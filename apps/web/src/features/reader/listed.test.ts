import type { Word } from '@yuibook/shared'
import { expect, test } from 'vitest'
import type { Sentence } from '../../data/index.ts'
import { listed } from './listed.ts'

/** 按写法在句子里找位置，一个接一个 */
function sentence(text: string, words: [written: string, more: Partial<Word>][]): Sentence {
  let from = 0
  const list = words.map(([written, more]): Word => {
    const start = text.indexOf(written, from)
    from = start + written.length
    return { at: [start, from], lemma: written, pos: 'VERB', meaning: '', note: '', ...more }
  })
  return { id: 'c001-0001', text, words: list, grammar: [], phrases: [], translation: '', structure: '' } as unknown as Sentence
}
const see = { lemma: '見る', lemmaReading: 'みる' }
const forms = (x: ReturnType<typeof listed>['main'][number]) => x.spots.map((s) => s.text.slice(...s.word.at))

test('同一个词、意思一样，只列一张，写成的几种样子都写上', () => {
  const s = sentence('見ても見たが見た。', [
    ['見て', { ...see, meaning: '看' }],
    ['見た', { ...see }],
    ['見た', { ...see, meaning: '看' }],
  ])
  const { main } = listed(s, 1)
  expect(main).toHaveLength(1)
  expect(main[0]).toMatchObject({ text: '見て', on: true, word: { meaning: '看' } })
  expect(main.map(forms)).toEqual([['見て', '見た']])
})
test('意思不同的分开列，只有点的那张亮着', () => {
  const s = sentence('夢を見た人を見る。', [
    ['見た', { ...see, meaning: '做（梦）' }],
    ['見る', { ...see, meaning: '看' }],
  ])
  const { main } = listed(s, 1)
  expect(main.map((x) => [x.word.meaning, x.on, forms(x)])).toEqual([
    ['做（梦）', false, ['見た']],
    ['看', true, []],
  ])
})
test('同一变形出现两次，合并后仍定位到点中的那一次，摘录沿用原句坐标', () => {
  const s = sentence('見た、また見た。', [
    ['見た', { ...see, meaning: '看' }],
    ['見た', { ...see }],
  ])
  const { main } = listed(s, 1)
  expect(main).toHaveLength(1)
  expect(main[0]).toMatchObject({ on: true, word: { at: [5, 7], meaning: '看' }, spots: [{ text: s.text, word: { at: [5, 7] } }] })
  expect(main.map(forms)).toEqual([['見た']])
})
test('首个词还没释义时，同原形后续的不同词义仍要分开', () => {
  const s = sentence('見た、見た、見た。', [
    ['見た', see],
    ['見た', { ...see, meaning: '做（梦）' }],
    ['見た', { ...see, meaning: '看' }],
  ])
  expect(listed(s, 2).main.map((x) => [x.word.meaning, x.on])).toEqual([
    ['做（梦）', false],
    ['看', true],
  ])
})
test('点中有释义的功能词，它还在原来的位置，只是亮着；另一个同形词不亮', () => {
  const s = sentence('雨は雪は', [
    ['は', { pos: 'ADP', meaning: '主题' }],
    ['は', { pos: 'ADP', meaning: '主题' }],
  ])
  const { main, particles } = listed(s, 1)
  expect(main).toEqual([])
  expect(particles).toMatchObject([
    { text: 'は', on: false, word: { at: [1, 2] } },
    { text: 'は', on: true, word: { at: [3, 4] } },
  ])
})
test('写法和原形只差大小写，不算不一样', () => {
  expect(listed(sentence('Rain fell.', [['Rain', { lemma: 'rain', pos: 'NOUN' }]]), null).main[0]?.spots).toEqual([])
})
test('助词写在下面：没有意思的不写，点了才写', () => {
  const s = sentence('雨が雪は', [
    ['雨', { pos: 'NOUN' }],
    ['が', { pos: 'ADP' }],
    ['雪', { pos: 'NOUN' }],
    ['は', { pos: 'ADP', meaning: '主题' }],
  ])
  const names = (picked: number | null) => listed(s, picked).particles.map((x) => x.text)
  expect(names(null)).toEqual(['は'])
  expect(names(1)).toEqual(['が', 'は'])
})
