import { useLayoutEffect } from 'react'

/** 提示要躲开下面的导航和播放条 */
export function useToastPlace(name: 'page' | 'page-bar' | 'reader'): void {
  useLayoutEffect(() => {
    document.documentElement.dataset.toast = name
  }, [name])
}
/** 画面自己在下面又放了一条操作栏时，提示再高一点 */
export function useToastLift(on: boolean): void {
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-toast-lift', on)
    return () => document.documentElement.removeAttribute('data-toast-lift')
  }, [on])
}
