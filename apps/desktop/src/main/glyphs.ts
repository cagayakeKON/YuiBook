import { type NativeImage, nativeImage } from 'electron'

type Point = readonly [number, number]
/** 任务栏按钮的图形，画在 0 到 1 的方格里 */
const SHAPES: Record<'play' | 'pause' | 'previous' | 'next', Point[][]> = {
  play: [
    [
      [0.28, 0.16],
      [0.84, 0.5],
      [0.28, 0.84],
    ],
  ],
  pause: [
    [
      [0.24, 0.18],
      [0.42, 0.18],
      [0.42, 0.82],
      [0.24, 0.82],
    ],
    [
      [0.58, 0.18],
      [0.76, 0.18],
      [0.76, 0.82],
      [0.58, 0.82],
    ],
  ],
  previous: [
    [
      [0.2, 0.2],
      [0.32, 0.2],
      [0.32, 0.8],
      [0.2, 0.8],
    ],
    [
      [0.8, 0.2],
      [0.8, 0.8],
      [0.36, 0.5],
    ],
  ],
  next: [
    [
      [0.68, 0.2],
      [0.8, 0.2],
      [0.8, 0.8],
      [0.68, 0.8],
    ],
    [
      [0.2, 0.2],
      [0.64, 0.5],
      [0.2, 0.8],
    ],
  ],
}
const inside = (shape: Point[], x: number, y: number) => {
  let hit = false
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [[ax, ay], [bx, by]] = [shape[i] as Point, shape[j] as Point]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit
  }
  return hit
}
/** 不放图片文件，按现在的缩放画出来。颜色跟着任务栏的深浅 */
export function glyph(name: keyof typeof SHAPES, dark: boolean): NativeImage {
  const image = nativeImage.createEmpty()
  const ink = dark ? 255 : 32
  for (const scale of [1, 1.25, 1.5, 2, 3]) {
    const size = Math.round(16 * scale)
    const bytes = Buffer.alloc(size * size * 4)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let hits = 0
        for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) if (SHAPES[name].some((s) => inside(s, (x + (sx + 0.5) / 4) / size, (y + (sy + 0.5) / 4) / size))) hits++
        const alpha = hits / 16
        const at = (y * size + x) * 4
        // 位图里的颜色要先乘好透明度
        bytes.fill(Math.round(ink * alpha), at, at + 3)
        bytes[at + 3] = Math.round(255 * alpha)
      }
    image.addRepresentation({ scaleFactor: scale, width: size, height: size, buffer: nativeImage.createFromBitmap(bytes, { width: size, height: size }).toPNG() })
  }
  return image
}
