import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { sumOf } from '../../data/index.ts'
import { diagnostics } from '../../diagnostics.ts'
import { fakeVoice, tone } from '../../testing/voice.ts'
import { sentenceWanted, wordWanted } from './key.ts'
import { createSettler } from './settling.ts'

const book = (id = 'b1') => ({ id, lang: { code: 'ja' } })
const sentence = (n: number, text = `雨が${n}日も降っている。`, bookId = 'b1', voice = 'Kore') => sentenceWanted(book(bookId), { id: `c001-${String(n).padStart(4, '0')}`, text, words: [] }, voice)
const word = (text: string, reading = '') => wordWanted({ text, lang: 'ja', reading }, 'Kore')
const usage = async (v: ReturnType<typeof fakeVoice>) => sumOf(await v.ledger.since('0000'))
afterEach(() => void vi.restoreAllMocks())
test('引擎异常 同一朗读任务并发补存失败合并日志和重试入口', async () => {
  diagnostics.open('')
  const v = fakeVoice()
  const broken = vi.spyOn(v.table, 'put').mockRejectedValue(new Error('disk'))
  await Promise.allSettled([1, 2, 3].map((i) => v.sounds.store(sentence(i))))
  expect(diagnostics.notices.getState()).toHaveLength(1)
  expect(diagnostics.export().match(/storage\.paid/g)).toHaveLength(1)
  broken.mockRestore()
  await diagnostics.notices.getState()[0]?.retry?.()
  expect(await v.table.under('s/')).toHaveLength(v.asked.length)
})

test('引擎异常 对账表读取失败只记一次日志并允许再次对账', async () => {
  diagnostics.open('')
  const { ledger, table } = fakeVoice()
  const read = vi.spyOn(ledger, 'unsettled').mockRejectedValueOnce(new Error('private-error'))
  const settle = createSettler({ ledger, table, ask: async () => null })
  await settle()
  await settle()
  expect(read).toHaveBeenCalledTimes(2)
  expect(diagnostics.export().match(/storage\.usage\.read/g)).toHaveLength(1)
  expect(diagnostics.export()).not.toContain('private-error')
  expect(diagnostics.notices.getState()).toEqual([])
})

describe('念过的不再请求', () => {
  test('关掉再打开，第二遍一次请求都没有', async () => {
    const v = fakeVoice()
    for (const n of [1, 2, 3]) await v.sounds.get(sentence(n))
    const again = v.reopen()
    for (const n of [1, 2, 3]) expect(await again.get(sentence(n))).toMatchObject({ from: 0 })
    expect(v.asked).toHaveLength(3)
  })
  test('同时要同一句 100 次，只发一次', async () => {
    const v = fakeVoice()
    const all = await Promise.all(Array.from({ length: 100 }, () => v.sounds.get(sentence(1))))
    expect(v.asked).toHaveLength(1)
    expect(new Set(all.map((p) => p.url)).size).toBe(1)
  })
  test('两个标签页一起要，也只发一次', async () => {
    const v = fakeVoice()
    await Promise.all([v.sounds, v.reopen(), v.reopen()].map((s) => s.get(sentence(1))))
    expect(v.asked).toHaveLength(1)
  })
  test('同一个词在两本书里各点一次，只发一次；读音不同的各发一次', async () => {
    const v = fakeVoice()
    await v.sounds.get(word('人気', 'にんき'))
    await v.sounds.get(word('人気', 'ニンキ'))
    await v.sounds.get(word('人気', 'ひとけ'))
    expect(v.texts()).toEqual(['にんき', 'ひとけ'])
  })
  test('旧版按汉字合成的声音不再命中，补念一次后沿用注音缓存', async () => {
    const v = fakeVoice()
    const w = word('人気', 'ひとけ')
    await v.sounds.get({ ...w, text: '人気' })
    expect(v.sounds.ready(w)).toBeNull()
    const again = v.reopen()
    expect(await again.find(w)).toBeNull()
    expect(await again.has(w)).toBe(false)
    await again.get(w)
    await v.reopen().get(word('人気', 'ヒトケ'))
    expect(v.texts()).toEqual(['人気', 'ひとけ'])
  })
  test('文字一样，不同的书各念各的', async () => {
    const v = fakeVoice()
    await v.sounds.get(sentence(1, '雨だ。', 'b1'))
    await v.sounds.get(sentence(1, '雨だ。', 'b2'))
    expect(v.asked).toHaveLength(2)
  })
  test('换了模型，念过的不重念；换了声音要念，换回来不用', async () => {
    const v = fakeVoice()
    await v.sounds.get(sentence(1))
    v.service.model = 'google/other'
    await v.reopen().get(sentence(1))
    expect(v.asked).toHaveLength(1)
    await v.sounds.get(sentence(1, undefined, 'b1', 'Puck'))
    await v.sounds.get(sentence(1))
    expect(v.asked.map((a) => a.voice)).toEqual(['Kore', 'Puck'])
  })
  test('改了原文，念的是改过的文字，别的句子不重念', async () => {
    const v = fakeVoice()
    await v.sounds.get(sentence(1, '雨だ。'))
    await v.sounds.get(sentence(2, '風だ。'))
    const again = v.reopen()
    expect(await again.find(sentence(1, '雪だ。'))).toBeNull()
    await again.get(sentence(1, '雪だ。'))
    await again.get(sentence(2, '風だ。'))
    expect(v.texts()).toEqual(['雨だ。', '風だ。', '雪だ。'])
  })
})

