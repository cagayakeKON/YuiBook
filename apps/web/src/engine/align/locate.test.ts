import { listener } from '@yuibook/languages/analyze'
import { testDictionary } from '@yuibook/languages/testing'
import { describe, expect, test } from 'vitest'
import { narrate } from '../../testing/narrate.ts'
import { openShelf } from '../../testing/shelf.ts'
import { anchors, distance, type HeardWord, locate, type Placed } from './locate.ts'
import { join, voiceOf } from './voice.ts'

const shelf = await openShelf({ favorites: false })
/** 示例书里日语最长的一本和一本英语的 */
const byLength = (lang: string) => shelf.index.books.filter((b) => b.lang === lang).sort((a, b) => shelf.all(b.id).length - shelf.all(a.id).length)[0]?.id ?? ''
const space: Record<string, string> = { ja: '', en: ' ' }
async function reader(lang: string, id = byLength(lang)) {
  const own = await listener(lang, async () => testDictionary())
  const sentences = shelf.all(id)
  const sounds = sentences.map((s) => own.read(s).text)
  const spoken = sentences.flatMap((_, i) => (sounds[i] ? [i] : []))
  const compare = (words: readonly HeardWord[], ends?: { first: boolean; last: boolean }) => locate(sounds, voiceOf(words, own, space[lang] ?? ''), own, ends)
  return { texts: sentences.map((s) => s.text), spoken, compare }
}
const sure = (p: Placed | undefined) => p?.state === 'sure'
const ja = await reader('ja')
const en = await reader('en')

describe.each([
  ['日语', ja],
  ['英语', en],
])('%s：全书比对', (_, { texts, spoken, compare }) => {
  test('照着念的，每一句都定得下来，时间也对', () => {
    const { words, starts } = narrate(texts)
    const { placed, covers } = compare(words)
    expect(spoken.filter((i) => !sure(placed[i]))).toEqual([])
    for (const i of spoken) expect(Math.abs((placed[i] as { from: number }).from - (starts[i] as number))).toBeLessThan(0.3)
    expect(covers).toEqual([0, texts.length])
  })
  test('没有念的那句没有时间，旁边的不受影响', () => {
    const skip = spoken[2] as number
    const { words } = narrate(texts.filter((__, i) => i !== skip))
    const { placed } = compare(words)
    expect(placed[skip]?.state).not.toBe('sure')
    expect(spoken.filter((i) => i !== skip && !sure(placed[i]))).toEqual([])
  })
  test('前后多念了别的，照样找得到', () => {
    const extra = texts[0] === ja.texts[0] ? 'この番組は提供でお送りしました次の作品もよろしくお願いいたします' : 'this recording is in the public domain please visit our web site to volunteer'
    const { words } = narrate([extra, ...texts, extra])
    expect(spoken.filter((i) => !sure(compare(words).placed[i]))).toEqual([])
  })
})
test('别的书的录音，一句都对不上', () => {
  const other = shelf.index.books.find((b) => b.lang === 'ja' && b.id !== byLength('ja'))?.id ?? ''
  const { words } = narrate(shelf.all(other).map((s) => s.text))
  const { placed, covers } = ja.compare(words)
  expect(placed.filter(sure)).toEqual([])
  expect(covers).toEqual([0, 0])
})
test('只识别了一段：说得出哪几句是完整的，两头半截的不算', () => {
  const { words, starts } = narrate(en.texts)
  const [from, to] = [2, en.texts.length - 2]
  const part = words.filter((w) => w.from >= (starts[from] as number) && w.to <= (starts[to] as number))
  const { covers } = en.compare(part, { first: false, last: false })
  expect(covers[0]).toBeGreaterThanOrEqual(from)
  expect(covers[1]).toBeLessThanOrEqual(to)
})

test('两段重叠的地方只留一份', () => {
  const word = (w: string, from: number): HeardWord => ({ word: w, from, to: from + 1 })
  const left = { from: 0, to: 10, words: ['a', 'b', 'c', 'd'].map((w, i) => word(w, 7 + i * 1.5)) }
  const right = { from: 10, to: 20, words: [word('x', 7.2), ...['c', 'd', 'e'].map((w, i) => word(w, 10 + i * 1.5))] }
  expect(join([left, right]).map((w) => w.word)).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(join([left]).map((w) => w.word)).toEqual(['a', 'b', 'c', 'd'])
  // 有一段里没有人说话
  expect(join([left, { from: 10, to: 20, words: [] }, { from: 20, to: 30, words: [word('z', 21)] }]).map((w) => w.word)).toEqual(['a', 'b', 'c', 'd', 'z'])
})
test('锚点：两边都只出现一次，顺序也一致', () => {
  expect(anchors('abcdXefghYabcd', 'efghZabcd', 4)).toEqual([[5, 0]])
  expect(anchors('abcdefgh', 'efghabcd', 4)).toHaveLength(1)
})
test('差几个音', () => {
  expect(distance('かがみ', 'かみ')).toBe(1)
  expect(distance('', 'かみ')).toBe(2)
})
