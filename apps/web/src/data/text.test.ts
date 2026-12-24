import { language } from '@yuibook/languages'
import * as fc from 'fast-check'
import { beforeAll, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../testing/shelf.ts'
import { STOCK_LOOKS } from './look.ts'
import { nextRate, RATES } from './settings.ts'
import { fullText, joinTitle, readPlainText, retokenize, tokenize } from './text.ts'

let shelf: TestShelf
beforeAll(async () => {
  shelf = await openShelf({ favorites: false })
})
const ja = language('ja')
const read = (text: string, lang = ja) => readPlainText(text, lang, shelf.get().library)

describe('读入文字', () => {
  test('空行分段，句号分句', () => {
    const sentences = read('一つ目。二つ目。\r\n\r\n　三つ目。\n「四つ目。」と云った。')
    expect(sentences.map((s) => [s.paragraph, s.text])).toEqual([
      [1, '一つ目。'],
      [1, '二つ目。'],
      [2, '三つ目。'],
      [3, '「四つ目。」と云った。'],
    ])
  })
  test('没有文字就是空的', () => {
    expect(read(' \n\n ')).toEqual([])
  })
  test('随便什么文字，读进来再拼出来，除了空白一字不差', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 200 }), (text) => {
        const sentences = read(text)
        expect(sentences.map((s) => s.text.replace(/\s/g, '')).join('')).toBe(text.replace(/\s/g, ''))
      }),
    )
  })
})

describe('分词', () => {
  test('书里有过的词，读音和词性带上，意思不带：换一句就可能不一样', () => {
    const words = tokenize('女と猫', ja, shelf.get().library)
    expect(words[0]).toMatchObject({ at: [0, 1], lemma: '女' })
    expect(words[0]?.pos).toBe('NOUN')
    expect(words[0]?.meaning).toBe('')
  })
  test('没见过的词只有写法，不乱猜意思', () => {
    const text = '蜻蛉'
    for (const w of tokenize(text, ja, shelf.get().library)) expect(w).toMatchObject({ pos: 'X', meaning: '' })
  })
  test('改了句子以后，位置都还对得上', () => {
    const old = shelf.sentence(2)
    fc.assert(
      fc.property(fc.nat(old.text.length), fc.nat(old.text.length), fc.constantFrom('', '猫', '赤い花。', old.text), (a, b, insert) => {
        const next = old.text.slice(0, Math.min(a, b)) + insert + old.text.slice(Math.max(a, b))
        let end = 0
        for (const w of retokenize(old, next, ja, shelf.get().library)) {
          expect(w.at[0]).toBeGreaterThanOrEqual(end)
          expect(w.at[1]).toBeGreaterThan(w.at[0])
          end = w.at[1]
        }
        expect(end).toBeLessThanOrEqual(next.length)
      }),
    )
  })
})

test('全文：段落换行，英语的句子之间有空格', () => {
  const [a, b, c] = shelf.texts('alice')
  expect(fullText(shelf.book('alice')).startsWith(`${a} ${b}\n${c}`)).toBe(true)
  const back = readPlainText(fullText(shelf.book()), ja, shelf.get().library).map((s) => s.text)
  expect(back).toEqual(shelf.texts())
})
test('空的部分不留空格', () => {
  expect(joinTitle('夢十夜', '', '夏目漱石')).toBe('夢十夜　夏目漱石')
})
test('同一本书每次挑到的颜色和形状都一样', () => {
  expect(STOCK_LOOKS.pick('b1')).toEqual(STOCK_LOOKS.pick('b1'))
  expect(new Set(Array.from({ length: 40 }, (_, i) => STOCK_LOOKS.pick(`书${i}`).seed[0])).size).toBeGreaterThan(3)
})
test('速度换到最后一档，再点回到第一档', () => {
  expect(RATES.map(nextRate)).toEqual([1, 1.25, 1.5, 0.75])
  // 认不出的速度从第一档开始
  expect(nextRate(9)).toBe(0.75)
})
