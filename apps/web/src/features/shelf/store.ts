import { create } from 'zustand'
import type { Book } from '../../data/index.ts'

export type ShelfFilter = 'all' | 'audio' | Book['lang']['code']
interface ShelfState {
  /** 书脊的顺序。换一本书时，两本交换位置，别的不动 */
  order: string[]
  filter: ShelfFilter
  sort: 'recent' | 'title'
  phoneSort: 'recent' | 'title' | 'author' | 'progress'
  phoneStatus: 'all' | 'ongoing' | 'unread' | 'finished'
  list: boolean
  translation: boolean
  query: string
  searching: boolean
  limit: number
  beforeSearch: number
  phoneFilters?: Pick<ShelfState, 'filter' | 'phoneStatus' | 'phoneSort'>
  quote: number
}
export const useShelf = create<ShelfState>(() => ({ order: [], filter: 'all', sort: 'recent', phoneSort: 'recent', phoneStatus: 'all', list: false, translation: true, query: '', searching: false, limit: 8, beforeSearch: 0, quote: 0 }))
export const setShelf = (change: Partial<ShelfState>): void => useShelf.setState(change)

/** 书架先展示八条摘要，展开后按两百句追加，保留后面的命中。 */
export function shelfResults<T>(hits: readonly T[], limit: number) {
  const batch = 200
  return { rows: hits.slice(0, limit), next: limit < hits.length ? (limit < batch ? batch : limit + batch) : null }
}

export const endShelfSearch = () => setShelf({ ...useShelf.getState().phoneFilters, phoneFilters: undefined, searching: false, query: '', limit: 8 })
export const startShelfSearch = () => setShelf({ searching: true, beforeSearch: document.querySelector('main')?.scrollTop ?? 0 })
/** 首页点搜索要能找到所有书，包括上次在书库里筛掉的。 */
export const startPhoneSearch = () => {
  const { filter, phoneStatus, phoneSort } = useShelf.getState()
  setShelf({ searching: true, phoneFilters: { filter, phoneStatus, phoneSort }, filter: 'all', phoneStatus: 'all', query: '', limit: 8 })
}

/** 新来的书放最前面，移除了的去掉 */
export const spineOrder = (order: string[], books: Book[], recent: Book[]): string[] => {
  const now = [...new Set([...recent, ...books])].map((b) => b.id)
  if (!order.length) return now
  return [...now.filter((id) => !order.includes(id)), ...order.filter((id) => now.includes(id))]
}
export const swapSpines = (order: string[], opened: string, closed: string): string[] => order.map((id) => (id === opened ? closed : id === closed ? opened : id))
