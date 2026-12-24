import { useLayoutEffect } from 'react'

/** 提示要躲开下面的导航和播放条。middle 是放在离左边多远，不写就在正中间 */
export function useToastPlace(name: 'page' | 'page-bar' | 'reader' | 'reader-top' | 'reader-panel' | 'dialog', middle?: number): void {
  useLayoutEffect(() => {
    const root = document.documentElement
    const before = [root.dataset.toast, root.style.getPropertyValue('--toast-middle')] as const
    root.dataset.toast = name
    if (middle === undefined) root.style.removeProperty('--toast-middle')
    else root.style.setProperty('--toast-middle', `${middle}px`)
    // 盖在上面的画面关掉以后，换回下面那个画面的位置
    return () => {
      if (before[0]) root.dataset.toast = before[0]
      else delete root.dataset.toast
      before[1] ? root.style.setProperty('--toast-middle', before[1]) : root.style.removeProperty('--toast-middle')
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
