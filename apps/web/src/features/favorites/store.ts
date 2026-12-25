import { create } from 'zustand'
import type { FavoriteFilter } from '../../data/index.ts'

interface FavoritesState {
  filter: FavoriteFilter
  /** 选择多条时选中的。null 是没有在选 */
  picked: ReadonlySet<string> | null
  /** 最后点的那一条，按住 Shift 从它选到这里 */
  last: string | null
}
const ALL: FavoriteFilter = { kind: 'all', bookId: '', tagId: '', by: '', query: '', order: 'recent' }
export const useFavorites = create<FavoritesState>(() => ({ filter: ALL, picked: null, last: null }))
const { setState: set, getState: get } = useFavorites

/** 一条收藏，和它在屏幕上有多高 */
export interface HeldRow {
  id: string
  top: number
}
/** 窄屏上打开了哪一条的详情。退回来时还停在那里，焦点也还给它 */
let opened: HeldRow | null = null
export const favorites = {
  opened: (row: HeldRow | null) => {
    opened = row
  },
  takeOpened: (): HeldRow | null => {
    const row = opened
    opened = null
    return row
  },
  filter: (part: Partial<FavoriteFilter>) => set((s) => ({ filter: { ...s.filter, ...part } })),
  /** 只看一本书的 */
  onlyBook: (bookId: string) => set((s) => ({ filter: { ...ALL, order: s.filter.order, bookId } })),
  /** 只看一个外面的 AI 存的 */
  onlyBy: (by: string) => set((s) => ({ filter: { ...ALL, order: s.filter.order, by } })),
  startPicking: (id?: string) => set({ picked: new Set(id ? [id] : []), last: id ?? null }),
  stopPicking: () => set({ picked: null, last: null }),
  pickAll: (ids: string[]) => set({ picked: new Set(ids) }),
  /** shown 是现在列表里的顺序，range 是按住了 Shift */
  pick(id: string, shown: string[], range: boolean) {
    const { picked, last } = get()
    if (!picked) return
    const next = new Set(picked)
    const on = !picked.has(id)
    const from = range && last ? shown.indexOf(last) : -1
    const to = shown.indexOf(id)
    for (const x of from < 0 ? [id] : shown.slice(Math.min(from, to), Math.max(from, to) + 1)) {
      if (on) next.add(x)
      else next.delete(x)
    }
    set({ picked: next, last: id })
  },
}
