import { expect, test, vi } from 'vitest'
import { lookup, useLookup } from './store.ts'

const mocks = vi.hoisted(() => ({ load: vi.fn(), read: vi.fn(), unread: vi.fn(), stored: vi.fn(), paid: vi.fn() }))
vi.mock('../../data/index.ts', () => ({
  findLocal: () => null,
  getData: () => ({}),
  resolveResult: mocks.read,
  unread: mocks.unread,
  loadChapters: mocks.load,
  run: vi.fn(),
  rememberLookup: vi.fn(),
}))
vi.mock('./examples.ts', () => ({ loadExamples: async () => [] }))
vi.mock('../../engine/explain/index.ts', () => ({ storedAnswer: mocks.stored, askText: mocks.paid, textKey: () => '' }))
vi.mock('../../platform/index.ts', () => ({}))
const old = { type: 'favorite', id: 'first' } as const
const current = { type: 'favorite', id: 'second' } as const
test('打开另一条查询后旧章节才返回，不得替换当前结果', async () => {
  const p = Promise.withResolvers<void>()
  mocks.unread.mockReturnValueOnce({ bookId: 'one', chapter: 'first' }).mockReturnValue(null)
  mocks.load.mockReturnValueOnce(p.promise)
  mocks.read.mockReturnValueOnce(null).mockReturnValue({ ref: old })
  lookup.open(old)
  lookup.show(current)
  p.resolve()
  await p.promise
  await Promise.resolve()
  expect(useLookup.getState().ref).toBe(current)
})
test('读取章节失败要结束等待，并允许重试', async () => {
  mocks.unread.mockReturnValueOnce({ bookId: 'one', chapter: 'first' })
  mocks.load.mockRejectedValueOnce(Error('content.missing'))
  mocks.read.mockReturnValueOnce(null)
  lookup.open(old)
  await vi.waitFor(() => expect(useLookup.getState().status).toBe('error'))
})

test('本机答案读取失败时保留查询原文，不把错误当成未命中再付费', async () => {
  mocks.stored.mockRejectedValueOnce(Error('storage.answer'))
  await lookup.ask('local')
  expect(useLookup.getState()).toMatchObject({ status: 'error', query: 'local' })
  expect(mocks.paid).not.toHaveBeenCalled()
})
