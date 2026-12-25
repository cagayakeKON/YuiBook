import { language } from '@yuibook/languages'
import { describe, expect, test } from 'vitest'
import { arrange, citations, exampleOf, leadOf, type Natural, pairUp, patternAt } from './study.ts'

const { width } = language('ja')

describe('单词表怎么排', () => {
  test.each([
    [
      '都放得下就两个一行',
      [true, true, true, true],
      [
        [0, 1],
        [2, 3],
      ],
    ],
    ['落单的占满一行', [true, true, true], [[0, 1], [2]]],
    ['长的自己一行，前后不调换', [true, false, true, true], [[0], [1], [2, 3]]],
    ['都放不下', [false, false], [[0], [1]]],
    ['没有词', [], []],
  ])('%s', (_, fits, rows) => {
    expect(pairUp(fits)).toEqual(rows)
  })
})

describe('每一格怎么排', () => {
  // 手机上的样子：一栏能写字的地方约 160
  const room = { width: 371, gap: 12, pad: 20, apart: 10, sound: 36, actions: 72, em: 16, above: true }
  const short: Natural = { reading: 40, lemma: 44, meaning: 32, line: 50 }
  const shapes = (cells: Natural[], more: Partial<typeof room> = {}) => arrange(cells, { ...room, ...more }).shapes

  test('短的两个一行；意思写不下一行的占满一行；再长的写到下面', () => {
    expect(shapes([short, short])).toEqual(['half', 'half'])
    expect(shapes([short, { ...short, meaning: 150 }])).toEqual(['row', 'row'])
    expect(shapes([{ ...short, meaning: 900 }])).toEqual(['flow'])
  })
  test('右上角的喇叭、右下角的两个按钮要用的地方，选中以前就留着', () => {
    expect(shapes([short, { ...short, line: 88 }])).toEqual(['row', 'row'])
    expect(shapes([short, { ...short, reading: 124 }])).toEqual(['row', 'row'])
    expect(shapes([short, { ...short, line: 87, reading: 123 }])).toEqual(['half', 'half'])
  })
  test('意思从同一个地方写起，特别长的那个词不把别的往右推', () => {
    expect(arrange([short, { ...short, lemma: 80 }], room).head).toBe(80)
    expect(arrange([short, { ...short, lemma: 200 }], room).head).toBe(48)
  })
  test('读音写在原形下面的语言，意思旁边有两行，可以换一次行', () => {
    const wide = { width: 671, gap: 26, pad: 24, apart: 16 }
    const long = { reading: 50, lemma: 60, meaning: 224, line: 20 }
    expect(shapes([long, long], wide)).toEqual(['row', 'row'])
    expect(shapes([long, long], { ...wide, above: false })).toEqual(['half', 'half'])
  })
  test('没有词，或者窄得什么都放不下，也不出错', () => {
    expect(shapes([])).toEqual([])
    expect(shapes([short, short], { width: 90 })).toEqual(['flow', 'flow'])
  })
})

describe('收起来时写的那一截', () => {
  test('只写第一句，说明后面还有', () => {
    expect(leadOf('主干是「先生は…問をかけました」。「指しながら」是同时进行的动作。', width)).toEqual({ phrases: ['主干是「先生は…問をかけました」'], more: true })
  })
  test('只有一句就全写上，按标点分开', () => {
    expect(leadOf('没有主语，直接交代时间，是讲故事的开头方式。', width)).toEqual({ phrases: ['没有主语，', '直接交代时间，', '是讲故事的开头方式'], more: false })
  })
  test('第一句太长，停在标点那里，不切断词', () => {
    const { phrases, more } = leadOf('「…坐っていると」交代场景，主语是省略的“我”；逗号后主语换成「女が」，核心是「女が…と云う」。', width)
    expect(phrases.join('')).toBe('「…坐っていると」交代场景，主语是省略的“我”…')
    expect(more).toBe(true)
  })
  test('英语的缩写和小数不算一句的结尾', () => {
    expect(leadOf('“Tired of” has two parts. Alice is bored.', width).phrases.join('')).toBe('“Tired of” has two parts')
  })
  test('空的', () => {
    expect(leadOf('  ', width)).toEqual({ phrases: [], more: false })
  })
})

describe('例句和译文', () => {
  test.each([
    ['日语接中文', '窓が開いている。窗户开着。', 'ja', 'zh-Hans', '窓が開いている。', '窗户开着。'],
    ['英语接中文', 'It began to rain. 开始下雨了。', 'en', 'zh-Hans', 'It began to rain.', '开始下雨了。'],
    ['日语接英语', '窓が開いている。The window is open.', 'ja', 'en', '窓が開いている。', 'The window is open.'],
    ['只有例句', 'The door had to be repaired.', 'en', 'zh-Hans', 'The door had to be repaired.', ''],
    ['例句自己有两句', '雨だ。傘がない。', 'ja', 'zh-Hans', '雨だ。傘がない。', ''],
    ['两句都是英语，解释也是英语', 'It began to rain. It started raining.', 'en', 'en', 'It began to rain.', 'It started raining.'],
    ['两句都是英语，解释是中文', 'He ran. She followed.', 'en', 'zh-Hans', 'He ran. She followed.', ''],
  ])('%s', (_, example, lang, native, source, translation) => {
    expect(exampleOf(example, lang, native)).toEqual({ source, translation })
  })
})

describe('解释里说的是原句的哪几个字', () => {
  const sentence = '女は長い髪を枕に敷いて、その中に横たえている。'
  test('引号里和原句一样、只有一处的才算', () => {
    expect(citations('一个主语「女は」带两个动作：「敷いて」和「見て」。', sentence)).toEqual([{ text: '一个主语「' }, { text: '女は', at: [0, 2] }, { text: '」带两个动作：「' }, { text: '敷いて', at: [8, 11] }, { text: '」和「見て」。' }])
  })
  test('出现两次的不猜', () => {
    expect(citations('「に」表示地点。', sentence)).toEqual([{ text: '「に」表示地点。' }])
  })
  test.each([
    ['〜ている', [19, 22]],
    ['〜た', null],
    ['〜たり〜たり', null],
    ['〜れる／られる（被动）', null],
    ['〜と云う', null],
  ])('语法 %s', (title, at) => {
    expect(patternAt(title, sentence)).toEqual(at)
  })
  test('英语要是整个的词', () => {
    expect(patternAt('nothing but', 'He drinks nothing but water.')).toEqual([10, 21])
    expect(patternAt('for', 'He went forward.')).toBeNull()
  })
})
