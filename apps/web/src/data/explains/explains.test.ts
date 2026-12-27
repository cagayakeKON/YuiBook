import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import { editSentence, mergeSentence, type Sentence } from '../index.ts'
import { gather } from './gather.ts'
import { type Change, createExplainTable, type ExplainRow, type ExplainTable, explainKey, sentenceIn } from './index.ts'

let n = 0
let table: ExplainTable
let shelf: TestShelf
beforeEach(async () => {
  table = createExplainTable(`explains-${++n}`)
  shelf = await openShelf({ favorites: false })
})
afterEach(() => void vi.useRealTimers())

test('词条缓存订阅读取失败时提醒，不能以空表误触发付费查询', async () => {
  diagnostics.open('answers')
  const read = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementationOnce(() => {
    throw new DOMException('private detail', 'SecurityError')
  })
  const got = vi.fn()
  const stop = table.watchAnswers('word/', got)
  try {
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(diagnostics.notices.getState()).toMatchObject([{ area: 'storage', code: 'storage.read' }]))
    expect(got).not.toHaveBeenCalled()
    expect(diagnostics.export()).not.toContain('private detail')
  } finally {
    stop()
    read.mockRestore()
  }
})
/** 一句的解释：每个词的意思是“什么在第几句” */
const rowOf = (s: Pick<Sentence, 'id' | 'text' | 'words' | 'tokenHash'>, more: Partial<ExplainRow> = {}, bookId = 'yume'): ExplainRow => ({
  key: explainKey(bookId, 'zh-Hans', s),
  bookId,
  native: 'zh-Hans',
  sentenceId: s.id,
  text: s.text,
  tokenHash: s.tokenHash,
  translation: `${s.id} 的译文`,
  structure: '',
  words: s.words.map((w) => ({ at: w.at, meaning: `新的意思 ${w.at[0]}` })),
  phrases: [],
  grammar: [],
  model: 'm',
  prompt: 1,
  flex: false,
  cost: 0.01,
  madeAt: 1,
  ...more,
})
const at = (i: number) => ({ bookId: 'yume', sentenceId: shelf.sentence(i).id })
const show = (change: Partial<Change>) => shelf.store.applyExplains({ put: [], gone: [], ...change })

describe('表', () => {
  test('点句和渲染时直接用已存指纹，不访问词数组；拆句编号能从键中取回', () => {
    const s = shelf.sentence(0)
    const saved = {
      ...s,
      id: `${s.id}.2`,
      get words(): never {
        throw Error('重复读取分词')
      },
    }
    const key = explainKey('yume', 'zh-Hans', saved)
    expect(key.split('/')).toHaveLength(5)
    expect(sentenceIn(key)).toBe(saved.id)
    expect(key.endsWith(`/${s.tokenHash}`)).toBe(true)
  })
  test('存了能取，能换回原来的', async () => {
    const s = shelf.sentence(0)
    const undoFirst = await table.put([rowOf(s)])
    const undoSecond = await table.put([rowOf(s, { translation: '第二次' })])
    expect(await table.get(rowOf(s).key)).toMatchObject({ translation: '第二次' })
    await undoSecond()
    expect(await table.get(rowOf(s).key)).toMatchObject({ translation: `${s.id} 的译文` })
    await undoFirst()
    expect(await table.get(rowOf(s).key)).toBeUndefined()
  })
  test('别的标签页存的也听得到', async () => {
    const other = createExplainTable(`explains-${n}`)
    const heard = new Promise<Change>((done) => other.onChange(done))
    await table.put([rowOf(shelf.sentence(0))])
    expect((await heard).put.map((r) => r.sentenceId)).toEqual([shelf.sentence(0).id])
  })
  test('按章取，不混进别的章、别的书；删一本书不动别的', async () => {
    const s = shelf.sentence(0)
    await table.put([rowOf(s), rowOf({ ...s, id: 'c0010-0001' }), rowOf(s, {}, 'yume2')])
    expect((await table.under('yume/zh-Hans/c001-')).map((r) => r.sentenceId)).toEqual([s.id])
    expect((await table.sizes()).map((x) => [x.bookId, x.count])).toEqual([
      ['yume', 2],
      ['yume2', 1],
    ])
    await table.removeBook('yume')
    expect((await table.sizes()).map((x) => x.bookId)).toEqual(['yume2'])
  })
  test('词条只改要改的那几项', async () => {
    const fresh = { key: 'c/1', result: null, talks: [], model: 'm', cost: 0, madeAt: 1 }
    await table.changeAnswer('c/1', (r) => ({ talks: [...r.talks, { question: '一', answer: '1' }] }), fresh)
    await table.changeAnswer('c/1', (r) => ({ talks: [...r.talks, { question: '二', answer: '2' }], cost: r.cost + 1 }), fresh)
    expect(await table.answer('c/1')).toMatchObject({ talks: [{ question: '一' }, { question: '二' }], cost: 1 })
  })
})

