import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Book, type Chapter, keepLastPage } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { motion } from '../../theme/index.ts'
import { allSentences, firstRect, indexIn, lastRect, sentenceOf, sentencesInRuns, wordOf } from './dom.ts'
import { reader, useReader } from './store.ts'
import type { Runs } from './useRuns.ts'

export interface Position {
  /** 翻一页，1 往后，-1 往前 */
  turn(delta: number): void
  /** 让这一句出现在眼前 */
  show(index: number): void
  /** 眼前的是哪一句：从这里开始播放，书签也夹在这里 */
  visible(): number
  /** 这一句现在看得见 */
  inView(index: number): boolean
  /** 这一句的最后一个字已经看到了 */
  passed(index: number): boolean
}
/** 手指拖着这一页走 */
export interface Drag {
  drag(dx: number): void
  /** 松手：翻过去，或者弹回原处 */
  drop(delta: -1 | 0 | 1): void
}
interface Input {
  track: RefObject<HTMLDivElement | null>
  book: Book
  chapter: Chapter
  /** 这一章前后的章，翻过头时去那里 */
  previous: Chapter | undefined
  next: Chapter | undefined
  /** 这一章的前面放着扉页 */
  plate: boolean
  layout: ReaderLayout
  /** 字体变了就换一个值，要重新量 */
  version: string
  /** 画好了哪几份 */
  flow: Runs
}

/**
 * 翻页：正文排成一栏一栏，整条左右移动。
 * 第几页是从页面上量出来的，动画走到一半时量也对，因为量的是相对位置。
 */
