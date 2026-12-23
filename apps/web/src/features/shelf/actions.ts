import type { MouseEvent } from 'react'
import { create } from 'zustand'
import { createDialogStore } from '../../ui/index.ts'

type Place = { el: HTMLElement } | { x: number; y: number }
/** 书的菜单。书架、书脊、导航栏里的书，点更多、右键、长按，打开的都是同一个 */
export const bookMenu = create<{ bookId: string | null; place: Place | null }>(() => ({ bookId: null, place: null }))
export const editBook = createDialogStore<string>()
export const changeCover = createDialogStore<string>()

export const bookActions = {
  onButton: (bookId: string) => (e: MouseEvent<HTMLElement>) => bookMenu.setState({ bookId, place: { el: e.currentTarget } }),
  onContextMenu: (bookId: string) => (e: MouseEvent<HTMLElement>) => {
    e.preventDefault()
    bookMenu.setState({ bookId, place: { x: e.clientX, y: e.clientY } })
  },
  close: () => bookMenu.setState({ place: null }),
}
