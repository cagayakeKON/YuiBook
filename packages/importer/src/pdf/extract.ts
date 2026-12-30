import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'
import { ImportProblem } from '../types.ts'
import { LIMITS, type Limits, openZip } from '../zip.ts'
import { drawCover, type PdfCover } from './cover.ts'
import { engine } from './engine.ts'
import { clean, flat, type RawItem, readPieces } from './pieces.ts'
import type { Bookmark, PdfPage, PdfSource } from './types.ts'

export interface PdfTools {
  /** 日语编码表的包。大多数文件用不到，用到时才来拿 */
  maps(): Promise<Uint8Array<ArrayBuffer>>
  /** 读完了几页，一共几页 */
  progress?(done: number, total: number): void
  limits?: Limits
}
/** 编码表没有拿到，多半是没有联网。文件没有问题，联网后重试就好 */
export class MapsMissing extends Error {
  constructor(cause: unknown) {
    super('pdf.maps', { cause })
    this.name = 'MapsMissing'
  }
}

/** 一本书再长也到不了这里。防止有意做坏的文件占满内存 */
const MOST = { pieces: 2_000_000, letters: 10_000_000, bookmarks: 3000 }
/** 读这么多页，把用过的字体放掉一次 */
const REST = 80

/** 看不出是书名的书名：软件自动填的、文件名 */
const JUNK = /^(?:untitled|無題|无标题|名称未設定|document\d*|文書\s*\d*|microsoft (?:word|powerpoint|excel)\b.*|(?:print|scan|img)[\s_-]?\d*|.*\.(?:docx?|pdf|indd|idml|txt|rtf|html?|jtd|odt|tex|dvi|pages|qxd))$/i
const NOBODY = /^(?:anonymous|unknown|author|(?:default )?user|owner|admin(?:istrator)?|不明|作者)$/i
const words = (value: unknown): string => (typeof value === 'string' ? clean(value, true).text : Array.isArray(value) ? value.map(words).filter(Boolean).join('、') : '')

async function metaOf(doc: PDFDocumentProxy): Promise<Pick<PdfSource, 'title' | 'authors' | 'language'>> {
  const { info, metadata } = await doc.getMetadata()
  const of = info as Record<string, unknown>
  const pick = (junk: RegExp, ...values: unknown[]) => values.map(words).find((v) => v && !junk.test(v)) ?? ''
  const title = pick(JUNK, metadata?.get('dc:title'), of.Title)
  const author = pick(NOBODY, of.Author, metadata?.get('dc:creator'))
  const language = words(of.Language)
  return { title: title.slice(0, 300), authors: author ? [author.slice(0, 200)] : [], language: language || null }
}

type Node = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number]
async function bookmarksOf(doc: PDFDocumentProxy, views: Map<number, (y: number) => number>): Promise<Bookmark[]> {
  const out: Bookmark[] = []
  let seen = 0
  const walk = async (nodes: Node[], depth: number): Promise<void> => {
    for (const { title, dest, items } of nodes) {
      if (++seen > MOST.bookmarks) return
      const to = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      const [ref, how, a, b] = Array.isArray(to) ? to : []
      // 目录里的一条可能指到已经删掉的页，跳过这一条
      const page = typeof ref === 'number' ? ref : ref ? await doc.getPageIndex(ref).catch(() => -1) : -1
      const top = how?.name === 'XYZ' ? b : how?.name === 'FitH' || how?.name === 'FitBH' ? a : null
      if (page >= 0 && page < doc.numPages) out.push({ title: clean(title, true).text.slice(0, 200), depth, page, y: typeof top === 'number' ? (views.get(page)?.(top) ?? null) : null })
      if (depth < 4) await walk(items, depth + 1)
    }
  }
  await walk((await doc.getOutline()) ?? [], 1)
  return out
}

async function textOf(page: PDFPageProxy, room: number): Promise<RawItem[]> {
  const reader = page.streamTextContent({ includeMarkedContent: false }).getReader()
  const items: RawItem[] = []
  const vertical = new Set<string>()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return items
    for (const [name, style] of Object.entries(value.styles as Record<string, { vertical?: boolean }>)) if (style.vertical) vertical.add(name)
    for (const { str, width, height, transform, fontName } of value.items as TextItem[]) if (str) items.push({ str, width, height, transform, vertical: vertical.has(fontName) })
    if (items.length > room) throw new ImportProblem('tooBig', 'pieces')
  }
}

const named = (error: unknown, name: string) => error instanceof Error && error.name === name

