import type { PDFPageProxy } from 'pdfjs-dist'
import { engine } from './engine.ts'
import { times } from './pieces.ts'

export interface PdfCover {
  type: 'image/jpeg'
  width: number
  height: number
  bytes: Uint8Array<ArrayBuffer>
}
const WIDTH = 900
/** 太慢的封面不等了，用书名画的封面代替 */
const PATIENCE = 8000

/** 第一页有没有一张占了大半页的图。只有字的书名页不如应用自己画的封面好看 */
async function pictured(page: PDFPageProxy): Promise<boolean> {
  const { OPS } = await engine()
  const { fnArray, argsArray } = await page.getOperatorList({ intent: 'print', annotationMode: 0 })
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view
  const images = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject])
  let at: number[] = [1, 0, 0, 1, 0, 0]
  const saved: number[][] = []
  return fnArray.some((fn, i) => {
    const args = argsArray[i]
    if (fn === OPS.save) saved.push(at)
    else if (fn === OPS.paintFormXObjectBegin) {
      saved.push(at)
      if (args?.[0]) at = times(at, args[0])
    } else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) at = saved.pop() ?? at
    else if (fn === OPS.transform && args) at = times(at, Array.from(args as ArrayLike<number>))
    else if (images.has(fn)) return Math.abs((at[0] ?? 0) * (at[3] ?? 0) - (at[1] ?? 0) * (at[2] ?? 0)) >= Math.abs((x1 - x0) * (y1 - y0)) * 0.4
    return false
  })
}

/** 把第一页画成封面。没有大图、设备不支持、画不出来时返回 null，书照样能导入 */
export async function drawCover(page: PDFPageProxy): Promise<PdfCover | null> {
  if (typeof OffscreenCanvas === 'undefined') return null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop = () => {}
  const draw = async (): Promise<PdfCover | null> => {
    if (!(await pictured(page))) return null
    const { width } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: WIDTH / width })
    const [w, h] = [Math.round(viewport.width), Math.min(Math.round(viewport.height), WIDTH * 2)]
    const canvas = new OffscreenCanvas(w, h)
    // 类型写的是页面里的画布，线程里用的这一种画起来一样
    const canvasContext = canvas.getContext('2d') as unknown as CanvasRenderingContext2D | null
    if (!canvasContext) return null
    // print：线程里没有 requestAnimationFrame，用打印的办法一口气画完
    const task = page.render({ canvas: null, canvasContext, viewport, intent: 'print', annotationMode: 0, background: 'white' })
    stop = () => task.cancel()
    await task.promise
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 })
    return blob.type === 'image/jpeg' ? { type: 'image/jpeg', width: w, height: h, bytes: new Uint8Array(await blob.arrayBuffer()) } : null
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
