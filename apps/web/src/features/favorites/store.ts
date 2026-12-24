import { create } from 'zustand'
import type { FavoriteFilter } from '../../data/index.ts'

interface FavoritesState {
  filter: FavoriteFilter
  /** 宽屏右边正在看的是哪一条 */
  selected: string | null
  /** 选择多条时选中的。null 是没有在选 */
  picked: ReadonlySet<string> | null
  /** 最后点的那一条，按住 Shift 从它选到这里 */
  last: string | null
}
const ALL: FavoriteFilter = { kind: 'all', bookId: '', tagId: '', by: '', query: '', order: 'recent' }
export const useFavorites = create<FavoritesState>(() => ({ filter: ALL, selected: null, picked: null, last: null }))
const { setState: set, getState: get } = useFavorites

export const favorites = {
  filter: (part: Partial<FavoriteFilter>) => set((s) => ({ filter: { ...s.filter, ...part } })),
  /** 只看一本书的 */
  onlyBook: (bookId: string) => set((s) => ({ filter: { ...ALL, order: s.filter.order, bookId } })),
  /** 只看一个外面的 AI 存的 */
  onlyBy: (by: string) => set((s) => ({ filter: { ...ALL, order: s.filter.order, by } })),
  select: (selected: string | null) => set({ selected }),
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
