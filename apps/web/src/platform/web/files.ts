import { attempt, background, fallback } from '../../errors.ts'

const storageOptional = { area: 'app', level: 'warning', code: 'app.capability', recovering: true } as const

export const copyText = async (text: string): Promise<boolean> => (await attempt(() => navigator.clipboard.writeText(text), { area: 'app', code: 'clipboard.failed', level: 'warning', visible: true })).ok
/** 让用户把一段文字存成文件 */
export function saveText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }))
  try {
    const link = Object.assign(document.createElement('a'), { href: url, download: name })
    link.click()
  } finally {
    // 马上收回地址，有的浏览器还没来得及存
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}
/** 请浏览器不要自己清理这个网站的数据。答不答应由它定 */
export const keepStorage = (): void => void background(() => navigator.storage?.persist?.(), storageOptional)
/** 还要存这么多字节，差多少。0 是够；问不出来时当作够 */
export async function shortOf(bytes: number): Promise<number> {
  const estimate = await fallback(() => navigator.storage?.estimate?.(), null, storageOptional)
  return estimate?.quota ? Math.max(0, bytes - (estimate.quota - (estimate.usage ?? 0))) : 0
}
/** 画到 max 以内的画布上 */
async function drawWithin(file: Blob, max: number): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file)
  try {
    const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * k)
    canvas.height = Math.round(bitmap.height * k)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    bitmap.close()
  }
}
/** 图片缩小到 max 以内再用 */
export const shrinkImage = async (file: Blob, max: number): Promise<string> => (await drawWithin(file, max)).toDataURL('image/jpeg', 0.85)
/** 同样是缩小，留着原来的格式，存成文件用。缩不了就用原来的 */
export async function fitImage(file: Blob, max: number): Promise<Blob> {
  return fallback(
    async () => {
      const canvas = await drawWithin(file, max)
      const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, file.type, 0.9))
      return small && small.size < file.size ? small : file
    },
    file,
    { area: 'reader', code: 'reader.image', level: 'warning' },
  )
}
/** 裁成封面的比例，并交出一份很小的，用来挑颜色 */
async function drawingOf(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function coverImage(file: Blob): Promise<{ image: string; pixels: Uint8ClampedArray }> {
  // SVG 画的封面，浏览器只肯用 <img> 打开。这样打开时里面的脚本不会运行
  const bitmap = file.type.startsWith('image/svg') ? await drawingOf(file) : await createImageBitmap(file)
  try {
    if (!bitmap.width || !bitmap.height) throw new Error('reader.image')
    const draw = (w: number, h: number) => {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const context = canvas.getContext('2d')
      const k = Math.max(w / bitmap.width, h / bitmap.height)
      context?.drawImage(bitmap, (w - bitmap.width * k) / 2, (h - bitmap.height * k) / 2, bitmap.width * k, bitmap.height * k)
      return { canvas, context }
    }
    const small = draw(20, 30).context?.getImageData(0, 0, 20, 30).data ?? new Uint8ClampedArray()
    const scale = Math.min(400 / bitmap.width, 600 / bitmap.height)
    return { image: draw(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale))).canvas.toDataURL('image/jpeg', 0.82), pixels: small }
  } finally {
    if ('close' in bitmap) bitmap.close()
  }
}
export const prefersReducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches
/** 主要用鼠标或触控板，不是手指 */
export const hasMouse = (): boolean => matchMedia('(hover: hover) and (pointer: fine)').matches
/** 有鼠标才拖得了文件 */
export const canDrop = (): boolean => matchMedia('(hover: hover)').matches
// 还没按过键时，不能把页面启动后的前 500ms 当成键盘输入。
let lastKey = Number.NEGATIVE_INFINITY
if (typeof addEventListener === 'function') addEventListener('keydown', () => (lastKey = performance.now()), true)
/** 打开输入框时要不要直接放上光标。平板和手机会弹出键盘，所以只在有鼠标，或者刚按过实体键盘时放 */
export const shouldFocus = (): boolean => matchMedia('(hover: hover)').matches || performance.now() - lastKey < 500
