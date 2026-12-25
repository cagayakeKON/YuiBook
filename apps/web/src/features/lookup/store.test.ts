import { describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { paths } from '../../navigation.ts'
import { lookup, useLookup } from './store.ts'

const mocks = vi.hoisted(() => ({ load: vi.fn(), read: vi.fn(), unread: vi.fn(), stored: vi.fn(), paid: vi.fn(), examples: vi.fn(async () => []), shrink: vi.fn(), picture: vi.fn(), language: vi.fn(() => 'en'), book: vi.fn(), retry: vi.fn() }))
vi.mock('../../data/index.ts', () => ({
  findLocal: () => null,
  getData: () => ({ library: { book: mocks.book } }),
  dataStore: { retryExplanations: mocks.retry },
  nativeLang: mocks.language,
  resolveResult: mocks.read,
  unread: mocks.unread,
  loadChapters: mocks.load,
  run: vi.fn(),
  rememberLookup: vi.fn(),
}))
vi.mock('./examples.ts', () => ({ loadExamples: mocks.examples }))
vi.mock('../../engine/explain/index.ts', () => ({ storedAnswer: mocks.stored, askText: mocks.paid, askPicture: mocks.picture, textKey: (_text: string, _at: unknown, native: string) => native, pictureKey: (_image: string, native: string) => native }))
vi.mock('../../platform/index.ts', () => ({ shrinkImage: mocks.shrink }))
// 退回时等下一帧才滚动，Node 里没有这个
vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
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
  mocks.shrink.mockRejectedValueOnce(new Error('private image'))
  expect(await lookup.askImage(new Blob())).toBe(false)
  expect(diagnostics.export()).toContain('lookup.picture')
  expect(diagnostics.notices.getState()).toEqual([])
})

