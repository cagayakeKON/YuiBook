import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Book, Chapter } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { motion } from '../../theme/index.ts'
import { allSentences, firstRect, indexIn, lastRect, sentenceOf, wordOf } from './dom.ts'
import { reader, useReader } from './store.ts'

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
}

/**
 * 翻页：正文排成一栏一栏，整条左右移动。
 * 第几页是从页面上量出来的，动画走到一半时量也对，因为量的是相对位置。
 */
export function usePages({ track, book, chapter, previous, next, plate, layout, version }: Input): Position & Drag & { page: number; pages: number } {
  const [view, setView] = useState({ page: 0, pages: 1 })
  const now = useRef(view)
  const before = useRef<DOMRect | undefined>(undefined)
  const { side, paged, two, width } = layout

  const pageAt = useCallback((rect: DOMRect | undefined) => Math.floor(((rect?.left ?? 0) - (track.current?.getBoundingClientRect().left ?? 0) + 4) / width), [track, width])
  const pageOf = useCallback((el: Element | null) => pageAt(firstRect(el)), [pageAt])
  const anchor = useCallback(() => {
    const root = track.current
    const s = useReader.getState()
    const spot = s.anchor ?? (s.at ? { id: s.at, word: null } : null)
    if (!root || !spot) return null
    const i = book.indexOf(spot.id)
    return wordOf(root, i, spot.word) ?? sentenceOf(root, i)
  }, [track, book])
  const move = useCallback(
    (to: number, { still = false } = {}) => {
      const root = track.current
      if (!root) return
      const page = Math.max(0, Math.min(now.current.pages - 1, to))
      root.toggleAttribute('data-still', still)
      root.style.transform = `translateX(${-page * width}px)`
      if (still) {
        void root.offsetWidth
        root.removeAttribute('data-still')
      }
      now.current = { ...now.current, page }
      setView((v) => (v.page === page && v.pages === now.current.pages ? v : now.current))
    },
    [track, width],
  )

  const count = useCallback(() => {
    const root = track.current
    const last = lastRect(root?.querySelector('[data-end]')?.previousElementSibling)
    return root && last ? Math.max(0, Math.floor((last.left - root.getBoundingClientRect().left + 4) / width)) + 1 : 1
  }, [track, width])
  // 夹在字里的小图读进来以后，后面的字会挪动，页数可能跟着变
  useEffect(() => {
    const root = track.current
    if (!root || !paged) return
    const loaded = () => {
      const pages = count()
      if (pages === now.current.pages) return
      now.current = { page: Math.min(now.current.page, pages - 1), pages }
      move(now.current.page, { still: true })
    }
    root.addEventListener('load', loaded, true)
    return () => root.removeEventListener('load', loaded, true)
  }, [track, paged, count, move])

  /** 眼前的第一句。扉页和只有图的地方没有 */
  const here = () => {
    const root = track.current
    if (!root || (plate && !two && now.current.page === 0)) return null
    const all = allSentences(root)
    return book.ids[indexIn(all.find((e) => pageOf(e) >= now.current.page) ?? all.at(-1))] ?? null
  }
  // 横屏开合解析时，正在读的那一行平移过去，而不是跳走
  useLayoutEffect(
    () =>
      useReader.subscribe((s, old) => {
        if (!side || !paged || !!s.open === !!old.open) return
        const spot = firstRect(anchor() ?? track.current?.querySelector('[data-sentence]'))
        before.current = spot
        // 点右边那一页，解析就放到左边，点的词留在手指下面
        if (s.open) reader.mirror(two && !!spot && spot.left >= innerWidth / 2 && spot.left < innerWidth)
      }),
    [anchor, track, side, paged, two],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: layout、正文、字体变了都要重新量
  useLayoutEffect(() => {
    const root = track.current
    if (!root || !paged) return
    root.scrollTop = 0
    now.current = { ...now.current, pages: count() }
    const el = anchor()
    const { edge } = useReader.getState()
    move(el ? pageOf(el) : edge === 'end' ? now.current.pages - 1 : 0, { still: true })
    if (edge && chapter.blocks) reader.place(here())
    const from = before.current
    before.current = undefined
    const to = firstRect(el)
    if (from && to && Math.abs(from.top - to.top) < 2 && from.left !== to.left && !prefersReducedMotion()) root.animate([{ translate: `${from.left - to.left}px 0` }, { translate: '0 0' }], { duration: 240, easing: motion.page })
  }, [layout, chapter.id, chapter.blocks, version])

  const beyond = (to: number) => (to < 0 ? previous : to >= now.current.pages ? next : undefined)
  const turn = (delta: number) => {
    const root = track.current
    if (!root) return
    root.removeAttribute('data-still')
    reader.quiet()
    reader.leave()
    reader.move()
    const to = now.current.page + delta
    const other = beyond(to)
    if (other) return reader.turnTo(other.id, to < 0 ? 'end' : 'start')
    move(to)
    reader.place(here())
  }
  return {
    ...view,
    turn,
    drag(dx) {
      const root = track.current
      if (!root) return
      const { page, pages } = now.current
      const to = page - Math.sign(dx)
      // 前后没有了就拉不太动；下一章还没画出来，拉得动一半
      const by = to >= 0 && to < pages ? dx : dx * (beyond(to) ? 0.5 : 0.25)
      root.setAttribute('data-still', '')
      root.style.transform = `translateX(${by - page * width}px)`
    },
    drop(delta) {
      const root = track.current
      if (!root) return
      root.removeAttribute('data-still')
      if (delta) turn(delta)
      else move(now.current.page)
    },
    show(index) {
      const root = track.current
      const spot = useReader.getState().open
      const el = root && ((spot && book.indexOf(spot.id) === index ? wordOf(root, index, spot.word) : null) ?? sentenceOf(root, index))
      if (el && pageOf(el) !== now.current.page) move(pageOf(el))
    },
    visible() {
      const root = track.current
      if (!root) return 0
      const at = book.indexOf(useReader.getState().at)
      if (at >= 0 && pageOf(sentenceOf(root, at)) === now.current.page) return at
      // 一句很长，占满了这一页，没有新的句子在这里开头：还是那一句
      const all = allSentences(root)
      const next = all.findIndex((e) => pageOf(e) >= now.current.page)
      const el = next < 0 ? all.at(-1) : next > 0 && pageOf(all[next] ?? null) > now.current.page ? all[next - 1] : all[next]
      return Math.max(chapter.from, indexIn(el))
    },
    inView(index) {
      const el = track.current && sentenceOf(track.current, index)
      return !!el && pageOf(el) <= now.current.page && pageAt(lastRect(el)) >= now.current.page
    },
    passed(index) {
      const el = track.current && sentenceOf(track.current, index)
      return !!el && pageAt(lastRect(el)) <= now.current.page
    },
  }
}
