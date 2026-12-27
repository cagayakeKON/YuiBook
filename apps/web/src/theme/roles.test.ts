import { hash } from '@yuibook/shared'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { STOCK_LOOKS } from '../data/look.ts'
import { readSample } from '../testing/shelf.ts'
import { hctFromHex, hexFromHct } from './hct.ts'
import { matchThemeSwatch, parseThemeColor, seedForThemeColor, THEME_COLOR_SWATCHES } from './presets.ts'
import { colorVars, DEFAULT_SEED, type Role, type Seed, SPOT_ROLES, schemeOf } from './roles.ts'
import { seedFromPixels } from './seed.ts'

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]
  return (x + 0.05) / (y + 0.05)
}

/** 画面上真的这样配在一起的：字的颜色、底的颜色 */
const SURFACES: Role[] = ['paper', 'surface', 'surface-container-low', 'surface-container', 'surface-container-high']
const PAIRS: [Role, Role][] = [
  ...SURFACES.flatMap((s) => (['on-surface', 'on-surface-variant', 'primary', 'error', 'noun', 'verb', 'adjective', 'adverb'] as Role[]).map((t) => [t, s] as [Role, Role])),
  ['on-surface', 'surface-container-highest'],
  ['on-primary', 'primary'],
  ['on-primary-container', 'primary-container'],
  ['on-secondary-container', 'secondary-container'],
  ['on-hero', 'hero'],
  ['on-hero', 'hero-2'],
  ['on-accent', 'accent'],
  ['on-error', 'error'],
  ['inverse-on-surface', 'inverse-surface'],
  ['inverse-primary', 'inverse-surface'],
  ...(['noun', 'verb', 'adjective', 'adverb'] as const).map((c) => ['on-surface', `${c}-container`] as [Role, Role]),
]
const samples = ((await readSample('index.json')) as { books: { id: string; look: { seed: Seed } }[] }).books
const seeds: [string, Seed][] = [
  ...samples.map((b) => [b.id, b.look.seed] as [string, Seed]),
  ...THEME_COLOR_SWATCHES.map((swatch) => [`主题色 ${swatch.id}`, swatch.seed] as [string, Seed]),
  ...Array.from({ length: 40 }, (_, i) => STOCK_LOOKS.pick(`书${i}`).seed)
    .filter((s, i, all) => all.findIndex((o) => o[0] === s[0]) === i)
    .map((s) => [`备用 ${s[0]}`, s] as [string, Seed]),
  ['还没有书', DEFAULT_SEED],
]

const check = (seed: Seed) => {
  const scheme = schemeOf(seed)
  for (const [text, ground] of PAIRS) for (const mode of [0, 1] as const) expect(contrast(scheme[text][mode], scheme[ground][mode]), `${text} 在 ${ground} 上，${mode ? '深色' : '浅色'}`).toBeGreaterThanOrEqual(4.5)
}
describe('字看得清：对比度都够 4.5', () => {
  test.each(seeds)('%s', (_, seed) => check(seed))
  test('用户上传的封面，什么颜色都行', () => {
    const hex = fc.integer({ min: 0, max: 0xffffff }).map((n) => `#${n.toString(16).padStart(6, '0')}`)
    fc.assert(
      fc.property(hex, fc.option(fc.integer({ min: 0, max: 359 })), (main, hue) => check([main, hue, null])),
      { numRuns: 60 },
    )
  })
  test('手动自定义主题色的极端颜色在深浅模式下对比度也都够 4.5', () => {
    for (const hex of ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff']) {
      const seed = seedForThemeColor(hex)
      expect(seed).not.toBeNull()
      if (seed) check(seed)
    }
  })
})

