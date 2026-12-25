import { create } from 'zustand'
import type { FavoriteFilter } from '../../data/index.ts'
import { type HeldRow, heldAt, look } from './place.ts'

/** 怎么排存在设置里，下次打开还是那样。其余的只管这一次 */
export type Narrowing = Omit<FavoriteFilter, 'order'>
interface FavoritesState {
  filter: Narrowing
  /** 选择多条时选中的。null 是没有在选 */
  picked: ReadonlySet<string> | null
  /** 最后点的那一条，按住 Shift 从它选到这里 */
  last: string | null
}
const ALL: Narrowing = { kind: 'all', bookId: '', tagId: '', by: '', query: '', mine: false }
export const useFavorites = create<FavoritesState>(() => ({ filter: ALL, picked: null, last: null }))
const { setState: set, getState: get } = useFavorites

/** 整屏打开了哪一条的详情。退回来时还停在那里，焦点也还给它。那一条删掉了，就用旁边的 */
interface Opened extends HeldRow {
  near: HeldRow[]
}
let opened: Opened | null = null
export const favorites = {
  opened(id: string, scroller: HTMLElement | null) {
    const row = heldAt(scroller, id)
    opened = row && { ...row, near: look(scroller, id) }
  },
  takeOpened: (): Opened | null => {
    const row = opened
    opened = null
    return row
  },
  filter: (part: Partial<Narrowing>) => set((s) => ({ filter: { ...s.filter, ...part } })),
  reset: () => set({ filter: ALL }),
  /** 只看一本书的 */
  onlyBook: (bookId: string) => set({ filter: { ...ALL, bookId } }),
  /** 只看一个外面的 AI 存的 */
  onlyBy: (by: string) => set({ filter: { ...ALL, by } }),
  startPicking: (id?: string) => set({ picked: new Set(id ? [id] : []), last: id ?? null }),
  stopPicking: () => set({ picked: null, last: null }),
  /** 眼前这些全选上，或者全放开。换了筛选以前选的还留着 */
  pickAll(ids: readonly string[], on: boolean) {
    const next = new Set(get().picked)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    set({ picked: next })
  },
  /** shown 是画面上从上到下的顺序，range 是按住了 Shift */
  pick(id: string, shown: readonly string[], range: boolean) {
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
