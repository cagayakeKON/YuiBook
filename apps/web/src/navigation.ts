import { useCallback } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router'
import { background, handleFailure } from './errors.ts'
import { afterFrame, coverOf, depart, inSight, usePassage } from './passage.ts'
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
/** 进书以后马上念。只给这一次进书用，不写进浏览记录：刷新、前进后退、这次没有进成，都不会再念一次 */
let asked: { bookId: string; until: number } | null = null
/** 点了以后这么久还没有进书，就当作没有进成 */
const ENTERING = 8000
/** 这么快又点了一次同一个地方，算手抖 */
const TWICE = 600
let last = { to: '', at: Number.NEGATIVE_INFINITY }
const forget = () => {
  last = { to: '', at: Number.NEGATIVE_INFINITY }
}
const sceneOf = (pathname: string) => (isReading(pathname) ? 'read' : 'shell')
/** 现在在哪里，和放过过场的几条路。用浏览器的前进后退走同一条路时也放 */
let here = typeof window === 'undefined' ? '' : window.location.pathname
const walked = new Set<string>()
/** 过场的第一帧还没有画出来，先不换地址 */
let held: (() => void) | null = null
const release = (): boolean => {
  const was = held
  was?.()
  held = null
  return was !== null
}
// 用浏览器的前进后退离开的，刚才点的就不算数了
if (typeof window !== 'undefined')
  window.addEventListener('popstate', () => {
    asked = null
    forget()
    const to = window.location.pathname
    if (release() || (to !== here && (walked.has(`${here}>${to}`) || walked.has(`${to}>${here}`)))) depart(sceneOf(to))
    here = to
  })

interface Going {
  /** 进出的是哪一本书。写了就有过场：封面在眼前时封面长成扉页，不在时整个画面淡过去 */
  book?: string
  /** 从哪张封面开始。不写就自己找眼前的那张 */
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
      if (to === paths.shelf) forget()
      else last = { to, at: now }
      asked = play && book ? { bookId: book, until: now + ENTERING } : null
      const waiting = release()
      const scene = sceneOf(to)
      const enter = () => {
        held = null
        if (book) walked.add(`${here}>${to}`)
        here = to
        void navigate(to, { state })
      }
      const moves = book ? depart(scene, scene === 'shell' ? null : from === undefined ? coverOf(book) : from && inSight(from) ? from : null) : waiting && depart(scene)
      // 换画面要占住主线程一会儿。先让屏幕动起来，点下去马上就有反应
      if (moves && book) held = afterFrame(enter, 100)
      else enter()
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
/** 离开书的那一下叫一次：刚才点的那一本可以马上再点开 */
export const leftBook = forget
/** 进出这个画面的动画还在放。点下去就开始了，所以新画面第一次画的时候就是 true */
export const useMoving = (): boolean => usePassage((s) => s.on)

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
