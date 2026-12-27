import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Book, type Chapter, keepLastPage, type LastPage, lastPageOf } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { motion } from '../../theme/index.ts'
import { allSentences, charRect, firstChar, firstRect, indexIn, lastRect, pictureOf, sentenceOf, sentencesInRuns, wordOf } from './dom.ts'
import { reader, useReader } from './store.ts'
import type { Runs } from './useRuns.ts'

type TurnStyle = 'instant' | 'slide'
export interface Position {
  /** 翻一页，1 往后，-1 往前。仅键盘和安卓音量键指定 instant。 */
  turn(delta: number, style?: TurnStyle): void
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
  /** 翻页时是否收起底部解析 */
  closeOnMove: boolean
  /** 字体变了就换一个值，要重新量 */
  version: string
  /** 画好了哪几份 */
  flow: Runs
}

interface Pages extends Position, Drag {
  /** 第几页。从中间排起的一章，这个数字只用来摆位置，可以是负数，不能给人看；能给人看的时候 pages 不是 null */
  page: number
  pages: number | null
  /** 在这一章的第一页、最后一页。还不知道时都不是 */
  atStart: boolean
  atEnd: boolean
}
/**
 * 翻页：正文排成一栏一栏，整条左右移动。
 * 第几页是从页面上量出来的，动画走到一半时量也对，因为量的是相对位置。
 */
