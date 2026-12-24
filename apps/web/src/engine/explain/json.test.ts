import { describe, expect, test } from 'vitest'
import { readPartly } from './json.ts'

const sample = {
  sentences: [
    { id: 1, translation: '他说：“走\n吧”。\\ é', words: [{ n: 1, m: '电话' }], ok: true, rest: null, n: -1.5 },
    { id: 22, translation: '', words: [] },
  ],
}

test('传完了的，和平常读的一样', () => {
  for (const text of [JSON.stringify(sample), JSON.stringify(sample, null, 2), `\`\`\`json\n${JSON.stringify(sample)}\n\`\`\``]) {
    const { value, done } = readPartly(text)
    expect(value).toEqual(sample)
    expect(done(value)).toBe(true)
  }
  expect(readPartly('{"a":"\\u4e00\\ud83d\\ude00"}').value).toEqual({ a: '一😀' })
})
test('在任何一个字的地方断开都读得出，已经有的不会读错', () => {
  const text = JSON.stringify(sample)
  let seen = 0
  for (let n = 0; n <= text.length; n++) {
    const { value } = readPartly(text.slice(0, n))
    const list = (value as typeof sample | undefined)?.sentences ?? []
    for (const [i, s] of list.entries()) {
      if (s.id !== undefined) expect(s.id).toBe(sample.sentences[i]?.id)
      expect(sample.sentences[i]?.translation.startsWith(s.translation ?? '')).toBe(true)
      seen = Math.max(seen, i + 1)
    }
  }
  expect(seen).toBe(2)
})
describe('写到一半', () => {
  test('写到一半的字先给，写到一半的对象说没有写完', () => {
    const { value, done } = readPartly('{"list":[{"t":"雨还"},{"t":"在')
    const { list } = value as { list: { t: string }[] }
    expect(list).toEqual([{ t: '雨还' }, { t: '在' }])
    expect(list.map(done)).toEqual([true, false])
  })
  test('写到一半的数字不要：12 可能是 120', () => {
    expect(readPartly('{"n":12').value).toEqual({})
    expect(readPartly('{"n":12}').value).toEqual({ n: 12 })
  })
  test('不是 JSON 的，什么都没有', () => {
    expect(readPartly('对不起，我不能回答。').value).toBeUndefined()
    expect(readPartly('').value).toBeUndefined()
    expect(readPartly('{"a": oops').value).toEqual({})
  })
})
