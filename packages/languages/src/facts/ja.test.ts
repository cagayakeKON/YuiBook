import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { japaneseFacts } from './ja.ts'
import { openTable } from './table.ts'

/** 随应用一起的那一份，不是另外编的 */
const table = openTable(new TextDecoder().decode(gunzipSync(readFileSync(new URL('../../../../apps/web/public/words/ja.bin', import.meta.url)))))
const facts = (lemma: string, reading: string, pos = 'VERB', type?: string, form?: string[]) => japaneseFacts({ lemma, reading, pos, type, form }, table)

describe('分词切错的、只知道大类的', () => {
  test('小假名开头的不是一个词；感叹词和 っぽい 不算', () => {
    expect(facts('ゅか', '', 'NOUN')).toEqual({ broken: true })
    expect(facts('ぁ', '', 'INTJ')).not.toHaveProperty('broken')
    expect(facts('っぽい', '', 'ADJ')).not.toHaveProperty('broken')
  })
  test.each([
    ['静か', 'しずか', 'na'],
    ['大変', 'たいへん', 'na'],
    ['綺麗', 'きれい', 'na'],
    ['辛い', 'つらい', undefined],
    ['赤い', 'あかい', undefined],
  ])('AI 只说是形容词的 %s，看得出是不是形容动词', (lemma, reading, type) => expect(facts(lemma, reading, 'ADJ').type).toBe(type))
})
describe('动词是哪一类', () => {
  test.each([
    ['敷く', 'しく', 'godan', [0]],
    ['帰る', 'かえる', 'godan', [1]],
    ['切る', 'きる', 'godan', [1]],
    ['着る', 'きる', 'kami', [0]],
    ['起きる', 'おきる', 'kami', [2]],
    ['食べる', 'たべる', 'shimo', [2]],
    ['する', '', 'suru', [0]],
    ['値する', 'あたいする', 'suru', [0]],
    ['記憶する', 'きおくする', 'suru', [0]],
    ['来る', 'くる', 'kuru', [1]],
    ['落ちて来る', 'おちてくる', 'kuru', undefined],
    ['食べ始める', 'たべはじめる', 'shimo', undefined],
  ])('%s（%s）', (lemma, reading, type, accent) => {
    expect(facts(lemma, reading)).toEqual({ type, ...(accent && { accent }) })
  })
  test('假名写的，分不清是 寝る 还是 練る，就都不说', () => {
    expect(facts('ねる', '')).toEqual({})
  })
  test('没有读到词表时，看得出来的照样说，看不出来的不说', () => {
    expect(japaneseFacts({ lemma: '敷く', reading: 'しく', pos: 'VERB' }, null)).toEqual({ type: 'godan' })
    expect(japaneseFacts({ lemma: '帰る', reading: 'かえる', pos: 'VERB' }, null)).toEqual({})
  })
  test('一段动词的 られる 可能是被动，也可能是可能；五段的只是被动', () => {
    expect(facts('起きる', 'おきる', 'VERB', undefined, ['passive', 'past']).form).toEqual(['passive_potential', 'past'])
    expect(facts('敷く', 'しく', 'VERB', undefined, ['passive']).form).toBeUndefined()
  })
})
describe('别的词', () => {
  test.each([
    ['勉強', 'べんきょう', 'NOUN', undefined, { type: 'suru', accent: [0] }],
    ['女', 'おんな', 'NOUN', undefined, { accent: [3] }],
    ['涙', 'なみだ', 'NOUN', undefined, { accent: [1] }],
    ['心', 'こころ', 'NOUN', undefined, { accent: [2, 3] }],
    ['君', 'きみ', 'PRON', undefined, { accent: [0] }],
    ['静か', 'しずか', 'ADJ', 'na', { accent: [1] }],
    ['長い', 'ながい', 'ADJ', undefined, { accent: [2] }],
    ['ゆっくりと', '', 'ADV', undefined, { accent: [3] }],
    ['高校生', 'こうこうせい', 'NOUN', undefined, { accent: [3] }],
    ['コーヒー', '', 'NOUN', undefined, { accent: [3] }],
  ])('%s', (lemma, reading, pos, type, expected) => {
    expect(facts(lemma, reading, pos, type)).toEqual(expected)
  })
  test('同一个写法，按读音分开', () => {
    expect(facts('値', 'あたい', 'NOUN').accent).toEqual([0])
    expect(facts('生', 'なま', 'NOUN').accent).toEqual([1])
  })
  test('查不到的什么也不写；人名不查', () => {
    expect(facts('奉仕部', 'ほうしぶ', 'NOUN')).toEqual({})
    expect(facts('平塚', 'ひらつか', 'PROPN', 'person')).toEqual({})
  })
  test('假名写的助词，不会拿到另一个词的重音', () => {
    expect(facts('かも', '', 'ADV')).toEqual({})
    expect(facts('は', '', 'ADP')).toEqual({})
  })
  test('书里没有写原形的读音，只有一种读法时补上', () => {
    expect(facts('生まれる', '')).toEqual({ type: 'shimo', accent: [0], reading: 'うまれる' })
  })
})
describe('查词表', () => {
  test('第一个、最后一个、没有的都不会错', () => {
    const small = openTable('\nあ\t\tt1\n女\tおんな\tn3\n女\tめ\tn1\n鷺\tさぎ\tn0\n')
    expect(small.find('あ')).toEqual([{ reading: '', kinds: 't1' }])
    expect(small.find('女')).toHaveLength(2)
    expect(small.find('鷺')).toEqual([{ reading: 'さぎ', kinds: 'n0' }])
    for (const none of ['', '亜', 'ぁ', '龠']) expect(small.find(none)).toEqual([])
  })
})
