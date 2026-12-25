import { create } from 'zustand'
import { type FavoriteFilter, getData } from '../../data/index.ts'
import { BESIDE } from './columns.ts'
import type { HeldRow } from './place.ts'

/** 怎么排存在设置里，下次打开还是那样。其余的只管这一次 */
export type Narrowing = Omit<FavoriteFilter, 'order'>
type Kind = Narrowing['kind']
interface FavoritesState {
  filter: Narrowing
  /** 选择多条时选中的。null 是没有在选 */
  picked: ReadonlySet<string> | null
  /** 最后点的那一条，按住 Shift 从它选到这里 */
  last: string | null
  /** 正在看哪一条的详情。放在这里，转过屏幕、从书里回来都还在 */
  open: string | null
  /** 刚加的那一条，列表翻到它那里 */
  fresh: string | null
}
/** 打开时先看单词 */
const START: Narrowing = { kind: 'word', bookId: '', tagId: '', from: '', by: '', query: '', mine: false }
export const useFavorites = create<FavoritesState>(() => ({ filter: START, picked: null, last: null, open: null, fresh: null }))
const { setState: set, getState: get } = useFavorites

/** 全部、单词、句子、语法各翻到了哪里，换过去再换回来还在原处。空的是在最上面 */
const spots = new Map<Kind, HeldRow[]>()
/** 换了找的字、来源、标签、先后，记着的位置对不上了，都从头看起 */
const narrow = (filter: Narrowing, more?: Partial<FavoritesState>) => {
  spots.clear()
  set({ filter, ...more })
}
export const favorites = {
  keepSpot: (kind: Kind, rows: HeldRow[]) => void spots.set(kind, rows),
  spotOf: (kind: Kind): HeldRow[] => spots.get(kind) ?? [],
  forgetSpots: () => spots.clear(),
  /** 换一种内容看，别的筛选不变 */
  kind: (kind: Kind) => set((s) => ({ filter: { ...s.filter, kind } })),
  filter: (part: Partial<Omit<Narrowing, 'kind'>>) => narrow({ ...get().filter, ...part }),
  /** 只清掉找的字、来源、标签这些，正在看哪一种不变 */
  clear: () => narrow({ ...START, kind: get().filter.kind }),
  /** 只看一本书的 */
  onlyBook: (bookId: string) => narrow({ ...START, kind: 'all', bookId }),
  /** 只看一个外面的 AI 存的 */
  onlyBy: (by: string) => narrow({ ...START, kind: 'all', by }),
  /** 新加的一定要看得见：清掉挡着它的筛选，翻到它那里 */
  added(id: string) {
    const kind = getData().records.favorites.get(id)?.kind
    if (kind) narrow({ ...START, kind: get().filter.kind === 'all' ? 'all' : kind }, { fresh: id })
  },
  shown: () => set({ fresh: null }),
  show: (id: string | null) => set({ open: id }),
  /** 详情占满画面时，再点一次下面的“收藏”就关掉它。没有占满就什么都不做 */
  leaveDetail(): boolean {
    const full = get().open !== null && !get().picked && !matchMedia(BESIDE).matches
    if (full) set({ open: null })
    return full
  },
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
