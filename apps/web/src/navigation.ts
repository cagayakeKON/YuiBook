import { useCallback } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router'
import { prefersReducedMotion } from './platform/index.ts'

export const paths = { shelf: '/', favorites: '/favorites', lookup: '/lookup', link: '/link', read: (bookId: string) => `/read/${bookId}` } as const
/** 在阅读画面里 */
export const isReading = (pathname: string): boolean => pathname.startsWith('/read/')
/** 打开书时停在哪一句，要不要标出其中一个词 */
export interface ReadTarget {
  sentenceId?: string
  word?: number
  /** 打开以后先看声音的设置 */
  sound?: boolean
}

const animated = () => typeof document.startViewTransition === 'function' && !prefersReducedMotion() && !document.hidden
/** 打开一本书时，封面长成扉页；回到书架时再收回去。from 是点的那张封面 */
export function useGo() {
  const navigate = useNavigate()
  return useCallback(
    (to: string, { morph = false, from, state }: { morph?: boolean; from?: HTMLElement | null; state?: ReadTarget } = {}) => {
      const move = morph && animated()
      if (move && from) {
        for (const e of document.querySelectorAll<HTMLElement>('[data-morph]')) e.style.viewTransitionName = 'none'
        from.style.viewTransitionName = 'book'
      }
      void navigate(to, { viewTransition: move, state })
    },
    [navigate],
  )
}

/** 整个画面淡过去，换深浅色用 */
export function fadeView(update: () => void): void {
  if (!animated()) {
    update()
    return
  }
  const root = document.documentElement
  root.dataset.fade = ''
  document
    .startViewTransition(update)
    .finished.catch(() => undefined)
    .then(() => delete root.dataset.fade)
}

let latest: ViewTransition | null = null
/** 同一个画面里换位置：书脊摊开，原来那本合上 */
export function swapView(update: () => void): void {
  if (!animated()) {
    update()
    return
  }
  const root = document.documentElement
  root.dataset.swap = ''
  const mine = document.startViewTransition(() => flushSync(update))
  latest = mine
  mine.finished
    .catch(() => undefined)
    .then(() => {
      if (latest === mine) delete root.dataset.swap
    })
}
