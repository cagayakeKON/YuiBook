import type { ShapeName } from '@yuibook/shared'

/** 形状只表示“哪本书”。用极坐标画出一圈，存成网页变量当遮罩用 */
const RADIUS: Record<Exclude<ShapeName, 'arch'>, (a: number) => number> = {
  sunny: (a) => 47 + 2 * Math.cos(10 * a),
  round: () => 49,
  gem: (a) => 46.4 + 3.2 * Math.cos(6 * a),
  star: (a) => 42.6 + 6.6 * Math.cos(4 * a),
  clover: (a) => 35.5 + 13.6 * Math.abs(Math.sin(2 * a)) ** 0.62,
  flower: (a) => 42 + 7.4 * Math.abs(Math.cos(4 * a)) ** 0.75,
  penta: (a) => 45.6 + 3.6 * Math.cos(5 * a),
  squircle: (a) => 44.4 - 4.8 * Math.cos(4 * a),
  pebble: (a) => 42.5 + 6.2 * Math.cos(3 * a),
}
const ARCH = 'M3 90V49a47 47 0 0 1 94 0v41a8 8 0 0 1-8 8H11a8 8 0 0 1-8-8z'

function outline(radius: (a: number) => number): string {
  const points = Array.from({ length: 240 }, (_, i) => {
    const a = (i / 120) * Math.PI
    const r = radius(a)
    return `${(50 + r * Math.sin(a)).toFixed(1)} ${(50 - r * Math.cos(a)).toFixed(1)}`
  })
  return `M${points.join('L')}z`
}
const maskUrl = (d: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`)}")`

export const shapeVars: Record<string, string> = Object.fromEntries([...Object.entries(RADIUS).map(([name, f]) => [`--shape-${name}`, maskUrl(outline(f))]), ['--shape-arch', maskUrl(ARCH)]])
export const shapeVar = (name: ShapeName): string => `var(--shape-${name})`
