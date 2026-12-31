import type { PDFPageProxy } from 'pdfjs-dist'
import { engine } from './engine.ts'
import { bodySize } from './layout.ts'
import { pageNumber } from './margins.ts'
import { flat, times, uprightOf } from './pieces.ts'
import type { PdfPage, PdfPicture, Piece } from './types.ts'

/**
 * 找出每一页的插图：只看画图的指令知道图在哪里、多大，不用真的画。
 * 哪些是反复出现的装饰，要看完全书才知道，所以先逐页记下来（survey），最后一起定（settle）。
 */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
interface Found extends Box {
  /** 同一张图在别的页再用时是一样的。认不出来就是空的 */
  id: string
  /** 原图多少像素，一个点里有几个像素 */
  pixels: string
  area: number
  density: number
  /** 解不开的图 */
  broken: boolean
  /** 画这张图以前已经写了几个字。图盖在字上面，字就看不见 */
  covered: number
}
export interface Survey {
  images: Found[]
  /** 看得见的字、特意写成看不见的字各有几个。扫描件识别出来的文字就是看不见的 */
  shown: number
  hidden: number
  /** 用线条画的东西有多复杂，画在哪里 */
  ink: number
  drawn: Box | null
}

/** 一页里再多的图也只看这么多张。有的软件把一张图切成几百条 */
const MOST = 1000
/** 原图不到这么多像素的是底色、渐变，不是插图 */
const TINY = 32 * 32
/** 阅读器里最长的边只要这么多像素，再大也看不出差别 */
const LONGEST = 2400
/** 线条画的图没有像素，按一个点三个像素画 */
const SHARP = 3
/** 只用线条画的一页，至少这么复杂才算插图。外框和横线远远不到 */
const INK = 400

const boundsOf = (m: readonly number[], x0: number, y0: number, x1: number, y1: number): Box => {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m
  const xs = [a * x0 + c * y0, a * x1 + c * y0, a * x0 + c * y1, a * x1 + c * y1]
  const ys = [b * x0 + d * y0, b * x1 + d * y0, b * x0 + d * y1, b * x1 + d * y1]
  const [x, y] = [Math.min(...xs) + e, Math.min(...ys) + f]
  return { x, y, w: Math.max(...xs) + e - x, h: Math.max(...ys) + f - y }
}
const cross = (a: Box, b: Box): Box => {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)]
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }
}
const union = (a: Box, b: Box): Box => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)]
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

