import type { NativeCode } from '@yuibook/languages'
import { create } from 'zustand'
import { getData, nativeLang } from '../../data/index.ts'
import { STOCK_LOOKS } from '../../data/look.ts'
import { report } from '../../diagnostics.ts'
import { bookIdOf, formatOf, freeId, importBook, openDesk, PDF_DEFAULTS, type PdfOptions, type Preview, type Progress, pdfIdOf, spaceShort } from '../../engine/text/index.ts'
import { fallback, handleFailure } from '../../errors.ts'
import { coverImage } from '../../platform/index.ts'
import { seedFromPixels } from '../../theme/index.ts'

const PROBLEMS = ['format', 'broken', 'drm', 'locked', 'scan', 'pictures', 'tooBig', 'empty'] as const
/** 为什么不能导入 */
export type Message = { code: (typeof PROBLEMS)[number] | 'noText' | 'language' | 'quota' | 'storage' | 'worker' | 'parse' | 'dictionary' | 'offlineResource' } | { code: 'space'; size: number }
interface ImportState {
  open: boolean
  /** 正在读选好的文件、换了选项重新排，或者正在放上书架 */
  step: 'idle' | 'reading' | 'arranging' | 'starting'
  /** PDF 读到第几页 */
  progress: Parameters<Progress>[0] | null
  /** 选好的文件。plain：扩展名写着 .epub 或 .pdf，里面其实是文字 */
  file: { name: string; blob: Blob; id?: string; plain?: string | undefined } | null
  /** 没有文件，粘贴正文。两样都不是，就还在选 */
  failedName: string
  pasting: boolean
  preview: Preview | null
  cover: { image: string; pixels: Uint8ClampedArray } | null
  title: string
  author: string
  text: string
  /** 选好的 PDF 选项。preview.pdf 里是现在这份预览用的 */
  pdf: PdfOptions
  /** 用户自己选的语言。null 是用猜的 */
  picked: string | null
  explainLang: NativeCode | null
  message: Message | null
  /** 书架上已经有同一个文件的书 */
  existing: string | null
}
const EMPTY = { step: 'idle', progress: null, file: null, failedName: '', pasting: false, preview: null, cover: null, title: '', author: '', text: '', pdf: PDF_DEFAULTS, picked: null, explainLang: null, message: null, existing: null } as const
/** 写到一半关掉，再打开时还在 */
export const useImport = create<ImportState>(() => ({ open: false, ...EMPTY }))
export const setImport = (change: Partial<Pick<ImportState, 'title' | 'author' | 'text' | 'picked' | 'explainLang' | 'message'>>): void => useImport.setState(change)

type Opened = ReturnType<typeof openDesk>
/** 现在这本书用的后台线程。换掉、关掉都只在这几个函数里，迟到的结果动不了别人的 */
let desk: Opened | null = null
let turn = new AbortController()
/** 关掉自己开的那一个。这时桌上已经换成别的书，就不动它 */
const closeDesk = (own: Opened | null | undefined) => {
  own?.close()
  if (desk === own) desk = null
}
const ready = (): Opened | null => (desk && !desk.closed ? desk : null)
/** 换书、取消时同时作废读文件、预览和确认，旧回调不能关掉新线程。 */
function reset() {
  turn.abort()
  turn = new AbortController()
  closeDesk(desk)
}
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false
const writeCause = (error: unknown) => (error instanceof Error && error.message === 'storage.write' ? (error.cause ?? error) : error)
const problemOf = (error: unknown): Message => {
  const code = error instanceof Error ? error.message : ''
  const cause = writeCause(error) as { name?: string; inner?: { name?: string } } | null
  if (code === 'space' || cause?.name === 'QuotaExceededError' || cause?.inner?.name === 'QuotaExceededError') return { code: 'quota' }
  if (code === 'storage.write' || code === 'storage.unsaved') return { code: 'storage' }
  if (code === 'import.dictionary') return { code: 'dictionary' }
  if (code === 'offline') return { code: 'offlineResource' }
  if (code === 'worker.failed' || code === 'worker.closed') return { code: isOffline() ? 'offlineResource' : 'worker' }
  return { code: PROBLEMS.find((p) => p === code) ?? 'parse' }
}

