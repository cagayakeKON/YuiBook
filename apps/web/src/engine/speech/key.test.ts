import { describe, expect, test } from 'vitest'
import { isSilent, sentenceWanted, spoken, wordWanted } from './key.ts'

const word = (text: string, reading = '') => wordWanted({ text, lang: 'ja', reading }, 'Kore')
const same = (a: { key: string }, b: { key: string }) => a.key === b.key

describe('单词的钥匙', () => {
  test('全角半角、平假名片假名不同，还是同一个', () => {
    expect(same(word('ﾃﾚﾋﾞ'), word('テレビ'))).toBe(true)
    expect(same(word('人気', 'ニンキ'), word('人気', 'にんき'))).toBe(true)
    expect(same(word('りんご', 'リンゴ'), word('りんご'))).toBe(true)
  })
  test('写法一样、读音不同的分开', () => expect(same(word('人気', 'にんき'), word('人気', 'ひとけ'))).toBe(false))
  test('同音、写法不同的也分开：音调可能不一样', () => expect(same(word('橋', 'はし'), word('箸', 'はし'))).toBe(false))
  test('英语不分大小写和引号的样子', () => {
    const en = (text: string) => wordWanted({ text, lang: 'en' }, 'Kore')
    expect(same(en('Don’t'), en("don't"))).toBe(true)
  })
  test('不同的声音分开', () => expect(same(word('雨'), wordWanted({ text: '雨', lang: 'ja' }, 'Puck'))).toBe(false))
})

describe('送去念的文字', () => {
  test('日语单词按注音念，同形词不让模型猜读音', () => {
    expect(word('人気', 'にんき').text).toBe('にんき')
    expect(word('人気', 'ひとけ').text).toBe('ひとけ')
    expect(word('本気', 'マジ').text).toBe('マジ')
    expect(word('敷く', 'しく').text).toBe('しく')
  })
  test('日语没有注音时念原文，英语不念音标', () => {
    expect(word('雨').text).toBe('雨')
    expect(word('雨', '  ').text).toBe('雨')
    expect(wordWanted({ text: 'rain', lang: 'en', reading: 'reɪn' }, 'Kore').text).toBe('rain')
  })
  test('句子里只把读音特别的词换成假名', () => {
    const words = [
      { at: [0, 1] as [number, number], reading: 'きみ' },
      { at: [2, 4] as [number, number], reading: 'マジ', dictionaryReading: 'ほんき' },
    ]
    expect(spoken('ja', { text: '君は本気だ。', words })).toBe('君はマジだ。')
    expect(spoken('en', { text: 'It is.', words: [{ at: [0, 2], reading: 'ɪt', dictionaryReading: 'ɪt' }] })).toBe('It is.')
  })
  test('尖括号会被当成动作，换掉', () => expect(spoken('en', { text: 'He <laughs> and goes.', words: [] })).toBe('He laughs and goes.'))
  test('没有字的句子认得出来', () => {
    expect(['……', '「――！」'].every(isSilent)).toBe(true)
    expect(isSilent('え……')).toBe(false)
  })
})

test('句子的钥匙是书、声音、编号；文字放在旁边核对', () => {
  const s = { id: 'c003-0012', text: '雨だ。', words: [] }
  expect(sentenceWanted({ id: 'b1', lang: { code: 'ja' } }, s, 'Kore')).toMatchObject({ key: 's/b1/Kore/c003-0012', file: 'books/b1/speech/Kore/c003-0012', text: '雨だ。', strict: true, bookId: 'b1' })
})
