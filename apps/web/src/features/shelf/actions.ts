import type { MouseEvent } from 'react'
import { create } from 'zustand'
import { createDialogStore, type Point } from '../../ui/index.ts'

type Place = { el: HTMLElement } | Point
/** 书的菜单。书架、书脊、导航栏里的书，点更多、右键、长按，打开的都是同一个 */
export const bookMenu = create<{ bookId: string | null; place: Place | null }>(() => ({ bookId: null, place: null }))
export const editBook = createDialogStore<string>()
export const changeCover = createDialogStore<string>()

export const bookActions = {
  onButton: (bookId: string) => (e: MouseEvent<HTMLElement>) => bookMenu.setState({ bookId, place: { el: e.currentTarget } }),
  /** 右键和长按，和 useLongPress 一起用 */
  at: (bookId: string) => (place: Point) => bookMenu.setState({ bookId, place }),
  close: () => bookMenu.setState({ place: null }),
}
