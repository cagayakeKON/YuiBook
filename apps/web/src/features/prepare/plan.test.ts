import { explainKey, explainVersion } from '@yuibook/shared'
import { beforeAll, expect, test } from 'vitest'
import type { Book, Chapter, Job } from '../../data/index.ts'
import { explainJob } from '../../engine/explain/index.ts'
import { speechJob, voiceOf } from '../../engine/speech/index.ts'
import { openShelf } from '../../testing/shelf.ts'
import { addUp, costOf, isWorth, rowsOf, secondsOf, stateOf, todoIn, workOf } from './plan.ts'

const NONE = { explained: new Set<string>(), spoken: new Set<string>() }
let book: Book
let first: Chapter
beforeAll(async () => {
  book = (await openShelf({ favorites: false })).get().library.book('rasho') as Book
  first = book.chapters[0] as Chapter
})
const job = (aim: { speed: 'flex' | 'fast' }, state: Job['state']): Job => ({ id: explainJob({ bookId: book.id, chapterId: first.id, native: 'zh-Hans', since: 0, ...aim }), kind: 'explain', bookId: book.id, state, done: 1, total: 4, error: null }) as Job

test('同时做解释和朗读，原文只计一次，各自减掉缓存和已有任务', () => {
  const rows = [82, 81, 82].map((total, i) => ({
    chapter: { ...first, count: total },
    explain: { total, left: total - 2, letters: total * 10 },
    speech: { total, left: total - 4, letters: total * 10 },
    jobs: i === 1 ? { explain: job({ speed: 'flex' }, 'paused') } : {},
  }))
  expect(workOf(rows, ['explain', 'speech'])).toMatchObject({ count: 245, explain: { left: 160 }, speech: { left: 233 } })
  expect(workOf(rows, ['speech'])).toMatchObject({ count: 245, explain: { left: 0 }, speech: { left: 233 } })
})
test('还差几句：存过的不算，整章重新做时都算', () => {
  const [row] = rowsOf(book, { ...NONE, spoken: new Set(book.ids.slice(0, 2)) }, {})
  expect(row?.speech).toMatchObject({ left: first.count - 2, total: first.count })
  const [again] = rowsOf(book, { ...NONE, spoken: new Set(book.ids) }, {}, 'speech')
  expect(again?.speech?.left).toBe(first.count)
  // 示例书的解释是带着的，不用准备
  expect(row?.explain.left).toBe(0)
  expect(row && todoIn(row, ['explain', 'speech'])).toEqual(['speech'])
})
test('正在做、停着的不能再选；做完的不算', () => {
  for (const state of ['running', 'waiting', 'paused', 'failed'] as const) {
    const j = job({ speed: 'flex' }, state)
    const [row] = rowsOf(book, NONE, { [j.id]: j }, 'explain')
    expect(row?.jobs.explain).toBe(j)
    expect(row && todoIn(row, ['explain'])).toEqual([])
  }
  const done = job({ speed: 'fast' }, 'done')
  const [row] = rowsOf(book, NONE, { [done.id]: done }, 'explain')
  expect(row && todoIn(row, ['explain'])).toEqual(['explain'])
})
test('只扣除当前声音的朗读任务', () => {
  const pending = (voice: string): Job => ({ ...job({ speed: 'fast' }, 'waiting'), kind: 'speech', id: speechJob({ bookId: book.id, chapterId: first.id, voice, since: 0 }) })
  const active = pending(voiceOf(book))
  const old = pending('another')
  expect(rowsOf(book, NONE, { [old.id]: old })[0]?.jobs.speech).toBeUndefined()
  expect(rowsOf(book, NONE, { [active.id]: active })[0]?.jobs.speech).toBe(active)
})
test('同章旧语言暂停时新语言仍可准备，朗读部分不变', () => {
  const paused = job({ speed: 'flex' }, 'paused')
  const other = { ...book, record: { ...book.record, explainLang: 'ja' } }
  const [row] = rowsOf(other, NONE, { [paused.id]: paused }, 'explain')
  expect(row && todoIn(row, ['explain', 'speech'])).toEqual(['explain', 'speech'])
  expect(row?.speech).toEqual(rowsOf(book, NONE, {})[0]?.speech)
})
test('还没有导入好的一章不能选；只有几句的附页不列', () => {
  const [row] = rowsOf({ ...book, chapters: [{ ...first, done: false }] }, NONE, {}, 'speech')
  expect(row && todoIn(row, ['speech'])).toEqual([])
  expect(
    [
      { kind: 'body', count: 3 },
      { kind: 'back', count: 3 },
      { kind: 'back', count: 60 },
      { kind: 'body', count: 0 },
    ].map((c) => isWorth({ ...first, ...c } as Chapter)),
  ).toEqual([true, false, true, false])
})
test('目录里的四种样子', () => {
  const sentences = book.sentences.filter((s) => s !== undefined)
  const bare = { ...first, blocks: null, explainVersions: sentences.map(explainVersion) }
  const keys = sentences.map((s) => explainKey(book.id, book.record.explainLang, s))
  const at = (n: number, busy = false) => stateOf({ ...book, sentences: [] }, bare, new Set(keys.slice(0, n)), busy).state
  expect([at(0), at(1), at(first.count), at(1, true)]).toEqual(['none', 'some', 'all', 'busy'])
})
test('念出来多久按平均一句多长算；几章合起来', () => {
  const one = { left: 10, total: 20, letters: 200 }
  expect(secondsOf(book, one)).toBeCloseTo(10 * book.lang.seconds('x'.repeat(20)))
  expect(secondsOf(book, { left: 0, total: 3, letters: 0 })).toBe(0)
  expect(addUp([one, null, one])).toEqual({ left: 20, total: 40, letters: 400 })
})
test('价钱：两样都要做时分开写，合起来是总数；有一样不知道，总数也不知道', () => {
  expect(costOf({ explain: 0.09, speech: 0.1 })).toEqual({ total: 0.19, parts: { explain: 0.09, speech: 0.1 } })
  expect(costOf({ explain: 0.09, speech: 0 })).toEqual({ total: 0.09, parts: null })
  expect(costOf({ explain: 0, speech: 0.1 })).toEqual({ total: 0.1, parts: null })
  expect(costOf({ explain: null, speech: 0.1 })).toEqual({ total: null, parts: null })
})
