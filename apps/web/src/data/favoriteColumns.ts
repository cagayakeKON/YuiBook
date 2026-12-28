import { create } from 'zustand'
import { nameHere } from './space.ts'

/**
 * 收藏排几栏。手机平时一栏，iPad（横竖都是）和电脑平时两栏。
 * 只记自己选过的，手机的排法和宽屏的排法各记各的，只存在这台设备上，不同步：
 * 在电脑上选了三栏，不会把手机也改掉。放不下时临时少排几栏，这里不变。
 */
export type FavoriteColumns = 1 | 2 | 3
/** 手机的排法，还是 iPad 和电脑的排法。看窗口的宽度，不看是什么设备 */
export type FavoriteLayout = 'phone' | 'wide'
export type ColumnChoice = Partial<Record<FavoriteLayout, FavoriteColumns>>

export const mostColumns = (layout: FavoriteLayout): FavoriteColumns => (layout === 'phone' ? 2 : 3)
export const chosenColumns = (choice: ColumnChoice, layout: FavoriteLayout): FavoriteColumns => choice[layout] ?? (layout === 'phone' ? 1 : 2)

const KEY = nameHere('yuibook.favoriteColumns')
const valid = (value: unknown, layout: FavoriteLayout): value is FavoriteColumns => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= mostColumns(layout)
function clean(value: unknown): ColumnChoice {
  const from = (value ?? {}) as Record<string, unknown>
  return Object.fromEntries((['phone', 'wide'] as const).flatMap((layout) => (valid(from[layout], layout) ? [[layout, from[layout]]] : [])))
}
/** 早一版把栏数和别的设置存在一起，自己选过的才有数目，没选过的是 null。选过的接着用一次 */
function older(): ColumnChoice {
  const old = (JSON.parse(localStorage.getItem(nameHere('yuibook.settings')) ?? '{}') as { state?: { favoriteColumns?: unknown } }).state?.favoriteColumns
  const layout = typeof innerWidth === 'number' && innerWidth < 600 ? 'phone' : 'wide'
  return valid(old, layout) ? { [layout]: old } : {}
}
function read(): ColumnChoice {
  try {
    const text = localStorage.getItem(KEY)
    return text === null ? older() : clean(JSON.parse(text))
  } catch {
    return {}
  }
}
export const useFavoriteColumns = create<{ choice: ColumnChoice }>(() => ({ choice: read() }))
export function setFavoriteColumns(layout: FavoriteLayout, columns: FavoriteColumns): void {
  const choice = { ...useFavoriteColumns.getState().choice, [layout]: columns }
  useFavoriteColumns.setState({ choice })
  try {
    localStorage.setItem(KEY, JSON.stringify(choice))
  } catch {
    // 存不下就只管这一次，下次打开又是平时的栏数
  }
}

/** 手机沿用原来的存储，宽屏另记一份。原句开关按列表当前实际排出的栏数记。 */
const defaults = { compact: false, reading: true, meaning: true, tags: false, quote: true, pairQuote: false, tripleQuote: false }
export type FavoriteDisplay = typeof defaults & { flags?: 'auto' | 'always' | 'never' }
export const favoriteQuoteKey = (columns: FavoriteColumns) => (columns === 1 ? 'quote' : columns === 2 ? 'pairQuote' : 'tripleQuote')
const displayKey = { phone: nameHere('yuibook.favoriteDisplay'), wide: nameHere('yuibook.favoriteDisplay.wide') }
function readDisplay(layout: FavoriteLayout): FavoriteDisplay {
  const value: FavoriteDisplay = { ...defaults, tags: layout === 'wide' }
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(displayKey[layout]) ?? '{}')
    if (saved && typeof saved === 'object') {
      const flags = Reflect.get(saved, 'flags')
      if (flags === 'always' || flags === 'never' || flags === 'auto') value.flags = flags
      for (const k of Object.keys(defaults) as (keyof typeof defaults)[]) {
        const v = Reflect.get(saved, k)
        if (typeof v === 'boolean') value[k] = v
      }
    }
  } catch {
    // 设备拒绝读取时使用默认排法。
  }
  return value
}
export const useFavoriteDisplay = create<Record<FavoriteLayout, FavoriteDisplay>>(() => ({ phone: readDisplay('phone'), wide: readDisplay('wide') }))
export function setFavoriteDisplay(layout: FavoriteLayout, change: Partial<FavoriteDisplay>) {
  const next = { ...useFavoriteDisplay.getState()[layout], ...change }
  useFavoriteDisplay.setState({ [layout]: next })
  try {
    localStorage.setItem(displayKey[layout], JSON.stringify(next))
  } catch {
    // 仍在当前页面生效。
  }
}
