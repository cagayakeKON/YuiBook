import { nativeLanguages } from '@yuibook/languages'
import { terms } from '@yuibook/locales'
import { expect, test } from 'vitest'
import { termsOf } from './terms.ts'

test('能选的每种母语都有一份词性的叫法', () => {
  expect(Object.keys(terms).sort()).toEqual(nativeLanguages.map((l) => l.code).sort())
})
test.each([
  ['zh-Hans', '五段动词', '一段动词', '名词·サ变', '重音 0', '被动或可能·过去'],
  ['en', 'godan verb', 'ichidan verb', 'noun, suru verb', 'accent 0', 'passive or potential, past'],
  ['ja', '五段動詞', '下一段動詞', '名詞・サ変', 'アクセント 0', '受身・可能・過去'],
])('日语书，解释语言是 %s', (native, godan, shimo, suru, accent, form) => {
  const t = termsOf('ja', native)
  expect([t.word({ pos: 'VERB', type: 'godan' }), t.word({ pos: 'VERB', type: 'shimo' }), t.word({ pos: 'NOUN', type: 'suru' }), t.accent([0]), t.form({ pos: 'VERB', form: ['passive_potential', 'past'] })]).toEqual([godan, shimo, suru, accent, form])
})
test('同一个代码，日语书和英语书叫法不同', () => {
  expect([termsOf('ja', 'zh-Hans').word({ pos: 'ADP' }), termsOf('en', 'zh-Hans').word({ pos: 'ADP' })]).toEqual(['助词', '介词'])
  expect([termsOf('ja', 'en').word({ pos: 'ADJ' }), termsOf('en', 'en').word({ pos: 'ADJ' })]).toEqual(['i-adjective', 'adjective'])
  expect([termsOf('ja').form({ pos: 'VERB', form: ['past'] }), termsOf('en').form({ pos: 'VERB', form: ['past'] })]).toEqual(['过去', '过去式'])
})
test('不知道是什么词就不写；几种重音都写；没有这种叫法的退回大类', () => {
  const t = termsOf('ja', 'zh-Hans')
  expect(t.word({ pos: 'X' })).toBe('')
  expect(t.accent([2, 3])).toBe('重音 2·3')
  expect(t.word({ pos: 'VERB', type: 'unheard' })).toBe('动词')
})
