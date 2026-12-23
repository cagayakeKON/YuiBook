import { expect, test } from 'vitest'
import { listener } from '../index.ts'
import { testDictionary } from '../testing.ts'
import { sayNumber as sayEnglish } from './en.ts'
import { sayNumber as sayJapanese } from './ja.ts'

const ja = await listener('ja', async () => testDictionary())
const en = await listener('en', async () => testDictionary())
const readEnglish = (text: string) => en.read({ text, words: [] }).text

test('日语：写法不同、念起来一样的，变成一样的音', () => {
  const same = (a: string, b: string) => expect(ja.hear(a).text).toBe(ja.hear(b).text)
  same('東京へ行く', 'とうきょうへ行く')
  same('３人', '3人')
  same('まぁ、', 'まあ')
  same('ラーメン', 'らあめん')
  same('続く', 'つずく')
  expect(ja.hear('。、「」……').text).toBe('')
})
test('日语：每个音都知道是从第几个字来的', () => {
  const { text, from } = ja.hear('雨が、降る')
  expect(text).toBe('あめがふる')
  expect(from).toEqual([0, 0, 1, 3, 4])
})
test('日语：原文用分好的词，书里注的读音优先；识别出的人名也按书里的读', () => {
  expect(ja.read({ text: '雪乃が来た', words: [{ at: [0, 2], reading: 'ゆきの' }, { at: [2, 3] }, { at: [3, 4], reading: 'き' }, { at: [4, 5] }] }).text).toBe('ゆきのがきた')
  ja.learn([{ text: '由比ヶ浜結衣', ruby: [{ at: [0, 4], value: 'ゆいがはま' }] }])
  expect(ja.hear('由比ヶ浜').text).toBe('ゆいがはま')
})
test('日语的数字', () => {
  expect(['0', '10', '300', '8600', '2016', '10000', '090'].map(sayJapanese)).toEqual(['ぜろ', 'じゅう', 'さんびゃく', 'はっせんろっぴゃく', 'にせんじゅうろく', 'いちまん', 'ぜろきゅうぜろ'])
})
test('英语：大小写、标点、缩写和数字不影响', () => {
  expect(readEnglish('“Don’t go,” said Mr. Smith.')).toBe('dontgosaidmistersmith')
  expect(en.hear("don't go said mister smith").text).toBe('dontgosaidmistersmith')
  expect(readEnglish('In 1865, 21 cafés & 1,200 men')).toBe('ineighteensixtyfivetwentyonecafesandonethousandtwohundredmen')
  expect(readEnglish('the 21st, 2nd and 30th')).toBe('thetwentyfirstsecondandthirtieth')
})
test('英语：每个字母都知道是从第几个字来的', () => {
  const { text, from } = en.hear('I am 7')
  expect(text).toBe('iamseven')
  expect(from).toEqual([0, 2, 3, 5, 5, 5, 5, 5])
})
test('英语的数字', () => {
  expect(['0', '15', '342', '1900', '1905', '2016', '007'].map(sayEnglish)).toEqual(['zero', 'fifteen', 'threehundredfortytwo', 'nineteenhundred', 'nineteenohfive', 'twothousandsixteen', 'zerozeroseven'])
})
test('没有写怎么听的语言，说明白', async () => {
  await expect(listener('fr', async () => testDictionary())).rejects.toThrow('language.unknown')
})
