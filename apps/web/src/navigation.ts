import { useCallback } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router'
import { background, handleFailure } from './errors.ts'
import { afterFrame, coverOf, depart, inSight, prepareOpening, usePassage } from './passage.ts'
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
  latest.get('opening')?.skipTransition()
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
      const enter = (flushSync = false) => {
        held = null
        if (book) walked.add(`${here}>${to}`)
        here = to
        void navigate(to, { state, flushSync })
      }
      if (book && scene === 'read') {
        prepareOpening()
        if (!animated()) return enter()
        const cover = from === undefined ? coverOf(book) : from && inSight(from) ? from : null
        // 旧快照只标记点中的封面。书架会保留，拍新快照前必须移除同名标记。
        if (cover) cover.style.viewTransitionName = 'book'
        const unmark = () => {
          if (cover) cover.style.viewTransitionName = ''
        }
        held = unmark
        // 只给开书启动原生过场，避免路由在浏览器后退时又放一遍反向动画。
        transition('opening', () => {
          if (held !== unmark) return
          unmark()
          enter(true)
        })
        return
      }
      const moves = (book || waiting) && depart(scene)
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
export const useMoving = (): boolean => usePassage((s) => s.on || s.opening)

type TransitionKind = 'fade' | 'swap' | 'opening'
const latest = new Map<TransitionKind, ViewTransition>()
const unavailable = { area: 'app', code: 'app.transition', level: 'warning', recovering: true } as const
function transition(kind: TransitionKind, update: () => void) {
  if (!animated()) return update()
  const root = document.documentElement
  root.dataset[kind] = ''
  if (kind === 'opening') usePassage.setState({ opening: true })
  const clear = () => {
    latest.delete(kind)
    delete root.dataset[kind]
    if (kind === 'opening') usePassage.setState({ opening: false })
  }
  let mine: ViewTransition
  try {
    mine = document.startViewTransition(kind === 'swap' ? () => flushSync(update) : update)
  } catch (error) {
    // 浏览器在接收更新回调前就拒绝了动画，仍要完成这次更新。
    handleFailure(error, unavailable)
    clear()
    update()
    return
  }
  latest.set(kind, mine)
  // 在新画面就绪前后退，skipTransition 会拒绝 ready，即使 finished 正常完成。
  // 取消不算故障。快照本身失败仍记录，更新回调的异常由 finished 处理。
  void mine.ready.catch((error: unknown) => {
    if (!(error instanceof DOMException && error.name === 'AbortError')) handleFailure(error, unavailable)
  })
  // 过场若被暂停，不能让整章排版一直等待。
  const timeout = kind === 'opening' ? setTimeout(() => mine.skipTransition(), 5000) : undefined
  void background(mine.finished, unavailable).then(() => {
    clearTimeout(timeout)
    if (latest.get(kind) === mine) clear()
  })
}
/** 整个画面淡过去，换深浅色用 */
export const fadeView = (update: () => void) => transition('fade', update)
/** 同一个画面里换位置：书脊摊开，原来那本合上 */
export const swapView = (update: () => void) => transition('swap', update)