export function usePages({ track, book, chapter, previous, next, plate, layout, version, flow }: Input): Position & Drag & { page: number; pages: number | null } {
  const [page, setPage] = useState(0)
  const now = useRef(page)
  const before = useRef<DOMRect | undefined>(undefined)
  const { side, paged, width } = layout
  const { pages, whole, blank, moves, covers, runs, runsOnPage, syncPage } = flow
  /** 要翻过去的那一页还没有画好，画好了再翻 */
  const waiting = useRef(0)
  const stillFrame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(stillFrame.current), [])

  const pageFromLeft = useCallback((rect: DOMRect | undefined, trackLeft: number) => Math.floor(((rect?.left ?? 0) - trackLeft + 4) / width), [width])
  const pageAt = useCallback((rect: DOMRect | undefined) => pageFromLeft(rect, track.current?.getBoundingClientRect().left ?? 0), [pageFromLeft, track])
  const pageOf = useCallback((el: Element | null) => pageAt(firstRect(el)), [pageAt])

  /** 只在覆盖目标页的 1–3 个块内收集句子，避免每翻一页扫描整章上千句 */
  const pageCandidates = useCallback(
    (root: HTMLElement, targetPage: number): HTMLElement[] => {
      const span = runsOnPage(targetPage)
      if (span) {
        const scoped = sentencesInRuns(root, runs, Math.max(0, span.from - 1), Math.min(runs.length, span.to + 1))
        if (scoped.length) return scoped
      }
      return allSentences(root)
    },
    [runsOnPage, runs],
  )

  const anchor = useCallback(() => {
    const root = track.current
    const s = useReader.getState()
    const spot = s.anchor ?? (s.at ? { id: s.at, word: null } : null)
    if (!root || !spot) return null
    const i = book.indexOf(spot.id)
    return wordOf(root, i, spot.word, runs) ?? sentenceOf(root, i, runs)
  }, [track, book, runs])

  const move = useCallback(
    (to: number, { still = false } = {}) => {
      const root = track.current
      if (!root) return
      cancelAnimationFrame(stillFrame.current)
      stillFrame.current = 0
      const nextPage = Math.max(0, to)
      const nextTransform = `translateX(${-nextPage * width}px)`
      root.toggleAttribute('data-still', still)
      root.style.transform = nextTransform
      if (still) {
        stillFrame.current = requestAnimationFrame(() => {
          stillFrame.current = 0
          track.current?.removeAttribute('data-still')
        })
      }
      now.current = nextPage
      setPage((old) => (old === nextPage ? old : nextPage))
      syncPage(nextPage, !still)
    },
    [track, width, syncPage],
  )

  /** 眼前的第一句。扉页和只有图的地方没有 */
  const here = () => {
    const root = track.current
    if (!root || (plate && now.current === 0)) return null
    const trackLeft = root.getBoundingClientRect().left
    const list = pageCandidates(root, now.current)
    const found = list.find((e) => pageFromLeft(firstRect(e), trackLeft) >= now.current) ?? list.at(-1)
    return book.ids[indexIn(found)] ?? null
  }
  // 横屏开合解析时，正在读的那一行平移过去，而不是跳走
  useLayoutEffect(
    () =>
      useReader.subscribe((s, old) => {
        if (side && paged && !!s.open !== !!old.open) before.current = firstRect(anchor() ?? track.current?.querySelector('[data-sentence]'))
      }),
    [anchor, track, side, paged],
  )
  /** 上一次对位置时是哪种排版。只是换了字体、挪了几个像素的，不用从头找 */
  const settled = useRef<unknown>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: layout、正文、字体变了，画好的字挪了，都要重新找
  useLayoutEffect(() => {
    const root = track.current
    if (!root || !paged) return
    root.scrollTop = 0
    const { edge } = useReader.getState()
    if (blank) {
      // 停着的那一页还没有排到：先看着扉页左边的空白，不把别的页露出来
      root.setAttribute('data-still', '')
      root.style.transform = `translateX(${width}px)`
      settled.current = 'blank'
      return
    }
    const arriving = settled.current === 'blank'
    const firstMount = settled.current === null
    settled.current = layout
    const s = useReader.getState()
    const spot = s.anchor ?? (s.at ? { id: s.at, word: null } : null)
    const spotIndex = spot ? book.indexOf(spot.id) : -1
    const fast = firstMount && !edge && !before.current && spot?.word == null && spotIndex >= 0 ? flow.knownPage(spotIndex) : null
    const el = fast === null ? anchor() : null
    // 页数要现在量的：换章的这一刻，画面上的页数还是旧的
    const last = (flow.count() ?? 1) - 1
    move(fast !== null ? fast : el ? pageOf(el) : edge === 'end' ? last : edge === 'start' || arriving || !chapter.blocks ? 0 : Math.min(now.current, flow.count() === null ? now.current : last), { still: true })
    if (edge && chapter.blocks) reader.place(here())
    if (arriving && !prefersReducedMotion()) root.querySelector('article')?.animate([{ opacity: 0 }, { opacity: 1 }], 160)
    const from = before.current
    before.current = undefined
    const to = from ? firstRect(el ?? anchor()) : undefined
    if (from && to && Math.abs(from.top - to.top) < 2 && from.left !== to.left && !prefersReducedMotion()) root.animate([{ translate: `${from.left - to.left}px 0` }, { translate: '0 0' }], { duration: 240, easing: motion.page })
  }, [layout, chapter.id, chapter.blocks, version, moves, blank])
  // 补好一份就看一眼：等着翻的那一页好了没有
  // biome-ignore lint/correctness/useExhaustiveDependencies: 补好一份就看一次
  useLayoutEffect(() => {
    if (!paged || blank || !waiting.current) return
    const delta = waiting.current
    waiting.current = 0
    turn(delta)
  }, [paged, blank, whole, flow.from, flow.to])
  // 记下这一页，下次打开时先只画它。解析开着时排得窄，下次用不上；等整章稳定后再量，不抢占首屏打开帧
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字体变了要重新量
  useEffect(() => {
    const root = track.current
    const starts = paged && !blank && whole && !layout.panel && chapter.blocks && pages !== null ? flow.starts() : null
    if (!root || !starts || pages === null) return
    const trackLeft = root.getBoundingClientRect().left
    const seen = pageCandidates(root, page).filter((e) => pageFromLeft(firstRect(e), trackLeft) === page)
    const [first, last] = [indexIn(seen[0]), indexIn(seen.at(-1))]
    if (first >= 0) keepLastPage(book.id, { look: flow.look, chapter: chapter.id, first, last, page, pages, starts })
  }, [track, book.id, chapter.id, chapter.blocks, paged, blank, whole, layout, moves, version, page, pages])

  const past = (to: number) => to >= (flow.count() ?? Number.POSITIVE_INFINITY)
  const beyond = (to: number) => (to < 0 ? previous : past(to) ? next : undefined)
  const turn = (delta: number) => {
    const root = track.current
    if (!root || blank) {
      waiting.current = delta
      return
    }
    const to = now.current + delta
    const other = beyond(to)
    const outside = to < 0 || past(to)
    if (!outside && !covers(to)) {
      waiting.current = delta
      flow.reach(delta)
      root.style.transform = `translateX(${-now.current * width}px)`
      return
    }
    root.removeAttribute('data-still')
    if (!side) reader.close()
    else reader.quiet()
    reader.leave()
    reader.move()
    if (other) return reader.turnTo(other.id, to < 0 ? 'end' : 'start')
    move(outside ? now.current : to)
    reader.place(here())
  }
  return {
    page,
    pages,
    turn,
    drag(dx) {
      const root = track.current
      if (!root || blank) return
      const to = now.current - Math.sign(dx)
      // 前后没有了就拉不太动；下一章、下一页还没画出来，拉得动一半
      const by = to >= 0 && !past(to) && covers(to) ? dx : dx * (beyond(to) || (to >= 0 && !whole) ? 0.5 : 0.25)
      root.setAttribute('data-still', '')
      root.style.transform = `translateX(${by - now.current * width}px)`
    },
    drop(delta) {
      const root = track.current
      if (!root) return
      root.removeAttribute('data-still')
      if (delta) turn(delta)
      else move(now.current)
    },
    show(index) {
      flow.need(index)
      const root = track.current
      const spot = useReader.getState().open
      const el = root && ((spot && book.indexOf(spot.id) === index ? wordOf(root, index, spot.word, runs) : null) ?? sentenceOf(root, index, runs))
      if (el && pageOf(el) !== now.current) move(pageOf(el))
    },
    visible() {
      const root = track.current
      if (!root) return 0
      const at = book.indexOf(useReader.getState().at)
      if (blank) return Math.max(chapter.from, at)
      const trackLeft = root.getBoundingClientRect().left
      if (at >= 0) {
        const curEl = sentenceOf(root, at, runs)
        if (curEl && pageFromLeft(firstRect(curEl), trackLeft) === now.current) return at
      }
      // 一句很长，占满了这一页，没有新的句子在这里开头：还是那一句
      const list = pageCandidates(root, now.current)
      const nextIdx = list.findIndex((e) => pageFromLeft(firstRect(e), trackLeft) >= now.current)
      const el = nextIdx < 0 ? list.at(-1) : nextIdx > 0 && pageFromLeft(firstRect(list[nextIdx] ?? null), trackLeft) > now.current ? list[nextIdx - 1] : list[nextIdx]
      return Math.max(chapter.from, indexIn(el))
    },
    inView(index) {
      const root = track.current
      const el = root && sentenceOf(root, index, runs)
      if (!el || blank || !root) return false
      const trackLeft = root.getBoundingClientRect().left
      return pageFromLeft(firstRect(el), trackLeft) <= now.current && pageFromLeft(lastRect(el), trackLeft) >= now.current
    },
    passed(index) {
      const root = track.current
      const el = root && sentenceOf(root, index, runs)
      if (!el || blank || !root) return false
      return pageFromLeft(lastRect(el), root.getBoundingClientRect().left) <= now.current
    },
  }
}
