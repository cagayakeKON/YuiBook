import { isNativeLang, NATIVE, type NativeCode } from '@yuibook/languages'
import type { DeviceKind } from '@yuibook/shared'
import { z } from 'zod'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { nameHere } from './space.ts'

/** 怎么往下读：一页一页翻，还是一直往下滚 */
export type Turning = 'pages' | 'scroll'
/** 在正文里点一句时怎么读：从这句一直往下读、只读这一句、不读 */
export type Tap = 'onward' | 'once' | 'quiet'
/** 收藏怎么排：新存的在前、早存的在前，或者照书里的先后 */
export type FavoriteOrder = 'recent' | 'oldest' | 'book'
/** 用到 AI 的四件事：解释和解析、朗读、语音识别、对齐时判断是哪一句 */
export type ModelUse = 'text' | 'speech' | 'hear' | 'decide'
/** 名字一起存着，没有网也知道选的是什么 */
export interface ModelChoice {
  id: string
  name: string
}
/** 每一项都会同步，加一项时在下面的 checks 里也加上。和屏幕大小有关的几项，同一种设备之间才共用 */
export interface Settings {
  /** 界面语言。null 是跟着系统 */
  uiLanguage: string | null
  /** null 只用于资料库还没打开时，打开后就确定下来。 */
  nativeLang: NativeCode | null
  theme: 'system' | 'light' | 'dark'
  /** 手动指定的整个应用主题色；null 表示跟随当前书 */
  themeColor: string | null
  phoneBackground: 'gradient' | 'tint' | 'flat'
  slimRail: boolean
  /** 字号的档位，0 是合适的大小 */
  zoom: number
  bookFace: 'serif' | 'sans'
  /** 汉字上面显示注音。显示就全部标：原书印了的照原书，没印的用词典的 */
  ruby: boolean
  /** 解释时让 AI 把切错的词重新切好。关着就不问，存着的新切法也不用 */
  recut: boolean
  /** 横着拿和竖着拿各记各的 */
  wideTurning: Turning
  tallTurning: Turning
  /** 横屏时，右边的解释占多宽 */
  panelRatio: number
  /** 竖屏时，下面的解释占多高 */
  splitRatio: number
  /** 横屏时，右边的句子结构和语法是不是展开的 */
  sideStructure: boolean
  sideGrammar: boolean
  analysisMode: 'split' | 'peek' | 'card' | 'inline'
  sentenceAction: 'actions' | 'word' | 'explain' | 'listen' | 'both' | 'none'
  playerBar: 'always' | 'auto' | 'hidden'
  favoriteOrder: FavoriteOrder
  /** 打开收藏的单词时，自动补齐还没有的例句与用法。 */
  autoWordStudy: boolean
  tap: Tap
  /** 书架和书内查找正文共用。直接点击原文仍按 tap 朗读。 */
  searchResult: 'explain' | 'locate'
  /** 已成功看过一句解释，不再提示如何点句。 */
  learnedTap: boolean
  hideSampleBooks: boolean
  rate: number
  loop: boolean
  gap: boolean
  /** 只记自己换过的。没换过的用 engine/models.ts 里默认的，以后默认的换了也跟着换 */
  models: Partial<Record<ModelUse, ModelChoice>>
  /** AI 朗读用哪种声音。单词都用它，书可以另选 */
  voice: string
  /** 答应过用 AI 朗读。第一次要花钱以前问一次 */
  speechAgreed: boolean
  /** 提前准备解释时：省一半，或者快一点 */
  prepareSpeed: 'flex' | 'fast'
  /** 书架上摊开的是哪本 */
  openBookId: string | null
}
export const ZOOM = { min: -2, max: 5 } as const
export const RATES: readonly number[] = [0.75, 1, 1.25, 1.5]
/** 每点一下换到下一档，最后一档回到第一档 */
export const nextRate = (rate: number): number => RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1

const HEX_COLOR = /^#[0-9a-f]{6}$/i
/** 规范化用户设置的主题色；无效或空值回退为 null（跟随当前书） */
export function normalizeThemeColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return HEX_COLOR.test(trimmed) ? trimmed.toLowerCase() : null
}

const turning = z.enum(['pages', 'scroll'])
const choice = z.object({ id: z.string(), name: z.string() })
const themeColorSchema = z
  .string()
  .trim()
  .regex(HEX_COLOR)
  .transform((value) => value.toLowerCase())
  .nullable()