/** 一页一页取出文字和位置。读完就把文件放掉，只留下文字 */
export async function readPdf(bytes: Uint8Array<ArrayBuffer>, { maps, progress, limits = LIMITS }: PdfTools): Promise<{ source: PdfSource; cover: PdfCover | null }> {
  if (bytes.byteLength > limits.file) throw new ImportProblem('tooBig', 'file')
  const { getDocument, PermissionFlag } = await engine()
  let missing: unknown
  let zip: Promise<ReturnType<typeof openZip>> | undefined
  /** pdf.js 要附带的数据时来这里拿。除了编码表都不给，它就用自己的估计，不会联网 */
  class Data {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      if (kind !== 'cMapUrl') throw new Error('pdf.data')
      try {
        zip ??= maps().then((data) => openZip(data))
        const found = (await zip).read(filename.replace(/\.bcmap$/, ''))
        // 中文、韩语的表没有放进来，这些字会认不出，按乱码提醒
        if (found) return found
      } catch (error) {
        missing = error
      }
      throw new Error('pdf.data')
    }
  }
  const task = getDocument({
    data: bytes,
    // 不建字体、不用系统的字体、不联网、不运行文件里的脚本
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    disableWorkerRendering: true,
    enableXfa: false,
    stopAtErrors: false,
    maxImageSize: 50_000_000,
    verbosity: 0,
    BinaryDataFactory: Data,
    ...(typeof OffscreenCanvas === 'undefined' ? {} : { CanvasFactory: Canvases, FilterFactory: Filters }),
  })
  try {
    const doc = await task.promise.catch((error: unknown) => {
      if (named(error, 'PasswordException')) throw new ImportProblem('locked')
      if (error instanceof Error && /encryption/i.test(error.message)) throw new ImportProblem('drm')
      throw new ImportProblem('broken', 'pdf')
    })
    if (doc.numPages > limits.count) throw new ImportProblem('tooBig', 'pages')
    // 出版方写明不许复制文字的，不绕过去
    const allowed = await doc.getPermissions()
    if (allowed && !allowed.has(PermissionFlag.COPY)) throw new ImportProblem('drm', 'copy')

    const pages: PdfPage[] = []
    const views = new Map<number, (y: number) => number>()
    let pieces = 0
    let letters = 0
    for (let i = 0; i < doc.numPages; i++) {
      progress?.(i, doc.numPages)
      try {
        const page = await doc.getPage(i + 1)
        const view = page.getViewport({ scale: 1 })
        const read = readPieces(await textOf(page, MOST.pieces - pieces), view)
        page.cleanup()
        pages.push(read)
        pieces += read.pieces.length
        letters += read.letters
        const [, , , d = 0, , f = 0] = view.transform
        if (view.rotation === 0 && read.width === view.width) views.set(i, (y) => d * y + f)
      } catch (error) {
        if (error instanceof ImportProblem) throw error
        // 只有这一页坏了，别的页照常读，预览时告诉用户是哪一页
        pages.push({ width: 0, height: 0, pieces: [], tilted: [], unknown: 0, foreign: 0, letters: 0, failed: true })
      }
      if (missing) throw new MapsMissing(missing)
      if (letters > MOST.letters) throw new ImportProblem('tooBig', 'letters')
      if (i % REST === REST - 1) await doc.cleanup()
    }
    progress?.(doc.numPages, doc.numPages)
    if (pages.every((p) => p.failed)) throw new ImportProblem('broken', 'pages')
    const usable = pages.reduce((n, p) => n + p.pieces.reduce((sum, { text }) => sum + flat(text).length, 0), 0)
    // 扫描件上可能只有软件加的页码
    if (usable < 5 || usable < letters * 0.2 || (pages.length >= 3 && usable < pages.length * 10)) throw new ImportProblem('scan')

    // 书名和目录是另外的，坏了就当没有
    const meta = await metaOf(doc).catch(() => ({ title: '', authors: [], language: null }))
    const bookmarks = await bookmarksOf(doc, views).catch(() => [])
    const cover = pages[0]?.failed ? null : await drawCover(await doc.getPage(1))
    return { source: { pages, ...meta, bookmarks }, cover }
  } finally {
    await task.destroy()
  }
}

/** 画封面时用的画布。线程里没有 document，换成 OffscreenCanvas */
class Canvases {
  create(width: number, height: number) {
    const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height))
    return { canvas, context: canvas.getContext('2d') }
  }
  reset(target: { canvas: OffscreenCanvas }, width: number, height: number) {
    target.canvas.width = Math.max(1, width)
    target.canvas.height = Math.max(1, height)
  }
  destroy(target: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (target.canvas) target.canvas.width = target.canvas.height = 0
    target.canvas = null
    target.context = null
  }
  getNoAlphaContext(canvas: OffscreenCanvas) {
    return canvas.getContext('2d', { alpha: false })
  }
}
/** 特殊的滤镜要用页面里的 SVG。封面不用滤镜也看得清 */
class Filters {
  addFilter = () => 'none'
  addHCMFilter = () => 'none'
  addAlphaFilter = () => 'none'
  addLuminosityFilter = () => 'none'
  addKnockoutFilter = () => 'none'
  addHighlightHCMFilter = () => 'none'
  addSelectionHCMFilter = () => 'none'
  addSelectionFilter = () => 'none'
  createSelectionStyle = () => null
  destroy() {}
}
