import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'
import { ImportProblem } from '../types.ts'
import { LIMITS, type Limits, openZip } from '../zip.ts'
import { canDraw, drawCover, drawPicture, type PdfCover } from './draw.ts'
import { engine } from './engine.ts'
import { isScanned, printed, type Survey, settle, survey, wordsOf } from './pictures.ts'
import { clean, flat, type RawItem, readPieces } from './pieces.ts'
import type { Bookmark, PdfPage, PdfSource } from './types.ts'

export interface PdfTools {
  /** 日语编码表的包。大多数文件用不到，用到时才来拿 */
  maps(): Promise<Uint8Array<ArrayBuffer>>
  /** 少见的图片格式的解码器：JPEG 2000、JBIG2 和传真格式。同样是用到时才来拿 */
  decoders(): Promise<Uint8Array<ArrayBuffer>>
  /** 读完了几页，一共几页 */
  progress?(done: number, total: number): void
  limits?: Limits
}
/** 编码表或解码器没有拿到，多半是没有联网。文件没有问题，联网后重试就好 */
export class PartMissing extends Error {
  constructor(cause: unknown) {
    super('pdf.part', { cause })
    this.name = 'PartMissing'
  }
}

/** 一本书再长也到不了这里。防止有意做坏的文件占满内存 */
const MOST = { pieces: 800_000, letters: 10_000_000, bookmarks: 3000 }
/** 读这么多页，把用过的字体放掉一次 */
const REST = 80
/** 解开的一张图最多这么多像素，A4 的纸 600 dpi 还放得下。再大的跳过，免得 iPad 内存不够 */
const PIXELS = 36_000_000
/** 除了页码不到这么多字的页，一定要看看上面有没有图 */
const FEW = 20
/** 连着这么多页都是识别过的扫描件，后面的字页就不再一张一张解开看了 */
const SCANS = 8

/** 文件里有没有图片。写着图片的地方不会压缩起来，直接找字节，比每一页都看一遍快得多 */
function hasImages(bytes: Uint8Array): boolean {
  const word = [...'/Image'].map((c) => c.charCodeAt(0))
  for (let i = bytes.indexOf(0x2f); i >= 0; i = bytes.indexOf(0x2f, i + 1)) if (bytes[i + 1] === 0x49 && word.every((c, n) => bytes[i + n] === c) && !/[A-Za-z]/.test(String.fromCharCode(bytes[i + 6] ?? 0))) return true
  return false
}

/**
 * 有几个真正的字。页码不算。整页是图的那些页上，每一页都一样的一句话也不算，那是扫描软件或网站加的。
 * scans 是只有一整张图、没有字的页有几页。
 */
function reading(pages: readonly PdfPage[]): { words: number; scans: number } {
  const count = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  const rows = pages.map(printed)
  const full = pages.map((p) => !!p.pictures?.some((it) => it.whole))
  const seen = new Map<string, number>()
  const key = (text: string) => text.replace(/\d+/g, '#')
  rows.forEach((list, i) => {
    if (full[i]) for (const text of new Set(list.map(key))) seen.set(text, (seen.get(text) ?? 0) + 1)
  })
  const least = Math.max(3, full.filter(Boolean).length / 2)
  const words = rows.map((list, i) => list.reduce((n, text) => n + (full[i] && (seen.get(key(text)) ?? 0) >= least ? 0 : count(text)), 0))
  return { words: words.reduce((a, b) => a + b, 0), scans: words.filter((n, i) => !n && full[i]).length }
}

/** 单独写在外面：文件要一直开着等着画图，不能连带把读出来的位置也留住 */
const drawer =
  (doc: PDFDocumentProxy, turned: number[], check: () => void): NonNullable<PdfSource['draw']> =>
  async (picture, n) => {
    const page = await doc.getPage(n + 1)
    try {
      const bytes = await drawPicture(page, picture, turned[n] ?? 0)
      // 解码器没有拿到时，画出来的是空白
      check()
      return bytes
    } finally {
      page.cleanup()
    }
  }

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

