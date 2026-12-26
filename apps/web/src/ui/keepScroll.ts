import { useCallback } from 'react'

interface Place {
  top: number
  /** 眼前的一样东西，和它离最上面多远。前面的东西变高变矮了，还能让它停在屏幕上原来的地方 */
  anchor: { name: string; at: number } | null
}
const places = new Map<string, Place>()
/** 回来以后这么久之内，字体、图、刚同步来的书让上面变高变矮，就再对一次。用户一动手就不管了 */
const SETTLING = 2000
/** 可能就要离开这个画面了 */
const LEAVING = ['click', 'popstate'] as const
const TOUCHED = ['pointerdown', 'wheel', 'touchmove', 'keydown'] as const

/** 按排版算离最上面多远，正在放的动画不算在里面 */
function offsetIn(el: HTMLElement, root: HTMLElement): number {
  let top = 0
  for (let at: HTMLElement | null = el; at && at !== root; at = at.offsetParent as HTMLElement | null) top += at.offsetTop
  return top
}
const anchorsIn = (root: HTMLElement) => root.querySelectorAll<HTMLElement>('[data-anchor]')

/**
 * 离开再回来时，还在原来的位置。里面标着 data-anchor 的几样东西里，
 * 刚才点的那一样（没有就是眼前的第一样）还停在屏幕上同一个地方。
 */
export function useKeepScroll(key: string): (el: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (el) => {
      if (!el) return undefined
      const saved = places.get(key)
      let release = () => {}
      if (saved && saved.top > 0) release = settle(el, saved)
      let now: Place = saved ?? { top: 0, anchor: null }
      // 要走的那一下就量好：这时什么都没有变过，不用重新排版。真的离开时画面已经在换，再量就要整个重排
      const note = ({ target }: Event) => {
        const { scrollTop: top, clientHeight } = el
        const seen = (x: HTMLElement) => {
          const at = offsetIn(x, el)
          return at + x.offsetHeight > top && at < top + clientHeight
        }
        const pressed = target instanceof Element && el.contains(target) ? target.closest<HTMLElement>('[data-anchor]') : null
        const anchor = pressed && seen(pressed) ? pressed : [...anchorsIn(el)].find(seen)
        now = { top, anchor: anchor?.dataset.anchor ? { name: anchor.dataset.anchor, at: offsetIn(anchor, el) } : null }
      }
      /** 点了以后还在滑的，按最后停的地方算 */
      const slid = () => {
        const { scrollTop: top } = el
        if (Math.abs(top - now.top) > 0.5) now = { top, anchor: null }
      }
      for (const name of LEAVING) window.addEventListener(name, note, true)
      el.addEventListener('scroll', slid, { passive: true })
      return () => {
        release()
        for (const name of LEAVING) window.removeEventListener(name, note, true)
        el.removeEventListener('scroll', slid)
        places.set(key, now)
      }
    },
    [key],
  )
}
function settle(el: HTMLElement, { top, anchor }: Place): () => void {
  // 这一会儿由这里对，浏览器自己不再另外挪一次
  el.style.overflowAnchor = 'none'
  const put = () => {
    const now = anchor && [...anchorsIn(el)].find((x) => x.dataset.anchor === anchor.name)
    const want = Math.max(0, now ? top + offsetIn(now, el) - anchor.at : top)
    if (Math.abs(el.scrollTop - want) > 0.5) el.scrollTop = want
  }
  put()
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(put) : null
  for (const child of el.children) watch?.observe(child)
  const release = () => {
    clearTimeout(timer)
    watch?.disconnect()
    for (const name of TOUCHED) window.removeEventListener(name, release, true)
    el.style.overflowAnchor = ''
  }
  const timer = setTimeout(release, SETTLING)
  for (const name of TOUCHED) window.addEventListener(name, release, { capture: true, passive: true })
  return release
}
/** 再点一次当前的导航，回到最上面。标题栏不跟着滚的画面，滚的是里面标了 data-scroller 的那一块 */
export const scrollToTop = (smooth: boolean): void => (document.querySelector('main [data-scroller]') ?? document.querySelector('main'))?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' })
