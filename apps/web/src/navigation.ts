import { useCallback } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigate, useViewTransitionState } from 'react-router'
import { background, handleFailure } from './errors.ts'
import { prefersReducedMotion } from './platform/index.ts'

export const paths = { shelf: '/', favorites: '/favorites', lookup: '/lookup', settings: '/settings', link: '/link', read: (bookId: string) => `/read/${bookId}` } as const
/** 在阅读画面里 */
export const isReading = (pathname: string): boolean => pathname.startsWith('/read/')
/** 打开书时停在哪一句，要不要标出其中一个词 */
export interface ReadTarget {
  sentenceId?: string
  /** 只有正文搜索命中遵循“点击搜索结果时”，收藏和查询回书沿用各自的动作。 */
  source?: 'search'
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

/** 进出这个画面的动画还在放。画面是先画好、再开始动的，所以第一次画的时候就是 true */
export const useMoving = (): boolean => useViewTransitionState(useLocation().pathname)

const latest = new Map<'fade' | 'swap', ViewTransition>()
const unavailable = { area: 'app', code: 'app.transition', level: 'warning', recovering: true } as const
function transition(kind: 'fade' | 'swap', update: () => void) {
  if (!animated()) return update()
  const root = document.documentElement
  root.dataset[kind] = ''
  let mine: ViewTransition
  try {
    mine = document.startViewTransition(kind === 'swap' ? () => flushSync(update) : update)
  } catch (error) {
    // 浏览器在接收更新回调前就拒绝了动画，仍要完成这次更新。
    handleFailure(error, unavailable)
    delete root.dataset[kind]
    latest.delete(kind)
    update()
    return
  }
  latest.set(kind, mine)
  void background(mine.finished, unavailable).then(() => {
    if (latest.get(kind) !== mine) return
    latest.delete(kind)
    delete root.dataset[kind]
  })
}
/** 整个画面淡过去，换深浅色用 */
export const fadeView = (update: () => void) => transition('fade', update)
/** 同一个画面里换位置：书脊摊开，原来那本合上 */
export const swapView = (update: () => void) => transition('swap', update)
