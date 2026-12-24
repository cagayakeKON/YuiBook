import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Book, Chapter } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { attempt } from '../../errors.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { motion } from '../../theme/index.ts'
import { player, usePlayer } from '../player/index.ts'
import { allSentences, firstRect, indexIn, inlineOf, lastRect, sentenceOf, wordOf } from './dom.ts'
import { reader, useReader } from './store.ts'
import type { Position } from './usePages.ts'
import { intersects, readingArea, readingIndex } from './visible.ts'

/** 正在读的那句停在离顶上两成多的地方 */
const REST = 0.22
/** 在屏幕里看得见 */
const onScreen = (top: number | undefined): top is number => top !== undefined && top > 0 && top < innerHeight
/** 这么久没有再滚动，就算滑完了 */
const SETTLED = 140

interface Input {
  track: RefObject<HTMLDivElement | null>
  book: Book
  chapter: Chapter
  previous: Chapter | undefined
  next: Chapter | undefined
  /** 这一章的前面放着扉页 */
  plate: boolean
  layout: ReaderLayout
  keyboard: number
  /** 正在往下滚。翻页时用不着 */
  active: boolean
  /** 字体变了就换一个值，要重新量 */
  version: string
}
/** 正文上下滚动。往下滚时书眉和播放条收起来，往上滚一点就回来 */
export function useScroll({ track, book, chapter, previous, next, plate, layout, keyboard, active, version }: Input): Position & { offset: number; atTop: boolean; calm: boolean; wake(): void; reveal(): void; shift(by: number): void } {
  const [view, setView] = useState({ offset: 0, atTop: true })
  const [calm, setCalm] = useState(false)
  const ready = chapter.blocks !== null
  /** 上次自己滚动的时间。自己滚的不算用户在读，书眉不收 */
  const auto = useRef(0)
  /** 开合解析之前，点的那个词在屏幕上的高度 */
  const held = useRef<number | undefined>(undefined)
  /** 点开一句之前，那一句在屏幕上的高度。收起来时回到这里；用户自己滚过就不算了 */
  const home = useRef<{ id: string; top: number } | null>(null)
  /** 眼前的那一句和它的高度。字体后来才装好时上面会重新换行，靠它把画面留在原处 */
  const anchor = useRef<{ id: string; top: number } | null>(null)

  /** 一句在屏幕上的高度；展开了就是那块解析的 */
  const topOf = useCallback(
    (index: number) => {
      const root = track.current
      const open = book.indexOf(useReader.getState().open?.id)
      return root ? firstRect((open === index && inlineOf(root)) || sentenceOf(root, index))?.top : undefined
    },
    [track, book],
  )

  /** 正在自己滑动。途中改位置会让它停在半路，所以先记下 late，滑完再用 again 对一次 */
  const gliding = useRef<{ again?: (() => void) | undefined; late: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wait = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const done = gliding.current
      gliding.current = null
      if (done?.late) done.again?.()
    }, SETTLED)
  }, [])
  const glide = useCallback(
    (by: number, again?: () => void) => {
      const smooth = !prefersReducedMotion()
      auto.current = Date.now()
      gliding.current = smooth ? { again, late: false } : null
      if (smooth) wait()
      track.current?.scrollBy({ top: by, behavior: smooth ? 'smooth' : 'auto' })
    },
    [track, wait],
  )

  const jump = useCallback(
    (index: number, smooth = false) => {
      const top = topOf(index)
      if (!track.current || top === undefined) return
      auto.current = Date.now()
      const area = readingArea(track.current)
      const by = top - Math.max(area.top + 8, area.bottom * REST)
      if (smooth) glide(by, () => jump(index, true))
      else track.current.scrollTop += by
    },
    [track, topOf, glide],
  )
  const here = useCallback(() => {
    const root = track.current
    const state = useReader.getState()
    const selected = book.indexOf(state.open?.id ?? state.anchor?.id)
    if (!root) return selected
    const area = readingArea(root)
    const sentences = allSentences(root)
    const page = plate && (root.firstElementChild?.getBoundingClientRect().bottom ?? 0) > area.bottom - 8
    const i = readingIndex(area, sentences, selected < 0 ? -1 : sentences.findIndex((s) => indexIn(s) === selected), page)
    return indexIn(sentences[i])
  }, [track, book, plate])
  const remember = useCallback(() => {
    const root = track.current
    if (!root) return
    const index = here()
    const id = book.ids[index]
    const top = topOf(index)
    anchor.current = id && top !== undefined ? { id, top } : null
    return index
  }, [track, book, topOf, here])
  const reveal = useCallback(() => {
    const root = track.current
    if (!root) return
    // 解析在旁边时，点的那一句自己要露全
    const focus = document.activeElement
    const index = book.indexOf(useReader.getState().open?.id)
    const inline = inlineOf(root)
    const spot = focus?.matches('textarea') && root.contains(focus) ? focus : (inline ?? sentenceOf(root, index))
    const r = spot?.getBoundingClientRect()
    if (!r) return
    const area = readingArea(root)
    const high = area.top + (spot === inline ? 0 : 8)
    const low = area.bottom - 20
    const target = spot?.querySelector('[data-gloss][data-on]')
    const top = r.height > low - high && target ? target.getBoundingClientRect().top : r.top
    // 只在余量足够时带出下一句第一行，不为远处的下文、图片或大段空白牺牲当前词。
    const next = spot === inline && r.height <= low - high ? firstRect(sentenceOf(root, index + 1)) : undefined
    const bottom = next && next.bottom > r.bottom && next.bottom - r.bottom < layout.fontSize * layout.lineHeight * 2 ? next.bottom + 6 : r.bottom
    let d = bottom > low ? Math.min(bottom - low, top - high) : r.top < high ? r.top - high : 0
    // 展开后扉页只剩一条窄边时，让它完全退到书眉后面。正文已顶到边界时不再挪动。
    if (plate && spot === inline && root.firstElementChild) {
      const edge = root.firstElementChild.getBoundingClientRect().bottom - area.top
      if (edge > d && edge - d < 16 && edge <= top - high) d = Math.ceil(edge)
    }
    if (Math.abs(d) > 2) glide(d, reveal)
  }, [track, book, glide, layout.fontSize, layout.lineHeight, plate])

  // 软键盘改变可视高度。保住打开笔记时的原句位置，只避让正在编辑的笔记。
  const editing = useRef<{ id: string; top: number } | null>(null)
  useLayoutEffect(() => {
    const root = track.current
    const id = useReader.getState().open?.id
    if (!root || !active || !id) {
      editing.current = null
      return
    }
    const top = topOf(book.indexOf(id))
    if (keyboard && document.activeElement?.matches('textarea') && root.contains(document.activeElement)) {
      if (!editing.current && top !== undefined) editing.current = { id, top }
      setCalm(false)
      reveal()
    } else if (!keyboard && editing.current) {
      const before = editing.current
      editing.current = null
      if (before.id === id && top !== undefined) {
        auto.current = Date.now()
        gliding.current = null
        root.scrollTop += top - before.top
        remember()
      }
    }
  }, [keyboard, active, book, track, reveal, topOf, remember])

  const measure = useCallback(() => {
    const root = track.current
    if (!root) return
    const next = { offset: Math.round(root.scrollTop), atTop: root.scrollTop < innerHeight * 0.6 }
    setView((v) => (v.offset === next.offset && v.atTop === next.atTop ? v : next))
  }, [track])

  const sounding = usePlayer((s) => s.playing)
  useEffect(() => {
    if (sounding) setCalm(false)
  }, [sounding])
  // 电脑上不用先点一下正文，方向键就能滚
  useEffect(() => {
    if (active && document.activeElement === document.body) track.current?.focus({ preventScroll: true })
  }, [active, track])
  useEffect(() => {
    const root = track.current
    if (!root || !active) return
    let frame = 0
    let last = root.scrollTop
    const scrolled = () => {
      if (gliding.current) wait()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const y = root.scrollTop
        if (Math.abs(y - last) > 6) {
          const mine = gliding.current !== null || Date.now() - auto.current < 900
          const s = useReader.getState()
          if (!mine) {
            reader.move()
            reader.leave()
            home.current = null
            // 正在读的时候要能随时停，不收
            setCalm(y > last && y > 80 && !player.getState().playing)
          }
          // 在设置里换了字号，画面会自己挪一下，设置还开着
          if (!mine && s.pop !== 'find' && s.pop !== 'sound') reader.quiet()
          last = y
        }
        measure()
        if (!ready) return
        const index = remember() ?? -1
        // 临时展开层关闭后回到原页。正在跟读、换章、或自动滑向搜索目标时不覆盖目标位置。
        const state = useReader.getState()
        if (!layout.paged && !player.getState().playing && !state.edge && !(gliding.current && state.anchor)) {
          if (index >= 0) reader.place(book.ids[index] ?? null)
          else if (plate && root.scrollTop < innerHeight * 0.6) reader.place(null)
        }
      })
    }
    measure()
    // 用户一动手，就不再自己对位置
    const taken = () => {
      gliding.current = null
      auto.current = 0
    }
    root.addEventListener('scroll', scrolled, { passive: true })
    for (const type of ['pointerdown', 'wheel'] as const) root.addEventListener(type, taken, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer.current)
      gliding.current = null
      root.removeEventListener('scroll', scrolled)
      for (const type of ['pointerdown', 'wheel'] as const) root.removeEventListener(type, taken)
    }
  }, [track, active, ready, book, layout.paged, plate, remember, wait, measure])

  const placed = useRef<ReaderLayout | null>(null)
  const shownChapter = useRef(chapter.id)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 排版变了才重新找位置
  useLayoutEffect(() => {
    const root = track.current
    if (!root || !active) {
      placed.current = null
      return
    }
    root.style.transform = ''
    const { at: place, edge } = useReader.getState()
    const at = book.indexOf(place)
    const turned = shownChapter.current !== chapter.id || edge !== null
    if (turned) {
      if (!chapter.blocks) return
      shownChapter.current = chapter.id
      gliding.current = null
      anchor.current = null
      placed.current = layout
      if (at >= 0) jump(at)
      else {
        auto.current = Date.now()
        root.scrollTop = edge === 'end' ? root.scrollHeight : 0
      }
      remember()
      if (edge) reader.place(book.ids[here()] ?? null)
      return
    }
    // 字体装好了、换了字号、拖了解析的宽度、改了一句：眼前的那一句留在原处。横竖换了，或者刚从翻页换过来，就重新找
    const kept = placed.current?.side === layout.side ? anchor.current : null
    if (kept && gliding.current && placed.current === layout) {
      gliding.current.late = true
      return
    }
    placed.current = layout
    const top = kept ? topOf(book.indexOf(kept.id)) : undefined
    if (kept && top !== undefined) {
      // 停在书的最开头、什么都没点开时，就一直停在最开头
      // 没差就不去碰它，不然手指甩出去的滚动会停住
      if ((root.scrollTop > 0 || inlineOf(root)) && Math.abs(top - kept.top) > 0.5) {
        auto.current = Date.now()
        root.scrollTop += top - kept.top
      }
    } else if (at >= 0) jump(at)
    remember()
  }, [layout, active, chapter.id, chapter.blocks, version])

  // 在原句处展开时，点的那个词留在手指下面，不会跳走
  const open = useReader((s) => s.open)
  useLayoutEffect(
    () =>
      useReader.subscribe((s, old) => {
        const root = track.current
        if (!root || s.open === old.open) return
        // 一点开、一出声，书眉和播放条就一起回来
        if (s.open) setCalm(false)
        const spot = s.open ?? old.open
        const index = book.indexOf(spot?.id)
        const el = (s.open ? wordOf(root, index, s.open.word) : inlineOf(root)) ?? sentenceOf(root, index)
        const top = firstRect(el)?.top
        held.current = onScreen(top) ? top : undefined
        if (!s.open || s.open.id === old.open?.id) return
        const line = firstRect(sentenceOf(root, index))?.top
        home.current = onScreen(line) ? { id: s.open.id, top: line } : null
      }),
    [track, book],
  )
  const shown = useRef<string | null>(null)
  useLayoutEffect(() => {
    const root = track.current
    const y = held.current
    const was = shown.current
    held.current = undefined
    shown.current = open?.id ?? null
    if (!root || !active || (open?.id ?? null) === was) return
    if (open) {
      const box = inlineOf(root)
      const index = book.indexOf(open.id)
      const word = box ? open.word !== null && box.querySelector(`[data-gloss="${open.word}"] b`) : wordOf(root, index, open.word)
      const top = firstRect(word || box || sentenceOf(root, index))?.top
      if (y !== undefined && top !== undefined) {
        // 自己对位置，不算用户在滚，书眉和播放条不收
        auto.current = Date.now()
        root.scrollTop += top - y
      }
      reveal()
    } else if (was) {
      const current = anchor.current
      if (current && current.id !== was && y === undefined) {
        const here = topOf(book.indexOf(current.id))
        if (here !== undefined) {
          auto.current = Date.now()
          root.scrollTop += here - current.top
        }
      }
      const top = firstRect(sentenceOf(root, book.indexOf(was)))?.top
      const back = home.current?.id === was ? home.current.top : y
      home.current = null
      if (top !== undefined && y !== undefined && back !== undefined) {
        auto.current = Date.now()
        gliding.current = null
        root.scrollTop += top - back
        // 从刚才的高度滑回点开之前的地方
        const text = root.querySelector<HTMLElement>('article')
        if (text && Math.abs(back - y) > 1 && !prefersReducedMotion())
          void attempt(() => text.animate([{ translate: `0 ${y - back}px` }, { translate: '0 0' }], { duration: 220, easing: motion.page }).finished, { area: 'reader', level: 'warning', code: 'app.transition', recovering: true }).then((result) => {
            if (result.ok) remember()
          })
      }
    }
    remember()
  }, [open, active, track, book, reveal, remember, topOf])
  // 位置都定好以后再量，不然书眉会先按扉页的样子闪一下
  // biome-ignore lint/correctness/useExhaustiveDependencies: 排版和解析变了，位置就变了
  useLayoutEffect(() => {
    if (active) measure()
  }, [active, measure, layout, open, chapter.blocks])

  return {
    ...view,
    calm: active && calm,
    wake: () => setCalm(false),
    reveal,
    shift(by) {
      if (!track.current) return
      auto.current = Date.now()
      track.current.scrollTop += by
      remember()
    },
    turn(delta) {
      const root = track.current
      if (!root) return
      reader.move()
      reader.leave()
      const end = delta < 0 ? root.scrollTop < 2 : root.scrollTop > root.scrollHeight - root.clientHeight - 2
      const other = delta < 0 ? previous : next
      if (end && other) reader.turnTo(other.id, delta < 0 ? 'end' : 'start')
      else glide(delta * innerHeight * 0.8)
    },
    show(index) {
      const root = track.current
      if (root && inlineOf(root) && book.indexOf(useReader.getState().open?.id) === index) return reveal()
      const el = root && sentenceOf(root, index)
      const top = firstRect(el)?.top
      const bottom = lastRect(el)?.bottom
      if (!root) return
      const area = readingArea(root)
      if (top === undefined || bottom === undefined || top < area.top + 8 || bottom > area.bottom - 8) jump(index, true)
    },
    visible: () => Math.max(chapter.from, here()),
    inView(index) {
      const root = track.current
      const el = root && sentenceOf(root, index)
      return !!root && !!el && intersects(readingArea(root), el.getBoundingClientRect())
    },
    passed(index) {
      const root = track.current
      const el = root && sentenceOf(root, index)
      return !!root && !!el && el.getBoundingClientRect().bottom <= readingArea(root).bottom
    },
  }
}