function failed(message: Message, cause?: unknown) {
  const code = message.code === 'quota' || message.code === 'space' ? 'storage.space' : message.code === 'storage' ? 'storage.write' : 'import.failed'
  handleFailure(writeCause(cause), { area: 'import', code, level: 'error', visible: useImport.getState().open })
}
/** 打开选好的文件。已经换书、取消的不再开线程，迟到的进度也不理会。打不开时关掉自己开的 */
async function openFile(bytes: Uint8Array<ArrayBuffer>, options: PdfOptions, signal: AbortSignal): Promise<{ own: Opened; preview: Preview }> {
  signal.throwIfAborted()
  const show = (progress: Parameters<Progress>[0] | null) => {
    if (!signal.aborted) useImport.setState({ progress })
  }
  closeDesk(desk)
  const own = openDesk()
  desk = own
  try {
    const preview = await own.open(bytes, options, show)
    show(null)
    return { own, preview }
  } catch (error) {
    closeDesk(own)
    throw error
  }
}
export async function chooseFile(file: File, explainLang = nativeLang()): Promise<void> {
  report({ area: 'import', code: 'import.start', level: 'info' })
  reset()
  const { signal } = turn
  useImport.setState({ ...EMPTY, open: true, explainLang, step: 'reading', file: { name: file.name, blob: file } })
  let mine: Opened | undefined
  try {
    const short = await spaceShort(file)
    if (signal.aborted) return
    if (short > 0) {
      const message = { code: 'space', size: Math.ceil(short / 1e6) } as const
      failed(message)
      useImport.setState({ step: 'idle', message })
      return
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (signal.aborted) return
    // open 会把字节转交给后台线程，先判断格式。
    const plain = formatOf(bytes) === 'txt' ? /\.(?:epub|pdf)$/i.exec(file.name)?.[0].toLowerCase() : undefined
    const id = await bookIdOf(bytes)
    if (signal.aborted) return
    const { own, preview } = await openFile(bytes, PDF_DEFAULTS, signal)
    mine = own
    if (signal.aborted) return
    const picture = await own.cover()
    if (signal.aborted) return
    // 打不开的封面就当没有，用书名做一个
    const cover = picture ? await fallback(() => coverImage(new Blob([picture.bytes], { type: picture.type })), null, { area: 'import', code: 'reader.image', level: 'warning' }) : null
    if (signal.aborted) return
    useImport.setState({ step: 'idle', file: { name: file.name, blob: file, id, plain }, preview, cover, title: preview.title || file.name.replace(/\.[^.]*$/, ''), author: preview.author })
  } catch (error) {
    if (signal.aborted) return
    closeDesk(mine)
    const message = problemOf(error)
    failed(message, error)
    if (PROBLEMS.some((code) => code === message.code)) useImport.setState({ ...EMPTY, failedName: file.name, message })
    else useImport.setState({ step: 'idle', progress: null, message })
  }
}
/** 预览还没读出来时，按原文件重试。已有预览时直接重新确认，保留手填的内容。 */
export async function retryFile(): Promise<void> {
  const { file, preview, step, explainLang } = useImport.getState()
  if (!file || preview || step !== 'idle') return
  const next = file.blob instanceof File ? file.blob : new File([file.blob], file.name, { type: file.blob.type })
  await chooseFile(next, explainLang ?? nativeLang())
}
/** 换一个 PDF 选项，马上重新排给人看。填好的书名、作者和语言不变 */
export async function arrangePdf(change: Partial<PdfOptions>): Promise<void> {
  const { file, preview, pdf, step } = useImport.getState()
  if (!file || !preview?.pdf || step === 'starting') return
  let options = { ...pdf, ...change }
  // 正在从头重读：记下最新的选项，读完按它排，不再开一个线程
  if (step === 'reading') return useImport.setState({ pdf: options })
  const { signal } = turn
  const latest = () => !signal.aborted && useImport.getState().pdf === options
  let own = ready()
  // 上次确认失败后后台线程已经关了，要从头读一遍
  const again = !own
  useImport.setState({ step: again ? 'reading' : 'arranging', pdf: options, message: null, existing: null })
  try {
    let next: Preview
    if (own) next = await own.arrange(options)
    else {
      const bytes = new Uint8Array(await file.blob.arrayBuffer())
      if (signal.aborted) return
      options = useImport.getState().pdf
      const opened = await openFile(bytes, options, signal)
      ;({ own, preview: next } = opened)
      // 重读的时候又换了选项
      while (!signal.aborted && !latest()) {
        options = useImport.getState().pdf
        next = await opened.own.arrange(options)
      }
    }
    if (latest()) useImport.setState({ step: 'idle', preview: next })
  } catch (error) {
    // 只重排的，后面还有一次在等，由它来说。从头重读的只有这一次
    if (signal.aborted || (!again && !latest())) return
    closeDesk(own)
    const message = problemOf(error)
    failed(message, error)
    // 预览还是上一次的，选项也退回去
    useImport.setState({ step: 'idle', progress: null, pdf: preview.pdf.options, message })
  }
}
/** 不要文件，改成粘贴正文 */
export function pasteText(): void {
  if (useImport.getState().pasting) return
  reset()
  useImport.setState({ ...EMPTY, pasting: true, explainLang: nativeLang() })
}
export function openImport(file?: File): void {
  useImport.setState({ open: true })
  if (file) void chooseFile(file)
}
export function closeImport(): void {
  reset()
  // 还没排完就关掉的，再打开时选项要和看得到的预览一致
  useImport.setState(({ preview, pdf }) => ({ open: false, step: 'idle', progress: null, pdf: preview?.pdf?.options ?? pdf }))
}

/** 放上书架。成了就返回书的编号 */
export async function confirmImport({ lang, title, again }: { lang: string | null; title: string; again: boolean }): Promise<string | null> {
  const { step, file, text, cover, author, explainLang, preview: draft, pdf } = useImport.getState()
  if (step !== 'idle') return null
  const chosen = explainLang ?? nativeLang()
  const { signal } = turn
  let own = ready()
  const fail = (message: Message, cause?: unknown) => {
    if (signal.aborted) return null
    closeDesk(own)
    if (message.code !== 'language' && message.code !== 'noText') failed(message, cause)
    useImport.setState({ step: 'idle', progress: null, message })
    return null
  }
  if (file && !draft) return null
  if (!file && !text.trim()) return fail({ code: 'noText' })
  if (!lang) return fail({ code: 'language' })
  if (!file) report({ area: 'import', code: 'import.start', level: 'info' })
  useImport.setState({ step: 'starting', message: null, existing: null })
  try {
    const source = file?.blob ?? new Blob([text], { type: 'text/plain' })
    let preview = draft
    let base = file?.id
    if (!base || !own || own.closed || !preview) {
      const short = await spaceShort(source)
      if (signal.aborted) return null
      if (short > 0) return fail({ code: 'space', size: Math.ceil(short / 1e6) })
      const bytes = new Uint8Array(await source.arrayBuffer())
      if (signal.aborted) return null
      base ??= await bookIdOf(bytes)
      if (signal.aborted) return null
      ;({ own, preview } = await openFile(bytes, pdf, signal))
      if (signal.aborted) return null
    }
    const { content, records } = getData()
    const options = preview.pdf?.options
    const same = pdfIdOf(base, options)
    // 书架上有、正文却在别的设备上的，照常导入：给这台设备补上正文
    const here = (id: string) => records.books.get(id)?.removedAt === null && content.has(id)
    // 同一个 PDF 换过选项的，编号不一样，也是同一本书
    const existing = options ? [same, ...records.books.keys()].find((id) => (id === base || id.startsWith(`${base}-`)) && here(id)) : here(same) ? same : undefined
    if (existing && !again) {
      if (!file) closeDesk(own)
      useImport.setState({ step: 'idle', existing })
      return null
    }
    const old = records.books.get(same)
    const short = await spaceShort(source, preview)
    if (signal.aborted) return null
    if (short > 0) return fail({ code: 'space', size: Math.ceil(short / 1e6) })
    // 移除过的同一本书放回原来的编号，收藏会自动接上。换了语言的，句子不一样，算另一本
    const id = old && (again || old.lang !== lang) ? freeId(same) : same
    const { seed, shape } = STOCK_LOOKS.pick(title)
    await importBook(
      { id, file: source, signal, title, author: author.trim(), lang, explainLang: id === same && old ? old.explainLang : chosen, cover: cover ? { kind: 'image', image: cover.image } : { kind: 'title', image: '' }, look: { seed: cover ? seedFromPixels(cover.pixels) : seed, shape }, ...(options && { pdf: options }) },
      own,
    )
    if (signal.aborted) return null
    // 书已经交给后台，由它关掉
    if (desk === own) desk = null
    useImport.setState({ open: false, ...EMPTY })
    report({ area: 'import', code: 'import.done', level: 'info' })
    return id
  } catch (error) {
    return fail(problemOf(error), error)
  }
}
