import { type FavoriteKind, favoriteKinds } from '@yuibook/shared'
import type { FavoriteOrder, FavoriteView } from '../../data/index.ts'

/** 纸上的一段：单词、句子、语法各排各的。start 是它的第一条在整个列表里排第几 */
export interface SheetSection {
  kind: FavoriteKind
  list: FavoriteView[]
  start: number
}
/** 一本书一张纸。不是从书里来的，按谁存的分 */
export interface Sheet {
  key: string
  first: FavoriteView
  count: number
  /** 有几条是示例 */
  samples: number
  sections: SheetSection[]
}
const keyOf = (v: FavoriteView) => v.book?.id ?? `~${v.bookTitle || v.record.by || v.record.source.from}`

/**
 * 列表分成几张纸，谁先出现谁在前。
 * 新存的在前时，刚存的那一种排在最上面，新加的一条总在列表的第一个；照书里的顺序时，固定是单词、句子、语法。
 */
export function sheetsOf(list: readonly FavoriteView[], order: FavoriteOrder): Sheet[] {
  const sheets = new Map<string, FavoriteView[]>()
  for (const v of list) {
    const sheet = sheets.get(keyOf(v))
    if (sheet) sheet.push(v)
    else sheets.set(keyOf(v), [v])
  }
  let start = 0
  return [...sheets].map(([key, all]) => {
    const kinds = order === 'book' ? favoriteKinds.filter((k) => all.some((v) => v.kind === k)) : [...new Set(all.map((v) => v.kind))]
    const sections = kinds.map((kind) => {
      const section = { kind, list: all.filter((v) => v.kind === kind), start }
      start += section.list.length
      return section
    })
    return { key, first: all[0] as FavoriteView, count: all.length, samples: all.filter((v) => v.record.sample).length, sections }
  })
}
/** 画面上从上到下的顺序。按住 Shift 选一段、上下键都照它 */
export const inOrder = (sheets: readonly Sheet[]): FavoriteView[] => sheets.flatMap((s) => s.sections.flatMap((x) => x.list))
