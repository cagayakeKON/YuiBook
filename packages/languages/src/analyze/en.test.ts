import { beforeAll, expect, test } from 'vitest'
import { analyzer } from './index.ts'

const wordsOf = async (text: string) => (await analyzer('en', () => Promise.reject(new Error('英语不用词典')))).words({ text, ruby: [] })
// 第一次读入要读几百个文件，电脑忙的时候会超过一个测试的时限
beforeAll(() => wordsOf('Hello.'), 60_000)
const lemmas = async (text: string) => (await wordsOf(text)).map((w) => w.lemma).join(' ')

test('原形：动词、复数、副词', async () => {
  expect(await lemmas('She suddenly ran across the prairies.')).toBe('she suddenly run across the prairie')
  expect(await lemmas('The children were reading books.')).toMatch(/^the child .* read book$/)
})
test('缩写和连字符算一个词，标点不算', async () => {
  const text = "I don't want a daisy-chain, thanks!"

  expect((await wordsOf(text)).map((w) => text.slice(...w.at))).toEqual(['I', "don't", 'want', 'a', 'daisy-chain', 'thanks'])
})
test('人名和地名保留大写，句首的普通词不保留', async () => {
  const words = await wordsOf('The girl named Dorothy lived in Kansas.')

  expect(words[0]).toMatchObject({ lemma: 'the', pos: 'DET' })
  expect(words.find((w) => w.lemma === 'Dorothy')).toMatchObject({ pos: 'PROPN', type: 'person' })
  expect(words.find((w) => w.lemma === 'Kansas')).toMatchObject({ pos: 'PROPN', type: 'place' })
})
test('位置不重叠、不越界，原文有弯引号也对得上', async () => {
  const text = '“It’s Alice’s cat,” he said—“isn’t it?”'
  let last = 0
  for (const { at } of await wordsOf(text)) {
    expect(at[0]).toBeGreaterThanOrEqual(last)
    expect(text.slice(...at)).toMatch(/^[\p{L}’]+$/u)
    last = at[1]
  }
})
test('不认识的语言说明原因', async () => {
  await expect(analyzer('xx', () => Promise.reject(new Error('')))).rejects.toThrow('language.unknown')
})
