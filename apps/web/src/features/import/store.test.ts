import { LIMITS } from '@yuibook/importer'
import { afterEach, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { chooseFile, clearFile, confirmImport, setImport, useImport } from './store.ts'

const mock = vi.hoisted(() => ({
  shortOf: vi.fn(async (_: number) => 0),
  open: vi.fn(async () => ({ title: '', author: '', characters: 3 })),
  close: vi.fn(),
  imported: vi.fn(),
}))
vi.mock('../../platform/index.ts', () => ({ shortOf: mock.shortOf }))
vi.mock('../../engine/queue/index.ts', () => ({ queue: {} }))
vi.mock('../../data/index.ts', () => ({ getData: () => ({ records: { books: new Map() } }) }))
vi.mock('../../theme/index.ts', () => ({}))
vi.mock('../../data/look.ts', () => ({ STOCK_LOOKS: { pick: () => ({ seed: 0, shape: 'book' }) } }))
vi.mock('../../engine/text/index.ts', async (original) => ({
  ...(await original<typeof import('../../engine/text/index.ts')>()),
  openDesk: () => ({ open: mock.open, cover: async () => null, close: mock.close }),
  importBook: mock.imported,
}))
afterEach(() => {
  clearFile()
  vi.resetAllMocks()
})
const choice = { lang: 'en', title: 'Book', again: false }

test('超过上限的文件不读取，不启动预览', async () => {
  const file = new File(['one'], 'day.txt')
  Object.defineProperty(file, 'size', { value: LIMITS.file + 1 })
  const read = vi.spyOn(file, 'arrayBuffer')
  await chooseFile(file)
  expect(read).not.toHaveBeenCalled()
  expect(mock.open).not.toHaveBeenCalled()
  expect(useImport.getState()).toMatchObject({ step: 'idle', file: null, message: { code: 'tooBig' } })
})
test('原文件都放不下时不读文件，粘贴正文也先检查空间', async () => {
  const file = new File(['one'], 'day.txt')
  const read = vi.spyOn(file, 'arrayBuffer')
  mock.shortOf.mockResolvedValueOnce(1)
  await chooseFile(file)
  expect(read).not.toHaveBeenCalled()
  expect(useImport.getState().message).toEqual({ code: 'space', size: 1 })
  setImport({ text: 'one' })
  mock.shortOf.mockResolvedValueOnce(2_000_001)
  expect(await confirmImport(choice)).toBeNull()
  expect(useImport.getState().message).toEqual({ code: 'space', size: 3 })
  expect(mock.open).not.toHaveBeenCalled()
})
test('预览和确认共用文件指纹与已打开的工作线程，只读一次原文件', async () => {
  const file = new File(['one'], 'day.txt')
  const read = vi.spyOn(file, 'arrayBuffer')
  await chooseFile(file)
  expect(await confirmImport(choice)).toMatch(/^b/)
  expect(read).toHaveBeenCalledTimes(1)
  expect(mock.open).toHaveBeenCalledTimes(1)
  expect(mock.imported).toHaveBeenCalledWith(expect.objectContaining({ file }), expect.anything())
})

test('导入失败记日志，仍停在表单时不重复提示，离开后才失败时应提醒', async () => {
  diagnostics.open('test')
  const file = new File(['secret'], 'private.txt')
  mock.open.mockRejectedValueOnce(Error('broken'))
  await chooseFile(file)
  expect(diagnostics.export()).toContain('import.failed')
  expect(diagnostics.notices.getState()).toHaveLength(0)
  const task = chooseFile(file)
  useImport.setState({ open: false })
  mock.open.mockRejectedValueOnce(Error('secret'))
  await task
  expect(diagnostics.notices.getState()).toMatchObject([{ code: 'import.failed' }])
  expect(diagnostics.export()).not.toMatch(/secret|private/)
  setImport({ text: 'test' })
  await confirmImport(choice)
  expect(diagnostics.export()).toContain('import.done')
})

test('跨层异常处理不重复记录预览线程抛出的同一个错误', async () => {
  diagnostics.open('import')
  const cause = Error('private')
  diagnostics.report({ area: 'worker', code: 'worker.failed', level: 'error', visible: true }, cause)
  mock.open.mockRejectedValueOnce(cause)
  await chooseFile(new File(['one'], 'day.txt'))
  expect(JSON.parse(diagnostics.export()).events.map((e: { code: string }) => e.code)).toEqual(['worker.failed', 'import.start'])
  expect(useImport.getState().message).toBeTruthy()
  expect(mock.close).toHaveBeenCalled()
})
