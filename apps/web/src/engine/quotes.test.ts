import { syntaxOf } from '@yuibook/shared'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Book } from '../data/index.ts'
import { ask } from './explain/index.ts'
import { hasKey } from './openrouter/index.ts'
import { candidates, enableQuotes, onExit, tier, useQuotes } from './quotes.ts'

vi.mock('../data/index.ts', () => ({ nameHere: (s: string) => s, getData: () => ({ library: { books: [] } }) }))
vi.mock('./explain/index.ts', () => ({ ask: vi.fn() }))
vi.mock('./openrouter/index.ts', () => ({ hasKey: vi.fn() }))
const book = (count: number) => ({ id: 'test', chapters: [{ kind: 'body', from: 0, count }] }) as Book
const sentence = (index: number) => ({ index, text: `A golden bird flew above the trees at ${index}.` })
const exit = async (index: number, count = 3000) => {
  onExit(book(count), [sentence(index)])
  await vi.advanceTimersByTimeAsync(500)
}
beforeEach(() => {
  vi.useFakeTimers()
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k), setItem: (k: string, v: string) => storage.set(k, v) })
  vi.stubGlobal('navigator', { onLine: true })
  vi.mocked(hasKey).mockResolvedValue(true)
  vi.mocked(ask).mockResolvedValue({ text: '1', finish: 'done', cost: 0, model: 'fake' })
  enableQuotes(false)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
test('档位只取最高，回读、连续退出不补发，失败也扣一次', async () => {
  await exit(329)
  expect(ask).not.toHaveBeenCalled()
  enableQuotes(true)
  await exit(269)
  expect(ask).not.toHaveBeenCalled()
  await exit(329)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(ask).toHaveBeenCalledWith(expect.objectContaining({ user: JSON.stringify([sentence(329).text]) }), expect.objectContaining({ limit: 16 }))
  vi.mocked(ask).mockRejectedValueOnce(new Error('offline'))
  await exit(1049)
  await exit(1049)
  await exit(640)
  expect(ask).toHaveBeenCalledTimes(2)
  expect(useQuotes.getState().books.test).toMatchObject({ high: 3, count: 2, quote: sentence(329) })
})
test('分档边界、短书只请求一次，关闭后撤销还未发送的请求', async () => {
  expect([100, 101, 2000, 2001].map((n) => tier(n, n).max)).toEqual([1, 5, 5, 10])
  enableQuotes(true)
  onExit(book(80), [sentence(2)])
  enableQuotes(false)
  await vi.advanceTimersByTimeAsync(500)
  enableQuotes(true)
  vi.mocked(hasKey).mockResolvedValueOnce(false)
  await exit(4, 80)
  expect(ask).not.toHaveBeenCalled()
  await exit(5, 80)
  await exit(70, 80)
  expect(ask).toHaveBeenCalledTimes(1)
})
test('关闭以后迟到的结果不落盘', async () => {
  enableQuotes(true)
  vi.mocked(ask).mockImplementationOnce(async () => {
    enableQuotes(false)
    return { text: '1', finish: 'done', cost: 0, model: 'fake' }
  })
  await exit(510)
  expect(useQuotes.getState().books.test?.quote).toBeUndefined()
})
test('仅限完整原句，去重且限制六句六百字', () => {
  const lines = Array.from({ length: 18 }, (_, i) => sentence(i))
  expect(candidates([...lines, ...lines], [sentence(0).text])).toEqual(lines.slice(1, 7))
  expect(candidates([{ index: 1, text: 'hello' }, ...lines.map((x) => ({ ...x, text: '長'.repeat(200) + x.text }))], [])).toHaveLength(2)
})
test('成分按原文顺序逐字核验，包括重复词与标点，旧缓存没有标注', () => {
  for (const text of ['Go, ', 'ただ、']) {
    const list = [
      { text, role: 'focus', target: 2 },
      { text, role: 'predicate', target: 0 },
    ]
    expect(syntaxOf(text.repeat(2), list)).toEqual(list)
    expect(syntaxOf(text, list)).toBeUndefined()
    expect(syntaxOf(text, undefined)).toBeUndefined()
    expect(syntaxOf(text, [{ text, role: 'unknown', target: 3 }])).toBeUndefined()
  }
})

test('等待密钥时关掉再开也不会发旧请求，同一档两个退出只计一次', async () => {
  enableQuotes(true)
  vi.mocked(hasKey).mockImplementationOnce(async () => {
    enableQuotes(false)
    enableQuotes(true)
    return true
  })
  await exit(329)
  expect(ask).not.toHaveBeenCalled()
  onExit(book(3000), [sentence(330)])
  await exit(340)
  expect(ask).toHaveBeenCalledTimes(1)
})
