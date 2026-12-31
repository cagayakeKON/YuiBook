import { LIMITS, PDF_DEFAULTS, type PdfOptions } from '@yuibook/importer'
import { afterEach, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { arrangePdf, chooseFile, closeImport, confirmImport, openImport, pasteText, retryFile, setImport, useImport } from './store.ts'

const mock = vi.hoisted(() => ({
  shortOf: vi.fn(async (_: number) => 0),
  open: vi.fn(async () => ({ title: '', author: '', characters: 3 })),
  arrange: vi.fn(),
  close: vi.fn(),
  /** 开一个后台线程。没有另外安排时，大家共用上面几个替身 */
  desk: vi.fn(),
  imported: vi.fn(),
  lang: 'ja',
  here: new Map<string, unknown>(),
  books: new Map<string, { lang: string; explainLang: string; removedAt: number | null }>(),
}))
vi.mock('../../platform/index.ts', () => ({ shortOf: mock.shortOf }))
vi.mock('../../engine/queue/index.ts', () => ({ queue: {} }))
vi.mock('../../data/index.ts', () => ({ nativeLang: () => mock.lang, getData: () => ({ records: { books: mock.books }, content: mock.here }) }))
vi.mock('../../theme/index.ts', () => ({ seedFromPixels: () => 0 }))
vi.mock('../../data/look.ts', () => ({ STOCK_LOOKS: { pick: () => ({ seed: 0, shape: 'book' }) } }))
vi.mock('../../engine/text/index.ts', async (original) => ({
  ...(await original<typeof import('../../engine/text/index.ts')>()),
  openDesk: () => mock.desk() ?? { open: mock.open, arrange: mock.arrange, cover: async () => null, close: mock.close },
  importBook: mock.imported,
}))
afterEach(() => {
  mock.books.clear()
  mock.here.clear()
  mock.lang = 'ja'
  pasteText()
  vi.resetAllMocks()
})
const choice = { lang: 'en', title: 'Book', again: false }

test('母语只在创建草稿时读取，关掉再打开保留手选值，原文单独选择', async () => {
  pasteText()
  expect(useImport.getState().explainLang).toBe('ja')
  setImport({ text: 'one', picked: 'en', explainLang: 'zh-Hans' })
  closeImport()
  mock.lang = 'en'
  openImport()
  expect(useImport.getState()).toMatchObject({ picked: 'en', explainLang: 'zh-Hans' })
  await confirmImport(choice)
  expect(mock.imported).toHaveBeenCalledWith(expect.objectContaining({ lang: 'en', explainLang: 'zh-Hans' }), expect.anything())
  await chooseFile(new File(['two'], 'two.txt'))
  expect(useImport.getState()).toMatchObject({ picked: null, explainLang: 'en' })
})
test.each([
  [true, false],
  [false, false],
  [false, true],
])('补正文或恢复沿用原书语言，另一本用新选择，移除 %s，另一本 %s', async (removed, again) => {
  await chooseFile(new File(['book'], 'a.txt'))
  const id = useImport.getState().file?.id ?? ''
  mock.books.set(id, { lang: 'en', explainLang: 'en', removedAt: removed ? 1 : null })
  const added = await confirmImport({ ...choice, again })
  expect(added === id).toBe(!again)
  expect(mock.imported).toHaveBeenCalledWith(expect.objectContaining({ explainLang: again ? 'ja' : 'en' }), expect.anything())
})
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
  expect(useImport.getState().file?.blob).toBe(file)
  pasteText()
  setImport({ text: 'one' })
  mock.shortOf.mockResolvedValueOnce(2_000_001)
  expect(await confirmImport(choice)).toBeNull()
  expect(useImport.getState().message).toEqual({ code: 'space', size: 3 })
  expect(mock.open).not.toHaveBeenCalled()
})

