import { useMemo } from 'react'
import { allFavorites, allTags, filterFavorites, useData, useSettings } from '../../data/index.ts'
import { useFavorites } from './store.ts'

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
      bookId: all.some((v) => v.book?.id === wanted.bookId) ? wanted.bookId : '',
      tagId: allTags(records).some((x) => x.id === wanted.tagId) ? wanted.tagId : '',
      from: all.some((v) => v.record.source.from === wanted.from && !v.record.by) ? wanted.from : '',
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
  const samples = useMemo(() => all.filter((v) => v.record.sample).length, [all])
  return { all, filter, found, shown, keys, picked, chosen, samples }
}
