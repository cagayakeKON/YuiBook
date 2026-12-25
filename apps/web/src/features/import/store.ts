import type { NativeCode } from '@yuibook/languages'
import { create } from 'zustand'
import { getData, nativeLang } from '../../data/index.ts'
import { STOCK_LOOKS } from '../../data/look.ts'
import { report } from '../../diagnostics.ts'
import { bookIdOf, type Desk, formatOf, freeId, importBook, openDesk, type Preview, spaceShort } from '../../engine/text/index.ts'
import { fallback, handleFailure } from '../../errors.ts'
import { coverImage } from '../../platform/index.ts'
import { seedFromPixels } from '../../theme/index.ts'

const PROBLEMS = ['format', 'broken', 'drm', 'pictures', 'tooBig', 'empty'] as const
/** 为什么不能导入 */
export type Message = { code: (typeof PROBLEMS)[number] | 'noText' | 'language' | 'storage' | 'dictionary' | 'offlineResource' } | { code: 'space'; size: number }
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

let desk: (Desk & { close(): void }) | null = null
/** 又选了别的文件时，前一个读完了也不要 */
let turn = 0
const closeDesk = () => {
  desk?.close()
  desk = null
}
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false
const problemOf = (error: unknown): Message => {
  const code = error instanceof Error ? error.message : ''
  if (code === 'import.dictionary') return { code: 'dictionary' }
  if (code === 'offline' || (code === 'worker.failed' && isOffline())) return { code: 'offlineResource' }
  if (code.startsWith('import.')) return { code: 'dictionary' }
  return { code: PROBLEMS.find((p) => p === code) ?? 'storage' }
}

const failed = (cause?: unknown) => handleFailure(cause, { area: 'import', code: 'import.failed', level: 'error', visible: useImport.getState().open })
export async function chooseFile(file: File): Promise<void> {
  report({ area: 'import', code: 'import.start', level: 'info' })
  const mine = ++turn
  closeDesk()
  useImport.setState({ ...EMPTY, open: true, explainLang: nativeLang(), step: 'reading', file: { name: file.name, blob: file } })
  try {
    const short = await spaceShort(file)
    if (mine !== turn) return
    if (short > 0) {
      failed()
      useImport.setState({ ...EMPTY, failedName: file.name, message: { code: 'space', size: Math.ceil(short / 1e6) } })
      return
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    // open 会把字节转交给后台线程，先判断格式。
    const plain = /\.epub$/i.test(file.name) && formatOf(bytes) === 'txt'
    const id = await bookIdOf(bytes)
    if (mine !== turn) return
    const opened = openDesk()
    desk = opened
    const preview = await opened.open(bytes)
    if (mine !== turn) return
    const picture = await opened.cover()
    // 打不开的封面就当没有，用书名做一个
    const cover = picture && (await fallback(() => coverImage(new Blob([picture.bytes], { type: picture.type })), null, { area: 'import', code: 'reader.image', level: 'warning' }))
    if (mine !== turn) return
    useImport.setState({ step: 'idle', file: { name: file.name, blob: file, id, plain }, preview, cover, title: preview.title || file.name.replace(/\.[^.]*$/, ''), author: preview.author })
  } catch (error) {
    if (mine !== turn) return
    closeDesk()
    failed(error)
    const code = problemOf(error)
    // 断网缺少后台线程或词典时保留已选文件，绝不误报为 EPUB 文件损坏。
    if (code.code === 'offlineResource' || code.code === 'dictionary') {
      useImport.setState({ step: 'idle', file: { name: file.name, blob: file }, failedName: '', preview: null, cover: null, message: code })
      return
    }
    useImport.setState({ ...EMPTY, failedName: file.name, message: code.code === 'storage' ? { code: 'broken' } : code })
  }
}
/** 恢复网络后按原文件重新读取预览 */
export async function retryFile(): Promise<void> {
  const { file } = useImport.getState()
  if (!file) return
  const next = file.blob instanceof File ? file.blob : new File([file.blob], file.name, { type: file.blob.type })
  await chooseFile(next)
}
/** 不要文件，改成粘贴正文 */
export function pasteText(): void {
  if (useImport.getState().pasting) return
  turn++
  closeDesk()
  useImport.setState({ ...EMPTY, pasting: true, explainLang: nativeLang() })
}
export function openImport(file?: File): void {
  useImport.setState({ open: true })
  if (file) void chooseFile(file)
}
export const closeImport = (): void => useImport.setState({ open: false })

/** 放上书架。成了就返回书的编号 */
export async function confirmImport({ lang, title, again }: { lang: string | null; title: string; again: boolean }): Promise<string | null> {
  const { step, file, text, cover, author, explainLang } = useImport.getState()
  const chosen = explainLang ?? nativeLang()
  if (step !== 'idle') return null
  const fail = (message: Message, cause?: unknown) => {
    if (message.code !== 'language' && message.code !== 'noText') failed(cause)
    useImport.setState({ step: 'idle', message })
    return null
  }
  if (file && !useImport.getState().preview) return null
  if (!file && !text.trim()) return fail({ code: 'noText' })
  if (!lang) return fail({ code: 'language' })
  if (!file) report({ area: 'import', code: 'import.start', level: 'info' })
  useImport.setState({ step: 'starting', message: null, existing: null })
  let mine = desk
  let handedOff = false
  try {
    const source = file?.blob ?? new Blob([text], { type: 'text/plain' })
    let { preview } = useImport.getState()
    let same = file?.id
    if (!same || !mine || !preview) {
      const short = await spaceShort(source)
      if (short > 0) return fail({ code: 'space', size: Math.ceil(short / 1e6) })
      const bytes = new Uint8Array(await source.arrayBuffer())
      same = await bookIdOf(bytes)
      mine = openDesk()
      preview = await mine.open(bytes)
    }
    const old = getData().records.books.get(same)
    // 书架上有、正文却在别的设备上的，照常导入：给这台设备补上正文
    if (old && old.removedAt === null && getData().content.has(same) && !again) {
      useImport.setState({ step: 'idle', existing: same })
      return null
    }
    const short = await spaceShort(source, preview)
    if (short > 0) return fail({ code: 'space', size: Math.ceil(short / 1e6) })
    // 移除过的同一本书放回原来的编号，收藏会自动接上。换了语言的，句子不一样，算另一本
    const id = old && (again || old.lang !== lang) ? freeId(same) : same
    const { seed, shape } = STOCK_LOOKS.pick(title)
    await importBook({ id, file: source, title, author: author.trim(), lang, explainLang: id === same && old ? old.explainLang : chosen, cover: cover ? { kind: 'image', image: cover.image } : { kind: 'title', image: '' }, look: { seed: cover ? seedFromPixels(cover.pixels) : seed, shape } }, mine)
    // 书已经交给后台，由它关掉
    handedOff = true
    desk = null
    turn++
    useImport.setState({ open: false, ...EMPTY })
    report({ area: 'import', code: 'import.done', level: 'info' })
    return id
  } catch (error) {
    return fail(problemOf(error), error)
  } finally {
    if (!handedOff && mine !== desk) mine?.close()
  }
}
