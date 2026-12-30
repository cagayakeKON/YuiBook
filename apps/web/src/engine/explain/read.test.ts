import { describe, expect, test } from 'vitest'
import { answerTo, GLASSES, LOCK, lineOf, PHONE, TACT } from '../../testing/explain.ts'
import { type Batch, explainPrompt, namesPrompt } from './prompt.ts'
import { isBad, missingWords, readExplained, readNames } from './read.ts'

const lines = [PHONE, GLASSES, LOCK]
const batch: Batch = { lang: 'ja', native: 'zh-Hans', title: '雨の\n本', author: '某', before: ['前の句。'], after: ['後の句。'], names: [{ text: '雪乃', translation: '雪乃' }], lines }
const MEANINGS: Record<string, string> = { '電話をかける。': '打', '眼鏡をかけた。': '戴', '鍵をかけて寝る。': '锁' }
const reply = answerTo(explainPrompt(batch).user, (text) => ({ words: { かける: MEANINGS[text] ?? '', かけ: MEANINGS[text] ?? '' } }))

test('行内图片按句编号，译文按原图序号还原，不改变分词偏移', () => {
  const line = lineOf('a', 'Ｙ \ufffc ＩＢＡ \ufffc')
  const one = lineOf('b', 'Ｙ \ufffc ＩＢＡ')
  const { user } = explainPrompt({ ...batch, lines: [line, one], before: [one.text], after: [one.text] })
  expect(user).not.toContain('\ufffc')
  expect(user).toContain('Ｙ[[IMG_1]]ＩＢＡ[[IMG_2]]')
  expect(user).toContain('[2] Ｙ[[IMG_1]]ＩＢＡ')
  const result = readExplained(
    JSON.stringify({
      sentences: [
        { id: 1, translation: '[[IMG_2]]和[[IMG_1]][[IMG_1]][[IMG_9]]', words: [{ n: 3, m: '词' }] },
        { id: 2, translation: 'Ｙ[[IMG_1]]ＩＢＡ' },
      ],
    }),
    [line, one],
    'ja',
  )
  expect(result[0]?.explained).toMatchObject({ translation: '▧[2]和▧[1]', words: [{ at: [2, 5], meaning: '词' }] })
  expect(result[1]?.explained.translation).toBe('Ｙ▧ＩＢＡ')
})

describe('句子成分', () => {
  const read = (text: string, syntax: unknown) => readExplained(JSON.stringify({ sentences: [{ id: 1, translation: '译文', syntax }] }), [{ ...PHONE, text }], 'ja')[0]?.explained

  test('结构里的行内图还原为原文偏移，编号乱序或缺失时放弃分块', () => {
    const text = '雨の\ufffcと\ufffc。'
    const part = (text: string) => ({ text, role: '名词', target: 0 })
    expect(read(text, [part('雨の'), part('[[IMG_1]]と[[IMG_2]]。')])?.syntax).toEqual([part('雨の'), part('\ufffcと\ufffc。')])
    expect(read(text, [part('雨の[[IMG_2]]と[[IMG_1]]。')])?.syntax).toBeUndefined()
    expect(read(text, [part('雨の[[IMG_1]]と。')])?.syntax).toBeUndefined()
  })

  test('少了括号和省略号，保留原文与角色。无效的指向单独清除', () => {
    const source = '「雪が、雪が降る……。」'
    const result = read(source, [
      { text: '雪が', role: '主语', target: 1 },
      { text: '雪が', role: '主语', target: 3 },
      { text: '降る...', role: '谓语', target: -5 },
    ])
    expect(result?.syntax).toEqual([
      { text: '「雪が、', role: '主语', target: 0 },
      { text: '雪が', role: '主语', target: 3 },
      { text: '降る……。」', role: '谓语', target: 0 },
    ])
  })
  test('英文换行和补充字符按原句定位，保留正确指向', () => {
    const original = '𠮷,  go!\nGo!'
    const parts = read(original, [
      { text: '𠮷', role: '称呼', target: 2 },
      { text: 'go', role: '谓语', target: 8 },
      { text: 'Go', role: '谓语', target: '??' },
    ])?.syntax
    expect(parts?.map((p) => p.text)).toEqual(['𠮷,  ', 'go!\n', 'Go!'])
    expect(parts?.map((p) => p.target)).toEqual([2, 0, 0])
  })
  test('单列标点和空格合回原句时，修饰编号也跟着调整', () => {
    const parts = read('Go, go!', [
      { text: 'Go', role: '重复', target: 4 },
      { text: '，', role: '标点', target: 0 },
      { text: ' ', role: '空格', target: 0 },
      { text: 'go', role: '谓语', target: 2 },
    ])?.syntax
    expect(parts).toEqual([
      { text: 'Go, ', role: '重复', target: 2 },
      { text: 'go!', role: '谓语', target: 0 },
    ])
  })
  test('不把别的字、漏字、乱序或空标注套到原文上，译文保留', () => {
    for (const texts of [['雨が', '降る'], ['降る', '雪が'], ['雪', '降る'], ['雪が降るよ'], []]) {
      const result = read(
        '雪が降る。',
        texts.map((text) => ({ text, role: '短语' })),
      )
      expect(result?.syntax).toBeUndefined()
      expect(result?.translation).toBe('译文')
    }
  })
})