/** 照着画图的指令走一遍，跟着位置和裁剪走，不真的画 */
export async function survey(page: PDFPageProxy, read: PdfPage): Promise<Survey> {
  const { OPS } = await engine()
  const { fnArray, argsArray } = await page.getOperatorList({ intent: 'print', annotationMode: 0 })
  const view = page.getViewport({ scale: 1 })
  const paper: Box = { x: 0, y: 0, w: read.width, h: read.height }
  const upright = uprightOf(read.turned ?? 0, view.width, view.height)
  let now = { at: upright ? times(upright, view.transform) : [...view.transform], clip: paper, mode: 0 }
  const saved: (typeof now)[] = []
  /** 蒙版里画的东西看不见 */
  const groups: boolean[] = []
  let clipping = false
  const out: Survey = { images: [], shown: 0, hidden: 0, ink: 0, drawn: null }
  const waiting: Promise<void>[] = []
  const add = (id: string | null, width: number, height: number) => {
    if (out.images.length >= MOST) return
    const [a = 1, b = 0, c = 0, d = 1] = now.at
    const box = cross(boundsOf(now.at, 0, 0, 1, 1), now.clip)
    if (box.w < 1 || box.h < 1) return
    const found: Found = { ...box, id: '', pixels: `${width}x${height}`, area: width * height, density: Math.max(width / (Math.hypot(a, b) || 1), height / (Math.hypot(c, d) || 1)), broken: false, covered: out.shown + out.hidden }
    out.images.push(found)
    if (!id) return
    // 在好几页上用过的图放在共用的地方
    const store = id.startsWith('g_') ? page.commonObjs : page.objs
    waiting.push(
      new Promise((done) => {
        store.get(id, (data: { ref?: string } | null) => {
          found.broken = !data
          found.id = data?.ref ?? (id.startsWith('g_') ? id : '')
          done()
        })
      }),
    )
  }
  fnArray.forEach((fn, i) => {
    const args = argsArray[i] ?? []
    if (fn === OPS.save) saved.push({ ...now })
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) now = saved.pop() ?? now
    else if (fn === OPS.transform) now.at = times(now.at, Array.from(args as ArrayLike<number>))
    else if (fn === OPS.paintFormXObjectBegin) {
      saved.push({ ...now })
      const [matrix, box] = args as [ArrayLike<number> | null, number[] | null]
      if (matrix) now.at = times(now.at, Array.from(matrix))
      if (box) now.clip = cross(now.clip, boundsOf(now.at, box[0] ?? 0, box[1] ?? 0, box[2] ?? 0, box[3] ?? 0))
    } else if (fn === OPS.beginGroup) groups.push(!!args[0]?.smask)
    else if (fn === OPS.endGroup) groups.pop()
    else if (fn === OPS.clip || fn === OPS.eoClip) clipping = true
    else if (fn === OPS.constructPath) {
      const [paint, data, bounds] = args as [number, [ArrayLike<number> | null], ArrayLike<number> | null]
      if (!bounds) return
      const box = boundsOf(now.at, bounds[0] ?? 0, bounds[1] ?? 0, bounds[2] ?? 0, bounds[3] ?? 0)
      const size = data?.[0]?.length ?? 0
      if (paint !== OPS.endPath && !groups.includes(true)) {
        const seen = cross(box, now.clip)
        // 一个长方形是底色或框线，不撑大图的范围
        if (size > 16 && seen.w > 0 && seen.h > 0) {
          out.ink += size
          out.drawn = out.drawn ? union(out.drawn, seen) : seen
        }
      }
      if (clipping) now.clip = cross(now.clip, box)
      clipping = false
    } else if (fn === OPS.setTextRenderingMode) now.mode = args[0]
    else if (fn === OPS.showText) out[now.mode === 3 ? 'hidden' : 'shown'] += args[0]?.length ?? 0
    else if (groups.includes(true)) return
    else if (fn === OPS.paintImageXObject) add(args[0], args[1], args[2])
    else if (fn === OPS.paintImageMaskXObject) add(typeof args[0]?.data === 'string' ? args[0].data : null, args[0]?.width ?? 0, args[0]?.height ?? 0)
    else if (fn === OPS.paintInlineImageXObject) add(null, args[0]?.width ?? 0, args[0]?.height ?? 0)
  })
  await Promise.all(waiting)
  return out
}

const areaOf = (b: Box) => b.w * b.h
const touches = (a: Box, b: Box, slack: number) => a.x <= b.x + b.w + slack && b.x <= a.x + a.w + slack && a.y <= b.y + b.h + slack && b.y <= a.y + a.h + slack
const centered = (p: Piece, b: Box) => p.x + p.w / 2 > b.x && p.x + p.w / 2 < b.x + b.w && p.y + p.h / 2 > b.y && p.y + p.h / 2 < b.y + b.h
const lettersOf = (list: readonly Piece[]) => list.reduce((n, p) => n + flat(p.text).length, 0)

/** 一张图切成几条、几块的，拼回一张。挨着的、叠着的算同一张 */
function joined(images: Found[]): Found[] {
  const out: Found[] = []
  for (const next of [...images].sort((a, b) => a.y - b.y || a.x - b.x)) {
    let now = next
    // 接上以后变大了，可能又碰到别的
    for (let i = out.length - 1; i >= 0; i--) {
      const o = out[i]
      if (!o || !touches(o, now, 1.5)) continue
      now = { ...now, ...union(o, now), density: Math.max(o.density, now.density), broken: o.broken && now.broken, covered: Math.max(o.covered, now.covered) }
      out.splice(i, 1)
      i = out.length
    }
    out.push(now)
  }
  return out
}

/** 在好几页上反复出现的图：章头的花边、每页的底图、出版社的标志 */
function repeats(surveys: readonly (Survey | null)[], pages: readonly PdfPage[]): (it: Found, page: PdfPage) => boolean {
  const seen = new Map<string, Set<number>>()
  const keysOf = (it: Found, page: PdfPage): string[] => {
    const spot = [it.x, it.y, it.w, it.h].map((n) => Math.round(n / 2)).join()
    // 同一张图换个地方也认得。没有编号的，只有小图才按位置认：整页插图的位置本来就都一样
    return [it.id, areaOf(it) < page.width * page.height * 0.1 ? `${spot}/${it.pixels}` : ''].filter(Boolean)
  }
  surveys.forEach((s, i) => {
    const page = pages[i]
    for (const it of page && s ? s.images : [])
      for (const key of keysOf(it, page as PdfPage)) {
        const on = seen.get(key)
        if (on) on.add(i)
        else seen.set(key, new Set([i]))
      }
  })
  return (it, page) => keysOf(it, page).some((key) => (seen.get(key)?.size ?? 0) >= 3)
}