test('写入异常包装了配额错误时提示腾出空间，日志不保存原文', async () => {
  diagnostics.open('import')
  const quota = new DOMException('private book', 'QuotaExceededError')
  const inner = Object.assign(new Error('private wrapper'), { inner: quota })
  await chooseFile(new File(['abc'], 'secret.txt'))
  for (const cause of [quota, inner]) {
    mock.imported.mockRejectedValueOnce(new Error('storage.write', { cause }))
    expect(await confirmImport(choice)).toBeNull()
    expect(useImport.getState().message).toEqual({ code: 'quota' })
    expect(diagnostics.summary().lastError?.code).toBe('storage.space')
  }
  expect(diagnostics.export()).not.toMatch(/private|secret/)
  expect(diagnostics.notices.getState()).toHaveLength(0)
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

test.each([
  ['worker.closed', 'worker'],
  ['worker.failed', 'worker'],
  ['import.dictionary', 'dictionary'],
  ['import.parse', 'parse'],
  ['storage.write', 'storage'],
  ['space', 'quota'],
  ['private error', 'parse'],
])('确认时遇到 %s，按原因提示，重试用原文件重建线程，只交接一次', async (error, code) => {
  const file = new File(['雨だ。'], 'day.txt')
  const cover = { image: 'image', pixels: new Uint8ClampedArray() }
  const draft = { title: '雨', author: '作者', picked: 'ja', explainLang: 'en' as const, cover }
  await chooseFile(file)
  useImport.setState(draft)
  const { preview } = useImport.getState()
  const input = { ...choice, title: draft.title, lang: draft.picked }
  mock.imported.mockRejectedValueOnce(new Error(error))
  expect(await confirmImport(input)).toBeNull()
  expect(useImport.getState()).toMatchObject({ ...draft, preview, file: { blob: file }, step: 'idle', message: { code } })
  expect(mock.close).toHaveBeenCalledOnce()
  const retry = confirmImport(input)
  expect(await confirmImport(input)).toBeNull()
  expect(await retry).toMatch(/^b/)
  expect(mock.open).toHaveBeenCalledTimes(2)
  expect(mock.imported).toHaveBeenCalledTimes(2)
  expect(mock.imported.mock.calls[1]?.[1]).not.toBe(mock.imported.mock.calls[0]?.[1])
  expect(mock.imported).toHaveBeenLastCalledWith(expect.objectContaining({ file, title: '雨', author: '作者', explainLang: 'en', lang: 'ja', cover: { kind: 'image', image: 'image' } }), expect.anything())
  expect(mock.close).toHaveBeenCalledOnce()
})

test('在线预览线程退出，原文件仍可重读，连点重试只读一次', async () => {
  mock.open.mockRejectedValueOnce(new Error('worker.failed'))
  await chooseFile(new File(['one'], 'day.txt'))
  expect(useImport.getState()).toMatchObject({ file: { name: 'day.txt' }, message: { code: 'worker' } })
  await Promise.all([retryFile(), retryFile()])
  expect(mock.open).toHaveBeenCalledTimes(2)
  expect(useImport.getState().preview).toBeTruthy()
  expect(await confirmImport(choice)).toMatch(/^b/)
})

test('重试打开原文件时取消，再换书，迟到的结果不能提交或关掉新线程', async () => {
  await chooseFile(new File(['old'], 'old.txt'))
  mock.imported.mockRejectedValueOnce(new Error('worker.closed'))
  await confirmImport(choice)
  const slow = Promise.withResolvers<Awaited<ReturnType<typeof mock.open>>>()
  const started = Promise.withResolvers<void>()
  mock.open.mockImplementationOnce(() => {
    started.resolve()
    return slow.promise
  })
  const retry = confirmImport(choice)
  await started.promise
  closeImport()
  expect(useImport.getState()).toMatchObject({ step: 'idle', open: false, title: 'old' })
  await chooseFile(new File(['new'], 'new.txt'))
  const { file } = useImport.getState()
  slow.resolve({ title: 'old', author: '', characters: 3 })
  expect(await retry).toBeNull()
  expect(useImport.getState()).toMatchObject({ open: true, title: 'new', message: null })
  expect(mock.imported).toHaveBeenCalledOnce()
  expect(await confirmImport(choice)).toBe(file?.id)
  expect(mock.close).toHaveBeenCalledTimes(2)
})

test('换文件后上次确认才失败，不覆盖新预览或重复提醒', async () => {
  diagnostics.open('import')
  await chooseFile(new File(['old'], 'old.txt'))
  const saving = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  mock.imported.mockImplementationOnce(() => {
    started.resolve()
    return saving.promise
  })
  const old = confirmImport(choice)
  await started.promise
  await chooseFile(new File(['new'], 'new.txt'))
  saving.reject(new Error('worker.closed'))
  expect(await old).toBeNull()
  expect(useImport.getState()).toMatchObject({ open: true, title: 'new', message: null })
  expect(diagnostics.summary().errors).toBe(0)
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
  pasteText()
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

test('离线缺少后台组件或日语词典时保留已选文件与粘贴草稿，绝不误报为文件损坏，联网后可重试', async () => {
  vi.stubGlobal('navigator', { onLine: false })
  try {
    const epub = new File(['content'], 'novel.epub')
    mock.open.mockRejectedValueOnce(new Error('worker.failed'))
    await chooseFile(epub)
    expect(useImport.getState().message).toEqual({ code: 'offlineResource' })
    expect(useImport.getState().file?.name).toBe('novel.epub')

    vi.stubGlobal('navigator', { onLine: true })
    await retryFile()
    expect(useImport.getState().message).toBeNull()
    expect(useImport.getState().preview).toBeTruthy()

    // 粘贴正文时缺少日语词典，保留正文和书名供联网后重试。
    pasteText()
    setImport({ title: '雨の夜', text: '雨が降っている。', picked: 'ja' })
    mock.imported.mockRejectedValueOnce(new Error('import.dictionary'))
    expect(await confirmImport({ lang: 'ja', title: '雨の夜', again: false })).toBeNull()
    expect(useImport.getState()).toMatchObject({
      pasting: true,
      title: '雨の夜',
      text: '雨が降っている。',
      message: { code: 'dictionary' },
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

const pdfPreview = (options: PdfOptions, characters = 3) => ({ title: 'Rain', author: 'Someone', characters, pdf: { pages: 2, options } })
/** 打开一个 PDF。后台线程收到什么选项，预览就写什么 */
async function choosePdf() {
  const reply = async (...args: unknown[]) => pdfPreview(args[1] as PdfOptions)
  mock.open.mockImplementation(reply)
  await chooseFile(new File(['%PDF-1.7'], 'rain.pdf'))
}
test('PDF 换选项只重排，不重读，填好的书名、作者和语言不变，确认时带上选项', async () => {
  await choosePdf()
  setImport({ title: '雨', author: '作者', picked: 'ja' })
  mock.arrange.mockImplementation(async (options: PdfOptions) => pdfPreview(options, 5))
  const arranging = arrangePdf({ direction: 'vertical' })
  expect(useImport.getState()).toMatchObject({ step: 'arranging', pdf: { direction: 'vertical' }, preview: { characters: 3 } })
  expect(await confirmImport(choice)).toBeNull()
  await arranging
  expect(useImport.getState()).toMatchObject({ step: 'idle', title: '雨', author: '作者', picked: 'ja', preview: { characters: 5 } })
  const { file } = useImport.getState()
  expect(await confirmImport(choice)).toBe(`${file?.id}-v`)
  expect(mock.open).toHaveBeenCalledOnce()
  expect(mock.imported).toHaveBeenCalledWith(expect.objectContaining({ pdf: { ...PDF_DEFAULTS, direction: 'vertical' } }), expect.anything())
  expect(useImport.getState().pdf).toEqual(PDF_DEFAULTS)
})
test('连着换选项，只留最后一次的结果；没排完就关掉，选项和看得到的预览一致', async () => {
  await choosePdf()
  const slow = Promise.withResolvers<ReturnType<typeof pdfPreview>>()
  mock.arrange.mockReturnValueOnce(slow.promise)
  const first = arrangePdf({ direction: 'vertical' })
  mock.arrange.mockImplementationOnce(async (options: PdfOptions) => pdfPreview(options, 9))
  await arrangePdf({ margins: false })
  slow.resolve(pdfPreview({ ...PDF_DEFAULTS, direction: 'vertical' }, 7))
  await first
  const latest = { ...PDF_DEFAULTS, direction: 'vertical', margins: false } as const
  expect(useImport.getState()).toMatchObject({ step: 'idle', pdf: latest, preview: { characters: 9 } })
  mock.arrange.mockReturnValueOnce(new Promise(() => undefined))
  void arrangePdf({ reflow: false })
  closeImport()
  expect(useImport.getState()).toMatchObject({ step: 'idle', pdf: latest, preview: { characters: 9 } })
})
test('重排失败时留着原来的预览和选项，再换一次会重新打开文件', async () => {
  await choosePdf()
  mock.arrange.mockRejectedValueOnce(new Error('worker.failed'))
  await arrangePdf({ reflow: false })
  expect(useImport.getState()).toMatchObject({ step: 'idle', pdf: PDF_DEFAULTS, preview: { characters: 3 }, message: { code: 'worker' } })
  expect(mock.close).toHaveBeenCalledOnce()
  // 线程关了，确认和重排都按选好的选项从头读
  await arrangePdf({ reflow: false })
  expect(mock.open).toHaveBeenLastCalledWith(expect.any(Uint8Array), { ...PDF_DEFAULTS, reflow: false }, expect.any(Function))
  expect(useImport.getState()).toMatchObject({ message: null, preview: { pdf: { options: { reflow: false } } } })
})
/** 每个后台线程单独记着开没开、关没关。arrange 和 open 照选项写预览 */
function trackDesks() {
  const desks: { name: string; closed: boolean }[] = []
  const reply = async (...args: unknown[]) => pdfPreview(args[1] as PdfOptions, new TextDecoder().decode(args[0] as Uint8Array).length)
  mock.open.mockImplementation(reply)
  mock.desk.mockImplementation(() => {
    const own = {
      name: `${desks.length}`,
      closed: false,
      open: mock.open,
      arrange: mock.arrange,
      cover: async () => null,
      close: () => {
        own.closed = true
      },
    }
    desks.push(own)
    return own
  })
  return desks
}
/** 读这个文件要等到放行 */
function slowFile(name: string, text = '%PDF-1.7') {
  const file = new File([text], name)
  const gate = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  const hold = () =>
    vi.spyOn(file, 'arrayBuffer').mockImplementationOnce(async () => {
      asked.resolve()
      await gate.promise
      return new TextEncoder().encode(text).buffer
    })
  return { file, hold, asked: asked.promise, gate }
}
/** 预览好了，线程却已经关了，换选项要从头读 */
async function strand(file: File) {
  await chooseFile(file)
  mock.imported.mockRejectedValueOnce(new Error('worker.closed'))
  await confirmImport(choice)
}
test('重读原文件时换了书：旧的不再开线程，也不关掉新书的线程', async () => {
  const desks = trackDesks()
  const old = slowFile('old.pdf')
  await strand(old.file)
  expect(desks).toMatchObject([{ closed: true }])
  old.hold()
  const arranging = arrangePdf({ direction: 'vertical' })
  await old.asked
  await chooseFile(new File(['%PDF-1.7 new'], 'new.pdf'))
  const preview = useImport.getState().preview
  old.gate.resolve()
  await arranging
  expect(desks).toMatchObject([{ closed: true }, { closed: false }])
  expect(useImport.getState()).toMatchObject({ step: 'idle', title: 'Rain', file: { name: 'new.pdf' }, pdf: PDF_DEFAULTS, message: null })
  expect(useImport.getState().preview).toBe(preview)
  // 新书照常放得上书架，用的是它自己的线程
  expect(await confirmImport(choice)).toMatch(/^b/)
  expect(mock.imported.mock.lastCall?.[1]).toBe(desks[1])
})
test('重读原文件时取消：不再开线程，再打开可以接着换选项', async () => {
  const desks = trackDesks()
  const slow = slowFile('rain.pdf')
  await strand(slow.file)
  slow.hold()
  const arranging = arrangePdf({ direction: 'vertical' })
  await slow.asked
  closeImport()
  slow.gate.resolve()
  await arranging
  expect(desks).toHaveLength(1)
  expect(useImport.getState()).toMatchObject({ open: false, step: 'idle', pdf: PDF_DEFAULTS, message: null })
  openImport()
  await arrangePdf({ direction: 'vertical' })
  expect(desks).toMatchObject([{ closed: true }, { closed: false }])
  expect(useImport.getState()).toMatchObject({ step: 'idle', preview: { pdf: { options: { direction: 'vertical' } } } })
})
test('重读时连着换选项，只开一个线程，最后按最新的排', async () => {
  const desks = trackDesks()
  const slow = slowFile('rain.pdf')
  await strand(slow.file)
  slow.hold()
  mock.arrange.mockImplementation(async (options: PdfOptions) => pdfPreview(options, 9))
  const opening = Promise.withResolvers<void>()
  const opened = Promise.withResolvers<void>()
  mock.open.mockImplementationOnce(async (...args: unknown[]) => {
    opened.resolve()
    await opening.promise
    return pdfPreview(args[1] as PdfOptions)
  })
  const first = arrangePdf({ direction: 'vertical' })
  await slow.asked
  // 文件还没读出来时换的，直接按新的打开
  await arrangePdf({ margins: false })
  slow.gate.resolve()
  await opened.promise
  expect(mock.open).toHaveBeenLastCalledWith(expect.any(Uint8Array), { direction: 'vertical', margins: false, reflow: true }, expect.any(Function))
  // 已经在读了才换的，读完再排一次
  await arrangePdf({ reflow: false })
  opening.resolve()
  await first
  const latest = { direction: 'vertical', margins: false, reflow: false }
  expect(desks).toMatchObject([{ closed: true }, { closed: false }])
  expect(mock.arrange).toHaveBeenCalledOnce()
  expect(useImport.getState()).toMatchObject({ step: 'idle', pdf: latest, preview: { characters: 9, pdf: { options: latest } } })
})
test('重读失败时关掉自己开的线程，说清原因，再试一次能好', async () => {
  const desks = trackDesks()
  await strand(new File(['%PDF-1.7'], 'rain.pdf'))
  mock.open.mockRejectedValueOnce(new Error('worker.failed'))
  await arrangePdf({ reflow: false })
  expect(desks).toMatchObject([{ closed: true }, { closed: true }])
  expect(useImport.getState()).toMatchObject({ step: 'idle', pdf: PDF_DEFAULTS, message: { code: 'worker' } })
  await arrangePdf({ reflow: false })
  expect(desks).toMatchObject([{ closed: true }, { closed: true }, { closed: false }])
  expect(useImport.getState()).toMatchObject({ step: 'idle', message: null, preview: { pdf: { options: { reflow: false } } } })
})
test('上一本迟到的失败不关掉、不改动这一本', async () => {
  const desks = trackDesks()
  await chooseFile(new File(['%PDF-1.7'], 'old.pdf'))
  const slow = Promise.withResolvers<never>()
  mock.arrange.mockReturnValueOnce(slow.promise)
  const arranging = arrangePdf({ direction: 'vertical' })
  await chooseFile(new File(['%PDF-1.7 new'], 'new.pdf'))
  slow.reject(new Error('worker.closed'))
  await arranging
  expect(desks).toMatchObject([{ closed: true }, { closed: false }])
  expect(useImport.getState()).toMatchObject({ step: 'idle', file: { name: 'new.pdf' }, message: null })
})
test('飞快地连选好几个文件，只留最后一个，前面开的线程都关掉', async () => {
  const desks = trackDesks()
  await Promise.all(['a.pdf', 'b.pdf', 'c.pdf'].map((name) => chooseFile(new File(['%PDF-1.7'], name))))
  expect(desks.filter((d) => !d.closed)).toHaveLength(1)
  expect(useImport.getState()).toMatchObject({ step: 'idle', file: { name: 'c.pdf' } })
  closeImport()
  expect(desks.every((d) => d.closed)).toBe(true)
})
test('同一个 PDF 换过选项也认得是同一本；还是要再导入时另外编号', async () => {
  await choosePdf()
  const id = useImport.getState().file?.id ?? ''
  mock.books.set(`${id}-v`, { lang: 'en', explainLang: 'en', removedAt: null })
  mock.here.set(`${id}-v`, {})
  expect(await confirmImport(choice)).toBeNull()
  expect(useImport.getState().existing).toBe(`${id}-v`)
  expect(await confirmImport({ ...choice, again: true })).toBe(id)
})
test('PDF 的进度写在页面上，读完就收起来；取消以后迟到的不算', async () => {
  const slow = Promise.withResolvers<ReturnType<typeof pdfPreview>>()
  const started = Promise.withResolvers<(now: { done: number; total: number } | null) => void>()
  const reply = (...args: unknown[]) => {
    started.resolve(args[2] as (now: { done: number; total: number } | null) => void)
    return slow.promise
  }
  mock.open.mockImplementationOnce(reply)
  const task = chooseFile(new File(['%PDF-1.7'], 'rain.pdf'))
  const report = await started.promise
  report({ done: 1, total: 2 })
  expect(useImport.getState().progress).toEqual({ done: 1, total: 2 })
  closeImport()
  report({ done: 2, total: 2 })
  slow.resolve(pdfPreview(PDF_DEFAULTS))
  await task
  expect(useImport.getState()).toMatchObject({ progress: null, preview: null })
  await choosePdf()
  expect(useImport.getState()).toMatchObject({ progress: null, step: 'idle', preview: { pdf: { pages: 2 } } })
})
test.each([
  ['locked', 'locked'],
  ['scan', 'scan'],
])('PDF 遇到 %s 说清原因，留下文件名，不提供重试', async (error, code) => {
  mock.open.mockRejectedValueOnce(new Error(error))
  await chooseFile(new File(['%PDF-1.7'], 'rain.pdf'))
  expect(useImport.getState()).toMatchObject({ file: null, failedName: 'rain.pdf', message: { code } })
})
