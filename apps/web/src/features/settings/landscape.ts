type Point = [number, number]
function blend(a: string, b: string, ratio: number) {
  const component = (value: string, offset: number) => Number.parseInt(value.slice(offset, offset + 2), 16)
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(component(a, i) * (1 - ratio) + component(b, i) * ratio)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

/** 设置里的湖畔书景。固定随机序列，切换主题时只换配色，不改变山形、云和水纹。 */
export function drawLandscape(canvas: HTMLCanvasElement, primary: string, night: boolean) {
  const rect = canvas.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const h = 200,
    w = (rect.width / rect.height) * h,
    d = (Math.min(2, Math.max(1.4, devicePixelRatio)) * rect.height) / h
  canvas.width = Math.round(w * d)
  canvas.height = Math.round(h * d)
  const context = canvas.getContext('2d')
  if (!context) return
  const ctx = context
  ctx.scale(d, d)
  let seed = 289413
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const constrained = w < 620,
    small = w < 475
  const sun = w * (small ? 0.785 : 0.706),
    sy = night ? 64 : 83,
    horizon = 140
  const ink = blend(primary, '#0a102e', night ? 0.78 : 0.65)
  const air = blend(primary, night ? '#293256' : '#eeebff', night ? 0.6 : 0.82)
  const paper = blend(night ? '#131423' : '#ffffff', primary, night ? 0.23 : 0.09)
  const mixSky = (a: string, b: string) => (night ? b : a)
  const fade = (x1: number, y1: number, x2: number, y2: number, ...stops: [number, string][]) => {
    const g = ctx.createLinearGradient(x1, y1, x2, y2)
    for (const [pos, color] of stops) g.addColorStop(pos, color)
    return g
  }
  function oval(x: number, y: number, rx: number, ry: number, c: string | CanvasGradient) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  function line(x1: number, y1: number, x2: number, y2: number, c: string, l: number) {
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.lineWidth = l
    ctx.strokeStyle = c
    ctx.stroke()
  }
  function poly(points: Point[], c: string) {
    ctx.fillStyle = c
    ctx.beginPath()
    if (!points[0]) return
    ctx.moveTo(...points[0])
    for (const p of points.slice(1)) ctx.lineTo(...p)
    ctx.closePath()
    ctx.fill()
  }
  function glow(x: number, y: number, r: number, c: string) {
    const g = ctx.createRadialGradient(x, y, 1, x, y, r)
    g.addColorStop(0, c)
    g.addColorStop(1, c.slice(0, 7) + '00')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  // 天空和日月
  ctx.fillStyle = fade(0, 0, 0, horizon, [0, night ? ink : blend(primary, '#d6deff', 0.61)], [0.4, air], [0.76, mixSky('#ffe4d5', '#775f90')], [1, mixSky('#ffdfb4', '#c99999')])
  ctx.fillRect(0, 0, w, h)
  glow(sun, sy, 180, mixSky('#ffe3c4ee', '#8c98db66'))
  if (night) {
    for (let i = 0; i < 120; i++) oval(w * rand(), rand() * 99, 0.2 + rand() * 0.75, 0.25 + rand() * 0.6, '#ffffffe0')
  }
  const r = small ? 18 : constrained ? 22 : 27
  glow(sun, sy, r * 2.4, mixSky('#ffd29fdd', '#eff6ff42'))
  oval(sun, sy, r, r, fade(0, sy - r, 0, sy + r, [0, mixSky('#fc765e', '#fffef4')], [1, mixSky('#ffbc75', '#fff2b6')]))
  for (let i = 0; i < 44; i++) {
    const x = w * (0.2 + 0.83 * rand()),
      y = 16 + rand() * 85
    const spread = 10 + rand() * 55
    if (Math.abs(x - sun) < r && Math.abs(y - sy) < 0.66 * r) continue
    ctx.globalAlpha = (night ? 0.06 : 0.22) * (0.4 + rand())
    oval(x, y, spread, rand() * 1.4 + 0.22, '#fff9ec')
    oval(x + spread * 0.55, y - 2, spread * 0.42, rand() * 0.64 + 0.15, '#ffffff')
  }
  ctx.globalAlpha = 1
  // 沿着控制点绘制山脊，基线以下不填色，以免覆盖湖面。
  function ridge(coords: Point[], c: string, rough: number, base: number, trees = 0) {
    const heights: Point[] = []
    let step = 1,
      n = rand() * 10
    for (let x = 0; x <= Math.ceil(w); x++) {
      const p = x / w
      if (p > (coords[step] as Point)[0] && step < coords.length - 1) step++
      const [a, ya] = coords[step - 1] as Point,
        [b, yb] = coords[step] as Point
      const u = Math.min(1, (p - a) / (b - a))
      const y = ya + (yb - ya) * (u * 0.55 + 0.45 * u * u * (3 - 2 * u))
      n = n * 0.82 + (rand() - 0.5) * rough
      heights.push([x, Math.min(base, y + n + (Math.sin(x * 0.2) + Math.sin(x * 0.061) + Math.sin(x * 0.57) * 0.42) * rough * 0.65)])
    }
    poly([...heights, [w, base], [0, base]], c)
    if (trees) {
      for (const [x, y] of heights) {
        if (y < base - 1 && rand() < 0.78) {
          const a = trees * (0.23 + rand())
          poly(
            [
              [x - a * 0.22, y + 2],
              [x, y - a],
              [x + a * 0.22, y + 2],
            ],
            c,
          )
        }
      }
    }
  }
  const far = blend(primary, night ? '#9a84aa' : '#ede5eb', night ? 0.69 : 0.71)
  const mid = blend(primary, night ? '#4f4c74' : '#c4cceb', night ? 0.66 : 0.63)
  const close = blend(primary, night ? '#1e2341' : '#8493c8', night ? 0.8 : 0.45)
  ridge(
    [
      [0, 99],
      [0.31, 116],
      [0.41, 93],
      [0.45, 99],
      [0.535, 72],
      [0.558, 75],
      [0.59, 86],
      [0.695, 115],
      [0.75, 100],
      [0.795, 94],
      [0.845, 68],
      [0.88, 82],
      [0.97, 47],
      [1, 51],
    ],
    far,
    1.4,
    143,
  )
  ridge(
    [
      [0, 77],
      [0.28, 92],
      [0.38, 85],
      [0.52, 117],
      [0.61, 99],
      [0.684, 124],
      [0.71, 121],
      [0.755, 109],
      [0.79, 113],
      [0.92, 82],
      [1, 63],
    ],
    mid,
    1.2,
    143,
    1.6,
  )
  ctx.fillStyle = fade(0, 107, 0, 143, [0, '#ffead400'], [1, night ? '#c1a4e42e' : '#ffe8d6b5'])
  ctx.fillRect(0, 107, w, 36)
  ridge(
    [
      [0, 52],
      [0.3, 92],
      [0.385, 98],
      [0.466, 130],
      [0.511, 112],
      [0.535, 113],
      [0.636, 132],
      [0.69, 141],
      [0.797, 125],
      [0.883, 93],
      [0.933, 106],
      [1, 76],
    ],
    close,
    0.94,
    143,
    2,
  )
  ctx.fillStyle = fade(0, 116, 0, 143, [0, '#ffdcc900'], [1, night ? '#cea7ce40' : '#ffd8b480'])
  ctx.fillRect(0, 116, w, 27)
  ctx.fillStyle = fade(0, 140, 0, 201, [0, mixSky('#fcdec7', '#ae8fba')], [0.48, blend(air, mid, 0.35)], [1, mid])
  ctx.fillRect(0, 140, w, 63)
  // 湖面反光
  const bright = mixSky('#fff5dd', '#fff8ec'),
    light = mixSky('#ffc18f', '#eee7f2')
  ctx.globalAlpha = 0.54
  for (let i = 0; i < 330; i++) {
    const x = rand() * w,
      y = rand() * 62
    line(x, 140 + y, x + rand() * (16 + y * 0.5), 140 + y, rand() < 0.46 ? mid : bright, rand() * 0.85)
  }
  ctx.globalAlpha = 1
  for (let i = 0; i < 140; i++) {
    const y = rand() * 64,
      x = sun + (rand() + rand() - 1) * (15 + y * 0.58)
    ctx.globalAlpha = 0.8 - y / 90
    line(x - rand() * 15, 140 + y, x + rand() * 13, 140 + y, rand() < 0.56 ? bright : light, rand() * 1.85)
  }
  ctx.globalAlpha = 1
  const deep = blend(primary, ink, 0.49)
  ridge(
    [
      [0, 85],
      [0.32, 98],
      [0.4, 112],
      [0.458, 116],
      [0.488, 125],
      [0.545, 132],
      [0.578, 144],
      [0.63, 150],
      [0.71, 173],
      [1, 175],
    ],
    deep,
    1.2,
    148,
    4.4,
  )
  ridge(
    [
      [0, 181],
      [0.703, 170],
      [0.778, 159],
      [0.8, 145],
      [0.837, 137],
      [0.868, 123],
      [0.926, 107],
      [0.97, 96],
      [1, 84],
    ],
    deep,
    1.2,
    153,
    4.2,
  )
  // 前景松林、塔和小船
  const pine = (x: number, y: number, s: number, c: string) => {
    line(x, y, x + s * 0.025, y - s, c, s * 0.048)
    for (let j = 1; j <= 9; j++) {
      const p = j / 10,
        off = x + s * 0.025 * (1 - p)
      const base = y - s * (1 - p * 0.89)
      for (const side of [-1, 1]) {
        const size = s * (0.06 + 0.15 * p) * (0.64 + rand() * 0.52) * side
        poly(
          [
            [off, base - s * 0.16],
            [off + size * 0.5, base - s * 0.04],
            [off + size, base],
            [off + size * 0.4, base + s * 0.01],
            [x, base + s * 0.05],
          ],
          c,
        )
        for (let i = 0; i < 7; i++) oval(off + rand() * size, base + rand() * s * 0.036, s * 0.044, s * 0.02, c)
      }
    }
  }
  const structure = (x: number, y: number, f: number) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(f, f)
    const roof = blend(primary, ink, 0.72)
    ctx.fillStyle = ink
    ctx.fillRect(-11, -10, 22, 13)
    for (let k = 0; k < 3; k++) {
      const z = -9 - k * 12,
        b = 19 - k * 2
      ctx.fillStyle = ink
      ctx.fillRect(-b * 0.48, z - 13, b * 0.96, 14)
      for (let j = -2; j <= 2; j++) {
        ctx.fillStyle = night ? '#ffc97a' : '#e9b699'
        ctx.fillRect(j * 3 - 1, z - 5, 1.5, 3)
      }
      ctx.beginPath()
      ctx.moveTo(-b, z - 5)
      ctx.quadraticCurveTo(-b * 0.7, z - 3, 0, z - 16)
      ctx.quadraticCurveTo(b * 0.7, z - 3, b, z - 5)
      ctx.lineTo(b - 4, z - 1)
      ctx.lineTo(-b + 4, z - 1)
      ctx.closePath()
      ctx.fillStyle = roof
      ctx.fill()
      line(-b + 2, z - 3, b - 2, z - 3, deep, 1.2)
    }
    line(0, -48, 0, -65, ink, 1.25)
    for (let i = 0; i < 6; i++) oval(0, -49 - i * 2, 2.8 - i * 0.33, 0.7, ink)
    ctx.restore()
  }
  const px = small ? 0.937 : 0.9
  structure(w * px, small ? 137 : 126, small ? 0.55 : constrained ? 0.77 : 0.94)
  const bank = blend(ink, '#101329', 0.25)
  ridge(
    [
      [0, 227],
      [0.68, 196],
      [0.78, 178],
      [0.83, 164],
      [0.862, 156],
      [0.887, 128],
      [0.922, 124],
      [0.975, 107],
      [1, 95],
    ],
    bank,
    1.8,
    207,
    4.5,
  )
  for (let i = 0; i < 36; i++) {
    const x = 0.815 + rand() * 0.19,
      y = x < 0.89 ? 165 - (x - 0.815) * 415 : 130 - (x - 0.89) * 212
    const ht = (0.5 + rand()) * (x > 0.938 ? 40 : x > 0.867 ? 14 : 18)
    pine(x * w, y + 6, ht, bank)
  }
  if (!small) {
    ridge(
      [
        [0, 147],
        [0.42, 158],
        [0.457, 149],
        [0.508, 164],
        [0.55, 172],
        [0.566, 187],
        [0.641, 203],
        [1, 235],
      ],
      ink,
      1.55,
      215,
      5,
    )
    for (let i = 0; i < 20; i++) {
      const x = 0.41 + rand() * 0.14
      pine(w * x, 141 + (x - 0.41) * 260, rand() * 33 + 8, ink)
    }
  }
  if (!small) {
    const boatX = w * 0.653
    ctx.save()
    ctx.translate(boatX, 169)
    ctx.scale(0.78, 0.78)
    poly(
      [
        [-17, -3],
        [-11, -1],
        [9, -1],
        [18, -3],
        [12, 1],
        [-13, 1],
      ],
      ink,
    )
    oval(2, -5, 1.5, 1.7, ink)
    oval(2, -7, 1.3, 1.1, ink)
    line(-5, -6, 7, 1, ink, 1)
    line(-12, 3, 11, 3, mid, 0.65)
    ctx.restore()
  }
  for (const [fx, fy, scale] of [
    [0.596, 49, 1],
    [0.62, 41, 0.68],
    [0.566, 35, 0.64],
    [0.643, 51, 0.47],
  ] as const) {
    const x = w * (fx + (small ? 0.026 : 0)),
      f = scale * (constrained ? 0.8 : 1)
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.2 * f
    ctx.beginPath()
    ctx.moveTo(x - 7 * f, fy - 3 * f)
    ctx.quadraticCurveTo(x - 1 * f, fy - 2 * f, x, fy + 1.5 * f)
    ctx.quadraticCurveTo(x + 3 * f, fy - 4 * f, x + 7 * f, fy - 4 * f)
    ctx.stroke()
  }
  const end = small ? 0.765 : constrained ? 0.64 : 0.575
  ctx.fillStyle = fade(0, 0, w, 0, [0, paper], [0.225, paper], [small ? 0.48 : 0.32, paper + 'f5'], [end - 0.105, paper + '90'], [end, paper + '00'])
  ctx.fillRect(0, 0, w, h)
}