/** 一页一页取出文字、位置和插图在哪里。没有插图的，读完就把文件放掉 */
export async function readPdf(bytes: Uint8Array<ArrayBuffer>, { maps, decoders, progress, limits = LIMITS }: PdfTools): Promise<{ source: PdfSource; cover: PdfCover | null }> {
  if (bytes.byteLength > limits.file) throw new ImportProblem('tooBig', 'file')
  const { getDocument, PermissionFlag } = await engine()
  const pictured = hasImages(bytes)
  /** 没有拿到的东西。编码表缺了字就读不出来，解码器缺了只是图画不出来 */
  const missing: { maps?: unknown; decoders?: unknown } = {}
  const zips: { maps?: Promise<ReturnType<typeof openZip>>; decoders?: Promise<ReturnType<typeof openZip>> } = {}
  /** pdf.js 要附带的数据时来这里拿。只给编码表和图片解码器，别的它用自己的估计，不会联网 */
  class Data {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      const from = kind === 'cMapUrl' ? 'maps' : kind === 'wasmUrl' && /^(?:openjpeg|jbig2)\.wasm$/.test(filename) ? 'decoders' : null
      if (!from) throw new Error('pdf.data')
      try {
        zips[from] ??= (from === 'maps' ? maps : decoders)().then((data) => openZip(data))
        const found = (await zips[from]).read(filename.replace(/\.bcmap$/, ''))
        // 中文、韩语的表没有放进来，这些字会认不出，按乱码提醒
        if (found) return found
      } catch (error) {
        missing[from] = error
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
    maxImageSize: PIXELS,
    // 写明上限，不然它会一次次试着开很大的画布来猜
    canvasMaxAreaInBytes: 2 ** 26,
    verbosity: 0,
    BinaryDataFactory: Data,
    ...(typeof OffscreenCanvas === 'undefined' ? {} : { CanvasFactory: Canvases, FilterFactory: Filters }),
  })
  let open = false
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
    const surveys: (Survey | null)[] = []
    const views = new Map<number, (y: number) => number>()
    let pieces = 0
    let letters = 0
    let scans = 0
    for (let i = 0; i < doc.numPages; i++) {
      progress?.(i, doc.numPages)
      let seen: Survey | null = null
      try {
        const page = await doc.getPage(i + 1)
        const view = page.getViewport({ scale: 1 })
        const read = readPieces(await textOf(page, MOST.pieces - pieces), view)
        const few = wordsOf(read) < FEW
        // 找不到图不影响文字
        if (few || (pictured && scans < SCANS)) seen = await survey(page, read).catch(() => null)
        if (seen && !few) scans = isScanned(seen, read) ? scans + 1 : 0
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
        seen = null
      }
      surveys.push(seen)
      if (missing.maps) throw new PartMissing(missing.maps)
      if (letters > MOST.letters) throw new ImportProblem('tooBig', 'letters')
      if (i % REST === REST - 1) await doc.cleanup()
    }
    progress?.(doc.numPages, doc.numPages)
    if (pages.every((p) => p.failed)) throw new ImportProblem('broken', 'pages')
    // 解码器没有拿到时，图没有坏，联网以后再画
    if (missing.decoders) for (const s of surveys) for (const it of s?.images ?? []) it.broken = false
    settle(pages, surveys)

    // 字少不要紧，一页一句也是书。没有字、几乎全认不出来，或者几乎全是扫描的图才不能导入
    const usable = pages.reduce((n, p) => n + p.pieces.reduce((sum, { text }) => sum + flat(text).length, 0), 0)
    const { words, scans: blankScans } = reading(pages)
    if (words < 2 || usable < letters * 0.2 || (blankScans >= 5 && words < blankScans * 40)) throw new ImportProblem('scan')

    // 书名和目录是另外的，坏了就当没有
    const meta = await metaOf(doc).catch(() => ({ title: '', authors: [], language: null }))
    const bookmarks = await bookmarksOf(doc, views).catch(() => [])
    const first = pages[0]
    // 只有字的书名页不如应用自己画的封面好看
    const front = first?.pictures?.some((p) => p.file && p.w * p.h >= first.width * first.height * 0.4)
    const cover = front ? await drawCover(await doc.getPage(1), first?.turned ?? 0) : null
    open = canDraw() && pages.some((p) => p.pictures?.some((it) => it.file))
    const check = () => {
      if (missing.decoders) throw new PartMissing(missing.decoders)
    }
    const draw = drawer(
      doc,
      pages.map((p) => p.turned ?? 0),
      check,
    )
    return { source: { pages, ...meta, bookmarks, ...(open && { draw }) }, cover }
  } finally {
    if (!open) await task.destroy()
  }
}

/** 画封面和插图时用的画布。线程里没有 document，换成 OffscreenCanvas */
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
/** 特殊的滤镜要用页面里的 SVG。不用滤镜也看得清 */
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