test('独立查询发出后切换母语，缓存和结果保留发出时的语言', async () => {
  const pending = Promise.withResolvers<null>()
  mocks.stored.mockReturnValueOnce(pending.promise)
  mocks.language.mockReturnValue('en')
  mocks.paid.mockResolvedValueOnce({ result: { query: '印', lang: 'ja' } })
  const work = lookup.ask('印')
  mocks.language.mockReturnValue('ja')
  pending.resolve(null)
  await work
  expect(mocks.stored).toHaveBeenLastCalledWith('印', null, 'en')
  expect(mocks.examples).toHaveBeenLastCalledWith('en', true)
  expect(mocks.paid).toHaveBeenLastCalledWith('印', null, false, 'en')
  expect(useLookup.getState()).toMatchObject({ status: 'result', key: 'en', ref: { result: { explainLang: 'en' } } })
})
test('在书内选字附带出处，手动输入只取解释语言。更改后重试沿用原请求', async () => {
  const at = { bookId: 'one', sentenceId: 'first' }
  mocks.language.mockReturnValue('en')
  mocks.book.mockReturnValue({ id: 'one', record: { explainLang: 'ja' } })
  mocks.paid.mockRejectedValueOnce(Error('offline'))
  await lookup.ask('印', { at })
  expect(mocks.paid).toHaveBeenLastCalledWith('印', at, false, 'ja')
  mocks.book.mockReturnValue({ id: 'one', record: { explainLang: 'zh-Hans' } })
  mocks.paid.mockResolvedValue({ result: { query: '印', lang: 'ja' } })
  await lookup.retry()
  expect(mocks.paid).toHaveBeenLastCalledWith('印', at, false, 'ja')
  await lookup.ask('印', { bookId: 'one' })
  expect(mocks.paid).toHaveBeenLastCalledWith('印', null, false, 'zh-Hans')
})
test('缩图时改了当前书的语言，图片查询和缓存仍用原语言。后来打开的结果不会被缩图覆盖', async () => {
  mocks.book.mockReturnValue({ id: 'one', record: { explainLang: 'ja' } })
  mocks.shrink.mockResolvedValue('small')
  mocks.picture.mockResolvedValue({ result: { query: '本日', lang: 'ja' } })
  const pending = lookup.askImage(new Blob(), 'one')
  mocks.book.mockReturnValue({ id: 'one', record: { explainLang: 'zh-Hans' } })
  await pending
  expect(mocks.picture).toHaveBeenLastCalledWith('small', false, 'ja')
  await vi.waitFor(() => expect(useLookup.getState()).toMatchObject({ status: 'result', key: 'ja', ref: { result: { explainLang: 'ja' } } }))
  const late = lookup.askImage(new Blob())
  lookup.show(current)
  await late
  expect(useLookup.getState().ref).toBe(current)
})
test('旧解释读取失败和示例读取失败都不能当成未命中付费', async () => {
  const before = mocks.paid.mock.calls.length
  mocks.book.mockReturnValue({ id: 'one', record: { explainLang: 'en' }, explanationState: 'failed' })
  await lookup.ask('印', { bookId: 'one' })
  expect(useLookup.getState().error).toBe('storage.answer')
  await lookup.retry()
  expect(mocks.retry).toHaveBeenCalledWith('one')
  mocks.examples.mockRejectedValueOnce(Error('read'))
  await lookup.ask('印')
  expect(useLookup.getState().error).toBe('storage.answer')
  expect(mocks.paid).toHaveBeenCalledTimes(before)
})
test('从别处直接点进来的，一层层退，退到头交给外面；自己打开查询时从首页开始', () => {
  mocks.unread.mockReturnValue(null)
  mocks.read.mockImplementation((_state: unknown, ref: unknown) => ({ ref }))
  lookup.open(old, { direct: true })
  lookup.open(current)
  expect(lookup.back()).toBe(true)
  expect(useLookup.getState().ref).toBe(old)
  expect(lookup.back()).toBe(false)
  lookup.visit()
  expect(useLookup.getState()).toMatchObject({ status: 'home', direct: false })
})
test('在查询里打开的，退到头是查询的首页；再打开时接着看上次的', () => {
  lookup.home()
  lookup.open(old)
  lookup.visit()
  expect(useLookup.getState().ref).toBe(old)
  expect(lookup.back()).toBe(true)
  expect(useLookup.getState().status).toBe('home')
})
test('从别处拿一段字去问，没有查到也退回原来的地方', async () => {
  mocks.stored.mockResolvedValueOnce(null)
  mocks.paid.mockRejectedValueOnce(Error('offline'))
  lookup.enter()
  await lookup.ask('印')
  expect(useLookup.getState().status).toBe('error')
  expect(lookup.back()).toBe(false)
})
test('收藏详情读取失败后重试，逐层返回仍归收藏；再从阅读面板直达不沿用收藏栏目', async () => {
  lookup.home()
  mocks.read.mockReturnValueOnce(null).mockImplementation((_state: unknown, ref: unknown) => ({ ref }))
  mocks.unread.mockReturnValueOnce({ bookId: 'one', chapter: 'first' })
  mocks.load.mockRejectedValueOnce(Error('content.missing'))
  lookup.open(old, { direct: true, from: paths.favorites })
  await vi.waitFor(() => expect(useLookup.getState()).toMatchObject({ status: 'error', direct: true, from: paths.favorites }))
  await lookup.retry()
  lookup.open(current)
  expect(lookup.back()).toBe(true)
  expect(useLookup.getState()).toMatchObject({ ref: old, direct: true, from: paths.favorites })
  expect(lookup.back()).toBe(false)
  lookup.open(current, { direct: true })
  expect(useLookup.getState()).toMatchObject({ direct: true, from: null, pile: [] })
  expect(lookup.back()).toBe(false)
})

describe('翻看收藏时不自己去问', () => {
  const inside = { type: 'favorite', id: 'inside' } as const
  const open = (ref: typeof old | typeof current | typeof inside, options = {}) => {
    mocks.read.mockReturnValueOnce({ ref })
    lookup.open(ref, options)
  }
  test('从收藏打开、在旁栏里换一条，都只看存着的；再点进去的一层是人要查的，退回来又只是看', () => {
    open(old, { direct: true, from: paths.favorites })
    expect(useLookup.getState()).toMatchObject({ browsing: true, asked: false })
    lookup.show(current)
    expect(useLookup.getState()).toMatchObject({ browsing: true, asked: false })
    open(inside, { asked: true })
    expect(useLookup.getState()).toMatchObject({ browsing: true, asked: true })
    lookup.back()
    expect(useLookup.getState()).toMatchObject({ ref: current, browsing: true, asked: false })
  })
  test('自己打开查询，不接着看收藏里的那一条，也不再是翻看', () => {
    lookup.show(current)
    lookup.visit()
    expect(useLookup.getState()).toMatchObject({ status: 'home', browsing: false })
    open(old, { direct: true, from: paths.lookup })
    expect(useLookup.getState().browsing).toBe(false)
  })
})
