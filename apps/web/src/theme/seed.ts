import { hctFromHex } from './hct.ts'
import type { Seed } from './roles.ts'

/** 从封面的像素里挑颜色：最突出的色相作主色，再找一个离它远的作亮色 */
export function seedFromPixels(data: ArrayLike<number>): Seed {
  const bins = new Map<number, { total: number; best: number; hex: string; hue: number }>()
  for (let i = 0; i + 2 < data.length; i += 4) {
    const hex = `#${[data[i], data[i + 1], data[i + 2]].map((v) => (v ?? 0).toString(16).padStart(2, '0')).join('')}`
    const { hue, chroma, tone } = hctFromHex(hex)
    if (chroma < 14 || tone < 15 || tone > 92) continue
    const key = Math.round(hue / 24) % 15
    const bin = bins.get(key) ?? { total: 0, best: 0, hex, hue }
    bin.total += chroma
    if (chroma > bin.best) Object.assign(bin, { best: chroma, hex, hue })
    bins.set(key, bin)
  }
  const list = [...bins.values()].sort((a, b) => b.total - a.total)
  const main = list[0]
  if (!main) return ['#5f6368', null, null]
  const other = list.find((o) => Math.abs(((o.hue - main.hue + 540) % 360) - 180) > 40)
  return [main.hex, other ? Math.round(other.hue) : null, null]
}
