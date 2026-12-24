import { describe, expect, test } from 'vitest'
import { analyzer } from './index.ts'
import { restore } from './kana.ts'
import { testDictionary } from './testing.ts'
import type { Analyzed, Analyzer, Line } from './types.ts'

/** 用青空文库的写法写测试：平《ひら》塚《つか》 */
const line = (source: string): Line => {
  const ruby: Line['ruby'] = []
  let text = ''
  let at = 0
  for (const m of source.matchAll(/(?:｜([^《]+)|([\u3400-\u9fff々ノＡ-Ｚ]))《([^》]+)》/g)) {
    text += source.slice(at, m.index)
    const base = m[1] ?? m[2] ?? ''
    ruby.push({ at: [text.length, text.length + base.length], value: m[3] ?? '' })
    text += base
    at = m.index + m[0].length
  }
  return { text: text + source.slice(at), ruby }
}
const fresh = (): Promise<Analyzer> => analyzer('ja', async () => testDictionary())
const wordsOf = async (source: string, learned: string[] = []) => {
  const a = await fresh()
  const l = line(source)
  a.learn([...learned.map(line), l])
  return { text: l.text, words: a.words(l) }
}
const show = ({ text, words }: { text: string; words: Analyzed[] }) => words.map((w) => `${text.slice(...w.at)}${w.reading ? `(${w.reading})` : ''}`).join(' ')
const only = async (source: string, learned?: string[]) => {
  const { words } = await wordsOf(source, learned)
  return words[0] as Analyzed
}

describe('合成一个能点的词', () => {
  test.each([
    ['動詞接上后面的变化', '本を読んでいなかった。', '本(ほん) を 読んでいなかった(よんでいなかった)'],
    ['两个动词接在一起', '書き始めた。', '書き始めた(かきはじめた)'],
    ['名词接上后缀，数字接上量词', '三人の子供たち', '三人(さんにん) の 子供たち(こどもたち)'],
    ['形容動詞连着“な”', '静かな海', '静かな(しずかな) 海(うみ)'],
    ['请求的“下さい”分开', '待っていて下さい。', '待っていて(まっていて) 下さい(ください)'],
    ['标点和符号不算词', '……え？　「雨」♪', 'え 雨(あめ)'],
  ])('%s', async (_name, source, expected) => {
    expect(show(await wordsOf(source))).toBe(expected)
  })
  test.each([
    ['見てる', '見る', 'みる', ['progressive']],
    ['してる', 'する', undefined, ['progressive']],
    ['覚えてた', '覚える', 'おぼえる', ['progressive', 'past']],
    ['飲んでる', '飲む', 'のむ', ['progressive']],
    ['食べちゃった', '食べる', 'たべる', ['past']],
    ['書いとく', '書く', 'かく', undefined],
    ['読んどいて', '読む', 'よむ', ['te']],
  ])('说话时缩短的 %s 是一个词，原形是 %s', async (source, lemma, lemmaReading, form) => {
    const { words } = await wordsOf(source)
    expect(words).toHaveLength(1)
    expect(words[0]).toMatchObject({ lemma, ...(lemmaReading && { lemmaReading }) })
    expect(words[0]?.form).toEqual(form)
  })
  test('原形、原形的读音、词性和变形', async () => {
    expect(await only('走っていなかった')).toEqual({ at: [0, 8], lemma: '走る', reading: 'はしっていなかった', lemmaReading: 'はしる', pos: 'VERB', form: ['progressive', 'negative', 'past'] })
    expect(await only('来なかった')).toMatchObject({ lemma: '来る', lemmaReading: 'くる', form: ['negative', 'past'] })
    expect(await only('静かに')).toMatchObject({ lemma: '静か', lemmaReading: 'しずか', pos: 'ADJ', type: 'na', form: ['adverbial'] })
    expect(await only('食べさせられた')).toMatchObject({ lemma: '食べる', form: ['causative', 'passive', 'past'] })
    expect(await only('行けば')).toMatchObject({ form: ['conditional'] })
    expect(await only('ご承知')).toMatchObject({ lemma: '承知', lemmaReading: 'しょうち' })
  })
  test.each([
    ['一人', 'ひとり'],
    ['四人', 'よにん'],
    ['一匹', 'いっぴき'],
    ['三本', 'さんぼん'],
    ['六本', 'ろっぽん'],
    ['十回', 'じゅっかい'],
    ['七時四十五分', 'しちじよんじゅうごふん'],
  ])('%s 读 %s', async (source, reading) => {
    expect((await only(source)).reading).toBe(reading)
  })
})

