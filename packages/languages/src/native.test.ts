import { describe, expect, test } from 'vitest'
import { language, languages, NATIVE, native } from './index.ts'

test('没有专门写过的母语也说得出名字', () => {
  expect(native(NATIVE).name).toBe('Simplified Chinese')
  expect(native('ko').name).toBe('Korean')
})
test.each(languages)('$code：试的那一句读得出是一整句，像这种语言', (l) => {
  expect(l.sentences(l.explain.trial)).toEqual([l.explain.trial])
  expect(l.looksLikeSentence(l.explain.trial)).toBe(true)
  expect(l.explain.leaks(l.explain.trial)).toBe(true)
})
describe('译文里混着没有翻译的原文', () => {
  test.each([
    ['ja', '雨还在下，她一句话也没有说。', false],
    ['ja', '她说了一句「おかえりなさい」，然后笑了。', false],
    ['ja', '爱丽丝（アリス）坐在河边。', false],
    ['ja', '雨がまだ降っている。', true],
    ['ja', '那天彼女は何も言わなかったのだ。', true],
    ['ja', '……', false],
    ['en', 'Alice 坐在 Dinah 旁边。', false],
    ['en', '她说“I do not know what you mean”。', false],
    ['en', '她 was sitting by her sister on the bank。', true],
  ])('%s：%s', (code, text, leaks) => {
    expect(language(code).explain.leaks(text)).toBe(leaks)
  })
})
