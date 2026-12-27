import { type Seed, WHITE_THEME } from './roles.ts'

const HEX_COLOR = /^#[0-9a-f]{6}$/i

export const THEME_COLOR_SWATCHES = [
  { id: 'crimson', seed: ['#b03a48', 72, 78] },
  { id: 'terracotta', seed: ['#b4532a', 76, 80] },
  { id: 'amber', seed: ['#8a5700', 78, 80] },
  { id: 'forest', seed: ['#1d6f4e', 98, 86] },
  { id: 'teal', seed: ['#0a6473', 74, 80] },
  { id: 'ocean', seed: ['#1f5cb0', 94, 86] },
  { id: 'indigo', seed: ['#5a55a8', 36, 73] },
  { id: 'plum', seed: ['#8c3f7a', 48, 78] },
] as const satisfies readonly { id: string; seed: Seed }[]

export type ThemeSwatch = (typeof THEME_COLOR_SWATCHES)[number]
export type ThemeSwatchId = ThemeSwatch['id']

const customSeeds = new Map<string, Seed>()

/** 规范化十六进制颜色值，无效或缺失时回退为 null（跟随当前书） */
export function parseThemeColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return HEX_COLOR.test(trimmed) ? trimmed.toLowerCase() : null
}

/** 根据手动颜色匹配内置色板 */
export function matchThemeSwatch(value: unknown): ThemeSwatch | null {
  const hex = parseThemeColor(value)
  if (!hex) return null
  return THEME_COLOR_SWATCHES.find((swatch) => swatch.seed[0] === hex) ?? null
}

/** 把设置里的主题色转成共享种子；null 或无效值返回 null 表示跟随当前书 */
export function seedForThemeColor(value: unknown): Seed | null {
  const hex = parseThemeColor(value)
  if (!hex) return null
  if (hex === '#ffffff') return WHITE_THEME
  const preset = matchThemeSwatch(hex)
  if (preset) return preset.seed
  const known = customSeeds.get(hex)
  if (known) return known
  const next: Seed = [hex, null, null]
  customSeeds.set(hex, next)
  return next
}
