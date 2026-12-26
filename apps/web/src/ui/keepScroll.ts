import { useCallback } from 'react'

const places = new Map<string, number>()
/** 离开再回来时，还在原来的位置 */
export function useKeepScroll(key: string): (el: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (el) => {
      if (!el) return undefined
      const saved = places.get(key) ?? 0
      if (saved > 0) el.scrollTop = saved
      const onScroll = () => {
        places.set(key, el.scrollTop)
      }
      el.addEventListener('scroll', onScroll, { passive: true })
      return () => {
        el.removeEventListener('scroll', onScroll)
      }
    },
    [key],
  )
}
/** 再点一次当前的导航，回到最上面。标题栏不跟着滚的画面，滚的是里面标了 data-scroller 的那一块 */
export const scrollToTop = (smooth: boolean): void => (document.querySelector('main [data-scroller]') ?? document.querySelector('main'))?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' })
