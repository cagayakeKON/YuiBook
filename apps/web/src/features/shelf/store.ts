import { create } from 'zustand'
import type { Book } from '../../data/index.ts'

export type ShelfFilter = 'all' | 'audio' | Book['lang']['code']
interface ShelfState {
  /** 书脊的顺序。换一本书时，两本交换位置，别的不动 */
  order: string[]
  filter: ShelfFilter
  sort: 'recent' | 'title'
  query: string
  searching: boolean
  allFound: boolean
  quote: number
}
export const useShelf = create<ShelfState>(() => ({ order: [], filter: 'all', sort: 'recent', query: '', searching: false, allFound: false, quote: 0 }))
export const setShelf = (change: Partial<ShelfState>): void => useShelf.setState(change)

/** 新来的书放最前面，移除了的去掉 */
export const spineOrder = (order: string[], books: Book[], recent: Book[]): string[] => {
  const now = [...new Set([...recent, ...books])].map((b) => b.id)
  if (!order.length) return now
  return [...now.filter((id) => !order.includes(id)), ...order.filter((id) => now.includes(id))]
}
export const swapSpines = (order: string[], opened: string, closed: string): string[] => order.map((id) => (id === opened ? closed : id === closed ? opened : id))
