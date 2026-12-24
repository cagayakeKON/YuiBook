import { describe, expect, test } from 'vitest'
import { answerTo, GLASSES, LOCK, lineOf, PHONE, TACT } from '../../testing/explain.ts'
import { type Batch, explainPrompt, namesPrompt } from './prompt.ts'
import { isBad, missingWords, readExplained, readNames } from './read.ts'

const lines = [PHONE, GLASSES, LOCK]
const batch: Batch = { lang: 'ja', native: 'zh-Hans', title: '雨の\n本', author: '某', before: ['前の句。'], after: ['後の句。'], names: [{ text: '雪乃', translation: '雪乃' }], lines }
const MEANINGS: Record<string, string> = { '電話をかける。': '打', '眼鏡をかけた。': '戴', '鍵をかけて寝る。': '锁' }
const reply = answerTo(explainPrompt(batch).user, (text) => ({ words: { かける: MEANINGS[text] ?? '', かけ: MEANINGS[text] ?? '' } }))

describe('送去的内容', () => {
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
  test('人名各带两句原文', () => {
    const { user } = namesPrompt({ ...batch, names: [{ text: '雪乃', reading: 'ゆきの', examples: ['雪乃は笑った。', '雪乃が来た。'] }] })
    expect(user).toContain('[1] 雪乃 (ゆきの)\n  雪乃は笑った。\n  雪乃が来た。')
    expect(readNames('{"names":[{"n":1,"translation":"雪乃"},{"n":9,"translation":"没有这个"},{"n":1,"translation":""}]}', [{ text: '雪乃' }])).toEqual([{ text: '雪乃', translation: '雪乃' }])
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
