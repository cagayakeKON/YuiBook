import type { PDFPageProxy } from 'pdfjs-dist'
import { engine } from './engine.ts'
import type { PdfPicture } from './types.ts'

export interface PdfCover {
  type: 'image/jpeg'
  width: number
  height: number
  bytes: Uint8Array<ArrayBuffer>
}
const COVER_WIDTH = 900
/** 太慢的封面不等了，用书名画的封面代替 */
const PATIENCE = 8000

export const canDraw = (): boolean => typeof OffscreenCanvas !== 'undefined'

interface Shot {
  /** 从转正以后的这一页的左上角量起 */
  x: number
  y: number
  /** 一个点画成几个像素 */
  scale: number
  width: number
  height: number
  turned: number
  /** 连字一起画。正文里已经有的字不再画 */
  text: boolean
}
/** 画一页里的一块。画布用完马上还回去，同一时间只有一块 */
async function shoot(page: PDFPageProxy, { x, y, scale, width, height, turned, text }: Shot, quality: number, stop?: (cancel: () => void) => void): Promise<Uint8Array<ArrayBuffer>> {
  const { OPS } = await engine()
  const words = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])
  const canvas = new OffscreenCanvas(width, height)
  try {
    // 类型写的是页面里的画布，线程里用的这一种画起来一样
    const canvasContext = canvas.getContext('2d', { alpha: false }) as unknown as CanvasRenderingContext2D | null
    if (!canvasContext) throw new Error('pdf.canvas')
    const viewport = page.getViewport({ scale, rotation: (((page.rotate - turned * 90) % 360) + 360) % 360, offsetX: -x * scale, offsetY: -y * scale })
    // print：线程里没有 requestAnimationFrame，用打印的办法一口气画完
    const task = page.render({ canvas: null, canvasContext, viewport, intent: 'print', annotationMode: 0, background: 'white', ...(!text && { operationsFilter: (i, list) => !words.has(list.fnArray[i] as number) }) })
    stop?.(() => task.cancel())
    await task.promise
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    if (blob.type !== 'image/jpeg') throw new Error('pdf.canvas')
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    canvas.width = canvas.height = 1
  }
}

/** 裁出一张插图。内存不够画大的时候，画一半大小的再试一次。还是不行就返回 null，正文里留一个空位，整本书照样能导入 */
export async function drawPicture(page: PDFPageProxy, { x, y, w, width, height, labels }: PdfPicture, turned: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const at = (k: number) => shoot(page, { x, y, scale: (width / w) * k, width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), turned, text: labels }, 0.88)
  try {
    return await at(1)
  } catch {
    return at(0.5).catch(() => null)
  }
}

/** 把第一页画成封面，字也一起画。设备不支持、画不出来时返回 null，书照样能导入 */
export async function drawCover(page: PDFPageProxy, turned: number): Promise<PdfCover | null> {
  if (!canDraw()) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop = () => {}
  const draw = async (): Promise<PdfCover> => {
    const paper = page.getViewport({ scale: 1, rotation: (((page.rotate - turned * 90) % 360) + 360) % 360 })
    const scale = COVER_WIDTH / paper.width
    const [width, height] = [COVER_WIDTH, Math.min(Math.round(paper.height * scale), COVER_WIDTH * 2)]
    const bytes = await shoot(page, { x: 0, y: 0, scale, width, height, turned, text: true }, 0.86, (cancel) => {
      stop = cancel
    })
    return { type: 'image/jpeg', width, height, bytes }
  }
  try {
    return await Promise.race([
      draw(),
      new Promise<null>((done) => {
        timer = setTimeout(() => done(null), PATIENCE)
      }),
    ])
  } catch {
    // 封面是锦上添花。图片格式太少见时没有封面，不影响正文
    return null
  } finally {
    clearTimeout(timer)
    stop()
  }
}