describe('不多花钱', () => {
  test('坏的声音不存，自动再试一次，两次都记进用量', async () => {
    const v = fakeVoice()
    let times = 0
    v.service.answer = async (text) => (times++ ? tone(text.length * 0.15) : tone(0.05))
    await v.sounds.get(sentence(1))
    expect(v.asked).toHaveLength(2)
    expect(await usage(v)).toMatchObject({ requests: 2 })
  })
  test('一直是坏的，说念不了，以后不再试；换一句照常', async () => {
    const v = fakeVoice()
    v.service.answer = async (text) => tone(text.includes('坏') ? 0.05 : text.length * 0.15)
    await expect(v.sounds.get(sentence(1, '坏的一句话在这里。'))).rejects.toThrow('speech.bad')
    await expect(v.sounds.get(sentence(1, '坏的一句话在这里。'))).rejects.toThrow('speech.bad')
    expect(v.asked).toHaveLength(2)
    await v.sounds.get(sentence(2))
    expect(v.asked).toHaveLength(3)
  })
  test('没有网不再试第二次，下次还能要', async () => {
    const v = fakeVoice()
    const ok = v.service.answer
    v.service.answer = async () => Promise.reject(new Error('offline'))
    await expect(v.sounds.get(sentence(1))).rejects.toThrow('offline')
    expect(v.asked).toHaveLength(1)
    v.service.answer = ok
    await v.sounds.get(sentence(1))
    expect(v.asked).toHaveLength(2)
  })
  test('存第一个以前，请浏览器不要自动清理。只请一次', async () => {
    const v = fakeVoice()
    await v.sounds.get(sentence(1))
    await v.sounds.get(sentence(2))
    expect(v.told).toEqual(['keep'])
  })
  test('存不下了：这次照样能听，说一声；生成一章时停下来', async () => {
    const v = fakeVoice()
    diagnostics.open('')
    const put = v.table.put
    v.table.put = async () => Promise.reject(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))
    expect(await v.sounds.get(sentence(1))).toMatchObject({ from: 0 })
    expect(await v.sounds.get(sentence(1))).toMatchObject({ from: 0 })
    expect(v.asked).toHaveLength(1)
    expect(v.told).toContain('full')
    expect(v.sounds.isFull()).toBe(true)
    await expect(v.sounds.store(sentence(2))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(v.asked).toHaveLength(1)
    v.table.put = put
    const retry = diagnostics.notices.getState().find((n) => n.code === 'storage.paid')?.retry
    expect(retry).toBeTypeOf('function')
    await Promise.all([retry?.(), retry?.()])
    expect(await v.reopen().find(sentence(1))).not.toBeNull()
    expect(v.asked).toHaveLength(1)
    expect(v.sounds.isFull()).toBe(false)
  })
  test('别家的模型没有选的那种声音，用它的第一种，存的时候还是算选的那种', async () => {
    const v = fakeVoice()
    v.service.voices = ['alloy']
    await v.sounds.get(sentence(1))
    expect(v.asked[0]?.voice).toBe('alloy')
    expect(await v.reopen().find(sentence(1))).not.toBeNull()
  })
})