export function usePages({ track, book, chapter, previous, next, plate, layout, version, flow, closeOnMove }: Input): Pages {
  const [page, setPage] = useState(0)
  const now = useRef(page)
  const before = useRef<DOMRect | undefined>(undefined)
  const { side, paged, width } = layout
  const { pages, whole, blank, moves, covers, runs, runsOnPage, syncPage } = flow
  /** 眼前没有句子开头：停在很长的一句的第几个字。去了别处（at、seq 换了）就不算数 */
  const mark = useRef<(NonNullable<LastPage['spot']> & { seq: number }) | null>(null)
  const marked = useCallback(() => {
    const s = useReader.getState()
    const { seq, ...spot } = mark.current ?? { seq: -1, at: -1 }
    return seq === s.requestSeq && spot.at === book.indexOf(s.at) ? spot : null
  }, [book])
  /** 等下一页排好时也要记住是按键还是手势。 */
  const waiting = useRef<{ delta: number; style: TurnStyle } | null>(null)
  const instantChapter = useRef<string | null>(null)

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
  /** 重新排版时跟着哪里走：点过的词、停着的那一句。停在很长的一句中间、一张图上时，跟着那个字、那张图 */
  const place = useCallback((): DOMRect | undefined => {
    const root = track.current
    const { picture } = useReader.getState()
    const art = root && picture ? firstRect(pictureOf(root, picture)) : undefined
    if (art) return art
    const spot = marked()
    if (root && spot) {
      const el = sentenceOf(root, spot.at, runs)
      const rect = el && charRect(el, spot.offset ?? 0)
      if (rect) return rect
    }
    return firstRect(anchor())
  }, [track, runs, anchor, marked])

  const move = useCallback(
    (to: number, style: TurnStyle | 'layout' = 'slide') => {
      const root = track.current
      if (!root) return
      const nextPage = Math.max(flow.edges().first ?? Number.NEGATIVE_INFINITY, to)
      // 到下一次移动时再决定是否播放过渡，避免首帧绘制前就恢复动画。
      root.toggleAttribute('data-still', style !== 'slide')
      root.style.transform = `translateX(${-nextPage * width}px)`
      now.current = nextPage
      setPage((old) => (old === nextPage ? old : nextPage))
      // 按键翻页也要预排相邻页，只有重新排版时不扩展窗口。
      syncPage(nextPage, style !== 'layout')
    },
    [track, width, syncPage, flow.edges],
  )

  const onPlatePage = () => plate && now.current === flow.edges().first
  /**
   * 眼前读到哪一句，只说真的看得见的。扉页没有。
   * 这一页没有句子开头，就是很长的那一句，另外记下第几个字；只有图，就还是刚才那一句，加上是哪张图。
   */
  const here = (): [at: string | null, picture?: string | null] => {
    const root = track.current
    const { at: old, requestSeq: seq } = useReader.getState()
    mark.current = null
    if (!root || onPlatePage()) return [null]
    const trackLeft = root.getBoundingClientRect().left
    const list = pageCandidates(root, now.current)
    const spans = list.map((e) => [pageFromLeft(firstRect(e), trackLeft), e] as const)
    const starting = spans.find(([p]) => p === now.current)?.[1]
    if (starting) return [book.ids[indexIn(starting)] ?? null]
    const before = spans.filter(([p]) => p < now.current).at(-1)?.[1]
    if (before && pageFromLeft(lastRect(before), trackLeft) >= now.current) {
      const at = indexIn(before)
      mark.current = { at, seq, offset: firstChar(before, (r) => pageFromLeft(r, trackLeft) >= now.current) }
      return [book.ids[at] ?? null]
    }
    const block = [...root.querySelectorAll<HTMLElement>('[data-block]')].find((e) => pageFromLeft(firstRect(e), trackLeft) === now.current)?.dataset.block
    // 从后一章翻回来，最后一页只有图：记图前面的那一句
    return [old ?? book.ids[indexIn(before)] ?? null, block]
  }
  // 横屏开合解析时，正在读的那一行平移过去，而不是跳走
  useLayoutEffect(
    () =>
      useReader.subscribe((s, old) => {
        if (side && paged && !!s.open !== !!old.open) before.current = place() ?? firstRect(track.current?.querySelector('[data-sentence]'))
      }),
    [place, track, side, paged],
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
    if (firstMount && !edge && !s.picture && spotIndex >= 0) {
      const kept = lastPageOf(book.id)
      if (kept?.chapter === chapter.id && kept.spot?.at === spotIndex) mark.current = { ...kept.spot, seq: s.requestSeq }
    }
    const fast = firstMount && !edge && !s.picture && !before.current && spot?.word == null && spotIndex >= 0 ? flow.knownPage(spotIndex) : null
    const at = fast === null ? place() : undefined
    // 头尾要现在量的：换章的这一刻，画面上的还是旧的
    const { first, last } = flow.edges()
    move(fast !== null ? fast : at ? pageAt(at) : edge === 'end' ? (last ?? 0) : edge === 'start' || arriving || !chapter.blocks ? (first ?? 0) : last === null ? now.current : Math.min(now.current, last), 'layout')
    if (edge && chapter.blocks) reader.place(...here())
    const instant = waiting.current?.style === 'instant' || (edge && instantChapter.current === chapter.id)
    if (chapter.blocks) instantChapter.current = null
    if (arriving && !instant && !flow.apart && !prefersReducedMotion()) root.querySelector('article')?.animate([{ opacity: 0 }, { opacity: 1 }], 160)
    const from = before.current
    before.current = undefined
    const to = from ? place() : undefined
    if (!instant && from && to && Math.abs(from.top - to.top) < 2 && from.left !== to.left && !prefersReducedMotion()) root.animate([{ translate: `${from.left - to.left}px 0` }, { translate: '0 0' }], { duration: 240, easing: motion.page })
  }, [layout, chapter.id, chapter.blocks, version, moves, blank])
  // 从中间排起的换到了整章的位置上：字在屏幕上一动不动，只是页码要改过来
  const epoch = useRef(flow.epoch)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每换一次只改一次页码
  useLayoutEffect(() => {
    const joined = flow.epoch > epoch.current
    epoch.current = flow.epoch
    if (joined && paged && !blank) move(now.current + flow.shift, 'layout')
  }, [flow.epoch])
  // 补好一份就看一眼：等着翻的那一页好了没有
  // biome-ignore lint/correctness/useExhaustiveDependencies: 补好一份就看一次
  useLayoutEffect(() => {
    if (!paged || blank || !waiting.current) return
    const { delta, style } = waiting.current
    waiting.current = null
    turn(delta, style)
  }, [paged, blank, whole, flow.from, flow.to])
  // 记下这一页，下次打开时先只画它。解析开着时排得窄，下次用不上；等整章稳定后再量，不抢占首屏打开帧
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字体变了要重新量
  useEffect(() => {
    const root = track.current
    const exact = paged && !blank && whole && !layout.panel && chapter.blocks ? flow.exact() : null
    if (!root || !exact) return
    const spot = marked()
    const extra = spot ? { spot } : {}
    // 眼前的页和整章的页码还没有对上：只留每一份的位置，下次从句子算出是哪一页，不写猜的页码。停在图上的，下次按图找，也只要位置
    if (pages === null || useReader.getState().picture) return keepLastPage(book.id, { look: flow.look, chapter: chapter.id, first: 0, last: -1, page: 0, ...exact, ...extra })
    const trackLeft = root.getBoundingClientRect().left
    const seen = pageCandidates(root, page).filter((e) => pageFromLeft(firstRect(e), trackLeft) === page)
    const [first, last] = [indexIn(seen[0]), indexIn(seen.at(-1))]
    if (first >= 0) keepLastPage(book.id, { look: flow.look, chapter: chapter.id, first, last, page, ...exact })
    else if (spot) keepLastPage(book.id, { look: flow.look, chapter: chapter.id, first: spot.at, last: spot.at, page, ...exact, spot })
  }, [track, book.id, chapter.id, chapter.blocks, paged, blank, whole, layout, moves, version, page, pages])

  /** 眼前几页的边不等于一章的头尾：头尾真的排到了才算 */
  const past = (to: number) => to > (flow.edges().last ?? Number.POSITIVE_INFINITY)
  const ahead = (to: number) => to < (flow.edges().first ?? Number.NEGATIVE_INFINITY)
  const beyond = (to: number) => (ahead(to) ? previous : past(to) ? next : undefined)
  const turn = (delta: number, style: TurnStyle = 'slide') => {
    const root = track.current
    if (!root || blank) {
      waiting.current = { delta, style }
      return
    }
    const to = now.current + delta
    const other = beyond(to)
    const outside = ahead(to) || past(to)
    if (!outside && !covers(to)) {
      waiting.current = { delta, style }
      flow.reach(delta)
      root.style.transform = `translateX(${-now.current * width}px)`
      return
    }
    if (closeOnMove) reader.close()
    else reader.quiet()
    reader.leave()
    reader.move()
    if (other) {
      instantChapter.current = style === 'instant' ? other.id : null
      return reader.turnTo(other.id, delta < 0 ? 'end' : 'start')
    }
    move(outside ? now.current : to, style)
    reader.place(...here())
  }
  return {
    page,
    pages,
    atStart: page === flow.bounds.first,
    atEnd: page === flow.bounds.last,
    turn,
    drag(dx) {
      const root = track.current
      if (!root || blank) return
      flow.hold(true)
      const to = now.current - Math.sign(dx)
      // 前后没有了就拉不太动；下一章、下一页还没画出来，拉得动一半
      const by = !ahead(to) && !past(to) && covers(to) ? dx : dx * (beyond(to) || (!ahead(to) && !whole) ? 0.5 : 0.25)
      root.setAttribute('data-still', '')
      root.style.transform = `translateX(${by - now.current * width}px)`
    },
    drop(delta) {
      flow.hold(false)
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
