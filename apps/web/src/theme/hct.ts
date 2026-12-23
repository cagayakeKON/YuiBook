/**
 * Material 3 的颜色：HCT 色彩空间（色相、彩度、明度）。从原型的 color.js 搬过来，算法没有改。
 * 给一个种子色，按色相和彩度生成一条色阶，再按角色取不同的明度。
 */
type Vec = [number, number, number]
type Matrix = [Vec, Vec, Vec]
const mul = (M: Matrix, v: Vec): Vec => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) as Vec
const map3 = (v: Vec, f: (x: number, i: 0 | 1 | 2) => number): Vec => [f(v[0], 0), f(v[1], 1), f(v[2], 2)]

const yOf = (t: number) => (t > 8 ? ((t + 16) / 116) ** 3 * 100 : (t / 903.2962962962963) * 100)
const toneOf = (y: number) => {
  const n = y / 100
  return 116 * (n > 216 / 24389 ? Math.cbrt(n) : ((24389 / 27) * n + 16) / 116) - 16
}
const CAM16: Matrix = [
  [0.401288, 0.650173, -0.051461],
  [-0.250268, 1.204414, 0.045854],
  [-0.002079, 0.048952, 0.953127],
]
const CAM16_INV: Matrix = [
  [1.86206786, -1.01125463, 0.14918677],
  [0.38752654, 0.62144744, -0.00897398],
  [-0.0158415, -0.03412294, 1.04996444],
]
const RGB_XYZ: Matrix = [
  [0.41233895, 0.35762064, 0.18051042],
  [0.2126, 0.7152, 0.0722],
  [0.01932141, 0.11916382, 0.95034478],
]
const XYZ_RGB: Matrix = [
  [3.2413774792388685, -1.5376652402851851, -0.49885366846268053],
  [-0.9691452513005321, 1.8758853451067872, 0.04156585616912061],
  [0.05562093689691305, -0.20395524564742123, 1.0571799111220335],
]

// 观看条件：标准的白点和环境亮度
const La = ((200 / Math.PI) * yOf(50)) / 100
const n = yOf(50) / 100
const c = 0.69
const whiteCone = mul(CAM16, [95.047, 100, 108.883])
const adaptDegree = 1 - (1 / 3.6) * Math.exp((-La - 42) / 92)
const D = map3(whiteCone, (x) => adaptDegree * (100 / x) + 1 - adaptDegree)
const k4 = (1 / (5 * La + 1)) ** 4
const Fl = k4 * La + 0.1 * (1 - k4) ** 2 * Math.cbrt(5 * La)
const z = 1.48 + Math.sqrt(n)
const Nbb = 0.725 / n ** 0.2
const adapt = (x: number) => {
  const f = ((Fl * Math.abs(x)) / 100) ** 0.42
  return (Math.sign(x) * 400 * f) / (f + 27.13)
}
const whiteAdapted = map3(whiteCone, (x, i) => adapt(x * D[i]))
const Aw = (2 * whiteAdapted[0] + whiteAdapted[1] + 0.05 * whiteAdapted[2]) * Nbb
const chromaScale = (1.64 - 0.29 ** n) ** 0.73

const linear = (v: number) => {
  const x = v / 255
  return 100 * (x <= 0.040449936 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
}
const encode = (v: number) => {
  const x = v / 100
  return Math.max(0, Math.min(255, Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055))))
}

export interface Hct {
  hue: number
  chroma: number
  tone: number
}

export function hctFromHex(hex: string): Hct {
  const rgb = [1, 3, 5].map((i) => linear(Number.parseInt(hex.slice(i, i + 2), 16))) as Vec
  const xyz = mul(RGB_XYZ, rgb)
  const [r, g, b] = map3(mul(CAM16, xyz), (x, i) => adapt(x * D[i]))
  const a = (11 * r - 12 * g + b) / 11
  const q = (r + g - 2 * b) / 9
  const hue = ((Math.atan2(q, a) * 180) / Math.PI + 360) % 360
  const J = 100 * (((2 * r + g + 0.05 * b) * Nbb) / Aw) ** (c * z)
  const e = 0.25 * (Math.cos(((hue < 20.14 ? hue + 360 : hue) * Math.PI) / 180 + 2) + 3.8)
  const t = ((50000 / 13) * e * Nbb * Math.hypot(a, q)) / ((20 * r + 20 * g + 21 * b) / 20 + 0.305)
  return { hue, chroma: t ** 0.9 * chromaScale * Math.sqrt(J / 100), tone: toneOf(xyz[1]) }
}

function xyzOf(J: number, chroma: number, hue: number): Vec {
  const t = chroma && J ? (chroma / Math.sqrt(J / 100) / chromaScale) ** (1 / 0.9) : 0
  const H = (hue * Math.PI) / 180
  const e = 0.25 * (Math.cos(H + 2) + 3.8)
  const p2 = (Aw * (J / 100) ** (1 / c / z)) / Nbb
  const s = Math.sin(H)
  const o = Math.cos(H)
  const y = (23 * (p2 + 0.305) * t) / ((23 * e * 50000 * Nbb) / 13 + 11 * t * o + 108 * t * s)
  const a = y * o
  const b = y * s
  const cone: Vec = [(460 * p2 + 451 * a + 288 * b) / 1403, (460 * p2 - 891 * a - 261 * b) / 1403, (460 * p2 - 220 * a - 6300 * b) / 1403]
  return mul(
    CAM16_INV,
    map3(cone, (x, i) => (((Math.sign(x) * 100) / Fl) * Math.max(0, (27.13 * Math.abs(x)) / (400 - Math.abs(x))) ** (1 / 0.42)) / D[i]),
  )
}

/** 色相、彩度、明度 → 颜色。超出屏幕能显示的范围就降低彩度，明度不变 */
export function hexFromHct(hue: number, chroma: number, tone: number): string {
  if (tone <= 0) return '#000000'
  if (tone >= 100) return '#ffffff'
  const Y = yOf(tone)
  const at = (q: number): Vec => {
    let lo = 0
    let hi = 100
    for (let i = 0; i < 22; i++) {
      const J = (lo + hi) / 2
      if (xyzOf(J, q, hue)[1] < Y) lo = J
      else hi = J
    }
    return mul(XYZ_RGB, xyzOf(hi, q, hue))
  }
  const shown = (v: Vec) => v.every((x) => x > -0.02 && x < 100.02)
  let v = at(chroma)
  if (!shown(v)) {
    let lo = 0
    let hi = chroma
    for (let i = 0; i < 12; i++) {
      const q = (lo + hi) / 2
      if (shown(at(q))) lo = q
      else hi = q
    }
    v = at(lo)
  }
  return `#${v.map((x) => encode(x).toString(16).padStart(2, '0')).join('')}`
}
