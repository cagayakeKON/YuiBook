import { useMemo } from 'react'
import { allFavorites, allTags, type FavoriteView, filterFavorites, useData, useSettings, variants } from '../../data/index.ts'
import { useFavorites } from './store.ts'

export interface PickSummary {
  count: number
  visible: number
  hidden: number
  every: boolean
  /** 已选中的全部被当前筛选隐藏，界面上看不到任何已选条目 */
  hiddenOnly: boolean
}

/** 计算当前多选统计：总选中、可见选中、隐藏选中、是否全选当前结果、是否全是隐藏项 */
export function summarizePick(shown: readonly Pick<FavoriteView, 'id'>[], chosen: readonly Pick<FavoriteView, 'id'>[]): PickSummary {
  const shownIds = new Set(shown.map((v) => v.id))
  const visible = chosen.filter((v) => shownIds.has(v.id)).length
  const count = chosen.length
  const hidden = count - visible
  return { count, visible, hidden, every: shown.length > 0 && visible === shown.length, hiddenOnly: count > 0 && visible === 0 }
}

/** 列表里现在有哪些：全部、筛过的、选中的 */
export function useList() {
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const wanted = useFavorites((s) => s.filter)
  const picked = useFavorites((s) => s.picked)
  const order = useSettings((s) => s.favoriteOrder)
  const all = useMemo(() => allFavorites({ library, records }), [library, records])
  // 筛选的书没有收藏了、标签删掉了，就当作没有筛选
  const filter = useMemo(
    () => ({
      ...wanted,
      order,
      bookId: all.some((v) => variants(v).some((o) => o.book?.id === wanted.bookId)) ? wanted.bookId : '',
      tagId: allTags(records).some((x) => x.id === wanted.tagId) ? wanted.tagId : '',
      from: all.some((v) => variants(v).some((o) => o.record.source.from === wanted.from) && !v.record.by) ? wanted.from : '',
      by: all.some((v) => v.record.by === wanted.by) ? wanted.by : '',
    }),
    [wanted, order, all, records],
  )
  /** 只差种类没有筛：每一种各有几条从这里数 */
  const found = useMemo(() => filterFavorites(all, { ...filter, kind: 'all' }), [all, filter])
  const shown = useMemo(() => (filter.kind === 'all' ? found : found.filter((v) => v.kind === filter.kind)), [found, filter.kind])
  const keys = useMemo(() => shown.map((v) => v.id), [shown])
  // 选中以后换了筛选，看不见的也还选着
  const chosen = useMemo(() => all.filter((v) => picked?.has(v.id)), [all, picked])
  const pick = useMemo(() => summarizePick(shown, chosen), [shown, chosen])
  const samples = useMemo(() => all.filter((v) => v.record.sample).length, [all])
  return { all, filter, found, shown, keys, picked, chosen, pick, samples }
}
