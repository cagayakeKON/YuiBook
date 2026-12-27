import { expect, test } from 'vitest'
import { partSpans } from './partSpans.ts'

const cut = (texts: string[]) => partSpans(texts).map(([a, b]) => texts.join('').slice(a, b))

test('开头的标点跟着前一段，合起来还是原句', () => {
  const texts = ['女は', '、長い髪を', '枕に敷いて', '。」と云う']
  expect(cut(texts)).toEqual(['女は、', '長い髪を', '枕に敷いて。」', 'と云う'])
  expect(cut(texts).join('')).toBe(texts.join(''))
})
test('第一段开头的标点、整段都是标点的不动', () => {
  expect(cut(['「はい', '」', 'と'])).toEqual(['「はい', '」', 'と'])
  expect(cut(['…さあ', '行こう'])).toEqual(['…さあ', '行こう'])
})
test('英语逗号后面的空格也跟着前一段', () => {
  expect(cut(['When it rained', ', she', ' stayed'])).toEqual(['When it rained, ', 'she ', 'stayed'])
})
