import type { NativeCode } from '@yuibook/languages'
import { create } from 'zustand'
import { getData, nativeLang } from '../../data/index.ts'
import { STOCK_LOOKS } from '../../data/look.ts'
import { report } from '../../diagnostics.ts'
import { bookIdOf, formatOf, freeId, importBook, openDesk, type Preview, spaceShort } from '../../engine/text/index.ts'
import { fallback, handleFailure } from '../../errors.ts'
import { coverImage } from '../../platform/index.ts'
import { seedFromPixels } from '../../theme/index.ts'

const PROBLEMS = ['format', 'broken', 'drm', 'pictures', 'tooBig', 'empty'] as const
/** 为什么不能导入 */
export type Message = { code: (typeof PROBLEMS)[number] | 'noText' | 'language' | 'quota' | 'storage' | 'worker' | 'parse' | 'dictionary' | 'offlineResource' } | { code: 'space'; size: number }
interface ImportState {
  open: boolean
  /** 正在读选好的文件，或者正在放上书架 */
  step: 'idle' | 'reading' | 'starting'
  /** 选好的文件 */
  file: { name: string; blob: Blob; id?: string; plain?: boolean } | null
  /** 没有文件，粘贴正文。两样都不是，就还在选 */
  failedName: string
  pasting: boolean
  preview: Preview | null
  cover: { image: string; pixels: Uint8ClampedArray } | null
  title: string
  author: string
  text: string
  /** 用户自己选的语言。null 是用猜的 */
  picked: string | null
  explainLang: NativeCode | null
  message: Message | null
  /** 书架上已经有同一个文件的书 */
  existing: string | null
}
const EMPTY = { step: 'idle', file: null, failedName: '', pasting: false, preview: null, cover: null, title: '', author: '', text: '', picked: null, explainLang: null, message: null, existing: null } as const
/** 写到一半关掉，再打开时还在 */
export const useImport = create<ImportState>(() => ({ open: false, ...EMPTY }))
export const setImport = (change: Partial<Pick<ImportState, 'title' | 'author' | 'text' | 'picked' | 'explainLang' | 'message'>>): void => useImport.setState(change)

let desk: ReturnType<typeof openDesk> | null = null
let turn = new AbortController()
const closeDesk = () => {
  desk?.close()
  desk = null
}
/** 换书、取消时同时作废读文件、预览和确认，旧回调不能关掉新线程。 */
function reset() {
  turn.abort()
  turn = new AbortController()
  closeDesk()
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
export async function chooseFile(file: File, explainLang = nativeLang()): Promise<void> {
  report({ area: 'import', code: 'import.start', level: 'info' })
  reset()
  const { signal } = turn
  useImport.setState({ ...EMPTY, open: true, explainLang, step: 'reading', file: { name: file.name, blob: file } })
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
    const plain = /\.epub$/i.test(file.name) && formatOf(bytes) === 'txt'
    const id = await bookIdOf(bytes)
    if (signal.aborted) return
    const opened = openDesk()
    desk = opened
    const preview = await opened.open(bytes)
    if (signal.aborted) return
    const picture = await opened.cover()
    if (signal.aborted) return
    // 打不开的封面就当没有，用书名做一个
    const cover = picture && (await fallback(() => coverImage(new Blob([picture.bytes], { type: picture.type })), null, { area: 'import', code: 'reader.image', level: 'warning' }))
    if (signal.aborted) return
    useImport.setState({ step: 'idle', file: { name: file.name, blob: file, id, plain }, preview, cover, title: preview.title || file.name.replace(/\.[^.]*$/, ''), author: preview.author })
  } catch (error) {
    if (signal.aborted) return
    closeDesk()
    const message = problemOf(error)
    failed(message, error)
    if (PROBLEMS.some((code) => code === message.code)) useImport.setState({ ...EMPTY, failedName: file.name, message })
    else useImport.setState({ step: 'idle', message })
  }
}
/** 预览还没读出来时，按原文件重试。已有预览时直接重新确认，保留手填的内容。 */
export async function retryFile(): Promise<void> {
  const { file, preview, step, explainLang } = useImport.getState()
  if (!file || preview || step !== 'idle') return
  const next = file.blob instanceof File ? file.blob : new File([file.blob], file.name, { type: file.blob.type })
  await chooseFile(next, explainLang ?? nativeLang())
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
  useImport.setState({ open: false, step: 'idle' })
}

/** 放上书架。成了就返回书的编号 */
export async function confirmImport({ lang, title, again }: { lang: string | null; title: string; again: boolean }): Promise<string | null> {
  const { step, file, text, cover, author, explainLang, preview: draft } = useImport.getState()
  if (step !== 'idle') return null
  const chosen = explainLang ?? nativeLang()
  const { signal } = turn
  const fail = (message: Message, cause?: unknown) => {
    if (signal.aborted) return null
    closeDesk()
    if (message.code !== 'language' && message.code !== 'noText') failed(message, cause)
    useImport.setState({ step: 'idle', message })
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
    let same = file?.id
    if (!same || !desk || desk.closed || !preview) {
      const short = await spaceShort(source)
      if (signal.aborted) return null
      if (short > 0) return fail({ code: 'space', size: Math.ceil(short / 1e6) })
      const bytes = new Uint8Array(await source.arrayBuffer())
      if (signal.aborted) return null
      same ??= await bookIdOf(bytes)
      if (signal.aborted) return null
      desk = openDesk()
      preview = await desk.open(bytes)
      if (signal.aborted) return null
    }
    const old = getData().records.books.get(same)
    // 书架上有、正文却在别的设备上的，照常导入：给这台设备补上正文
    if (old && old.removedAt === null && getData().content.has(same) && !again) {
      if (!file) closeDesk()
      useImport.setState({ step: 'idle', existing: same })
      return null
    }
    const short = await spaceShort(source, preview)
    if (signal.aborted) return null
    if (short > 0) return fail({ code: 'space', size: Math.ceil(short / 1e6) })
    // 移除过的同一本书放回原来的编号，收藏会自动接上。换了语言的，句子不一样，算另一本
    const id = old && (again || old.lang !== lang) ? freeId(same) : same
    const { seed, shape } = STOCK_LOOKS.pick(title)
    await importBook({ id, file: source, signal, title, author: author.trim(), lang, explainLang: id === same && old ? old.explainLang : chosen, cover: cover ? { kind: 'image', image: cover.image } : { kind: 'title', image: '' }, look: { seed: cover ? seedFromPixels(cover.pixels) : seed, shape } }, desk)
    if (signal.aborted) return null
    // 书已经交给后台，由它关掉
    desk = null
    useImport.setState({ open: false, ...EMPTY })
    report({ area: 'import', code: 'import.done', level: 'info' })
    return id
  } catch (error) {
    return fail(problemOf(error), error)
  }
}