describe('送去的内容', () => {
  test('整句和批量解释都要求非空成分，单独补词不索要成分', () => {
    for (const lines of [[PHONE], batch.lines]) {
      const prompt = explainPrompt({ ...batch, lines })
      const row = 'properties.sentences.items.'
      expect(prompt.format?.schema).toHaveProperty(`${row}required`, expect.arrayContaining(['syntax']))
      expect(prompt.format?.schema).toHaveProperty(`${row}properties.syntax.minItems`, 1)
      expect(prompt.format?.schema).toHaveProperty(`${row}properties.syntax.items.properties.role.minLength`, 1)
      expect(prompt.system).not.toContain('Return [] if uncertain')
    }
    const fill = explainPrompt({ ...batch, lines: [PHONE], only: [new Set([0])] })
    expect(fill.format?.schema).not.toHaveProperty('properties.sentences.items.properties.syntax')
    expect(fill.system).not.toContain('- syntax:')
  })
  test.each(['en', 'ja'])('原文和母语都是 %s 时用简单的话讲清含义，并保留原文人名', (lang) => {
    const input = { ...batch, native: lang, lang }
    expect(explainPrompt(input).system).toContain('simpler, everyday words')
    expect(namesPrompt({ ...input, names: [] }).system).toContain('Keep the original spelling')
  })
  test('排除明显答错语言的译文，保留引文、人名和短汉字词', () => {
    expect(isBad('她昨天没有来。', 'ja', 'en')).toBe(true)
    expect(isBad('这是书里的解释。', 'en', 'ja')).toBe(true)
    expect(isBad('I did not go there today.', 'en', 'en')).toBe(false)
    expect(isBad('「そんなつもりはない」 means “I did not mean it”.', 'ja', 'en')).toBe(false)
    expect(isBad('東京', 'ja', 'en')).toBe(false)
    expect(isBad('昨日', 'en', 'ja')).toBe(false)
  })
  test('句子和词都编了号，要解释的带星号，标点不送；书名里的换行不会打乱格式', () => {
    const { user, system } = explainPrompt(batch)
    expect(user).toContain('Book: 雨の 本 — 某')
    expect(user).toContain('Names:\n雪乃 = 雪乃')
    expect(user).toContain('[1] 電話をかける。\n1*電話(でんわ) 2:を 3*かける\n[2]')
    expect(user.indexOf('Before:')).toBeLessThan(user.indexOf('Explain:'))
    expect(user.indexOf('Explain:')).toBeLessThan(user.indexOf('After:'))
    expect(system).toContain('Simplified Chinese')
    expect(system).toContain('Japanese')
  })
  test('只补几个词时，只有那几个带星号', () => {
    expect(explainPrompt({ ...batch, lines: [TACT], only: [new Set([4])] }).user).toContain('1:彼女 2:は 3:気 4:が 5*利く')
  })
  test('原形和书里写得不一样的，写在等号后面，AI 才看得出认错了', () => {
    const { user, system } = explainPrompt({ ...batch, lines: [GLASSES] })
    expect(user).toContain('1*眼鏡(めがね) 2:を 3*かけ=かける 4:た')
    expect(system).toContain('- fixes:')
    expect(explainPrompt({ ...batch, lines: [GLASSES], only: [new Set([2])] }).user).toContain('3*かけ 4:た')
  })
  test('人名各带两句原文', () => {
    const { user } = namesPrompt({ ...batch, names: [{ text: '雪乃', reading: 'ゆきの', examples: ['雪乃は笑った。', '雪乃が来た。'] }] })
    expect(user).toContain('[1] 雪乃 (ゆきの)\n  雪乃は笑った。\n  雪乃が来た。')
    expect(readNames('{"names":[{"n":1,"translation":"雪乃"},{"n":9,"translation":"没有这个"},{"n":1,"translation":""}]}', [{ text: '雪乃' }])).toEqual([{ text: '雪乃', translation: '雪乃' }])
  })
})

