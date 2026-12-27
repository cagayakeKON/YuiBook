import { grey, indigo } from '@mui/material/colors'
import type { BookLook } from '@yuibook/shared'
import { hctFromHex, hexFromHct } from './hct.ts'

/**
 * 颜色的角色：[色阶, 浅色模式的明度, 深色模式的明度]。
 * hero 是这本书的深色；accent 是画里最亮的那个颜色，只给主要按钮和“你在这里”。
 * paper 是书页，除纯白主题的浅色外观外，比背景亮一层。
 */
const ROLES = {
  primary: ['p', 38, 80],
  'on-primary': ['p', 100, 16],
  'primary-container': ['p', 91, 28],
  'on-primary-container': ['p', 18, 92],
  secondary: ['s', 40, 80],
  'secondary-container': ['s', 90, 27],
  'on-secondary-container': ['s', 16, 92],
  hero: ['p', 27, 24],
  'on-hero': ['p', 97, 94],
  'hero-2': ['p', 35, 33],
  accent: ['a', 76, 76],
  'on-accent': ['a', 12, 12],
  error: ['e', 40, 80],
  'on-error': ['e', 100, 20],
  paper: ['n', 100, 12],
  surface: ['n', 96, 6],
  'surface-container-low': ['n', 94, 9],
  'surface-container': ['n', 92.5, 14],
  'surface-container-high': ['n', 90, 18],
  'surface-container-highest': ['n', 87, 24],
  'on-surface': ['n', 10, 92],
  'on-surface-variant': ['v', 34, 78],
  outline: ['v', 50, 60],
  'outline-variant': ['v', 82, 28],
  'inverse-surface': ['n', 20, 90],
  'inverse-on-surface': ['n', 95, 20],
  'inverse-primary': ['p', 80, 38],
  // 单词按词性着色，色相往这本书的主色靠一点
  noun: ['noun', 38, 80],
  verb: ['verb', 42, 80],
  adjective: ['adjective', 38, 80],
  adverb: ['adverb', 38, 80],
  'noun-container': ['noun', 92, 26],
  'verb-container': ['verb', 93, 26],
  'adjective-container': ['adjective', 92, 25],
  'adverb-container': ['adverb', 92, 26],
} as const satisfies Record<string, readonly [string, number, number]>

/** 图表里的四种颜色。不跟着书变，同一种东西永远同一个颜色。色觉不同的人也分得开，用程序查过 */
const CHART = {
  'chart-1': ['#1271d6', '#569bff'],
  'chart-2': ['#df7d00', '#e37f00'],
  'chart-3': ['#008769', '#11aa84'],
  'chart-4': ['#c65daf', '#db6fc3'],
} as const
export const chartVars: Record<string, string> = Object.fromEntries(Object.entries(CHART).map(([name, [light, dark]]) => [`--${name}`, `light-dark(${light},${dark})`]))

export type Role = keyof typeof ROLES
export type Seed = BookLook['seed']
export type Scheme = Record<Role, readonly [light: string, dark: string]>

/** 自定义纯白用经典靛蓝配色。按预设本身识别，书籍恰好用了同一组颜色也不改变纸面。 */
export const WHITE_THEME: Seed = [indigo[500], hctFromHex(indigo.A100).hue, null]
const whiteLight: Partial<Record<Role, string>> = {
  surface: '#ffffff',
  'surface-container-low': grey[50],
  'surface-container': grey[100],
  'surface-container-high': grey[200],
  'surface-container-highest': grey[300],
  primary: indigo[500],
  'primary-container': indigo[50],
  'secondary-container': indigo[50],
  'on-secondary-container': indigo[900],
  hero: indigo[900],
  'hero-2': indigo[700],
  accent: indigo.A100,
}
const seedKey = (colors: Seed) => (colors === WHITE_THEME ? 'white' : colors.join())

/** 主题和样式里只用角色，不写具体的颜色 */
export const role = (name: Role | keyof typeof CHART): string => `var(--${name})`

const cache = new Map<string, Scheme>()
export function schemeOf(colors: Seed): Scheme {
  const id = seedKey(colors)
  const known = cache.get(id)
  if (known) return known
  const [seed, accentHue, accentTone] = colors
  const { hue, chroma } = hctFromHex(seed)
  const lean = (x: number) => {
    const d = ((hue - x + 540) % 360) - 180
    return x + Math.sign(d) * Math.min(Math.abs(d) * 0.5, 12)
  }
  const palettes: Record<string, [hue: number, chroma: number]> = {
    p: [hue, Math.max(40, Math.min(chroma + 4, 60))],
    s: [hue, 22],
    // 没有给亮色就用标准做法：色相转 60 度
    a: [accentHue ?? hue + 60, 86],
    n: [hue, 4],
    v: [hue, 9],
    e: [25, 84],
    noun: [lean(262), 52],
    verb: [lean(18), 62],
    adjective: [lean(150), 44],
    adverb: [lean(70), 54],
  }
  const scheme = Object.fromEntries(
    Object.entries(ROLES).map(([name, [palette, light, dark]]) => {
      const [h, full] = palettes[palette] as [number, number]
      const angle = (h + 360) % 360
      const tint = palette.length > 1 && name.endsWith('-container')
      const pick = (tone: number, cap: number) => hexFromHct(angle, tint ? full * 0.5 : name === 'primary-container' ? Math.min(full, cap) : full, name === 'accent' && accentTone ? accentTone : tone)
      const fixed = colors === WHITE_THEME ? whiteLight[name as Role] : undefined
      return [name, [fixed ?? pick(light, 26), pick(dark, 32)]]
    }),
  ) as unknown as Scheme
  cache.set(id, scheme)
  return scheme
}

const ALL = Object.keys(ROLES) as Role[]
/** 只给封面、书脊这类小块用的几种颜色，周围的界面不跟着变 */
export const SPOT_ROLES: Role[] = ['primary', 'primary-container', 'on-primary-container', 'secondary-container', 'hero', 'on-hero', 'hero-2', 'accent', 'on-accent']
export function colorVars(seed: Seed, roles: Role[] = ALL): Record<`--${string}`, string> {
  const scheme = schemeOf(seed)
  return Object.fromEntries(roles.map((r) => [`--${r}`, `light-dark(${scheme[r][0]},${scheme[r][1]})`]))
}
const worn = new WeakMap<HTMLElement, string>()
export function wearColors(el: HTMLElement, seed: Seed): void {
  const key = seedKey(seed)
  if (worn.get(el) === key) return
  worn.set(el, key)
  for (const [k, v] of Object.entries(colorVars(seed))) el.style.setProperty(k, v)
}
/** 还没有打开书时，界面用的颜色 */
export const DEFAULT_SEED: Seed = ['#5a55a8', 36, 73]
