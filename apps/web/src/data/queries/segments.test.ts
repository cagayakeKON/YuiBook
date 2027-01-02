import { language } from '@yuibook/languages'
import type { TextMark, Word } from '@yuibook/shared'
import { describe, expect, test } from 'vitest'
import { around, brief, cutting, glosses, heldGroups, heldIn, markText, markWord, pieces, plain, printed, tailFrom } from './segments.ts'

const word = (at: [number, number], lemma = ''): Word => ({ at, lemma, pos: 'NOUN', meaning: '', note: '' })
/** 「女は、髪。」 */
const line = { text: '「女は、髪。」', words: [word([1, 2], '女'), word([2, 3], 'は'), word([4, 5], '髪')] }

test('切成词和标点，接起来和原句一样', () => {
  const list = pieces(line)
  expect(list.map((p) => p.text)).toEqual(['「', '女', 'は', '、', '髪', '。」'])
  expect(list.map((p) => p.n)).toEqual([undefined, 0, 1, undefined, 2, undefined])
})

describe('逐词对照时标点跟着词走', () => {
  test('开引号跟后一个，其余跟前一个', () => {
    expect(glosses(line).map((g) => g.before + g.text + g.after)).toEqual(['「女', 'は、', '髪。」'])
  })
  test('句子中间的引号也一样', () => {
    const s = { text: 'と「髪」', words: [word([0, 1]), word([2, 3])] }
    expect(glosses(s).map((g) => g.before + g.text + g.after)).toEqual(['と', '「髪」'])
  })
  test('没有解释的字自己一格，不算进旁边的词里', () => {
    const s = { text: 'small, for the lumber to build it end.', words: [word([0, 5]), word([7, 10]), word([15, 21]), word([25, 30]), word([34, 37])] }
    const list = glosses(s)
    expect(list.map((g) => g.before + g.text + g.after.trimEnd())).toEqual(['small,', 'for', 'the', 'lumber', 'to', 'build', 'it', 'end.'])
    expect(list.filter((g) => g.word).map((g) => g.n)).toEqual([0, 1, 2, 3, 4])
    expect(new Set(list.map((g) => g.n)).size).toBe(list.length)
  })
  test('没有词就没有对照', () => {
    expect(glosses({ text: '……', words: [] })).toEqual([])
  })
})

test('一段最后几个字连着走，不单独留一两个字在一行', () => {
  expect(tailFrom(['死ぬ', 'の', 'かな', 'と', '思っ', 'た', '。'])).toBe(4)
  expect(tailFrom(['と', 'ありません', '。'])).toBe(1)
  // 词太长就不硬连，不然那一行会空出一大块
  expect(tailFrom(['の', 'コンピューター', 'だ', '。'])).toBe(2)
  expect(tailFrom(['。'])).toBe(0)
  expect(tailFrom([])).toBe(0)
})
test('重新切过词的一句，段末连着走的还是原来那几个字', () => {
  const ja = language('ja')
  const held = (text: string, cut: [number, number][], marks: TextMark[] = []) => heldIn({ text, words: cut.map((at) => word(at)), marks }, { show: true, lang: ja })
  const KUCHI: [number, number][] = [
    [0, 2],
    [2, 5],
    [5, 6],
    [6, 8],
  ]
  expect(held('もうくちきかない。', KUCHI)).toEqual([[6, 9]])
  // 最后一个词太长：只连它最后两个字。上面有注音的不切
  expect(
    held('彼は死んでしまいました。', [
      [0, 1],
      [1, 2],
      [2, 11],
    ]),
  ).toEqual([
    [9, 11],
    [11, 12],
  ])
  expect(
    held(
      'それは雪景色。',
      [
        [0, 3],
        [3, 6],
      ],
      [{ at: [3, 6], type: 'ruby', value: 'ゆきげしき' }],
    ),
  ).toEqual([[3, 7]])
  const at = (from: number, to: number) => ({ from, to })
  const groups = (list: { from: number; to: number }[], ranges: [number, number][]) => heldGroups(list, ranges).map((g) => [g.held, g.items.map((i) => i.from)])
  expect(groups([at(0, 2), at(2, 4), at(4, 8), at(8, 9)], [[6, 9]])).toEqual([
    [false, [0]],
    [false, [2]],
    [true, [4, 8]],
  ])
  expect(groups([at(0, 2), at(2, 6), at(6, 8), at(8, 9)], [[6, 9]])).toEqual([
    [false, [0]],
    [false, [2]],
    [true, [6, 8]],
  ])
  expect(
    groups(
      [at(0, 9), at(9, 11), at(11, 12)],
      [
        [9, 11],
        [11, 12],
      ],
    ),
  ).toEqual([
    [false, [0]],
    [true, [9]],
    [true, [11]],
  ])
})

describe('标出要突出的部分', () => {
  test('标出一个词，其余的合成一段', () => {
    expect(markWord(line, '女')).toEqual([{ text: '「', mark: false }, { text: '女', mark: true }, { text: 'は、髪。」' }].map((s) => expect.objectContaining(s)))
    expect(plain(markWord(line, '女'))).toBe(line.text)
  })
  test('找文字时不分大小写，标出来的是原来的写法', () => {
    expect(markText('White Rabbit', 'rabbit')).toEqual([{ text: 'White ' }, { text: 'Rabbit', mark: true }])
  })
  test('找不到就整段照原样', () => {
    expect(markText('White Rabbit', 'x')).toEqual([{ text: 'White Rabbit' }])
    expect(markText('White Rabbit', '')).toEqual([{ text: 'White Rabbit' }])
  })
})