describe('放到书里', () => {
  test('同文改读音后不套用旧解释和示例解释，迟到、撤销和删除各认自己的版本', () => {
    const s = shelf.sentence(2)
    const next = shelf.sentence(3)
    const before = rowOf(s, { translation: '原读音' })
    show({ put: [before] })
    const undo = shelf.run(editSentence({ ...at(2), texts: [s.text], translations: ['原读音'], structure: '', words: shelf.sentence(2).words.map((w, i) => (i ? w : { ...w, reading: 'よみ' })) }))
    const changed = shelf.sentence(2)
    expect(changed).toMatchObject({ text: s.text, translation: '', explained: 'no' })
    expect(shelf.sentence(3)).toBe(next)
    const after = rowOf(changed, { translation: '新读音' })
    expect(after.key).not.toBe(before.key)
    show({ put: [after, before] })
    expect(shelf.sentence(2).translation).toBe('新读音')
    show({ gone: [after.key] })
    expect(shelf.sentence(2).explained).toBe('no')
    undo()
    expect(shelf.sentence(2).translation).toBe('原读音')
  })
  test('有了解释的那句换掉，别的句子还是原来那一个，画面不用重画', () => {
    const before = shelf.all()
    show({ put: [rowOf(shelf.sentence(3))] })
    const after = shelf.all()
    expect(after[3]).toMatchObject({ translation: `${before[3]?.id} 的译文`, explained: 'yes' })
    expect(after.every((s, i) => i === 3 || s === before[i])).toBe(true)
    show({ gone: [rowOf(shelf.sentence(3)).key] })
    expect(shelf.sentence(3)).toEqual(before[3])
  })
  test('用户写的不盖掉；改了原文以后旧的解释不用，改回来还在', () => {
    const s = shelf.sentence(2)
    show({ put: [rowOf(s)] })
    shelf.run(editSentence({ ...at(2), texts: [s.text], translations: ['我的译文'], structure: shelf.sentence(2).structure, words: shelf.sentence(2).words }))
    show({ put: [rowOf(s, { translation: '再做一次', structure: '新的结构' })] })
    expect(shelf.sentence(2)).toMatchObject({ translation: '我的译文', structure: '新的结构' })
    expect(shelf.sentence(2).words[0]?.meaning).toBe('新的意思 0')

    const now = shelf.sentence(2)
    const undo = shelf.run(editSentence({ ...at(2), texts: ['短い文。'], translations: ['我的译文'], structure: now.structure, words: now.words }))
    expect(shelf.sentence(2)).toMatchObject({ structure: '', translation: '我的译文', explained: 'no' })
    undo()
    expect(shelf.sentence(2)).toEqual(now)
  })
  test('合并两句，译文和词义都接起来，不用再问；重新解释时换掉', () => {
    const [a, b] = [shelf.sentence(2), shelf.sentence(3)]
    shelf.run(mergeSentence(at(2)))
    const merged = shelf.sentence(2)
    expect(merged).toMatchObject({ translation: a.translation + b.translation, explained: 'yes' })
    expect(merged.words.map((w) => w.meaning)).toEqual([...a.words, ...b.words].map((w) => w.meaning))
    show({ put: [rowOf(merged)] })
    expect(shelf.sentence(2).translation).toBe(`${merged.id} 的译文`)
  })
  test('合并时有一边没有译文，整句重新查', () => {
    const { text, translation } = shelf.sentence(2)
    shelf.run(editSentence({ ...at(2), texts: [text.slice(0, 5), text.slice(5)], translations: [translation], structure: '', words: [] }))
    shelf.run(mergeSentence(at(3)))
    expect(shelf.sentence(3)).toMatchObject({ translation: '', explained: 'no' })
  })
  test('缺了词的说缺，对方不肯回答的说没有回答', () => {
    const s = shelf.sentence(0)
    // 示例里本来就有解释，改过原文才是空的
    shelf.run(editSentence({ ...at(0), texts: ['女が笑う。'], translations: [s.translation], structure: s.structure, words: s.words }))
    const plain = shelf.sentence(0)
    expect(plain.explained).toBe('no')
    show({ put: [rowOf(plain, { words: [] })] })
    expect(shelf.sentence(0).explained).toBe('part')
    show({ put: [rowOf(plain, { words: [], translation: '', refused: true })] })
    expect(shelf.sentence(0).explained).toBe('refused')
    // 词组盖住的词不算缺
    show({ put: [rowOf(plain, { words: [], phrases: [{ at: [0, plain.text.length], meaning: '一起' }] })] })
    expect(shelf.sentence(0).explained).toBe('yes')
  })
  test('别的母语的、没有读进来的章的，不放', () => {
    const before = shelf.get().library
    show({ put: [rowOf(shelf.sentence(0), { native: 'ko' }), rowOf({ ...shelf.sentence(0), id: 'c009-0001' }), rowOf(shelf.sentence(0), {}, 'nope')] })
    expect(shelf.get().library).toBe(before)
  })
})

test('来得很快时，第一句马上给，后面的攒着一起给，同一句只看最后一次', () => {
  vi.useFakeTimers()
  const got: string[][] = []
  const g = gather(({ put, gone }) => got.push([...put.map((r) => r.translation), ...gone.map((k) => `-${k}`)]), 400)
  const row = (key: string, translation: string) => ({ ...rowOf(shelf.sentence(0)), key, translation })
  g.add({ put: [row('a', '1')], gone: [] })
  g.add({ put: [row('b', '1')], gone: [] })
  g.add({ put: [row('b', '2'), row('c', '1')], gone: [] })
  g.add({ put: [], gone: ['c'] })
  expect(got).toEqual([['1']])
  vi.advanceTimersByTime(400)
  expect(got).toEqual([['1'], ['2', '-c']])
  g.add({ put: [row('d', '急')], gone: [] })
  expect(got).toHaveLength(3)
})
