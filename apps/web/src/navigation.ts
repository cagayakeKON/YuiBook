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
/** 大半在屏幕里才算看得见。从看不见的地方飞出来、飞过去，只会让人觉得画面在晃 */
const inSight = (el: HTMLElement): boolean => {
  const r = el.getBoundingClientRect()
  const [wide, tall] = [Math.min(r.right, innerWidth) - Math.max(r.left, 0), Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)]
  return r.width > 0 && wide > r.width / 2 && tall > r.height / 2
}
/** 画面上这本书的封面。封面自己用 data-morph 写着是哪一本 */
const coversOf = (bookId: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-morph="${CSS.escape(bookId)}"]`)]
/** 起了名字的那张封面。同时只能有一张，两张同名浏览器就不放动画 */
let named: HTMLElement | null = null
let later: ReturnType<typeof setTimeout> | undefined
const unmark = () => {
  // 刚回来又点进去的，上一次的定时不能把这一次的名字去掉
  clearTimeout(later)
  if (named) named.style.viewTransitionName = ''
  named = null
}
const mark = (el: HTMLElement | null | undefined) => {
  unmark()
  if (!el) return
  el.style.viewTransitionName = 'book'
  named = el
}
/** 正在从哪一本书的扉页回来 */
let returning: string | null = null
/** 进书以后马上念。只给这一次进书用，不写进浏览记录：刷新、前进后退、这次没有进成，都不会再念一次 */
let asked: { bookId: string; until: number } | null = null
/** 点了以后这么久还没有进书，就当作没有进成 */
const ENTERING = 8000
/** 名字用完就去掉，不留给下一次过场 */
const NAMED = 1000
/** 这么快又点了一次同一个地方，算手抖 */
const TWICE = 600
let last = { to: '', at: Number.NEGATIVE_INFINITY }
// 用浏览器的前进后退离开的，刚才点的就不算数了
if (typeof window !== 'undefined')
  window.addEventListener('popstate', () => {
    asked = null
    last = { to: '', at: Number.NEGATIVE_INFINITY }
  })

interface Going {
  /** 进出的是哪一本书。写了就有过场：封面在眼前时封面长成扉页，不在时整个画面淡过去 */
  book?: string
  /** 从哪张封面、哪张扉页开始。不写就自己找眼前的那张封面 */
  from?: HTMLElement | null
  /** 进去以后从停下的地方开始念 */
  play?: boolean
  state?: ReadTarget
}
export function useGo() {
  const navigate = useNavigate()
  return useCallback(
    (to: string, { book, from, play = false, state }: Going = {}) => {
      const now = performance.now()
      if (book && !state && (window.location.pathname === to || (last.to === to && now - last.at < TWICE))) return
      last = to === paths.shelf ? { to: '', at: Number.NEGATIVE_INFINITY } : { to, at: now }
      asked = play && book ? { bookId: book, until: now + ENTERING } : null
      const move = !!book && animated()
      mark(!move ? null : from === undefined ? coversOf(book).find(inSight) : from && inSight(from) ? from : null)
      void navigate(to, { viewTransition: move, state })
    },
    [navigate],
  )
}
/** 进书时问一次：这次要不要马上念。问过就没有了 */
export function takePlay(bookId: string): boolean {
  const it = asked
  asked = null
  return it?.bookId === bookId && performance.now() < it.until
}
/** 离开书的那一下叫一次：眼前是扉页时写上是哪一本，不是就写 null。用浏览器的后退离开的也一样 */
export function leaveCover(bookId: string | null): void {
  returning = bookId
  if (bookId !== null || window.location.pathname === paths.shelf) last = { to: '', at: Number.NEGATIVE_INFINITY }
}
/** 书架画好、滚到原来的位置以后叫一次：这本书的封面还在眼前，扉页就收回到那里 */
export function arriveAtCover(): void {
  const el = returning && animated() ? coversOf(returning).find(inSight) : null
  returning = null
  if (!el) return
  mark(el)
  later = setTimeout(unmark, NAMED)
}

/** 进出这个画面的动画还在放。画面是先画好、再开始动的，所以第一次画的时候就是 true */
export const useMoving = (): boolean => useViewTransitionState(useLocation().pathname)

const latest = new Map<'fade' | 'swap', ViewTransition>()
const unavailable = { area: 'app', code: 'app.transition', level: 'warning', recovering: true } as const
function transition(kind: 'fade' | 'swap', update: () => void) {
  // 书脊换位置时，封面用的是自己的名字
  unmark()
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
