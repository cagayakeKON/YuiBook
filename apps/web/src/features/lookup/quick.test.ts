import { beforeEach, expect, test, vi } from 'vitest'
import { briefOf, quickLookup } from './quick.ts'

const mocks = vi.hoisted(() => ({ local: vi.fn(), read: vi.fn(), stored: vi.fn(), paid: vi.fn(), examples: vi.fn(), picture: vi.fn(), shrink: vi.fn(), remember: vi.fn() }))
vi.mock('../../data/index.ts', () => ({ findLocal: mocks.local, getData: () => ({}), nativeLang: () => 'zh-Hans', resolveResult: mocks.read }))
vi.mock('./examples.ts', () => ({ loadExamples: mocks.examples }))
vi.mock('./store.ts', () => ({ IMAGE_SIZE: 9, remember: mocks.remember }))
vi.mock('../../engine/explain/index.ts', () => ({ storedAnswer: mocks.stored, askText: mocks.paid, askPicture: mocks.picture }))
vi.mock('../../platform/index.ts', () => ({ shrinkImage: mocks.shrink }))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.examples.mockResolvedValue([])
  mocks.read.mockImplementation((_data, ref) => ({ ref }))
  mocks.paid.mockResolvedValue({ result: { query: '雨', meaning: '问来的' } })
})
test('书里有的、存过的、自带的例子都不花钱，最后才问；每次都记进“查过的”', async () => {
  const local = { type: 'favorite', id: 'one' }
  mocks.local.mockReturnValueOnce(local)
  expect((await quickLookup({ text: ' 雨 ' })).ref).toBe(local)
  mocks.stored.mockResolvedValueOnce({ query: '雨', meaning: '存过的' })
  expect((await quickLookup({ text: '雨' })).ref).toEqual({ type: 'free', result: { query: '雨', meaning: '存过的', explainLang: 'zh-Hans' } })
  mocks.examples.mockResolvedValueOnce([{ query: '雨', meaning: '例子' }])
  await quickLookup({ text: '雨' })
  expect(mocks.paid).not.toHaveBeenCalled()
  await quickLookup({ text: ' 雨 ' })
  expect(mocks.paid).toHaveBeenCalledExactlyOnceWith('雨', null, false, 'zh-Hans')
  expect(mocks.remember).toHaveBeenCalledTimes(4)
})
test('那一章还没有读进来的，接着往下找；问不到时不记', async () => {
  mocks.local.mockReturnValueOnce({ type: 'book', id: 'far' })
  mocks.read.mockReturnValueOnce(null)
  mocks.paid.mockRejectedValueOnce(Error('openrouter.credit'))
  await expect(quickLookup({ text: '雨' })).rejects.toThrow('openrouter.credit')
  expect(mocks.remember).not.toHaveBeenCalled()
})
test('图片先缩小再问', async () => {
  const image = new Blob(['big'])
  const small = new Blob(['s'])
  mocks.shrink.mockResolvedValueOnce(small)
  mocks.picture.mockResolvedValueOnce({ result: { query: '', lines: [] } })
  await quickLookup({ image })
  expect(mocks.shrink).toHaveBeenCalledWith(image, 9)
  expect(mocks.picture).toHaveBeenCalledWith(small, false, 'zh-Hans')
  expect(mocks.stored).not.toHaveBeenCalled()
})
test('小窗里的几行：不重复原文和意思，空的不占一行', () => {
  const view = { query: 'あめ', reading: 'あめ', meaning: '雨', senses: [{ meaning: '雨' }, { meaning: '糖' }, { meaning: '' }], note: '', lines: [{ text: '雨だ。', meaning: '下雨了。' }] }
  expect(briefOf(view as never)).toEqual(['雨', '糖', '雨だ。', '下雨了。'])
})