describe('用量', () => {
  test('先按长度估，再听时记省下了多少', async () => {
    const v = fakeVoice()
    const w = sentence(1)
    await v.sounds.get(w)
    await v.sounds.played(w)
    const first = await usage(v)
    expect(first).toMatchObject({ requests: 1, guessed: 1, reused: 0 })
    // 12 个字响 1.8 秒，前后空白 0.6 秒，也收钱
    expect(first.output).toBe(Math.ceil((w.text.length * 0.15 + 0.6) * 25))
    expect(first.cost).toBeCloseTo(first.input * 0.000001 + first.output * 0.00001)
    const again = v.reopen()
    await again.find(w)
    await again.played(w)
    await again.played(w)
    const then = await usage(v)
    expect(then).toMatchObject({ requests: 1, reused: 2, savedTokens: (first.input + first.output) * 2 })
    expect(then.savedCost).toBeCloseTo(first.cost * 2)
  })
})

describe('重新念', () => {
  test('重新念也要遵守注音，撤销恢复上一次的声音', async () => {
    const v = fakeVoice()
    const w = word('人気', 'にんき')
    await v.sounds.get(w)
    const old = await v.table.get(w.key)
    const undo = await v.sounds.redo(w)
    expect(v.texts()).toEqual(['にんき', 'にんき'])
    const updated = await v.reopen().find(w)
    expect(updated).not.toBeNull()
    expect(updated?.fileId).not.toBe(old?.file)
    await undo()
    expect(await v.table.get(w.key)).toEqual(old)
    expect(await v.sounds.find(w)).toMatchObject({ to: old?.to })
    await v.sounds.redo(w)
    await v.sounds.redo(w)
    expect(v.texts().slice(2)).toEqual(['にんき', 'にんき'])
  })
  test('句子用现在的模型再念一次', async () => {
    const v = fakeVoice()
    await v.sounds.get(sentence(1))
    v.service.model = 'google/other'
    await v.sounds.redo(sentence(1))
    expect(await v.table.get(sentence(1).key)).toMatchObject({ model: 'google/other' })
  })
  test('没做成，旧的还在', async () => {
    const v = fakeVoice()
    const before = await v.sounds.get(sentence(1))
    v.service.answer = async () => Promise.reject(new Error('openrouter.credit'))
    await expect(v.sounds.redo(sentence(1))).rejects.toThrow('openrouter.credit')
    expect(await v.sounds.get(sentence(1))).toEqual(before)
    expect(await v.reopen().find(sentence(1))).toMatchObject({ to: before.to })
  })
})

test('接成一个文件以后，每句在里面的位置是对的，一句句的文件没有了', async () => {
  const v = fakeVoice()
  const list = [sentence(1, '一二三。'), sentence(2, '一二三四五六。'), sentence(3, '一二。')]
  for (const w of list) await v.sounds.get(w)
  const long = await Promise.all(list.map(async (w) => (await v.table.get(w.key))?.to ?? 0))
  await v.table.join(
    list.map((w) => w.key),
    'books/b1/speech/Kore/c001.mp3',
  )
  const rows = await v.table.under('s/b1/Kore/')
  expect(rows.map((r) => r.file)).toEqual(Array(3).fill('books/b1/speech/Kore/c001.mp3'))
  expect(rows.map((r) => r.to - r.from)).toEqual(long.map((n) => expect.closeTo(n, 5)))
  expect(rows[1]?.from).toBeCloseTo(long[0] ?? 0)
  expect((await v.table.sound('books/b1/speech/Kore/c001.mp3'))?.size).toBe(Math.round(long.reduce((a, b) => a + b) * 8000))
  expect(await v.table.sizes()).toEqual([expect.objectContaining({ bookId: 'b1', count: 3 })])
  // 再接一次什么也不变；其中一句重新念了，还能再接
  await v.sounds.redo(list[1] as never)
  await v.table.join(
    list.map((w) => w.key),
    'books/b1/speech/Kore/c001-2.mp3',
  )
  expect(await v.table.sound('books/b1/speech/Kore/c001.mp3')).toBeNull()
  await v.table.remove('s/b1/')
  expect(await v.table.any()).toBe(false)
  expect(await v.table.sound('books/b1/speech/Kore/c001-2.mp3')).toBeNull()
})
