import { describe, expect, test } from 'vitest'
import type { Sentence } from '../../data/index.ts'
import { exampleOf } from '../../data/queries/example.ts'
import { patternAt } from '../../data/queries/segments.ts'
import { aroundParticle, citations, clausesOf, glossOf, pairUp, segmentsOf, wholeWords, wordsIn } from './study.ts'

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

/** 按“写法/词性/意思”写一句，中间没有写词性的是标点、空格 */
function sentence(parts: string[], phrases: Sentence['phrases'] = []): Sentence {
  let text = ''
  const words = parts.flatMap((p) => {
    const [form = '', pos, meaning = ''] = p.split('/')
    const from = text.length
    text += form
    return pos ? [{ at: [from, text.length], lemma: form, pos, meaning }] : []
  })
  return { text, words, phrases } as unknown as Sentence
}
const ja = sentence(['女/NOUN/女人', 'は/ADP/主题标记', '長い/ADJ/长的', '髪/NOUN/头发', 'を/ADP/宾语标记', '枕/NOUN/枕头', 'に/ADP/在……上', '敷いて/VERB/铺开', '、', 'その中/X/那之中', 'に/ADP/在', '横たえている/VERB/横放着', '。'])
const en = sentence(['She/PRON/她', ' ', 'was/AUX/', ' ', 'tired of/X/对……厌倦', ' ', 'sitting/VERB/坐', ' ', 'by/ADP/在……旁边', ' ', 'the/DET/', ' ', 'bank/NOUN/河岸', '.'])
const texts = (x: Sentence, structure: string) => segmentsOf(structure, x).map((at) => x.text.slice(...at))

describe('句子结构里说到的几段', () => {
  test('按原文的先后排，只算和原句一字不差、只有一处的', () => {
    expect(texts(ja, '一个主语「女は」带两个动作：「横たえている」和「敷いて」。「に」表示地点，「見て」没有写。')).toEqual(['女は', '敷いて', '横たえている'])
  })
  test('引号里省略了一截的，拆成两段', () => {
    expect(texts(ja, '主干是「女は…横たえている」。')).toEqual(['女は', '横たえている'])
  })
  test('中文说明里没有加引号的英语也算，只认整个的词；整句不算', () => {
    expect(texts(en, 'tired 后面接 of sitting，ban 不是一个词。')).toEqual(['tired', 'of sitting'])
    expect(texts(en, '“She was tired of sitting by the bank.”')).toEqual([])
  })
  test('英语说明里没有加引号的日语也算；说助词用法的单个假名不算', () => {
    expect(texts(ja, 'One topic, 女は, carries both actions. 敷いて comes first, and を marks the object.')).toEqual(['女は', '敷いて'])
    expect(texts(ja, '主语女は带两个动作，敷いて在前。')).toEqual([])
  })
  test('用英语解释英语时，没有加引号的字不当作原句', () => {
    expect(texts(en, 'The bank here is beside a river.')).toEqual([])
    expect(texts(en, 'She is “tired of” something.')).toEqual(['tired of'])
  })
  test('没有说明就一段也没有', () => expect(segmentsOf('', ja)).toEqual([]))
})

describe('一段的意思和作用', () => {
  const gloss = (x: Sentence, text: string) => {
    const from = x.text.indexOf(text)
    return glossOf(x, [from, from + text.length])
  }
  test('以助词结尾的，作用就是助词的', () => {
    expect(gloss(ja, '女は')).toEqual({ meaning: '女人', role: '主题标记', tail: null })
  })
  test('不是助词结尾的，看最后那个词', () => {
    expect(gloss(ja, '敷いて')).toMatchObject({ meaning: '铺开', role: '', tail: { word: { lemma: '敷いて' }, alone: true } })
    expect(gloss(ja, '長い髪')).toMatchObject({ meaning: '长的 · 头发', tail: { word: { lemma: '髪' }, alone: false } })
  })
  test('只碰到一半的词不混进来；整段都在一个词里面的，说的就是那个词', () => {
    expect(gloss(en, 'of sitting').meaning).toBe('坐')
    expect(gloss(en, 'tired').meaning).toBe('对……厌倦')
  })
  test('正好是词组的，用词组的意思', () => {
    const from = ja.text.indexOf('枕に')
    expect(glossOf({ ...ja, phrases: [{ at: [from, ja.text.indexOf('、')], meaning: '枕着' }] } as Sentence, [from, ja.text.indexOf('、')])).toEqual({ meaning: '枕着', role: '', tail: 'phrase' })
  })
})

describe('补成整个的词', () => {
  test('〜ている 标出的是整个动词', () => {
    const at = patternAt('〜ている', ja.text)
    expect(ja.text.slice(...wholeWords(ja, at ?? [0, 0]))).toBe('横たえている')
    expect(wordsIn(ja, at ?? [0, 0])).toEqual([10])
  })
  test('那里没有词时，原样不动', () => {
    const end = ja.text.length
    expect(wholeWords(ja, [end - 1, end])).toEqual([end - 1, end])
  })
})

describe('助词和它管的词一起写', () => {
  const near = (x: Sentence, form: string, space: string) => {
    const word = x.words.find((v) => v.lemma === form)
    return word && aroundParticle(x, word, space)
  }
  test('日语连着前面的词，英语连着后面的词', () => {
    expect(near(ja, 'は', '')).toBe('女は')
    expect(near(ja, 'を', '')).toBe('髪を')
    expect(near(en, 'by', ' ')).toBe('by the bank')
  })
  test('隔着标点、连不到实词的，只写它自己', () => {
    const odd = sentence(['雨/NOUN/雨', '、', 'と/ADP/引用', '云う/VERB/说'])
    expect(near(odd, 'と', '')).toBe('と')
  })
})

test('译文按标点拆开，合起来一个字也不少；引号跟着前面', () => {
  for (const [text, parts] of [
    ['女人把长发铺在枕上，轮廓柔和的瓜子脸就躺在那长发之中。', ['女人把长发铺在枕上，', '轮廓柔和的瓜子脸就躺在那长发之中。']],
    ['他说：“走吧。”然后出门了。', ['他说：', '“走吧。”然后出门了。']],
    ['He said, “Go.” Then he left at 3.30.', ['He said, ', '“Go.” ', 'Then he left at 3.30.']],
    ['', []],
  ] as const) {
    expect(clausesOf(text)).toEqual(parts)
    expect(clausesOf(text).join('')).toBe(text)
  }
})