describe('手动主题色板与解析', () => {
  test('自定义纯白时用纯白纸面和经典靛蓝，深色仍用深底，书籍配色独立', () => {
    const seed = seedForThemeColor(' #FFFFFF ')
    if (!seed) throw new Error('纯白应当是有效主题色')
    const scheme = schemeOf(seed)
    expect(scheme.surface[0]).toBe('#ffffff')
    expect(scheme.paper[0]).toBe('#ffffff')
    expect(scheme.primary[0]).toBe('#3f51b5')
    expect(light(scheme.surface[1])).toBeLessThan(light(scheme.paper[1]))
    expect(schemeOf([...seed]).surface[0]).not.toBe('#ffffff')
    expect(schemeOf(seed).surface[0]).toBe('#ffffff')
  })
  test('八组内置主题色各有独立的主色，覆盖不同色相', () => {
    expect(THEME_COLOR_SWATCHES).toHaveLength(8)
    const hexes = THEME_COLOR_SWATCHES.map((s) => s.seed[0])
    expect(new Set(hexes).size).toBe(8)
    const lightPrimaries = THEME_COLOR_SWATCHES.map((s) => schemeOf(s.seed).primary[0])
    const darkPrimaries = THEME_COLOR_SWATCHES.map((s) => schemeOf(s.seed).primary[1])
    expect(new Set(lightPrimaries).size).toBe(8)
    expect(new Set(darkPrimaries).size).toBe(8)
  })
  test('有效十六进制颜色正常规范化并生成种子，无效或空值安全回退为 null', () => {
    expect(parseThemeColor(' #1D6F4E ')).toBe('#1d6f4e')
    expect(matchThemeSwatch('#1D6F4E')?.id).toBe('forest')
    expect(seedForThemeColor('#1D6F4E')).toBe(THEME_COLOR_SWATCHES[3].seed)
    expect(seedForThemeColor('#2A6F4E')).toEqual(['#2a6f4e', null, null])
    expect(seedForThemeColor('#2a6f4e')).toBe(seedForThemeColor('#2A6F4E'))
    for (const bad of [null, undefined, '', '   ', '#123', '#1234567', '#zzzzzz', 'forest', 123, {}]) {
      expect(parseThemeColor(bad)).toBeNull()
      expect(matchThemeSwatch(bad)).toBeNull()
      expect(seedForThemeColor(bad)).toBeNull()
    }
  })
})

test('每本示例书的主色都不一样，换书时看得出来', () => {
  const primary = samples.map((b) => schemeOf(b.look.seed).primary[0])
  expect(new Set(primary).size).toBe(samples.length)
})
test('跟随书籍和使用内置色板时书页比背景亮', () => {
  for (const [, seed] of seeds) {
    const s = schemeOf(seed)
    expect(light(s.paper[0])).toBeGreaterThan(light(s.surface[0]))
    expect(light(s.paper[1])).toBeGreaterThan(light(s.surface[1]))
  }
})
test('深浅两种写在同一个变量里', () => {
  const vars = colorVars(DEFAULT_SEED, SPOT_ROLES)
  expect(Object.keys(vars)).toEqual(SPOT_ROLES.map((r) => `--${r}`))
  expect(vars['--hero']).toMatch(/^light-dark\(#[0-9a-f]{6},#[0-9a-f]{6}\)$/)
})

describe('颜色换算', () => {
  test('明度说多少就是多少，屏幕放不下时只降低彩度', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 359 }), fc.integer({ min: 0, max: 90 }), fc.integer({ min: 5, max: 95 }), (hue, chroma, tone) => {
        const got = hctFromHex(hexFromHct(hue, chroma, tone))
        expect(Math.abs(got.tone - tone)).toBeLessThan(1)
        expect(got.chroma).toBeLessThan(chroma + 3)
      }),
    )
  })
  test('黑和白', () => {
    expect(hexFromHct(120, 50, 0)).toBe('#000000')
    expect(hexFromHct(120, 50, 100)).toBe('#ffffff')
  })
})

describe('从封面取颜色', () => {
  const pixels = (...parts: [number[], number][]) => parts.flatMap(([rgb, n]) => Array.from({ length: n }, () => [...rgb, 255]).flat())
  test('占得最多、最鲜艳的作主色，离它远的作亮色', () => {
    const [main, accent] = seedFromPixels(pixels([[30, 60, 160], 60], [[240, 130, 40], 20], [[250, 250, 250], 100]))
    expect(main).toBe('#1e3ca0')
    expect(Math.abs((accent ?? 0) - hctFromHex('#f08228').hue)).toBeLessThan(2)
  })
  test('黑白的封面用灰色，不硬挑', () => {
    expect(seedFromPixels(pixels([[0, 0, 0], 50], [[128, 128, 128], 50]))).toEqual(['#5f6368', null, null])
    expect(seedFromPixels([])).toEqual(['#5f6368', null, null])
  })
  test('只有一种颜色时没有亮色', () => {
    expect(seedFromPixels(pixels([[30, 60, 160], 60]))[1]).toBeNull()
  })
})
test('同样的字算出同样的数', () => {
  expect(hash('夢')).toBe(hash('夢'))
})
