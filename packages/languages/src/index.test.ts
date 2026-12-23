import { describe, expect, test } from 'vitest'
import { detectLanguage, language, languages } from './index.ts'

describe('认语言', () => {
  test.each([
    ['女は長い髪を枕に敷いて', 'ja'],
    ['カムパネルラ', 'ja'],
    ['瓜実顔', 'ja'],
    ['peep', 'en'],
    ['I', 'en'],
    ['Aさんは「OK」と言った', 'ja'],
    // 什么都认不出时，用第一种
    ['123', 'ja'],
    ['', 'ja'],
  ])('%s 是 %s', (text, code) => {
    expect(detectLanguage(text).code).toBe(code)
  })
  test('没有的语言直接报错，不悄悄换成别的', () => {
    expect(() => language('xx')).toThrow('language.unknown')
  })
})

describe('导入时猜语言', () => {
  test.each([
    ['日语小说', '女は長い髪を枕に敷いて、輪郭の柔らかな瓜実顔をその中に横たえている。', 'ja'],
    ['夹着英语的日语', '「Hello.」と彼は言った。わたしは返事をしないで、ただ本を読んでいた。', 'ja'],
    ['英语小说', 'Dorothy lived in the midst of the great Kansas prairies, with Uncle Henry, and it was a long way to the town.', 'en'],
    ['中文', '他说这件事情很重要，我们应该马上去看一看，不然就来不及了。', null],
    ['德语', 'Der Mann ging langsam durch den Wald und sah nach oben, wo die Vögel sangen.', null],
    ['没有字', '……　123', null],
  ])('%s', (_name, text, expected) => {
    expect(languages.filter((l) => l.share(text) >= 0.7).map((l) => l.code)).toEqual(expected ? [expected] : [])
  })
})

describe('是整句还是单词', () => {
  test.each([
    ['ja', '瓜実顔', false],
    ['ja', 'とうてい死にそうには見えない。', true],
    ['en', 'take care of', false],
    ['en', 'There was nothing so very remarkable in that.', true],
    ['en', 'a b c d e f', true],
  ])('%s：%s', (code, text, sentence) => {
    expect(language(code).looksLikeSentence(text)).toBe(sentence)
  })
})

test.each(languages)('$code：越长的句子，读得越久、占得越宽', (l) => {
  expect(l.seconds(l.sample)).toBeGreaterThan(0)
  expect(l.seconds(l.sample.repeat(10))).toBeGreaterThan(l.seconds(l.sample))
  expect(l.width(l.sample.repeat(10))).toBeGreaterThan(l.width(l.sample))
})