/** 一页里印着字的每一行。只有页码的不算 */
export function printed(page: PdfPage): string[] {
  const rows = new Map<number, string>()
  for (const p of page.pieces) {
    const key = p.flow === 'down' ? -Math.round(p.x) - 1 : Math.round(p.y / 2)
    rows.set(key, `${rows.get(key) ?? ''}${p.text}`)
  }
  return [...rows.values()].filter((text) => !pageNumber(text)).map(flat)
}
export const wordsOf = (page: PdfPage): number => printed(page).reduce((n, text) => n + text.length, 0)

/** 这一页是一张扫描的图，字是识别以后垫在图下面，或者写成看不见的 */
export function isScanned(s: Survey, page: PdfPage): boolean {
  const letters = s.shown + s.hidden
  return letters > 0 && joined(s.images).some((it) => areaOf(it) >= page.width * page.height * 0.6 && Math.max(s.hidden, it.covered) >= letters * 0.5)
}

/** 看完全书以后，定下每一页有哪些插图。印在图里的小字跟着图走，从正文里拿掉 */
export function settle(pages: PdfPage[], surveys: readonly (Survey | null)[]): void {
  const body = bodySize(
    (function* () {
      for (const p of pages) yield* p.pieces
    })(),
  )
  const again = repeats(surveys, pages)
  const vectors = new Map<string, number>()
  const vectorKey = (s: Survey) => `${s.ink}/${Math.round((s.drawn?.w ?? 0) / 2)}/${Math.round((s.drawn?.h ?? 0) / 2)}`
  for (const s of surveys) if (s?.drawn) vectors.set(vectorKey(s), (vectors.get(vectorKey(s)) ?? 0) + 1)
  pages.forEach((page, n) => {
    const s = surveys[n]
    if (!s) return
    const paper = page.width * page.height
    const words = wordsOf(page)
    const scanned = isScanned(s, page)
    let list: (Box & { density: number; broken: boolean })[] = joined(s.images.filter((it) => it.area >= TINY && !again(it, page)))
    // 整页都是线条画的，没有字，也没有图片
    if (!list.length && !words && s.drawn && s.ink >= INK && (vectors.get(vectorKey(s)) ?? 0) < 3) list = [{ ...cross({ x: s.drawn.x - 2, y: s.drawn.y - 2, w: s.drawn.w + 4, h: s.drawn.h + 4 }, { x: 0, y: 0, w: page.width, h: page.height }), density: SHARP, broken: false }]
    const pictures: PdfPicture[] = []
    for (const it of list.sort((a, b) => a.y - b.y || a.x - b.x)) {
      // 夹在一行字里的小图、横线和花边不算
      if (Math.min(it.w, it.h) < body * 2.5) continue
      const large = areaOf(it) >= paper * 0.6
      const inside = page.pieces.filter((p) => centered(p, it))
      const letters = lettersOf(inside)
      // 扫描的一页字，图和正文是同一样东西。只有一两句的可能是插图上的字，图和字都留
      if (scanned && large && words > 40) continue
      const whole = large || (words === 0 && Math.max(it.w / page.width, it.h / page.height) >= 0.5)
      // 地图上的地名、图表里的数字。大字是标题，成段的是正文，都留在正文里
      // 成片的字压在图上，图是这几段字的底色
      if (inside.reduce((n, p) => n + p.w * p.h, 0) > areaOf(it) * 0.2 && inside.some((p) => p.size >= body * 0.95)) continue
      const labels = !large && !it.broken && letters > 0 && inside.every((p) => p.size < body * 1.15) && (letters <= 40 || inside.every((p) => p.size < body * 0.95))
      if (labels) {
        const gone = new Set(inside)
        page.pieces = page.pieces.filter((p) => !gone.has(p))
        page.letters -= letters
      }
      const scale = Math.min(LONGEST / Math.max(it.w, it.h), Math.max(it.density, labels ? SHARP : 1))
      const file = `p${String(n + 1).padStart(4, '0')}-${pictures.length + 1}.jpg`
      pictures.push({ x: it.x, y: it.y, w: it.w, h: it.h, file: it.broken ? '' : file, width: Math.max(1, Math.round(it.w * scale)), height: Math.max(1, Math.round(it.h * scale)), whole, labels })
    }
    if (pictures.length) page.pictures = pictures
  })
}
