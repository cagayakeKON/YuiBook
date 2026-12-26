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
