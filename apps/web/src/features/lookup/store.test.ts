import { expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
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
vi.mock('../../platform/index.ts', () => ({
  shrinkImage: async () => {
    throw new Error('private image')
  },
}))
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

test('跨层异常处理保留本地答案读取的原始原因，避免重复计费和提醒', async () => {
  diagnostics.open('lookup')
  const cause = new Error('private path')
  diagnostics.report({ area: 'storage', code: 'storage.read', level: 'error', visible: true }, cause)
  mocks.stored.mockRejectedValueOnce(cause)
  const before = mocks.paid.mock.calls.length
  await lookup.ask('first')
  expect(mocks.paid).toHaveBeenCalledTimes(before)
  expect(useLookup.getState().error).toBe('storage.answer')
  expect(JSON.parse(diagnostics.export()).events).toHaveLength(1)
  expect(diagnostics.notices.getState()).toEqual([])
})
test('跨层异常处理记录图片缩小失败，交给已有的选图提示', async () => {
  diagnostics.open('picture')
  expect(await lookup.askImage(new Blob())).toBe(false)
  expect(diagnostics.export()).toContain('lookup.picture')
  expect(diagnostics.notices.getState()).toEqual([])
})