describe('AI 说原形错了的', () => {
  const HARAI = lineOf('c001-0009', '高校生 はらいたい/VERB//はらう こんな/DET 感じ')
  const read = (line: typeof PHONE, fixes: object[], lang = 'ja') =>
    readExplained(
      answerTo(explainPrompt({ ...batch, lines: [line], lang }).user, () => ({ fixes: fixes as never })),
      [line],
      lang,
    )[0]?.explained.fixes
  const at = HARAI.words[1]?.at
  test('说明是口误的，换成对的原形', () => {
    expect(read(HARAI, [{ n: 2, why: 'spoken', l: 'だいたい', r: 'だいたい', p: 'ADV' }])).toEqual([{ at, lemma: 'だいたい', pos: 'ADV' }])
  })
  test('不是一个词的，原形空着', () => {
    expect(read(HARAI, [{ n: 2, why: 'none', l: '随便写的', r: '', p: 'VERB' }])).toEqual([{ at, lemma: '', pos: 'X' }])
  })
  test('没有说是口误、又和书里的写法对不上的，不信；和现在一样的不用改；写成中文、空着的不要', () => {
    expect(read(HARAI, [{ n: 2, why: 'wrong', l: 'だいたい', r: '', p: 'ADV' }])).toBeUndefined()
    expect(read(HARAI, [{ n: 2, why: 'wrong', l: 'はらう', r: '', p: 'VERB' }])).toBeUndefined()
    expect(read(HARAI, [{ n: 2, why: 'spoken', l: '', r: '', p: 'ADV' }])).toBeUndefined()
    expect(read(HARAI, [{ n: 2, why: 'spoken', l: '大约、差不多', r: '', p: 'ADV' }])).toBeUndefined()
    expect(read(HARAI, [{ n: 99, why: 'none', l: '', r: '', p: 'X' }])).toBeUndefined()
  })
  test('助词不改；同一个词说了两次，以第一次的为准', () => {
    expect(read(GLASSES, [{ n: 2, why: 'none', l: '', r: '', p: 'X' }])).toBeUndefined()
    expect(
      read(HARAI, [
        { n: 2, why: 'spoken', l: 'だいたい', r: '', p: 'ADV' },
        { n: 2, why: 'none', l: '', r: '', p: 'X' },
      ]),
    ).toHaveLength(1)
  })
  test('写法一样、读音错了的，只改读音', () => {
    const line = lineOf('c001-0010', '辛い/ADJ/からい')
    expect(read(line, [{ n: 1, why: 'wrong', l: '辛い', r: 'つらい', p: 'ADJ' }])).toEqual([{ at: [0, 2], lemma: '辛い', reading: 'つらい', pos: 'ADJ' }])
    expect(read(line, [{ n: 1, why: 'wrong', l: '辛い', r: 'からい', p: 'ADJ' }])).toBeUndefined()
  })
  test('英语：变形不规则的也对得上，音标不用 AI 写的', () => {
    const line = lineOf('c001-0011', 'left/VERB')
    expect(read(line, [{ n: 1, why: 'wrong', l: 'leave', r: 'liːv', p: 'VERB' }], 'en')).toEqual([{ at: [0, 4], lemma: 'leave', pos: 'VERB' }])
    expect(read(line, [{ n: 1, why: 'wrong', l: 'abandon', r: '', p: 'VERB' }], 'en')).toBeUndefined()
    expect(read(lineOf('c001-0012', 'went/VERB'), [{ n: 1, why: 'wrong', l: 'go', r: '', p: 'VERB' }], 'en')).toEqual([{ at: [0, 4], lemma: 'go', pos: 'VERB' }])
  })
})