/** 从别的设备来的，对得上才用。更新的应用存的、坏了的，不要 */
const checks: { [K in keyof Settings]: z.ZodType<Settings[K]> } = {
  uiLanguage: z.string().nullable(),
  nativeLang: z.custom<NativeCode>(isNativeLang),
  theme: z.enum(['system', 'light', 'dark']),
  themeColor: themeColorSchema,
  phoneBackground: z.enum(['gradient', 'tint', 'flat']),
  slimRail: z.boolean(),
  zoom: z.number().int().min(ZOOM.min).max(ZOOM.max),
  bookFace: z.enum(['serif', 'sans']),
  ruby: z.boolean(),
  recut: z.boolean(),
  wideTurning: turning,
  tallTurning: turning,
  panelRatio: z.number().min(0).max(1),
  splitRatio: z.number().min(0).max(1),
  sideStructure: z.boolean(),
  sideGrammar: z.boolean(),
  analysisMode: z.enum(['split', 'peek', 'card', 'inline']),
  sentenceAction: z.enum(['actions', 'word', 'explain', 'listen', 'both', 'none']),
  playerBar: z.enum(['always', 'auto', 'hidden']),
  favoriteOrder: z.enum(['recent', 'oldest', 'book']),
  autoWordStudy: z.boolean(),
  tap: z.enum(['onward', 'once', 'quiet']),
  searchResult: z.enum(['explain', 'locate']),
  learnedTap: z.boolean(),
  hideSampleBooks: z.boolean(),
  rate: z.number().min(0.25).max(4),
  loop: z.boolean(),
  gap: z.boolean(),
  models: z.partialRecord(z.enum(['text', 'speech', 'hear', 'decide']), choice),
  voice: z.string().min(1),
  speechAgreed: z.boolean(),
  prepareSpeed: z.enum(['flex', 'fast']),
  openBookId: z.string().nullable(),
}
export function readSettings(values: Readonly<Record<string, unknown>>): Partial<Settings> {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => {
      const read = Object.hasOwn(checks, key) ? checks[key as keyof Settings].safeParse(value) : null
      return read?.success ? [[key, read.data]] : []
    }),
  )
}
/** 和屏幕大小有关的：手机上调的字号，不会把 iPad 的也改掉 */
const BY_SCREEN: readonly string[] = ['phoneBackground', 'slimRail', 'zoom', 'wideTurning', 'tallTurning', 'panelRatio', 'splitRatio', 'analysisMode', 'sentenceAction', 'playerBar'] satisfies (keyof Settings)[]
export const EVERYWHERE = 'all'
export type Screen = 'ipad' | 'phone' | 'computer'
export const screenOf = (kind: DeviceKind): Screen => (kind === 'ipad' ? 'ipad' : kind === 'iphone' || kind === 'android' ? 'phone' : 'computer')
/** 这一项记在哪一条里 */
export const placeOf = (key: string, screen: Screen): string => (BY_SCREEN.includes(key) ? screen : EVERYWHERE)

export function mergePersistedSettings(persisted: unknown, current: Settings): Settings {
  const saved = persisted && typeof persisted === 'object' ? (persisted as Partial<Settings>) : {}
  const next = { ...current, ...saved }
  for (const key of ['autoWordStudy', 'recut'] as const) if (typeof next[key] !== 'boolean') next[key] = current[key]
  if (!checks.analysisMode.safeParse(next.analysisMode).success) next.analysisMode = current.analysisMode
  const background = checks.phoneBackground.safeParse(next.phoneBackground)
  return { ...next, phoneBackground: background.success ? background.data : current.phoneBackground, themeColor: normalizeThemeColor(next.themeColor) }
}

export const useSettings = create<Settings>()(
  persist(
    (): Settings => ({
      uiLanguage: null,
      nativeLang: null,
      theme: 'system',
      themeColor: null,
      phoneBackground: 'gradient',
      slimRail: false,
      zoom: 0,
      bookFace: 'serif',
      ruby: true,
      // 2027-01-02 用户试过，说效果不好，默认不用
      recut: false,
      wideTurning: 'pages',
      tallTurning: 'scroll',
      panelRatio: 0.5,
      splitRatio: 0.5,
      sideStructure: true,
      sideGrammar: true,
      analysisMode: 'split',
      sentenceAction: 'actions',
      playerBar: 'auto',
      favoriteOrder: 'recent',
      autoWordStudy: true,
      tap: 'once',
      searchResult: 'explain',
      learnedTap: false,
      hideSampleBooks: false,
      rate: 1,
      loop: false,
      gap: false,
      models: {},
      voice: 'Sulafat',
      speechAgreed: false,
      prepareSpeed: 'flex',
      openBookId: null,
    }),
    {
      name: nameHere('yuibook.settings'),
      version: 3,
      // 以前默认不全标，所以只有自己选过“不标”的才保持不显示
      migrate: (old, version) => (version < 3 ? { ...(old as Settings), ruby: (old as { ruby?: unknown }).ruby !== 'off' } : (old as Settings)),
      // 旧设置缺少 themeColor 或存在损坏值时，安全回退为 null（跟随当前书）
      merge: mergePersistedSettings,
    },
  ),
)
export const nativeLang = (): NativeCode => useSettings.getState().nativeLang ?? NATIVE
export const useNativeLang = (): NativeCode => useSettings((s) => s.nativeLang ?? NATIVE)

/** 切到和系统一样的深浅，就是又跟着系统走了 */
export const themeFor = (dark: boolean, systemDark: boolean): Settings['theme'] => (dark === systemDark ? 'system' : dark ? 'dark' : 'light')
export function setSettings(change: Partial<Settings>): void {
  useSettings.setState('themeColor' in change ? { ...change, themeColor: normalizeThemeColor(change.themeColor) } : change)
}