describe('只有一行时，保证看得到要找的词', () => {
  test('前面太长就省略', () => {
    const cut = around([{ text: 'あいうえおかきくけこさしすせそ' }, { text: '髪', mark: true }, { text: 'を' }], '')
    expect(plain(cut)).toBe('…けこさしすせそ髪を')
  })
  test('英语从一个完整的词开始', () => {
    const cut = around([{ text: 'Alice was beginning to get very tired of ' }, { text: 'sitting', mark: true }], ' ')
    expect(plain(cut)).toBe('…very tired of sitting')
  })
  test('前面不长，或者没有要突出的，就不动', () => {
    const short = [{ text: '女は' }, { text: '髪', mark: true }]
    expect(around(short, '')).toBe(short)
    const none = [{ text: 'あ'.repeat(40) }]
    expect(around(none, '')).toBe(none)
  })
})

test.each([
  ['长的；远的', '长的'],
  ['（身体）横着，躺', '横着'],
  ['to lie, to rest', 'to lie'],
  ['長い、遠い', '長い'],
  ['（只有括号）', '（只有括号）'],
])('意思太长时只取第一个：%s → %s', (meaning, short) => {
  expect(brief(meaning)).toBe(short)
})

describe('照原书的样子标注音', () => {
  const lang = language('ja')
  const ruby = (from: number, to: number, value: string): TextMark => ({ at: [from, to], type: 'ruby', value })
  const show = (text: string, marks: TextMark[], reading?: string, at = 0) =>
    printed(text, at, marks, { show: true, reading, lang })
      .map((p) => (p.ruby ? `${p.text}(${p.ruby})` : p.text))
      .join('')

  test('印了的照书上的，位置从这个词开始算；没印也没有读音的空着', () => {
    const marks = [ruby(3, 4, 'ひら'), ruby(4, 5, 'つか')]
    expect(show('平塚', marks, 'ひらつか', 3)).toBe('平(ひら)塚(つか)')
    expect(show('先生', marks, undefined, 5)).toBe('先生')
  })
  test('没印的用词的读音', () => {
    expect(show('先生', [], 'せんせい')).toBe('先生(せんせい)')
    expect(show('読んで', [], 'よんで')).toBe('読(よ)んで')
    expect(show('平塚', [ruby(0, 1, 'ひら'), ruby(1, 2, 'つか')], 'ひらつか')).toBe('平(ひら)塚(つか)')
  })
  test('只印了一部分时：合得上就用完整的读音，合不上就只标印了的', () => {
    expect(show('学校', [ruby(0, 1, 'がつ')], 'がっこう')).toBe('学校(がっこう)')
    expect(show('本気', [ruby(0, 1, 'マ')], 'ほんき')).toBe('本(マ)気')
  })
  test('不显示就什么都没有', () => {
    expect(printed('平塚', 0, [ruby(0, 2, 'ひらつか')], { show: false, reading: 'ひらつか', lang })).toEqual([{ text: '平塚' }])
  })
  test('强调和字里的图各自分开，注音不会被切断', () => {
    const marks: TextMark[] = [
      { at: [0, 2], type: 'em' },
      { at: [3, 4], type: 'image', value: 'i001.png' },
    ]
    expect(printed('あいう\ufffc', 0, marks, { show: true, lang })).toEqual([{ text: 'あい', em: true }, { text: 'う' }, { text: '\ufffc', image: 'i001.png' }])
    expect(printed('本気', 0, [ruby(0, 2, 'マジ'), { at: [0, 1], type: 'em' }], { show: true, lang })).toEqual([{ text: '本気', ruby: 'マジ', em: true }])
  })
})

describe('剪下一个词和前后的几个字', () => {
  const ja = '女は長い髪を枕に敷いて、輪郭の柔らかな瓜実顔をその中に横たえている。'
  const cut = (text: string, word: string, space: '' | ' ' = '') => {
    const from = text.indexOf(word)
    const c = cutting(text, [from, from + word.length], space)
    return `${c.cutBefore ? '…' : ''}${c.before}[${c.text}]${c.after}${c.cutAfter ? '…' : ''}`
  }
  test('日语前后各五个字；到了句首、句尾就不算剪断', () => {
    expect(cut(ja, '敷いて')).toBe('…い髪を枕に[敷いて]、輪郭の柔…')
    expect(cut(ja, '長い')).toBe('女は[長い]髪を枕に敷…')
    expect(cut(ja, '横たえている')).toBe('…をその中に[横たえている]。')
  })
  test('英语不从单词中间剪', () => {
    const en = 'Alice was beginning to get very tired of sitting by her sister on the bank.'
    expect(cut(en, 'sitting', ' ')).toBe('…very tired of [sitting] by her sister…')
    expect(cut(en, 'was', ' ')).toBe('Alice [was] beginning to…')
    expect(cut('Incomprehensibilities were', 'were', ' ')).toBe('…[were]')
  })
  test('两个编码合成的字不剪开', () => {
    expect(cut('𠮟𠮟𠮟𠮟る人', 'る')).not.toMatch(/(?:^|[^\ud800-\udbff])[\udc00-\udfff]/)
  })
})