describe('读回答', () => {
  test('编号换成位置，同一个词在三句里是三个意思', () => {
    const found = readExplained(reply, lines, 'ja')
    expect(found.map((r) => r.explained.words.find((w) => w.at[0] === 3)?.meaning)).toEqual(['打', '戴', undefined])
    expect(found[2]?.explained.words.find((w) => w.at[0] === 2)?.meaning).toBe('锁')
    expect(found.every((r) => r.whole)).toBe(true)
  })
  test('在任何地方断开：已经写完的句子一字不差，没写完的说没写完', () => {
    const all = readExplained(reply, lines, 'ja')
    for (let n = 0; n < reply.length; n += 3)
      for (const r of readExplained(reply.slice(0, n), lines, 'ja')) {
        const real = all[r.index]?.explained
        if (r.whole) expect(r.explained).toEqual(real)
        if (r.translated) expect(r.explained.translation).toBe(real?.translation)
        else expect(real?.translation.startsWith(r.explained.translation)).toBe(true)
        for (const w of r.explained.words) expect(real?.words).toContainEqual(w)
      }
  })
  test('没有这个编号的词和句子不要；同一句写了两次，以第一次的为准', () => {
    const text = JSON.stringify({
      sentences: [
        {
          id: 1,
          translation: '打电话',
          words: [
            { n: 99, m: '?' },
            { n: 1, m: '电话' },
            { n: 1, m: '又来' },
            { n: 3, m: ' ' },
          ],
        },
        { id: 1, translation: '重复' },
        { id: 7, translation: '没有这一句' },
        'x',
      ],
    })
    expect(readExplained(text, lines, 'ja').map((r) => [r.index, r.explained.translation, r.explained.words])).toEqual([[0, '打电话', [{ at: [0, 2], meaning: '电话' }]]])
  })
  test('词组盖住几个词；里面的词不用再单独解释', () => {
    const [r] = readExplained(
      JSON.stringify({
        sentences: [
          {
            id: 1,
            translation: '她很机灵。',
            words: [{ n: 1, m: '她' }],
            phrases: [
              { from: 3, to: 5, m: '机灵' },
              { from: 5, to: 3, m: '倒着的' },
            ],
          },
        ],
      }),
      [TACT],
      'ja',
    )
    expect(r?.explained.phrases).toEqual([{ at: [3, 7], meaning: '机灵' }])
    expect(r && missingWords(TACT, r.explained)).toEqual([])
    expect(missingWords(TACT, { words: [], phrases: [] })).toEqual([0, 2, 4])
  })
  test('同一条语法只留一次', () => {
    const [r] = readExplained(
      JSON.stringify({
        sentences: [
          {
            id: 1,
            grammar: [
              { title: '〜て', m: '先后' },
              { title: ' 〜て ', m: '又一次' },
              { title: '', m: '没有名字' },
            ],
          },
        ],
      }),
      [LOCK],
      'ja',
    )
    expect(r?.explained.grammar).toEqual([{ id: 'ja:〜て', title: '〜て', meaning: '先后', detail: '', example: '' }])
  })
  test('不是要的格式，就是一句都没有', () => {
    expect(readExplained('对不起', lines, 'ja')).toEqual([])
    expect(readExplained('{"sentences":"x"}', lines, 'ja')).toEqual([])
  })
})
test('空的译文、混着原文的译文不能用；母语和书是同一种语言时不查', () => {
  expect(isBad('', 'ja', 'zh-Hans')).toBe(true)
  expect(isBad('電話をかけました。', 'ja', 'zh-Hans')).toBe(true)
  expect(isBad('打电话。', 'ja', 'zh-Hans')).toBe(false)
  expect(isBad('電話をかけました。', 'ja', 'ja')).toBe(false)
})
test('只有标点的词不用解释', () => {
  expect(missingWords(lineOf('x', '……/X 雨'), { words: [], phrases: [] })).toEqual([1])
})
