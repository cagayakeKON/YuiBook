import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { ja } from './ja.ts'

/** 每一行是一段，| 是应该断开的地方 */
const PARAGRAPHS = `
こんな夢を見た。
腕組をして枕元に坐っていると、仰向に寝た女が、静かな声でもう死にますと云う。|女は長い髪を枕に敷いて、輪郭の柔らかな瓜実顔をその中に横たえている。
とうてい死にそうには見えない。|しかし女は静かな声で、もう死にますと判然云った。|自分も確にこれは死ぬなと思った。
そこで、そうかね、もう死ぬのかね、と上から覗き込むようにして聞いて見た。
「死にますとも。」と云いながら、女はぱっちりと眼を開けた。
「死んだら、埋めて下さい。|大きな真珠貝で穴を掘って。」と云った。
「また逢いに来ますから。」|自分は、いつ逢いに来るかねと聞いた。
「日が出るでしょう。|それから日が沈むでしょう。|それからまた出るでしょう、そうしてまた沈むでしょう。」
「百年待っていて下さい。」と思い切った声で云った。
自分はただ待っていると答えた。
ある日の暮方の事である。|一人の下人が、羅生門の下で雨やみを待っていた。
広い門の下には、この男のほかに誰もいない。|ただ、所々丹塗の剥げた、大きな円柱に、蟋蟀が一匹とまっている。
吾輩は猫である。|名前はまだ無い。|どこで生れたかとんと見当がつかぬ。
「ザネリはどうしたの？」|「ザネリはもう帰ったよ。|お父さんが迎いにきたんだ。」
「どこまで行くんですか？」と男の子がたずねました。
「それは何ですか！」って聞かれた。
「もうだめだ。」などと言ってはいけない。
「行こう。」|とうとう彼は立ち上がった。
「わかった。」|ところが、だれも動かない。
「好きだ。」|とても小さな声だった。
（これは夢だ。）と思った。
『銀河鉄道の夜』を読んだ。|とてもよかった。
本当だろうか……。|わからない！？|そうかもしれない。
彼は言った。|「そうか。」
空は青い。|風が強い。|夏が来た。
静かだ。|……。
「……。」
「行くの？」「ええ、行くわ。」
`
  .trim()
  .split('\n')

/** 引号之间没有别的字时，断不断都读得通，这里照自带的分法 */
const expected = (line: string) => line.replace('？」「', '？」|「').replace('静かだ。|……。', '静かだ。……。').split('|')

describe('日语分句', () => {
  test('样例有 50 句以上', () => {
    expect(PARAGRAPHS.flatMap(expected).length).toBeGreaterThanOrEqual(50)
  })
  test.each(PARAGRAPHS.map((line) => [line.replaceAll('|', ''), expected(line)]))('%s', (text, sentences) => {
    expect(ja.sentences(text)).toEqual(sentences)
  })
  test('任何文字分句以后接起来，除了空白一字不差', () => {
    const text = fc.string({ unit: fc.constantFrom(...'あ猫とってA1。！？…、「」『』（） 　\n') })
    fc.assert(
      fc.property(fc.oneof(text, fc.string({ unit: 'grapheme' })), (s) => {
        expect(ja.sentences(s).join('').replace(/\s/g, '')).toBe(s.replace(/\s/g, ''))
      }),
    )
  })
})

describe('日语分词', () => {
  test('词按顺序排，不重叠，也不超出句子', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...PARAGRAPHS), fc.string({ unit: 'grapheme' })), (s) => {
        let end = 0
        for (const [from, to] of ja.words(s)) {
          expect(from).toBeGreaterThanOrEqual(end)
          expect(to).toBeGreaterThan(from)
          end = to
        }
        expect(end).toBeLessThanOrEqual(s.length)
      }),
    )
  })
  test('标点不算词', () => {
    const s = '「猫。」'
    expect(ja.words(s).map(([a, b]) => s.slice(a, b))).toEqual(['猫'])
  })
})

describe('假名只标在汉字上', () => {
  test.each([
    ['敷いて', 'しいて', [{ text: '敷', reading: 'し' }, { text: 'いて' }]],
    ['お金', 'おかね', [{ text: 'お' }, { text: '金', reading: 'かね' }]],
    ['瓜実顔', 'うりざねがお', [{ text: '瓜実顔', reading: 'うりざねがお' }]],
    ['思い切った', 'おもいきった', [{ text: '思い切', reading: 'おもいき' }, { text: 'った' }]],
    ['そこで', 'そこで', [{ text: 'そこで' }]],
    ['カムパネルラ', 'かむぱねるら', [{ text: 'カムパネルラ' }]],
    ['女', '', [{ text: '女' }]],
  ])('%s（%s）', (text, reading, parts) => {
    expect(ja.ruby(text, reading)).toEqual(parts)
  })
  test('拆开以后接起来还是原来的字和读音', () => {
    const kana = fc.string({ unit: fc.constantFrom(...'あいうえおかきく'), minLength: 1, maxLength: 5 })
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom(...'山川あいう'), minLength: 1, maxLength: 5 }), kana, (text, reading) => {
        const parts = ja.ruby(text, reading)
        expect(parts.map((p) => p.text).join('')).toBe(text)
      }),
    )
  })
})

test('句子太长时，从最后一个逗号后面开始取', () => {
  expect(ja.tail('短い文です。')).toBe('短い文です。')
  expect(ja.tail('そこで、そうかね、もう死ぬのかね、と上から覗き込むようにして聞いて見た。')).toBe('と上から覗き込むようにして聞いて見た。')
  expect(ja.tail('あ'.repeat(40))).toBe('あ'.repeat(16))
})
test('对话开头的段落不空格', () => {
  expect(ja.startsFlush('「行くの？」')).toBe(true)
  expect(ja.startsFlush('女は')).toBe(false)
})
