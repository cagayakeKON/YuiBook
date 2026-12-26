import { useLayoutEffect } from 'react'
import { create } from 'zustand'

/** 提示的中间离左边多远。不写就在正中间 */
export const useToastMiddle = create<{ at: number | undefined }>(() => ({ at: undefined }))

/** 提示要躲开下面的导航和播放条。middle 是放在离左边多远，不写就在正中间 */
export function useToastPlace(name: 'page' | 'page-bar' | 'reader' | 'reader-top' | 'reader-panel' | 'dialog', middle?: number): void {
  useLayoutEffect(() => {
    const root = document.documentElement
    const before = [root.dataset.toast, useToastMiddle.getState().at] as const
    root.dataset.toast = name
    useToastMiddle.setState({ at: middle })
    // 盖在上面的画面关掉以后，换回下面那个画面的位置
    return () => {
      if (before[0]) root.dataset.toast = before[0]
      else delete root.dataset.toast
      useToastMiddle.setState({ at: before[1] })
    }
  }, [name, middle])
}
/** 画面自己在下面又放了一条操作栏时，提示再高一点 */
export function useToastLift(on: boolean): void {
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-toast-lift', on)
    return () => document.documentElement.removeAttribute('data-toast-lift')
  }, [on])
}
