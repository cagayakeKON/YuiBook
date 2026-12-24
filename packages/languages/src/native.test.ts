import { describe, expect, it, test } from 'vitest'
import { language, languages, NATIVE } from './index.ts'
import { isNativeLang, matchNativeLanguage, native, nativeLanguages } from './native.ts'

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

describe('母语和界面语言、书的原文语言各自选择', () => {
  it.each([
    [['zh-Hant-TW'], 'zh-Hans'],
    [['zh_CN'], 'zh-Hans'],
    [['fr', 'ja-JP', 'en-US'], 'ja'],
    [['EN-GB', 'ja'], 'en'],
    [['ko'], 'en'],
    [[], 'en'],
  ] as const)('按系统偏好 %j 选择 %s', (wanted, code) => {
    expect(matchNativeLanguage(wanted)).toBe(code)
  })
  it('只接收已支持的母语，提示词使用英语名称', () => {
    expect(nativeLanguages.map(({ code }) => native(code).name)).toEqual(['Simplified Chinese', 'English', 'Japanese'])
    expect([null, '', 'zh', 'fr', 'ja-JP', 'ja', 'en', 'zh-Hans'].filter(isNativeLang)).toEqual(['ja', 'en', 'zh-Hans'])
  })
})