describe('书里的注音', () => {
  test('一个字一个注音的接起来，优先于词典，词典的另外留着', async () => {
    expect(await only('八《はち》幡《まん》が来た。', ['八《はち》幡《まん》。'])).toMatchObject({ reading: 'はちまん', lemmaReading: 'はちまん', dictionaryReading: 'やはた' })
    expect((await only('平《ひら》塚《つか》が来た。')).dictionaryReading).toBeUndefined()
  })
  test('注音里的小假名全印成大的，按词典改回来', async () => {
    expect((await only('会《え》釈《しやく》した。')).reading).toBe('えしゃく')
  })
  test('书里本来就用小假名时，不动大假名', async () => {
    expect((await only('斜《しや》', ['所《しょ》作《さ》'])).reading).toBe('しや')
    expect((await only('斜《しや》', ['都《みやこ》'])).reading).toBe('しゃ')
  })
  test('只注了一部分：和词典接得上就用完整的读音，接不上就不当成整个词的', async () => {
    expect(await only('見《み》据える')).toMatchObject({ reading: 'みすえる', lemmaReading: 'みすえる' })
    const odd = await only('大《たい》人')
    expect(odd.reading).toBeUndefined()
    expect(odd.dictionaryReading).toBe('おとな')
  })
  test('一条注音跨过几个词，合成一个', async () => {
    expect(await only('｜風精悪戯《オイレン・シルフイード》！')).toMatchObject({ at: [0, 4], reading: 'オイレン・シルフィード', pos: 'NOUN' })
  })
  test('注音是汉字时是意思，不当读音', async () => {
    expect((await only('Ａ《視》Ｖ《聴覚》')).reading).toBeUndefined()
  })
  test('变了形的动词，原形也用书里的读法', async () => {
    expect(await only('首を傾《かし》げた。'.slice(2))).toMatchObject({ lemma: '傾げる', reading: 'かしげた', lemmaReading: 'かしげる', dictionaryReading: 'かたげた' })
  })
})

describe('先看完整本', () => {
  test.each([
    ['C++', 'しーぷらぷら'],
    ['A,B', 'えーびー'],
    ['A"B', 'えーびー'],
    ['[X]', 'えっくす'],
  ])('注音里的 %s 照原文学习，不解释成正则或额外的字段', async (surface, reading) => {
    const { text, words } = await wordsOf(`｜${surface}《${reading}》です。`)
    expect(text).toBe(`${surface}です。`)
    expect(words[0]).toMatchObject({ reading, at: [0, surface.length] })
  })
  const names = ['比《ひ》企《き》谷《がや》くん。', '雪《ゆき》ノ《の》下《した》さん。', '雪《ゆき》乃《の》さん。']
  test('没注音的地方也用同样的读法，切成两半的名字接回来', async () => {
    const { text, words } = await wordsOf('比企谷は雪ノ下と話した。', names)

    expect(show({ text, words })).toBe('比企谷(ひきがや) は 雪ノ下(ゆきのした) と 話した(はなした)')
    expect(words[0]).toMatchObject({ pos: 'PROPN', type: 'person', dictionaryReading: 'ひきたに' })
  })
  test('人名和称呼分开', async () => {
    expect(show(await wordsOf('比企谷くん', names))).toBe('比企谷(ひきがや) くん')
  })
  test('同一个词有两种读法，或者只有很少几处读法特别，就不替别处决定', async () => {
    const plain = (await only('国立')).reading

    expect((await only('国立', ['国《くに》立《たち》へ。', '国立の大学。国立の病院。国立の図書館。'])).reading).toBe(plain)
    expect((await only('身体', ['身《から》体《だ》。', '身《しん》体《たい》。'])).reading).toBe('しんたい')
  })
  test('带送假名的不当成名词收进去', async () => {
    expect(await only('見据えた', ['見《み》据《す》えた。'])).toMatchObject({ lemma: '見据える', pos: 'VERB' })
  })
})

test('词典不认识的写法，换成常见的字去查，正文和原形不变', async () => {
  const { text, words } = await wordsOf('頰を搔いて𠮟る。')

  expect(show({ text, words })).toBe('頰(ほお) を 搔いて(かいて) 𠮟る(しかる)')
  expect(words[2]).toMatchObject({ lemma: '搔く', lemmaReading: 'かく' })
})

describe('还原小假名', () => {
  test.each([
    ['トラツプ', '罠', 'トラップ'],
    ['シヨートホームルーム', 'ＳＨＲ', 'ショートホームルーム'],
    ['デジヤヴ', '既視感', 'デジャヴ'],
    ['きよ', '清', 'きよ'],
    ['きよ', '虚', 'きょ'],
    ['みやこ', '都', 'みやこ'],
    ['りゆう', '竜', 'りゅう'],
    ['りゆう', '理由', 'りゆう'],
  ])('%s（%s）→ %s', (raw, base, expected) => {
    expect(restore(raw, undefined, base)).toBe(expected)
  })
})
