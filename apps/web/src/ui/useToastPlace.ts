import { useLayoutEffect, useRef } from 'react'
import { create } from 'zustand'

/** 提示的中间离左边多远。不写就在正中间 */
export const useToastMiddle = create<{ at: number | undefined }>(() => ({ at: undefined }))

type Place = 'page' | 'page-bar' | 'page-foot' | 'reader' | 'reader-top' | 'reader-panel' | 'dialog'
interface Spot {
  name: Place
  middle: number | undefined
}
/** 现在叠着的画面，最后一个在最上面 */
const spots: Spot[] = []
function settle() {
  const root = document.documentElement
  const top = spots.at(-1)
  if (top) root.dataset.toast = top.name
  else delete root.dataset.toast
  useToastMiddle.setState({ at: top?.middle })
}

/**
 * 提示要躲开下面的导航和播放条。middle 是放在离左边多远，不写就在正中间。
 * 一层盖一层时听最上面那个画面的；关掉哪一层、先后怎样，都只拿走自己的那一份
 */
export function useToastPlace(name: Place, middle?: number): void {
  const spot = useRef<Spot | null>(null)
  useLayoutEffect(() => {
    const mine: Spot = { name: 'page', middle: undefined }
    spot.current = mine
    spots.push(mine)
    return () => {
      spots.splice(spots.indexOf(mine), 1)
      settle()
    }
  }, [])
  useLayoutEffect(() => {
    if (spot.current) Object.assign(spot.current, { name, middle })
    settle()
  }, [name, middle])
}
/** 画面自己在下面又放了一条操作栏时，提示再高一点 */
export function useToastLift(on: boolean): void {
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-toast-lift', on)
    return () => document.documentElement.removeAttribute('data-toast-lift')
  }, [on])
}
